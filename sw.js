// Offline support. App files are fetched from the network first, so a new
// version shows up on the next load, and the cache is only used when offline.
// Instrument samples never change, so they're served straight from the cache.
const CACHE = 'riffscore-v43';
const SHELL = [
  './', 'index.html', 'privacy.html', 'stats.html', 'manifest.webmanifest', 'css/style.css',
  'js/config.js', 'js/diagnostics.js', 'js/feedback.js', 'js/backup.js', 'js/stats.js', 'js/progressions.js', 'js/backing.js', 'js/sound.js', 'js/tab.js', 'js/tunings.js', 'js/prefs.js', 'js/share.js', 'js/bars.js',
  'js/app.js', 'js/chordpicker.js',
  'js/editor.js', 'js/transport.js', 'js/analysis.js', 'js/audio.js', 'js/dsp.js', 'js/follow.js', 'js/guitar.js', 'js/midi.js', 'js/musicxml.js',
  'js/render.js', 'js/sampler.js', 'js/score.js', 'js/storage.js', 'js/theory.js', 'js/transcribe.js', 'js/tuner.js', 'js/worker.js',
  'js/mp3.js', 'js/splice.js', 'js/spice.js', 'js/slice.js', 'js/i18n.js', 'js/names.js', 'js/pagelang.js', 'js/mp3worker.js', 'vendor/lamejs/lame.min.js',
  'locales/de.json', 'locales/es.json', 'locales/fr.json', 'locales/it.json', 'locales/nl.json', 'locales/pl.json', 'locales/pt.json', 'locales/sv.json', 'locales/uk.json', 'locales/ja.json', 'locales/ko.json', 'locales/zh-Hans.json',
  'locales/pages/de.json', 'locales/pages/es.json', 'locales/pages/fr.json', 'locales/pages/it.json', 'locales/pages/nl.json', 'locales/pages/pl.json', 'locales/pages/pt.json', 'locales/pages/sv.json', 'locales/pages/uk.json', 'locales/pages/ja.json', 'locales/pages/ko.json', 'locales/pages/zh-Hans.json',
  'icons/icon.svg', 'icons/logo.svg', 'icons/logo-ink.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache so we store the fresh files.
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(e.request, { ignoreSearch: true });
      if (cached && url.pathname.includes('/sounds/')) return cached;
      // 'no-cache' revalidates with the server, so we never get a stale copy from
      // the browser's HTTP cache. (A navigation request can't be re-issued with
      // new options, so rebuild it from its URL.)
      const req = e.request.mode === 'navigate' ? new Request(url.href, { cache: 'no-cache' }) : new Request(e.request, { cache: 'no-cache' });
      const network = fetch(req).then((res) => {
        if (res.ok) { cache.put(e.request, res.clone()); return res; }
        return cached || res; // a server error page shouldn't replace a working offline copy
      });
      try {
        // On a very slow connection, fall back to the cached copy after 4 s.
        if (!cached) return await network;
        return await Promise.race([network, new Promise((resolve) => setTimeout(() => resolve(cached), 4000))]);
      } catch (err) {
        if (cached) return cached;
        if (e.request.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
        throw err;
      }
    }),
  );
});
