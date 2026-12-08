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
  const f = $('#formAgendar');
  let datos = null;
  $('#anio').textContent = new Date().getFullYear();

  function mostrar(id) { ['cargando', 'inactivo', 'formAgendar', 'listo'].forEach(x => { $('#' + x).hidden = x !== id; }); }

  async function inicio() {
    datos = await fetch('/api/catalogo').then(r => r.json());
    Adornos.aplicar(datos.site.temporada !== 'ninguna' ? datos.site.temporada : '');
    const ag = datos.agenda || {};
    if (!ag.activo) return mostrar('inactivo');
    $('#introAgendar').textContent = ag.anticipo
      ? `Elige el ramo y la fecha. Lo apartas con el ${ag.anticipo}% de anticipo y el resto lo pagas el día de la entrega. Te lo llevamos a domicilio o lo recoges en la florería.`
      : 'Elige el ramo y la fecha. Te lo llevamos a domicilio o lo recoges en la florería.';
    $('#politica').textContent = ag.politica || '';

    // Ocasiones: las del catálogo o unas básicas
    const nombres = datos.ocasiones.length ? datos.ocasiones.map(o => o.nombre) : ['Cumpleaños', 'Aniversario', 'San Valentín', 'Día de las Madres'];
    const sel = $('#ocasion');
    [...new Set([...nombres, 'Otra ocasión'])].forEach(n => sel.append(el('option', {}, n)));

    // Fecha mínima según la anticipación que necesita la florería
    const e = datos.envios || {};
    const min = new Date(Date.now() + (e.anticipacion || 0) * 3600 * 1000);
    min.setMinutes(min.getMinutes() - min.getTimezoneOffset());
    f.fecha.min = min.toISOString().slice(0, 10);
    const max = new Date(Date.now() + 365 * 24 * 3600 * 1000);
    f.fecha.max = max.toISOString().slice(0, 10);
    $('#notaFecha').textContent = e.anticipacion ? `Aparta con al menos ${e.anticipacion % 24 === 0 ? (e.anticipacion / 24) + (e.anticipacion === 24 ? ' día' : ' días') : e.anticipacion + ' horas'} de anticipación.` : '';

    pintarRamos();
    pintarEntrega();
    mostrar('formAgendar');
    actualizar();
  }

  // ---------- Ramo ----------
  let ramo = '';
  function precioDesde(p) {
    if (p.opciones && p.opciones.length) return Math.min(...p.opciones.map(o => o.precio));
    return p.precio;
  }
  function pintarRamos() {
    const cont = $('#listaRamos'); cont.innerHTML = '';
    const pedido = new URLSearchParams(location.search).get('producto');
    const lista = datos.productos.filter(p => p.disponible !== false);
    ramo = lista.some(p => p.id === pedido) ? pedido : (lista[0] ? lista[0].id : '');
    const tarjeta = (id, foto, nombre, precio) => el('label', { class: 'ramo-opcion' },
      el('input', { type: 'radio', name: 'producto', value: id, checked: id === ramo, onchange: () => { ramo = id; pintarDetalleRamo(); actualizar(); } }),
      foto ? el('img', { src: foto, alt: '', loading: 'lazy' }) : el('span', { class: 'ramo-opcion__sin' }, el('img', { src: '/img/logo.png', alt: '' })),
      el('span', { class: 'ramo-opcion__nombre' }, nombre),
      el('span', { class: 'ramo-opcion__precio' }, precio));
    lista.forEach(p => {
      const v = precioDesde(p);
      cont.append(tarjeta(p.id, p.fotos && p.fotos[0], p.nombre,
        v == null ? 'Precio a consultar' : (p.opciones && p.opciones.length > 1 ? 'Desde ' : '') + dinero.format(v)));
    });
    cont.append(tarjeta('', '', 'Diseño especial', 'Te lo cotizamos'));
    if (!lista.length) ramo = '';
    pintarDetalleRamo();
  }
  const productoActual = () => datos.productos.find(p => p.id === ramo) || null;
  function pintarDetalleRamo() {
    const p = productoActual();
    const tam = $('#tamano'); tam.innerHTML = '';
    const ops = p && p.opciones ? p.opciones : [];
    $('#campoTamano').hidden = ops.length < 2;
    ops.forEach(o => tam.append(el('option', { value: o.nombre }, `${o.nombre} · ${dinero.format(o.precio)}`)));
    const exs = $('#extrasAgenda'); exs.innerHTML = '';
    const extras = p && p.sinExtras ? [] : datos.extras;
    $('#bloqueExtras').hidden = !extras.length;
    extras.forEach(x => exs.append(el('label', { class: 'opcion opcion--extra' },
      el('input', { type: 'checkbox', name: 'extra', value: x.id, onchange: actualizar }),
      x.foto ? el('img', { src: x.foto, alt: '' }) : null,
      el('span', {}, x.nombre), el('em', {}, x.precio == null ? 'A consultar' : '+ ' + dinero.format(x.precio)))));
  }
  $('#tamano').addEventListener('change', actualizar);

  // ---------- Entrega ----------
  function pintarEntrega() {
    const e = datos.envios || {};
    const sel = $('#entregaAg'); sel.innerHTML = '';
    if (e.recoger !== false) sel.append(el('option', { value: 'recoger' }, 'Recoger en la florería'));
    (e.zonas || []).forEach(z => sel.append(el('option', { value: z.id }, `Envío a ${z.nombre} (${z.costo ? dinero.format(z.costo) : 'sin costo'})`)));
    if (!sel.options.length) sel.append(el('option', { value: 'recoger' }, 'Recoger en la florería'));
    $('#notaEntregaAg').textContent = e.horario ? 'Horario de entrega: ' + e.horario : '';
    sel.addEventListener('change', () => { $('#campoDireccionAg').hidden = !zona(); actualizar(); });
    $('#campoDireccionAg').hidden = !zona();
  }
  const zona = () => (datos.envios.zonas || []).find(z => z.id === $('#entregaAg').value) || null;

  // ---------- Resumen ----------
  function calcular() {
    const p = productoActual();
    let base = null, op = '';
    if (p) {
      if (p.opciones && p.opciones.length) {
        const o = p.opciones.find(x => x.nombre === $('#tamano').value) || p.opciones[0];
        base = o.precio; op = p.opciones.length > 1 ? o.nombre : '';
      } else base = p.precio;
    }
    const extras = [...document.querySelectorAll('input[name="extra"]:checked')].map(i => datos.extras.find(x => x.id === i.value)).filter(Boolean);
    const z = zona();
    const precios = [base, ...extras.map(x => x.precio)];
    const total = precios.some(v => v == null) ? null : precios.reduce((a, v) => a + v, 0) + (z ? z.costo : 0);
    return { p, op, extras, z, total };
  }
  function actualizar() {
    const { total } = calcular();
    const pct = datos.agenda.anticipo || 0;
    $('#resAnticipoTxt').textContent = `Anticipo para apartar (${pct}%)`;
    if (total == null) {
      $('#resTotal').textContent = 'A cotizar';
      $('#resAnticipo').textContent = 'Te lo confirmamos';
      $('#resSaldo').textContent = '—';
      $('#resNota').textContent = 'Algo de lo que elegiste se cotiza aparte. Te confirmamos el total y el anticipo por WhatsApp.';
    } else {
      const ant = Math.round(total * pct) / 100;
      $('#resTotal').textContent = dinero.format(total);
      $('#resAnticipo').textContent = dinero.format(ant);
      $('#resSaldo').textContent = dinero.format(total - ant);
      $('#resNota').textContent = 'El anticipo se paga por transferencia o en la florería. Te enviamos los datos por WhatsApp.';
    }
  }

  // ---------- Enviar ----------
  f.addEventListener('submit', async e => {
    e.preventDefault();
    $('#errorAgendar').textContent = '';
    const { p, op, extras, z } = calcular();
    const cuerpo = {
      ocasion: f.ocasion.value, para: f.para.value, fecha: f.fecha.value, horario: f.horario.value,
      producto: ramo, op: $('#tamano').value, extras: extras.map(x => x.id),
      entrega: f.entrega.value, direccion: f.direccion.value,
      nombre: f.nombre.value, telefono: f.telefono.value, tarjeta: f.tarjeta.value, notas: f.notas.value,
      acepto: f.acepto.checked, sitio: f.sitio.value
    };
    const b = $('#apartar'); b.disabled = true;
    try {
      const r = await fetch('/api/apartados', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudo apartar. Intenta de nuevo.');

      const [a, m, d] = cuerpo.fecha.split('-');
      const t = [];
      t.push(`Hola, quiero apartar una fecha especial. Folio ${j.folio}`);
      t.push('');
      t.push(`Ocasión: ${cuerpo.ocasion} de ${cuerpo.para.trim()}`);
      t.push(`Fecha: ${d}/${m}/${a}` + (cuerpo.horario ? ` (${cuerpo.horario.toLowerCase()})` : ''));
      t.push('Ramo: ' + (p ? p.nombre + (op ? ` (${op})` : '') : 'Diseño especial a cotizar') + (extras.length ? ', con ' + extras.map(x => x.nombre).join(', ') : ''));
      t.push(z ? `Entrega: envío a ${z.nombre}. Dirección: ${cuerpo.direccion.trim()}` : 'Entrega: recoger en la florería');
      if (j.total != null) {
        t.push(`Total estimado: ${dinero.format(j.total)}`);
        t.push(`Anticipo (${j.porcentaje}%): ${dinero.format(j.anticipo)}`);
      } else t.push('Total y anticipo: por cotizar');
      if (cuerpo.tarjeta.trim()) t.push('Mensaje para la tarjeta: ' + cuerpo.tarjeta.trim());
      if (cuerpo.notas.trim()) t.push('Notas: ' + cuerpo.notas.trim());
      t.push('');
      t.push('Mi nombre: ' + cuerpo.nombre.trim());
      t.push('Seguimiento: ' + location.origin + '/seguimiento/' + j.codigo);
      try {
        const mis = JSON.parse(localStorage.getItem('deraiz-mis-pedidos') || '[]');
        localStorage.setItem('deraiz-mis-pedidos', JSON.stringify([{ folio: j.folio, codigo: j.codigo, creado: Date.now() }, ...mis].slice(0, 10)));
      } catch {}
      $('#listoSeg').href = '/seguimiento/' + j.codigo;

      $('#folio').textContent = j.folio;
      $('#listoTexto').textContent = j.total != null
        ? `Envíanos tu solicitud por WhatsApp. Te mandamos los datos para pagar el anticipo de ${dinero.format(j.anticipo)} y en cuanto lo recibamos, tu fecha queda apartada.`
        : 'Envíanos tu solicitud por WhatsApp. Te cotizamos el ramo y te mandamos los datos para el anticipo.';
      $('#listoWhats').href = 'https://wa.me/' + datos.site.whatsapp + '?text=' + encodeURIComponent(t.join('\n'));
      $('#listoWhats').hidden = !datos.site.whatsapp;
      mostrar('listo');
      scrollTo(0, 0);
    } catch (err) {
      $('#errorAgendar').textContent = err.message;
    } finally { b.disabled = false; }
  });

  inicio().catch(() => { $('#cargando').textContent = 'No se pudo cargar. Intenta de nuevo más tarde.'; });
})();
