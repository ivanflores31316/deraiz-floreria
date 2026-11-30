// Adornos navideños dibujados en línea, con el mismo trazo del logotipo.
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

  const root = document.documentElement.style;
  root.setProperty('--sello-claro', sello);
  root.setProperty('--guirnalda', guirnalda);
  root.setProperty('--rama', rama);
  root.setProperty('--ramita', ramita);

  // Nieve muy discreta
  window.iniciarNieve = function () {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.getElementById('nieve');
    if (!c) return;
    const ctx = c.getContext('2d');
    let w, h, copos = [];
    function medir() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = c.parentElement.clientWidth; h = c.parentElement.clientHeight;
      c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(70, w * h / 22000));
      copos = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, r: .8 + Math.random() * 2, v: .25 + Math.random() * .55, f: Math.random() * 6 }));
    }
    medir(); addEventListener('resize', medir);
    let activo = true;
    document.addEventListener('visibilitychange', () => { activo = !document.hidden; if (activo) requestAnimationFrame(paso); });
    function paso(t) {
      if (!activo) return;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (const p of copos) {
        p.y += p.v; p.x += Math.sin(t / 1800 + p.f) * .25;
        if (p.y > h + 4) { p.y = -4; p.x = Math.random() * w; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }
      requestAnimationFrame(paso);
    }
    requestAnimationFrame(paso);
  };
})();
