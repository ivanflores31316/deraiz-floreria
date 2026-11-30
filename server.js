// De Raíz Florería — servidor.
// Uso: node server.js   (puerto 3000 por defecto, o variable PORT)
// Con la variable MONGODB_URI guarda datos y fotos en MongoDB (para la nube);
// sin ella los guarda en archivos locales (data/ y public/uploads/).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
// La contraseña puede ir aparte (MONGODB_PASSWORD) y se coloca donde diga CONTRASENA.
// Si en MONGODB_PASSWORD se pegó una dirección completa, se toma solo la contraseña que traiga.
function extraerPassword(v) {
  v = (v || '').trim();
  const m = /^mongodb(?:\+srv)?:\/\/[^:\/@]+:([^@]*)@/.exec(v);
  if (!m) return v;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}
const MONGODB_PASSWORD = extraerPassword(process.env.MONGODB_PASSWORD);
const MONGODB_URI = (process.env.MONGODB_URI || '').trim().replace('CONTRASENA', encodeURIComponent(MONGODB_PASSWORD));
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const UPLOADS = path.join(PUBLIC, 'uploads');
const DB_FILE = path.join(ROOT, 'data', 'db.json');

let mongo = null; // { estado, fotos } colecciones cuando hay MongoDB

if (!MONGODB_URI) {
  fs.mkdirSync(UPLOADS, { recursive: true });
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
}

const CAMPOS_SITIO = ['nombre', 'heroTitulo', 'heroTexto', 'whatsapp', 'mensajeWhatsapp', 'avisoNavidad', 'direccion', 'horario',
  'instagram', 'facebook', 'tiktok', 'nosotros', 'responsable', 'correoLegal', 'domicilioLegal'];

const DEFAULT_DB = {
  site: {
    nombre: 'De Raíz Florería',
    heroTitulo: 'Flores para esta Navidad',
    heroTexto: '',
    heroImagen: '',
    whatsapp: '',
    mensajeWhatsapp: 'Hola, me gustaría hacer el siguiente pedido:',
    navidad: true,
    avisoNavidad: '',
    direccion: '',
    horario: '',
    instagram: '',
    facebook: '',
    tiktok: '',
    nosotros: '',
    // Datos para el aviso de privacidad y los términos
    responsable: '',
    correoLegal: '',
    domicilioLegal: '',
    legalActualizado: ''
  },
  lealtad: { activo: false, meta: 10, premio: '', condiciones: '' },
  categorias: [],
  productos: [],
  galeria: [],
  clientes: [],
  auth: null,
  secreto: ''
};

function normalizar(d) {
  if (!d) d = JSON.parse(JSON.stringify(DEFAULT_DB));
  delete d._id;
  d.site = Object.assign({}, DEFAULT_DB.site, d.site);
  d.lealtad = Object.assign({}, DEFAULT_DB.lealtad, d.lealtad);
  for (const k of ['categorias', 'productos', 'galeria', 'clientes']) if (!Array.isArray(d[k])) d[k] = [];
  if (!('auth' in d)) d.auth = null;
  return d;
}
let db = null;

async function loadDb() {
  if (mongo) return normalizar(await mongo.estado.findOne({ _id: 'principal' }));
  try { return normalizar(JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); }
  catch { return normalizar(null); }
}

// Las escrituras se encadenan para que nunca se pisen entre sí
let cola = Promise.resolve();
function saveDb() {
  const copia = JSON.parse(JSON.stringify(db));
  cola = cola.then(async () => {
    if (mongo) {
      await mongo.estado.replaceOne({ _id: 'principal' }, copia, { upsert: true });
    } else {
      const tmp = DB_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(copia, null, 2));
      fs.renameSync(tmp, DB_FILE);
    }
  }).catch(e => console.error('Error al guardar:', e.message));
  return cola;
}

// ---- Fotos ----
async function guardarFoto(nombre, buffer, tipo) {
  if (mongo) await mongo.fotos.insertOne({ _id: nombre, tipo, data: buffer, creado: new Date() });
  else fs.writeFileSync(path.join(UPLOADS, nombre), buffer);
}
async function leerFoto(nombre) {
  if (mongo) {
    const f = await mongo.fotos.findOne({ _id: nombre }, { promoteBuffers: true });
    return f ? { tipo: f.tipo, data: f.data } : null;
  }
  const p = path.join(UPLOADS, nombre);
  if (!p.startsWith(UPLOADS) || !fs.existsSync(p)) return null;
  return { tipo: MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', data: fs.readFileSync(p) };
}

// ---- Contraseñas y sesiones firmadas ----
// Las sesiones van firmadas con una clave guardada en la base de datos, así
// sobreviven a los reinicios del servidor (Render lo duerme cuando no hay visitas).
function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return { salt, hash };
}
function coincide(pw, registro) {
  if (!registro || typeof pw !== 'string') return false;
  const { hash } = hashPassword(pw, registro.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(registro.hash, 'hex'));
}
const checkPassword = pw => coincide(pw, db.auth);

function firmar(datos) {
  const b = Buffer.from(JSON.stringify(datos)).toString('base64url');
  return b + '.' + crypto.createHmac('sha256', db.secreto).update(b).digest('base64url');
}
function leerToken(req) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [b, s] = t.split('.');
  if (!b || !s) return null;
  const esperado = crypto.createHmac('sha256', db.secreto).update(b).digest('base64url');
  if (s.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(esperado))) return null;
  try {
    const d = JSON.parse(Buffer.from(b, 'base64url').toString('utf8'));
    return d.exp > Date.now() ? d : null;
  } catch { return null; }
}
const HORA = 60 * 60 * 1000;
// La sesión del administrador se invalida sola si cambia su contraseña
const tokenAdmin = () => firmar({ r: 'admin', v: db.auth.salt.slice(0, 10), exp: Date.now() + 7 * 24 * HORA });
function isAuthed(req) {
  const d = leerToken(req);
  return !!(d && d.r === 'admin' && db.auth && d.v === db.auth.salt.slice(0, 10));
}
const tokenCliente = c => firmar({ r: 'cli', id: c.id, v: c.salt.slice(0, 10), exp: Date.now() + 180 * 24 * HORA });
function clienteDe(req) {
  const d = leerToken(req);
  if (!d || d.r !== 'cli') return null;
  const c = db.clientes.find(x => x.id === d.id);
  return c && c.salt.slice(0, 10) === d.v ? c : null;
}

// ---- Límite de intentos (contra ataques de adivinar contraseñas) ----
const intentos = new Map();
function ipDe(req) { return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(); }
function excedido(req, tipo, max, ventanaMs) {
  const k = tipo + '|' + ipDe(req);
  const ahora = Date.now();
  let e = intentos.get(k);
  if (!e || e.fin < ahora) { e = { n: 0, fin: ahora + ventanaMs }; intentos.set(k, e); }
  e.n++;
  return e.n > max;
}
setInterval(() => { const a = Date.now(); for (const [k, e] of intentos) if (e.fin < a) intentos.delete(k); }, 10 * 60 * 1000).unref();
const MUCHOS = 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';

function newId(n = 6) { return crypto.randomBytes(n).toString('hex'); }
// Código corto y legible para la tarjeta (sin letras que se confunden)
function nuevoCodigo() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from(crypto.randomBytes(6), b => abc[b % abc.length]).join(''); }
  while (db.clientes.some(x => x.codigo === c));
  return c;
}

function publicData() {
  const { responsable, correoLegal, domicilioLegal, ...site } = db.site;
  return {
    site: Object.assign(site, { legalCompleto: !!(responsable && correoLegal) }),
    lealtad: db.lealtad,
    categorias: db.categorias,
    productos: db.productos.filter(p => p.visible !== false),
    galeria: db.galeria
  };
}
function legalData() {
  const s = db.site;
  return {
    nombre: s.nombre, responsable: s.responsable, correoLegal: s.correoLegal, domicilioLegal: s.domicilioLegal || s.direccion,
    whatsapp: s.whatsapp, legalActualizado: s.legalActualizado, lealtad: db.lealtad
  };
}
// Lo que ve el propio cliente de su tarjeta
function tarjeta(c) {
  return { id: c.id, codigo: c.codigo, nombre: c.nombre, telefono: c.telefono, sellos: c.sellos, canjes: c.canjes, creado: c.creado, lealtad: db.lealtad };
}
// Lo que ve el administrador (nunca la contraseña)
function clienteAdmin(c) {
  return {
    id: c.id, codigo: c.codigo, nombre: c.nombre, telefono: c.telefono, sellos: c.sellos, canjes: c.canjes,
    creado: c.creado, acepto: c.acepto, historial: (c.historial || []).slice(-15)
  };
}
function registrar(c, tipo) {
  c.historial = (c.historial || []).concat({ t: Date.now(), tipo }).slice(-60);
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req, limit = 200 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('Datos demasiado grandes')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('Datos inválidos')); }
    });
    req.on('error', reject);
  });
}

// Borra las fotos subidas que ya no usa ningún registro
function cleanUploads() {
  const used = new Set();
  const add = u => { if (u && u.startsWith('/uploads/')) used.add(path.basename(u)); };
  add(db.site.heroImagen);
  db.productos.forEach(p => (p.fotos || []).forEach(add));
  db.galeria.forEach(g => add(g.url));
  // Respeta las fotos recién subidas que aún no se guardan en ningún formulario
  const limite = Date.now() - 6 * HORA;
  if (mongo) {
    mongo.fotos.deleteMany({ _id: { $nin: [...used] }, creado: { $lt: new Date(limite) } })
      .catch(e => console.error('Error al limpiar fotos:', e.message));
    return;
  }
  for (const f of fs.readdirSync(UPLOADS)) {
    if (used.has(f)) continue;
    const p = path.join(UPLOADS, f);
    try { if (fs.statSync(p).mtimeMs < limite) fs.unlinkSync(p); } catch {}
  }
}

const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const fotosList = v => (Array.isArray(v) ? v.filter(u => typeof u === 'string' && u.startsWith('/uploads/')).slice(0, 12) : []);
const soloDigitos = v => String(v || '').replace(/\D/g, '');
const telefono10 = v => soloDigitos(v).slice(-10);

function origen(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  return proto + '://' + req.headers.host;
}

async function api(req, res, url) {
  const route = url.pathname.replace(/^\/api/, '');
  const m = req.method;
  let mm;

  // ================= Público =================
  if (m === 'GET' && route === '/catalogo') return send(res, 200, publicData());
  if (m === 'GET' && route === '/legal') return send(res, 200, legalData());

  // QR de una tarjeta: contiene el enlace que abre el sellado en el panel del administrador.
  // El código no es secreto: sin la sesión del administrador no se puede sellar.
  if (m === 'GET' && (mm = /^\/qr\/([A-Z0-9]{6})\.svg$/.exec(route))) {
    const svg = await QRCode.toString(origen(req) + '/admin?sellar=' + mm[1], {
      type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2f2c1d', light: '#ffffff' }
    });
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
    return res.end(svg);
  }

  if (m === 'GET' && route === '/estado') return send(res, 200, { configurado: !!db.auth, sesion: isAuthed(req) });

  if (m === 'POST' && route === '/configurar') {
    if (excedido(req, 'admin', 10, 15 * 60 * 1000)) return send(res, 429, { error: MUCHOS });
    if (db.auth) return send(res, 400, { error: 'La contraseña ya fue creada.' });
    const { password } = await readBody(req);
    if (typeof password !== 'string' || password.length < 8) return send(res, 400, { error: 'La contraseña debe tener al menos 8 caracteres.' });
    db.auth = hashPassword(password); await saveDb();
    return send(res, 200, { token: tokenAdmin() });
  }

  if (m === 'POST' && route === '/login') {
    if (excedido(req, 'admin', 10, 15 * 60 * 1000)) return send(res, 429, { error: MUCHOS });
    const { password } = await readBody(req);
    if (!checkPassword(password)) return send(res, 401, { error: 'Contraseña incorrecta.' });
    return send(res, 200, { token: tokenAdmin() });
  }

  // ---- Clientes (tarjeta de lealtad) ----
  if (route.startsWith('/cliente/')) {
    if (!db.lealtad.activo && route !== '/cliente/eliminar') return send(res, 403, { error: 'La tarjeta de lealtad no está disponible por el momento.' });

    if (m === 'POST' && route === '/cliente/registro') {
      if (excedido(req, 'registro', 5, HORA)) return send(res, 429, { error: MUCHOS });
      const b = await readBody(req);
      const nombre = str(b.nombre, 80);
      const tel = telefono10(b.telefono);
      if (nombre.length < 2) return send(res, 400, { error: 'Escribe tu nombre.' });
      if (tel.length !== 10) return send(res, 400, { error: 'Escribe tu teléfono a 10 dígitos.' });
      if (typeof b.password !== 'string' || b.password.length < 6) return send(res, 400, { error: 'La contraseña debe tener al menos 6 caracteres.' });
      if (b.acepto !== true) return send(res, 400, { error: 'Para crear tu cuenta necesitas aceptar el Aviso de privacidad y los Términos.' });
      if (db.clientes.some(c => c.telefono === tel)) return send(res, 400, { error: 'Ya existe una cuenta con ese teléfono. Entra con tu contraseña.' });
      const c = Object.assign({
        id: newId(8), codigo: nuevoCodigo(), nombre, telefono: tel, sellos: 0, canjes: 0, creado: Date.now(), historial: [],
        // Constancia de que aceptó el aviso de privacidad y los términos vigentes
        acepto: { fecha: Date.now(), version: db.site.legalActualizado || 'inicial' }
      }, hashPassword(b.password));
      db.clientes.push(c); await saveDb();
      return send(res, 200, { token: tokenCliente(c), tarjeta: tarjeta(c) });
    }

    if (m === 'POST' && route === '/cliente/entrar') {
      if (excedido(req, 'cliente', 10, 15 * 60 * 1000)) return send(res, 429, { error: MUCHOS });
      const b = await readBody(req);
      const c = db.clientes.find(x => x.telefono === telefono10(b.telefono));
      if (!c || !coincide(b.password, c)) return send(res, 401, { error: 'Teléfono o contraseña incorrectos.' });
      return send(res, 200, { token: tokenCliente(c), tarjeta: tarjeta(c) });
    }

    const c = clienteDe(req);
    if (!c) return send(res, 401, { error: 'Tu sesión terminó. Vuelve a entrar.' });

    if (m === 'GET' && route === '/cliente/yo') return send(res, 200, { tarjeta: tarjeta(c) });

    // Derecho de cancelación: el cliente puede borrar su cuenta y sus datos
    if (m === 'POST' && route === '/cliente/eliminar') {
      const b = await readBody(req);
      if (!coincide(b.password, c)) return send(res, 400, { error: 'La contraseña no es correcta.' });
      db.clientes = db.clientes.filter(x => x !== c); await saveDb();
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'Ruta no encontrada.' });
  }

  // ================= Solo administrador =================
  if (!isAuthed(req)) return send(res, 401, { error: 'Sesión expirada. Vuelve a entrar.' });

  if (m === 'POST' && route === '/logout') return send(res, 200, { ok: true });

  if (m === 'GET' && route === '/admin') {
    return send(res, 200, {
      site: db.site, lealtad: db.lealtad, categorias: db.categorias, productos: db.productos, galeria: db.galeria,
      clientes: db.clientes.map(clienteAdmin)
    });
  }

  if (m === 'POST' && route === '/password') {
    const { actual, nueva } = await readBody(req);
    if (!checkPassword(String(actual || ''))) return send(res, 400, { error: 'La contraseña actual no es correcta.' });
    if (typeof nueva !== 'string' || nueva.length < 8) return send(res, 400, { error: 'La nueva contraseña debe tener al menos 8 caracteres.' });
    db.auth = hashPassword(nueva); await saveDb();
    return send(res, 200, { ok: true, token: tokenAdmin() });
  }

  if (m === 'POST' && route === '/subir') {
    const { data } = await readBody(req, 25 * 1024 * 1024);
    const match = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(data || '');
    if (!match) return send(res, 400, { error: 'Formato de imagen no válido.' });
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const name = Date.now() + '-' + newId() + '.' + ext;
    await guardarFoto(name, Buffer.from(match[2], 'base64'), 'image/' + match[1]);
    return send(res, 200, { url: '/uploads/' + name });
  }

  if (m === 'PUT' && route === '/sitio') {
    const b = await readBody(req);
    const s = db.site;
    const legalAntes = [s.responsable, s.correoLegal, s.domicilioLegal].join('|');
    for (const k of CAMPOS_SITIO) if (k in b) s[k] = str(b[k]);
    if ('whatsapp' in b) s.whatsapp = soloDigitos(s.whatsapp);
    if ('navidad' in b) s.navidad = !!b.navidad;
    if ('heroImagen' in b) s.heroImagen = typeof b.heroImagen === 'string' && (b.heroImagen === '' || b.heroImagen.startsWith('/uploads/')) ? b.heroImagen : s.heroImagen;
    // La fecha de "última actualización" de los avisos cambia cuando cambian sus datos
    if ([s.responsable, s.correoLegal, s.domicilioLegal].join('|') !== legalAntes || !s.legalActualizado) {
      s.legalActualizado = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    }
    await saveDb(); cleanUploads();
    return send(res, 200, { site: s });
  }

  // ---- Tarjeta de lealtad ----
  if (m === 'PUT' && route === '/lealtad') {
    const b = await readBody(req);
    const meta = Math.round(Number(b.meta));
    if (!Number.isFinite(meta) || meta < 2 || meta > 30) return send(res, 400, { error: 'Los sellos necesarios deben ser entre 2 y 30.' });
    const activo = !!b.activo;
    const premio = str(b.premio, 200);
    if (activo && !premio) return send(res, 400, { error: 'Escribe cuál es el premio antes de activar la tarjeta.' });
    Object.assign(db.lealtad, { activo, meta, premio, condiciones: str(b.condiciones, 1500) });
    await saveDb();
    return send(res, 200, db.lealtad);
  }
  if (m === 'GET' && (mm = /^\/clientes\/codigo\/([A-Za-z0-9]{6})$/.exec(route))) {
    const c = db.clientes.find(x => x.codigo === mm[1].toUpperCase());
    return c ? send(res, 200, clienteAdmin(c)) : send(res, 404, { error: 'No existe una tarjeta con ese código.' });
  }
  if ((mm = /^\/clientes\/(\w+)(?:\/(sello|quitar|canjear|password))?$/.exec(route))) {
    const c = db.clientes.find(x => x.id === mm[1]);
    if (!c) return send(res, 404, { error: 'Cliente no encontrado.' });
    const accion = mm[2];
    if (m === 'DELETE' && !accion) {
      db.clientes = db.clientes.filter(x => x !== c); await saveDb();
      return send(res, 200, { ok: true });
    }
    if (m === 'POST' && accion === 'sello') {
      const b = await readBody(req);
      // Evita sellar dos veces por accidente (por ejemplo, al escanear dos veces seguidas)
      const ultimo = (c.historial || []).filter(h => h.tipo === 'sello').pop();
      if (ultimo && Date.now() - ultimo.t < 2 * 60 * 1000 && b.confirmar !== true) {
        return send(res, 409, { error: 'Esta tarjeta se selló hace menos de 2 minutos.', repetido: true });
      }
      c.sellos += 1; registrar(c, 'sello'); await saveDb();
      return send(res, 200, clienteAdmin(c));
    }
    if (m === 'POST' && accion === 'quitar') {
      if (c.sellos < 1) return send(res, 400, { error: 'La tarjeta no tiene sellos.' });
      c.sellos -= 1; registrar(c, 'quitar'); await saveDb();
      return send(res, 200, clienteAdmin(c));
    }
    if (m === 'POST' && accion === 'canjear') {
      if (c.sellos < db.lealtad.meta) return send(res, 400, { error: 'Aún no completa los sellos para el premio.' });
      c.sellos -= db.lealtad.meta; c.canjes += 1; registrar(c, 'canje'); await saveDb();
      return send(res, 200, clienteAdmin(c));
    }
    // Si el cliente olvidó su contraseña, el administrador le asigna una nueva en persona
    if (m === 'POST' && accion === 'password') {
      const { nueva } = await readBody(req);
      if (typeof nueva !== 'string' || nueva.length < 6) return send(res, 400, { error: 'La contraseña debe tener al menos 6 caracteres.' });
      Object.assign(c, hashPassword(nueva)); await saveDb();
      return send(res, 200, { ok: true });
    }
  }

  // ---- Categorías ----
  if (m === 'POST' && route === '/categorias') {
    const { nombre } = await readBody(req);
    const n = str(nombre, 80);
    if (!n) return send(res, 400, { error: 'Escribe un nombre.' });
    const c = { id: newId(), nombre: n };
    db.categorias.push(c); await saveDb();
    return send(res, 200, c);
  }
  if ((mm = /^\/categorias\/(\w+)$/.exec(route))) {
    const i = db.categorias.findIndex(c => c.id === mm[1]);
    if (i < 0) return send(res, 404, { error: 'No encontrada.' });
    if (m === 'PUT') {
      const { nombre } = await readBody(req);
      const n = str(nombre, 80);
      if (!n) return send(res, 400, { error: 'Escribe un nombre.' });
      db.categorias[i].nombre = n; await saveDb();
      return send(res, 200, db.categorias[i]);
    }
    if (m === 'DELETE') {
      const id = db.categorias[i].id;
      db.categorias.splice(i, 1);
      db.productos.forEach(p => { if (p.categoria === id) p.categoria = ''; });
      await saveDb();
      return send(res, 200, { ok: true });
    }
  }
  if (m === 'PUT' && route === '/categorias-orden') {
    const { ids } = await readBody(req);
    if (Array.isArray(ids)) { db.categorias.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); await saveDb(); }
    return send(res, 200, { ok: true });
  }

  // ---- Productos ----
  function productoDesde(b, base = {}) {
    const precio = b.precio === '' || b.precio == null ? null : Number(b.precio);
    return Object.assign(base, {
      nombre: str(b.nombre, 120),
      descripcion: str(b.descripcion, 2000),
      precio: Number.isFinite(precio) && precio >= 0 ? Math.round(precio * 100) / 100 : null,
      categoria: db.categorias.some(c => c.id === b.categoria) ? b.categoria : '',
      fotos: fotosList(b.fotos),
      visible: b.visible !== false,
      disponible: b.disponible !== false,
      destacado: !!b.destacado,
      temporada: !!b.temporada
    });
  }
  if (m === 'POST' && route === '/productos') {
    const b = await readBody(req);
    if (!str(b.nombre)) return send(res, 400, { error: 'El producto necesita un nombre.' });
    const p = productoDesde(b, { id: newId(), creado: Date.now() });
    db.productos.unshift(p); await saveDb();
    return send(res, 200, p);
  }
  if ((mm = /^\/productos\/(\w+)$/.exec(route))) {
    const i = db.productos.findIndex(p => p.id === mm[1]);
    if (i < 0) return send(res, 404, { error: 'No encontrado.' });
    if (m === 'PUT') {
      const b = await readBody(req);
      if (!str(b.nombre)) return send(res, 400, { error: 'El producto necesita un nombre.' });
      productoDesde(b, db.productos[i]); await saveDb(); cleanUploads();
      return send(res, 200, db.productos[i]);
    }
    if (m === 'DELETE') {
      db.productos.splice(i, 1); await saveDb(); cleanUploads();
      return send(res, 200, { ok: true });
    }
  }
  if (m === 'PUT' && route === '/productos-orden') {
    const { ids } = await readBody(req);
    if (Array.isArray(ids)) { db.productos.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); await saveDb(); }
    return send(res, 200, { ok: true });
  }

  // ---- Galería ----
  if (m === 'POST' && route === '/galeria') {
    const { url: u, texto } = await readBody(req);
    if (!fotosList([u]).length) return send(res, 400, { error: 'Foto no válida.' });
    const g = { id: newId(), url: u, texto: str(texto, 200) };
    db.galeria.unshift(g); await saveDb();
    return send(res, 200, g);
  }
  if ((mm = /^\/galeria\/(\w+)$/.exec(route))) {
    const i = db.galeria.findIndex(g => g.id === mm[1]);
    if (i < 0) return send(res, 404, { error: 'No encontrada.' });
    if (m === 'PUT') {
      const { texto } = await readBody(req);
      db.galeria[i].texto = str(texto, 200); await saveDb();
      return send(res, 200, db.galeria[i]);
    }
    if (m === 'DELETE') {
      db.galeria.splice(i, 1); await saveDb(); cleanUploads();
      return send(res, 200, { ok: true });
    }
  }

  return send(res, 404, { error: 'Ruta no encontrada.' });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8'
};

async function serveFoto(res, url) {
  const nombre = path.basename(decodeURIComponent(url.pathname));
  const f = /^[\w.-]+$/.test(nombre) ? await leerFoto(nombre) : null;
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
  res.writeHead(200, { 'Content-Type': f.tipo, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': f.data.length });
  res.end(f.data);
}

// Direcciones amigables de las páginas
const PAGINAS = {
  '/': '/index.html', '/admin': '/admin.html', '/tarjeta': '/tarjeta.html',
  '/privacidad': '/legal.html', '/terminos': '/legal.html'
};

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  p = PAGINAS[p] || p;
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

// Cabeceras de seguridad para todas las respuestas
function seguridad(req, res) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com", "img-src 'self' data: blob:", "connect-src 'self'", "media-src 'self' blob:",
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (String(req.headers['x-forwarded-proto'] || '').startsWith('https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  seguridad(req, res);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/uploads/')) return await serveFoto(res, url);
    serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) send(res, 400, { error: e.message || 'Error' });
  }
});

(async () => {
  if (MONGODB_URI) {
    if (!MONGODB_PASSWORD || /db_password|CONTRASENA/.test(MONGODB_PASSWORD)) {
      console.log('MongoDB: falta la contraseña real en MONGODB_PASSWORD');
    }
    const { MongoClient } = require('mongodb');
    const cliente = new MongoClient(MONGODB_URI);
    await cliente.connect();
    const base = cliente.db(process.env.MONGODB_DB || 'deraiz');
    mongo = { estado: base.collection('estado'), fotos: base.collection('fotos') };
    console.log('Conectado a MongoDB');
  }
  db = await loadDb();
  // Clave para firmar sesiones; se crea una sola vez y se guarda
  if (!db.secreto) { db.secreto = crypto.randomBytes(32).toString('hex'); await saveDb(); }
  servidor.listen(PORT, () => {
    console.log('De Raíz Florería en http://localhost:' + PORT);
    console.log('Panel de administración en http://localhost:' + PORT + '/admin');
  });
})().catch(e => { console.error('No se pudo iniciar:', e.message); process.exit(1); });
