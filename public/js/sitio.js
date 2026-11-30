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
  const precioTxt = p => (p.precio == null ? 'Precio a consultar' : dinero.format(p.precio));

  let datos = { site: {}, categorias: [], productos: [], galeria: [] };
  let filtro = 'todo';
  const CLAVE = 'deraiz-pedido';
  let pedido = [];
  try { pedido = JSON.parse(localStorage.getItem(CLAVE)) || []; } catch { pedido = []; }
  const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(pedido)); } catch {} };

  async function cargar() {
    const r = await fetch('/api/catalogo');
    datos = await r.json();
    pedido = pedido.filter(l => datos.productos.some(p => p.id === l.id && p.disponible !== false));
    pintarSitio();
    pintarFiltros();
    pintarCatalogo();
    pintarGaleria();
    pintarPedido();
  }

  function pintarSitio() {
    const s = datos.site;
    document.title = s.nombre || 'De Raíz Florería';
    document.body.classList.toggle('navidad', !!s.navidad);
    $('#aviso').hidden = !(s.navidad && s.avisoNavidad);
    $('#aviso').textContent = s.avisoNavidad || '';
    $('#sobretitulo').hidden = !s.navidad;
    $('#heroTitulo').textContent = s.heroTitulo || s.nombre;
    $('#heroTexto').textContent = s.heroTexto || '';
    if (s.heroImagen) {
      $('#heroImg').src = s.heroImagen;
      $('#arco').hidden = false; $('#portadaLogo').hidden = true;
    } else {
      $('#arco').hidden = true; $('#portadaLogo').hidden = false;
      $('#portadaLogo').src = s.navidad ? '/img/logo-claro.png' : '/img/logo.png';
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

    if (s.navidad && window.iniciarNieve && !pintarSitio.nieve) { pintarSitio.nieve = true; window.iniciarNieve(); }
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

  function pintarFiltros() {
    const f = $('#filtros'); f.innerHTML = '';
    const usadas = new Set(datos.productos.map(p => p.categoria));
    const ops = [{ id: 'todo', nombre: 'Todo' }];
    if (datos.site.navidad && datos.productos.some(p => p.temporada)) ops.push({ id: 'temporada', nombre: 'Navidad', clase: 'temporada' });
    datos.categorias.filter(c => usadas.has(c.id)).forEach(c => ops.push(c));
    if (!ops.some(o => o.id === filtro)) filtro = 'todo';
    f.hidden = ops.length < 2;
    ops.forEach(o => f.append(el('button', {
      type: 'button', role: 'tab', class: o.clase || '', 'aria-selected': String(o.id === filtro),
      onclick: () => { filtro = o.id; pintarFiltros(); pintarCatalogo(); }
    }, o.nombre)));
  }

  function pintarCatalogo() {
    const r = $('#rejilla'); r.innerHTML = '';
    let lista = datos.productos;
    if (filtro === 'temporada') lista = lista.filter(p => p.temporada);
    else if (filtro !== 'todo') lista = lista.filter(p => p.categoria === filtro);
    else lista = [...lista].sort((a, b) => (b.destacado ? 1 : 0) - (a.destacado ? 1 : 0));
    $('#vacioCatalogo').hidden = lista.length > 0;
    lista.forEach(p => {
      const agotado = p.disponible === false;
      const foto = p.fotos && p.fotos[0]
        ? el('img', { src: p.fotos[0], alt: p.nombre, loading: 'lazy' })
        : el('div', { class: 'tarjeta__sin-foto' }, el('img', { src: '/img/logo.png', alt: '' }));
      const etiquetas = [];
      if (p.temporada && datos.site.navidad) etiquetas.push(el('span', { class: 'etiqueta etiqueta--temporada' }, 'Navidad'));
      else if (p.destacado) etiquetas.push(el('span', { class: 'etiqueta' }, 'Favorito'));
      if (agotado) etiquetas.push(el('span', { class: 'etiqueta etiqueta--agotado' }, 'Agotado'));
      r.append(el('article', { class: 'tarjeta', onclick: () => abrirProducto(p) },
        el('div', { class: 'tarjeta__foto' }, foto, ...etiquetas),
        el('div', { class: 'tarjeta__cuerpo' }, el('h3', {}, p.nombre), el('span', { class: 'tarjeta__precio' }, precioTxt(p))),
        el('button', {
          type: 'button', class: 'tarjeta__agregar', disabled: agotado,
          onclick: e => { e.stopPropagation(); agregar(p, 1); }
        }, agotado ? 'No disponible' : 'Agregar al pedido')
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

  // ---------- Detalle ----------
  let actual = null, cant = 1;
  function abrirProducto(p) {
    actual = p; cant = 1;
    const cat = datos.categorias.find(c => c.id === p.categoria);
    $('#detCategoria').textContent = cat ? cat.nombre : '';
    $('#detNombre').textContent = p.nombre;
    $('#detPrecio').textContent = precioTxt(p);
    $('#detDesc').textContent = p.descripcion || '';
    $('#detCant').textContent = cant;
    const agotado = p.disponible === false;
    $('#detAcciones').hidden = agotado; $('#detAgotado').hidden = !agotado;
    const fotos = p.fotos && p.fotos.length ? p.fotos : ['/img/logo.png'];
    const ver = i => {
      $('#detFoto').src = fotos[i]; $('#detFoto').alt = p.nombre;
      $('#detFoto').style.objectFit = p.fotos && p.fotos.length ? 'cover' : 'contain';
      [...$('#detMinis').children].forEach((b, j) => b.setAttribute('aria-current', String(i === j)));
    };
    const minis = $('#detMinis'); minis.innerHTML = '';
    if (fotos.length > 1) fotos.forEach((u, i) => minis.append(el('button', { type: 'button', onclick: () => ver(i) }, el('img', { src: u, alt: '' }))));
    ver(0);
    $('#modalProducto').showModal();
  }
  $('#detMenos').onclick = () => { cant = Math.max(1, cant - 1); $('#detCant').textContent = cant; };
  $('#detMas').onclick = () => { cant = Math.min(99, cant + 1); $('#detCant').textContent = cant; };
  $('#detAgregar').onclick = () => { agregar(actual, cant); $('#modalProducto').close(); };

  document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('click', e => { if (e.target === d || e.target.hasAttribute('data-cerrar')) d.close(); });
  });

  function abrirVisor(f) {
    $('#visorImg').src = f.url; $('#visorImg').alt = f.texto || '';
    $('#visorTexto').textContent = f.texto || '';
    $('#visor').showModal();
  }

  // ---------- Pedido ----------
  function agregar(p, n) {
    if (!p || p.disponible === false) return;
    const l = pedido.find(x => x.id === p.id);
    if (l) l.cant = Math.min(99, l.cant + n); else pedido.push({ id: p.id, cant: n });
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

  function pintarPedido() {
    const ls = lineas();
    $('#contador').textContent = ls.reduce((a, l) => a + l.cant, 0);
    const lista = $('#pedidoLista'); lista.innerHTML = '';
    if (!ls.length) lista.append(el('p', { class: 'pedido__vacio' }, 'Tu pedido está vacío.'));
    ls.forEach(l => {
      const cambiar = d => { l.cant = Math.max(1, Math.min(99, l.cant + d)); pedido.find(x => x.id === l.id).cant = l.cant; guardar(); pintarPedido(); };
      lista.append(el('div', { class: 'linea-pedido' },
        l.p.fotos && l.p.fotos[0] ? el('img', { src: l.p.fotos[0], alt: '' }) : el('div', { class: 'sin' }),
        el('div', {},
          el('h4', {}, l.p.nombre),
          el('small', {}, precioTxt(l.p)),
          el('div', {}, el('div', { class: 'cantidad' },
            el('button', { type: 'button', 'aria-label': 'Menos', onclick: () => cambiar(-1) }, '−'),
            el('span', {}, String(l.cant)),
            el('button', { type: 'button', 'aria-label': 'Más', onclick: () => cambiar(1) }, '+')))),
        el('button', { type: 'button', class: 'quitar', onclick: () => { pedido = pedido.filter(x => x.id !== l.id); guardar(); pintarPedido(); } }, 'Quitar')
      ));
    });
    const conPrecio = ls.filter(l => l.p.precio != null);
    const total = conPrecio.reduce((a, l) => a + l.p.precio * l.cant, 0);
    const tot = $('#pedidoTotal');
    tot.textContent = dinero.format(total);
    if (conPrecio.length < ls.length) tot.append(el('small', {}, 'más productos con precio a consultar'));
    const sinWhats = !datos.site.whatsapp;
    $('#sinWhats').hidden = !sinWhats;
    $('#enviarPedido').disabled = sinWhats || !ls.length;
  }

  function abrirPedido() {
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

  const hoy = new Date(); hoy.setMinutes(hoy.getMinutes() - hoy.getTimezoneOffset());
  $('#pedidoForm').fecha.min = hoy.toISOString().slice(0, 10);

  $('#pedidoForm').addEventListener('submit', e => {
    e.preventDefault();
    const ls = lineas();
    if (!ls.length || !datos.site.whatsapp) return;
    const f = e.target;
    const t = [];
    t.push(datos.site.mensajeWhatsapp || 'Hola, me gustaría hacer el siguiente pedido:');
    t.push('');
    ls.forEach(l => t.push(`- ${l.cant} x ${l.p.nombre}` + (l.p.precio != null ? ` (${dinero.format(l.p.precio * l.cant)})` : ' (precio a consultar)')));
    const conPrecio = ls.filter(l => l.p.precio != null);
    if (conPrecio.length) {
      t.push('');
      t.push('Total estimado: ' + dinero.format(conPrecio.reduce((a, l) => a + l.p.precio * l.cant, 0)));
    }
    t.push('');
    t.push('Nombre: ' + f.nombre.value.trim());
    if (f.fecha.value) {
      const [a, m, d] = f.fecha.value.split('-');
      t.push('Fecha de entrega: ' + `${d}/${m}/${a}`);
    }
    if (f.tarjeta.value.trim()) t.push('Mensaje para la tarjeta: ' + f.tarjeta.value.trim());
    if (f.notas.value.trim()) t.push('Notas: ' + f.notas.value.trim());
    window.open('https://wa.me/' + datos.site.whatsapp + '?text=' + encodeURIComponent(t.join('\n')), '_blank', 'noopener');
  });

  cargar().catch(() => { $('#vacioCatalogo').hidden = false; $('#vacioCatalogo').textContent = 'No se pudo cargar el catálogo. Intenta de nuevo más tarde.'; });
})();
