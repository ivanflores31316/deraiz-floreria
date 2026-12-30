// De Raíz Florería — servidor.
// Uso: node server.js   (puerto 3000 por defecto, o variable PORT)
// Con la variable MONGODB_URI guarda datos y fotos en MongoDB (para la nube);
// sin ella los guarda en archivos locales (data/ y public/uploads/).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const webpush = require('web-push');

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
    // Temporada activa: decoración y aviso ('ninguna', 'navidad', 'sanvalentin', 'madres')
    temporada: 'navidad',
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
  envios: { recoger: true, zonas: [], horario: '', anticipacion: 0, notas: '' },
  categorias: [],
  ocasiones: [],
  extras: [],
  testimonios: [],
  // Fechas especiales apartadas por los clientes (con anticipo)
  agenda: { activo: false, anticipo: 50, politica: '' },
  apartados: [],
  folio: 0,
  // Pedidos del carrito, con su seguimiento
  pedidos: [],
  folioPedido: 0,
  // Mensajes que se abren con el código del ramo (carta y canción)
  mensajes: [],
  productos: [],
  galeria: [],
  clientes: [],
  // Punto de venta e inventario
  caja: { ganancia: 100, clave: null, insumos: [], recetas: {}, movs: [], ventas: [], folioVenta: 0 },
  auth: null,
  secreto: '',
  vapid: null
};
const TEMPORADAS = ['ninguna', 'navidad', 'sanvalentin', 'madres'];

function normalizar(d) {
  if (!d) d = JSON.parse(JSON.stringify(DEFAULT_DB));
  delete d._id;
  d.site = Object.assign({}, DEFAULT_DB.site, d.site);
  d.lealtad = Object.assign({}, DEFAULT_DB.lealtad, d.lealtad);
  d.envios = Object.assign({}, DEFAULT_DB.envios, d.envios);
  if (!Array.isArray(d.envios.zonas)) d.envios.zonas = [];
  for (const k of ['categorias', 'productos', 'galeria', 'clientes', 'ocasiones', 'extras', 'testimonios', 'apartados', 'pedidos', 'mensajes']) if (!Array.isArray(d[k])) d[k] = [];
  d.agenda = Object.assign({}, DEFAULT_DB.agenda, d.agenda);
  if (!Number.isFinite(d.folio)) d.folio = 0;
  if (!Number.isFinite(d.folioPedido)) d.folioPedido = 0;
  // Cada apartado tiene su código de seguimiento e historial de estados
  d.apartados.forEach(a => {
    if (!a.codigo) a.codigo = crypto.randomBytes(8).toString('base64url');
    if (!Array.isArray(a.historial)) a.historial = [{ estado: a.estado, t: a.creado }];
  });
  // Antes solo existía el interruptor navideño
  if ('navidad' in d.site) {
    if (!TEMPORADAS.includes(d.site.temporada) || d.site.temporada === DEFAULT_DB.site.temporada) d.site.temporada = d.site.navidad === false ? 'ninguna' : 'navidad';
    delete d.site.navidad;
  }
  if (!TEMPORADAS.includes(d.site.temporada)) d.site.temporada = 'ninguna';
  d.caja = Object.assign({}, DEFAULT_DB.caja, d.caja);
  for (const k of ['insumos', 'movs', 'ventas']) if (!Array.isArray(d.caja[k])) d.caja[k] = [];
  if (!d.caja.recetas || typeof d.caja.recetas !== 'object') d.caja.recetas = {};
  if (!Number.isFinite(d.caja.folioVenta)) d.caja.folioVenta = 0;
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
async function borrarArchivo(nombre) {
  try {
    if (mongo) await mongo.fotos.deleteOne({ _id: nombre });
    else fs.unlinkSync(path.join(UPLOADS, path.basename(nombre)));
  } catch (e) { console.error('No se pudo borrar un archivo:', e.message); }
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
    envios: db.envios,
    categorias: db.categorias,
    ocasiones: db.ocasiones,
    extras: db.extras.filter(x => x.activo !== false),
    productos: db.productos.filter(p => p.visible !== false),
    galeria: db.galeria,
    testimonios: db.testimonios.filter(t => t.visible !== false).map(({ id, nombre, texto, foto }) => ({ id, nombre, texto, foto })),
    pushClave: db.vapid ? db.vapid.publicKey : '',
    agenda: db.agenda
  };
}
function legalData() {
  const s = db.site;
  return {
    nombre: s.nombre, responsable: s.responsable, correoLegal: s.correoLegal, domicilioLegal: s.domicilioLegal || s.direccion,
    whatsapp: s.whatsapp, legalActualizado: s.legalActualizado, lealtad: db.lealtad, agenda: db.agenda
  };
}
// Lo que ve el propio cliente de su tarjeta
function tarjeta(c) {
  return {
    id: c.id, codigo: c.codigo, nombre: c.nombre, telefono: c.telefono, sellos: c.sellos, canjes: c.canjes, creado: c.creado,
    promos: !!c.promos, avisos: (c.push || []).length, lealtad: db.lealtad
  };
}
// Lo que ve el administrador (nunca la contraseña)
function clienteAdmin(c) {
  return {
    id: c.id, codigo: c.codigo, nombre: c.nombre, telefono: c.telefono, sellos: c.sellos, canjes: c.canjes,
    creado: c.creado, acepto: c.acepto, promos: !!c.promos, promosFecha: c.promosFecha || null,
    avisos: (c.push || []).length, historial: (c.historial || []).slice(-15)
  };
}

// ---- Notificaciones en el teléfono (Web Push) ----
// Las claves se crean una sola vez y se guardan en la base de datos.
function prepararPush() {
  if (!db.vapid) db.vapid = webpush.generateVAPIDKeys();
  webpush.setVapidDetails('mailto:avisos@deraiz.invalid', db.vapid.publicKey, db.vapid.privateKey);
}
// Envía un aviso a todos los teléfonos que el cliente registró; quita los que ya no existen
async function avisar(c, titulo, texto, url = '/tarjeta') {
  if (!c.push || !c.push.length) return 0;
  const carga = JSON.stringify({ titulo, texto, url });
  let enviados = 0, cambios = false;
  for (const sub of c.push.slice()) {
    try { await webpush.sendNotification(sub, carga, { TTL: 60 * 60 * 24 * 3 }); enviados++; }
    catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { c.push = c.push.filter(x => x !== sub); cambios = true; }
      else console.error('Aviso no enviado:', e.statusCode || e.message);
    }
  }
  if (cambios) await saveDb();
  return enviados;
}
// ---- Fechas especiales (apartados) ----
const ESTADOS = ['pendiente', 'apartado', 'preparado', 'entregado', 'cancelado'];
const redondear = v => Math.round(v * 100) / 100;
// Arma el apartado con precios tomados del catálogo (nunca de lo que mande el navegador)
function armarApartado(b) {
  const errores = [];
  const nombre = str(b.nombre, 80), tel = telefono10(b.telefono), para = str(b.para, 80);
  if (nombre.length < 2) errores.push('Escribe tu nombre.');
  if (tel.length !== 10) errores.push('Escribe tu teléfono a 10 dígitos.');
  if (para.length < 2) errores.push('Escribe el nombre de quien recibe.');
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(b.fecha) ? b.fecha : '';
  const minimo = new Date(Date.now() + (db.envios.anticipacion || 0) * HORA).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const maximo = new Date(Date.now() + 366 * 24 * HORA).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  if (!fecha) errores.push('Elige la fecha.');
  else if (fecha < minimo) errores.push('Esa fecha ya no alcanza con la anticipación que necesitamos. Elige una fecha posterior.');
  else if (fecha > maximo) errores.push('Solo se puede apartar hasta con un año de anticipación.');
  if (b.acepto !== true) errores.push('Para apartar necesitas aceptar el Aviso de privacidad y los Términos.');

  // Ramo: uno del catálogo (con su tamaño) o un diseño especial a cotizar
  let producto = { id: '', nombre: 'Diseño especial (a cotizar)', op: '', precio: null };
  if (b.producto) {
    const p = db.productos.find(x => x.id === b.producto && x.visible !== false && x.disponible !== false);
    if (!p) errores.push('El ramo que elegiste ya no está disponible.');
    else {
      let precio = p.precio, op = '';
      if (p.opciones && p.opciones.length) {
        const o = p.opciones.find(x => x.nombre === b.op) || p.opciones[0];
        precio = o.precio; op = p.opciones.length > 1 ? o.nombre : '';
      }
      producto = { id: p.id, nombre: p.nombre, op, precio };
    }
  }
  const extras = (Array.isArray(b.extras) ? b.extras : []).map(id => db.extras.find(x => x.id === id && x.activo !== false))
    .filter(Boolean).slice(0, 12).map(x => ({ id: x.id, nombre: x.nombre, precio: x.precio }));

  // Entrega
  let entrega = { tipo: 'recoger', zona: '', costo: 0, direccion: '' };
  if (b.entrega && b.entrega !== 'recoger') {
    const z = db.envios.zonas.find(x => x.id === b.entrega);
    if (!z) errores.push('Elige una zona de entrega válida.');
    else {
      const dir = str(b.direccion, 300);
      if (dir.length < 5) errores.push('Escribe la dirección de entrega.');
      entrega = { tipo: 'zona', zona: z.nombre, costo: z.costo, direccion: dir };
    }
  } else if (db.envios.recoger === false && db.envios.zonas.length) errores.push('Elige una zona de entrega.');

  const precios = [producto.precio, ...extras.map(x => x.precio)];
  const total = precios.some(v => v == null) ? null : redondear(precios.reduce((a, v) => a + v, 0) + entrega.costo);
  const anticipo = total == null ? null : redondear(total * db.agenda.anticipo / 100);
  return {
    errores,
    apartado: {
      cliente: { nombre, telefono: tel }, para, ocasion: str(b.ocasion, 60), fecha, horario: str(b.horario, 40),
      producto, extras, entrega, tarjeta: str(b.tarjeta, 300), notas: str(b.notas, 500), total, anticipo
    }
  };
}
// Datos personales de apartados y pedidos viejos: se borran a los 6 meses
// ---- Mensajes con código ----
// El código impreso o grabado nunca cambia; lo que se abre con él sí se puede editar.
// De cada enlace se saca la canción exacta y la dirección de su reproductor oficial.
function cancionDesde(v) {
  let u;
  try { u = new URL(str(v, 500)); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.port) return null;
  const h = u.hostname, partes = u.pathname.split('/').filter(Boolean);
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'].includes(h)) {
    const id = h === 'youtu.be' ? partes[0] : partes[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(partes[0]) ? partes[1] : '';
    return /^[\w-]{11}$/.test(id || '') ? { url: 'https://www.youtube.com/watch?v=' + id, inserto: 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&playsinline=1&rel=0', sitio: 'YouTube' } : null;
  }
  if (h === 'open.spotify.com') {
    const k = partes.indexOf('track'), id = k >= 0 ? partes[k + 1] : '';
    return /^[A-Za-z0-9]{22}$/.test(id || '') ? { url: 'https://open.spotify.com/track/' + id, inserto: 'https://open.spotify.com/embed/track/' + id, sitio: 'Spotify' } : null;
  }
  if (h === 'music.apple.com' && (partes[1] === 'song' || (partes[1] === 'album' && /^\d+$/.test(u.searchParams.get('i') || '')))) {
    const cola = u.pathname + (partes[1] === 'album' ? '?i=' + u.searchParams.get('i') : '');
    return { url: 'https://music.apple.com' + cola, inserto: 'https://embed.music.apple.com' + cola, sitio: 'Apple Music' };
  }
  return null;
}
const enlaceMusica = v => (cancionDesde(v) || { url: '' }).url;

// Código para grabar o imprimir: contornos cerrados y rellenos, en milímetros y sin fondo.
// Los programas de láser no respetan el grosor de las líneas, así que no puede ir dibujado con trazos.
function qrRelleno(enlace, mm = 40) {
  const { size: n, data } = QRCode.create(enlace, { errorCorrectionLevel: 'M' }).modules;
  const lleno = (x, y) => x >= 0 && y >= 0 && x < n && y < n && !!data[y * n + x];
  const lados = new Map(), pon = (x, y, a, b) => { const k = x + ',' + y; if (!lados.has(k)) lados.set(k, []); lados.get(k).push([a, b]); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (lleno(x, y)) {
    if (!lleno(x, y - 1)) pon(x, y, x + 1, y);
    if (!lleno(x + 1, y)) pon(x + 1, y, x + 1, y + 1);
    if (!lleno(x, y + 1)) pon(x + 1, y + 1, x, y + 1);
    if (!lleno(x - 1, y)) pon(x, y + 1, x, y);
  }
  let d = '';
  while (lados.size) {
    const inicio = lados.keys().next().value;
    let [x, y] = inicio.split(',').map(Number), dx = 0, dy = 0;
    const puntos = [];
    do {
      const k = x + ',' + y, op = lados.get(k);
      // Donde dos cuadros se tocan por la esquina, se da la vuelta sobre el mismo cuadro
      const i = op.length > 1 && (dx || dy) ? op.findIndex(([a, b]) => a - x === -dy && b - y === dx) : 0;
      const [[a, b]] = op.splice(Math.max(i, 0), 1);
      if (!op.length) lados.delete(k);
      if (a - x !== dx || b - y !== dy) puntos.push(x + ' ' + y);
      dx = a - x; dy = b - y; x = a; y = b;
    } while (x + ',' + y !== inicio);
    d += 'M' + puntos.join('L') + 'Z';
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${mm}mm" height="${mm}mm" viewBox="0 0 ${n} ${n}"><path fill="#000000" fill-rule="evenodd" d="${d}"/></svg>`;
}
function mensajeDesde(b) {
  const c = b.cancion || {};
  const datos = {
    para: str(b.para, 60), de: str(b.de, 60), texto: str(b.texto, 1500), folio: str(b.folio, 20),
    foto: fotosList([b.foto])[0] || '',
    cancion: { titulo: str(c.titulo, 100), artista: str(c.artista, 100), url: enlaceMusica(c.url) },
    grabado: str(b.grabado, 40), grabadoFecha: str(b.grabadoFecha, 40), activo: b.activo !== false
  };
  let error = '';
  if (str(c.url, 500) && !datos.cancion.url) error = 'Pega el enlace de una sola canción de YouTube, Spotify o Apple Music (no de una búsqueda ni de una lista).';
  else if (datos.cancion.url && !datos.cancion.titulo) error = 'Escribe el nombre de la canción.';
  else if (datos.cancion.titulo && !datos.cancion.url) error = 'Falta el enlace de la canción.';
  else if (!datos.texto && !datos.cancion.url) error = 'Agrega una carta o una canción.';
  return { datos, error };
}
function limpiarApartados() {
  const limite = new Date(Date.now() - 183 * 24 * HORA).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const antes = db.apartados.length + db.pedidos.length;
  db.apartados = db.apartados.filter(a => a.fecha >= limite);
  db.pedidos = db.pedidos.filter(x => x.creado >= Date.now() - 183 * 24 * HORA);
  return antes !== db.apartados.length + db.pedidos.length;
}

// ---- Pedidos del carrito ----
const ESTADOS_PEDIDO = ['recibido', 'confirmado', 'preparando', 'en_camino', 'listo', 'entregado', 'cancelado'];
const codigoSeguimiento = () => crypto.randomBytes(8).toString('base64url');
function armarPedido(b) {
  const errores = [];
  const nombre = str(b.nombre, 80), tel = telefono10(b.telefono);
  if (nombre.length < 2) errores.push('Escribe tu nombre.');
  if (tel.length !== 10) errores.push('Escribe tu WhatsApp a 10 dígitos.');
  const lineas = [];
  for (const l of (Array.isArray(b.lineas) ? b.lineas : []).slice(0, 30)) {
    const p = db.productos.find(x => x.id === (l && l.id) && x.visible !== false && x.disponible !== false);
    if (!p) { errores.push('Uno de los productos ya no está disponible. Revisa tu pedido.'); break; }
    const cant = Math.max(1, Math.min(99, Math.round(Number(l.cant) || 1)));
    let precio = p.precio, op = '';
    if (p.opciones && p.opciones.length) {
      const o = p.opciones.find(x => x.nombre === l.op) || p.opciones[0];
      precio = o.precio; op = p.opciones.length > 1 ? o.nombre : '';
    }
    const extras = p.sinExtras ? [] : (Array.isArray(l.ex) ? l.ex : []).map(id => db.extras.find(x => x.id === id && x.activo !== false)).filter(Boolean);
    for (const x of extras) precio = precio == null || x.precio == null ? null : precio + x.precio;
    lineas.push({ id: p.id, nombre: p.nombre, op, extras: extras.map(x => x.nombre), cant, precio: precio == null ? null : redondear(precio) });
  }
  if (!lineas.length && !errores.length) errores.push('Tu pedido está vacío.');
  let entrega = { tipo: 'recoger', zona: '', costo: 0, direccion: '' };
  if (b.entrega && b.entrega !== 'recoger') {
    const z = db.envios.zonas.find(x => x.id === b.entrega);
    if (!z) errores.push('Elige una zona de entrega válida.');
    else {
      const dir = str(b.direccion, 300);
      if (dir.length < 5) errores.push('Escribe la dirección de entrega.');
      entrega = { tipo: 'zona', zona: z.nombre, costo: z.costo, direccion: dir };
    }
  }
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(b.fecha) ? b.fecha : '';
  const conPrecio = lineas.filter(l => l.precio != null);
  const total = redondear(conPrecio.reduce((a, l) => a + l.precio * l.cant, 0) + entrega.costo);
  return {
    errores,
    pedido: {
      cliente: { nombre, telefono: tel }, lineas, entrega, fecha, tarjeta: str(b.tarjeta, 300), notas: str(b.notas, 500),
      total, aConsultar: conPrecio.length < lineas.length
    }
  };
}
// ---- Ramo personalizado a partir de fotos de referencia ----
const COLORES = ['Blanco', 'Rosa', 'Rojo', 'Amarillo', 'Naranja', 'Morado', 'Azul', 'Verde', 'Pastel', 'Colores vivos'];
const fotoCliente = u => typeof u === 'string' && /^\/uploads\/ref-[\w.-]+$/.test(u);
function armarPersonalizado(b) {
  const errores = [];
  const nombre = str(b.nombre, 80), tel = telefono10(b.telefono);
  const fotos = (Array.isArray(b.fotos) ? b.fotos : []).filter(fotoCliente).slice(0, 3);
  if (!fotos.length) errores.push('Sube al menos una foto de referencia.');
  if (nombre.length < 2) errores.push('Escribe tu nombre.');
  if (tel.length !== 10) errores.push('Escribe tu WhatsApp a 10 dígitos.');
  const presupuesto = b.presupuesto === '' || b.presupuesto == null ? null : Math.round(Number(b.presupuesto));
  if (presupuesto !== null && (!Number.isFinite(presupuesto) || presupuesto < 0 || presupuesto > 1000000)) errores.push('Escribe un presupuesto válido.');
  let entrega = { tipo: 'recoger', zona: '', costo: 0, direccion: '' };
  if (b.entrega && b.entrega !== 'recoger') {
    const z = db.envios.zonas.find(x => x.id === b.entrega);
    if (!z) errores.push('Elige una zona de entrega válida.');
    else {
      const dir = str(b.direccion, 300);
      if (dir.length < 5) errores.push('Escribe la dirección de entrega.');
      entrega = { tipo: 'zona', zona: z.nombre, costo: z.costo, direccion: dir };
    }
  }
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(b.fecha) ? b.fecha : '';
  if (b.acepto !== true) errores.push('Para enviar tu solicitud necesitas aceptar el Aviso de privacidad y los Términos.');
  const colores = (Array.isArray(b.colores) ? b.colores : []).filter(c => COLORES.includes(c)).slice(0, 6);
  return {
    errores,
    pedido: {
      cliente: { nombre, telefono: tel },
      lineas: [{ id: '', nombre: 'Ramo personalizado', op: '', extras: [], cant: 1, precio: null }],
      personalizado: { fotos, descripcion: str(b.descripcion, 800), colores, presupuesto, ocasion: str(b.ocasion, 60) },
      entrega, fecha, tarjeta: str(b.tarjeta, 300), notas: '', total: null, aConsultar: true
    }
  };
}

// Lo que ve cualquiera con el enlace de seguimiento: sin teléfono ni dirección
function seguimientoPublico(x, tipo) {
  const base = { tipo, folio: x.folio, estado: x.estado, historial: x.historial || [], creado: x.creado, nombre: x.cliente.nombre.split(' ')[0],
    entrega: { tipo: x.entrega.tipo, zona: x.entrega.zona }, fecha: x.fecha, total: x.total };
  if (tipo === 'pedido') return Object.assign(base, {
    lineas: x.lineas.map(l => ({ cant: l.cant, nombre: l.nombre, detalle: [l.op, ...l.extras.map(e => 'con ' + e)].filter(Boolean).join(', ') })),
    aConsultar: x.aConsultar,
    personalizado: x.personalizado ? {
      fotos: x.personalizado.fotos, colores: x.personalizado.colores, presupuesto: x.personalizado.presupuesto,
      ocasion: x.personalizado.ocasion, descripcion: x.personalizado.descripcion
    } : null
  });
  return Object.assign(base, {
    horario: x.horario, ocasion: x.ocasion, para: x.para.split(' ')[0], anticipo: x.anticipo, anticipoPagado: (x.anticipoRecibido || 0) > 0,
    lineas: [{ cant: 1, nombre: x.producto.nombre, detalle: [x.producto.op, ...x.extras.map(e => 'con ' + e.nombre)].filter(Boolean).join(', ') }]
  });
}

function suscripcionValida(sub) {
  return sub && typeof sub.endpoint === 'string' && /^https:\/\//.test(sub.endpoint) && sub.endpoint.length < 1000 &&
    sub.keys && typeof sub.keys.p256dh === 'string' && typeof sub.keys.auth === 'string';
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
  db.extras.forEach(x => add(x.foto));
  db.testimonios.forEach(t => add(t.foto));
  db.productos.forEach(p => (p.fotos || []).forEach(add));
  db.galeria.forEach(g => add(g.url));
  db.pedidos.forEach(x => ((x.personalizado && x.personalizado.fotos) || []).forEach(add));
  db.mensajes.forEach(x => { add(x.foto); add(x.audio); });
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

// ================= Caja: punto de venta e inventario =================
// La empleada entra con la clave de la caja; el dueño con la contraseña del administrador.
// Solo el dueño agrega insumos y pone costos y precios.
const TIPOS_INSUMO = ['Flor', 'Relleno y follaje', 'Papel y cintas', 'Bases'];
const UNIDADES = ['tallo', 'vara', 'manojo', 'rama', 'pliego', 'metro', 'pieza', 'rollo'];
const MOTIVOS_MERMA = ['Se marchitó', 'Se rompió o maltrató', 'Muestra o regalo', 'Otro'];
const METODOS = ['efectivo', 'tarjeta', 'transferencia'];
const diaMx = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const esFlorInsumo = x => x.tipo === 'Flor' || x.tipo === 'Relleno y follaje';
const precioInsumo = x => esFlorInsumo(x) ? Math.round(x.costo * (1 + db.caja.ganancia / 100)) : (x.precio || 0);
const insumoConPrecio = x => esFlorInsumo(x) ? x.costo > 0 : x.precio > 0;
const insumo = id => db.caja.insumos.find(x => x.id === id);
const numero = (v, min, max) => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) && n >= min && n <= max ? n : null; };

const tokenCaja = () => firmar({ r: 'caja', v: db.caja.clave.salt.slice(0, 10), exp: Date.now() + 30 * 24 * HORA });
function rolCaja(req) {
  if (isAuthed(req)) return 'dueno';
  const d = leerToken(req);
  if (d && d.r === 'caja' && db.caja.clave && d.v === db.caja.clave.salt.slice(0, 10)) return 'empleada';
  return null;
}
function movCaja(rol, tipo, i, cant, nota, monto) {
  db.caja.movs.unshift({ t: Date.now(), tipo, i: i || '', nombre: i && insumo(i) ? insumo(i).nombre : '', unidad: i && insumo(i) ? insumo(i).unidad : '',
    cant: cant || 0, nota: nota || '', monto: redondear(monto || 0), quien: rol === 'dueno' ? 'Dueño' : 'Florista' });
  if (db.caja.movs.length > 3000) db.caja.movs.length = 3000;
}
// Precio y clave de receta de un producto del catálogo según su tamaño
function precioProducto(p, op) {
  if (p.opciones && p.opciones.length) {
    const o = p.opciones.find(x => x.nombre === op) || (p.opciones.length === 1 ? p.opciones[0] : null);
    return o ? { op: p.opciones.length > 1 ? o.nombre : '', precio: o.precio, k: p.id + '|' + o.nombre } : null;
  }
  return { op: '', precio: p.precio, k: p.id + '|' };
}
const clavesReceta = () => db.productos.flatMap(p => p.opciones && p.opciones.length ? p.opciones.map(o => p.id + '|' + o.nombre) : [p.id + '|']);

// Pedidos de la página y fechas agendadas que faltan por cobrar
function porCobrar() {
  const l = [];
  db.pedidos.forEach(x => {
    if (x.pagado || x.estado === 'cancelado' || !(x.total > 0)) return;
    const pendiente = redondear(x.total - (x.cobrado || 0));
    if (pendiente <= 0) return;
    l.push({ tipo: 'pedido', id: x.id, folio: x.folio, nombre: x.cliente.nombre, monto: pendiente, accion: x.cobrado ? 'Cobrar resto' : 'Cobrar pedido',
      detalle: x.lineas.map(y => y.cant + ' ' + y.nombre + (y.op ? ' ' + y.op : '')).join(', ') + (x.fecha ? ' · para el ' + x.fecha + (x.hora ? ' a las ' + x.hora : '') : '') });
  });
  db.apartados.forEach(a => {
    if (a.total == null || ['entregado', 'cancelado'].includes(a.estado)) return;
    const recibido = a.anticipoRecibido || 0;
    const detalle = `${a.producto.nombre}${a.producto.op ? ' ' + a.producto.op : ''} · para el ${a.fecha}`;
    if (recibido < (a.anticipo || 0)) l.push({ tipo: 'anticipo', id: a.id, folio: a.folio, nombre: a.cliente.nombre, monto: redondear(a.anticipo - recibido), accion: 'Cobrar anticipo', detalle });
    else if (recibido < a.total) l.push({ tipo: 'saldo', id: a.id, folio: a.folio, nombre: a.cliente.nombre, monto: redondear(a.total - recibido), accion: 'Cobrar resto', detalle });
  });
  return l;
}

// Reparte un presupuesto en tallos: un tallo de cada flor por turno, relleno 1 por cada 3 flores
function repartirRamo(presupuesto, ids) {
  const env = db.caja.insumos.filter(x => !esFlorInsumo(x) && x.base > 0 && insumoConPrecio(x));
  let resto = presupuesto - env.reduce((a, x) => a + precioInsumo(x) * x.base, 0);
  const flores = ids.map(insumo).filter(x => x && esFlorInsumo(x) && insumoConPrecio(x));
  const cant = {}; flores.forEach(x => { cant[x.id] = 0; });
  const esRelleno = x => x.tipo === 'Relleno y follaje';
  const hayFlor = flores.some(x => !esRelleno(x));
  const tope = () => Math.ceil(flores.filter(x => !esRelleno(x)).reduce((a, x) => a + cant[x.id], 0) / 3);
  for (const fase of [1, 2]) {
    let puso = true;
    while (puso) {
      puso = false;
      for (const x of flores) {
        if (fase === 1 && hayFlor && esRelleno(x) && cant[x.id] >= tope()) continue;
        if (precioInsumo(x) <= resto) { cant[x.id]++; resto -= precioInsumo(x); puso = true; }
      }
    }
  }
  return [...flores.filter(x => cant[x.id] > 0).map(x => ({ i: x.id, c: cant[x.id] })), ...env.map(x => ({ i: x.id, c: x.base }))];
}
const ESTADOS_TEXTO = { recibido: 'Recibido', confirmado: 'Confirmado', preparando: 'Preparando', en_camino: 'En camino', listo: 'Listo para recoger',
  entregado: 'Entregado', cancelado: 'Cancelado', pendiente: 'Falta anticipo', apartado: 'Apartado', preparado: 'Preparado' };
function pedidosCaja() {
  const hoy = diaMx(), l = [];
  const vigente = (estado, t) => !['entregado', 'cancelado'].includes(estado) || diaMx(t) === hoy;
  db.pedidos.forEach(x => {
    const ultimo = (x.historial || []).slice(-1)[0];
    if (!vigente(x.estado, ultimo ? ultimo.t : x.creado)) return;
    l.push({ tipo: 'pedido', id: x.id, folio: x.folio, codigo: x.codigo, origen: x.origen === 'caja' ? 'Caja' : 'Tienda en línea',
      nombre: x.cliente.nombre, telefono: x.cliente.telefono, fecha: x.fecha || '', hora: x.hora || '', estado: x.estado,
      entrega: x.entrega, detalle: x.personalizado ? 'Ramo personalizado' + (x.personalizado.descripcion ? ': ' + x.personalizado.descripcion : '') : x.lineas.map(y => y.cant + ' ' + y.nombre + (y.op ? ' (' + y.op + ')' : '')).join(', '),
      receta: (x.receta || []).filter(r => insumo(r.i)).map(r => ({ c: r.c, nombre: insumo(r.i).nombre, unidad: insumo(r.i).unidad })),
      tarjeta: x.tarjeta || '', notas: x.notas || '', total: x.total, pendiente: x.total > 0 && !x.pagado ? redondear(x.total - (x.cobrado || 0)) : 0 });
  });
  db.apartados.forEach(a => {
    const ultimo = (a.historial || []).slice(-1)[0];
    if (!vigente(a.estado, ultimo ? ultimo.t : a.creado)) return;
    l.push({ tipo: 'apartado', id: a.id, folio: a.folio, codigo: a.codigo, origen: 'Fecha agendada', nombre: a.cliente.nombre, telefono: a.cliente.telefono,
      fecha: a.fecha, hora: a.horario || '', estado: a.estado, entrega: a.entrega, receta: [],
      detalle: `${a.producto.nombre}${a.producto.op ? ' (' + a.producto.op + ')' : ''}${a.extras.length ? ' con ' + a.extras.map(e => e.nombre).join(', ') : ''} · para ${a.para}`,
      tarjeta: a.tarjeta || '', notas: a.notas || '', total: a.total, pendiente: a.total == null ? 0 : redondear(a.total - (a.anticipoRecibido || 0)) });
  });
  return l.sort((a, b) => (a.fecha || '9999') .localeCompare(b.fecha || '9999') || (a.hora || '99').localeCompare(b.hora || '99'));
}
// Descuenta del inventario las flores de un pedido de la caja cuando ya se armó
function descontarPedido(x, rol) {
  if (x.descontado || !(x.receta || []).length) return;
  x.descontado = true;
  x.receta.forEach(r => { const y = insumo(r.i); if (!y) return; y.stock = Math.max(0, redondear(y.stock - r.c)); movCaja(rol, 'Pedido armado', y.id, -r.c, x.folio); });
}

function datosCaja(rol) {
  const dueno = rol === 'dueno', hoy = diaMx(), mes = hoy.slice(0, 7);
  const mermas = db.caja.movs.filter(x => x.tipo === 'Merma' && diaMx(x.t).slice(0, 7) === mes);
  return {
    dueno, claveCreada: !!db.caja.clave,
    ganancia: dueno ? db.caja.ganancia : null,
    productos: db.productos.filter(p => p.visible !== false).map(p => ({
      id: p.id, nombre: p.nombre, precio: p.precio, opciones: (p.opciones || []).map(o => ({ nombre: o.nombre, precio: o.precio })), foto: (p.fotos || [])[0] || ''
    })),
    lealtad: { activo: db.lealtad.activo, meta: db.lealtad.meta },
    insumos: db.caja.insumos.map(x => Object.assign({ id: x.id, nombre: x.nombre, tipo: x.tipo, unidad: x.unidad, stock: x.stock, minimo: x.minimo,
      venta: insumoConPrecio(x) ? precioInsumo(x) : 0, base: x.base || 0 }, dueno ? { costo: x.costo, precio: x.precio || 0 } : {})),
    recetas: db.caja.recetas,
    porCobrar: porCobrar(),
    // Lo vendido en dinero solo lo ve el dueño
    ventas: dueno ? db.caja.ventas.filter(v => v.dia === hoy) : [],
    pedidos: pedidosCaja(),
    envios: { recoger: db.envios.recoger !== false, zonas: db.envios.zonas.map(z => ({ id: z.id, nombre: z.nombre, costo: z.costo })) },
    mermasMes: { n: mermas.length, monto: dueno ? redondear(mermas.reduce((a, x) => a + x.monto, 0)) : null }
  };
}

async function apiCaja(req, res, route, m) {
  let mm;
  if (m === 'POST' && route === '/caja/entrar') {
    if (excedido(req, 'caja', 10, 15 * 60 * 1000)) return send(res, 429, { error: MUCHOS });
    const { clave } = await readBody(req);
    if (!db.caja.clave) return send(res, 400, { error: 'El dueño todavía no crea la clave de florista.' });
    if (!coincide(clave, db.caja.clave)) return send(res, 401, { error: 'Clave incorrecta.' });
    return send(res, 200, { token: tokenCaja() });
  }
  if (m === 'GET' && route === '/caja/estado') return send(res, 200, { claveCreada: !!db.caja.clave, rol: rolCaja(req) });

  const rol = rolCaja(req);
  if (!rol) return send(res, 401, { error: 'Sesión expirada. Vuelve a entrar.' });
  const dueno = rol === 'dueno';
  const listo = async () => { await saveDb(); return send(res, 200, datosCaja(rol)); };

  if (m === 'GET' && route === '/caja/datos') return send(res, 200, datosCaja(rol));

  // ---- Tarjeta de lealtad ----
  if (m === 'GET' && route === '/caja/cliente') {
    if (excedido(req, 'caja-cliente', 60, 15 * 60 * 1000)) return send(res, 429, { error: MUCHOS });
    const q = String(new URL(req.url, 'http://x').searchParams.get('q') || '').trim();
    const tel = telefono10(q);
    const c = db.clientes.find(x => x.codigo === q.toUpperCase() || (tel.length === 10 && x.telefono === tel));
    if (!c) return send(res, 404, { error: 'No encontramos esa tarjeta.' });
    return send(res, 200, { codigo: c.codigo, nombre: c.nombre, sellos: c.sellos, meta: db.lealtad.meta });
  }

  // ---- Cobrar ----
  if (m === 'POST' && route === '/caja/venta') {
    const b = await readBody(req);
    const lineas = [], consumo = {}, cobros = [];
    const error = t => send(res, 400, { error: t });
    for (const l of (Array.isArray(b.lineas) ? b.lineas : []).slice(0, 40)) {
      if (!l || typeof l !== 'object') continue;
      const cant = Math.max(1, Math.min(99, Math.round(Number(l.cant) || 1)));
      if (l.tipo === 'producto') {
        const p = db.productos.find(x => x.id === l.id);
        const pp = p && precioProducto(p, l.op);
        if (!pp) return error('Uno de los productos ya no existe. Vuelve a agregarlo.');
        if (pp.precio == null) return error(`${p.nombre} no tiene precio. Cóbralo como venta libre.`);
        lineas.push({ nombre: p.nombre, detalle: pp.op, precio: pp.precio, cant });
        (db.caja.recetas[pp.k] || []).forEach(r => { consumo[r.i] = (consumo[r.i] || 0) + r.c * cant; });
      } else if (l.tipo === 'libre') {
        const precio = numero(l.precio, 1, 100000);
        if (precio == null) return error('Escribe el precio de la venta libre.');
        lineas.push({ nombre: str(l.nombre, 80) || 'Venta libre', detalle: '', precio, cant });
      } else if (l.tipo === 'ramo') {
        let precio = 0; const items = [];
        for (const r of (Array.isArray(l.insumos) ? l.insumos : []).slice(0, 20)) {
          const x = r && insumo(r.i), c = r && numero(r.c, 0.5, 1000);
          if (!x || !c) continue;
          if (!insumoConPrecio(x)) return error(`${x.nombre} no tiene precio todavía.`);
          precio += precioInsumo(x) * c; items.push({ i: x.id, c });
          consumo[x.id] = (consumo[x.id] || 0) + c * cant;
        }
        const flores = items.filter(r => esFlorInsumo(insumo(r.i)));
        if (!flores.length) return error('El ramo no lleva flores.');
        lineas.push({ nombre: 'Ramo armado', detalle: flores.map(r => `${r.c} ${insumo(r.i).nombre.toLowerCase()}`).join(', '), precio: redondear(precio), cant, receta: items });
      } else if (['pedido', 'anticipo', 'saldo'].includes(l.tipo)) {
        if (cobros.some(x => x.id === l.id)) continue;
        const pc = porCobrar().find(x => x.tipo === l.tipo && x.id === l.id);
        if (!pc) return error('Ese cobro ya no está pendiente. Revisa «Por cobrar».');
        let monto = pc.monto, concepto = pc.accion.replace('Cobrar ', '');
        if (pc.tipo === 'pedido' && l.monto != null) {
          monto = numero(l.monto, 1, pc.monto);
          if (monto == null) return error(`El anticipo debe ser entre $1 y $${pc.monto}.`);
          if (monto < pc.monto) concepto = 'anticipo';
        }
        lineas.push({ nombre: `${pc.folio} · ${concepto}`, detalle: pc.nombre, precio: monto, cant: 1 });
        cobros.push(Object.assign({}, pc, { monto }));
      }
    }
    if (!lineas.length) return error('La venta está vacía.');
    // Si el inventario dice que no alcanza, se avisa antes de cobrar
    const faltan = Object.entries(consumo).map(([i, c]) => insumo(i) && insumo(i).stock < c ? `${insumo(i).nombre} (hay ${insumo(i).stock}, lleva ${c})` : '').filter(Boolean);
    if (faltan.length && b.forzar !== true) return send(res, 409, { error: 'Según el inventario no alcanza: ' + faltan.join(', ') + '.', faltan: true });

    const subtotal = redondear(lineas.reduce((a, l) => a + l.precio * l.cant, 0));
    let descuento = 0;
    const d = b.descuento || {};
    if (d.tipo === '%') { const v = numero(d.v, 1, 100); if (v) descuento = redondear(subtotal * v / 100); }
    if (d.tipo === '$') { const v = numero(d.v, 1, 100000); if (v) descuento = Math.min(subtotal, v); }
    const total = redondear(subtotal - descuento);
    if (!METODOS.includes(b.metodo)) return error('Elige cómo te pagaron.');
    let recibido = total, cambio = 0;
    if (b.metodo === 'efectivo') {
      recibido = numero(b.recibido, 0, 1000000);
      if (recibido == null || recibido < total) return error('Lo que te entregaron no alcanza para el total.');
      cambio = redondear(recibido - total);
    }
    let cliente = null, sello = null;
    if (b.cliente && db.lealtad.activo) {
      cliente = db.clientes.find(x => x.codigo === String(b.cliente));
      if (cliente && b.sello === true) {
        const ultimo = (cliente.historial || []).filter(h => h.tipo === 'sello').pop();
        if (!(ultimo && Date.now() - ultimo.t < 2 * 60 * 1000)) {
          cliente.sellos += 1; registrar(cliente, 'sello');
          const meta = db.lealtad.meta;
          sello = { sellos: cliente.sellos, meta };
          avisar(cliente, cliente.sellos >= meta ? 'Completaste tu tarjeta' : 'Recibiste un sello',
            cliente.sellos >= meta ? `Ya tienes ${cliente.sellos} sellos. Pasa por tu premio: ${db.lealtad.premio}.` : `Llevas ${cliente.sellos} de ${meta} sellos. Gracias por tu compra.`).catch(() => {});
        }
      }
    }
    db.caja.folioVenta += 1;
    const folio = 'V-' + String(db.caja.folioVenta).padStart(4, '0');
    for (const [i, c] of Object.entries(consumo)) {
      const x = insumo(i); if (!x) continue;
      x.stock = Math.max(0, redondear(x.stock - c));
      movCaja(rol, 'Venta', i, -c, folio);
    }
    for (const pc of cobros) {
      if (pc.tipo === 'pedido') {
        const x = db.pedidos.find(y => y.id === pc.id); if (!x) continue;
        x.cobrado = redondear((x.cobrado || 0) + pc.monto);
        if (x.cobrado >= x.total) x.pagado = folio;
      } else {
        const a = db.apartados.find(y => y.id === pc.id);
        if (!a) continue;
        a.anticipoRecibido = redondear((a.anticipoRecibido || 0) + pc.monto);
        if (a.estado === 'pendiente') { a.estado = 'apartado'; a.historial = (a.historial || []).concat({ estado: 'apartado', t: Date.now() }).slice(-20); }
      }
    }
    const venta = {
      folio, t: Date.now(), dia: diaMx(), lineas, subtotal, descuento, total, metodo: b.metodo, recibido, cambio,
      nota: str(b.nota, 200), cliente: cliente ? cliente.nombre : '', sello: !!sello, quien: dueno ? 'Dueño' : 'Florista',
      consumo, cobros: cobros.map(x => ({ tipo: x.tipo, id: x.id, monto: x.monto }))
    };
    db.caja.ventas.unshift(venta);
    const limite = diaMx(Date.now() - 400 * 24 * HORA);
    db.caja.ventas = db.caja.ventas.filter(v => v.dia >= limite);
    await saveDb();
    return send(res, 200, { venta, sello, datos: datosCaja(rol) });
  }

  // ---- Agendar un pedido desde la caja: queda junto con los de la tienda en línea ----
  if (m === 'POST' && route === '/caja/pedido') {
    const b = await readBody(req);
    const nombre = str(b.nombre, 80), tel = telefono10(b.telefono);
    if (nombre.length < 2) return send(res, 400, { error: 'Escribe el nombre del cliente.' });
    if (tel.length !== 10) return send(res, 400, { error: 'Escribe el celular a 10 dígitos.' });
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(b.fecha) ? b.fecha : '';
    if (!fecha || fecha < diaMx()) return send(res, 400, { error: 'Elige una fecha de hoy en adelante.' });
    const hora = /^([01]\d|2[0-3]):[0-5]\d$/.test(b.hora) ? b.hora : '';
    if (!hora) return send(res, 400, { error: 'Escribe la hora en que pasan o se entrega.' });
    const presupuesto = numero(b.presupuesto, 50, 100000);
    if (presupuesto == null) return send(res, 400, { error: 'Escribe el presupuesto (mínimo $50).' });
    let entrega = { tipo: 'recoger', zona: '', costo: 0, direccion: '' };
    if (b.entrega === 'domicilio') {
      const dir = str(b.direccion, 300);
      if (dir.length < 5) return send(res, 400, { error: 'Escribe la dirección de entrega.' });
      const z = db.envios.zonas.find(y => y.id === b.zona);
      if (db.envios.zonas.length && !z) return send(res, 400, { error: 'Elige la zona de entrega.' });
      entrega = { tipo: 'zona', zona: z ? z.nombre : 'A domicilio', costo: z ? z.costo : 0, direccion: dir };
    }
    const ids = (Array.isArray(b.flores) ? b.flores : []).filter(i => typeof i === 'string' && insumo(i) && esFlorInsumo(insumo(i))).slice(0, 12);
    const otras = str(b.otras, 200);
    if (!ids.length && !otras) return send(res, 400, { error: 'Elige las flores o escribe cuáles lleva.' });
    const flores = [...ids.map(i => insumo(i).nombre), ...(otras ? [otras] : [])];
    db.folioPedido += 1;
    const x = {
      id: newId(), folio: 'P-' + String(db.folioPedido).padStart(4, '0'), codigo: codigoSeguimiento(), creado: Date.now(),
      origen: 'caja', quien: dueno ? 'Dueño' : 'Florista', estado: 'confirmado', historial: [{ estado: 'confirmado', t: Date.now() }],
      cliente: { nombre, telefono: tel }, fecha, hora, entrega,
      lineas: [{ id: '', nombre: 'Ramo de ' + presupuesto.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }), op: flores.join(', '), extras: [], cant: 1, precio: presupuesto }],
      receta: repartirRamo(presupuesto, ids), tarjeta: str(b.tarjeta, 300), notas: str(b.notas, 500),
      total: redondear(presupuesto + entrega.costo), aConsultar: false, cobrado: 0
    };
    db.pedidos.unshift(x);
    movCaja(rol, 'Pedido agendado', '', 0, `${x.folio} · ${nombre} · ${fecha} ${hora}`, x.total);
    await saveDb();
    return send(res, 200, { pedido: { id: x.id, folio: x.folio, codigo: x.codigo, total: x.total, fecha, hora, nombre, telefono: tel, entrega }, datos: datosCaja(rol) });
  }
  // Cambiar el estado de un pedido o fecha agendada desde la caja
  if (m === 'PUT' && (mm = /^\/caja\/pedidos\/(pedido|apartado)\/(\w+)$/.exec(route))) {
    const b = await readBody(req);
    const lista = mm[1] === 'pedido' ? db.pedidos : db.apartados;
    const x = lista.find(y => y.id === mm[2]);
    if (!x) return send(res, 404, { error: 'Ese pedido ya no existe.' });
    const validos = mm[1] === 'pedido' ? ESTADOS_PEDIDO : ESTADOS;
    if (!validos.includes(b.estado)) return send(res, 400, { error: 'Estado no válido.' });
    if (b.estado === 'cancelado' && !dueno) return send(res, 403, { error: 'Solo el dueño puede cancelar un pedido.' });
    if (x.estado !== b.estado) {
      x.historial = (x.historial || []).concat({ estado: b.estado, t: Date.now() }).slice(-20);
      x.estado = b.estado;
      if (['listo', 'en_camino', 'entregado'].includes(b.estado)) descontarPedido(x, rol);
      if (b.estado === 'cancelado' && x.descontado) {
        x.descontado = false;
        (x.receta || []).forEach(r => { const y = insumo(r.i); if (y) { y.stock = redondear(y.stock + r.c); movCaja(rol, 'Cancelación', y.id, r.c, x.folio); } });
      }
      movCaja(rol, 'Estado de pedido', '', 0, `${x.folio} · ${ESTADOS_TEXTO[b.estado] || b.estado}`);
    }
    return listo();
  }

  // Pedido o anticipo que ya se pagó por fuera de la caja (transferencia previa, etc.)
  if (m === 'POST' && route === '/caja/porcobrar/pagado') {
    const b = await readBody(req);
    const pc = porCobrar().find(x => x.tipo === b.tipo && x.id === b.id);
    if (!pc) return send(res, 404, { error: 'Ese cobro ya no está pendiente.' });
    if (pc.tipo === 'pedido') { const x = db.pedidos.find(y => y.id === pc.id); x.cobrado = x.total; x.pagado = 'fuera de caja'; }
    else {
      const a = db.apartados.find(y => y.id === pc.id);
      a.anticipoRecibido = redondear((a.anticipoRecibido || 0) + pc.monto);
      if (a.estado === 'pendiente') { a.estado = 'apartado'; a.historial = (a.historial || []).concat({ estado: 'apartado', t: Date.now() }).slice(-20); }
    }
    movCaja(rol, 'Pagado fuera de caja', '', 0, `${pc.folio} · ${pc.nombre}`, pc.monto);
    return listo();
  }

  // ---- Inventario: lo hacen la empleada y el dueño ----
  if (m === 'POST' && route === '/caja/entrada') {
    const b = await readBody(req);
    const x = insumo(b.i), c = numero(b.cant, 0.5, 100000);
    if (!x) return send(res, 404, { error: 'Ese insumo ya no existe.' });
    if (!c) return send(res, 400, { error: 'Escribe cuántos llegaron.' });
    const total = dueno ? numero(b.total, 0, 1000000) : null;
    if (total) x.costo = redondear((x.stock * x.costo + total) / (x.stock + c)); // costo promedio
    x.stock = redondear(x.stock + c);
    movCaja(rol, 'Entrada', x.id, c, str(b.proveedor, 80), total || 0);
    return listo();
  }
  if (m === 'POST' && route === '/caja/merma') {
    const b = await readBody(req);
    const x = insumo(b.i), c = numero(b.cant, 0.5, 100000);
    if (!x) return send(res, 404, { error: 'Ese insumo ya no existe.' });
    if (!c || c > x.stock) return send(res, 400, { error: `Escribe una cantidad entre 1 y ${x.stock}.` });
    x.stock = redondear(x.stock - c);
    movCaja(rol, 'Merma', x.id, -c, MOTIVOS_MERMA.includes(b.motivo) ? b.motivo : 'Otro', c * x.costo);
    return listo();
  }
  if (m === 'POST' && route === '/caja/conteo') {
    const b = await readBody(req);
    for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 500)) {
      const x = it && insumo(it.i), v = it && numero(it.stock, 0, 100000);
      if (!x || v == null || v === x.stock) continue;
      movCaja(rol, 'Ajuste por conteo', x.id, redondear(v - x.stock), 'Conteo físico');
      x.stock = v;
    }
    return listo();
  }

  // ================= Solo el dueño =================
  if (!dueno) return send(res, 403, { error: 'Esto solo lo puede hacer el dueño.' });

  if (m === 'GET' && route === '/caja/movimientos') return send(res, 200, db.caja.movs.slice(0, 500));
  if (m === 'GET' && (mm = /^\/caja\/ventas\/(\d{4}-\d{2}-\d{2})$/.exec(route))) return send(res, 200, db.caja.ventas.filter(v => v.dia === mm[1]));

  if (m === 'POST' && (mm = /^\/caja\/ventas\/(V-\d+)\/cancelar$/.exec(route))) {
    const v = db.caja.ventas.find(x => x.folio === mm[1]);
    if (!v || v.cancelada) return send(res, 404, { error: 'Esa venta no existe o ya está cancelada.' });
    v.cancelada = true;
    for (const [i, c] of Object.entries(v.consumo || {})) { const x = insumo(i); if (x) { x.stock = redondear(x.stock + c); movCaja(rol, 'Cancelación', i, c, v.folio); } }
    for (const pc of v.cobros || []) {
      if (pc.tipo === 'pedido') { const x = db.pedidos.find(y => y.id === pc.id); if (x) { delete x.pagado; x.cobrado = Math.max(0, redondear((x.cobrado || 0) - pc.monto)); } }
      else { const a = db.apartados.find(y => y.id === pc.id); if (a) a.anticipoRecibido = Math.max(0, redondear((a.anticipoRecibido || 0) - pc.monto)); }
    }
    if (!Object.keys(v.consumo || {}).length) movCaja(rol, 'Cancelación', '', 0, v.folio, v.total);
    return listo();
  }

  if (m === 'PUT' && route === '/caja/clave') {
    const { clave } = await readBody(req);
    if (typeof clave !== 'string' || clave.length < 4 || clave.length > 40) return send(res, 400, { error: 'La clave debe tener al menos 4 caracteres.' });
    db.caja.clave = hashPassword(clave); // cierra la sesión de la caja en los demás aparatos
    movCaja(rol, 'Clave de florista', '', 0, 'Se creó o cambió la clave');
    return listo();
  }

  if (m === 'POST' && route === '/caja/insumo') {
    const b = await readBody(req);
    const nombre = str(b.nombre, 60);
    if (nombre.length < 2) return send(res, 400, { error: 'Escribe el nombre.' });
    if (!TIPOS_INSUMO.includes(b.tipo)) return send(res, 400, { error: 'Elige el tipo.' });
    if (!UNIDADES.includes(b.unidad)) return send(res, 400, { error: 'Elige cómo se cuenta.' });
    const cero = v => v === undefined || v === null || v === '' ? 0 : v;
    const stock = numero(cero(b.stock), 0, 100000), minimo = numero(cero(b.minimo), 0, 100000), costo = numero(cero(b.costo), 0, 100000), precio = numero(cero(b.precio), 0, 100000), base = numero(cero(b.base), 0, 100);
    if ([stock, minimo, costo, precio].some(v => v == null)) return send(res, 400, { error: 'Revisa las cantidades: deben ser números.' });
    let x = b.id ? insumo(b.id) : null;
    if (b.id && !x) return send(res, 404, { error: 'Ese insumo ya no existe.' });
    if (db.caja.insumos.some(y => y !== x && y.nombre.toLowerCase() === nombre.toLowerCase())) return send(res, 400, { error: 'Ya hay un insumo con ese nombre.' });
    if (!x) {
      x = { id: newId(4) }; db.caja.insumos.push(x);
      movCaja(rol, 'Insumo nuevo', x.id, stock, nombre);
    } else if (stock !== x.stock) movCaja(rol, 'Ajuste por conteo', x.id, redondear(stock - x.stock), 'Corrección del dueño');
    Object.assign(x, { nombre, tipo: b.tipo, unidad: b.unidad, stock, minimo, costo, precio: esFlorInsumo({ tipo: b.tipo }) ? 0 : precio, base: esFlorInsumo({ tipo: b.tipo }) ? 0 : (base || 0) });
    return listo();
  }
  if (m === 'DELETE' && (mm = /^\/caja\/insumo\/(\w+)$/.exec(route))) {
    const x = insumo(mm[1]);
    if (!x) return send(res, 404, { error: 'Ese insumo ya no existe.' });
    db.caja.insumos = db.caja.insumos.filter(y => y !== x);
    for (const k of Object.keys(db.caja.recetas)) db.caja.recetas[k] = db.caja.recetas[k].filter(r => r.i !== x.id);
    movCaja(rol, 'Insumo eliminado', '', 0, x.nombre);
    return listo();
  }

  if (m === 'PUT' && route === '/caja/precios') {
    const b = await readBody(req);
    if ('ganancia' in b) {
      const g = numero(b.ganancia, 0, 1000);
      if (g == null) return send(res, 400, { error: 'La ganancia debe ser un porcentaje entre 0 y 1000.' });
      if (g !== db.caja.ganancia) { movCaja(rol, 'Cambio de precio', '', 0, `Ganancia en flores: ${db.caja.ganancia}% → ${g}%`); db.caja.ganancia = g; }
    }
    for (const it of (Array.isArray(b.insumos) ? b.insumos : []).slice(0, 500)) {
      const x = it && insumo(it.id); if (!x) continue;
      for (const campo of ['costo', 'precio']) {
        if (!(campo in it)) continue;
        const v = numero(it[campo], 0, 100000);
        if (v == null || v === (x[campo] || 0)) continue;
        movCaja(rol, 'Cambio de precio', x.id, 0, `${campo === 'costo' ? 'Costo' : 'Precio fijo'}: $${x[campo] || 0} → $${v}`);
        x[campo] = v;
      }
    }
    for (const it of (Array.isArray(b.productos) ? b.productos : []).slice(0, 500)) {
      const p = it && db.productos.find(y => y.id === it.id); if (!p) continue;
      const v = numero(it.precio, 0, 1000000); if (v == null) continue;
      if (p.opciones && p.opciones.length) {
        const o = p.opciones.find(y => y.nombre === it.op); if (!o || o.precio === v) continue;
        movCaja(rol, 'Cambio de precio', '', 0, `${p.nombre} ${o.nombre}: $${o.precio} → $${v}`);
        o.precio = v;
      } else if (p.precio !== v) {
        movCaja(rol, 'Cambio de precio', '', 0, `${p.nombre}: $${p.precio == null ? 'a consultar' : p.precio} → $${v}`);
        p.precio = v;
      }
    }
    return listo();
  }

  if (m === 'PUT' && route === '/caja/receta') {
    const b = await readBody(req);
    if (!clavesReceta().includes(b.k)) return send(res, 404, { error: 'Ese producto ya no existe.' });
    const items = [];
    for (const r of (Array.isArray(b.items) ? b.items : []).slice(0, 30)) {
      const c = r && numero(r.c, 0.5, 1000);
      if (r && insumo(r.i) && c && !items.some(y => y.i === r.i)) items.push({ i: r.i, c });
    }
    if (items.length) db.caja.recetas[b.k] = items; else delete db.caja.recetas[b.k];
    return listo();
  }

  return send(res, 404, { error: 'No encontrado.' });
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
        acepto: { fecha: Date.now(), version: db.site.legalActualizado || 'inicial' },
        // Permiso opcional y aparte para recibir promociones
        promos: b.promos === true, promosFecha: b.promos === true ? Date.now() : null, push: []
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

    // El cliente decide si quiere recibir promociones (puede cambiarlo cuando quiera)
    if (m === 'PUT' && route === '/cliente/preferencias') {
      const b = await readBody(req);
      if (typeof b.promos === 'boolean' && b.promos !== !!c.promos) { c.promos = b.promos; c.promosFecha = Date.now(); await saveDb(); }
      return send(res, 200, { tarjeta: tarjeta(c) });
    }
    // Registrar o quitar este teléfono para recibir avisos
    if (route === '/cliente/push' && (m === 'POST' || m === 'DELETE')) {
      const { sub } = await readBody(req);
      if (!suscripcionValida(sub)) return send(res, 400, { error: 'No se pudo activar los avisos en este teléfono.' });
      c.push = (c.push || []).filter(x => x.endpoint !== sub.endpoint);
      if (m === 'POST') {
        c.push.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
        c.push = c.push.slice(-5);
      }
      await saveDb();
      if (m === 'POST') avisar(c, 'Avisos activados', 'Te avisaremos aquí cada vez que recibas un sello.').catch(() => {});
      return send(res, 200, { tarjeta: tarjeta(c) });
    }

    // Derecho de cancelación: el cliente puede borrar su cuenta y sus datos
    if (m === 'POST' && route === '/cliente/eliminar') {
      const b = await readBody(req);
      if (!coincide(b.password, c)) return send(res, 400, { error: 'La contraseña no es correcta.' });
      db.clientes = db.clientes.filter(x => x !== c); await saveDb();
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'Ruta no encontrada.' });
  }

  // ---- Apartar una fecha especial ----
  if (m === 'POST' && route === '/apartados') {
    if (!db.agenda.activo) return send(res, 403, { error: 'Por el momento no estamos apartando fechas en línea.' });
    if (excedido(req, 'apartar', 6, HORA)) return send(res, 429, { error: MUCHOS });
    const b = await readBody(req);
    if (b.sitio) return send(res, 200, { ok: true }); // campo trampa: lo llenan solo los robots
    const { errores, apartado } = armarApartado(b);
    if (errores.length) return send(res, 400, { error: errores[0] });
    db.folio += 1;
    const a = Object.assign({
      id: newId(), folio: 'F-' + String(db.folio).padStart(4, '0'), creado: Date.now(), estado: 'pendiente', anticipoRecibido: 0,
      codigo: codigoSeguimiento(), historial: [{ estado: 'pendiente', t: Date.now() }],
      notasInternas: '', acepto: { fecha: Date.now(), version: db.site.legalActualizado || 'inicial' }
    }, apartado);
    db.apartados.push(a); await saveDb();
    return send(res, 200, { folio: a.folio, codigo: a.codigo, total: a.total, anticipo: a.anticipo, porcentaje: db.agenda.anticipo });
  }

  // ---- Pedidos del carrito ----
  if (m === 'POST' && route === '/pedidos') {
    if (!db.site.whatsapp) return send(res, 403, { error: 'Los pedidos en línea no están disponibles por el momento.' });
    if (excedido(req, 'pedido', 10, HORA)) return send(res, 429, { error: MUCHOS });
    const b = await readBody(req);
    if (b.sitio) return send(res, 200, { ok: true }); // campo trampa: lo llenan solo los robots
    const { errores, pedido } = armarPedido(b);
    if (errores.length) return send(res, 400, { error: errores[0] });
    db.folioPedido += 1;
    const x = Object.assign({
      id: newId(), folio: 'P-' + String(db.folioPedido).padStart(4, '0'), codigo: codigoSeguimiento(), creado: Date.now(),
      estado: 'recibido', historial: [{ estado: 'recibido', t: Date.now() }], notasInternas: '',
      acepto: { fecha: Date.now(), version: db.site.legalActualizado || 'inicial' }
    }, pedido);
    db.pedidos.push(x); await saveDb();
    return send(res, 200, { folio: x.folio, codigo: x.codigo, total: x.total, aConsultar: x.aConsultar });
  }

  // ---- Ramo personalizado ----
  if (m === 'POST' && route === '/personalizado/foto') {
    if (excedido(req, 'foto-cliente', 20, HORA)) return send(res, 429, { error: MUCHOS });
    const { data } = await readBody(req, 6 * 1024 * 1024);
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(data || '');
    if (!match) return send(res, 400, { error: 'La foto debe ser JPG, PNG o WEBP.' });
    const buf = Buffer.from(match[2], 'base64');
    // Confirmar que de verdad es una imagen revisando sus primeros bytes
    const esJpg = buf[0] === 0xff && buf[1] === 0xd8, esPng = buf.slice(1, 4).toString() === 'PNG', esWebp = buf.slice(8, 12).toString() === 'WEBP';
    if (!(esJpg || esPng || esWebp) || buf.length > 4 * 1024 * 1024) return send(res, 400, { error: 'No pudimos leer esa foto. Prueba con otra.' });
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const name = 'ref-' + Date.now() + '-' + newId() + '.' + ext;
    await guardarFoto(name, buf, 'image/' + match[1]);
    return send(res, 200, { url: '/uploads/' + name });
  }
  if (m === 'POST' && route === '/personalizado') {
    if (!db.site.whatsapp) return send(res, 403, { error: 'Por el momento no estamos recibiendo solicitudes en línea.' });
    if (excedido(req, 'pedido', 10, HORA)) return send(res, 429, { error: MUCHOS });
    const b = await readBody(req);
    if (b.sitio) return send(res, 200, { ok: true }); // campo trampa: lo llenan solo los robots
    const { errores, pedido } = armarPersonalizado(b);
    if (errores.length) return send(res, 400, { error: errores[0] });
    db.folioPedido += 1;
    const x = Object.assign({
      id: newId(), folio: 'P-' + String(db.folioPedido).padStart(4, '0'), codigo: codigoSeguimiento(), creado: Date.now(),
      estado: 'recibido', historial: [{ estado: 'recibido', t: Date.now() }], notasInternas: '',
      acepto: { fecha: Date.now(), version: db.site.legalActualizado || 'inicial' }
    }, pedido);
    db.pedidos.push(x); await saveDb();
    return send(res, 200, { folio: x.folio, codigo: x.codigo });
  }

  // ---- Seguimiento público (con el código del enlace) ----
  if (m === 'GET' && (mm = /^\/seguimiento\/([\w-]{8,20})$/.exec(route))) {
    if (excedido(req, 'seguimiento', 120, HORA)) return send(res, 429, { error: MUCHOS });
    const x = db.pedidos.find(v => v.codigo === mm[1]);
    if (x) return send(res, 200, seguimientoPublico(x, 'pedido'));
    const a = db.apartados.find(v => v.codigo === mm[1]);
    if (a) return send(res, 200, seguimientoPublico(a, 'apartado'));
    return send(res, 404, { error: 'No encontramos ese pedido. Revisa el enlace.' });
  }

  // ---- Mensaje que se abre con el código del ramo ----
  if (m === 'GET' && (mm = /^\/mensaje\/([\w-]{11})$/.exec(route))) {
    if (excedido(req, 'mensaje', 120, HORA)) return send(res, 429, { error: MUCHOS });
    const x = db.mensajes.find(v => v.codigo === mm[1] && v.activo);
    if (!x) return send(res, 404, { error: 'Este mensaje no está disponible.' });
    return send(res, 200, { para: x.para, de: x.de, texto: x.texto, foto: x.foto, cancion: x.cancion.url ? Object.assign({}, x.cancion, cancionDesde(x.cancion.url)) : null });
  }

  if (route.startsWith('/caja/')) return await apiCaja(req, res, route, m);

  // ================= Solo administrador =================
  if (!isAuthed(req)) return send(res, 401, { error: 'Sesión expirada. Vuelve a entrar.' });

  if (m === 'POST' && route === '/logout') return send(res, 200, { ok: true });

  if (m === 'GET' && route === '/admin') {
    return send(res, 200, {
      site: db.site, lealtad: db.lealtad, envios: db.envios, categorias: db.categorias, ocasiones: db.ocasiones, extras: db.extras,
      testimonios: db.testimonios, productos: db.productos, galeria: db.galeria, clientes: db.clientes.map(clienteAdmin),
      agenda: db.agenda, apartados: db.apartados, pedidos: db.pedidos, mensajes: db.mensajes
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

  // ---- Mensajes con código ----
  if (m === 'POST' && route === '/mensajes') {
    const { datos, error } = mensajeDesde(await readBody(req));
    if (error) return send(res, 400, { error });
    const x = Object.assign({ id: newId(), codigo: codigoSeguimiento(), creado: Date.now() }, datos);
    db.mensajes.push(x); await saveDb();
    return send(res, 200, x);
  }
  // Datos para el programa que arma las hojas de corte: nombres y cuadros del código
  if (m === 'POST' && route === '/mensajes/laser') {
    const { ids } = await readBody(req);
    const piezas = db.mensajes.filter(x => Array.isArray(ids) && ids.includes(x.id)).map(x => {
      const enlace = origen(req) + '/m/' + x.codigo;
      const q = QRCode.create(enlace, { errorCorrectionLevel: 'M' }).modules;
      return { nombres: x.grabado || x.para, fecha: x.grabadoFecha, enlace, n: q.size, qr: Array.from(q.data, v => v ? 1 : 0).join('') };
    });
    if (!piezas.length) return send(res, 400, { error: 'Elige al menos un mensaje.' });
    return send(res, 200, { piezas });
  }
  if ((mm = /^\/mensajes\/(\w+)(\/qr)?$/.exec(route))) {
    const i = db.mensajes.findIndex(x => x.id === mm[1]);
    if (i < 0) return send(res, 404, { error: 'Ese mensaje ya no existe.' });
    if (m === 'GET' && mm[2]) {
      const enlace = origen(req) + '/m/' + db.mensajes[i].codigo;
      return send(res, 200, { enlace, svg: qrRelleno(enlace) });
    }
    if (m === 'PUT' && !mm[2]) {
      const { datos, error } = mensajeDesde(await readBody(req));
      if (error) return send(res, 400, { error });
      Object.assign(db.mensajes[i], datos); await saveDb(); cleanUploads();
      return send(res, 200, db.mensajes[i]);
    }
    if (m === 'DELETE' && !mm[2]) {
      const [x] = db.mensajes.splice(i, 1); await saveDb();
      // Los primeros mensajes podían llevar un audio: se borra junto con el mensaje
      if (x.audio) await borrarArchivo(path.basename(x.audio));
      cleanUploads();
      return send(res, 200, { ok: true });
    }
  }

  if (m === 'PUT' && route === '/sitio') {
    const b = await readBody(req);
    const s = db.site;
    const legalAntes = [s.responsable, s.correoLegal, s.domicilioLegal].join('|');
    for (const k of CAMPOS_SITIO) if (k in b) s[k] = str(b[k]);
    if ('whatsapp' in b) s.whatsapp = soloDigitos(s.whatsapp);
    if ('temporada' in b && TEMPORADAS.includes(b.temporada)) s.temporada = b.temporada;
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
      const meta = db.lealtad.meta;
      avisar(c, c.sellos >= meta ? 'Completaste tu tarjeta' : 'Recibiste un sello',
        c.sellos >= meta ? `Ya tienes ${c.sellos} sellos. Pasa por tu premio: ${db.lealtad.premio}.` : `Llevas ${c.sellos} de ${meta} sellos. Gracias por tu compra.`).catch(() => {});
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
      avisar(c, 'Premio entregado', 'Gracias por tu preferencia. Tu tarjeta empieza de nuevo.').catch(() => {});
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

  // ---- Fechas especiales ----
  if (m === 'PUT' && route === '/agenda') {
    const b = await readBody(req);
    const anticipo = Math.round(Number(b.anticipo));
    if (!Number.isFinite(anticipo) || anticipo < 0 || anticipo > 100) return send(res, 400, { error: 'El anticipo debe ser entre 0 y 100 %.' });
    db.agenda = { activo: !!b.activo, anticipo, politica: str(b.politica, 1200) };
    await saveDb();
    return send(res, 200, db.agenda);
  }
  if ((mm = /^\/apartados\/(\w+)$/.exec(route))) {
    const a = db.apartados.find(x => x.id === mm[1]);
    if (!a) return send(res, 404, { error: 'No encontrado.' });
    if (m === 'PUT') {
      const b = await readBody(req);
      if ('estado' in b) {
        if (!ESTADOS.includes(b.estado)) return send(res, 400, { error: 'Estado no válido.' });
        if (a.estado !== b.estado) a.historial = (a.historial || []).concat({ estado: b.estado, t: Date.now() }).slice(-20);
        a.estado = b.estado;
      }
      if ('anticipoRecibido' in b) {
        const v = Number(b.anticipoRecibido);
        if (!Number.isFinite(v) || v < 0) return send(res, 400, { error: 'Escribe una cantidad válida.' });
        a.anticipoRecibido = redondear(v);
        if (a.anticipoRecibido > 0 && a.estado === 'pendiente') {
          a.estado = 'apartado';
          a.historial = (a.historial || []).concat({ estado: 'apartado', t: Date.now() }).slice(-20);
        }
      }
      if ('total' in b) {
        const v = b.total === '' || b.total === null ? null : Number(b.total);
        if (v !== null && (!Number.isFinite(v) || v < 0)) return send(res, 400, { error: 'Escribe un total válido.' });
        a.total = v === null ? null : redondear(v);
        a.anticipo = a.total == null ? null : redondear(a.total * db.agenda.anticipo / 100);
      }
      if ('notasInternas' in b) a.notasInternas = str(b.notasInternas, 500);
      await saveDb();
      return send(res, 200, a);
    }
    if (m === 'DELETE') {
      db.apartados = db.apartados.filter(x => x !== a); await saveDb();
      return send(res, 200, { ok: true });
    }
  }

  // ---- Pedidos ----
  if ((mm = /^\/pedidos\/(\w+)$/.exec(route))) {
    const x = db.pedidos.find(v => v.id === mm[1]);
    if (!x) return send(res, 404, { error: 'No encontrado.' });
    if (m === 'PUT') {
      const b = await readBody(req);
      if ('estado' in b) {
        if (!ESTADOS_PEDIDO.includes(b.estado)) return send(res, 400, { error: 'Estado no válido.' });
        if (x.estado !== b.estado) x.historial = (x.historial || []).concat({ estado: b.estado, t: Date.now() }).slice(-20);
        x.estado = b.estado;
      }
      if ('total' in b) {
        if (b.total === '' || b.total === null) { if (x.personalizado) { x.total = null; x.aConsultar = true; } }
        else {
          const v = Number(b.total);
          if (!Number.isFinite(v) || v < 0) return send(res, 400, { error: 'Escribe un total válido.' });
          x.total = redondear(v); x.aConsultar = false;
        }
      }
      if ('notasInternas' in b) x.notasInternas = str(b.notasInternas, 500);
      await saveDb();
      return send(res, 200, x);
    }
    if (m === 'DELETE') {
      db.pedidos = db.pedidos.filter(v => v !== x); await saveDb();
      return send(res, 200, { ok: true });
    }
  }

  // ---- Envíos ----
  if (m === 'PUT' && route === '/envios') {
    const b = await readBody(req);
    const zonas = (Array.isArray(b.zonas) ? b.zonas : []).map(z => ({
      id: (z && typeof z.id === 'string' && /^\w{1,20}$/.test(z.id)) ? z.id : newId(), nombre: str(z && z.nombre, 100), costo: Number(z && z.costo)
    })).filter(z => z.nombre && Number.isFinite(z.costo) && z.costo >= 0).slice(0, 40)
      .map(z => Object.assign(z, { costo: Math.round(z.costo * 100) / 100 }));
    const anticipacion = Math.max(0, Math.min(240, Math.round(Number(b.anticipacion) || 0)));
    db.envios = { recoger: b.recoger !== false, zonas, horario: str(b.horario, 300), anticipacion, notas: str(b.notas, 800) };
    await saveDb();
    return send(res, 200, db.envios);
  }

  // ---- Listas sencillas: ocasiones, extras y testimonios ----
  const LISTAS = {
    ocasiones: b => ({ nombre: str(b.nombre, 60) }),
    extras: b => {
      const precio = b.precio === null || b.precio === '' || b.precio === undefined ? NaN : Number(b.precio);
      return { nombre: str(b.nombre, 80), precio: Number.isFinite(precio) && precio >= 0 ? Math.round(precio * 100) / 100 : null,
        foto: fotosList([b.foto])[0] || '', activo: b.activo !== false };
    },
    testimonios: b => ({ nombre: str(b.nombre, 80), texto: str(b.texto, 600), foto: fotosList([b.foto])[0] || '', visible: b.visible !== false })
  };
  if ((mm = /^\/(ocasiones|extras|testimonios)(?:\/(\w+))?$/.exec(route)) && !(mm[1] === 'ocasiones' && mm[2] === 'orden')) {
    const lista = mm[1], hacer = LISTAS[lista];
    if (m === 'POST' && !mm[2]) {
      const datos = hacer(await readBody(req));
      if (!datos.nombre) return send(res, 400, { error: 'Escribe un nombre.' });
      if (lista === 'testimonios' && !datos.texto) return send(res, 400, { error: 'Escribe el comentario del cliente.' });
      const x = Object.assign({ id: newId(), creado: Date.now() }, datos);
      db[lista].push(x); await saveDb(); cleanUploads();
      return send(res, 200, x);
    }
    const i = db[lista].findIndex(x => x.id === mm[2]);
    if (i < 0) return send(res, 404, { error: 'No encontrado.' });
    if (m === 'PUT') {
      const datos = hacer(await readBody(req));
      if (!datos.nombre) return send(res, 400, { error: 'Escribe un nombre.' });
      Object.assign(db[lista][i], datos); await saveDb(); cleanUploads();
      return send(res, 200, db[lista][i]);
    }
    if (m === 'DELETE') {
      const id = db[lista][i].id;
      db[lista].splice(i, 1);
      if (lista === 'ocasiones') db.productos.forEach(p => { p.ocasiones = (p.ocasiones || []).filter(o => o !== id); });
      await saveDb(); cleanUploads();
      return send(res, 200, { ok: true });
    }
  }

  // ---- Avisos a clientes ----
  // Solo llegan a quien dio permiso de recibir promociones y activó los avisos en su teléfono
  if (m === 'POST' && route === '/notificar') {
    const b = await readBody(req);
    const titulo = str(b.titulo, 60), texto = str(b.texto, 200);
    if (!titulo || !texto) return send(res, 400, { error: 'Escribe el título y el mensaje.' });
    const destino = db.clientes.filter(c => c.promos && (c.push || []).length);
    let enviados = 0;
    for (const c of destino) enviados += await avisar(c, titulo, texto, '/');
    return send(res, 200, { clientes: destino.length, enviados });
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
      temporada: !!b.temporada,
      // Tamaños con su propio precio (por ejemplo chico, mediano, grande)
      opciones: (Array.isArray(b.opciones) ? b.opciones : []).map(o => ({
        nombre: str(o && o.nombre, 60), precio: Number(o && o.precio)
      })).filter(o => o.nombre && Number.isFinite(o.precio) && o.precio >= 0).slice(0, 8)
        .map(o => ({ nombre: o.nombre, precio: Math.round(o.precio * 100) / 100 })),
      ocasiones: (Array.isArray(b.ocasiones) ? b.ocasiones : []).filter(id => db.ocasiones.some(o => o.id === id)),
      sinExtras: !!b.sinExtras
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
  '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav'
};

// ---- Datos para Google y para la vista previa al compartir el enlace ----
const escHtml = v => String(v || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function metaInicio(req) {
  const s = db.site, base = origen(req);
  const titulo = s.nombre || 'De Raíz Florería';
  const desc = (s.heroTexto || s.nosotros || `Catálogo de arreglos florales de ${titulo}. Haz tu pedido por WhatsApp.`).replace(/\s+/g, ' ').slice(0, 180);
  const imagen = s.heroImagen ? base + s.heroImagen : base + '/img/compartir.jpg';
  const redes = ['instagram', 'facebook', 'tiktok'].filter(k => s[k]).map(k => /^https?:/.test(s[k]) ? s[k]
    : `https://${k}.com/${k === 'tiktok' ? '@' : ''}${s[k].replace(/^@/, '')}`);
  // Ficha de negocio que Google usa en los resultados de búsqueda
  const negocio = { '@context': 'https://schema.org', '@type': 'Florist', name: titulo, url: base + '/', image: imagen, logo: base + '/img/icono-512.png' };
  if (s.direccion) negocio.address = s.direccion;
  if (s.whatsapp) negocio.telephone = '+' + s.whatsapp;
  if (redes.length) negocio.sameAs = redes;
  return [
    `<title>${escHtml(titulo)}</title>`,
    `<meta name="description" content="${escHtml(desc)}">`,
    `<link rel="canonical" href="${escHtml(base)}/">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${escHtml(titulo)}">`,
    `<meta property="og:title" content="${escHtml(titulo)}">`,
    `<meta property="og:description" content="${escHtml(desc)}">`,
    `<meta property="og:url" content="${escHtml(base)}/">`,
    `<meta property="og:image" content="${escHtml(imagen)}">`,
    `<meta property="og:locale" content="es_MX">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<script type="application/ld+json">${JSON.stringify(negocio).replace(/</g, '\\u003c')}</script>`
  ].join('\n');
}
function sitemap(req) {
  const base = origen(req);
  const urls = ['/', '/tarjeta', '/privacidad', '/terminos'].filter(u => u !== '/tarjeta' || db.lealtad.activo);
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(u => `  <url><loc>${base}${u}</loc></url>`).join('\n') + '\n</urlset>\n';
}

async function serveFoto(req, res, url) {
  const nombre = path.basename(decodeURIComponent(url.pathname));
  const f = /^[\w.-]+$/.test(nombre) ? await leerFoto(nombre) : null;
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
  const total = f.data.length;
  if (nombre.startsWith('msj-')) {
    // Los audios son personales: no se guardan en cachés compartidas ni en buscadores.
    // El iPhone pide el audio por partes (Range); sin esto no lo reproduce.
    const cab = { 'Content-Type': f.tipo, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex', 'Accept-Ranges': 'bytes' };
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2])) {
      const ini = r[1] ? Number(r[1]) : Math.max(0, total - Number(r[2]));
      const fin = r[1] && r[2] ? Math.min(Number(r[2]), total - 1) : total - 1;
      if (ini > fin) { res.writeHead(416, { 'Content-Range': 'bytes */' + total }); return res.end(); }
      res.writeHead(206, Object.assign(cab, { 'Content-Range': `bytes ${ini}-${fin}/${total}`, 'Content-Length': fin - ini + 1 }));
      return res.end(f.data.subarray(ini, fin + 1));
    }
    res.writeHead(200, Object.assign(cab, { 'Content-Length': total }));
    return res.end(f.data);
  }
  res.writeHead(200, { 'Content-Type': f.tipo, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': total });
  res.end(f.data);
}

// Direcciones amigables de las páginas
const PAGINAS = {
  '/': '/index.html', '/admin': '/admin.html', '/tarjeta': '/tarjeta.html',
  '/privacidad': '/legal.html', '/terminos': '/legal.html', '/agendar': '/agendar.html', '/seguimiento': '/seguimiento.html', '/personalizado': '/personalizado.html', '/caja': '/caja.html', '/control': '/caja.html'
};

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
  if (p === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end(`User-agent: *\nDisallow: /admin\nDisallow: /caja\nDisallow: /control\nDisallow: /m/\nDisallow: /api/\nSitemap: ${origen(req)}/sitemap.xml\n`);
  }
  if (p === '/sitemap.xml') {
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    return res.end(sitemap(req));
  }
  if (p === '/') {
    // La portada lleva sus datos ya escritos para Google y las vistas previas de WhatsApp
    return fs.readFile(path.join(PUBLIC, 'index.html'), 'utf8', (err, html) => {
      if (err) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(html.replace(/<!--META-->[\s\S]*?<!--\/META-->/, metaInicio(req)));
    });
  }
  if (['/admin.html', '/admin', '/caja', '/caja.html', '/control'].includes(p)) res.setHeader('X-Robots-Tag', 'noindex');
  if (p === '/control') {
    return fs.readFile(path.join(PUBLIC, 'caja.html'), 'utf8', (err, html) => {
      if (err) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(html.replace(/<!--APP-->[\s\S]*?<!--\/APP-->/, '<link rel="manifest" href="/manifest-control.webmanifest">\n<link rel="apple-touch-icon" href="/img/apple-touch-icon-admin.png">\n<meta name="theme-color" content="#2c3822">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-status-bar-style" content="default">\n<meta name="apple-mobile-web-app-title" content="De Raíz Admin">').replace('<title>Caja · De Raíz Florería</title>', '<title>Control · De Raíz Florería</title>'));
    });
  }
  if (/^\/seguimiento\/[\w-]+$/.test(p)) p = '/seguimiento';
  if (/^\/m\/[\w-]+$/.test(p)) { p = '/mensaje.html'; res.setHeader('X-Robots-Tag', 'noindex, nofollow'); res.setHeader('Referrer-Policy', 'no-referrer'); }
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
    'frame-src https://www.youtube-nocookie.com https://open.spotify.com https://embed.music.apple.com',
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
    if (url.pathname.startsWith('/uploads/')) return await serveFoto(req, res, url);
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
  // Fecha del último cambio a los textos del aviso de privacidad y los términos
  const TEXTOS_LEGALES = '2026-12-29';
  let nuevo = !db.secreto || !db.vapid;
  if (limpiarApartados()) nuevo = true;
  cleanUploads();
  if (!db.site.legalActualizado || db.site.legalActualizado < TEXTOS_LEGALES) { db.site.legalActualizado = TEXTOS_LEGALES; nuevo = true; }
  if (!db.secreto) db.secreto = crypto.randomBytes(32).toString('hex');
  prepararPush();
  if (nuevo) await saveDb();
  servidor.listen(PORT, () => {
    console.log('De Raíz Florería en http://localhost:' + PORT);
    console.log('Panel de administración en http://localhost:' + PORT + '/admin');
  });
})().catch(e => { console.error('No se pudo iniciar:', e.message); process.exit(1); });
