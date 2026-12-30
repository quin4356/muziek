// VERSION hoort bij de inhoud van de bestanden; `node test.mjs` controleert dat en toont de juiste waarde.
const VERSION = '88fedbfa0d';
const FILES = ['./', 'style.css', 'manifest.webmanifest', 'icon.png', 'js/app.js', 'js/ui.js', 'js/library.js', 'js/logic.js', 'js/player.js', 'js/sources.js', 'js/tags.js'];
const CACHE = `mijn-muziek-${VERSION}`;

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
));

// Een nieuwe versie wordt pas actief als de app volledig gesloten is geweest, zodat oude en nieuwe bestanden nooit mengen.
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('mijn-muziek') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit ?? fetch(e.request)));
});
