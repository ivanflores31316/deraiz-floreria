// Íconos de redes sociales en trazo de línea (mismo estilo que el logotipo)
window.Redes = (function () {
  const NS = 'http://www.w3.org/2000/svg';
  const ICONOS = {
    instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r=".6" fill="currentColor"/>',
    facebook: '<path d="M14.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.5V4.4c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.4H9.2v3h2.5V21"/>',
    tiktok: '<path d="M14 3.5v11.2a3.6 3.6 0 1 1-3.6-3.6"/><path d="M14 3.5c.4 2.6 2.1 4.2 4.8 4.4"/>',
    whatsapp: '<path d="M4.2 19.8l1.2-3.9A8 8 0 1 1 8.3 19z"/><path d="M9.2 8.4c.2-.4.5-.5.8-.4l.6 1.4c.1.3 0 .5-.2.7l-.4.4c.5 1.1 1.3 1.9 2.4 2.5l.5-.5c.2-.2.4-.2.6-.1l1.4.7c.2.1.3.4.2.7-.3.9-1.1 1.4-2 1.2-2.4-.6-4.3-2.6-4.7-5-.1-.6.2-1.2.8-1.6z"/>'
  };
  function enlace(v, dominio) {
    if (/^https?:\/\//i.test(v)) return v;
    const usuario = v.replace(/^@/, '').replace(new RegExp('^(https?://)?(www\\.)?' + dominio.replace('.', '\\.') + '/', 'i'), '');
    return 'https://' + dominio + '/' + (dominio === 'tiktok.com' ? '@' + usuario.replace(/^@/, '') : usuario);
  }
  function icono(nombre) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.4');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.innerHTML = ICONOS[nombre];
    return s;
  }
  // Devuelve la lista de redes configuradas: [{ nombre, etiqueta, url }]
  function lista(site) {
    const r = [];
    if (site.instagram) r.push({ nombre: 'instagram', etiqueta: 'Instagram', url: enlace(site.instagram, 'instagram.com') });
    if (site.facebook) r.push({ nombre: 'facebook', etiqueta: 'Facebook', url: enlace(site.facebook, 'facebook.com') });
    if (site.tiktok) r.push({ nombre: 'tiktok', etiqueta: 'TikTok', url: enlace(site.tiktok, 'tiktok.com') });
    if (site.whatsapp) r.push({ nombre: 'whatsapp', etiqueta: 'WhatsApp', url: 'https://wa.me/' + site.whatsapp });
    return r;
  }
  function botones(site, clase) {
    const cont = document.createElement('div');
    cont.className = clase || 'redes';
    lista(site).forEach(x => {
      const a = document.createElement('a');
      a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.setAttribute('aria-label', x.etiqueta); a.title = x.etiqueta;
      a.append(icono(x.nombre));
      cont.append(a);
    });
    return cont;
  }
  return { lista, botones, icono };
})();
