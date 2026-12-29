// Aviso de privacidad y Términos y condiciones, armados con los datos del panel
(async function () {
  const $ = s => document.querySelector(s);
  const main = $('#contenido');
  const d = await fetch('/api/legal').then(r => r.json()).catch(() => ({}));
  const esPrivacidad = location.pathname.startsWith('/privacidad');

  const nombre = d.nombre || 'De Raíz Florería';
  $('#pieNombre').textContent = nombre;
  $('#anio').textContent = new Date().getFullYear();

  // Un dato que el negocio aún no ha capturado se muestra marcado
  const dato = (v, falta) => {
    if (v) return document.createTextNode(v);
    const s = document.createElement('span'); s.className = 'pendiente'; s.textContent = falta; return s;
  };
  const p = (...partes) => { const e = document.createElement('p'); partes.forEach(x => e.append(x)); main.append(e); };
  const h2 = t => { const e = document.createElement('h2'); e.textContent = t; main.append(e); };
  const ul = items => {
    const e = document.createElement('ul');
    items.forEach(it => { const li = document.createElement('li'); [].concat(it).forEach(x => li.append(x)); e.append(li); });
    main.append(e);
  };
  const tel = d.whatsapp ? d.whatsapp.slice(-10).replace(/(\d{2})(\d{4})(\d{4})/, '$1 $2 $3') : '';
  const RESP = () => dato(d.responsable, '[nombre o razón social del responsable, pendiente]');
  const DOM = () => dato(d.domicilioLegal, '[domicilio, pendiente]');
  const MAIL = () => dato(d.correoLegal, '[correo de contacto, pendiente]');

  if (d.legalActualizado) {
    const [a, m, dd] = d.legalActualizado.split('-');
    $('#fecha').textContent = 'Última actualización: ' + `${dd}/${m}/${a}`;
  }

  if (esPrivacidad) {
    document.title = 'Aviso de privacidad · ' + nombre;
    $('#titulo').textContent = 'Aviso de privacidad';

    h2('Responsable de tus datos');
    p(RESP(), `, con nombre comercial ${nombre} y domicilio en `, DOM(),
      ', es responsable del tratamiento de tus datos personales, conforme a la Ley Federal de Protección de Datos Personales en Posesión de los Particulares. Para cualquier asunto relacionado con tus datos escríbenos a ', MAIL(), '.');

    h2('Qué datos recabamos');
    p('Si creas una tarjeta de lealtad:');
    ul(['Nombre.', 'Número de teléfono.',
      'Contraseña, que se guarda cifrada: nadie, ni siquiera nosotros, puede verla.',
      'Registro de sellos y premios canjeados, y la fecha en que aceptaste este aviso.',
      'Si lo aceptas, tu permiso para recibir promociones y la fecha en que lo diste o lo retiraste.',
      'Si activas los avisos en tu teléfono, un identificador técnico que nos da tu navegador para enviarte notificaciones. No incluye tu número ni tu ubicación.']);
    p('Si agendas una fecha especial guardamos: tu nombre y tu WhatsApp; el nombre de quien recibe; la fecha, el horario y la dirección de entrega; el mensaje para la tarjeta y tus notas; y el registro del anticipo y del estado de tu pedido. Si nos compartes los datos de otra persona, lo haces solo para que le entreguemos el regalo; solo los usamos para eso. Estos datos se borran automáticamente seis meses después de la fecha agendada.');
    p('Cuando envías un pedido guardamos, para prepararlo y darle seguimiento: tu nombre y tu WhatsApp; los productos que pediste; la forma, la dirección y la fecha de entrega; el mensaje para la tarjeta y tus notas; y el estado de tu pedido. Estos datos se borran automáticamente seis meses después de hacer el pedido.');
    p('Si pides un ramo personalizado, también guardamos las fotos de referencia que subes, tu descripción, los colores, el presupuesto y la ocasión. Sube solo fotos de arreglos o de referencias; no subas fotos de personas ni con datos personales. Las fotos se borran junto con tu pedido.');
    p('Tu pedido tiene un enlace de seguimiento privado. Quien tenga ese enlace puede ver el estado, los productos y, en su caso, las fotos de referencia, pero no tu teléfono ni tu dirección. Lo que compartas por WhatsApp se rige además por las políticas de ese servicio.');
    p('Si tu ramo lleva un mensaje con código, guardamos lo que nos mandas para él: los nombres, la carta, el audio, la foto y el enlace de la canción. Quien tenga el código o su enlace puede abrirlo. No se borra solo, para que el recuerdo siga funcionando; puedes pedirnos que lo cambiemos o lo eliminemos cuando quieras. La canción suena con el reproductor de YouTube, Spotify o Apple Music, que se carga solo al tocarla y se rige por las políticas de ese servicio. Si abres la cámara para ver tu ramo con música, la imagen se queda en tu teléfono: no la grabamos ni la recibimos.');
    p('No recabamos datos personales sensibles ni datos financieros o bancarios. Este sitio no cobra ni procesa pagos.');

    h2('Para qué los usamos');
    ul(['Crear y administrar tu tarjeta de lealtad.',
      'Identificarte en tienda para registrar tus sellos y entregarte tus premios.',
      'Preparar y entregar tus pedidos, mostrarte su estado en la página de seguimiento y atender tus dudas y aclaraciones.',
      'Preparar y entregar los ramos de las fechas que agendes, y llevar el control de su anticipo.',
      'Comunicarnos contigo sobre tu tarjeta cuando sea necesario.',
      'Si activas los avisos, notificarte cuando recibas un sello o completes tu tarjeta.']);
    h2('Finalidad opcional: promociones');
    p('Solo si lo aceptas por separado, te enviaremos promociones y novedades de la florería como avisos en tu teléfono. Esta finalidad no es necesaria para tener tu tarjeta. Puedes negarte desde el principio o retirar tu permiso cuando quieras desmarcando la casilla «Quiero recibir promociones» en tu tarjeta, desactivando las notificaciones en tu teléfono o escribiéndonos a ', MAIL(), '.');
    p('No vendemos tus datos ni los compartimos con fines comerciales.');

    h2('Con quién los compartimos');
    p('No transferimos tus datos a terceros. Para que el sitio funcione utilizamos proveedores de alojamiento y de base de datos que los tratan únicamente por nuestra cuenta y bajo nuestras instrucciones; sus servidores pueden ubicarse fuera de México. Solo compartiríamos tus datos con una autoridad cuando una ley o una orden judicial nos lo exija.');

    h2('Tus derechos');
    p('Puedes acceder a tus datos, corregirlos, pedir que los eliminemos u oponerte a su uso (derechos ARCO), así como revocar tu consentimiento. Envía tu solicitud a ', MAIL(),
      ' indicando tu nombre, el teléfono con el que te registraste y lo que solicitas. Te responderemos en los plazos que establece la ley.');
    p('También puedes borrar tu cuenta tú mismo en cualquier momento desde la página de la tarjeta de lealtad, con la opción «Eliminar mi cuenta». Tus datos se eliminan de inmediato.');

    h2('Almacenamiento en tu navegador');
    p('Este sitio usa el almacenamiento local de tu navegador solo para guardar tu carrito, recordar los folios de los pedidos que hiciste desde ese teléfono, mantener abierta la sesión de tu tarjeta y recordar que ya viste el aviso sobre datos. No usamos cookies de publicidad, de rastreo ni herramientas de analítica.');

    h2('Cambios a este aviso');
    p('Cualquier cambio a este aviso se publicará en esta misma página, con su fecha de actualización.');
  } else {
    document.title = 'Términos y condiciones · ' + nombre;
    $('#titulo').textContent = 'Términos y condiciones';
    const l = d.lealtad || {};

    h2('Aceptación');
    p(`Al usar este sitio, hacer un pedido o crear una tarjeta de lealtad aceptas estos términos. Si no estás de acuerdo con ellos, te pedimos no utilizar el sitio.`);

    h2('Catálogo y precios');
    ul(['Los precios están en pesos mexicanos (MXN).',
      'Los productos están sujetos a disponibilidad.',
      'Las fotografías son ilustrativas. Por tratarse de flores naturales, el tono, el tamaño o la variedad pueden cambiar según la temporada; si hace falta sustituir alguna flor, te lo avisaremos antes de entregar tu pedido.',
      'Los productos marcados como «Precio a consultar» se cotizan por WhatsApp.']);

    h2('Tamaños y extras');
    p('Algunos arreglos se ofrecen en distintos tamaños, cada uno con su precio. Los extras (por ejemplo globos, chocolates o peluches) están sujetos a disponibilidad; si alguno se agota, te ofreceremos una opción similar o te lo descontaremos antes de confirmar tu pedido.');

    h2('Envíos y entregas');
    p('El costo de envío depende de la zona de entrega y se suma al total estimado de tu pedido. Los horarios y la anticipación mínima se indican en la sección de envíos del sitio. La fecha y la hora de entrega quedan confirmadas cuando te las confirmamos por WhatsApp. Si nadie puede recibir el pedido en la dirección indicada, nos pondremos en contacto contigo para acordar una nueva entrega.');

    const ag = d.agenda || {};
    h2('Fechas agendadas y anticipos');
    p(`Puedes apartar un ramo para una fecha especial${ag.anticipo ? ` dejando un anticipo del ${ag.anticipo}% del total estimado` : ''}. Tu fecha queda apartada cuando te confirmamos por WhatsApp que recibimos el anticipo; el saldo se paga el día de la entrega o al recoger. Si eliges un diseño especial o algo con precio a consultar, primero te cotizamos el total.`);
    p(ag.politica || 'Las condiciones de cancelación y de devolución del anticipo te las confirmamos por WhatsApp al apartar tu fecha.');

    h2('Pedidos');
    p('Los pedidos se solicitan por WhatsApp. Tu pedido queda confirmado solo cuando te lo confirmamos por ese medio, junto con el precio final, el costo de envío si aplica, la forma de pago y la fecha y hora de entrega. Enviar un pedido desde este sitio no genera ningún cargo. Cada pedido recibe un folio y un enlace para que veas su estado.');

    h2('Tarjeta de lealtad');
    ul(['La tarjeta es personal e intransferible.',
      'Los sellos solo los registra el personal de la tienda, escaneando el código de tu tarjeta.',
      l.activo && l.premio ? `Al completar ${l.meta} sellos puedes canjear: ${l.premio}.` : 'El número de sellos y el premio vigentes se muestran en la página de la tarjeta.',
      'Los sellos y los premios no tienen valor en dinero y no se pueden cambiar por efectivo.',
      'Podemos cancelar una tarjeta si detectamos un uso indebido.',
      'Podemos modificar o terminar el programa avisando en este sitio; los premios ya completados se respetarán.']);
    if (l.condiciones) p(l.condiciones);

    h2('Propiedad intelectual');
    p(`El nombre, el logotipo, las fotografías y los textos de este sitio pertenecen a ${nombre}. No pueden usarse sin autorización.`);

    h2('Tus derechos como consumidor');
    p('Nada de lo anterior limita los derechos que te otorga la Ley Federal de Protección al Consumidor. Si tienes una queja o aclaración, escríbenos a ', MAIL(),
      tel ? ` o por WhatsApp al ${tel}` : '', '. También puedes acudir a la Procuraduría Federal del Consumidor (PROFECO).');

    h2('Responsable y contacto');
    p(RESP(), ', ', DOM(), '. Correo: ', MAIL(), '.');

    h2('Legislación aplicable');
    p('Estos términos se rigen por las leyes de los Estados Unidos Mexicanos.');
  }
})();
