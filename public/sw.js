// CredTrack service worker: keeps the app's own files on the phone so it opens without downloading them again.
// Only files from this site are handled. Data from Supabase (another site) always comes from the network.
// The build (scripts/build-web.js) fills in VERSION and FILES. A new deploy changes them, so the phone
// fetches the new files in the background and uses them from the next launch.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = 'credtrack-' + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Keep the version just before this one too: a page that is still open may need its files.
    const names = (await caches.keys()).filter((n) => n.startsWith('credtrack-') && n !== CACHE).sort();
    for (const name of names.slice(0, -1)) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Opening the app (any screen address): the saved page, at once. The network is used only if it is missing.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cached = await caches.match('/index.html');
      if (cached) return cached;
      return fetch(req);
    })());
    return;
  }

  // Code, fonts, icons: saved copy first, otherwise download it and keep it.
  if (url.pathname.startsWith('/_expo/') || url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith((async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    })());
  }
});
