// Vila JK · Mapa imersivo — funcionamento offline (gerado por tools/site.mjs)
const CACHE = 'vilajk-149b54f5b8';
const FILES = ["./","./index.html","./manifest.webmanifest","./previa.jpg","./icones/icone-192.png","./icones/icone-512.png","./icones/icone-maskable-512.png","./icones/icone-180.png"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('vilajk-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  if (r.mode === 'navigate') {
    const rede = fetch(r).then((res) => {
      if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copia)); }
      return res;
    });
    const espera = new Promise((_, falha) => setTimeout(() => falha(new Error('lento')), 4000));
    e.respondWith(Promise.race([rede, espera])
      .catch(() => caches.match('./index.html').then((m) => m || caches.match('./')).then((m) => m || rede)));
    return;
  }
  e.respondWith(caches.match(r, { ignoreSearch: true }).then((m) => m || fetch(r)));
});
