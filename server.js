// De Raíz Florería — servidor.
// Uso: node server.js   (puerto 3000 por defecto, o variable PORT)
// Con la variable MONGODB_URI guarda datos y fotos en MongoDB (para la nube);
// sin ella los guarda en archivos locales (data/ y public/uploads/).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
// La contraseña puede ir aparte (MONGODB_PASSWORD) y se coloca donde diga CONTRASENA
// Si en MONGODB_PASSWORD se pegó una dirección completa, se toma solo la contraseña que traiga.
function extraerPassword(v) {
  v = (v || '').trim();
  const m = /^mongodb(?:\+srv)?:\/\/[^:\/@]+:([^@]*)@/.exec(v);
  if (!m) return v;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}
const MONGODB_PASSWORD = extraerPassword(process.env.MONGODB_PASSWORD);
const PASSWORD_ES_URI = /^mongodb(\+srv)?:\/\//.test((process.env.MONGODB_PASSWORD || '').trim());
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
    nosotros: ''
  },
  categorias: [],
  productos: [],
  galeria: [],
  auth: null
};

function normalizar(d) {
  if (!d) return JSON.parse(JSON.stringify(DEFAULT_DB));
  delete d._id;
  d.site = Object.assign({}, DEFAULT_DB.site, d.site);
  for (const k of ['categorias', 'productos', 'galeria']) if (!Array.isArray(d[k])) d[k] = [];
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

const sessions = new Map(); // token -> expira
const SESSION_MS = 1000 * 60 * 60 * 12;

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return { salt, hash };
}
function checkPassword(pw) {
  if (!db.auth) return false;
  const { hash } = hashPassword(pw, db.auth.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(db.auth.hash, 'hex'));
}
function isAuthed(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const exp = sessions.get(token);
  if (!exp || exp < Date.now()) { sessions.delete(token); return false; }
  return true;
}
function newId() { return crypto.randomBytes(6).toString('hex'); }

function publicData() {
  return {
    site: db.site,
    categorias: db.categorias,
    productos: db.productos.filter(p => p.visible !== false),
    galeria: db.galeria
  };
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req, limit = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('Archivo demasiado grande')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('Datos inválidos')); }
    });
    req.on('error', reject);
  });
}

// Borra del disco las fotos subidas que ya no usa ningún registro
function cleanUploads() {
  const used = new Set();
  const add = u => { if (u && u.startsWith('/uploads/')) used.add(path.basename(u)); };
  add(db.site.heroImagen);
  db.productos.forEach(p => (p.fotos || []).forEach(add));
  db.galeria.forEach(g => add(g.url));
  // Respeta las fotos recién subidas que aún no se guardan en ningún formulario
  const limite = Date.now() - 6 * 60 * 60 * 1000;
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

async function api(req, res, url) {
  const route = url.pathname.replace(/^\/api/, '');
  const m = req.method;

  if (m === 'GET' && route === '/catalogo') return send(res, 200, publicData());

  if (m === 'GET' && route === '/estado') return send(res, 200, { configurado: !!db.auth, sesion: isAuthed(req) });

  if (m === 'POST' && route === '/configurar') {
    if (db.auth) return send(res, 400, { error: 'La contraseña ya fue creada.' });
    const { password } = await readBody(req);
    if (typeof password !== 'string' || password.length < 6) return send(res, 400, { error: 'La contraseña debe tener al menos 6 caracteres.' });
    db.auth = hashPassword(password); await saveDb();
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, Date.now() + SESSION_MS);
    return send(res, 200, { token });
  }

  if (m === 'POST' && route === '/login') {
    const { password } = await readBody(req);
    if (typeof password !== 'string' || !checkPassword(password)) return send(res, 401, { error: 'Contraseña incorrecta.' });
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, Date.now() + SESSION_MS);
    return send(res, 200, { token });
  }

  // ---- A partir de aquí todo requiere sesión ----
  if (!isAuthed(req)) return send(res, 401, { error: 'Sesión expirada. Vuelve a entrar.' });

  if (m === 'POST' && route === '/logout') {
    sessions.delete((req.headers.authorization || '').slice(7));
    return send(res, 200, { ok: true });
  }

  if (m === 'GET' && route === '/admin') {
    return send(res, 200, { site: db.site, categorias: db.categorias, productos: db.productos, galeria: db.galeria });
  }

  if (m === 'POST' && route === '/password') {
    const { actual, nueva } = await readBody(req);
    if (!checkPassword(String(actual || ''))) return send(res, 400, { error: 'La contraseña actual no es correcta.' });
    if (typeof nueva !== 'string' || nueva.length < 6) return send(res, 400, { error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
    db.auth = hashPassword(nueva); await saveDb();
    return send(res, 200, { ok: true });
  }

  if (m === 'POST' && route === '/subir') {
    const { data } = await readBody(req);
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
    for (const k of ['nombre', 'heroTitulo', 'heroTexto', 'whatsapp', 'mensajeWhatsapp', 'avisoNavidad', 'direccion', 'horario', 'instagram', 'facebook', 'nosotros']) {
      if (k in b) s[k] = str(b[k]);
    }
    if ('whatsapp' in b) s.whatsapp = s.whatsapp.replace(/\D/g, '');
    if ('navidad' in b) s.navidad = !!b.navidad;
    if ('heroImagen' in b) s.heroImagen = typeof b.heroImagen === 'string' && (b.heroImagen === '' || b.heroImagen.startsWith('/uploads/')) ? b.heroImagen : s.heroImagen;
    await saveDb(); cleanUploads();
    return send(res, 200, { site: s });
  }

  // Categorías
  if (m === 'POST' && route === '/categorias') {
    const { nombre } = await readBody(req);
    const n = str(nombre, 80);
    if (!n) return send(res, 400, { error: 'Escribe un nombre.' });
    const c = { id: newId(), nombre: n };
    db.categorias.push(c); await saveDb();
    return send(res, 200, c);
  }
  let mm;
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
    if (Array.isArray(ids)) {
      db.categorias.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); await saveDb();
    }
    return send(res, 200, { ok: true });
  }

  // Productos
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
    if (Array.isArray(ids)) {
      db.productos.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); await saveDb();
    }
    return send(res, 200, { ok: true });
  }

  // Galería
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
  '.ico': 'image/x-icon', '.json': 'application/json'
};

async function serveFoto(res, url) {
  const nombre = path.basename(decodeURIComponent(url.pathname));
  const f = /^[\w.-]+$/.test(nombre) ? await leerFoto(nombre) : null;
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
  res.writeHead(200, { 'Content-Type': f.tipo, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': f.data.length });
  res.end(f.data);
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/admin' || p === '/admin/') p = '/admin.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
    const ext = path.extname(file).toLowerCase();
    const cache = p.startsWith('/uploads/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
    fs.createReadStream(file).pipe(res);
  });
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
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
    // Diagnóstico sin revelar datos: solo largo de la contraseña y si la dirección parece completa
    console.log('MongoDB: contraseña de ' + MONGODB_PASSWORD.length + ' caracteres' +
      (PASSWORD_ES_URI ? ' (tomada de una dirección completa pegada en MONGODB_PASSWORD)' : ''));
    if (!MONGODB_PASSWORD || /db_password|CONTRASENA/.test(MONGODB_PASSWORD)) {
      console.log('MongoDB: falta la contraseña real; MONGODB_PASSWORD dice <db_password>, CONTRASENA o está vacío');
    }
    const { MongoClient } = require('mongodb');
    const cliente = new MongoClient(MONGODB_URI);
    await cliente.connect();
    const base = cliente.db(process.env.MONGODB_DB || 'deraiz');
    mongo = { estado: base.collection('estado'), fotos: base.collection('fotos') };
    console.log('Conectado a MongoDB');
  }
  db = await loadDb();
  servidor.listen(PORT, () => {
    console.log('De Raíz Florería en http://localhost:' + PORT);
    console.log('Panel de administración en http://localhost:' + PORT + '/admin');
  });
})().catch(e => { console.error('No se pudo iniciar:', e.message); process.exit(1); });
