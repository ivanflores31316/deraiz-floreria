# De Raíz Florería — sitio web

Catálogo para clientes + panel de administración. No necesita instalar paquetes, solo Node.js.

## Iniciar

```
node server.js
```

- Sitio para clientes: http://localhost:3000
- Panel de administración: http://localhost:3000/admin

Para otro puerto: `PORT=8080 node server.js` (en PowerShell: `$env:PORT=8080; node server.js`).

## Primer uso

1. Entra a `/admin`. La primera vez te pide crear la contraseña.
2. En **Página y contacto** escribe el número de WhatsApp con clave de país (México: 52 + 10 dígitos). Ahí llegan los pedidos.
3. Crea categorías y productos con sus fotos. Sube fotos a la **Galería** si quieres mostrar trabajos.
4. El interruptor **Temporada navideña** activa o quita la decoración navideña.

## Dónde se guarda todo

- `data/db.json`: textos, productos, categorías, galería y la contraseña (cifrada).
- `public/uploads/`: fotos subidas (se reducen a 1600 px automáticamente).

Respalda esas dos carpetas para no perder información.

## Cómo funciona la compra

El cliente agrega productos a "Mi pedido", escribe su nombre (y opcionalmente fecha de entrega, mensaje para la tarjeta y notas) y al enviar se abre WhatsApp con el pedido ya escrito, dirigido al número configurado.
