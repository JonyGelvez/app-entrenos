// Service worker: guarda la app en el celular para que funcione sin internet.
// Para publicar una versión nueva, sube VERSION (y APP_VERSION en js/app.js).
const VERSION = '1.5.0';
const CACHE = `mis-entrenos-${VERSION}`;

const ARCHIVOS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/db.js',
  './js/util.js',
  './js/ejercicios.js',
  './js/sesion.js',
  './js/sonido.js',
  './js/rutinas.js',
  './js/guiadas.js',
  './js/progreso.js',
  './js/exportar.js',
  './js/iconos.js',
  './js/unidades.js',
  './js/nativo.js',
  './js/recordatorios.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' evita que el navegador use copias viejas de su caché HTTP
  // (GitHub Pages las guarda 10 minutos) al instalar una versión nueva.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// La app pide activar la versión nueva cuando el usuario toca "Actualizar".
self.addEventListener('message', (e) => {
  if (e.data === 'activar') self.skipWaiting();
});

// Primero la copia guardada; si no está, la red.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;

  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((guardado) => {
      if (guardado) return guardado;
      return fetch(e.request).catch(() =>
        e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()
      );
    })
  );
});

// Tocar la notificación de "Entreno en curso" abre la app en el entreno.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const v of ventanas) {
      if (v.url.startsWith(self.registration.scope)) {
        await v.focus();
        return v.navigate(url).catch(() => {});
      }
    }
    return self.clients.openWindow(url);
  })());
});
