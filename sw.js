// Service worker: aplikacija deluje brez povezave.
// - Lupina aplikacije se predpomni ob namestitvi.
// - OCR in govorne knjižnice (vendor/) ter govorni model (models/, ~105 MB) se predpomnijo ob prvi uporabi.
// Ob spremembi datotek povečaj VERSION.
const VERSION = 'v13';
const SHELL_CACHE = `myfinance-shell-${VERSION}`;
const VENDOR_CACHE = 'myfinance-vendor-v2'; // tesseract 7 + transformers 4
// Govorni modeli: vsak v svojem predpomnilniku "myfinance-models-<mapa>-v1"
// (mora se ujemati z modelCacheName v js/local-speech.js).
const modelCacheFor = (pathname) => {
  const m = pathname.match(/\/models\/([^/]+)\//);
  return m ? `myfinance-models-${m[1]}-v1` : null;
};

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
  './js/stats.js',
  './js/charts.js',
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

// Glave za "cross-origin isolation": omogočijo SharedArrayBuffer in s tem večnitno
// prepoznavo govora (WASM niti). GitHub Pages teh glav ne pošilja, zato jih doda SW.
// Vsi viri aplikacije so z iste domene, zato require-corp ničesar ne blokira.
function isolate(res) {
  if (!res || res.status === 0 || res.type === 'opaque') return res;
  const headers = new Headers(res.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

self.addEventListener('install', (event) => {
  // cache: 'reload' – mimo HTTP predpomnilnika brskalnika (GitHub Pages ga hrani 10 min)
  event.waitUntil(caches.open(SHELL_CACHE)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== VENDOR_CACHE && !k.startsWith('myfinance-models-')).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // OCR/govorne knjižnice in govorni model: cache-first, ob prvi uporabi shrani
  const modelCache = modelCacheFor(url.pathname);
  if (url.pathname.includes('/vendor/') || modelCache) {
    event.respondWith((async () => {
      const cache = await caches.open(modelCache || VENDOR_CACHE);
      const hit = await cache.match(req.url);
      if (hit) return isolate(hit);
      const res = await fetch(req);
      if (res.ok) event.waitUntil(cache.put(req.url, res.clone()).catch(() => {}));
      return isolate(res);
    })());
    return;
  }

  // Lupina: najprej omrežje (sveže datoteke), ob napaki predpomnilnik
  event.respondWith((async () => {
    try {
      // no-cache: vedno preveri pri strežniku, ali je datoteka nova (sicer bi telefon do 10 min kazal staro različico)
      const res = await fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }));
      if (res.ok) (await caches.open(SHELL_CACHE)).put(req, res.clone());
      return isolate(res);
    } catch {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return isolate(hit);
      if (req.mode === 'navigate') return isolate(await caches.match('./index.html'));
      throw new Error('offline');
    }
  })());
});
