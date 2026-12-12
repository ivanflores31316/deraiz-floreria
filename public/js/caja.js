// Caja de De Raíz: vender, armar ramos, inventario, por cobrar, ventas y (solo dueño) precios y costos.
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const din = v => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(v || 0);
  const pesos = v => din(v).replace('.00', '');
  const num = v => Number.isInteger(v) ? String(v) : Number(v).toFixed(1).replace('.0', '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, u) => n === 1 ? u : u + (/[aeiou]$/.test(u) ? 's' : 'es');
  const TIPOS = ['Flor', 'Relleno y follaje', 'Papel y cintas', 'Bases'];
  const UNIDADES = ['tallo', 'vara', 'manojo', 'rama', 'pliego', 'metro', 'pieza', 'rollo'];
  const esFlor = x => x.tipo === 'Flor' || x.tipo === 'Relleno y follaje';
  const cerrarX = '<button type="button" data-cerrar aria-label="Cerrar">&times;</button>';

  // Esta misma página sirve para la caja (/caja, floristas) y para el control del dueño (/control)
  const DUENO = location.pathname.replace(/\/+$/, '') === '/control';
  const CLAVE_TOKEN = DUENO ? 'deraiz-token' : 'deraiz-caja';
  let token = '';
  try { token = localStorage.getItem(CLAVE_TOKEN) || ''; } catch {}
  let D = null; // datos del servidor
  let vista = DUENO ? 'inventario' : 'vender';
  const olvidarSesion = () => { token = ''; try { localStorage.removeItem(CLAVE_TOKEN); } catch {} };

  // ---------- Servidor ----------
  async function api(ruta, opciones = {}) {
    const r = await fetch('/api' + ruta, {
      method: opciones.method || 'GET',
      headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
      body: opciones.body ? JSON.stringify(opciones.body) : undefined
    });
    let datos = {};
    try { datos = await r.json(); } catch {}
    if (r.status === 401 && !ruta.endsWith('/entrar') && ruta !== '/login') { olvidarSesion(); mostrarEntrar(); }
    if (!r.ok) { const e = new Error(datos.error || 'No se pudo completar. Revisa tu conexión.'); e.status = r.status; e.datos = datos; throw e; }
    return datos;
  }
  // Las acciones que cambian el inventario devuelven todos los datos actualizados
  async function accion(ruta, body, method = 'POST') {
    try { D = await api(ruta, { method, body }); refrescar(); return true; }
    catch (e) { avisoError(e.message); return false; }
  }

  // ---------- Avisos y ventanas ----------
  function aviso(t) {
    const a = document.createElement('div'); a.className = 'toast'; a.textContent = t;
    document.body.append(a); setTimeout(() => a.remove(), 2600);
  }
  function avisoError(t) {
    const a = document.createElement('div'); a.className = 'toast error'; a.textContent = t;
    document.body.append(a); setTimeout(() => a.remove(), 4500);
  }
  function abrir(html) { $('#hoja').innerHTML = html; $('#velo').hidden = false; }
  function cerrar() { $('#velo').hidden = true; $('#hoja').innerHTML = ''; }
  $('#velo').addEventListener('click', e => { if (e.target.id === 'velo' || e.target.closest('[data-cerrar]')) cerrar(); });

  // ---------- Entrar ----------
  if (DUENO) {
    document.title = 'Control · De Raíz Florería';
    document.body.classList.add('modo-dueno');
    $('#tituloEntrar').textContent = 'Control';
    $('#etqClave').textContent = 'Contraseña de administrador';
    $('#claveCaja').placeholder = 'Tu contraseña';
    $('#botonEntrar').textContent = 'Entrar';
    $('#cerrarCaja').textContent = 'Cerrar sesión';
    $('[data-v="control"]').hidden = false;
  }
  function mostrarEntrar() {
    D = null;
    $$('body > section').forEach(s => { s.hidden = s.id !== 'v-entrar'; });
    $('#pestanas').hidden = true; $('#cerrarCaja').hidden = true;
    if (DUENO) return;
    api('/caja/estado').then(e => {
      $('#entrarTexto').textContent = 'Todavía no hay clave de florista. El dueño la tiene que crear.';
      $('#entrarTexto').hidden = e.claveCreada;
      $$('#formEntrar input, #formEntrar button').forEach(x => { x.disabled = !e.claveCreada; });
    }).catch(() => {});
  }
  $('#formEntrar').addEventListener('submit', async e => {
    e.preventDefault();
    $('#errorEntrar').textContent = '';
    try {
      const r = DUENO ? await api('/login', { method: 'POST', body: { password: $('#claveCaja').value } })
        : await api('/caja/entrar', { method: 'POST', body: { clave: $('#claveCaja').value } });
      token = r.token; try { localStorage.setItem(CLAVE_TOKEN, token); } catch {}
      $('#claveCaja').value = '';
      await cargar();
    } catch (err) { $('#errorEntrar').textContent = err.message; }
  });
  $('#cerrarCaja').onclick = () => {
    if (!confirm(DUENO ? '¿Cerrar sesión en este aparato?' : '¿Cerrar la caja en este aparato? Para volver a entrar se necesita la clave de florista.')) return;
    olvidarSesion();
    mostrarEntrar();
  };

  async function cargar() {
    try { D = await api('/caja/datos'); }
    catch (e) { if (e.status !== 401) avisoError(e.message); return; }
    // En la caja nunca se muestra lo del dueño
    if (!DUENO && D.dueno) { olvidarSesion(); return mostrarEntrar(); }
    $('#v-entrar').hidden = true;
    $('#pestanas').hidden = false; $('#cerrarCaja').hidden = false;
    // Las ventas en dinero y el corte solo los ve el dueño
    $('[data-v="ventas"]').hidden = !D.dueno;
    if (vista === 'ventas' && !D.dueno) vista = 'vender';
    if (DUENO && !D.claveCreada) { actual = 'ajustes'; return irA('control'); }
    irA(vista);
  }

  // ---------- Pestañas ----------
  $('#pestanas').onclick = e => { const b = e.target.closest('button'); if (b) irA(b.dataset.v); };
  function irA(v) {
    vista = v;
    $$('#pestanas button').forEach(x => x.setAttribute('aria-current', String(x.dataset.v === v)));
    ['entrar', 'vender', 'pedidos', 'armar', 'inventario', 'porcobrar', 'ventas', 'control'].forEach(n => { $('#v-' + n).hidden = n !== v; });
    refrescar();
    scrollTo(0, 0);
  }
  function refrescar() {
    if (!D) return;
    const n = $('[data-v="porcobrar"] .num');
    n.textContent = D.porCobrar.length; n.hidden = !D.porCobrar.length;
    const np = $('[data-v="pedidos"] .num'), hoyN = D.pedidos.filter(x => x.fecha && x.fecha <= hoyMx() && !['entregado', 'cancelado'].includes(x.estado)).length;
    np.textContent = hoyN; np.hidden = !hoyN;
    ({ vender: pintar, pedidos: pintarPedidos, armar, inventario, porcobrar: pintarPorCobrar, ventas: pintarVentas, control: () => sub(actual) })[vista]();
  }

  const ins = i => D.insumos.find(x => x.id === i);
  const alcanza = r => { if (!r || !r.length) return null; return Math.min(...r.map(x => Math.floor((ins(x.i) ? ins(x.i).stock : 0) / x.c))); };

  // ================= VENDER =================
  let venta = [], descuento = null, nota = '';
  function opcionesDe(p) { return p.opciones && p.opciones.length ? p.opciones : null; }
  function pintarProductos() {
    const q = $('#buscar').value.trim().toLowerCase();
    const r = $('#rejilla'); r.innerHTML = '';
    D.productos.filter(p => !q || p.nombre.toLowerCase().includes(q)).forEach(p => {
      const ops = opcionesDe(p);
      const desde = ops ? Math.min(...ops.map(o => o.precio)) : p.precio;
      const cuantos = venta.filter(l => l.id === p.id).reduce((a, l) => a + l.cant, 0);
      const ks = ops ? ops.map(o => p.id + '|' + o.nombre) : [p.id + '|'];
      const a = ks.map(k => alcanza(D.recetas[k])).filter(v => v !== null);
      const max = a.length ? Math.max(...a) : null;
      const b = document.createElement('button');
      b.className = 'prod';
      b.innerHTML = (p.foto ? `<img src="${esc(p.foto)}" alt="" loading="lazy">` : '<div class="sinfoto"></div>') +
        `<div class="info"><div class="nombre">${esc(p.nombre)}</div><div class="precio">${desde == null ? 'A consultar' : (ops && ops.length > 1 ? 'Desde ' : '') + din(desde)}</div></div>` +
        (cuantos ? `<span class="cuantos">${cuantos}</span>` : '') +
        (max === null ? '' : max <= 0 ? '<span class="flor-aviso sin">Sin flor suficiente</span>' : max <= 2 ? `<span class="flor-aviso">Alcanza para ${max}</span>` : '');
      b.onclick = () => {
        if (ops && ops.length > 1) return elegirTamano(p);
        const precio = ops ? ops[0].precio : p.precio;
        if (precio == null) return teclado(`${esc(p.nombre)}: precio`, m => { venta.push({ k: 'l' + Date.now(), tipo: 'libre', nombre: p.nombre, detalle: '', precio: m, cant: 1 }); pintar(); });
        agregar(p, ops ? ops[0].nombre : '', precio);
      };
      r.append(b);
    });
    const libre = document.createElement('button');
    libre.className = 'prod prod--libre';
    libre.innerHTML = '<div class="mas">+</div><div class="nombre">Venta libre</div><div class="precio" style="padding:0 .5rem">Arreglo al momento, flores sueltas...</div>';
    libre.onclick = () => teclado('Venta libre', (m, nombre) => { venta.push({ k: 'l' + Date.now(), tipo: 'libre', nombre: nombre || 'Venta libre', detalle: '', precio: m, cant: 1 }); pintar(); }, true);
    r.append(libre);
  }
  $('#buscar').oninput = pintarProductos;

  function elegirTamano(p) {
    abrir(`<h3>${esc(p.nombre)}${cerrarX}</h3>
      <div class="opciones">${p.opciones.map((o, i) => `<button class="opcion" data-i="${i}"><span>${esc(o.nombre)}</span><b>${din(o.precio)}</b></button>`).join('')}</div>`);
    $$('#hoja .opcion').forEach(b => b.onclick = () => { const o = p.opciones[b.dataset.i]; agregar(p, o.nombre, o.precio); cerrar(); });
  }
  function agregar(p, op, precio) {
    const k = p.id + '|' + op;
    const l = venta.find(x => x.k === k);
    if (l) l.cant++; else venta.push({ k, tipo: 'producto', id: p.id, op, nombre: p.nombre, detalle: p.opciones && p.opciones.length > 1 ? op : '', precio, cant: 1 });
    pintar();
  }

  function teclado(titulo, alListo, conNombre) {
    let monto = '';
    abrir(`<h3>${titulo}${cerrarX}</h3>
      ${conNombre ? '<input class="campo" id="nomLibre" placeholder="Descripción (opcional)" maxlength="80" style="font-size:1.05rem">' : ''}
      <div class="a-cobrar" style="margin:1rem 0 0"><b id="vistaMonto">$0</b></div>
      <div class="teclado">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '00', 0, '⌫'].map(k => `<button data-k="${k}">${k}</button>`).join('')}</div>
      <button class="confirmar" id="okTeclado" disabled>Listo</button>`);
    $$('#hoja .teclado button').forEach(b => b.onclick = () => {
      const k = b.dataset.k;
      monto = k === '⌫' ? monto.slice(0, -1) : (monto + k).replace(/^0+/, '').slice(0, 6);
      $('#vistaMonto').textContent = pesos(Number(monto || 0));
      $('#okTeclado').disabled = !Number(monto);
    });
    $('#okTeclado').onclick = () => { const n = conNombre ? $('#nomLibre').value.trim() : ''; cerrar(); alListo(Number(monto), n); };
  }

  const subtotal = () => venta.reduce((a, l) => a + l.precio * l.cant, 0);
  const montoDesc = () => !descuento ? 0 : descuento.tipo === '%' ? Math.round(subtotal() * descuento.v) / 100 : Math.min(descuento.v, subtotal());
  const total = () => Math.max(0, Math.round((subtotal() - montoDesc()) * 100) / 100);
  function pintar() {
    const ls = $('#lineas'); ls.innerHTML = '';
    if (!venta.length) ls.innerHTML = '<div class="vacio"><b>Sin productos</b>Toca un producto para agregarlo.</div>';
    venta.forEach(l => {
      const d = document.createElement('div'); d.className = 'linea';
      d.innerHTML = `<div><div class="n">${esc(l.nombre)}</div><div class="d">${esc(l.detalle || din(l.precio) + ' c/u')}</div></div><div class="p">${din(l.precio * l.cant)}</div>
        <div class="paso" style="grid-column:1/-1">${l.fijo ? '' : `<button data-a="-">−</button><span>${l.cant}</span><button data-a="+">+</button>`}<button data-a="x" class="quitar-linea">Quitar</button></div>`;
      $$('[data-a]', d).forEach(b => b.onclick = () => {
        if (b.dataset.a === '+') l.cant = Math.min(99, l.cant + 1);
        else if (b.dataset.a === '-') l.cant = Math.max(1, l.cant - 1);
        else venta = venta.filter(x => x !== l);
        pintar();
      });
      ls.append(d);
    });
    $('#subtotal').textContent = din(subtotal());
    $('#filaDesc').hidden = !descuento;
    if (descuento) { $('#descTxt').textContent = 'Descuento' + (descuento.tipo === '%' ? ` ${descuento.v}%` : ''); $('#descMonto').textContent = '− ' + din(montoDesc()); }
    $('#btnDescuento').classList.toggle('activo', !!descuento);
    $('#btnNota').classList.toggle('activo', !!nota);
    $('#total').textContent = din(total());
    $('#cobrar').disabled = !venta.length;
    $('#cobrar').textContent = venta.length ? 'Cobrar ' + din(total()) : 'Cobrar';
    const n = venta.reduce((a, l) => a + l.cant, 0);
    $('#barraTicket').disabled = !n;
    $('#barraCant').textContent = n ? `Ver venta (${n})` : 'Toca un producto';
    $('#barraTotal').textContent = n ? din(total()) : '';
    if (D) pintarProductos();
  }
  $('#vaciar').onclick = () => { venta = []; descuento = null; nota = ''; pintar(); };
  $('#barraTicket').onclick = () => { $('#ticket').classList.add('abierto'); $('#cerrarTicket').hidden = false; };
  $('#cerrarTicket').onclick = () => { $('#ticket').classList.remove('abierto'); $('#cerrarTicket').hidden = true; };

  $('#btnDescuento').onclick = () => {
    abrir(`<h3>Descuento${cerrarX}</h3>
      <div class="rapidos">${[5, 10, 15, 20].map(v => `<button data-p="${v}">${v}%</button>`).join('')}</div>
      <button class="acc" id="descPesos" style="width:100%;margin-top:.6rem">Otra cantidad en pesos</button>
      ${descuento ? '<button class="acc" id="quitarDesc" style="width:100%;margin-top:.6rem;color:var(--baya)">Quitar descuento</button>' : ''}`);
    $$('#hoja [data-p]').forEach(b => b.onclick = () => { descuento = { tipo: '%', v: Number(b.dataset.p) }; cerrar(); pintar(); });
    $('#descPesos').onclick = () => teclado('Descuento en pesos', m => { descuento = { tipo: '$', v: m }; pintar(); });
    if ($('#quitarDesc')) $('#quitarDesc').onclick = () => { descuento = null; cerrar(); pintar(); };
  };
  $('#btnNota').onclick = () => {
    abrir(`<h3>Nota de la venta${cerrarX}</h3>
      <textarea class="campo" id="txtNota" rows="3" maxlength="200" placeholder="Por ejemplo: para entregar a las 5 pm" style="font-size:1.05rem"></textarea>
      <button class="confirmar" id="okNota">Guardar nota</button>`);
    $('#txtNota').value = nota;
    $('#okNota').onclick = () => { nota = $('#txtNota').value.trim(); cerrar(); pintar(); };
  };

  // ---------- Cobrar ----------
  const ICON = {
    efectivo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>',
    tarjeta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="5.5" width="19" height="13" rx="2"/><path d="M2.5 10h19M6 15h4"/></svg>',
    transferencia: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M10 18.5h4M9.5 9l2.5-2.5L14.5 9M12 6.5v6"/></svg>'
  };
  $('#cobrar').onclick = () => {
    const t = total();
    const pago = { metodo: 'efectivo', recibido: t, cliente: null, sello: true };
    const billetes = [...new Set([t, Math.ceil(t / 100) * 100, Math.ceil(t / 500) * 500, Math.ceil(t / 1000) * 1000])].filter(v => v >= t).slice(0, 3);
    abrir(`<h3>Cobrar${cerrarX}</h3>
      <div class="a-cobrar"><small>Total a cobrar</small><b>${din(t)}</b></div>
      <div class="metodos">${['efectivo', 'tarjeta', 'transferencia'].map(m => `<button class="metodo" data-m="${m}" aria-pressed="${m === 'efectivo'}">${ICON[m]}${m[0].toUpperCase() + m.slice(1)}</button>`).join('')}</div>
      <div id="zonaEfectivo">
        <div class="etq">¿Con cuánto paga?</div>
        <div class="rapidos">${billetes.map((v, i) => `<button data-r="${v}" aria-pressed="${i === 0}">${i === 0 ? 'Exacto' : pesos(v)}</button>`).join('')}<button data-r="otro">Otro</button></div>
        <input class="campo" id="otroMonto" type="number" inputmode="decimal" placeholder="Cantidad que entrega" hidden>
        <div class="cambio ok" id="cambio"><span>Cambio</span><b>${din(0)}</b></div>
      </div>
      ${D.lealtad.activo ? `<div class="cliente"><div class="etq" style="margin-top:0">Tarjeta de lealtad (opcional)</div>
        <form class="cliente-fila" id="formCliente"><input id="buscaCliente" placeholder="Teléfono o código de tarjeta" autocomplete="off"><button type="submit">Buscar</button></form>
        <div id="clienteRes"></div></div>` : ''}
      <button class="confirmar" id="confirmarCobro">Confirmar cobro de ${din(t)}</button>`);
    const actualizarCambio = () => {
      const c = Math.round((pago.recibido - t) * 100) / 100;
      $('#cambio').classList.toggle('ok', c >= 0);
      $('#cambio').innerHTML = c >= 0 ? `<span>Cambio</span><b>${din(c)}</b>` : `<span>Falta</span><b>${din(-c)}</b>`;
      $('#confirmarCobro').disabled = pago.metodo === 'efectivo' && c < 0;
    };
    $$('#hoja .metodo').forEach(b => b.onclick = () => {
      pago.metodo = b.dataset.m;
      $$('#hoja .metodo').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      $('#zonaEfectivo').hidden = pago.metodo !== 'efectivo';
      $('#confirmarCobro').disabled = false;
      if (pago.metodo === 'efectivo') actualizarCambio();
    });
    $$('#hoja [data-r]').forEach(b => b.onclick = () => {
      $$('#hoja [data-r]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      if (b.dataset.r === 'otro') { $('#otroMonto').hidden = false; $('#otroMonto').focus(); pago.recibido = Number($('#otroMonto').value || 0); }
      else { $('#otroMonto').hidden = true; pago.recibido = Number(b.dataset.r); }
      actualizarCambio();
    });
    $('#otroMonto').oninput = e => { pago.recibido = Number(e.target.value || 0); actualizarCambio(); };
    if ($('#formCliente')) $('#formCliente').addEventListener('submit', async e => {
      e.preventDefault();
      const q = $('#buscaCliente').value.trim(); if (!q) return;
      try {
        const c = await api('/caja/cliente?q=' + encodeURIComponent(q));
        pago.cliente = c;
        $('#clienteRes').innerHTML = `<div class="encontrado"><b>${esc(c.nombre)}</b><span class="sellos">${Array.from({ length: c.meta }, (_, i) => `<i class="${i < c.sellos ? 'l' : i === c.sellos ? 'nuevo' : ''}"></i>`).join('')}</span></div>
          <label class="interruptor"><input type="checkbox" id="ponerSello" checked> Ponerle un sello con esta compra</label>`;
        $('#ponerSello').onchange = ev => { pago.sello = ev.target.checked; };
      } catch (err) { pago.cliente = null; $('#clienteRes').innerHTML = `<p class="error">${esc(err.message)}</p>`; }
    });
    $('#confirmarCobro').onclick = () => enviarVenta(pago, false);
  };

  async function enviarVenta(pago, forzar) {
    const boton = $('#confirmarCobro'); if (boton) boton.disabled = true;
    const lineas = venta.map(l => l.tipo === 'producto' ? { tipo: 'producto', id: l.id, op: l.op, cant: l.cant }
      : l.tipo === 'libre' ? { tipo: 'libre', nombre: l.nombre, precio: l.precio, cant: l.cant }
      : l.tipo === 'ramo' ? { tipo: 'ramo', insumos: l.receta, cant: l.cant }
      : { tipo: l.tipo, id: l.id, monto: l.monto });
    try {
      const r = await api('/caja/venta', { method: 'POST', body: {
        lineas, descuento, nota, metodo: pago.metodo, recibido: pago.metodo === 'efectivo' ? pago.recibido : undefined,
        cliente: pago.cliente ? pago.cliente.codigo : '', sello: pago.sello, forzar
      } });
      D = r.datos;
      venta = []; descuento = null; nota = '';
      pintar();
      $('#ticket').classList.remove('abierto'); $('#cerrarTicket').hidden = true;
      ventaLista(r.venta, r.sello);
    } catch (e) {
      if (e.status === 409 && e.datos.faltan) {
        if (confirm(e.message + '\n\n¿Cobrar de todos modos? (corrige el inventario después)')) return enviarVenta(pago, true);
      } else avisoError(e.message);
      if (boton) boton.disabled = false;
    }
  }

  function ventaLista(v, sello) {
    abrir(`<div class="listo"><div class="ok">&#10003;</div><h4>Venta registrada</h4><p>${esc(v.folio)} · ${din(v.total)} · ${esc(v.metodo)}</p>
      ${v.metodo === 'efectivo' && v.cambio > 0 ? `<div class="cambio-grande">Entrega de cambio<b>${din(v.cambio)}</b></div>` : ''}
      ${sello ? `<p class="ok-sello">Se agregó un sello a ${esc(v.cliente)} (${sello.sellos} de ${sello.meta})</p>` : ''}
      <div class="acciones"><button class="acc" id="impTicket">Imprimir ticket</button><button class="acc" id="waTicket">Enviar ticket por WhatsApp</button><button class="acc principal" data-cerrar>Nueva venta</button></div></div>`);
    $('#impTicket').onclick = () => mostrarTicket(v);
    $('#waTicket').onclick = () => enviarWhatsApp(v);
  }

  function textoTicket(v) {
    return [`De Raíz Florería · ${v.folio}`, new Date(v.t).toLocaleString('es-MX'), '',
      ...v.lineas.map(l => `${l.cant} x ${l.nombre}${l.detalle ? ' (' + l.detalle + ')' : ''}: ${din(l.precio * l.cant)}`),
      ...(v.descuento ? [`Descuento: -${din(v.descuento)}`] : []), `Total: ${din(v.total)} (${v.metodo})`, '', 'Gracias por tu compra.'].join('\n');
  }
  function enviarWhatsApp(v) {
    abrir(`<h3>Enviar ticket${cerrarX}</h3>
      <form id="formWa"><input class="campo" id="telWa" type="tel" inputmode="numeric" placeholder="WhatsApp del cliente (10 dígitos)" required>
      <button class="confirmar" type="submit">Abrir WhatsApp</button></form>`);
    $('#telWa').focus();
    $('#formWa').addEventListener('submit', e => {
      e.preventDefault();
      const tel = $('#telWa').value.replace(/\D/g, '').slice(-10);
      if (tel.length !== 10) return avisoError('Escribe el número a 10 dígitos.');
      window.open('https://wa.me/52' + tel + '?text=' + encodeURIComponent(textoTicket(v)), '_blank', 'noopener');
      cerrar();
    });
  }
  function mostrarTicket(v) {
    const filas = v.lineas.map(l => `<div class="r"><span>${l.cant} x ${esc(l.nombre)}${l.detalle ? ' (' + esc(l.detalle) + ')' : ''}</span><span>${din(l.precio * l.cant)}</span></div>`).join('');
    abrir(`<h3>Ticket ${esc(v.folio)}${cerrarX}</h3>
      <div class="ticket-papel" id="papel"><div class="c"><b>DE RAÍZ FLORERÍA</b><br>${esc(v.folio)}<br>${new Date(v.t).toLocaleString('es-MX')}</div><hr>${filas}<hr>
      ${v.descuento ? `<div class="r"><span>Descuento</span><span>-${din(v.descuento)}</span></div>` : ''}
      <div class="r"><b>TOTAL</b><b>${din(v.total)}</b></div><div class="r"><span>${esc(v.metodo)}</span><span>${din(v.recibido)}</span></div>
      ${v.cambio ? `<div class="r"><span>Cambio</span><span>${din(v.cambio)}</span></div>` : ''}${v.nota ? `<div>Nota: ${esc(v.nota)}</div>` : ''}<hr><div class="c">Gracias por tu compra</div></div>
      ${v.cancelada ? '<p class="error" style="text-align:center">Venta cancelada</p>' : ''}
      <button class="confirmar" id="imprimir">Imprimir</button>
      ${D.dueno && !v.cancelada ? '<button class="acc" id="cancelarVenta" style="width:100%;margin-top:.6rem;color:var(--baya)">Cancelar esta venta</button>' : ''}`);
    $('#imprimir').onclick = () => { $('#impresion').innerHTML = $('#papel').outerHTML; $('#impresion').hidden = false; window.print(); $('#impresion').hidden = true; };
    if ($('#cancelarVenta')) $('#cancelarVenta').onclick = async () => {
      if (!confirm(`¿Cancelar la venta ${v.folio} de ${din(v.total)}? Las flores regresan al inventario.`)) return;
      if (await accion(`/caja/ventas/${v.folio}/cancelar`, {})) { cerrar(); aviso('Venta cancelada'); if (diaElegido) cargarDia(diaElegido); }
    };
  }

  // ================= POR COBRAR =================
  function pintarPorCobrar() {
    const c = $('#listaPorCobrar'); c.innerHTML = '';
    if (!D.porCobrar.length) c.innerHTML = '<div class="vacio"><b>Todo cobrado</b>No hay pedidos ni anticipos pendientes.</div>';
    D.porCobrar.forEach(p => {
      const enVenta = venta.some(l => l.id === p.id && l.tipo === p.tipo);
      const d = document.createElement('div'); d.className = 'tarjeta-cobro';
      d.innerHTML = `<div><div class="t">${esc(p.folio)} · ${esc(p.nombre)}</div><div class="d">${esc(p.detalle)}</div></div><div class="m">${din(p.monto)}</div>
        <div class="b"><button class="ya" type="button">Ya estaba pagado</button><button class="cob" type="button" ${enVenta ? 'disabled' : ''}>${enVenta ? 'En la venta' : esc(p.accion)}</button></div>`;
      d.querySelector('.cob').onclick = () => cobrarPendiente(p);
      d.querySelector('.ya').onclick = async () => {
        if (!confirm(`¿${p.folio} de ${p.nombre} ya se pagó por fuera (por ejemplo, transferencia)? Se quita de la lista sin registrar venta.`)) return;
        if (await accion('/caja/porcobrar/pagado', { tipo: p.tipo, id: p.id })) aviso('Marcado como pagado');
      };
      c.append(d);
    });
  }

  // ================= PEDIDOS =================
  const fechaBonita = f => new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  const hora12 = h => { if (!/^\d{2}:\d{2}$/.test(h || '')) return h || ''; const [a, b] = h.split(':').map(Number); return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a < 12 ? 'am' : 'pm'}`; };
  const ESTADO_TXT = { recibido: 'Nuevo', confirmado: 'Confirmado', preparando: 'Preparando', en_camino: 'En camino', listo: 'Listo para recoger', entregado: 'Entregado', cancelado: 'Cancelado', pendiente: 'Falta anticipo', apartado: 'Apartado', preparado: 'Listo' };
  // Siguiente paso de cada pedido, con el texto del botón
  function siguiente(x) {
    const recoge = !x.entrega || x.entrega.tipo !== 'zona';
    if (x.tipo === 'apartado') return { pendiente: ['preparado', 'Ya está listo'], apartado: ['preparado', 'Ya está listo'], preparado: ['entregado', 'Entregado'] }[x.estado];
    return { recibido: ['confirmado', 'Confirmar'], confirmado: ['preparando', 'Empezar a preparar'], preparando: recoge ? ['listo', 'Ya está listo'] : ['en_camino', 'Salió a entregar'],
      listo: ['entregado', 'Entregado'], en_camino: ['entregado', 'Entregado'] }[x.estado];
  }
  function cobroDe(x) {
    return D.porCobrar.find(p => p.id === x.id && (x.tipo === 'pedido' ? p.tipo === 'pedido' : p.tipo !== 'pedido'));
  }
  function cobrarPendiente(p, monto) {
    venta = venta.filter(l => !(l.id === p.id && l.tipo === p.tipo));
    const parcial = monto != null && monto < p.monto;
    venta.push({ k: p.tipo + p.id, tipo: p.tipo, id: p.id, nombre: `${p.folio} · ${parcial ? 'Anticipo' : p.accion.replace('Cobrar ', '')}`, detalle: p.nombre, precio: parcial ? monto : p.monto, monto: parcial ? monto : undefined, cant: 1, fijo: true });
    irA('vender');
  }
  function pintarPedidos() {
    const c = $('#listaPedidos'); c.innerHTML = '';
    if (!D.pedidos.length) { c.innerHTML = '<div class="vacio"><b>No hay pedidos pendientes</b>Aquí aparecen los pedidos de la tienda en línea, las fechas agendadas y los que agendes con el botón de arriba.</div>'; return; }
    const hoy = hoyMx(), manana = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    const grupos = new Map();
    D.pedidos.forEach(x => {
      const abierto = !['entregado', 'cancelado'].includes(x.estado);
      const g = !x.fecha ? 'Sin fecha' : x.fecha < hoy && abierto ? 'Atrasados' : x.fecha === hoy ? 'Hoy' : x.fecha === manana ? 'Mañana' : fechaBonita(x.fecha);
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push(x);
    });
    const orden = [...grupos.keys()].sort((a, b) => (a === 'Atrasados' ? -1 : b === 'Atrasados' ? 1 : a === 'Sin fecha' ? 1 : b === 'Sin fecha' ? -1 : 0));
    orden.forEach(g => {
      c.insertAdjacentHTML('beforeend', `<h4 class="grupo ${g === 'Atrasados' ? 'malo' : ''}">${esc(g[0].toUpperCase() + g.slice(1))}</h4>`);
      const cerradoP = x => ['entregado', 'cancelado'].includes(x.estado);
      grupos.get(g).sort((m, n) => cerradoP(m) - cerradoP(n)).forEach(x => {
        const sig = siguiente(x), p = cobroDe(x), cerrado = ['entregado', 'cancelado'].includes(x.estado);
        const recoge = !x.entrega || x.entrega.tipo !== 'zona';
        const a = document.createElement('article');
        a.className = 'ped' + (cerrado ? ' ped--cerrado' : '') + (x.estado === 'recibido' ? ' ped--nuevo' : '');
        a.innerHTML = `<div class="ped-hora">${x.hora ? esc(hora12(x.hora)) : '—'}${g !== 'Hoy' && g !== 'Mañana' && x.fecha ? `<small>${esc(new Date(x.fecha + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }))}</small>` : ''}</div>
          <div class="ped-cuerpo">
            <div class="ped-tit"><b>${esc(x.nombre)}</b><span class="chip-origen">${esc(x.origen)}</span><span class="ped-folio">${esc(x.folio)}</span></div>
            <div class="ped-det">${esc(x.detalle)}</div>
            ${x.receta.length ? `<div class="ped-receta">Lleva aprox.: ${x.receta.map(r => `${num(r.c)} ${esc(r.nombre.toLowerCase())}`).join(', ')}</div>` : ''}
            <div class="ped-ent">${recoge ? 'Pasa al local' : `A domicilio${x.entrega.zona && x.entrega.zona !== 'A domicilio' ? ' (' + esc(x.entrega.zona) + ')' : ''}: ${esc(x.entrega.direccion)}`}</div>
            ${x.tarjeta ? `<div class="ped-nota">Tarjeta: ${esc(x.tarjeta)}</div>` : ''}${x.notas ? `<div class="ped-nota">Notas: ${esc(x.notas)}</div>` : ''}
            <div class="ped-contacto"><a href="https://wa.me/52${esc(x.telefono)}" target="_blank" rel="noopener">WhatsApp ${esc(x.telefono.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3'))}</a><a href="tel:${esc(x.telefono)}">Llamar</a></div>
          </div>
          <div class="ped-lado">
            <span class="ped-estado e-${esc(x.estado)}">${esc(ESTADO_TXT[x.estado] || x.estado)}</span>
            ${x.total == null ? '<span class="ped-pago">Precio a cotizar</span>' : p ? `<span class="ped-pago falta">Falta ${din(p.monto)}</span>` : x.total > 0 ? '<span class="ped-pago ok">Pagado</span>' : ''}
            ${sig ? `<button class="ped-sig" data-e="${sig[0]}">${sig[1]}</button>` : ''}
            ${p ? `<button class="ped-cob">Cobrar ${din(p.monto)}</button>` : ''}
            ${p && p.tipo === 'pedido' && !venta.some(l => l.id === p.id) ? '<button class="ped-ant">Cobrar anticipo</button>' : ''}
            ${D.dueno && !cerrado ? '<button class="ped-cancelar">Cancelar pedido</button>' : ''}
          </div>`;
        const cambiar = async estado => { if (await accion(`/caja/pedidos/${x.tipo}/${x.id}`, { estado }, 'PUT')) aviso(`${x.folio}: ${ESTADO_TXT[estado]}`); };
        if (sig) a.querySelector('.ped-sig').onclick = () => cambiar(sig[0]);
        if (p) a.querySelector('.ped-cob').onclick = () => cobrarPendiente(p);
        if (a.querySelector('.ped-ant')) a.querySelector('.ped-ant').onclick = () => teclado(`Anticipo de ${esc(x.folio)}`, m => {
          if (m > p.monto) return avisoError(`El anticipo no puede ser mayor a ${din(p.monto)}.`);
          cobrarPendiente(p, m);
        });
        if (a.querySelector('.ped-cancelar')) a.querySelector('.ped-cancelar').onclick = () => { if (confirm(`¿Cancelar el pedido ${x.folio} de ${x.nombre}?`)) cambiar('cancelado'); };
        c.append(a);
      });
    });
  }

  // Reparte el presupuesto entre las flores elegidas (igual que Armar ramo)
  function repartir(presupuesto, ids) {
    const env = D.insumos.filter(x => !esFlor(x) && x.base > 0 && x.venta);
    let resto = presupuesto - env.reduce((a, x) => a + x.venta * x.base, 0);
    const flores = ids.map(ins).filter(x => x && esFlor(x) && x.venta);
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
          if (x.venta <= resto) { cant[x.id]++; resto -= x.venta; puso = true; }
        }
      }
    }
    return [...flores.filter(x => cant[x.id]).map(x => ({ c: cant[x.id], x })), ...env.map(x => ({ c: x.base, x }))];
  }

  $('#btnAgendar').onclick = agendar;
  function agendar() {
    const f = { presupuesto: 300, flores: [], entrega: 'recoger' };
    const flores = D.insumos.filter(x => esFlor(x) && x.venta);
    const zonas = D.envios.zonas;
    abrir(`<h3>Agendar pedido${cerrarX}</h3>
      <form class="form-pedido" id="formPedido" novalidate>
        <div class="fila2"><label>Nombre<input id="pNom" maxlength="80" autocomplete="off" required></label>
        <label>Celular<input id="pTel" type="tel" inputmode="numeric" maxlength="14" placeholder="10 dígitos" required></label></div>
        <div class="fila2"><label>Día<input id="pFecha" type="date" min="${hoyMx()}" value="${hoyMx()}" required></label>
        <label>Hora en que pasa o se entrega<input id="pHora" type="time" required></label></div>
        <div class="etq">Entrega</div>
        <div class="motivos" id="pEntrega"><button type="button" data-t="recoger" aria-pressed="true">Pasa al local</button><button type="button" data-t="domicilio" aria-pressed="false">A domicilio</button></div>
        <div id="pDomicilio" hidden>
          ${zonas.length ? `<label>Zona<select id="pZona"><option value="">Elige la zona...</option>${zonas.map(z => `<option value="${esc(z.id)}">${esc(z.nombre)} (${pesos(z.costo)})</option>`).join('')}</select></label>` : ''}
          <label>Dirección<textarea id="pDir" rows="2" maxlength="300" placeholder="Calle, número, colonia y referencias"></textarea></label>
        </div>
        <div class="etq">Presupuesto</div>
        <div class="rapidos presupuestos" id="pPres">${PRESUPUESTOS.map(v => `<button type="button" data-p="${v}" aria-pressed="${v === 300}">${pesos(v)}</button>`).join('')}<button type="button" data-p="otro" aria-pressed="false">Otro</button></div>
        <input class="campo" id="pOtro" type="number" inputmode="numeric" min="50" placeholder="Cantidad" hidden>
        <div class="etq">Flores</div>
        ${flores.length ? `<div class="flores-sel" id="pFlores">${flores.map(x => `<button type="button" data-f="${x.id}" aria-pressed="false"><b>${esc(x.nombre)}</b><small>${x.stock > 0 ? 'Hay ' + num(x.stock) : 'Sin existencia'}</small></button>`).join('')}</div>` : ''}
        <label>${flores.length ? 'Otras flores o indicaciones (opcional)' : 'Flores que lleva'}<input id="pOtras" maxlength="200" placeholder="Ej. tonos pastel, con girasoles"></label>
        <p class="calc" id="pSugerencia"></p>
        <div class="fila2"><label>Mensaje de la tarjeta (opcional)<input id="pTarjeta" maxlength="300"></label>
        <label>Notas (opcional)<input id="pNotas" maxlength="500"></label></div>
        <div class="resumen-receta" id="pTotal"></div>
        <p class="error" id="pError" role="alert"></p>
        <button class="confirmar" type="submit">Agendar pedido</button>
      </form>`);
    const costoEnvio = () => f.entrega === 'domicilio' && $('#pZona') ? ((zonas.find(z => z.id === $('#pZona').value) || {}).costo || 0) : 0;
    const act = () => {
      const r = f.flores.length ? repartir(f.presupuesto, f.flores) : [];
      $('#pSugerencia').textContent = r.some(y => esFlor(y.x)) ? 'Lleva aprox.: ' + r.map(y => `${num(y.c)} ${y.x.nombre.toLowerCase()}`).join(', ') : '';
      const env = costoEnvio();
      $('#pTotal').innerHTML = `<span>Ramo <b>${pesos(f.presupuesto)}</b></span>${env ? `<span>Envío <b>${pesos(env)}</b></span>` : ''}<span>Total <b>${pesos(f.presupuesto + env)}</b></span>`;
    };
    $$('#pEntrega button').forEach(b => b.onclick = () => {
      f.entrega = b.dataset.t;
      $$('#pEntrega button').forEach(o => o.setAttribute('aria-pressed', String(o === b)));
      $('#pDomicilio').hidden = f.entrega !== 'domicilio'; act();
    });
    if ($('#pZona')) $('#pZona').onchange = act;
    $$('#pPres button').forEach(b => b.onclick = () => {
      $$('#pPres button').forEach(o => o.setAttribute('aria-pressed', String(o === b)));
      if (b.dataset.p === 'otro') { $('#pOtro').hidden = false; $('#pOtro').focus(); }
      else { $('#pOtro').hidden = true; f.presupuesto = Number(b.dataset.p); act(); }
    });
    $('#pOtro').oninput = e => { f.presupuesto = Number(e.target.value) || 0; act(); };
    $$('#pFlores button').forEach(b => b.onclick = () => {
      const id = b.dataset.f;
      f.flores = f.flores.includes(id) ? f.flores.filter(v => v !== id) : [...f.flores, id];
      b.setAttribute('aria-pressed', String(f.flores.includes(id))); act();
    });
    act();
    $('#formPedido').addEventListener('submit', async e => {
      e.preventDefault();
      const boton = $('#formPedido button[type=submit]'); boton.disabled = true; $('#pError').textContent = '';
      try {
        const r = await api('/caja/pedido', { method: 'POST', body: {
          nombre: $('#pNom').value.trim(), telefono: $('#pTel').value, fecha: $('#pFecha').value, hora: $('#pHora').value,
          entrega: f.entrega, zona: $('#pZona') ? $('#pZona').value : '', direccion: $('#pDir').value.trim(),
          presupuesto: f.presupuesto, flores: f.flores, otras: $('#pOtras').value.trim(), tarjeta: $('#pTarjeta').value.trim(), notas: $('#pNotas').value.trim()
        } });
        D = r.datos; refrescar();
        pedidoAgendado(r.pedido);
      } catch (err) { $('#pError').textContent = err.message; boton.disabled = false; }
    });
  }
  function pedidoAgendado(x) {
    const p = D.porCobrar.find(c => c.tipo === 'pedido' && c.id === x.id);
    const recoge = x.entrega.tipo !== 'zona';
    abrir(`<div class="listo"><div class="ok">&#10003;</div><h4>Pedido agendado</h4>
      <p>${esc(x.folio)} · ${esc(x.nombre)}<br>${esc(fechaBonita(x.fecha))} a las ${esc(hora12(x.hora))} · ${recoge ? 'pasa al local' : 'a domicilio'}<br>Total ${din(x.total)}</p>
      <div class="acciones">
        ${p ? `<button class="acc principal" id="aTodo">Cobrar todo ${din(p.monto)}</button><button class="acc" id="aAnt">Cobrar anticipo</button>` : ''}
        <button class="acc" id="aWa">Enviar confirmación por WhatsApp</button>
        <button class="acc" data-cerrar>Cobrar después</button>
      </div></div>`);
    if (p) {
      $('#aTodo').onclick = () => { cerrar(); cobrarPendiente(p); };
      $('#aAnt').onclick = () => teclado(`Anticipo de ${esc(x.folio)}`, m => {
        if (m > p.monto) return avisoError(`El anticipo no puede ser mayor a ${din(p.monto)}.`);
        cobrarPendiente(p, m);
      });
    }
    $('#aWa').onclick = () => {
      const texto = `Hola ${x.nombre.split(' ')[0]}, tu pedido ${x.folio} en De Raíz Florería quedó agendado para el ${fechaBonita(x.fecha)} a las ${hora12(x.hora)}. ` +
        (recoge ? 'Puedes pasar por él al local.' : `Lo llevamos a: ${x.entrega.direccion}.`) + ` Total: ${din(x.total)}. Puedes ver cómo va aquí: ${location.origin}/seguimiento/${x.codigo}`;
      window.open('https://wa.me/52' + x.telefono + '?text=' + encodeURIComponent(texto), '_blank', 'noopener');
    };
  }

  // ================= VENTAS =================
  let diaElegido = '', ventasDia = null;
  const hoyMx = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  $('#diaVentas').onchange = e => { diaElegido = e.target.value === hoyMx() ? '' : e.target.value; if (diaElegido) cargarDia(diaElegido); else { ventasDia = null; pintarVentas(); } };
  async function cargarDia(dia) {
    try { ventasDia = await api('/caja/ventas/' + dia); pintarVentas(); } catch (e) { avisoError(e.message); }
  }
  $('#btnCorte').onclick = () => {
    const dia = diaElegido || hoyMx();
    const lista = (diaElegido && ventasDia ? ventasDia : D.ventas);
    const validas = lista.filter(v => !v.cancelada), canceladas = lista.length - validas.length;
    const suma = m => validas.filter(v => !m || v.metodo === m).reduce((a, v) => a + v.total, 0);
    const papel = `<div class="ticket-papel" id="papel"><div class="c"><b>DE RAÍZ FLORERÍA</b><br>CORTE DE CAJA<br>${esc(new Date(dia + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}<br>Impreso: ${new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</div><hr>
      <div class="r"><span>Ventas</span><span>${validas.length}</span></div>${canceladas ? `<div class="r"><span>Canceladas</span><span>${canceladas}</span></div>` : ''}<hr>
      <div class="r"><span>Efectivo</span><span>${din(suma('efectivo'))}</span></div><div class="r"><span>Tarjeta</span><span>${din(suma('tarjeta'))}</span></div><div class="r"><span>Transferencia</span><span>${din(suma('transferencia'))}</span></div><hr>
      <div class="r"><b>TOTAL</b><b>${din(suma())}</b></div><hr>
      ${validas.map(v => `<div class="r"><span>${esc(v.folio)} ${new Date(v.t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })} ${esc(v.metodo)}</span><span>${din(v.total)}</span></div>`).join('')}</div>`;
    abrir(`<h3>Corte de caja${cerrarX}</h3>${papel}<button class="confirmar" id="imprimirCorte">Imprimir</button>`);
    $('#imprimirCorte').onclick = () => { $('#impresion').innerHTML = $('#papel').outerHTML; $('#impresion').hidden = false; window.print(); $('#impresion').hidden = true; };
  };
  function pintarVentas() {
    if (!D.dueno) return irA('vender');
    const dia = diaElegido || hoyMx();
    if (!$('#diaVentas').value) $('#diaVentas').value = dia;
    $('#diaVentas').max = hoyMx();
    const lista = diaElegido && ventasDia ? ventasDia : D.ventas;
    $('#fechaVentas').textContent = new Date(dia + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const validas = lista.filter(v => !v.cancelada);
    const suma = m => validas.filter(v => !m || v.metodo === m).reduce((a, v) => a + v.total, 0);
    $('#cajas').innerHTML = `<div class="caja total"><small>Total (${validas.length} ventas)</small><b>${din(suma())}</b></div>
      <div class="caja"><small>Efectivo</small><b>${din(suma('efectivo'))}</b></div>
      <div class="caja"><small>Tarjeta</small><b>${din(suma('tarjeta'))}</b></div>
      <div class="caja"><small>Transferencia</small><b>${din(suma('transferencia'))}</b></div>`;
    const t = $('#tablaVentas'); t.innerHTML = '';
    if (!lista.length) t.innerHTML = '<div class="vacio"><b>No hay ventas</b>Las ventas que cobres aparecerán aquí.</div>';
    lista.forEach(v => {
      const d = document.createElement('button'); d.className = 'venta' + (v.cancelada ? ' cancelada' : '');
      d.innerHTML = `<b>${esc(v.folio)}</b><span class="hora">${new Date(v.t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span><span>${esc(v.lineas.map(l => l.cant + ' ' + l.nombre).join(', '))}</span><span class="met">${esc(v.metodo)}</span><span class="imp">${din(v.total)}</span>`;
      d.onclick = () => mostrarTicket(v);
      t.append(d);
    });
  }

  // ================= INVENTARIO =================
  function inventario() {
    const bajos = D.insumos.filter(x => x.stock <= x.minimo);
    const sinPrecio = D.insumos.filter(x => !x.venta);
    let h = '';
    if (!D.insumos.length) {
      h = `<div class="vacio"><b>Aún no hay insumos</b>${D.dueno ? 'Agrega tus flores, relleno, papel, cintas y bases con el botón de abajo.' : 'El dueño debe agregar las flores, el papel y las cintas.'}</div>`;
    } else {
      h = `<div class="acciones-control">
        <button class="grande verde" id="btnLlego">Llegó mercancía<small>Flor, papel, cintas o bases</small></button>
        <button class="grande rojo" id="btnMerma">Registrar merma<small>Lo que se marchitó, rompió o tiró</small></button>
      </div>
      <div class="cajas">
        ${D.dueno ? `<div class="caja"><small>Valor del inventario</small><b>${din(D.insumos.reduce((a, x) => a + x.stock * x.costo, 0))}</b></div>
        <div class="caja"><small>Merma este mes</small><b style="color:var(--baya)">${din(D.mermasMes.monto)}</b></div>` :
        `<div class="caja"><small>Mermas este mes</small><b>${D.mermasMes.n}</b></div>`}
        <div class="caja"><small>Por agotarse</small><b style="color:${bajos.length ? 'var(--baya)' : 'var(--verde)'}">${bajos.length}</b></div>
        <div class="caja"><small>Insumos</small><b>${D.insumos.length}</b></div>
      </div>`;
      if (bajos.length) h += `<div class="aviso">Hay que pedir: ${bajos.map(x => `<b>${esc(x.nombre)}</b> (${x.stock ? 'quedan ' + num(x.stock) : 'no hay'})`).join(', ')}</div>`;
      if (sinPrecio.length) h += `<div class="aviso amarillo">${D.dueno ? 'Ponles precio' : 'Les falta precio (lo pone el dueño)'}: ${sinPrecio.map(x => `<b>${esc(x.nombre)}</b>`).join(', ')}. Mientras, no se usan en Armar ramo.</div>`;
      TIPOS.forEach(t => {
        const lista = D.insumos.filter(x => x.tipo === t);
        if (!lista.length) return;
        h += `<h4 class="grupo">${t}</h4><div class="tabla-ventas">` + lista.map(x => {
          const pct = Math.min(100, x.stock / Math.max(1, x.minimo * 2) * 100);
          const linea = !x.venta ? '<em class="falta">Sin precio</em>' : D.dueno ? `Cuesta ${din(x.costo)} · se vende a ${din(x.venta)}` : '';
          return `<button class="insumo" data-i="${x.id}"><span class="nom">${esc(x.nombre)}<small>${linea}</small></span>
            <span class="barra-stock"><i style="width:${pct}%;background:${x.stock <= x.minimo ? 'var(--baya)' : 'var(--verde)'}"></i></span>
            <span class="cant ${x.stock <= x.minimo ? 'bajo' : ''}">${num(x.stock)} <small>${plural(x.stock, x.unidad)}</small></span></button>`;
        }).join('') + '</div>';
      });
    }
    h += `<div class="botones-pie">${D.insumos.length ? '<button class="acc" id="btnConteo">Hice conteo</button>' : ''}${D.dueno ? '<button class="acc" id="nuevoInsumo">+ Agregar insumo</button>' : ''}</div>`;
    $('#invCuerpo').innerHTML = h;
    if ($('#btnLlego')) $('#btnLlego').onclick = () => elegirInsumo('¿Qué llegó?', llego);
    if ($('#btnMerma')) $('#btnMerma').onclick = () => elegirInsumo('¿Qué se echó a perder?', mermar, true);
    if ($('#btnConteo')) $('#btnConteo').onclick = conteo;
    if ($('#nuevoInsumo')) $('#nuevoInsumo').onclick = () => editarInsumo();
    $$('#invCuerpo .insumo').forEach(b => b.onclick = () => {
      const x = ins(b.dataset.i);
      if (D.dueno) return editarInsumo(x);
      abrir(`<h3>${esc(x.nombre)}${cerrarX}</h3><p style="color:var(--gris);margin-top:-.5rem">Hay ${num(x.stock)} ${plural(x.stock, x.unidad)}</p>
        <div class="acciones-control" style="margin:0"><button class="grande verde" id="a1">Llegó</button><button class="grande rojo" id="a2" ${x.stock > 0 ? '' : 'disabled'}>Merma</button></div>`);
      $('#a1').onclick = () => llego(x); $('#a2').onclick = () => mermar(x);
    });
  }

  function elegirInsumo(titulo, siguiente, soloConStock) {
    abrir(`<h3>${titulo}${cerrarX}</h3>` + TIPOS.map(t => {
      const l = D.insumos.filter(x => x.tipo === t && (!soloConStock || x.stock > 0));
      return l.length ? `<div class="etq">${t}</div><div class="elegir">${l.map(x => `<button data-i="${x.id}"><b>${esc(x.nombre)}</b><small>Hay ${num(x.stock)} ${plural(x.stock, x.unidad)}</small></button>`).join('')}</div>` : '';
    }).join(''));
    $$('#hoja .elegir button').forEach(b => b.onclick = () => siguiente(ins(b.dataset.i)));
  }

  function llego(x) {
    abrir(`<h3>Llegó: ${esc(x.nombre)}${cerrarX}</h3>
      <label class="etq">¿Cuántos ${plural(2, x.unidad)} llegaron?</label>
      <div class="rapidos">${[10, 25, 50, 100].map(v => `<button data-v="${v}">${v}</button>`).join('')}</div>
      <input class="campo" id="cantLlego" type="number" inputmode="decimal" min="0" placeholder="Cantidad">
      ${D.dueno ? `<label class="etq" style="display:block;margin-top:1rem">¿Cuánto pagaste en total? (opcional, actualiza el costo)</label>
      <input class="campo" id="costoLlego" type="number" inputmode="decimal" min="0" placeholder="$0">` : ''}
      <input class="campo" id="provLlego" placeholder="Proveedor (opcional)" maxlength="80" style="font-size:1.05rem">
      <p class="calc" id="calcLlego"></p>
      <button class="confirmar" id="okLlego" disabled>Guardar entrada</button>`);
    const totalPagado = () => $('#costoLlego') ? Number($('#costoLlego').value) : 0;
    const calc = () => {
      const c = Number($('#cantLlego').value), t = totalPagado();
      $('#okLlego').disabled = !(c > 0);
      $('#calcLlego').textContent = c > 0 ? `Quedarán ${num(x.stock + c)} ${plural(2, x.unidad)}` + (t > 0 ? ` · te salió a ${din(t / c)} cada ${x.unidad}` : '') : '';
    };
    $$('#hoja .rapidos button').forEach(b => b.onclick = () => {
      $$('#hoja .rapidos button').forEach(o => o.setAttribute('aria-pressed', String(o === b)));
      $('#cantLlego').value = b.dataset.v; calc();
    });
    $('#cantLlego').oninput = calc; if ($('#costoLlego')) $('#costoLlego').oninput = calc;
    $('#okLlego').onclick = async () => {
      const c = Number($('#cantLlego').value);
      $('#okLlego').disabled = true;
      if (await accion('/caja/entrada', { i: x.id, cant: c, total: totalPagado() || 0, proveedor: $('#provLlego').value.trim() })) { cerrar(); aviso(`Se sumaron ${num(c)} ${plural(c, x.unidad)} de ${x.nombre}`); }
      else $('#okLlego').disabled = false;
    };
  }

  function mermar(x) {
    let motivo = 'Se marchitó';
    abrir(`<h3>Merma: ${esc(x.nombre)}${cerrarX}</h3>
      <label class="etq">¿Cuántos ${plural(2, x.unidad)}? (hay ${num(x.stock)})</label>
      <input class="campo" id="cantMerma" type="number" inputmode="decimal" min="0" max="${x.stock}" placeholder="Cantidad">
      <label class="etq" style="display:block;margin-top:1rem">¿Por qué?</label>
      <div class="motivos">${['Se marchitó', 'Se rompió o maltrató', 'Muestra o regalo', 'Otro'].map((m, n) => `<button aria-pressed="${n === 0}">${m}</button>`).join('')}</div>
      <p class="calc" id="calcMerma"></p>
      <button class="confirmar rojo" id="okMerma" disabled>Registrar merma</button>`);
    $$('#hoja .motivos button').forEach(b => b.onclick = () => {
      motivo = b.textContent;
      $$('#hoja .motivos button').forEach(o => o.setAttribute('aria-pressed', String(o === b)));
    });
    $('#cantMerma').oninput = () => {
      const c = Number($('#cantMerma').value);
      $('#okMerma').disabled = !(c > 0 && c <= x.stock);
      $('#calcMerma').textContent = c > x.stock ? `Solo hay ${num(x.stock)}` : c > 0 ? `Quedarán ${num(x.stock - c)}` + (D.dueno ? ` · pérdida ${din(c * x.costo)}` : '') : '';
    };
    $('#okMerma').onclick = async () => {
      const c = Number($('#cantMerma').value);
      $('#okMerma').disabled = true;
      if (await accion('/caja/merma', { i: x.id, cant: c, motivo })) { cerrar(); aviso(`Merma registrada: ${num(c)} ${plural(c, x.unidad)} de ${x.nombre}`); }
      else $('#okMerma').disabled = false;
    };
  }

  function conteo() {
    abrir(`<h3>Conteo de inventario${cerrarX}</h3>
      <p style="color:var(--gris);margin:-.4rem 0 1rem">Escribe lo que contaste. Deja igual lo que no contaste.</p>
      <div class="conteo">${D.insumos.map(x => `<label><span>${esc(x.nombre)}<small>Sistema: ${num(x.stock)} ${plural(x.stock, x.unidad)}</small></span><input type="number" inputmode="decimal" min="0" data-i="${x.id}" value="${x.stock}"></label>`).join('')}</div>
      <button class="confirmar" id="okConteo">Guardar conteo</button>`);
    $('#okConteo').onclick = async () => {
      const items = $$('#hoja .conteo input').filter(i => i.value !== '' && Number(i.value) !== ins(i.dataset.i).stock).map(i => ({ i: i.dataset.i, stock: Number(i.value) }));
      if (!items.length) { cerrar(); return aviso('Todo coincide'); }
      if (await accion('/caja/conteo', { items })) { cerrar(); aviso(`Conteo guardado: ${items.length} ajuste${items.length > 1 ? 's' : ''}`); }
    };
  }

  // Solo el dueño
  function editarInsumo(x) {
    const nuevo = !x;
    x = x || { nombre: '', tipo: 'Flor', unidad: 'tallo', stock: 0, costo: 0, precio: 0, minimo: 0, base: 0 };
    abrir(`<h3>${nuevo ? 'Insumo nuevo' : esc(x.nombre)}${cerrarX}</h3>
      <form class="form" id="formIns">
        <label>Nombre<input id="fNom" value="${esc(x.nombre)}" maxlength="60" placeholder="Ej. Rosa roja" required></label>
        <label>Tipo<select id="fTipo">${TIPOS.map(t => `<option ${t === x.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Se cuenta por<select id="fUni">${UNIDADES.map(t => `<option ${t === x.unidad ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Cantidad que hay<input id="fStock" type="number" inputmode="decimal" min="0" step="0.5" value="${x.stock}"></label>
        <label>Avisar cuando queden<input id="fMin" type="number" inputmode="decimal" min="0" value="${x.minimo}"></label>
        <label>Lo que te cuesta (c/u)<input id="fCosto" type="number" inputmode="decimal" min="0" step="0.01" value="${x.costo}"></label>
        <label class="solo-fijo">Precio fijo al cliente (c/u)<input id="fPrecio" type="number" inputmode="decimal" min="0" step="0.01" value="${x.precio || 0}"></label>
        <label class="solo-fijo">Poner en cada ramo armado<input id="fBase" type="number" inputmode="decimal" min="0" step="0.5" value="${x.base || 0}"></label>
      </form>
      <p class="calc" id="notaPrecio"></p>
      <button class="confirmar" id="okIns">Guardar</button>
      ${nuevo ? '' : '<button class="acc" id="borrarIns" style="width:100%;margin-top:.6rem;color:var(--baya)">Eliminar insumo</button>'}`);
    const ajustar = () => {
      const flor = ['Flor', 'Relleno y follaje'].includes($('#fTipo').value);
      $$('#hoja .solo-fijo').forEach(l => { l.hidden = flor; });
      $('#notaPrecio').textContent = flor ? `Se vende a ${din(Math.round((Number($('#fCosto').value) || 0) * (1 + D.ganancia / 100)))} cada uno (le ganas ${D.ganancia}%)` : 'Papel, cintas y bases llevan precio fijo. «Poner en cada ramo armado» es cuánto se agrega solo al armar un ramo (0 = no se agrega).';
    };
    $('#fTipo').onchange = ajustar; $('#fCosto').oninput = ajustar; ajustar();
    $('#okIns').onclick = async () => {
      if (!$('#fNom').value.trim()) return $('#fNom').focus();
      const ok = await accion('/caja/insumo', {
        id: x.id, nombre: $('#fNom').value.trim(), tipo: $('#fTipo').value, unidad: $('#fUni').value,
        stock: Number($('#fStock').value) || 0, minimo: Number($('#fMin').value) || 0, costo: Number($('#fCosto').value) || 0,
        precio: Number($('#fPrecio').value) || 0, base: Number($('#fBase').value) || 0
      });
      if (ok) { cerrar(); aviso(nuevo ? 'Insumo agregado' : 'Guardado'); ramo.envoltura = null; }
    };
    if ($('#borrarIns')) $('#borrarIns').onclick = async () => {
      if (!confirm(`¿Eliminar ${x.nombre}? También se quita de las recetas.`)) return;
      if (await accion('/caja/insumo/' + x.id, null, 'DELETE')) { cerrar(); aviso('Insumo eliminado'); ramo.envoltura = null; }
    };
  }

  // ================= ARMAR RAMO =================
  const ramo = { presupuesto: 300, flores: [], envoltura: null, cant: {} };
  const PRESUPUESTOS = [200, 300, 400, 500, 800];
  function envolturaInicial() {
    if (ramo.envoltura) return;
    ramo.envoltura = {};
    D.insumos.filter(x => !esFlor(x) && x.base > 0 && x.venta).forEach(x => { ramo.envoltura[x.id] = x.base; });
  }
  // Reparte el presupuesto: un tallo de cada flor por turno; el relleno, uno por cada 3 flores
  function calcular() {
    const env = Object.entries(ramo.envoltura).filter(([i, c]) => c > 0 && ins(i));
    let resto = ramo.presupuesto - env.reduce((a, [i, c]) => a + ins(i).venta * c, 0);
    const flores = ramo.flores.map(ins).filter(x => x && x.venta && x.stock > 0);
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
          if (x.venta <= resto && cant[x.id] < x.stock) { cant[x.id]++; resto -= x.venta; puso = true; }
        }
      }
    }
    ramo.cant = cant;
  }
  function armar() {
    ramo.flores = ramo.flores.filter(i => ins(i));
    envolturaInicial();
    const flores = D.insumos.filter(esFlor), env = D.insumos.filter(x => !esFlor(x) && x.venta);
    if (!flores.some(x => x.venta && x.stock > 0)) {
      $('#armarCuerpo').innerHTML = `<div class="vacio"><b>Aún no hay flores con precio</b>${D.dueno ? 'Agrega tus flores en Inventario y ponles lo que te cuestan.' : 'El dueño debe agregar las flores y sus precios.'}</div>`;
      return;
    }
    if (!ramo.flores.length) { const f = flores.find(x => x.tipo === 'Flor' && x.venta && x.stock > 0); if (f) ramo.flores = [f.id]; }
    const otro = !PRESUPUESTOS.includes(ramo.presupuesto);
    $('#armarCuerpo').innerHTML = `<div class="armar">
      <div class="armar-izq">
        <div class="paso-armar"><span class="n">1</span>¿De cuánto quiere el ramo?</div>
        <div class="rapidos presupuestos">${PRESUPUESTOS.map(v => `<button data-p="${v}" aria-pressed="${ramo.presupuesto === v}">${pesos(v)}</button>`).join('')}<button data-p="otro" aria-pressed="${otro}">Otro</button></div>
        <input class="campo" id="otroPres" type="number" inputmode="numeric" placeholder="Cantidad" value="${ramo.presupuesto}" ${otro ? '' : 'hidden'}>
        <div class="paso-armar"><span class="n">2</span>¿Qué flores lleva? <small>Toca una o varias</small></div>
        <div class="flores-sel">${flores.map(x => {
          const ok = x.venta && x.stock > 0;
          return `<button data-f="${x.id}" aria-pressed="${ramo.flores.includes(x.id)}" ${ok ? '' : 'disabled'}><b>${esc(x.nombre)}</b><small>${!x.venta ? 'Sin precio' : x.stock <= 0 ? 'No hay' : pesos(x.venta) + ' c/' + x.unidad}</small></button>`;
        }).join('')}</div>
        ${env.length ? `<div class="paso-armar"><span class="n">3</span>Envoltura y base <small>Precio fijo</small></div>
        <div class="envoltura">${env.map(x => `<div class="env"><span>${esc(x.nombre)}<small>${pesos(x.venta)} c/${x.unidad}</small></span>
          <div class="paso"><button data-e="${x.id}" data-a="-">−</button><span>${num(ramo.envoltura[x.id] || 0)}</span><button data-e="${x.id}" data-a="+">+</button></div></div>`).join('')}</div>` : ''}
      </div>
      <div class="armar-der" id="resultado"></div>
    </div>`;
    const c = $('#armarCuerpo');
    $$('[data-p]', c).forEach(b => b.onclick = () => {
      $$('[data-p]', c).forEach(o => o.setAttribute('aria-pressed', String(o === b)));
      if (b.dataset.p === 'otro') { $('#otroPres').hidden = false; $('#otroPres').focus(); $('#otroPres').select(); }
      else { $('#otroPres').hidden = true; ramo.presupuesto = Number(b.dataset.p); calcular(); resultado(); }
    });
    $('#otroPres').oninput = e => { ramo.presupuesto = Number(e.target.value) || 0; calcular(); resultado(); };
    $$('[data-f]', c).forEach(b => b.onclick = () => {
      const f = b.dataset.f;
      ramo.flores = ramo.flores.includes(f) ? ramo.flores.filter(x => x !== f) : [...ramo.flores, f];
      b.setAttribute('aria-pressed', String(ramo.flores.includes(f)));
      calcular(); resultado();
    });
    $$('[data-e]', c).forEach(b => b.onclick = () => {
      const x = ins(b.dataset.e), v = ramo.envoltura[x.id] || 0;
      ramo.envoltura[x.id] = b.dataset.a === '+' ? Math.min(x.stock, v + 1) : Math.max(0, v - 1);
      b.parentNode.querySelector('span').textContent = num(ramo.envoltura[x.id]);
      calcular(); resultado();
    });
    calcular(); resultado();
  }
  function lineasRamo() {
    const l = [];
    Object.entries(ramo.cant).forEach(([i, c]) => { if (c > 0) l.push({ i, c }); });
    Object.entries(ramo.envoltura).forEach(([i, c]) => { if (c > 0 && ins(i)) l.push({ i, c }); });
    return l;
  }
  function resultado() {
    const l = lineasRamo();
    const precio = l.reduce((a, x) => a + ins(x.i).venta * x.c, 0);
    const tallos = Object.values(ramo.cant).reduce((a, c) => a + c, 0);
    const sobra = ramo.presupuesto - precio;
    const envTotal = Object.entries(ramo.envoltura).reduce((a, [i, c]) => a + (ins(i) ? ins(i).venta * c : 0), 0);
    let h = `<div class="res-cab"><small>Ramo de ${pesos(ramo.presupuesto)}</small><b>${tallos} ${tallos === 1 ? 'tallo' : 'tallos'}</b></div>`;
    if (!ramo.flores.length) h += '<div class="vacio" style="padding:1.5rem 0">Elige al menos una flor.</div>';
    else if (envTotal >= ramo.presupuesto) h += `<div class="aviso">La envoltura ya cuesta ${pesos(envTotal)}. Sube el presupuesto o quita envoltura.</div>`;
    else if (!tallos) h += '<div class="aviso">No alcanza para ninguna flor de las elegidas.</div>';
    h += '<div class="res-lista">' + l.map(x => {
      const it = ins(x.i), fl = esFlor(it);
      return `<div class="res-fila ${fl ? 'flor' : ''}"><span class="c">${num(x.c)}</span><span class="nm">${esc(it.nombre)}<small>${plural(x.c, it.unidad)} · ${pesos(it.venta)} c/u</small></span>
        ${fl ? `<span class="aj"><button data-r="${x.i}" data-a="-">−</button><button data-r="${x.i}" data-a="+">+</button></span>` : '<span></span>'}<span class="st">${pesos(it.venta * x.c)}</span></div>`;
    }).join('') + '</div>';
    h += `<div class="res-total"><span>Precio del ramo</span><b>${pesos(precio)}</b></div>`;
    if (sobra > 0 && tallos) h += `<p class="res-sobra">Sobran ${pesos(sobra)} del presupuesto. Cóbrale ${pesos(precio)}.</p>`;
    if (sobra < 0) h += `<p class="res-sobra malo">Te pasaste ${pesos(-sobra)} del presupuesto.</p>`;
    if (D.dueno && tallos) { const costo = l.reduce((a, x) => a + ins(x.i).costo * x.c, 0); h += `<p class="res-gan">Te cuesta ${din(costo)} · ganas <b>${din(precio - costo)}</b></p>`; }
    h += `<button class="cobrar" id="agregarRamo" ${tallos ? '' : 'disabled'}>Agregar a la venta · ${pesos(precio)}</button>`;
    $('#resultado').innerHTML = h;
    $$('#resultado [data-r]').forEach(b => b.onclick = () => {
      const x = ins(b.dataset.r), v = ramo.cant[x.id] || 0;
      ramo.cant[x.id] = b.dataset.a === '+' ? Math.min(x.stock, v + 1) : Math.max(0, v - 1);
      resultado();
    });
    if (tallos) $('#agregarRamo').onclick = () => {
      const r = lineasRamo();
      const detalle = r.filter(x => esFlor(ins(x.i))).map(x => `${x.c} ${ins(x.i).nombre.toLowerCase()}`).join(', ');
      venta.push({ k: 'ramo' + Date.now(), tipo: 'ramo', nombre: 'Ramo armado', detalle, precio, cant: 1, receta: r });
      aviso('Ramo agregado a la venta');
      irA('vender');
    };
  }

  // ================= PRECIOS Y COSTOS (solo dueño) =================
  let actual = 'precios';
  $('#subpestanas').onclick = e => { const b = e.target.closest('button'); if (b) sub(b.dataset.s); };
  function sub(s) {
    if (!D || !D.dueno) return;
    actual = s;
    $$('#subpestanas button').forEach(b => b.setAttribute('aria-current', String(b.dataset.s === s)));
    ({ precios, recetas: pintarRecetas, movimientos, ajustes })[s]();
  }
  const cuerpo = () => $('#controlCuerpo');
  const vendibles = () => D.productos.flatMap(p => p.opciones.length
    ? p.opciones.map(o => ({ k: p.id + '|' + o.nombre, id: p.id, op: o.nombre, nombre: p.nombre, detalle: p.opciones.length > 1 ? o.nombre : '', precio: o.precio }))
    : [{ k: p.id + '|', id: p.id, op: '', nombre: p.nombre, detalle: '', precio: p.precio }]);
  const costoDe = r => (r || []).reduce((a, x) => a + (ins(x.i) ? ins(x.i).costo * x.c : 0), 0);
  const margen = (precio, costo) => precio ? Math.round((precio - costo) / precio * 100) : 0;

  function precios() {
    const flores = D.insumos.filter(esFlor), fijos = D.insumos.filter(x => !esFlor(x));
    cuerpo().innerHTML = `
      <div class="bloque"><h4 class="grupo">Flores y relleno</h4>
        <label class="ganancia">Le ganas a cada flor <span class="entrada-precio"><input id="ganancia" type="number" inputmode="numeric" min="0" value="${D.ganancia}"> %</span></label>
        <p class="sub">Pones lo que te cuesta cada flor y el precio al cliente se calcula solo. Con 100% una flor que te cuesta $10 se vende a $20.</p>
        ${flores.length ? `<div class="tabla-ventas">${flores.map(x => `<div class="precio-fila" data-i="${x.id}" data-c="costo"><span class="nom">${esc(x.nombre)}<small>por ${x.unidad}</small></span>
          <span class="costo">Te cuesta</span><label class="entrada-precio">$<input type="number" inputmode="decimal" min="0" step="0.01" value="${x.costo}"></label><span class="gan"></span></div>`).join('')}</div>` : '<p class="sub">Agrega flores en Inventario.</p>'}</div>
      <div class="bloque"><h4 class="grupo">Papel, cintas y bases <small>precio fijo</small></h4>
        ${fijos.length ? `<div class="tabla-ventas">${fijos.map(x => `<div class="precio-fila" data-i="${x.id}" data-c="precio"><span class="nom">${esc(x.nombre)}<small>por ${x.unidad} · te cuesta ${din(x.costo)}</small></span>
          <span class="costo">Al cliente</span><label class="entrada-precio">$<input type="number" inputmode="decimal" min="0" step="0.01" value="${x.precio || 0}"></label><span class="gan"></span></div>`).join('')}</div>` : '<p class="sub">Agrega papel, cintas y bases en Inventario.</p>'}</div>
      <div class="bloque"><h4 class="grupo">Arreglos del catálogo</h4>
        <div class="tabla-ventas">${vendibles().map(v => `<div class="precio-fila" data-k="${esc(v.k)}"><span class="nom">${esc(v.nombre)}${v.detalle ? `<small>${esc(v.detalle)}</small>` : ''}</span>
          <span class="costo">${D.recetas[v.k] ? 'Costo ' + din(costoDe(D.recetas[v.k])) : 'Sin receta'}</span><label class="entrada-precio">$<input type="number" inputmode="numeric" min="0" value="${v.precio == null ? '' : v.precio}" placeholder="A consultar"></label><span class="gan"></span></div>`).join('')}</div></div>
      <button class="confirmar fijo-abajo" id="okPrecios" disabled>Guardar precios</button>`;
    const filas = $$('.precio-fila', cuerpo());
    const g = () => Number($('#ganancia').value) || 0;
    const valor = f => f.querySelector('input').value === '' ? null : Number(f.querySelector('input').value);
    const act = () => {
      let cambios = g() !== D.ganancia ? 1 : 0;
      filas.forEach(f => {
        const val = valor(f);
        let antes, txt;
        if (f.dataset.i) {
          const x = ins(f.dataset.i);
          antes = x[f.dataset.c] || 0;
          txt = f.dataset.c === 'costo' ? `Se vende a <b>${din(Math.round((val || 0) * (1 + g() / 100)))}</b>` : `<span class="${(val || 0) > x.costo ? 'bueno' : 'malo'}">Ganas ${din((val || 0) - x.costo)}</span>`;
        } else {
          const v = vendibles().find(o => o.k === f.dataset.k), r = D.recetas[v.k];
          antes = v.precio;
          if (r && val != null) { const c = costoDe(r), m = margen(val, c); txt = `<span class="${m < 40 ? 'malo' : 'bueno'}">Ganas ${din(val - c)} (${m}%)</span>`; }
          else txt = '';
        }
        f.querySelector('.gan').innerHTML = txt;
        const cambio = val !== antes && val != null;
        f.classList.toggle('cambiado', cambio);
        if (cambio) cambios++;
      });
      $('#okPrecios').disabled = !cambios;
      $('#okPrecios').textContent = cambios ? `Guardar ${cambios} cambio${cambios > 1 ? 's' : ''}` : 'Guardar precios';
    };
    filas.forEach(f => f.querySelector('input').oninput = act);
    $('#ganancia').oninput = act;
    act();
    $('#okPrecios').onclick = async () => {
      const body = { ganancia: g(), insumos: [], productos: [] };
      filas.forEach(f => {
        const val = valor(f); if (val == null) return;
        if (f.dataset.i) body.insumos.push({ id: f.dataset.i, [f.dataset.c]: val });
        else { const v = vendibles().find(o => o.k === f.dataset.k); if (val !== v.precio) body.productos.push({ id: v.id, op: v.op, precio: val }); }
      });
      if (await accion('/caja/precios', body, 'PUT')) aviso('Precios guardados');
    };
  }

  function pintarRecetas() {
    const vs = vendibles();
    cuerpo().innerHTML = `<p class="sub">Lo que lleva cada arreglo del catálogo. Al venderlo en la caja se descuenta solo del inventario. Si no tiene receta, no descuenta nada.</p>` +
      (vs.length ? '<div class="recetas">' + vs.map(v => {
        const r = D.recetas[v.k] || [], costo = costoDe(r), m = margen(v.precio, costo), a = alcanza(r);
        return `<button class="receta" data-k="${esc(v.k)}">
          <div class="rt"><b>${esc(v.nombre)}</b>${v.detalle ? `<small>${esc(v.detalle)}</small>` : ''}</div>
          <div class="ri">${r.length ? r.map(x => ins(x.i) ? `${num(x.c)} ${esc(ins(x.i).nombre.toLowerCase())}` : '').filter(Boolean).join(' · ') : '<i>Sin receta todavía. Toca para armarla.</i>'}</div>
          ${r.length ? `<div class="rn"><span>Costo <b>${din(costo)}</b></span><span>Precio <b>${v.precio == null ? 'a consultar' : din(v.precio)}</b></span>${v.precio != null ? `<span class="${m < 40 ? 'malo' : 'bueno'}">Ganas <b>${din(v.precio - costo)}</b> (${m}%)</span>` : ''}<span>Alcanza para <b>${a}</b></span></div>` : ''}
        </button>`;
      }).join('') + '</div>' : '<div class="vacio"><b>No hay productos</b>Agrégalos en el panel de administración.</div>');
    $$('.receta', cuerpo()).forEach(b => b.onclick = () => editarReceta(vs.find(v => v.k === b.dataset.k)));
  }
  function editarReceta(v) {
    const r = (D.recetas[v.k] || []).filter(x => ins(x.i)).map(x => ({ ...x }));
    const pintarR = () => {
      const costo = costoDe(r);
      abrir(`<h3>${esc(v.nombre)}${cerrarX}</h3>
        ${v.detalle ? `<p style="margin:-.6rem 0 1rem;color:var(--gris)">${esc(v.detalle)}</p>` : ''}
        <div class="ingredientes">${r.length ? r.map((x, n) => `<div class="ing"><span>${esc(ins(x.i).nombre)}<small>${din(ins(x.i).costo * x.c)}</small></span>
          <div class="paso"><button data-n="${n}" data-a="-">−</button><span>${num(x.c)} <small>${ins(x.i).unidad}</small></span><button data-n="${n}" data-a="+">+</button><button data-n="${n}" data-a="x" class="quitar">Quitar</button></div></div>`).join('') : '<div class="vacio" style="padding:1.2rem">Aún no lleva nada.</div>'}</div>
        <label class="etq" style="display:block;margin-top:1rem">Agregar</label>
        <select class="campo" id="agrIng" style="font-size:1.05rem"><option value="">${D.insumos.length ? 'Elige un insumo...' : 'Primero agrega insumos en Inventario'}</option>${D.insumos.filter(i => !r.some(x => x.i === i.id)).map(i => `<option value="${i.id}">${esc(i.nombre)}</option>`).join('')}</select>
        <div class="resumen-receta"><span>Costo <b>${din(costo)}</b></span>${v.precio != null ? `<span>Precio <b>${din(v.precio)}</b></span><span class="${margen(v.precio, costo) < 40 ? 'malo' : 'bueno'}">Ganas <b>${din(v.precio - costo)}</b> (${margen(v.precio, costo)}%)</span>` : ''}</div>
        <button class="confirmar" id="okReceta">Guardar receta</button>`);
      $$('#hoja .ing [data-a]').forEach(b => b.onclick = () => {
        const x = r[b.dataset.n], paso = ins(x.i).unidad === 'metro' ? 0.5 : 1;
        if (b.dataset.a === '+') x.c += paso; else if (b.dataset.a === '-') x.c = Math.max(paso, x.c - paso); else r.splice(b.dataset.n, 1);
        pintarR();
      });
      $('#agrIng').onchange = e => { if (e.target.value) { r.push({ i: e.target.value, c: 1 }); pintarR(); } };
      $('#okReceta').onclick = async () => { if (await accion('/caja/receta', { k: v.k, items: r }, 'PUT')) { cerrar(); aviso('Receta guardada'); } };
    };
    pintarR();
  }

  async function movimientos() {
    cuerpo().innerHTML = '<p class="sub">Cargando...</p>';
    let movs;
    try { movs = await api('/caja/movimientos'); } catch (e) { cuerpo().innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    if (actual !== 'movimientos') return;
    cuerpo().innerHTML = `<p class="sub">Todo lo que entró, salió o cambió, y quién lo hizo.</p><div class="tabla-ventas">` +
      (movs.length ? movs.map(m => `<div class="mov"><span class="hora">${new Date(m.t).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })} ${new Date(m.t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}<small>${esc(m.quien)}</small></span>
          <span class="tipo t-${esc(m.tipo.split(' ')[0].toLowerCase())}">${esc(m.tipo)}</span>
          <span>${esc(m.nombre)}${m.nota ? `<small>${esc(m.nota)}</small>` : ''}</span>
          <span class="imp">${m.cant ? (m.cant > 0 ? '+' : '') + num(m.cant) + (m.unidad ? ' ' + plural(Math.abs(m.cant), m.unidad) : '') : ''}${m.monto ? `<small>${din(m.monto)}</small>` : ''}</span></div>`).join('')
        : '<div class="vacio"><b>Sin movimientos</b>Aquí aparecerán las llegadas, mermas, ventas y cambios de precio.</div>') + '</div>';
  }

  function ajustes() {
    cuerpo().innerHTML = `<div class="bloque"><h4 class="grupo">Clave de florista</h4>
      <p class="sub">${D.claveCreada ? 'Ya hay una clave. Si la cambias, la caja se cierra en los aparatos de las floristas y entran con la nueva.' : 'Crea la clave con la que tus floristas entrarán a la caja con «Entrar como florista». No les des tu contraseña de administrador.'}</p>
      <form id="formClave" class="cliente-fila" style="max-width:480px"><input id="nuevaClave" type="text" autocomplete="off" minlength="4" maxlength="40" placeholder="Clave nueva (mínimo 4)" required><button type="submit">${D.claveCreada ? 'Cambiar' : 'Crear'}</button></form>
      <p class="sub" style="margin-top:1.2rem">La caja está en <b>${esc(location.origin)}/caja</b>. Tú usas esta otra página, <b>${esc(location.origin)}/control</b>, con tu contraseña de administrador.</p></div>`;
    $('#formClave').addEventListener('submit', async e => {
      e.preventDefault();
      if (await accion('/caja/clave', { clave: $('#nuevaClave').value }, 'PUT')) {
        aviso(D.claveCreada ? 'Clave guardada' : 'Clave creada');
        $('#nuevaClave').value = '';
        // Si el dueño entró sin clave de caja, ahora este aparato puede quedarse como caja
      }
    });
  }

  // ---------- Inicio ----------
  if (token) cargar(); else mostrarEntrar();
})();
