// Adornos de temporada dibujados en línea, con el mismo trazo del logotipo.
(function () {
  const PINO = '#3d4a2b';
  const PINO2 = '#5b6334';
  const BAYA = '#9b2c22';
  const ORO = '#b89a52';

  function q(p0, p1, p2, t) {
    const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
    return [a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]];
  }
  function qd(p0, p1, p2, t) {
    return [2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]), 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1])];
  }
  // pseudoaleatorio estable para que el dibujo no cambie en cada carga
  function rnd(seed) { let s = seed; return () => (s = (s * 9301 + 49297) % 233280) / 233280; }

  function ramaPino(p0, p1, p2, opt) {
    const r = rnd(opt.seed || 7);
    const n = opt.agujas || 26, largo = opt.largo || 11;
    let out = `<path d="M${p0} Q${p1} ${p2}" fill="none" stroke="${PINO}" stroke-width="${opt.grosor || 1.6}" stroke-linecap="round"/>`;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const [x, y] = q(p0, p1, p2, t);
      const [dx, dy] = qd(p0, p1, p2, t);
      const ang = Math.atan2(dy, dx);
      for (const lado of [-1, 1]) {
        const a = ang + lado * (0.75 + r() * 0.35) - (opt.inclina || 0.35);
        const l = largo * (0.75 + r() * 0.45) * (opt.afinar ? (0.55 + 0.45 * Math.sin(Math.PI * t)) : 1);
        const col = r() > 0.7 ? PINO2 : PINO;
        out += `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x + Math.cos(a) * l).toFixed(1)}" y2="${(y + Math.sin(a) * l).toFixed(1)}" stroke="${col}" stroke-width="1.15" stroke-linecap="round"/>`;
      }
    }
    return out;
  }
  function bayas(cx, cy, s = 1) {
    return [[0, 0], [5.5, -3], [4, 4.5]].map(([dx, dy], i) =>
      `<circle cx="${cx + dx * s}" cy="${cy + dy * s}" r="${(i === 0 ? 3.6 : 3.1) * s}" fill="${BAYA}"/>` +
      `<circle cx="${cx + dx * s - 1}" cy="${cy + dy * s - 1.1}" r="${0.9 * s}" fill="#e7b8a4" opacity=".7"/>`).join('');
  }
  function svg(w, h, body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
  }
  const uri = s => 'url("data:image/svg+xml;utf8,' + encodeURIComponent(s) + '")';

  // Guirnalda que se repite a lo ancho
  const W = 260, H = 54;
  let g = ramaPino([0, 10], [W / 2, 40], [W, 10], { agujas: 46, largo: 12, seed: 3, inclina: 0 });
  g += `<path d="M0 12 Q${W / 2} 46 ${W} 12" fill="none" stroke="${ORO}" stroke-width=".9" stroke-dasharray="1 5" stroke-linecap="round"/>`;
  g += bayas(W / 2 - 4, 30);
  g += `<circle cx="${W * 0.22}" cy="22" r="2.4" fill="none" stroke="${ORO}" stroke-width="1"/>`;
  g += `<circle cx="${W * 0.78}" cy="22" r="2.4" fill="none" stroke="${ORO}" stroke-width="1"/>`;
  const guirnalda = uri(svg(W, H, g));

  // Rama suelta para esquinas
  let r1 = ramaPino([8, 150], [70, 60], [190, 20], { agujas: 30, largo: 15, seed: 11, afinar: true, grosor: 1.8 });
  r1 += ramaPino([70, 100], [95, 70], [130, 62], { agujas: 10, largo: 11, seed: 5, afinar: true });
  r1 += bayas(64, 104, 1.2);
  const rama = uri(svg(200, 170, r1));

  // Ramita pequeña para separadores
  let r2 = ramaPino([4, 24], [40, 4], [86, 14], { agujas: 14, largo: 9, seed: 9, afinar: true, grosor: 1.3 });
  r2 += bayas(44, 15, .8);
  const ramita = uri(svg(92, 30, r2));

  // Sello de la tarjeta de lealtad: tulipán en línea, como el del logotipo
  const tulipan = col => uri(svg(40, 40,
    `<g fill="none" stroke="${col}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">` +
    '<path d="M20 34V19"/>' +
    '<path d="M20 19c-5.2 0-8.4-3.6-8.4-9.2 2.4.2 4.3 1.2 5.6 3 .8-3 2.4-5.2 4.6-6.2 1.2 2.2 1.4 4.4.6 6.6 1.6-1.6 3.6-2.6 6-2.8.2 5.4-3 8.6-8.4 8.6z"/>' +
    '<path d="M20 29c-2.2-3.6-5.6-5.4-9.6-5.4 1.8 3.6 5.2 5.6 9.6 5.4"/>' +
    '</g>'));
  const sello = tulipan('#f6f0e2');

  // ---------- San Valentín y Día de las Madres: enredaderas con hojas y flores ----------
  const HOJA = '#56603a';
  // Tallo curvo con hojas alternadas
  function enredadera(p0, p1, p2, opt) {
    const r = rnd(opt.seed || 4);
    const n = opt.hojas || 8, largo = opt.largo || 9;
    let out = `<path d="M${p0} Q${p1} ${p2}" fill="none" stroke="${HOJA}" stroke-width="${opt.grosor || 1.4}" stroke-linecap="round"/>`;
    for (let i = 1; i < n; i++) {
      const t = (i + r() * .3) / n;
      const [x, y] = q(p0, p1, p2, t);
      const [dx, dy] = qd(p0, p1, p2, t);
      const lado = i % 2 ? 1 : -1;
      const a = Math.atan2(dy, dx) + lado * (0.9 + r() * .3);
      const l = largo * (0.8 + r() * .4);
      const tx = x + Math.cos(a) * l, ty = y + Math.sin(a) * l;
      const nx = -Math.sin(a) * l * .32, ny = Math.cos(a) * l * .32;
      const mx = (x + tx) / 2, my = (y + ty) / 2;
      out += `<path d="M${x.toFixed(1)} ${y.toFixed(1)} Q${(mx + nx).toFixed(1)} ${(my + ny).toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)} Q${(mx - nx).toFixed(1)} ${(my - ny).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}Z" fill="none" stroke="${HOJA}" stroke-width="1" stroke-linejoin="round"/>`;
    }
    return out;
  }
  // Rosa vista desde arriba: espiral de pétalos
  function rosa(cx, cy, s, col) {
    return `<g fill="none" stroke="${col}" stroke-width="${1.2 / s}" stroke-linecap="round" transform="translate(${cx} ${cy}) scale(${s})">` +
      '<path d="M0 -1.6c1.8-.4 2.8 1.2 1.6 2.4-1.4 1.2-3.6.2-3.2-1.8.4-2.4 3.6-3.4 5.4-1.6 1.8 2 .8 5.6-2.2 6-3.2.4-5.4-2.4-4.6-5.2"/>' +
      '<path d="M-5.8 -.6c-.8 3.8 2 6.8 5.6 6.8 3.8 0 6.4-3 6-6.6-.4-3.4-3.4-5.8-6.6-5.4"/></g>';
  }
  function corazon(cx, cy, s, col, relleno) {
    return `<path transform="translate(${cx} ${cy}) scale(${s})" d="M0 3.2C-2.6 1.4-4 0-4-1.6-4-2.8-3.1-3.6-2-3.6-1.1-3.6-.4-3.1 0-2.4.4-3.1 1.1-3.6 2-3.6 3.1-3.6 4-2.8 4-1.6 4 0 2.6 1.4 0 3.2Z" fill="${relleno ? col : 'none'}" stroke="${col}" stroke-width="${1 / s}" stroke-linejoin="round"/>`;
  }
  // Florecita de cinco pétalos
  function flor(cx, cy, s, col, centro) {
    let p = '';
    for (let i = 0; i < 5; i++) {
      const a = i * 72 - 90;
      p += `<ellipse cx="0" cy="-3.1" rx="1.9" ry="3" transform="rotate(${a + 90})" fill="none" stroke="${col}" stroke-width="${1.1 / s}"/>`;
    }
    return `<g transform="translate(${cx} ${cy}) scale(${s})">${p}<circle r="1.3" fill="${centro}"/></g>`;
  }

  const ROSA = '#c0405a', ORO_ROSA = '#d8a978', PETALO = '#e39aa2', CENTRO = '#d9a441';
  const TEMAS = {
    navidad: { guirnalda, rama, ramita },
    sanvalentin: (() => {
      let g = enredadera([0, 10], [W / 2, 40], [W, 10], { hojas: 10, largo: 12, seed: 6, grosor: 1.6 });
      g += rosa(W / 2 - 2, 29, 1.7, ROSA) + rosa(W * .2, 19, 1.25, ROSA) + rosa(W * .8, 19, 1.25, ROSA);
      g += corazon(W * .36, 31, 1.3, ORO_ROSA) + corazon(W * .64, 31, 1.3, ORO_ROSA);
      let r = enredadera([8, 150], [70, 60], [190, 20], { hojas: 10, largo: 14, seed: 12, grosor: 1.7 });
      r += rosa(72, 98, 2.2, ROSA) + rosa(150, 40, 1.5, ROSA) + corazon(118, 92, 1.4, ORO_ROSA);
      let m = enredadera([4, 22], [40, 6], [86, 14], { hojas: 5, largo: 7, seed: 3, grosor: 1.2 });
      m += rosa(44, 14, .9, ROSA) + corazon(70, 20, .8, ORO_ROSA);
      return { guirnalda: uri(svg(W, H, g)), rama: uri(svg(200, 170, r)), ramita: uri(svg(92, 30, m)) };
    })(),
    madres: (() => {
      let g = enredadera([0, 10], [W / 2, 40], [W, 10], { hojas: 12, largo: 11, seed: 8, grosor: 1.6 });
      g += flor(W / 2 - 3, 29, 1.6, PETALO, CENTRO) + flor(W * .22, 20, 1.2, PETALO, CENTRO) + flor(W * .78, 20, 1.2, PETALO, CENTRO);
      g += flor(W * .38, 30, .9, '#f1c3b8', CENTRO) + flor(W * .62, 30, .9, '#f1c3b8', CENTRO);
      let r = enredadera([8, 150], [70, 60], [190, 20], { hojas: 11, largo: 14, seed: 15, grosor: 1.7 });
      r += flor(70, 100, 2.2, PETALO, CENTRO) + flor(150, 40, 1.6, PETALO, CENTRO) + flor(112, 76, 1.1, '#f1c3b8', CENTRO);
      let m = enredadera([4, 22], [40, 6], [86, 14], { hojas: 5, largo: 7, seed: 5, grosor: 1.2 });
      m += flor(44, 14, .9, PETALO, CENTRO) + flor(70, 19, .65, '#f1c3b8', CENTRO);
      return { guirnalda: uri(svg(W, H, g)), rama: uri(svg(200, 170, r)), ramita: uri(svg(92, 30, m)) };
    })()
  };

  const root = document.documentElement.style;
  root.setProperty('--sello-claro', sello);

  // Aplica la decoración de la temporada activa ('ninguna', 'navidad', 'sanvalentin', 'madres')
  function aplicar(tema) {
    const t = TEMAS[tema];
    document.body.classList.remove('con-tema', 'tema-navidad', 'tema-sanvalentin', 'tema-madres');
    if (!t) return;
    document.body.classList.add('con-tema', 'tema-' + tema);
    root.setProperty('--guirnalda', t.guirnalda);
    root.setProperty('--rama', t.rama);
    root.setProperty('--ramita', t.ramita);
  }

  // Nieve en Navidad, pétalos y corazones en las demás temporadas (muy discreto)
  let animando = false;
  function particulas(tema) {
    if (animando || !TEMAS[tema] || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.getElementById('nieve');
    if (!c) return;
    animando = true;
    const ctx = c.getContext('2d');
    let w, h, items = [];
    function medir() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = c.parentElement.clientWidth; h = c.parentElement.clientHeight;
      c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(tema === 'navidad' ? 70 : 26, w * h / (tema === 'navidad' ? 22000 : 40000)));
      items = Array.from({ length: n }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: tema === 'navidad' ? .8 + Math.random() * 2 : 3 + Math.random() * 3,
        v: .25 + Math.random() * .5, f: Math.random() * 6, giro: Math.random() * 6
      }));
    }
    medir(); addEventListener('resize', medir);
    let activo = true;
    document.addEventListener('visibilitychange', () => { activo = !document.hidden; if (activo) requestAnimationFrame(paso); });
    function corazonCanvas(x, y, s) {
      ctx.beginPath();
      ctx.moveTo(x, y + s * .9);
      ctx.bezierCurveTo(x - s * 1.4, y, x - s * .8, y - s, x, y - s * .35);
      ctx.bezierCurveTo(x + s * .8, y - s, x + s * 1.4, y, x, y + s * .9);
      ctx.fill();
    }
    function paso(t) {
      if (!activo) return;
      ctx.clearRect(0, 0, w, h);
      for (const p of items) {
        p.y += p.v; p.x += Math.sin(t / 1800 + p.f) * .3; p.giro += .01;
        if (p.y > h + 8) { p.y = -8; p.x = Math.random() * w; }
        if (tema === 'navidad') {
          ctx.fillStyle = 'rgba(255,255,255,.85)';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
        } else if (tema === 'sanvalentin' && p.f > 3) {
          ctx.fillStyle = 'rgba(232,150,165,.55)';
          corazonCanvas(p.x, p.y, p.r * .8);
        } else {
          ctx.fillStyle = tema === 'madres' ? 'rgba(241,195,184,.6)' : 'rgba(224,120,140,.5)';
          ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r, p.r * .55, p.giro, 0, 6.283); ctx.fill();
        }
      }
      requestAnimationFrame(paso);
    }
    requestAnimationFrame(paso);
  }

  const NOMBRES = { navidad: 'Navidad', sanvalentin: 'San Valentín', madres: 'Día de las Madres' };
  window.Adornos = { aplicar, particulas, nombre: t => NOMBRES[t] || '' };
})();
