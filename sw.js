const prefix = 'ryadok8:' + self.registration.scope + ':';
const build = prefix + '8.6.15-r2';
const root = self.registration.scope;
const assets = ['index.html', 'vault.js', 'pdf.min.mjs', 'pdf.worker.min.mjs', 'app.js', 'conversion.js', 'storage.js', 'ui.js', 'jacquard.js','grid.js', 'scanner.js', 'jsQR.js', 'sync.js', 'transport.js', 'core.js', 'model.js', 'plan.js', 'tonight.js', 'import.js', 'voice.js', 'style.css', 'app.webmanifest', 'apple-touch-icon.png', 'icon.svg'].map(name => new URL(name, root).href);
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(build);
  await Promise.all(assets.map(async url => {
    const response = await fetch(url + '?release=8.6.15-r2', {cache:'no-store'});
    if (!response.ok) throw Error('Не загружен ' + url);
    await cache.put(url, response);
  }));
})()));
self.addEventListener('message', event => {
  if (event.data === 'activate-8.6.15') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== build) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  const key = url.href === root ? assets[0] : url.href;
  if (assets.includes(key)) event.respondWith(caches.open(build).then(async cache => (await cache.match(key)) || fetch(event.request)));
});

