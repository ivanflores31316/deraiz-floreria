(function () {
  const $ = s => document.querySelector(s);
  const el = (tag, attrs = {}, ...hijos) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
    }
    for (const h of hijos.flat()) if (h != null) n.append(h.nodeType ? h : document.createTextNode(h));
    return n;
  };
  const dinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

  let datos = { site: {}, categorias: [], productos: [], galeria: [], extras: [], ocasiones: [], testimonios: [], envios: {} };
  let filtro = 'todo';
  const CLAVE = 'deraiz-pedido';
  let pedido = [];
  try { pedido = JSON.parse(localStorage.getItem(CLAVE)) || []; } catch { pedido = []; }
  const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(pedido)); } catch {} };

  // ---------- Precios ----------
  // Precio base de un producto: el de su tamaño más barato, o su precio único
  function precioDesde(p) {
    if (p.opciones && p.opciones.length) return Math.min(...p.opciones.map(o => o.precio));
    return p.precio;
  }
  function precioTxt(p) {
    const v = precioDesde(p);
    if (v == null) return 'Precio a consultar';
    return (p.opciones && p.opciones.length > 1 ? 'Desde ' : '') + dinero.format(v);
  }
  const extrasDe = p => (p.sinExtras ? [] : datos.extras);
  // Precio unitario de una línea del pedido (null si algo es "a consultar")
  function precioLinea(l) {
    const op = l.p.opciones && l.p.opciones.find(o => o.nombre === l.op);
    let base = op ? op.precio : (l.p.opciones && l.p.opciones.length ? null : l.p.precio);
    if (base == null) return null;
    for (const id of l.ex || []) {
      const x = datos.extras.find(e => e.id === id);
      if (!x || x.precio == null) return null;
      base += x.precio;
    }
    return base;
  }

  async function cargar() {
    const r = await fetch('/api/catalogo');
    datos = await r.json();
    // Pedidos guardados con la versión anterior del sitio
    pedido = pedido.map(l => Object.assign({ ex: [], op: null }, l, { k: l.k || l.id }))
      .filter(l => datos.productos.some(p => p.id === l.id && p.disponible !== false));
    pintarSitio();
    pintarOcasiones();
    pintarFiltros();
    pintarCatalogo();
    pintarGaleria();
    pintarEnvios();
    pintarTestimonios();
    pintarEntrega();
    pintarPedido();
  }

  function pintarSitio() {
    const s = datos.site;
    const tema = s.temporada && s.temporada !== 'ninguna' ? s.temporada : '';
    document.title = s.nombre || 'De Raíz Florería';
    Adornos.aplicar(tema);
    $('#aviso').hidden = !(tema && s.avisoNavidad);
    $('#aviso').textContent = s.avisoNavidad || '';
    $('#sobretitulo').hidden = !tema;
    $('#sobretitulo').textContent = tema === 'navidad' ? 'Temporada navideña' : Adornos.nombre(tema);
    $('#heroTitulo').textContent = s.heroTitulo || s.nombre;
    $('#heroTexto').textContent = s.heroTexto || '';
    if (s.heroImagen) {
      $('#heroImg').src = s.heroImagen;
      $('#arco').hidden = false; $('#portadaLogo').hidden = true;
    } else {
      $('#arco').hidden = true; $('#portadaLogo').hidden = false;
      $('#portadaLogo').src = tema ? '/img/logo-claro.png' : '/img/logo.png';
    }
    $('#nosotros').hidden = !s.nosotros;
    $('#nosotrosTexto').textContent = s.nosotros || '';
    document.querySelector('[data-si="nosotros"]').hidden = !s.nosotros;
    document.querySelector('[data-si="galeria"]').hidden = !datos.galeria.length;

    const pie = $('#pieDatos'); pie.innerHTML = '';
    const bloque = (titulo, contenido) => pie.append(el('div', {}, el('h4', {}, titulo), contenido));
    if (s.whatsapp) bloque('Pedidos', el('p', {}, el('a', { href: 'https://wa.me/' + s.whatsapp, target: '_blank', rel: 'noopener' }, 'WhatsApp ' + formatoTel(s.whatsapp))));
    if (s.direccion) bloque('Dirección', el('p', {}, s.direccion));
    if (s.horario) bloque('Horario', el('p', {}, s.horario));
    if (Redes.lista(s).length) bloque('Síguenos', Redes.botones(s, 'redes redes--pie'));
    const cab = $('#redesCabecera'); cab.innerHTML = '';
    cab.append(...Redes.botones(s, 'redes').childNodes);
    $('#pieNombre').textContent = s.nombre || '';
    $('#anio').textContent = new Date().getFullYear();

    // Tarjeta de lealtad (solo si el negocio la activó)
    const l = datos.lealtad || {};
    document.querySelectorAll('[data-si="lealtad"]').forEach(a => { a.hidden = !l.activo; });
    $('#lealtad').hidden = !l.activo;
    if (l.activo) {
      $('#promoTitulo').textContent = `Junta ${l.meta} sellos y llévate ${l.premio}`;
      const ps = $('#promoSellos'); ps.innerHTML = '';
      for (let i = 0; i < l.meta; i++) ps.append(el('span', { class: i < Math.ceil(l.meta / 2) ? 'lleno' : '' }));
    }

    // Ramo personalizado (necesita el WhatsApp de la florería)
    $('#personalizado').hidden = !s.whatsapp;
    document.querySelector('[data-si="personalizado"]').hidden = !s.whatsapp;

    // Fechas especiales
    const ag = datos.agenda || {};
    $('#agenda').hidden = !ag.activo;
    document.querySelector('[data-si="agenda"]').hidden = !ag.activo;
    $('#agendaTexto').textContent = ag.anticipo
      ? `Cumpleaños, aniversarios o cualquier fecha que no quieras olvidar. Lo apartas con el ${ag.anticipo}% de anticipo y te lo llevamos a domicilio o lo recoges en la florería.`
      : 'Cumpleaños, aniversarios o cualquier fecha que no quieras olvidar. Te lo llevamos a domicilio o lo recoges en la florería.';

    if (tema) Adornos.particulas(tema);
  }
  function formatoTel(n) {
    const d = n.slice(-10);
    return d.length === 10 ? d.replace(/(\d{2})(\d{4})(\d{4})/, '$1 $2 $3') : n;
  }

  // Aviso sobre el uso del almacenamiento del navegador (una sola vez)
  try {
    if (!localStorage.getItem('deraiz-aviso-datos')) $('#avisoDatos').hidden = false;
  } catch { $('#avisoDatos').hidden = false; }
  $('#avisoDatosOk').onclick = () => {
    $('#avisoDatos').hidden = true;
    try { localStorage.setItem('deraiz-aviso-datos', '1'); } catch {}
  };

  // ---------- Compra por ocasión ----------
  function pintarOcasiones() {
    const usadas = datos.ocasiones.filter(o => datos.productos.some(p => (p.ocasiones || []).includes(o.id)));
    $('#ocasiones').hidden = !usadas.length;
    const cont = $('#listaOcasiones'); cont.innerHTML = '';
    usadas.forEach(o => cont.append(el('button', {
      type: 'button', class: 'ocasion', onclick: () => {
        filtro = 'oc:' + o.id; pintarFiltros(); pintarCatalogo();
        $('#catalogo').scrollIntoView({ behavior: 'smooth' });
      }
    }, o.nombre)));
  }

  function pintarFiltros() {
    const f = $('#filtros'); f.innerHTML = '';
    const usadas = new Set(datos.productos.map(p => p.categoria));
    const tema = datos.site.temporada !== 'ninguna' ? datos.site.temporada : '';
    const ops = [{ id: 'todo', nombre: 'Todo' }];
    if (tema && datos.productos.some(p => p.temporada)) ops.push({ id: 'temporada', nombre: Adornos.nombre(tema), clase: 'temporada' });
    datos.categorias.filter(c => usadas.has(c.id)).forEach(c => ops.push(c));
    if (filtro.startsWith('oc:')) {
      const o = datos.ocasiones.find(x => 'oc:' + x.id === filtro);
      if (o) ops.push({ id: filtro, nombre: o.nombre + '  ×', clase: 'temporada' });
    }
    if (!ops.some(o => o.id === filtro)) filtro = 'todo';
    f.hidden = ops.length < 2;
    ops.forEach(o => f.append(el('button', {
      type: 'button', role: 'tab', class: o.clase || '', 'aria-selected': String(o.id === filtro),
      onclick: () => { filtro = (o.id === filtro && o.id.startsWith('oc:')) ? 'todo' : o.id; pintarFiltros(); pintarCatalogo(); }
    }, o.nombre)));
  }

  function pintarCatalogo() {
    const r = $('#rejilla'); r.innerHTML = '';
    let lista = datos.productos;
    const tema = datos.site.temporada !== 'ninguna' ? datos.site.temporada : '';
    if (filtro === 'temporada') lista = lista.filter(p => p.temporada);
    else if (filtro.startsWith('oc:')) lista = lista.filter(p => (p.ocasiones || []).includes(filtro.slice(3)));
    else if (filtro !== 'todo') lista = lista.filter(p => p.categoria === filtro);
    else lista = [...lista].sort((a, b) => (b.destacado ? 1 : 0) - (a.destacado ? 1 : 0));
    $('#vacioCatalogo').hidden = lista.length > 0;
    lista.forEach(p => {
      const agotado = p.disponible === false;
      const foto = p.fotos && p.fotos[0]
        ? el('img', { src: p.fotos[0], alt: p.nombre, loading: 'lazy' })
        : el('div', { class: 'tarjeta__sin-foto' }, el('img', { src: '/img/logo.png', alt: '' }));
      const etiquetas = [];
      if (p.temporada && tema) etiquetas.push(el('span', { class: 'etiqueta etiqueta--temporada' }, Adornos.nombre(tema)));
      else if (p.destacado) etiquetas.push(el('span', { class: 'etiqueta' }, 'Favorito'));
      if (agotado) etiquetas.push(el('span', { class: 'etiqueta etiqueta--agotado' }, 'Agotado'));
      // Si tiene tamaños o extras, se elige en el detalle
      const conOpciones = (p.opciones && p.opciones.length > 1) || extrasDe(p).length;
      r.append(el('article', { class: 'tarjeta', onclick: () => abrirProducto(p) },
        el('div', { class: 'tarjeta__foto' }, foto, ...etiquetas),
        el('div', { class: 'tarjeta__cuerpo' }, el('h3', {}, p.nombre), el('span', { class: 'tarjeta__precio' }, precioTxt(p))),
        el('button', {
          type: 'button', class: 'tarjeta__agregar', disabled: agotado,
          onclick: e => {
            e.stopPropagation();
            if (conOpciones) abrirProducto(p);
            else agregar(p, 1, (p.opciones && p.opciones[0] && p.opciones[0].nombre) || null, []);
          }
        }, agotado ? 'No disponible' : conOpciones ? 'Elegir opciones' : 'Agregar al pedido')
      ));
    });
  }

  function pintarGaleria() {
    const g = $('#mosaico'); g.innerHTML = '';
    $('#galeria').hidden = !datos.galeria.length;
    datos.galeria.forEach(f => {
      g.append(el('figure', { onclick: () => abrirVisor(f) },
        el('img', { src: f.url, alt: f.texto || '', loading: 'lazy' }),
        f.texto ? el('figcaption', {}, f.texto) : null));
    });
  }

  // ---------- Envíos ----------
  function textoAnticipacion(h) {
    if (!h) return '';
    if (h % 24 === 0) { const d = h / 24; return `Pide con al menos ${d} ${d === 1 ? 'día' : 'días'} de anticipación.`; }
    return `Pide con al menos ${h} ${h === 1 ? 'hora' : 'horas'} de anticipación.`;
  }
  function pintarEnvios() {
    const e = datos.envios || {};
    const hay = (e.zonas && e.zonas.length) || e.horario || e.anticipacion || e.notas;
    $('#envios').hidden = !hay;
    document.querySelector('[data-si="envios"]').hidden = !hay;
    if (!hay) return;
    const z = $('#zonasEnvio'); z.innerHTML = '';
    if (e.recoger) z.append(el('li', {}, el('span', {}, 'Recoger en tienda'), el('strong', {}, 'Sin costo')));
    (e.zonas || []).forEach(x => z.append(el('li', {}, el('span', {}, x.nombre), el('strong', {}, x.costo ? dinero.format(x.costo) : 'Sin costo'))));
    z.hidden = !z.children.length;
    const info = $('#infoEnvio'); info.innerHTML = '';
    if (e.horario) info.append(el('p', {}, el('strong', {}, 'Horario de entrega. '), e.horario));
    if (e.anticipacion) info.append(el('p', {}, textoAnticipacion(e.anticipacion)));
    if (e.notas) info.append(el('p', { class: 'notas' }, e.notas));
  }

  // ---------- Testimonios ----------
  function pintarTestimonios() {
    const t = datos.testimonios || [];
    $('#testimonios').hidden = !t.length;
    const c = $('#listaTestimonios'); c.innerHTML = '';
    t.forEach(x => c.append(el('figure', { class: 'testimonio' },
      x.foto ? el('img', { src: x.foto, alt: '', loading: 'lazy' }) : null,
      el('blockquote', {}, x.texto),
      el('figcaption', {}, x.nombre))));
  }

  // ---------- Detalle ----------
  let actual = null, cant = 1;
  function detalleSeleccion() {
    const op = document.querySelector('input[name="detOpcion"]:checked');
    const ex = [...document.querySelectorAll('input[name="detExtra"]:checked')].map(i => i.value);
    return { op: op ? op.value : null, ex };
  }
  function actualizarPrecioDetalle() {
    const { op, ex } = detalleSeleccion();
    const v = precioLinea({ p: actual, op, ex });
    $('#detPrecio').textContent = v == null ? precioTxt(actual) : dinero.format(v * cant);
  }
  function abrirProducto(p) {
    actual = p; cant = 1;
    const cat = datos.categorias.find(c => c.id === p.categoria);
    $('#detCategoria').textContent = cat ? cat.nombre : '';
    $('#detNombre').textContent = p.nombre;
    $('#detDesc').textContent = p.descripcion || '';
    $('#detCant').textContent = cant;
    const agotado = p.disponible === false;
    $('#detAcciones').hidden = agotado; $('#detAgotado').hidden = !agotado;
    $('#detAgendar').hidden = agotado || !(datos.agenda && datos.agenda.activo);
    $('#detAgendar').href = '/agendar?producto=' + encodeURIComponent(p.id);

    // Tamaños
    const ops = $('#detOpciones'); ops.innerHTML = '';
    const lista = p.opciones || [];
    ops.hidden = lista.length < 2 || agotado;
    if (lista.length > 1) {
      ops.append(el('legend', {}, 'Tamaño'));
      lista.forEach((o, i) => ops.append(el('label', { class: 'opcion' },
        el('input', { type: 'radio', name: 'detOpcion', value: o.nombre, checked: i === 0, onchange: actualizarPrecioDetalle }),
        el('span', {}, o.nombre), el('em', {}, dinero.format(o.precio)))));
    } else if (lista.length === 1) {
      ops.append(el('input', { type: 'radio', name: 'detOpcion', value: lista[0].nombre, checked: true, hidden: true }));
    }
    // Extras
    const exs = $('#detExtras'); exs.innerHTML = '';
    const extras = extrasDe(p);
    exs.hidden = !extras.length || agotado;
    if (extras.length) {
      exs.append(el('legend', {}, 'Agrega un detalle'));
      extras.forEach(x => exs.append(el('label', { class: 'opcion opcion--extra' },
        el('input', { type: 'checkbox', name: 'detExtra', value: x.id, onchange: actualizarPrecioDetalle }),
        x.foto ? el('img', { src: x.foto, alt: '' }) : null,
        el('span', {}, x.nombre), el('em', {}, x.precio == null ? 'A consultar' : '+ ' + dinero.format(x.precio)))));
    }
    actualizarPrecioDetalle();

    const fotos = p.fotos && p.fotos.length ? p.fotos : ['/img/logo.png'];
    const ver = i => {
      $('#detFoto').src = fotos[i]; $('#detFoto').alt = p.nombre;
      $('#detFoto').classList.toggle('contener', !(p.fotos && p.fotos.length));
      [...$('#detMinis').children].forEach((b, j) => b.setAttribute('aria-current', String(i === j)));
    };
    const minis = $('#detMinis'); minis.innerHTML = '';
    if (fotos.length > 1) fotos.forEach((u, i) => minis.append(el('button', { type: 'button', onclick: () => ver(i) }, el('img', { src: u, alt: '' }))));
    ver(0);
    $('#modalProducto').showModal();
  }
  $('#detMenos').onclick = () => { cant = Math.max(1, cant - 1); $('#detCant').textContent = cant; actualizarPrecioDetalle(); };
  $('#detMas').onclick = () => { cant = Math.min(99, cant + 1); $('#detCant').textContent = cant; actualizarPrecioDetalle(); };
  $('#detAgregar').onclick = () => {
    const { op, ex } = detalleSeleccion();
    agregar(actual, cant, op, ex); $('#modalProducto').close();
  };

  document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('click', e => { if (e.target === d || e.target.hasAttribute('data-cerrar')) d.close(); });
  });

  function abrirVisor(f) {
    $('#visorImg').src = f.url; $('#visorImg').alt = f.texto || '';
    $('#visorTexto').textContent = f.texto || '';
    $('#visor').showModal();
  }

  // ---------- Pedido ----------
  function agregar(p, n, op, ex) {
    if (!p || p.disponible === false) return;
    ex = (ex || []).slice().sort();
    const k = [p.id, op || '', ex.join('+')].join('|');
    const l = pedido.find(x => x.k === k);
    if (l) l.cant = Math.min(99, l.cant + n); else pedido.push({ k, id: p.id, cant: n, op, ex });
    guardar(); pintarPedido();
    const b = $('#abrirPedido'); b.classList.remove('pulso'); void b.offsetWidth; b.classList.add('pulso');
    toast(p.nombre + ' se agregó a tu pedido');
  }
  let tt;
  function toast(t) {
    const n = $('#toast'); n.textContent = t; n.classList.add('ver');
    clearTimeout(tt); tt = setTimeout(() => n.classList.remove('ver'), 2200);
  }

  function lineas() {
    return pedido.map(l => ({ ...l, p: datos.productos.find(p => p.id === l.id) })).filter(l => l.p);
  }
  function detalleLinea(l) {
    const partes = [];
    if (l.op && l.p.opciones && l.p.opciones.length > 1) partes.push(l.op);
    (l.ex || []).forEach(id => { const x = datos.extras.find(e => e.id === id); if (x) partes.push('con ' + x.nombre); });
    return partes.join(', ');
  }

  // Opciones de entrega según lo configurado en el panel
  function pintarEntrega() {
    const e = datos.envios || {};
    const sel = $('#pedidoForm').entrega;
    sel.innerHTML = '';
    if (e.recoger !== false) sel.append(el('option', { value: 'recoger' }, 'Recoger en tienda'));
    (e.zonas || []).forEach(z => sel.append(el('option', { value: z.id }, `Envío a ${z.nombre} (${z.costo ? dinero.format(z.costo) : 'sin costo'})`)));
    $('#campoEntrega').hidden = !sel.options.length;
    // Fecha mínima según la anticipación que pide la florería
    const min = new Date(Date.now() + (e.anticipacion || 0) * 3600 * 1000);
    min.setMinutes(min.getMinutes() - min.getTimezoneOffset());
    $('#pedidoForm').fecha.min = min.toISOString().slice(0, 10);
    $('#notaEntrega').textContent = [e.horario ? 'Horario de entrega: ' + e.horario : '', textoAnticipacion(e.anticipacion)].filter(Boolean).join(' ');
    actualizarEntrega();
  }
  function zonaElegida() {
    const v = $('#pedidoForm').entrega.value;
    return (datos.envios.zonas || []).find(z => z.id === v) || null;
  }
  function actualizarEntrega() {
    const z = zonaElegida();
    $('#campoDireccion').hidden = !z;
    $('#pedidoForm').direccion.required = !!z;
    pintarPedido();
  }
  $('#pedidoForm').entrega.addEventListener('change', actualizarEntrega);

  function pintarPedido() {
    const ls = lineas();
    $('#contador').textContent = ls.reduce((a, l) => a + l.cant, 0);
    const lista = $('#pedidoLista'); lista.innerHTML = '';
    if (!ls.length) lista.append(el('p', { class: 'pedido__vacio' }, 'Tu pedido está vacío.'));
    ls.forEach(l => {
      const cambiar = d => { l.cant = Math.max(1, Math.min(99, l.cant + d)); pedido.find(x => x.k === l.k).cant = l.cant; guardar(); pintarPedido(); };
      const unit = precioLinea(l);
      const det = detalleLinea(l);
      lista.append(el('div', { class: 'linea-pedido' },
        l.p.fotos && l.p.fotos[0] ? el('img', { src: l.p.fotos[0], alt: '' }) : el('div', { class: 'sin' }),
        el('div', {},
          el('h4', {}, l.p.nombre),
          det ? el('small', { class: 'detalle-linea' }, det) : null,
          el('small', {}, unit == null ? 'Precio a consultar' : dinero.format(unit)),
          el('div', {}, el('div', { class: 'cantidad' },
            el('button', { type: 'button', 'aria-label': 'Menos', onclick: () => cambiar(-1) }, '−'),
            el('span', {}, String(l.cant)),
            el('button', { type: 'button', 'aria-label': 'Más', onclick: () => cambiar(1) }, '+')))),
        el('button', { type: 'button', class: 'quitar', onclick: () => { pedido = pedido.filter(x => x.k !== l.k); guardar(); pintarPedido(); } }, 'Quitar')
      ));
    });
    const conPrecio = ls.filter(l => precioLinea(l) != null);
    const z = zonaElegida();
    const envio = z ? z.costo : 0;
    const total = conPrecio.reduce((a, l) => a + precioLinea(l) * l.cant, 0) + (ls.length ? envio : 0);
    const tot = $('#pedidoTotal');
    tot.textContent = dinero.format(total);
    if (z && envio && ls.length) tot.append(el('small', {}, `incluye envío de ${dinero.format(envio)}`));
    if (conPrecio.length < ls.length) tot.append(el('small', {}, 'más productos con precio a consultar'));
    const sinWhats = !datos.site.whatsapp;
    $('#sinWhats').hidden = !sinWhats;
    $('#enviarPedido').disabled = sinWhats || !ls.length;
  }

  function abrirPedido() {
    if (!$('#pedidoListo').hidden && lineas().length) vistaListo(false);
    $('#pedido').classList.add('abierto'); $('#pedido').setAttribute('aria-hidden', 'false'); $('#velo').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function cerrarPedido() {
    $('#pedido').classList.remove('abierto'); $('#pedido').setAttribute('aria-hidden', 'true'); $('#velo').hidden = true;
    document.body.style.overflow = '';
  }
  $('#abrirPedido').onclick = abrirPedido;
  $('#cerrarPedido').onclick = cerrarPedido;
  $('#velo').onclick = cerrarPedido;
  addEventListener('keydown', e => { if (e.key === 'Escape') cerrarPedido(); });

  // ---------- Enviar el pedido: se registra con folio y se manda por WhatsApp ----------
  const CLAVE_MIS = 'deraiz-mis-pedidos';
  const misPedidos = () => { try { return JSON.parse(localStorage.getItem(CLAVE_MIS)) || []; } catch { return []; } };
  const ESTADO_TXT = {
    recibido: 'Recibido', confirmado: 'Confirmado', preparando: 'En preparación', en_camino: 'En camino', listo: 'Listo para recoger',
    entregado: 'Entregado', cancelado: 'Cancelado', pendiente: 'Esperando anticipo', apartado: 'Fecha apartada', preparado: 'Preparado'
  };
  async function pintarRecientes() {
    const lista = misPedidos();
    $('#pedidosRecientes').hidden = !lista.length;
    const ul = $('#listaRecientes'); ul.innerHTML = '';
    for (const x of lista.slice(0, 5)) {
      const estado = el('span', { class: 'reciente__estado' }, '');
      ul.append(el('li', {}, el('a', { href: '/seguimiento/' + x.codigo }, el('strong', {}, x.folio),
        el('span', {}, new Date(x.creado).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })), estado)));
      fetch('/api/seguimiento/' + x.codigo).then(r => r.ok ? r.json() : null).then(d => { if (d) estado.textContent = ESTADO_TXT[d.estado] || ''; }).catch(() => {});
    }
  }

  function vistaListo(ver) {
    $('#pedidoListo').hidden = !ver;
    $('#pedidoCuerpo').hidden = ver; $('#pedidoPie').hidden = ver;
  }
  $('#nuevoPedido').onclick = () => { vistaListo(false); pintarPedido(); pintarRecientes(); };

  $('#pedidoForm').addEventListener('submit', async e => {
    e.preventDefault();
    const ls = lineas();
    if (!ls.length || !datos.site.whatsapp) return;
    const f = e.target;
    $('#errorPedido').textContent = '';
    const b = $('#enviarPedido'); b.disabled = true;
    try {
      const r = await fetch('/api/pedidos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lineas: ls.map(l => ({ id: l.id, cant: l.cant, op: l.op, ex: l.ex })),
          nombre: f.nombre.value, telefono: f.telefono.value, entrega: f.entrega.value, direccion: f.direccion.value,
          fecha: f.fecha.value, tarjeta: f.tarjeta.value, notas: f.notas.value, sitio: f.sitio.value
        })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudo enviar tu pedido. Intenta de nuevo.');

      const enlace = location.origin + '/seguimiento/' + j.codigo;
      const t = [];
      t.push(datos.site.mensajeWhatsapp || 'Hola, me gustaría hacer el siguiente pedido:');
      t.push(`Folio: ${j.folio}`);
      t.push('');
      ls.forEach(l => {
        const unit = precioLinea(l), det = detalleLinea(l);
        t.push(`- ${l.cant} x ${l.p.nombre}` + (det ? ` (${det})` : '') + (unit != null ? `: ${dinero.format(unit * l.cant)}` : ': precio a consultar'));
      });
      const z = zonaElegida();
      t.push('');
      if (z) t.push(`Envío a ${z.nombre}: ${z.costo ? dinero.format(z.costo) : 'sin costo'}`);
      else if (f.entrega.options.length) t.push('Entrega: recoger en tienda');
      t.push('Total estimado: ' + dinero.format(j.total) + (j.aConsultar ? ' (más productos a consultar)' : ''));
      t.push('');
      t.push('Nombre: ' + f.nombre.value.trim());
      if (z && f.direccion.value.trim()) t.push('Dirección de entrega: ' + f.direccion.value.trim());
      if (f.fecha.value) {
        const [a, m, d] = f.fecha.value.split('-');
        t.push('Fecha de entrega: ' + `${d}/${m}/${a}`);
      }
      if (f.tarjeta.value.trim()) t.push('Mensaje para la tarjeta: ' + f.tarjeta.value.trim());
      if (f.notas.value.trim()) t.push('Notas: ' + f.notas.value.trim());
      t.push('');
      t.push('Seguimiento: ' + enlace);

      // Guardar el folio en este teléfono y vaciar el carrito
      try {
        const mis = [{ folio: j.folio, codigo: j.codigo, creado: Date.now() }, ...misPedidos()].slice(0, 10);
        localStorage.setItem(CLAVE_MIS, JSON.stringify(mis));
      } catch {}
      pedido = []; guardar(); pintarPedido();
      f.tarjeta.value = ''; f.notas.value = '';

      $('#listoFolio').textContent = j.folio;
      $('#listoWhatsPedido').href = 'https://wa.me/' + datos.site.whatsapp + '?text=' + encodeURIComponent(t.join('\n'));
      $('#listoSeguimiento').href = '/seguimiento/' + j.codigo;
      vistaListo(true);
    } catch (err) {
      $('#errorPedido').textContent = err.message;
    } finally { b.disabled = !lineas().length; }
  });
  pintarRecientes();

  cargar().catch(() => { $('#vacioCatalogo').hidden = false; $('#vacioCatalogo').textContent = 'No se pudo cargar el catálogo. Intenta de nuevo más tarde.'; });
})();
