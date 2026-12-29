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

  let token = '';
  try { token = localStorage.getItem('deraiz-token') || ''; } catch {}
  let D = { site: {}, categorias: [], productos: [], galeria: [] };

  async function api(metodo, ruta, cuerpo) {
    const r = await fetch('/api' + ruta, {
      method: metodo,
      headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
      body: cuerpo ? JSON.stringify(cuerpo) : undefined
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && ruta !== '/login') { mostrarAcceso(true); throw new Error(j.error || 'Sesión expirada'); }
    if (!r.ok) throw new Error(j.error || 'Algo salió mal');
    return j;
  }

  let tt;
  function aviso(t, mal) {
    const n = $('#toast'); n.textContent = t; n.classList.toggle('mal', !!mal); n.classList.add('ver');
    clearTimeout(tt); tt = setTimeout(() => n.classList.remove('ver'), 2600);
  }
  function preguntar(texto, boton = 'Eliminar', peligro = true) {
    return new Promise(res => {
      const d = $('#confirmar'); $('#confirmarTexto').textContent = texto;
      $('#confirmarSi').textContent = boton;
      $('#confirmarSi').className = 'btn ' + (peligro ? 'btn--peligro' : 'btn--solido');
      const fin = v => { d.close(); $('#confirmarSi').onclick = $('#confirmarNo').onclick = null; res(v); };
      $('#confirmarSi').onclick = () => fin(true);
      $('#confirmarNo').onclick = () => fin(false);
      d.oncancel = () => fin(false);
      d.showModal();
    });
  }

  // ---------- Acceso ----------
  let configurado = true;
  async function inicio() {
    const e = await api('GET', '/estado');
    configurado = e.configurado;
    if (e.sesion) return entrar();
    mostrarAcceso();
  }
  function mostrarAcceso(expirada) {
    token = ''; try { localStorage.removeItem('deraiz-token'); } catch {}
    $('#panel').hidden = true; $('#acceso').hidden = false;
    const f = $('#accesoForm');
    if (!configurado) {
      $('#accesoTitulo').textContent = 'Crear contraseña';
      $('#accesoTexto').textContent = 'Es la primera vez que entras. Elige una contraseña de al menos 8 caracteres para proteger el panel.';
      $('#confirmarCampo').hidden = false; f.confirmar.required = true;
      f.password.autocomplete = 'new-password';
      $('#accesoBtn').textContent = 'Crear y entrar';
    } else {
      $('#accesoTitulo').textContent = 'Administración';
      $('#accesoTexto').textContent = expirada ? 'Tu sesión terminó. Vuelve a entrar.' : '';
      $('#confirmarCampo').hidden = true; f.confirmar.required = false;
      $('#accesoBtn').textContent = 'Entrar';
    }
    f.password.value = ''; f.confirmar.value = '';
    f.password.focus();
  }
  $('#accesoForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target; $('#accesoError').textContent = '';
    if (!configurado && f.password.value.length < 8) { $('#accesoError').textContent = 'Usa al menos 8 caracteres.'; return; }
    if (!configurado && f.password.value !== f.confirmar.value) { $('#accesoError').textContent = 'Las contraseñas no coinciden.'; return; }
    try {
      const r = await api('POST', configurado ? '/login' : '/configurar', { password: f.password.value });
      token = r.token; configurado = true;
      try { localStorage.setItem('deraiz-token', token); } catch {}
      entrar();
    } catch (err) { $('#accesoError').textContent = err.message; }
  });
  $('#salir').onclick = async () => { try { await api('POST', '/logout'); } catch {} mostrarAcceso(); };

  async function entrar() {
    D = await api('GET', '/admin');
    $('#acceso').hidden = true; $('#panel').hidden = false;
    pintarTodo();
    revisarSellarEnUrl();
  }
  function pintarTodo() {
    pintarProductos(); pintarCategorias(); pintarOcasiones(); pintarExtras(); llenarEnvios(); pintarGaleria();
    pintarTestimonios(); llenarSitio(); pintarLealtad(); pintarAgenda(); pintarPedidos(); pintarMensajes();
  }

  // ---------- Pestañas ----------
  $('#pestanas').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('#pestanas button').forEach(x => x.setAttribute('aria-current', String(x === b)));
    document.querySelectorAll('[data-seccion]').forEach(s => { s.hidden = s.dataset.seccion !== b.dataset.p; });
    scrollTo(0, 0);
  });

  // ---------- Imágenes ----------
  function reducir(file, max = 1600, calidad = .85) {
    return new Promise((res, rej) => {
      if (!file.type.startsWith('image/')) return rej(new Error('El archivo no es una imagen.'));
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', calidad));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer la imagen ' + file.name)); };
      img.src = url;
    });
  }
  async function subir(file) {
    const data = await reducir(file);
    return (await api('POST', '/subir', { data })).url;
  }

  // Arrastrar para ordenar (ratón y táctil, con pointer events)
  function ordenable(contenedor, selector, alTerminar) {
    let arr = null;
    contenedor.addEventListener('pointerdown', e => {
      const item = e.target.closest(selector);
      if (!item || e.target.closest('button, input, a')) return;
      const asa = item.querySelector('[data-asa]');
      if (asa && !e.target.closest('[data-asa]')) return;
      arr = item; item.classList.add('arrastrando');
      item.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    contenedor.addEventListener('pointermove', e => {
      if (!arr) return;
      const sobre = document.elementFromPoint(e.clientX, e.clientY);
      const destino = sobre && sobre.closest(selector);
      if (!destino || destino === arr || destino.parentNode !== contenedor) return;
      const r = destino.getBoundingClientRect();
      const despues = contenedor.children.length && getComputedStyle(contenedor).display === 'grid' && r.width < contenedor.clientWidth * .6
        ? e.clientX > r.left + r.width / 2 || e.clientY > r.bottom - 4
        : e.clientY > r.top + r.height / 2;
      contenedor.insertBefore(arr, despues ? destino.nextSibling : destino);
    });
    const fin = () => {
      if (!arr) return;
      arr.classList.remove('arrastrando'); arr = null;
      alTerminar([...contenedor.querySelectorAll(selector)].map(n => n.dataset.id));
    };
    contenedor.addEventListener('pointerup', fin);
    contenedor.addEventListener('pointercancel', fin);
  }

  // ---------- Productos ----------
  const nombreCat = id => (D.categorias.find(c => c.id === id) || {}).nombre;
  function pintarProductos() {
    const sel = $('#filtroCat'); const val = sel.value;
    sel.innerHTML = ''; sel.append(el('option', { value: '' }, 'Todas las categorías'));
    D.categorias.forEach(c => sel.append(el('option', { value: c.id }, c.nombre)));
    sel.append(el('option', { value: '-' }, 'Sin categoría'));
    sel.value = [...sel.options].some(o => o.value === val) ? val : '';

    const q = $('#buscar').value.trim().toLowerCase();
    const lista = D.productos.filter(p =>
      (!q || p.nombre.toLowerCase().includes(q)) &&
      (!sel.value || (sel.value === '-' ? !p.categoria : p.categoria === sel.value)));
    const cont = $('#listaProductos'); cont.innerHTML = '';
    const total = D.productos.length, vis = D.productos.filter(p => p.visible !== false).length;
    $('#resumenProductos').textContent = total ? `${total} en total, ${vis} visibles en el catálogo. Arrastra desde el asa para cambiar el orden.` : '';
    $('#sinProductos').hidden = total > 0;
    const filtrado = !!(q || sel.value);
    lista.forEach(p => {
      const chips = [];
      if (nombreCat(p.categoria)) chips.push(el('span', { class: 'chip' }, nombreCat(p.categoria)));
      if (p.temporada) chips.push(el('span', { class: 'chip chip--rojo' }, 'Navidad'));
      if (p.destacado) chips.push(el('span', { class: 'chip' }, 'Destacado'));
      if (p.disponible === false) chips.push(el('span', { class: 'chip chip--gris' }, 'Agotado'));
      if (p.visible === false) chips.push(el('span', { class: 'chip chip--gris' }, 'Oculto'));
      chips.push(el('span', {}, (p.fotos || []).length === 1 ? '1 foto' : (p.fotos || []).length + ' fotos'));
      cont.append(el('div', { class: 'prod', 'data-id': p.id },
        el('span', { class: 'prod__asa', 'data-asa': true, title: 'Arrastrar', hidden: filtrado }, '⋮⋮'),
        p.fotos && p.fotos[0] ? el('img', { class: 'prod__foto', src: p.fotos[0], alt: '' }) : el('div', { class: 'prod__foto' }),
        el('div', {}, el('div', { class: 'prod__nombre' }, p.nombre), el('div', { class: 'prod__meta' }, chips)),
        el('div', { class: 'prod__precio' }, p.opciones && p.opciones.length
          ? (p.opciones.length > 1 ? 'Desde ' : '') + dinero.format(Math.min(...p.opciones.map(o => o.precio)))
          : p.precio == null ? 'A consultar' : dinero.format(p.precio)),
        el('div', { class: 'prod__acciones' },
          el('button', { type: 'button', class: 'btn', onclick: () => abrirEditor(p) }, 'Editar'))
      ));
    });
    if (filtrado && !lista.length && total) cont.append(el('p', { class: 'vacio' }, 'Ningún producto coincide con la búsqueda.'));
  }
  $('#buscar').addEventListener('input', pintarProductos);
  $('#filtroCat').addEventListener('change', pintarProductos);
  ordenable($('#listaProductos'), '.prod', async ids => {
    D.productos.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    try { await api('PUT', '/productos-orden', { ids }); aviso('Orden guardado'); } catch (e) { aviso(e.message, true); }
  });

  // Editor
  let editando = null, fotos = [], pendientes = 0;
  const fp = $('#formProducto');
  function abrirEditor(p) {
    editando = p || null;
    $('#editorTitulo').textContent = p ? 'Editar producto' : 'Nuevo producto';
    $('#borrarProducto').hidden = !p;
    const cat = fp.categoria; cat.innerHTML = '';
    cat.append(el('option', { value: '' }, 'Sin categoría'));
    D.categorias.forEach(c => cat.append(el('option', { value: c.id }, c.nombre)));
    fp.nombre.value = p ? p.nombre : '';
    fp.precio.value = p && p.precio != null ? p.precio : '';
    fp.categoria.value = p ? p.categoria || '' : '';
    fp.descripcion.value = p ? p.descripcion || '' : '';
    fp.visible.checked = p ? p.visible !== false : true;
    fp.disponible.checked = p ? p.disponible !== false : true;
    fp.destacado.checked = p ? !!p.destacado : false;
    fp.temporada.checked = p ? !!p.temporada : D.site.temporada !== 'ninguna';
    fp.sinExtras.checked = p ? !!p.sinExtras : false;
    tamanos = p && p.opciones ? p.opciones.map(o => ({ ...o })) : [];
    pintarTamanos();
    const cas = $('#casillasOcasiones'); cas.innerHTML = '';
    $('#bloqueOcasiones').hidden = !D.ocasiones.length;
    D.ocasiones.forEach(o => cas.append(el('label', { class: 'casilla' },
      el('input', { type: 'checkbox', value: o.id, checked: !!(p && (p.ocasiones || []).includes(o.id)) }), o.nombre)));
    fotos = p ? [...(p.fotos || [])] : [];
    pintarFotos();
    $('#editor').showModal();
    fp.nombre.focus();
  }
  $('#nuevoProducto').onclick = () => abrirEditor(null);

  // Tamaños del producto (nombre y precio)
  let tamanos = [];
  function pintarTamanos() {
    const c = $('#tamanos'); c.innerHTML = '';
    tamanos.forEach((t, i) => {
      const nombre = el('input', { value: t.nombre, placeholder: 'Ej. Mediano', maxlength: 60, 'aria-label': 'Nombre del tamaño' });
      const precio = el('input', { value: t.precio ?? '', type: 'number', min: 0, step: '0.01', inputmode: 'decimal', placeholder: 'Precio', 'aria-label': 'Precio del tamaño' });
      nombre.oninput = () => { t.nombre = nombre.value; };
      precio.oninput = () => { t.precio = precio.value; };
      c.append(el('div', { class: 'tamano' }, nombre, precio,
        el('button', { type: 'button', class: 'icono icono--peligro', 'aria-label': 'Quitar tamaño', onclick: () => { tamanos.splice(i, 1); pintarTamanos(); } }, '\u00D7')));
    });
  }
  $('#agregarTamano').onclick = () => { tamanos.push({ nombre: '', precio: '' }); pintarTamanos(); $('#tamanos').lastChild.querySelector('input').focus(); };
  document.querySelectorAll('#editor [data-cerrar]').forEach(b => b.onclick = () => $('#editor').close());

  function pintarFotos(cargando = 0) {
    const c = $('#fotosProducto'); c.innerHTML = '';
    fotos.forEach((u, i) => c.append(el('div', { class: 'miniatura', 'data-id': u },
      el('img', { src: u, alt: '' }),
      i === 0 ? el('span', { class: 'principal' }, 'Principal') : null,
      el('button', { type: 'button', 'aria-label': 'Quitar foto', onclick: () => { fotos.splice(i, 1); pintarFotos(pendientes); } }, '×'))));
    for (let i = 0; i < cargando; i++) c.append(el('div', { class: 'miniatura miniatura--cargando' }, 'Subiendo...'));
    $('#guardarProducto').disabled = cargando > 0;
  }
  ordenable($('#fotosProducto'), '.miniatura:not(.miniatura--cargando)', ids => { fotos = ids; pintarFotos(pendientes); });

  async function agregarFotos(files) {
    files = [...files].filter(f => f.type.startsWith('image/')).slice(0, 12 - fotos.length);
    if (!files.length) return;
    pendientes += files.length; pintarFotos(pendientes);
    for (const f of files) {
      try { fotos.push(await subir(f)); } catch (e) { aviso(e.message, true); }
      pendientes--; pintarFotos(pendientes);
    }
  }
  $('#subirFotos').addEventListener('change', e => { agregarFotos(e.target.files); e.target.value = ''; });
  const zona = $('#soltarFotos');
  ['dragenter', 'dragover'].forEach(t => zona.addEventListener(t, e => { e.preventDefault(); zona.classList.add('encima'); }));
  ['dragleave', 'drop'].forEach(t => zona.addEventListener(t, e => { e.preventDefault(); zona.classList.remove('encima'); }));
  zona.addEventListener('drop', e => agregarFotos(e.dataTransfer.files));

  fp.addEventListener('submit', async e => {
    e.preventDefault();
    const cuerpo = {
      nombre: fp.nombre.value, precio: fp.precio.value, categoria: fp.categoria.value, descripcion: fp.descripcion.value,
      visible: fp.visible.checked, disponible: fp.disponible.checked, destacado: fp.destacado.checked, temporada: fp.temporada.checked,
      fotos, sinExtras: fp.sinExtras.checked,
      opciones: tamanos.filter(t => String(t.nombre).trim() && t.precio !== '').map(t => ({ nombre: t.nombre, precio: t.precio })),
      ocasiones: [...document.querySelectorAll('#casillasOcasiones input:checked')].map(i => i.value)
    };
    if (tamanos.some(t => String(t.nombre).trim() && t.precio === '')) return aviso('Cada tamaño necesita su precio.', true);
    try {
      if (editando) {
        const r = await api('PUT', '/productos/' + editando.id, cuerpo);
        Object.assign(editando, r);
      } else {
        D.productos.unshift(await api('POST', '/productos', cuerpo));
      }
      $('#editor').close(); pintarProductos(); aviso('Producto guardado');
    } catch (err) { aviso(err.message, true); }
  });
  $('#borrarProducto').onclick = async () => {
    if (!editando || !(await preguntar(`¿Eliminar «${editando.nombre}»? Esta acción no se puede deshacer.`))) return;
    try {
      await api('DELETE', '/productos/' + editando.id);
      D.productos = D.productos.filter(p => p !== editando);
      $('#editor').close(); pintarProductos(); aviso('Producto eliminado');
    } catch (err) { aviso(err.message, true); }
  };

  // ---------- Categorías ----------
  function pintarCategorias() {
    const ul = $('#listaCategorias'); ul.innerHTML = '';
    $('#sinCategorias').hidden = D.categorias.length > 0;
    D.categorias.forEach((c, i) => {
      const n = D.productos.filter(p => p.categoria === c.id).length;
      const input = el('input', { value: c.nombre, maxlength: 80, 'aria-label': 'Nombre de la categoría' });
      input.addEventListener('change', async () => {
        try { Object.assign(c, await api('PUT', '/categorias/' + c.id, { nombre: input.value })); aviso('Categoría actualizada'); pintarProductos(); }
        catch (e) { aviso(e.message, true); input.value = c.nombre; }
      });
      const mover = async d => {
        const j = i + d; if (j < 0 || j >= D.categorias.length) return;
        [D.categorias[i], D.categorias[j]] = [D.categorias[j], D.categorias[i]];
        pintarCategorias();
        try { await api('PUT', '/categorias-orden', { ids: D.categorias.map(x => x.id) }); } catch (e) { aviso(e.message, true); }
      };
      ul.append(el('li', {},
        input,
        el('span', { class: 'cuenta' }, n === 1 ? '1 producto' : n + ' productos'),
        el('button', { type: 'button', class: 'icono', 'aria-label': 'Subir', disabled: i === 0, onclick: () => mover(-1) }, '↑'),
        el('button', { type: 'button', class: 'icono', 'aria-label': 'Bajar', disabled: i === D.categorias.length - 1, onclick: () => mover(1) }, '↓'),
        el('button', {
          type: 'button', class: 'icono icono--peligro', 'aria-label': 'Eliminar', onclick: async () => {
            if (!(await preguntar(`¿Eliminar la categoría «${c.nombre}»?` + (n ? ` Sus ${n} productos quedarán sin categoría.` : '')))) return;
            try {
              await api('DELETE', '/categorias/' + c.id);
              D.categorias = D.categorias.filter(x => x !== c);
              D.productos.forEach(p => { if (p.categoria === c.id) p.categoria = ''; });
              pintarCategorias(); pintarProductos();
            } catch (e) { aviso(e.message, true); }
          }
        }, '×')));
    });
  }
  $('#formCategoria').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      D.categorias.push(await api('POST', '/categorias', { nombre: e.target.nombre.value }));
      e.target.reset(); pintarCategorias(); pintarProductos(); aviso('Categoría agregada');
    } catch (err) { aviso(err.message, true); }
  });

  // ---------- Galería ----------
  function pintarGaleria(cargando = 0) {
    const c = $('#listaGaleria'); c.innerHTML = '';
    for (let i = 0; i < cargando; i++) c.append(el('div', { class: 'subiendo' }, 'Subiendo...'));
    $('#sinGaleria').hidden = D.galeria.length > 0 || cargando > 0;
    D.galeria.forEach(g => {
      const input = el('input', { value: g.texto || '', placeholder: 'Descripción (opcional)', maxlength: 200 });
      input.addEventListener('change', async () => {
        try { Object.assign(g, await api('PUT', '/galeria/' + g.id, { texto: input.value })); aviso('Descripción guardada'); } catch (e) { aviso(e.message, true); }
      });
      c.append(el('div', { class: 'foto-gal' },
        el('img', { src: g.url, alt: '' }), input,
        el('button', {
          type: 'button', onclick: async () => {
            if (!(await preguntar('¿Eliminar esta foto de la galería?'))) return;
            try { await api('DELETE', '/galeria/' + g.id); D.galeria = D.galeria.filter(x => x !== g); pintarGaleria(); } catch (e) { aviso(e.message, true); }
          }
        }, 'Eliminar')));
    });
  }
  $('#subirGaleria').addEventListener('change', async e => {
    const files = [...e.target.files]; e.target.value = '';
    let restantes = files.length; pintarGaleria(restantes);
    for (const f of files) {
      try {
        const url = await subir(f);
        D.galeria.unshift(await api('POST', '/galeria', { url }));
      } catch (err) { aviso(err.message, true); }
      restantes--; pintarGaleria(restantes);
    }
    if (files.length) aviso(files.length === 1 ? 'Foto agregada' : 'Fotos agregadas');
  });

  // ---------- Sitio ----------
  const CAMPOS = ['nombre', 'heroTitulo', 'heroTexto', 'whatsapp', 'mensajeWhatsapp', 'avisoNavidad', 'direccion', 'horario',
    'instagram', 'facebook', 'tiktok', 'nosotros', 'responsable', 'correoLegal', 'domicilioLegal'];
  const fs = $('#formSitio');
  let heroImagen = '';
  function llenarSitio() {
    const s = D.site;
    for (const k of CAMPOS) fs[k].value = s[k] || '';
    fs.temporada.value = s.temporada || 'ninguna';
    heroImagen = s.heroImagen || '';
    $('#avisoLegal').hidden = !!(s.responsable && s.correoLegal);
    pintarHero();
  }
  // Al cambiar de temporada, el título sugerido cambia solo si no lo has personalizado
  const TITULOS = { navidad: 'Flores para esta Navidad', sanvalentin: 'Flores para San Valentín', madres: 'Flores para mamá' };
  fs.temporada.addEventListener('change', () => {
    const actualTitulo = fs.heroTitulo.value.trim();
    if ((!actualTitulo || Object.values(TITULOS).includes(actualTitulo)) && TITULOS[fs.temporada.value]) {
      fs.heroTitulo.value = TITULOS[fs.temporada.value];
      aviso('Título de la portada actualizado. Guarda los cambios para publicarlo.');
    }
  });
  function pintarHero(txt) {
    const v = $('#vistaHero'); v.innerHTML = '';
    if (txt) v.textContent = txt;
    else if (heroImagen) v.append(el('img', { src: heroImagen, alt: '' }));
    else v.textContent = 'Sin foto';
    $('#quitarHero').hidden = !heroImagen;
  }
  $('#subirHero').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    pintarHero('Subiendo...');
    try { heroImagen = await subir(f); pintarHero(); aviso('Foto lista. Guarda los cambios para publicarla.'); }
    catch (err) { pintarHero(); aviso(err.message, true); }
  });
  $('#quitarHero').onclick = () => { heroImagen = ''; pintarHero(); };
  function limpiarTel(v) { return v.replace(/\D/g, ''); }
  $('#probarWhats').onclick = () => {
    const n = limpiarTel(fs.whatsapp.value);
    if (n.length < 10) return aviso('Escribe el número con clave de país.', true);
    window.open('https://wa.me/' + n + '?text=' + encodeURIComponent(fs.mensajeWhatsapp.value || ''), '_blank', 'noopener');
  };
  fs.addEventListener('submit', async e => {
    e.preventDefault();
    const n = limpiarTel(fs.whatsapp.value);
    if (n && n.length === 10) return aviso('Agrega la clave de país al número (52 para México).', true);
    const cuerpo = { heroImagen, temporada: fs.temporada.value };
    for (const k of CAMPOS) cuerpo[k] = fs[k].value;
    try { D.site = (await api('PUT', '/sitio', cuerpo)).site; llenarSitio(); aviso('Cambios guardados'); }
    catch (err) { aviso(err.message, true); }
  });

  // ---------- Contraseña ----------
  $('#formPassword').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    if (f.nueva.value !== f.repetir.value) return aviso('Las contraseñas nuevas no coinciden.', true);
    try {
      const r = await api('POST', '/password', { actual: f.actual.value, nueva: f.nueva.value });
      token = r.token; try { localStorage.setItem('deraiz-token', token); } catch {}
      f.reset(); aviso('Contraseña actualizada. Las demás sesiones abiertas se cerraron.');
    }
    catch (err) { aviso(err.message, true); }
  });

  // ---------- Fechas agendadas ----------
  const fa = $('#formAgenda');
  const ESTADOS = { pendiente: 'Sin anticipo', apartado: 'Apartado', preparado: 'Preparado', entregado: 'Entregado', cancelado: 'Cancelado' };
  const hoyLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const diasHasta = f => Math.round((new Date(f + 'T12:00:00') - new Date(hoyLocal() + 'T12:00:00')) / 86400000);
  const fechaLarga = f => { const t = new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
  let filtroAgenda = 'proximas';

  function pintarAgenda() {
    const a = D.agenda;
    fa.activo.checked = !!a.activo; fa.anticipo.value = a.anticipo; fa.politica.value = a.politica || '';
    pintarApartados();
  }
  fa.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      D.agenda = await api('PUT', '/agenda', { activo: fa.activo.checked, anticipo: fa.anticipo.value, politica: fa.politica.value });
      pintarAgenda(); aviso(D.agenda.activo ? 'Guardado. Los clientes ya pueden agendar.' : 'Guardado. La página para agendar está desactivada.');
    } catch (err) { aviso(err.message, true); }
  });
  $('#filtrosAgenda').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    filtroAgenda = b.dataset.f;
    document.querySelectorAll('#filtrosAgenda button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    pintarApartados();
  });

  function mensajeApartado(a) {
    const [y, m, d] = a.fecha.split('-');
    const nombre = a.cliente.nombre.split(' ')[0];
    if (a.estado === 'pendiente') {
      return `Hola ${nombre}, recibimos tu solicitud ${a.folio} para el ${d}/${m}/${y}.` +
        (a.anticipo != null ? ` Para apartar tu fecha el anticipo es de ${dinero.format(a.anticipo)}.` : '');
    }
    if (a.estado === 'apartado' || a.estado === 'preparado') return `Hola ${nombre}, tu fecha del ${d}/${m}/${y} (folio ${a.folio}) está apartada.`;
    return `Hola ${nombre}, sobre tu folio ${a.folio}:`;
  }
  const enlaceSeg = codigo => location.origin + '/seguimiento/' + codigo;

  function pintarApartados() {
    const hoy = hoyLocal();
    const activos = x => x.estado !== 'entregado' && x.estado !== 'cancelado';
    let lista = D.apartados.slice();
    if (filtroAgenda === 'proximas') lista = lista.filter(x => x.fecha >= hoy && activos(x));
    else if (filtroAgenda === 'pendientes') lista = lista.filter(x => x.estado === 'pendiente');
    else if (filtroAgenda === 'pasadas') lista = lista.filter(x => x.fecha < hoy || !activos(x));
    lista.sort((a, b) => filtroAgenda === 'pasadas' ? b.fecha.localeCompare(a.fecha) : a.fecha.localeCompare(b.fecha));

    // Insignia: entregas activas en los próximos 3 días
    const urgentes = D.apartados.filter(x => activos(x) && x.fecha >= hoy && diasHasta(x.fecha) <= 3).length;
    $('#insigniaAgenda').hidden = !urgentes; $('#insigniaAgenda').textContent = urgentes;

    const cont = $('#listaApartados'); cont.innerHTML = '';
    $('#sinApartados').hidden = lista.length > 0;
    lista.forEach(a => {
      const dias = diasHasta(a.fecha);
      const cuando = dias === 0 ? 'Hoy' : dias === 1 ? 'Mañana' : dias > 1 ? `En ${dias} días` : `Hace ${-dias} ${dias === -1 ? 'día' : 'días'}`;
      const saldo = a.total == null ? null : Math.max(0, a.total - (a.anticipoRecibido || 0));
      const estado = el('select', { 'aria-label': 'Estado' }, Object.entries(ESTADOS).map(([k, v]) => el('option', { value: k }, v)));
      estado.value = a.estado;
      estado.onchange = () => guardarApartado(a, { estado: estado.value });
      const recibido = el('input', { type: 'number', min: 0, step: '0.01', value: a.anticipoRecibido || '', placeholder: '0', 'aria-label': 'Anticipo recibido' });
      recibido.onchange = () => guardarApartado(a, { anticipoRecibido: recibido.value || 0 });
      const total = el('input', { type: 'number', min: 0, step: '0.01', value: a.total ?? '', placeholder: 'A cotizar', 'aria-label': 'Total' });
      total.onchange = () => guardarApartado(a, { total: total.value });
      const notas = el('textarea', { rows: 2, maxlength: 500, placeholder: 'Notas internas (solo tú las ves)' }, a.notasInternas || '');
      notas.onchange = () => guardarApartado(a, { notasInternas: notas.value }, true);
      const urg = activos(a) && dias >= 0 && dias <= 3;
      cont.append(el('article', { class: 'apartado' + (urg ? ' apartado--pronto' : '') + (a.estado === 'cancelado' ? ' apartado--cancelado' : '') },
        el('header', { class: 'apartado__cabeza' },
          el('div', {}, el('div', { class: 'apartado__fecha' }, fechaLarga(a.fecha)),
            el('div', { class: 'apartado__cuando' }, cuando + (a.horario ? ' · ' + a.horario.toLowerCase() : ''))),
          el('div', { class: 'apartado__folio' }, a.folio, el('span', { class: 'chip chip--' + a.estado }, ESTADOS[a.estado]))),
        el('div', { class: 'apartado__cuerpo' },
          el('div', {},
            el('p', {}, el('strong', {}, `${a.ocasion || 'Fecha especial'} de ${a.para}`)),
            el('p', {}, a.producto.nombre + (a.producto.op ? ` (${a.producto.op})` : '') +
              (a.extras.length ? ' · con ' + a.extras.map(x => x.nombre).join(', ') : '')),
            el('p', {}, a.entrega.tipo === 'zona' ? `Envío a ${a.entrega.zona}: ${a.entrega.direccion}` : 'Recoge en la florería'),
            el('p', { class: 'apartado__cliente' }, `Pide: ${a.cliente.nombre} · ${telTxt(a.cliente.telefono)}`),
            a.tarjeta ? el('p', { class: 'apartado__nota' }, 'Tarjeta: ' + a.tarjeta) : null,
            a.notas ? el('p', { class: 'apartado__nota' }, 'Notas del cliente: ' + a.notas) : null),
          el('div', { class: 'apartado__montos' },
            el('label', {}, 'Total', total),
            el('div', { class: 'apartado__dato' }, el('span', {}, `Anticipo sugerido (${D.agenda.anticipo}%)`), el('strong', {}, a.anticipo == null ? '—' : dinero.format(a.anticipo))),
            el('label', {}, 'Anticipo recibido', recibido),
            el('div', { class: 'apartado__dato' }, el('span', {}, 'Saldo por cobrar'), el('strong', {}, saldo == null ? '—' : dinero.format(saldo))),
            el('label', {}, 'Estado', estado))),
        notas,
        el('footer', { class: 'apartado__pie' },
          el('button', { type: 'button', class: 'btn', onclick: () => window.open('https://wa.me/52' + a.cliente.telefono + '?text=' + encodeURIComponent(mensajeApartado(a) + (a.codigo ? '\nSeguimiento: ' + enlaceSeg(a.codigo) : '')), '_blank', 'noopener') }, 'WhatsApp al cliente'),
          el('span', { class: 'espacio' }),
          el('button', {
            type: 'button', class: 'enlace enlace--peligro', onclick: async () => {
              if (!(await preguntar(`¿Eliminar el folio ${a.folio}? Si solo se canceló, mejor cámbialo a «Cancelado».`))) return;
              try { await api('DELETE', '/apartados/' + a.id); D.apartados = D.apartados.filter(x => x !== a); pintarApartados(); aviso('Eliminado'); }
              catch (err) { aviso(err.message, true); }
            }
          }, 'Eliminar'))));
    });
  }
  async function guardarApartado(a, cambios, silencioso) {
    try {
      Object.assign(a, await api('PUT', '/apartados/' + a.id, cambios));
      pintarApartados();
      if (!silencioso) aviso('Guardado');
    } catch (err) { aviso(err.message, true); pintarApartados(); }
  }

  // ---------- Pedidos ----------
  const ESTADOS_PED = { recibido: 'Recibido', confirmado: 'Confirmado', preparando: 'En preparación', en_camino: 'En camino', listo: 'Listo para recoger', entregado: 'Entregado', cancelado: 'Cancelado' };
  let filtroPedidos = 'activos';
  $('#filtrosPedidos').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    filtroPedidos = b.dataset.f;
    document.querySelectorAll('#filtrosPedidos button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    pintarPedidos();
  });
  function mensajePedido(x) {
    const nombre = x.cliente.nombre.split(' ')[0];
    const txt = {
      recibido: `Hola ${nombre}, recibimos tu pedido ${x.folio}.`,
      confirmado: `Hola ${nombre}, tu pedido ${x.folio} quedó confirmado.`,
      preparando: `Hola ${nombre}, ya estamos preparando tu pedido ${x.folio}.`,
      en_camino: `Hola ${nombre}, tu pedido ${x.folio} va en camino.`,
      listo: `Hola ${nombre}, tu pedido ${x.folio} está listo para recoger.`,
      entregado: `Hola ${nombre}, gracias por tu compra (${x.folio}).`,
      cancelado: `Hola ${nombre}, sobre tu pedido ${x.folio}:`
    }[x.estado];
    if (x.personalizado && x.estado === 'recibido') {
      return (x.total != null
        ? `Hola ${nombre}, te comparto la cotización de tu ramo personalizado (${x.folio}): ${dinero.format(x.total)}.`
        : `Hola ${nombre}, recibimos las fotos de tu ramo personalizado (${x.folio}).`) + '\nSeguimiento: ' + enlaceSeg(x.codigo);
    }
    return txt + '\nSeguimiento: ' + enlaceSeg(x.codigo);
  }
  function pintarPedidos() {
    const abiertos = x => x.estado !== 'entregado' && x.estado !== 'cancelado';
    let lista = D.pedidos.slice().sort((a, b) => b.creado - a.creado);
    if (filtroPedidos === 'activos') lista = lista.filter(abiertos);
    else if (filtroPedidos === 'nuevos') lista = lista.filter(x => x.estado === 'recibido');
    else if (filtroPedidos === 'cerrados') lista = lista.filter(x => !abiertos(x));
    const nuevos = D.pedidos.filter(x => x.estado === 'recibido').length;
    $('#insigniaPedidos').hidden = !nuevos; $('#insigniaPedidos').textContent = nuevos;
    const cont = $('#listaPedidos'); cont.innerHTML = '';
    $('#sinPedidos').hidden = lista.length > 0;
    lista.forEach(x => {
      const recoge = x.entrega.tipo !== 'zona';
      const estado = el('select', { 'aria-label': 'Estado' }, Object.entries(ESTADOS_PED)
        .filter(([k]) => !(recoge && k === 'en_camino') && !(!recoge && k === 'listo'))
        .map(([k, v]) => el('option', { value: k }, v)));
      estado.value = x.estado;
      estado.onchange = () => guardarPedido(x, { estado: estado.value });
      const total = el('input', { type: 'number', min: 0, step: '0.01', value: x.total ?? '', placeholder: x.personalizado ? 'Escribe la cotización' : '', 'aria-label': 'Total' });
      const pz = x.personalizado;
      total.onchange = () => guardarPedido(x, { total: total.value });
      const notas = el('textarea', { rows: 2, maxlength: 500, placeholder: 'Notas internas (solo tú las ves)' }, x.notasInternas || '');
      notas.onchange = () => guardarPedido(x, { notasInternas: notas.value }, true);
      cont.append(el('article', { class: 'apartado' + (x.estado === 'recibido' ? ' apartado--pronto' : '') + (x.estado === 'cancelado' ? ' apartado--cancelado' : '') },
        el('header', { class: 'apartado__cabeza' },
          el('div', {}, el('div', { class: 'apartado__fecha' }, x.cliente.nombre),
            el('div', { class: 'apartado__cuando' }, 'Pedido el ' + fechaHora(x.creado) + (x.fecha ? ' · Entrega: ' + fechaLarga(x.fecha) + (x.hora ? ' a las ' + x.hora : '') : ''))),
          el('div', { class: 'apartado__folio' }, x.folio, pz ? el('span', { class: 'chip' }, 'Personalizado') : null, x.origen === 'caja' ? el('span', { class: 'chip' }, 'Desde la caja') : null, el('span', { class: 'chip chip--' + (x.estado === 'recibido' ? 'pendiente' : x.estado === 'entregado' || x.estado === 'cancelado' ? x.estado : 'apartado') }, ESTADOS_PED[x.estado]))),
        el('div', { class: 'apartado__cuerpo' },
          el('div', {},
            pz ? el('div', { class: 'ped-fotos' }, pz.fotos.map(u => el('a', { href: u, target: '_blank', rel: 'noopener' }, el('img', { src: u, alt: 'Foto de referencia' })))) : null,
            pz && pz.descripcion ? el('p', {}, el('strong', {}, 'Lo quiere así: '), pz.descripcion) : null,
            pz && pz.colores.length ? el('p', {}, 'Colores: ' + pz.colores.join(', ')) : null,
            pz && pz.presupuesto != null ? el('p', {}, 'Presupuesto aproximado: ' + dinero.format(pz.presupuesto)) : null,
            pz && pz.ocasion ? el('p', {}, 'Ocasión: ' + pz.ocasion) : null,
            ...x.lineas.filter(() => !pz).map(l => el('p', {}, `${l.cant} × ${l.nombre}` + [l.op, ...l.extras.map(e => 'con ' + e)].filter(Boolean).map(t => ' · ' + t).join('') +
              (l.precio == null ? ' (a consultar)' : ' — ' + dinero.format(l.precio * l.cant)))),
            el('p', {}, recoge ? 'Recoge en la florería' : `Envío a ${x.entrega.zona} (${dinero.format(x.entrega.costo)}): ${x.entrega.direccion}`),
            el('p', { class: 'apartado__cliente' }, 'WhatsApp: ' + telTxt(x.cliente.telefono)),
            x.pagado || x.cobrado ? el('p', {}, x.pagado ? 'Pagado' + (x.pagado === 'fuera de caja' ? ' (fuera de la caja)' : ' en caja (' + x.pagado + ')') : 'Anticipo cobrado en caja: ' + dinero.format(x.cobrado)) : null,
            x.tarjeta ? el('p', { class: 'apartado__nota' }, 'Tarjeta: ' + x.tarjeta) : null,
            x.notas ? el('p', { class: 'apartado__nota' }, 'Notas del cliente: ' + x.notas) : null),
          el('div', { class: 'apartado__montos' },
            el('label', {}, pz ? 'Cotización' : x.aConsultar ? 'Total (incluye productos a consultar)' : 'Total', total),
            el('label', {}, 'Estado', estado))),
        notas,
        el('footer', { class: 'apartado__pie' },
          el('button', { type: 'button', class: 'btn', onclick: () => window.open('https://wa.me/52' + x.cliente.telefono + '?text=' + encodeURIComponent(mensajePedido(x)), '_blank', 'noopener') }, 'WhatsApp al cliente'),
          el('a', { class: 'btn', href: '/seguimiento/' + x.codigo, target: '_blank', rel: 'noopener' }, 'Ver seguimiento'),
          el('span', { class: 'espacio' }),
          el('button', {
            type: 'button', class: 'enlace enlace--peligro', onclick: async () => {
              if (!(await preguntar(`¿Eliminar el pedido ${x.folio}? Si solo se canceló, mejor cámbialo a «Cancelado».`))) return;
              try { await api('DELETE', '/pedidos/' + x.id); D.pedidos = D.pedidos.filter(v => v !== x); pintarPedidos(); aviso('Eliminado'); }
              catch (err) { aviso(err.message, true); }
            }
          }, 'Eliminar'))));
    });
  }
  async function guardarPedido(x, cambios, silencioso) {
    try {
      Object.assign(x, await api('PUT', '/pedidos/' + x.id, cambios));
      pintarPedidos();
      if (!silencioso) aviso('Guardado');
    } catch (err) { aviso(err.message, true); pintarPedidos(); }
  }

  // ---------- Mensajes con código ----------
  const elegidos = new Set();
  const enlaceMensaje = x => location.origin + '/m/' + x.codigo;
  function bajar(nombre, contenido, tipo) {
    const u = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    const a = el('a', { href: u, download: nombre }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 5000);
  }
  function pintarMensajes() {
    const q = $('#buscarMensaje').value.trim().toLowerCase();
    const lista = D.mensajes.filter(x => !q || [x.para, x.de, x.folio, x.grabado].join(' ').toLowerCase().includes(q)).sort((a, b) => b.creado - a.creado);
    for (const id of elegidos) if (!D.mensajes.some(x => x.id === id)) elegidos.delete(id);
    const boton = $('#laserMensajes');
    boton.disabled = !elegidos.size; boton.textContent = 'Descargar para láser' + (elegidos.size ? ` (${elegidos.size})` : '');
    $('#barraMensajes').hidden = !D.mensajes.length;
    $('#sinMensajes').hidden = lista.length > 0;
    $('#sinMensajes').textContent = D.mensajes.length ? 'Ningún mensaje coincide con tu búsqueda.' : 'Aún no hay mensajes. Crea el primero con el botón «Nuevo mensaje».';
    const c = $('#listaMensajes'); c.innerHTML = '';
    lista.forEach(x => {
      const marca = el('input', { type: 'checkbox', 'aria-label': 'Elegir la pieza de ' + x.para + ' para láser', onchange: e => { if (e.target.checked) elegidos.add(x.id); else elegidos.delete(x.id); pintarMensajes(); } });
      marca.checked = elegidos.has(x.id);
      const tiene = [x.texto && 'Carta', x.audio && 'Audio', x.cancion.url && 'Canción: ' + x.cancion.titulo].filter(Boolean).join(' · ');
      c.append(el('div', { class: 'msj' }, marca,
        el('div', {}, el('div', { class: 'prod__nombre' }, 'Para ' + x.para + (x.de ? ', de ' + x.de : '')),
          el('div', { class: 'prod__meta' }, el('span', {}, tiene), x.folio ? el('span', { class: 'chip' }, x.folio) : null, x.activo ? null : el('span', { class: 'chip chip--gris' }, 'Apagado'))),
        el('div', { class: 'msj__acciones' },
          el('a', { class: 'btn', href: '/m/' + x.codigo, target: '_blank', rel: 'noopener' }, 'Ver'),
          el('button', { type: 'button', class: 'btn', onclick: async () => {
            try { await navigator.clipboard.writeText(enlaceMensaje(x)); aviso('Enlace copiado'); } catch { aviso('No se pudo copiar. Ábrelo con «Ver» y cópialo desde ahí.', true); }
          } }, 'Copiar enlace'),
          el('button', { type: 'button', class: 'btn', onclick: async () => {
            try { bajar('codigo-' + x.para.replace(/[^\p{L}\d]+/gu, '-').toLowerCase() + '.svg', (await api('GET', '/mensajes/' + x.id + '/qr')).svg, 'image/svg+xml'); } catch (e) { aviso(e.message, true); }
          } }, 'Descargar código'),
          el('button', { type: 'button', class: 'btn', onclick: () => abrirMensaje(x) }, 'Editar'))));
    });
  }
  $('#buscarMensaje').oninput = pintarMensajes;
  $('#laserMensajes').onclick = async () => {
    try { bajar('piezas-laser.json', JSON.stringify(await api('POST', '/mensajes/laser', { ids: [...elegidos] })), 'application/json'); aviso('Archivo descargado'); }
    catch (e) { aviso(e.message, true); }
  };

  const dm = $('#dlgMensaje'), fm = $('#formMensaje');
  let msj = null, msjAudio = '', msjFoto = '', msjOcupado = 0;
  function pintarArchivosMensaje() {
    const a = $('#msjAudio');
    if (msjAudio) a.src = msjAudio; else a.removeAttribute('src');
    a.hidden = !msjAudio; $('#msjQuitarAudio').hidden = !msjAudio;
    $('#msjAudioTexto').textContent = msjAudio ? 'Cambiar audio' : 'Elegir audio';
    const f = $('#msjFoto'); f.innerHTML = '';
    f.append(msjFoto ? el('img', { src: msjFoto, alt: '' }) : 'Sin foto'); $('#msjQuitarFoto').hidden = !msjFoto;
  }
  function abrirMensaje(x) {
    msj = x || null; fm.reset();
    const s = $('#msjFolio'); s.innerHTML = ''; s.append(el('option', { value: '' }, 'Sin pedido'));
    const pedidos = [...D.pedidos, ...D.apartados].filter(p => !['entregado', 'cancelado'].includes(p.estado)).sort((a, b) => b.creado - a.creado);
    pedidos.forEach(p => s.append(el('option', { value: p.folio }, p.folio + ' · ' + p.cliente.nombre)));
    if (x && x.folio && !pedidos.some(p => p.folio === x.folio)) s.append(el('option', { value: x.folio }, x.folio));
    $('#msjTitulo').textContent = x ? 'Mensaje para ' + x.para : 'Nuevo mensaje'; $('#msjBorrar').hidden = !x;
    fm.activo.checked = x ? x.activo : true;
    if (x) {
      for (const k of ['folio', 'para', 'de', 'texto', 'grabado', 'grabadoFecha']) fm[k].value = x[k] || '';
      fm.url.value = x.cancion.url; fm.titulo.value = x.cancion.titulo; fm.artista.value = x.cancion.artista;
    }
    msjAudio = x ? x.audio : ''; msjFoto = x ? x.foto : '';
    pintarArchivosMensaje(); dm.showModal();
  }
  $('#nuevoMensaje').onclick = () => abrirMensaje();
  dm.querySelectorAll('[data-cerrar]').forEach(b => { b.onclick = () => dm.close(); });
  dm.addEventListener('close', () => $('#msjAudio').pause());

  // Los audios de WhatsApp (.opus) no suenan en muchos iPhone: se pasan a WAV de voz, que suena en todos
  async function prepararAudio(file) {
    const datos = await file.arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext, ctx = new Ctx();
    let buf;
    try { buf = await ctx.decodeAudioData(datos.slice(0)); }
    catch { throw new Error('Este navegador no pudo leer ese audio. Prueba en Chrome o con un archivo MP3 o M4A.'); }
    finally { ctx.close(); }
    if (buf.duration > 91) throw new Error('El audio dura más de 90 segundos. Pide uno más corto.');
    const hz = 16000, of = new OfflineAudioContext(1, Math.ceil(buf.duration * hz), hz), src = of.createBufferSource();
    src.buffer = buf; src.connect(of.destination); src.start();
    const m = (await of.startRendering()).getChannelData(0), v = new DataView(new ArrayBuffer(44 + m.length * 2));
    const letras = (p, t) => [...t].forEach((c, i) => v.setUint8(p + i, c.charCodeAt(0)));
    letras(0, 'RIFF'); v.setUint32(4, 36 + m.length * 2, true); letras(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, hz, true); v.setUint32(28, hz * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); letras(36, 'data'); v.setUint32(40, m.length * 2, true);
    for (let i = 0; i < m.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, m[i])) * 32767, true);
    return new Blob([v], { type: 'audio/wav' });
  }
  const aTexto = b => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => mal(new Error('No se pudo leer el archivo.')); r.readAsDataURL(b); });
  async function subirAlMensaje(input, tarea) {
    const file = input.files[0]; input.value = ''; if (!file) return;
    const deMsj = msj; msjOcupado++; $('#msjGuardar').disabled = true; aviso('Subiendo...');
    try { const u = await tarea(file); if (dm.open && deMsj === msj) { if (input.id === 'msjSubirAudio') msjAudio = u; else msjFoto = u; pintarArchivosMensaje(); aviso('Listo'); } }
    catch (e) { aviso(e.message, true); }
    finally { if (!--msjOcupado) $('#msjGuardar').disabled = false; }
  }
  $('#msjSubirAudio').onchange = e => subirAlMensaje(e.target, async f => (await api('POST', '/mensajes/audio', { data: await aTexto(await prepararAudio(f)) })).url);
  $('#msjSubirFoto').onchange = e => subirAlMensaje(e.target, subir);
  $('#msjQuitarAudio').onclick = () => { msjAudio = ''; pintarArchivosMensaje(); };
  $('#msjQuitarFoto').onclick = () => { msjFoto = ''; pintarArchivosMensaje(); };
  fm.addEventListener('submit', async e => {
    e.preventDefault();
    const datos = { activo: fm.activo.checked, audio: msjAudio, foto: msjFoto, cancion: { url: fm.url.value, titulo: fm.titulo.value, artista: fm.artista.value } };
    for (const k of ['folio', 'para', 'de', 'texto', 'grabado', 'grabadoFecha']) datos[k] = fm[k].value;
    try {
      if (msj) Object.assign(msj, await api('PUT', '/mensajes/' + msj.id, datos)); else D.mensajes.push(await api('POST', '/mensajes', datos));
      dm.close(); pintarMensajes(); aviso('Guardado');
    } catch (err) { aviso(err.message, true); }
  });
  $('#msjBorrar').onclick = async () => {
    const x = msj;
    if (!(await preguntar(`¿Eliminar el mensaje para ${x.para}? El código que ya se imprimió o grabó dejará de funcionar y no se puede recuperar.`))) return;
    try { await api('DELETE', '/mensajes/' + x.id); D.mensajes = D.mensajes.filter(v => v !== x); dm.close(); pintarMensajes(); aviso('Eliminado'); }
    catch (err) { aviso(err.message, true); }
  };

  // ---------- Ocasiones ----------
  function pintarOcasiones() {
    const ul = $('#listaOcasiones'); ul.innerHTML = '';
    $('#sinOcasiones').hidden = D.ocasiones.length > 0;
    D.ocasiones.forEach(o => {
      const n = D.productos.filter(p => (p.ocasiones || []).includes(o.id)).length;
      const input = el('input', { value: o.nombre, maxlength: 60, 'aria-label': 'Nombre de la ocasión' });
      input.addEventListener('change', async () => {
        try { Object.assign(o, await api('PUT', '/ocasiones/' + o.id, { nombre: input.value })); aviso('Ocasión actualizada'); }
        catch (e) { aviso(e.message, true); input.value = o.nombre; }
      });
      ul.append(el('li', {}, input,
        el('span', { class: 'cuenta' }, n === 1 ? '1 producto' : n + ' productos'),
        el('button', {
          type: 'button', class: 'icono icono--peligro', 'aria-label': 'Eliminar', onclick: async () => {
            if (!(await preguntar(`¿Eliminar la ocasión «${o.nombre}»?`))) return;
            try {
              await api('DELETE', '/ocasiones/' + o.id);
              D.ocasiones = D.ocasiones.filter(x => x !== o);
              D.productos.forEach(p => { p.ocasiones = (p.ocasiones || []).filter(x => x !== o.id); });
              pintarOcasiones();
            } catch (e) { aviso(e.message, true); }
          }
        }, '\u00D7')));
    });
    $('#ocasionesSugeridas').hidden = D.ocasiones.length > 0;
  }
  async function agregarOcasion(nombre) { D.ocasiones.push(await api('POST', '/ocasiones', { nombre })); }
  $('#formOcasion').addEventListener('submit', async e => {
    e.preventDefault();
    try { await agregarOcasion(e.target.nombre.value); e.target.reset(); pintarOcasiones(); aviso('Ocasión agregada'); }
    catch (err) { aviso(err.message, true); }
  });
  $('#ocasionesSugeridas').onclick = async () => {
    try {
      for (const n of ['Cumpleaños', 'Aniversario', 'Amor', 'Agradecimiento', 'Graduación', 'Nacimiento', 'Recupérate pronto', 'Condolencias']) await agregarOcasion(n);
      pintarOcasiones(); aviso('Ocasiones agregadas. Puedes renombrarlas o borrar las que no uses.');
    } catch (err) { aviso(err.message, true); }
  };

  // ---------- Extras y testimonios (editor compartido) ----------
  const di = $('#dlgItem'), fi = $('#formItem');
  let itemTipo = '', itemActual = null, itemFoto = '';
  di.querySelectorAll('[data-cerrar]').forEach(b => b.onclick = () => di.close());
  function pintarItemFoto(txt) {
    const v = $('#itemFoto'); v.innerHTML = '';
    if (txt) v.textContent = txt;
    else if (itemFoto) v.append(el('img', { src: itemFoto, alt: '' }));
    else v.textContent = 'Sin foto';
    $('#itemQuitarFoto').hidden = !itemFoto;
  }
  function abrirItem(tipo, x) {
    itemTipo = tipo; itemActual = x || null; itemFoto = x && x.foto || '';
    const esExtra = tipo === 'extras';
    $('#itemTitulo').textContent = (x ? 'Editar ' : 'Nuevo ') + (esExtra ? 'extra' : 'testimonio');
    $('#itemEtiquetaNombre').textContent = esExtra ? 'Nombre' : 'Nombre del cliente';
    $('#itemCampoPrecio').hidden = !esExtra;
    $('#itemCampoTexto').hidden = esExtra;
    fi.texto.required = !esExtra;
    $('#itemEtiquetaActivo').textContent = esExtra ? 'Disponible para los clientes' : 'Visible en la página';
    fi.nombre.value = x ? x.nombre : '';
    fi.precio.value = x && x.precio != null ? x.precio : '';
    fi.texto.value = x && x.texto || '';
    fi.activo.checked = x ? (esExtra ? x.activo !== false : x.visible !== false) : true;
    $('#itemBorrar').hidden = !x;
    pintarItemFoto();
    di.showModal(); fi.nombre.focus();
  }
  $('#itemSubir').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    pintarItemFoto('Subiendo...');
    try { itemFoto = await subir(f); pintarItemFoto(); } catch (err) { pintarItemFoto(); aviso(err.message, true); }
  });
  $('#itemQuitarFoto').onclick = () => { itemFoto = ''; pintarItemFoto(); };
  fi.addEventListener('submit', async e => {
    e.preventDefault();
    const esExtra = itemTipo === 'extras';
    const cuerpo = esExtra
      ? { nombre: fi.nombre.value, precio: fi.precio.value === '' ? null : fi.precio.value, foto: itemFoto, activo: fi.activo.checked }
      : { nombre: fi.nombre.value, texto: fi.texto.value, foto: itemFoto, visible: fi.activo.checked };
    try {
      if (itemActual) Object.assign(itemActual, await api('PUT', `/${itemTipo}/${itemActual.id}`, cuerpo));
      else D[itemTipo].push(await api('POST', '/' + itemTipo, cuerpo));
      di.close(); esExtra ? pintarExtras() : pintarTestimonios(); aviso('Guardado');
    } catch (err) { aviso(err.message, true); }
  });
  $('#itemBorrar').onclick = async () => {
    if (!itemActual || !(await preguntar(`¿Eliminar «${itemActual.nombre}»?`))) return;
    try {
      await api('DELETE', `/${itemTipo}/${itemActual.id}`);
      D[itemTipo] = D[itemTipo].filter(x => x !== itemActual);
      di.close(); itemTipo === 'extras' ? pintarExtras() : pintarTestimonios(); aviso('Eliminado');
    } catch (err) { aviso(err.message, true); }
  };

  function pintarExtras() {
    const c = $('#listaExtras'); c.innerHTML = '';
    $('#sinExtras').hidden = D.extras.length > 0;
    D.extras.forEach(x => c.append(el('div', { class: 'prod prod--simple' },
      x.foto ? el('img', { class: 'prod__foto', src: x.foto, alt: '' }) : el('div', { class: 'prod__foto' }),
      el('div', {}, el('div', { class: 'prod__nombre' }, x.nombre),
        el('div', { class: 'prod__meta' }, x.activo === false ? el('span', { class: 'chip chip--gris' }, 'No disponible') : null)),
      el('div', { class: 'prod__precio' }, x.precio == null ? 'A consultar' : '+ ' + dinero.format(x.precio)),
      el('div', { class: 'prod__acciones' }, el('button', { type: 'button', class: 'btn', onclick: () => abrirItem('extras', x) }, 'Editar')))));
  }
  $('#nuevoExtra').onclick = () => abrirItem('extras');

  function pintarTestimonios() {
    const c = $('#listaTestimonios'); c.innerHTML = '';
    $('#sinTestimonios').hidden = D.testimonios.length > 0;
    D.testimonios.forEach(x => c.append(el('div', { class: 'prod prod--simple' },
      x.foto ? el('img', { class: 'prod__foto', src: x.foto, alt: '' }) : el('div', { class: 'prod__foto' }),
      el('div', {}, el('div', { class: 'prod__nombre' }, x.nombre),
        el('div', { class: 'prod__meta' }, el('span', {}, x.texto.length > 90 ? x.texto.slice(0, 90) + '...' : x.texto),
          x.visible === false ? el('span', { class: 'chip chip--gris' }, 'Oculto') : null)),
      el('div', {}),
      el('div', { class: 'prod__acciones' }, el('button', { type: 'button', class: 'btn', onclick: () => abrirItem('testimonios', x) }, 'Editar')))));
  }
  $('#nuevoTestimonio').onclick = () => abrirItem('testimonios');

  // ---------- Envíos ----------
  const fe = $('#formEnvios');
  let zonas = [];
  function llenarEnvios() {
    const e = D.envios;
    fe.recoger.checked = e.recoger !== false;
    fe.anticipacion.value = e.anticipacion || 0;
    fe.horario.value = e.horario || '';
    fe.notas.value = e.notas || '';
    zonas = (e.zonas || []).map(z => ({ ...z }));
    pintarZonas();
  }
  function pintarZonas() {
    const c = $('#zonas'); c.innerHTML = '';
    if (!zonas.length) c.append(el('p', { class: 'ayuda' }, 'Sin zonas de envío. Agrega las colonias o zonas a las que entregas y su costo.'));
    zonas.forEach((z, i) => {
      const nombre = el('input', { value: z.nombre, placeholder: 'Zona o colonia', maxlength: 100, 'aria-label': 'Nombre de la zona' });
      const costo = el('input', { value: z.costo ?? '', type: 'number', min: 0, step: '0.01', inputmode: 'decimal', placeholder: 'Costo', 'aria-label': 'Costo de envío' });
      nombre.oninput = () => { z.nombre = nombre.value; };
      costo.oninput = () => { z.costo = costo.value; };
      c.append(el('div', { class: 'tamano' }, nombre, costo,
        el('button', { type: 'button', class: 'icono icono--peligro', 'aria-label': 'Quitar zona', onclick: () => { zonas.splice(i, 1); pintarZonas(); } }, '\u00D7')));
    });
  }
  $('#agregarZona').onclick = () => { zonas.push({ nombre: '', costo: '' }); pintarZonas(); $('#zonas').lastChild.querySelector('input').focus(); };
  fe.addEventListener('submit', async e => {
    e.preventDefault();
    if (zonas.some(z => String(z.nombre).trim() && z.costo === '')) return aviso('Cada zona necesita su costo (pon 0 si es gratis).', true);
    try {
      D.envios = await api('PUT', '/envios', {
        recoger: fe.recoger.checked, anticipacion: fe.anticipacion.value, horario: fe.horario.value, notas: fe.notas.value,
        zonas: zonas.filter(z => String(z.nombre).trim())
      });
      llenarEnvios(); aviso('Envíos guardados');
    } catch (err) { aviso(err.message, true); }
  });

  // ---------- Tarjeta de lealtad ----------
  const fl = $('#formLealtad');
  const fecha = t => new Date(t).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
  const fechaHora = t => new Date(t).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const telTxt = t => String(t || '').replace(/(\d{2})(\d{4})(\d{4})/, '$1 $2 $3');

  function pintarLealtad() {
    const l = D.lealtad;
    fl.activo.checked = !!l.activo; fl.meta.value = l.meta; fl.premio.value = l.premio || ''; fl.condiciones.value = l.condiciones || '';
    pintarClientes();
    pintarAlcance();
  }
  fl.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      D.lealtad = await api('PUT', '/lealtad', { activo: fl.activo.checked, meta: fl.meta.value, premio: fl.premio.value, condiciones: fl.condiciones.value });
      pintarLealtad(); aviso(D.lealtad.activo ? 'Programa guardado y activo' : 'Programa guardado (inactivo)');
    } catch (err) { aviso(err.message, true); }
  });

  function pintarClientes() {
    const q = $('#buscarCliente').value.trim().toLowerCase();
    const qd = q.replace(/\D/g, '');
    const lista = D.clientes.filter(c => !q || c.nombre.toLowerCase().includes(q) || c.codigo.toLowerCase() === q ||
      (qd.length >= 3 && c.telefono.includes(qd))).sort((a, b) => b.creado - a.creado);
    const cont = $('#listaClientes'); cont.innerHTML = '';
    const total = D.clientes.length;
    $('#resumenClientes').textContent = total ? `${total} ${total === 1 ? 'cliente registrado' : 'clientes registrados'}.` : '';
    $('#sinClientes').hidden = total > 0;
    lista.forEach(c => {
      const listo = c.sellos >= D.lealtad.meta;
      cont.append(el('div', { class: 'cli' },
        el('div', {},
          el('div', { class: 'prod__nombre' }, c.nombre),
          el('div', { class: 'prod__meta' },
            el('span', {}, telTxt(c.telefono)),
            el('span', { class: 'chip' }, c.codigo),
            listo ? el('span', { class: 'chip chip--rojo' }, 'Premio listo') : null,
            c.canjes ? el('span', {}, `${c.canjes} ${c.canjes === 1 ? 'premio entregado' : 'premios entregados'}`) : null,
            c.promos ? el('span', { class: 'chip' }, 'Acepta promociones') : null,
            c.avisos ? el('span', { class: 'chip' }, 'Avisos activos') : null)),
        el('div', { class: 'cli__sellos' }, `${c.sellos} / ${D.lealtad.meta}`),
        el('div', { class: 'cli__acciones' },
          el('button', { type: 'button', class: 'btn', onclick: () => whatsCliente(c) }, 'WhatsApp'),
          el('button', { type: 'button', class: 'btn', onclick: () => abrirCliente(c) }, 'Abrir'))));
    });
    if (q && !lista.length && total) cont.append(el('p', { class: 'vacio' }, 'Ningún cliente coincide con la búsqueda.'));
  }
  $('#buscarCliente').addEventListener('input', pintarClientes);

  // Avisos a clientes: solo a quien aceptó promociones y activó los avisos
  function pintarAlcance() {
    const conPermiso = D.clientes.filter(c => c.promos).length;
    const conAvisos = D.clientes.filter(c => c.promos && c.avisos).length;
    $('#avisoAlcance').textContent = `Llega solo a los clientes que aceptaron recibir promociones y activaron los avisos en su teléfono: ${conAvisos} de ${conPermiso} con permiso. Los avisos de sellos y premios se envían solos.`;
  }
  $('#formAviso').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    if (!(await preguntar(`¿Enviar «${f.titulo.value}» a los clientes que aceptaron promociones?`, 'Enviar', false))) return;
    try {
      const r = await api('POST', '/notificar', { titulo: f.titulo.value, texto: f.texto.value });
      f.reset(); aviso(`Aviso enviado a ${r.enviados} ${r.enviados === 1 ? 'teléfono' : 'teléfonos'}`);
    } catch (err) { aviso(err.message, true); }
  });

  function mensajeWhatsCliente(c) {
    const l = D.lealtad;
    const nombre = c.nombre.split(' ')[0];
    if (c.sellos >= l.meta) return `Hola ${nombre}, completaste tu tarjeta de lealtad en ${D.site.nombre}. Pasa por tu premio: ${l.premio}.`;
    return `Hola ${nombre}, llevas ${c.sellos} de ${l.meta} sellos en tu tarjeta de ${D.site.nombre}.`;
  }
  function whatsCliente(c) {
    window.open('https://wa.me/52' + c.telefono + '?text=' + encodeURIComponent(mensajeWhatsCliente(c)), '_blank', 'noopener');
  }

  // Diálogo del cliente
  let actual = null;
  const dc = $('#dlgCliente');
  dc.querySelector('[data-cerrar]').onclick = () => dc.close();
  function actualizarCliente(c) {
    const i = D.clientes.findIndex(x => x.id === c.id);
    if (i >= 0) D.clientes[i] = c; else D.clientes.push(c);
    actual = c; pintarCliente(); pintarClientes();
  }
  function pintarCliente() {
    const c = actual, meta = D.lealtad.meta;
    $('#cNombre').textContent = c.nombre;
    $('#cDatos').textContent = `Código ${c.codigo} · Tel. ${telTxt(c.telefono)} · Cliente desde ${fecha(c.creado)}`;
    const s = $('#cSellos'); s.innerHTML = '';
    for (let i = 0; i < meta; i++) s.append(el('span', { class: i < Math.min(c.sellos, meta) ? 'lleno' : '' }, String(i + 1)));
    const listo = c.sellos >= meta;
    $('#cEstado').textContent = listo
      ? `Tarjeta completa. Premio: ${D.lealtad.premio || 'sin definir'}.`
      : `${c.sellos} de ${meta} sellos. Le faltan ${meta - c.sellos}.`;
    $('#cCanjear').hidden = !listo;
    $('#cQuitar').hidden = c.sellos < 1;
    const h = $('#cHistorial'); h.innerHTML = '';
    const nombres = { sello: 'Sello', quitar: 'Sello retirado', canje: 'Premio entregado' };
    (c.historial || []).slice().reverse().forEach(x => h.append(el('li', {}, `${nombres[x.tipo] || x.tipo} · ${fechaHora(x.t)}`)));
    if (!h.children.length) h.append(el('li', {}, 'Sin movimientos todavía.'));
    if (c.acepto) h.append(el('li', { class: 'acepto' }, `Aceptó el Aviso de privacidad y los Términos el ${fechaHora(c.acepto.fecha)}`));
  }
  function abrirCliente(c) {
    actual = c; pintarCliente();
    if (!dc.open) dc.showModal();
  }

  async function sellar(confirmar = false) {
    const b = $('#cSellar'); b.disabled = true;
    try {
      const c = await api('POST', `/clientes/${actual.id}/sello`, { confirmar });
      actualizarCliente(c);
      aviso(`Sello puesto a ${c.nombre}: ${c.sellos} de ${D.lealtad.meta}`);
      const ultimo = [...$('#cSellos').querySelectorAll('.lleno')].pop();
      if (ultimo && ultimo.animate) ultimo.animate([{ transform: 'scale(1.7)' }, { transform: 'scale(1)' }], { duration: 400, easing: 'ease-out' });
    } catch (err) {
      if (/menos de 2 minutos/.test(err.message)) {
        if (await preguntar('Esta tarjeta ya se selló hace menos de 2 minutos. ¿Poner otro sello de todos modos?', 'Poner otro sello', false)) await sellar(true);
      } else aviso(err.message, true);
    } finally { b.disabled = false; }
  }
  $('#cSellar').onclick = () => sellar();
  $('#cWhats').onclick = () => whatsCliente(actual);
  $('#cQuitar').onclick = async () => {
    if (!(await preguntar(`¿Quitar un sello a ${actual.nombre}?`, 'Quitar sello'))) return;
    try { actualizarCliente(await api('POST', `/clientes/${actual.id}/quitar`)); aviso('Sello retirado'); } catch (err) { aviso(err.message, true); }
  };
  $('#cCanjear').onclick = async () => {
    if (!(await preguntar(`¿Entregar el premio a ${actual.nombre}? Se descontarán ${D.lealtad.meta} sellos.`, 'Entregar premio', false))) return;
    try { actualizarCliente(await api('POST', `/clientes/${actual.id}/canjear`)); aviso('Premio entregado'); } catch (err) { aviso(err.message, true); }
  };
  $('#cPassword').onclick = async () => {
    const nueva = prompt(`Nueva contraseña para ${actual.nombre} (mínimo 6 caracteres). Dísela al cliente en persona.`);
    if (nueva == null) return;
    try { await api('POST', `/clientes/${actual.id}/password`, { nueva }); aviso('Contraseña asignada'); } catch (err) { aviso(err.message, true); }
  };
  $('#cEliminar').onclick = async () => {
    if (!(await preguntar(`¿Eliminar a ${actual.nombre} y todos sus sellos? Esta acción no se puede deshacer.`))) return;
    try {
      await api('DELETE', `/clientes/${actual.id}`);
      D.clientes = D.clientes.filter(x => x.id !== actual.id);
      dc.close(); pintarClientes(); aviso('Cliente eliminado');
    } catch (err) { aviso(err.message, true); }
  };

  async function buscarCodigo(codigo) {
    codigo = String(codigo || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(codigo)) return aviso('El código tiene 6 letras o números.', true);
    try {
      const c = await api('GET', '/clientes/codigo/' + codigo);
      irA('lealtad'); actualizarCliente(c); abrirCliente(c);
    } catch (err) { aviso(err.message, true); }
  }
  $('#formCodigo').addEventListener('submit', e => { e.preventDefault(); buscarCodigo(e.target.codigo.value); e.target.reset(); });

  // Al escanear el QR con la cámara del teléfono se abre /admin?sellar=CODIGO
  function revisarSellarEnUrl() {
    const codigo = new URLSearchParams(location.search).get('sellar');
    if (!codigo) return;
    history.replaceState(null, '', '/admin');
    buscarCodigo(codigo);
  }
  function irA(seccion) {
    const b = document.querySelector(`#pestanas [data-p="${seccion}"]`);
    if (b && b.getAttribute('aria-current') !== 'true') b.click();
  }

  // Escáner dentro del panel (Chrome en Android y otros navegadores compatibles)
  const de = $('#dlgEscaner');
  let flujo = null, buscando = false;
  function detenerEscaner() {
    buscando = false;
    if (flujo) { flujo.getTracks().forEach(t => t.stop()); flujo = null; }
  }
  de.addEventListener('close', detenerEscaner);
  de.querySelector('[data-cerrar]').onclick = () => de.close();
  $('#abrirEscaner').onclick = async () => {
    const video = $('#video');
    de.showModal();
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices) {
      video.hidden = true;
      $('#escanerTexto').textContent = 'Este navegador no puede leer códigos QR dentro del panel. Abre la cámara de tu teléfono y apunta al código de la tarjeta: se abrirá este panel con la tarjeta lista para sellar. También puedes escribir el código de 6 letras.';
      return;
    }
    video.hidden = false;
    $('#escanerTexto').textContent = 'Apunta la cámara al código QR de la tarjeta del cliente.';
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      video.srcObject = flujo; await video.play();
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      buscando = true;
      const ciclo = async () => {
        if (!buscando) return;
        try {
          const r = await detector.detect(video);
          const v = r[0] && r[0].rawValue;
          if (v) {
            let codigo = v;
            try { codigo = new URL(v).searchParams.get('sellar') || v; } catch {}
            de.close();
            return buscarCodigo(codigo);
          }
        } catch {}
        setTimeout(ciclo, 250);
      };
      ciclo();
    } catch {
      video.hidden = true;
      $('#escanerTexto').textContent = 'No se pudo usar la cámara. Revisa que el navegador tenga permiso, o escribe el código de la tarjeta.';
    }
  };

  inicio().catch(() => aviso('No se pudo conectar con el servidor.', true));
})();
