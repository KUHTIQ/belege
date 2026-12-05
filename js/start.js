/* KUHTIQ Belege – Installation & Start. Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
// ---------- Installation & Start ----------
let INSTALL = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); INSTALL = e; });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });

(async function start() {
  try { DB.data = await kvGet('data'); } catch { }
  DB.data = DB.data ? migrate(DB.data) : defaultData();
  if (!DB.data.savedAt) await kvSet('data', DB.data);
  try { SRV = (await kvGet('server')) || null; } catch { }
  const vm = location.hash.match(/^#verbinden=(.+)$/);
  if (vm) { history.replaceState(null, '', location.pathname + '#/uebersicht'); const c = codeLesen(decodeURIComponent(vm[1])); if (c) { SRV = c; await kvSet('server', c); await kvSet('syncBase', null); toast('Gerät verbunden – Daten werden abgeglichen …'); } else toast('Der Verbindungslink ist ungültig.', true); }
  try { await folderInit(); } catch (e) { toast('OneDrive-Ordner nicht lesbar: ' + e.message, true); }
  renderStorage(); route();
  renderSync(); gisLaden().catch(() => { });
  if (srvOk()) { syncNow(); einLaden(); }
})();
