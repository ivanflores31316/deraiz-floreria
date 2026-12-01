(function () {
  const $ = s => document.querySelector(s);
  const CLAVE = 'deraiz-cliente';
  let token = '';
  try { token = localStorage.getItem(CLAVE) || ''; } catch {}
  const guardarToken = t => { token = t; try { t ? localStorage.setItem(CLAVE, t) : localStorage.removeItem(CLAVE); } catch {} };

  $('#anio').textContent = new Date().getFullYear();
  let lealtad = {};
  let pushClave = '';

  async function api(metodo, ruta, cuerpo) {
    const r = await fetch('/api' + ruta, {
      method: metodo,
      headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
      body: cuerpo ? JSON.stringify(cuerpo) : undefined
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'Algo salió mal. Intenta de nuevo.'); e.status = r.status; throw e; }
    return j;
  }

  function mostrar(id) {
    ['cargando', 'inactivo', 'acceso', 'vistaTarjeta'].forEach(x => { $('#' + x).hidden = x !== id; });
  }

  async function inicio() {
    const cat = await fetch('/api/catalogo').then(r => r.json());
    Adornos.aplicar(cat.site.temporada !== 'ninguna' ? cat.site.temporada : '');
    lealtad = cat.lealtad || {};
    pushClave = cat.pushClave || '';
    if (!lealtad.activo) return mostrar('inactivo');
    $('#introPrograma').textContent = `Junta ${lealtad.meta} sellos y llévate ${lealtad.premio}. Crea tu cuenta y muestra tu código en tienda en cada compra.`;
    if (token) {
      try { const r = await api('GET', '/cliente/yo'); return pintar(r.tarjeta); }
      catch (e) { if (e.status === 401) guardarToken(''); }
    }
    mostrar('acceso');
  }

  // Pestañas crear cuenta / entrar
  document.querySelectorAll('.pestanas button').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('.pestanas button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    $('#formRegistro').hidden = b.dataset.tab !== 'registro';
    $('#formEntrar').hidden = b.dataset.tab !== 'entrar';
  }));

  $('#formRegistro').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target; $('#errorRegistro').textContent = '';
    try {
      const r = await api('POST', '/cliente/registro', {
        nombre: f.nombre.value, telefono: f.telefono.value, password: f.password.value, acepto: f.acepto.checked, promos: f.promos.checked
      });
      guardarToken(r.token); pintar(r.tarjeta);
    } catch (err) { $('#errorRegistro').textContent = err.message; }
  });

  $('#formEntrar').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target; $('#errorEntrar').textContent = '';
    try {
      const r = await api('POST', '/cliente/entrar', { telefono: f.telefono.value, password: f.password.value });
      guardarToken(r.token); pintar(r.tarjeta);
    } catch (err) { $('#errorEntrar').textContent = err.message; }
  });

  let ultimo = null;
  function pintar(t) {
    const l = t.lealtad || lealtad;
    mostrar('vistaTarjeta');
    $('#tNombre').textContent = t.nombre;
    $('#tMeta').textContent = t.canjes ? `Premios canjeados: ${t.canjes}` : 'Tarjeta de lealtad';
    const cont = $('#tSellos'); cont.innerHTML = '';
    const llenos = Math.min(t.sellos, l.meta);
    for (let i = 0; i < l.meta; i++) {
      const s = document.createElement('span');
      if (i < llenos) s.className = 'lleno';
      s.textContent = String(i + 1);
      cont.append(s);
    }
    $('#tPremio').textContent = '';
    if (t.sellos >= l.meta) {
      const st = document.createElement('strong'); st.textContent = '¡Completaste tu tarjeta! ';
      $('#tPremio').append(st, `Pide en tienda tu premio: ${l.premio}.`);
    } else {
      const faltan = l.meta - t.sellos;
      $('#tPremio').append(`Te ${faltan === 1 ? 'falta 1 sello' : `faltan ${faltan} sellos`} para tu premio: `);
      const st = document.createElement('strong'); st.textContent = l.premio; $('#tPremio').append(st);
    }
    $('#tQr').src = '/api/qr/' + t.codigo + '.svg';
    $('#tCodigo').textContent = t.codigo;
    $('#tCondiciones').textContent = l.condiciones || '';
    pintarAvisos(t);
    // Aviso suave cuando llega un sello nuevo
    if (ultimo !== null && t.sellos > ultimo) {
      const nuevos = cont.querySelectorAll('.lleno');
      const n = nuevos[nuevos.length - 1];
      if (n && n.animate) n.animate([{ transform: 'scale(1.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 500, easing: 'ease-out' });
    }
    ultimo = t.sellos;
  }

  // Mientras la tarjeta esté abierta, se actualiza sola para ver el sello recién puesto
  setInterval(async () => {
    if (document.hidden || $('#vistaTarjeta').hidden || !token) return;
    try { const r = await api('GET', '/cliente/yo'); pintar(r.tarjeta); }
    catch (e) { if (e.status === 401) { guardarToken(''); mostrar('acceso'); } }
  }, 15000);

  $('#salir').onclick = () => { guardarToken(''); ultimo = null; mostrar('acceso'); };

  const dlg = $('#dlgEliminar');
  $('#eliminar').onclick = () => { $('#errorEliminar').textContent = ''; $('#formEliminar').reset(); dlg.showModal(); };
  dlg.querySelector('[data-cerrar]').onclick = () => dlg.close();
  $('#formEliminar').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('POST', '/cliente/eliminar', { password: e.target.password.value });
      dlg.close(); guardarToken(''); ultimo = null;
      mostrar('acceso');
      $('#introPrograma').textContent = 'Tu cuenta y tus datos fueron eliminados.';
    } catch (err) { $('#errorEliminar').textContent = err.message; }
  });

  // ---------- Avisos en el teléfono ----------
  const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const soportaPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  function pintarAvisos(t) {
    const txt = $('#avisosTexto'), btn = $('#activarAvisos');
    $('#promosCasilla').checked = !!t.promos;
    btn.hidden = true; txt.classList.remove('estado-ok');
    if (!pushClave) { txt.textContent = 'Los avisos no están disponibles por el momento.'; return; }
    if (!soportaPush) {
      txt.textContent = esIOS && !instalada
        ? 'En iPhone, primero agrega esta página a tu pantalla de inicio: toca Compartir y luego «Agregar a inicio». Ábrela desde ese ícono y aquí podrás activar los avisos.'
        : 'Este navegador no permite recibir avisos.';
      return;
    }
    if (Notification.permission === 'denied') {
      txt.textContent = 'Bloqueaste los avisos para este sitio. Puedes permitirlos desde la configuración de tu navegador.';
      return;
    }
    navigator.serviceWorker.getRegistration('/').then(reg => reg && reg.pushManager.getSubscription()).then(sub => {
      if (sub && Notification.permission === 'granted' && t.avisos) {
        txt.textContent = 'Los avisos están activos en este teléfono.'; txt.classList.add('estado-ok');
      } else {
        txt.textContent = 'Recibe un aviso cada vez que te pongamos un sello o completes tu tarjeta.';
        btn.hidden = false;
      }
    }).catch(() => { btn.hidden = false; });
  }
  function claveBytes(b64) {
    const pad = '='.repeat((4 - b64.length % 4) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
  $('#activarAvisos').onclick = async () => {
    const btn = $('#activarAvisos'); btn.disabled = true;
    try {
      const permiso = await Notification.requestPermission();
      if (permiso !== 'granted') throw new Error('Necesitamos tu permiso para mandarte avisos.');
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ||
        await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveBytes(pushClave) });
      const r = await api('POST', '/cliente/push', { sub: sub.toJSON() });
      pintar(r.tarjeta);
    } catch (err) {
      $('#avisosTexto').textContent = err.message || 'No se pudieron activar los avisos.';
    } finally { btn.disabled = false; }
  };
  $('#promosCasilla').addEventListener('change', async e => {
    try { const r = await api('PUT', '/cliente/preferencias', { promos: e.target.checked }); pintar(r.tarjeta); }
    catch (err) { e.target.checked = !e.target.checked; }
  });

  inicio().catch(() => { $('#cargando').textContent = 'No se pudo cargar. Intenta de nuevo más tarde.'; });
})();
