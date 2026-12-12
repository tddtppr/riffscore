// Offline support: cache the app shell, serve cache-first, refresh in the background.
const CACHE = 'riffscore-v6';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/chordpicker.js',
  'js/editor.js', 'js/transport.js', 'js/analysis.js', 'js/audio.js', 'js/dsp.js', 'js/follow.js', 'js/guitar.js', 'js/midi.js', 'js/musicxml.js',
  'js/render.js', 'js/sampler.js', 'js/score.js', 'js/storage.js', 'js/theory.js', 'js/transcribe.js', 'js/worker.js',
  'icons/icon.svg', 'icons/logo.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(e.request, { ignoreSearch: true });
      // Instrument samples never change: serve from cache without revalidating.
      if (cached && new URL(e.request.url).pathname.includes('/sounds/')) return cached;
      const network = fetch(e.request).then((res) => {
        if (res.ok) cache.put(e.request, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    }),
  );
});
