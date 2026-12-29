(function () {
  const $ = id => document.getElementById(id);
  const a = $('a');
  const reloj = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const texto = (id, v) => { $(id).textContent = v; $(id).hidden = !v; };
  let arrastrando = false;

  function pintar() {
    const d = Number.isFinite(a.duration) ? a.duration : 0;
    if (!arrastrando) $('avance').value = d ? Math.round(a.currentTime / d * 1000) : 0;
    $('avance').setAttribute('aria-valuetext', reloj(a.currentTime) + ' de ' + reloj(d));
    $('tiempo').textContent = reloj(a.paused && !a.currentTime ? d : a.currentTime);
    $('icono').setAttribute('d', a.paused ? 'M7 4l13 8-13 8z' : 'M6 4h4v16H6zM14 4h4v16h-4z');
    $('play').setAttribute('aria-label', a.paused ? 'Escuchar el audio' : 'Pausar el audio');
  }
  ['timeupdate', 'play', 'pause', 'loadedmetadata', 'durationchange'].forEach(e => a.addEventListener(e, pintar));
  a.addEventListener('ended', () => { a.currentTime = 0; pintar(); });
  a.addEventListener('error', () => { if (a.getAttribute('src')) { $('audio').hidden = true; $('falla').hidden = false; } });
  $('play').onclick = () => { if (a.paused) { quitarCancion(); a.play().catch(() => {}); } else a.pause(); };
  $('avance').oninput = () => { arrastrando = true; };
  $('avance').onchange = () => { if (Number.isFinite(a.duration)) a.currentTime = $('avance').value / 1000 * a.duration; arrastrando = false; };
  // La canción suena en el reproductor oficial, dentro de la página. Voz y canción nunca suenan juntas.
  function quitarCancion() {
    $('reproductor').replaceChildren(); $('reproductor').hidden = true; $('otro').hidden = true; $('tocar').hidden = false;
  }
  function ponerCancion(c) {
    a.pause();
    const f = document.createElement('iframe');
    f.src = c.inserto; f.title = 'Reproductor de ' + c.titulo;
    f.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    f.referrerPolicy = 'strict-origin'; // YouTube lo necesita; solo recibe el dominio, no el código
    $('reproductor').className = c.sitio === 'YouTube' ? 'video' : c.sitio === 'Spotify' ? 'barra barra--spotify' : 'barra';
    $('reproductor').replaceChildren(f); $('reproductor').hidden = false; $('otro').hidden = false; $('tocar').hidden = true;
    $('reproductor').scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // El ramo en vivo con la canción. La imagen de la cámara solo se ve en este teléfono: no se graba ni se envía.
  let camara = null, abriendo = false;
  function cerrarCamara() {
    if (camara) camara.getTracks().forEach(t => t.stop());
    camara = null; $('vivo').srcObject = null; $('camara').hidden = true;
    document.body.classList.remove('con-camara');
  }
  async function abrirCamara(x) {
    if (abriendo || camara) return;
    abriendo = true; $('fallaCamara').hidden = true;
    $('portada').hidden = true; $('mensaje').hidden = false;
    // La música arranca con el toque; si se espera al permiso, algunos teléfonos la bloquean
    if (x.cancion) { if (!$('reproductor').firstChild) ponerCancion(x.cancion); } else a.play().catch(() => {});
    try {
      camara = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      $('vivo').srcObject = camara; $('camara').hidden = false;
      document.body.classList.add('con-camara');
      $('vivo').play().catch(() => {});
      $('cerrarCamara').focus();
    } catch (e) {
      cerrarCamara();
      $('fallaCamara').textContent = e.name === 'NotAllowedError' ? 'Para ver tu ramo aquí, permite el uso de la cámara y vuelve a tocar el botón.' : 'No se pudo abrir la cámara en este teléfono.';
      $('fallaCamara').hidden = false; $('fallaCamara').scrollIntoView({ block: 'center' });
    } finally { abriendo = false; }
  }
  $('cerrarCamara').onclick = cerrarCamara;
  addEventListener('keydown', e => { if (e.key === 'Escape') cerrarCamara(); });
  addEventListener('pagehide', cerrarCamara);

  async function cargar() {
    const codigo = location.pathname.split('/')[2] || '';
    let x;
    try {
      const r = await fetch('/api/mensaje/' + encodeURIComponent(codigo));
      x = await r.json();
      if (!r.ok) throw new Error(x.error);
    } catch (e) {
      $('estado').textContent = e instanceof TypeError || e instanceof SyntaxError ? 'No hay conexión. Revisa tu internet y vuelve a abrir el enlace.' : e.message;
      return;
    }
    $('saludo').textContent = x.para + ', esto es para ti';
    $('para').textContent = 'Para ' + x.para;
    if (x.foto) { $('foto').src = x.foto; $('foto').hidden = false; }
    if (x.audio) { a.src = x.audio; $('audio').hidden = false; }
    if (x.cancion) {
      $('titulo').textContent = x.cancion.titulo; texto('artista', x.cancion.artista);
      $('fuera').href = x.cancion.url; $('fuera').textContent = 'Ábrela en ' + x.cancion.sitio;
      $('fuera').onclick = quitarCancion;
      $('tocar').onclick = () => ponerCancion(x.cancion);
      $('cancion').hidden = false;
    }
    texto('carta', x.texto); texto('firma', x.de);
    $('camPara').textContent = 'Para ' + x.para;
    if ((x.cancion || x.audio) && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      document.querySelectorAll('[data-camara]').forEach(b => { b.hidden = false; b.onclick = () => abrirCamara(x); });
    }
    $('estado').hidden = true; $('portada').hidden = false;
    $('abrir').onclick = () => {
      $('portada').hidden = true; $('mensaje').hidden = false; $('para').focus();
      if (x.audio) a.play().catch(() => {});
    };
  }
  cargar();
})();
