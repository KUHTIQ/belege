// Offline-Fähigkeit und schneller Start: App-Dateien kommen sofort aus dem Zwischenspeicher.
// Version erhöhen, wenn sich Dateien ändern – dann lädt der neue Service Worker alle Dateien frisch und die App lädt sich einmal neu.
const CACHE = 'kuhtiq-belege-v42';
const FILES = ['./', 'index.html', 'styles.css', 'js/theme.js', 'js/kern.js', 'js/abgleich.js', 'js/ansicht.js', 'js/eingang.js', 'js/kontoabgleich.js', 'js/zahlen.js', 'js/datev.js', 'js/ausgang.js', 'js/ereignisse.js', 'js/sperre.js', 'js/start.js', 'server/server.gs', 'pdf.js', 'logo.jpg', 'logo-dunkel.png', 'icon-192.png', 'img/vexa-desktop.webp', 'img/vexa-mobile.webp', 'img/vexa-cockpit-background.webp', 'img/vexa-cockpit-background-mobile.webp', 'fonts/montserrat-latin-500-normal.woff2', 'fonts/montserrat-latin-600-normal.woff2', 'manifest.webmanifest', 'vendor/jspdf.umd.min.js', 'vendor/qrcode.min.js', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
// Zwischenspeicher zuerst (sofortiger Start), im Hintergrund wird die Datei aus dem Netz aufgefrischt.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (!e.request.url.startsWith(self.location.origin)) return;
  const netz = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; });
  e.respondWith(caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }).then(hit => {
    if (hit) { e.waitUntil(netz.catch(() => { })); return hit; }
    return netz.catch(() => caches.match('index.html'));
  }));
});
