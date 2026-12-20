// Service worker: aplikacija deluje brez povezave.
// - Lupina aplikacije se predpomni ob namestitvi.
// - OCR datoteke (vendor/) se predpomnijo ob prvi uporabi (so velike, ~5 MB).
// Ob spremembi datotek povečaj VERSION.
const VERSION = 'v1';
const SHELL_CACHE = `myfinance-shell-${VERSION}`;
const VENDOR_CACHE = 'myfinance-vendor-tesseract7';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/format.js',
  './js/categories.js',
  './js/merchants.js',
  './js/parser.js',
  './js/receipt.js',
  './js/db.js',
  './js/store.js',
  './js/speech.js',
  './js/ocr.js',
  './icons/icon.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== VENDOR_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // OCR knjižnica: cache-first, ob prvi uporabi shrani
  if (url.pathname.includes('/vendor/')) {
    event.respondWith((async () => {
      const cache = await caches.open(VENDOR_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  // Lupina: najprej omrežje (sveže datoteke), ob napaki predpomnilnik
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(SHELL_CACHE)).put(req, res.clone());
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('./index.html');
      throw new Error('offline');
    }
  })());
});
