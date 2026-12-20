// Service worker: aplikacija deluje brez povezave.
// - Lupina aplikacije se predpomni ob namestitvi.
// - OCR in govorne knjižnice (vendor/) ter govorni model (models/, ~105 MB) se predpomnijo ob prvi uporabi.
// Ob spremembi datotek povečaj VERSION.
const VERSION = 'v4';
const SHELL_CACHE = `myfinance-shell-${VERSION}`;
const VENDOR_CACHE = 'myfinance-vendor-v2'; // tesseract 7 + transformers 4
// Mora se ujemati z MODEL_CACHE v js/local-speech.js
const MODEL_CACHE = 'myfinance-models-whisper-base-sl-v1';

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
  './js/numberwords.js',
  './js/recorder.js',
  './js/local-speech.js',
  './js/whisper-worker.js',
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
    await Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== VENDOR_CACHE && k !== MODEL_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // OCR/govorne knjižnice in govorni model: cache-first, ob prvi uporabi shrani
  const isModel = url.pathname.includes('/models/');
  if (url.pathname.includes('/vendor/') || isModel) {
    event.respondWith((async () => {
      const cache = await caches.open(isModel ? MODEL_CACHE : VENDOR_CACHE);
      const hit = await cache.match(req.url);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) event.waitUntil(cache.put(req.url, res.clone()).catch(() => {}));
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
