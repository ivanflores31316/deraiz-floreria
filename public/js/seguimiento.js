(function () {
  const $ = s => document.querySelector(s);
  const el = (tag, attrs = {}, ...hijos) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v;
      else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
    }
    for (const h of hijos.flat()) if (h != null) n.append(h.nodeType ? h : document.createTextNode(h));
    return n;
  };
  const dinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  const fechaCorta = f => { const [a, m, d] = f.split('-'); return new Date(a, m - 1, d).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }); };
  const horaTxt = t => new Date(t).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  $('#anio').textContent = new Date().getFullYear();
  const mostrar = id => ['cargando', 'sinCodigo', 'vista'].forEach(x => { $('#' + x).hidden = x !== id; });

  // Pasos que ve el cliente según el tipo de pedido y la forma de entrega
  function pasos(d) {
    if (d.tipo === 'apartado') return [
      ['pendiente', 'Solicitud recibida', 'Te enviamos los datos para el anticipo.'],
      ['apartado', 'Fecha apartada', 'Recibimos tu anticipo.'],
      ['preparado', 'Ramo preparado', 'Tu ramo está listo para el gran día.'],
      ['entregado', 'Entregado', '']
    ];
    const recoge = d.entrega.tipo !== 'zona';
    return [
      d.personalizado ? ['recibido', 'Solicitud recibida', 'Revisamos tus fotos y te enviamos la cotización por WhatsApp.'] : ['recibido', 'Pedido recibido', 'Lo revisaremos y te confirmaremos por WhatsApp.'],
      ['confirmado', 'Confirmado', 'Tu pedido quedó confirmado.'],
      ['preparando', 'En preparación', 'Estamos armando tu pedido.'],
      recoge ? ['listo', 'Listo para recoger', 'Ya puedes pasar por él a la florería.'] : ['en_camino', 'En camino', 'Tu pedido va en camino.'],
      ['entregado', 'Entregado', '']
    ];
  }

  let datos = null, sitio = null;
  async function cargar(codigo, primera) {
    const r = await fetch('/api/seguimiento/' + encodeURIComponent(codigo));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (!primera) return;
      $('#sinCodigoTexto').textContent = j.error || 'No encontramos ese pedido.';
      pintarMisPedidos(); return mostrar('sinCodigo');
    }
    datos = j; pintar(); mostrar('vista');
  }

  function pintar() {
    const d = datos;
    $('#sFolio').textContent = d.folio;
    const lista = pasos(d);
    const cancelado = d.estado === 'cancelado';
    // En los pedidos para recoger, "En camino" no aplica (y viceversa)
    const idx = lista.findIndex(p => p[0] === d.estado);
    const actual = cancelado ? -1 : (idx >= 0 ? idx : 0);
    const titulo = cancelado ? 'Pedido cancelado' : lista[actual][1];
    $('#sTitulo').textContent = titulo;
    $('#sIntro').textContent = cancelado
      ? 'Este pedido fue cancelado. Si tienes dudas, escríbenos por WhatsApp.'
      : `Hola ${d.nombre}. ${lista[actual][2]}`.trim();

    const cuando = {};
    (d.historial || []).forEach(h => { cuando[h.estado] = h.t; });
    const ol = $('#sPasos'); ol.innerHTML = '';
    lista.forEach((p, i) => {
      const clase = cancelado ? 'pendiente' : i < actual ? 'hecho' : i === actual ? 'actual' : 'pendiente';
      ol.append(el('li', { class: 'seg-paso seg-paso--' + clase },
        el('span', { class: 'seg-paso__punto' }),
        el('div', {}, el('strong', {}, p[1]), cuando[p[0]] && clase !== 'pendiente' ? el('small', {}, horaTxt(cuando[p[0]])) : null)));
    });
    ol.classList.toggle('seg-pasos--cancelado', cancelado);

    // Pedido personalizado: fotos de referencia y lo que pidió el cliente
    document.querySelectorAll('.seg-fotos, .seg-nota').forEach(n => n.remove());
    const pz = d.personalizado;
    if (pz) {
      const caja = $('#sLineas');
      const fotos = el('div', { class: 'seg-fotos' }, pz.fotos.map((u, i) => el('img', { src: u, alt: 'Foto de referencia ' + (i + 1), loading: 'lazy' })));
      caja.before(fotos);
      if (pz.descripcion) caja.before(el('p', { class: 'seg-nota' }, pz.descripcion));
    }
    const ul = $('#sLineas'); ul.innerHTML = '';
    d.lineas.forEach(l => ul.append(el('li', {}, el('span', {}, `${l.cant} × ${l.nombre}`), l.detalle ? el('small', {}, l.detalle) : null)));

    const dl = $('#sDatos'); dl.innerHTML = '';
    const dato = (t, v) => { if (v) dl.append(el('dt', {}, t), el('dd', {}, v)); };
    if (d.tipo === 'apartado') dato('Ocasión', `${d.ocasion || 'Fecha especial'} de ${d.para}`);
    dato('Entrega', d.entrega.tipo === 'zona' ? `A domicilio (${d.entrega.zona})` : 'Recoger en la florería');
    dato('Fecha', d.fecha ? fechaCorta(d.fecha) + (d.horario ? ', ' + d.horario.toLowerCase() : '') : '');
    if (pz) {
      dato('Colores', pz.colores.join(', '));
      dato('Presupuesto', pz.presupuesto != null ? dinero.format(pz.presupuesto) : '');
      dato('Ocasión', pz.ocasion);
      dato('Cotización', d.total != null ? dinero.format(d.total) : 'Te la enviamos por WhatsApp');
    } else if (d.total != null) dato('Total', dinero.format(d.total) + (d.aConsultar ? ' más productos a consultar' : ''));
    else dato('Total', 'Por cotizar');
    if (d.tipo === 'apartado' && d.anticipo != null) dato('Anticipo', dinero.format(d.anticipo) + (d.anticipoPagado ? ' (recibido)' : ' (pendiente)'));

    if (sitio && sitio.whatsapp) {
      $('#sWhats').hidden = false;
      $('#sWhats').href = 'https://wa.me/' + sitio.whatsapp + '?text=' + encodeURIComponent(`Hola, tengo una duda sobre mi pedido ${d.folio}.`);
    }
    $('#sActualizado').textContent = 'Esta página se actualiza sola. Última revisión: ' + new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  }

  function pintarMisPedidos() {
    let mis = [];
    try { mis = JSON.parse(localStorage.getItem('deraiz-mis-pedidos')) || []; } catch {}
    const ul = $('#misPedidos'); ul.innerHTML = '';
    if (mis.length) ul.append(el('li', { class: 'seg-mis__titulo' }, 'Pedidos hechos desde este teléfono:'));
    mis.forEach(x => ul.append(el('li', {}, el('a', { href: '/seguimiento/' + x.codigo }, x.folio + ' · ' + new Date(x.creado).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })))));
  }

  (async () => {
    const cat = await fetch('/api/catalogo').then(r => r.json()).catch(() => null);
    if (cat) { sitio = cat.site; Adornos.aplicar(cat.site.temporada !== 'ninguna' ? cat.site.temporada : ''); }
    const codigo = (location.pathname.match(/^\/seguimiento\/([\w-]+)/) || [])[1];
    if (!codigo) { pintarMisPedidos(); return mostrar('sinCodigo'); }
    await cargar(codigo, true);
    // Se actualiza sola mientras está abierta
    setInterval(() => { if (!document.hidden && datos) cargar(codigo, false).catch(() => {}); }, 30000);
  })().catch(() => { $('#cargando').textContent = 'No se pudo cargar. Intenta de nuevo más tarde.'; });
})();
