// Service worker: guarda la app en el celular para abrirla sin señal y la actualiza al publicar una versión nueva.
// IMPORTANTE: al cambiar cualquier archivo de la app, subir VERSION aquí y VERSION_APP en js/config.js.
const VERSION = 'reporte-obra-0.3.0';
const ARCHIVOS = [
  './', './index.html', './manifest.webmanifest', './css/estilos.css',
  './js/config.js', './js/util.js', './js/api.js', './js/db.js', './js/sesion.js', './js/datos.js', './js/app.js', './js/reporte.js', './js/formulario.js', './js/fotos.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (evento) => {
  // 'reload' evita copiar versiones viejas desde la caché del navegador.
  evento.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })))));
});

self.addEventListener('message', (evento) => {
  if (evento.data && evento.data.tipo === 'SALTAR_ESPERA') self.skipWaiting();
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    for (const nombre of await caches.keys()) {
      if (nombre.startsWith('reporte-obra-') && nombre !== VERSION) await caches.delete(nombre);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (evento) => {
  const req = evento.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return; // el servicio y Drive no pasan por aquí
  evento.respondWith((async () => {
    const guardado = await caches.match(req, { ignoreSearch: true });
    if (guardado) return guardado;
    try {
      return await fetch(req);
    } catch (e) {
      if (req.mode === 'navigate') {
        const inicio = await caches.match('./index.html');
        if (inicio) return inicio;
      }
      throw e;
    }
  })());
});
