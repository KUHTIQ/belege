// Offline-Fähigkeit: App-Dateien werden zwischengespeichert. Version erhöhen, wenn sich Dateien ändern.
const CACHE = 'kuhtiq-belege-v4';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'pdf.js', 'logo.jpg', 'icon-192.png', 'manifest.webmanifest', 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
// Netz zuerst (damit Updates sofort ankommen), bei fehlendem Internet aus dem Zwischenspeicher
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (!e.request.url.startsWith(self.location.origin) && !e.request.url.includes('cdn.jsdelivr.net')) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
