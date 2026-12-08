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
  const f = $('#formPers');
  const COLORES = { Blanco: '#f4f1ea', Rosa: '#f1a7bd', Rojo: '#c0262f', Amarillo: '#f2c230', Naranja: '#ef8a3c', Morado: '#8b5fae', Azul: '#5d86c4', Verde: '#6f8f4e', Pastel: 'linear-gradient(135deg,#f6d1dc,#dbe8f6,#f9eec7)', 'Colores vivos': 'linear-gradient(135deg,#e2364a,#f2c230,#8b5fae)' };
  let datos = null, fotos = [], subiendo = 0;
  $('#anio').textContent = new Date().getFullYear();
  const mostrar = id => ['cargando', 'inactivo', 'formPers', 'listo'].forEach(x => { $('#' + x).hidden = x !== id; });

  async function inicio() {
    datos = await fetch('/api/catalogo').then(r => r.json());
    Adornos.aplicar(datos.site.temporada !== 'ninguna' ? datos.site.temporada : '');
    if (!datos.site.whatsapp) return mostrar('inactivo');

    const col = $('#colores');
    Object.entries(COLORES).forEach(([n, c]) => col.append(el('label', { class: 'color' },
      el('input', { type: 'checkbox', name: 'color', value: n }), el('span', { class: 'color__muestra', style: 'background:' + c }), el('span', {}, n))));

    const oc = $('#ocasionPers');
    oc.append(el('option', { value: '' }, 'Sin especificar'));
    const nombres = datos.ocasiones.length ? datos.ocasiones.map(o => o.nombre) : ['Cumpleaños', 'Aniversario', 'Amor', 'Agradecimiento'];
    [...new Set([...nombres, 'Otra'])].forEach(n => oc.append(el('option', {}, n)));

    const e = datos.envios || {};
    const sel = $('#entregaPers');
    if (e.recoger !== false) sel.append(el('option', { value: 'recoger' }, 'Recoger en la florería'));
    (e.zonas || []).forEach(z => sel.append(el('option', { value: z.id }, `Envío a ${z.nombre} (${z.costo ? dinero.format(z.costo) : 'sin costo'})`)));
    if (!sel.options.length) sel.append(el('option', { value: 'recoger' }, 'Recoger en la florería'));
    sel.addEventListener('change', () => { $('#campoDireccionPers').hidden = !zona(); });
    $('#notaEntregaPers').textContent = e.horario ? 'Horario de entrega: ' + e.horario : '';
    const min = new Date(Date.now() + (e.anticipacion || 0) * 3600 * 1000);
    min.setMinutes(min.getMinutes() - min.getTimezoneOffset());
    f.fecha.min = min.toISOString().slice(0, 10);
    pintarFotos();
    mostrar('formPers');
  }
  const zona = () => (datos.envios.zonas || []).find(z => z.id === $('#entregaPers').value) || null;

  // ---------- Fotos: se reducen en el teléfono antes de subirlas ----------
  function reducir(file, max = 1600, calidad = .85) {
    return new Promise((res, rej) => {
      if (!file.type.startsWith('image/')) return rej(new Error('Ese archivo no es una imagen.'));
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
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No pudimos abrir esa foto. Prueba con otra.')); };
      img.src = url;
    });
  }
  function pintarFotos() {
    const lista = $('#listaFotos'); lista.innerHTML = '';
    fotos.forEach((u, i) => lista.append(el('div', { class: 'subir-fotos__item' },
      el('img', { src: u, alt: 'Foto de referencia ' + (i + 1) }),
      el('button', { type: 'button', 'aria-label': 'Quitar foto', onclick: () => { fotos.splice(i, 1); pintarFotos(); } }, '×'))));
    for (let i = 0; i < subiendo; i++) lista.append(el('div', { class: 'subir-fotos__item subir-fotos__item--cargando' }, 'Subiendo...'));
    $('#botonFoto').hidden = fotos.length + subiendo >= 3;
  }
  $('#inputFoto').addEventListener('change', async e => {
    const archivos = [...e.target.files].slice(0, 3 - fotos.length - subiendo);
    e.target.value = '';
    $('#errorPers').textContent = '';
    for (const a of archivos) {
      subiendo++; pintarFotos();
      try {
        const data = await reducir(a);
        const r = await fetch('/api/personalizado/foto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'No se pudo subir la foto.');
        fotos.push(j.url);
      } catch (err) { $('#errorPers').textContent = err.message; }
      subiendo--; pintarFotos();
    }
  });

  // ---------- Enviar ----------
  f.addEventListener('submit', async e => {
    e.preventDefault();
    $('#errorPers').textContent = '';
    if (subiendo) { $('#errorPers').textContent = 'Espera a que terminen de subir tus fotos.'; return; }
    const colores = [...document.querySelectorAll('input[name="color"]:checked')].map(i => i.value);
    const cuerpo = {
      fotos, descripcion: f.descripcion.value, colores, presupuesto: f.presupuesto.value, ocasion: f.ocasion.value,
      fecha: f.fecha.value, entrega: f.entrega.value, direccion: f.direccion.value,
      nombre: f.nombre.value, telefono: f.telefono.value, tarjeta: f.tarjeta.value, acepto: f.acepto.checked, sitio: f.sitio.value
    };
    const b = $('#enviarPers'); b.disabled = true;
    try {
      const r = await fetch('/api/personalizado', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudo enviar. Intenta de nuevo.');
      const enlace = location.origin + '/seguimiento/' + j.codigo;
      const z = zona();
      const t = [`Hola, quiero cotizar un ramo personalizado. Folio ${j.folio}`, ''];
      t.push(`Fotos de referencia: ${fotos.length} (las ves en el enlace de abajo)`);
      if (cuerpo.descripcion.trim()) t.push('Lo quiero así: ' + cuerpo.descripcion.trim());
      if (colores.length) t.push('Colores: ' + colores.join(', '));
      if (cuerpo.presupuesto) t.push('Presupuesto aproximado: ' + dinero.format(Number(cuerpo.presupuesto)));
      if (cuerpo.ocasion) t.push('Ocasión: ' + cuerpo.ocasion);
      if (cuerpo.fecha) { const [a, m, d] = cuerpo.fecha.split('-'); t.push(`Fecha: ${d}/${m}/${a}`); }
      t.push(z ? `Entrega: envío a ${z.nombre}. Dirección: ${cuerpo.direccion.trim()}` : 'Entrega: recoger en la florería');
      if (cuerpo.tarjeta.trim()) t.push('Mensaje para la tarjeta: ' + cuerpo.tarjeta.trim());
      t.push('', 'Mi nombre: ' + cuerpo.nombre.trim(), 'Seguimiento: ' + enlace);
      try {
        const mis = JSON.parse(localStorage.getItem('deraiz-mis-pedidos') || '[]');
        localStorage.setItem('deraiz-mis-pedidos', JSON.stringify([{ folio: j.folio, codigo: j.codigo, creado: Date.now() }, ...mis].slice(0, 10)));
      } catch {}
      $('#folio').textContent = j.folio;
      $('#listoWhats').href = 'https://wa.me/' + datos.site.whatsapp + '?text=' + encodeURIComponent(t.join('\n'));
      $('#listoSeg').href = '/seguimiento/' + j.codigo;
      mostrar('listo'); scrollTo(0, 0);
    } catch (err) {
      $('#errorPers').textContent = err.message;
    } finally { b.disabled = false; }
  });

  inicio().catch(() => { $('#cargando').textContent = 'No se pudo cargar. Intenta de nuevo más tarde.'; });
})();
