// Offline-Fähigkeit: App-Dateien werden zwischengespeichert. Version erhöhen, wenn sich Dateien ändern.
const CACHE = 'kuhtiq-belege-v12';
const FILES = ['./', 'index.html', 'styles.css', 'js/kern.js', 'js/abgleich.js', 'js/eingang.js', 'js/kontoabgleich.js', 'js/zahlen.js', 'js/ausgang.js', 'js/ereignisse.js', 'js/start.js', 'server/server.gs', 'pdf.js', 'logo.jpg', 'logo-dunkel.png', 'icon-192.png', 'manifest.webmanifest', 'vendor/jspdf.umd.min.js', 'vendor/qrcode.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
// Netz zuerst (damit Updates sofort ankommen), bei fehlendem Internet aus dem Zwischenspeicher
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (!e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
