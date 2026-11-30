(function () {
  const $ = s => document.querySelector(s);
  const CLAVE = 'deraiz-cliente';
  let token = '';
  try { token = localStorage.getItem(CLAVE) || ''; } catch {}
  const guardarToken = t => { token = t; try { t ? localStorage.setItem(CLAVE, t) : localStorage.removeItem(CLAVE); } catch {} };

  $('#anio').textContent = new Date().getFullYear();
  let lealtad = {};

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
    document.body.classList.toggle('navidad', !!cat.site.navidad);
    lealtad = cat.lealtad || {};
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
        nombre: f.nombre.value, telefono: f.telefono.value, password: f.password.value, acepto: f.acepto.checked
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

  inicio().catch(() => { $('#cargando').textContent = 'No se pudo cargar. Intenta de nuevo más tarde.'; });
})();
