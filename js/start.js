/* KUHTIQ Belege – Installation & Start. Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
// ---------- Installation & Start ----------
let INSTALL = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); INSTALL = e; });
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { });
  // Neue App-Version angekommen → einmal neu laden, aber nie mitten in einer Eingabe (sonst beim nächsten Seitenwechsel)
  if (navigator.serviceWorker.controller) {
    let neu = false;
    const neuLaden = () => { const ae = document.activeElement, tippt = ae && ae.matches && ae.matches('input,textarea,select'); if ($('#modal').hidden && !tippt) location.reload(); else neu = true; };
    navigator.serviceWorker.addEventListener('controllerchange', neuLaden);
    window.addEventListener('hashchange', () => { if (neu) neuLaden(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => { }); });
  }
}

(async function start() {
  try { DB.data = await kvGet('data'); } catch { }
  DB.data = DB.data ? migrate(DB.data) : defaultData();
  if (!DB.data.savedAt) await kvSet('data', DB.data);
  try { SRV = (await kvGet('server')) || null; } catch { }
  const vm = location.hash.match(/^#verbinden=(.+)$/);
  if (vm) { history.replaceState(null, '', location.pathname + '#/uebersicht'); const c = codeLesen(decodeURIComponent(vm[1])); const anders = c && SRV && SRV.url && (SRV.url !== c.url || SRV.key !== c.key); if (c && anders && !confirm('Dieses Gerät ist schon mit einem Server verbunden.\n\nWirklich auf den Server aus diesem Link umstellen? Nur bestätigen, wenn du den Link selbst unter Einstellungen › Abgleich erzeugt hast – ein fremder Link könnte deine Daten zu einem anderen Konto schicken.')) toast('Verbindungslink nicht übernommen – bisherige Verbindung bleibt.'); else if (c) { SRV = c; await kvSet('server', c); await kvSet('syncBase', null); toast('Gerät verbunden – Daten werden abgeglichen …'); } else toast('Der Verbindungslink ist ungültig.', true); }
  try { await folderInit(); } catch (e) { toast('OneDrive-Ordner nicht lesbar: ' + e.message, true); }
  renderStorage(); route();
  renderSync(); gisLaden().catch(() => { });
  if (srvOk()) { syncNow(); einLaden(); }
})();
