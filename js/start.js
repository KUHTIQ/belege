/* KUHTIQ Operator – Installation & Start. Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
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
  // Ab 1.26.2: Daten und Verbindung nie überschreiben, nur weil das Lesen gerade scheiterte (iOS); Verbindung notfalls aus dem Spiegel.
  let gelesen = false, roh;
  try { roh = await kvGet('data'); gelesen = true; } catch { }
  DB.data = roh ? migrate(roh) : defaultData();
  if (gelesen && !roh) { try { await kvSet('data', DB.data); } catch { } }
  if (!gelesen) toast('Die Daten auf diesem Gerät konnten gerade nicht gelesen werden. Bitte die App schließen und neu öffnen – es wird nichts überschrieben.', true);
  DB.leseFehler = !gelesen;
  let srvGelesen = false;
  try { SRV = (await kvGet('server')) || null; srvGelesen = true; } catch { }
  const spiegel = srvSpiegelLesen();
  if (!SRV && spiegel) { SRV = spiegel; if (srvGelesen) { try { await kvSet('server', spiegel); } catch { } } KV_DIAG.ausSpiegel = true; }
  else if (SRV) srvSpiegeln(SRV);
  KV_DIAG.start = { zeit: new Date().toISOString(), daten: gelesen ? (roh ? 'gelesen' : 'leer (neu angelegt)') : 'Lesefehler', server: srvGelesen ? (KV_DIAG.ausSpiegel ? 'aus Spiegel wiederhergestellt' : SRV ? 'gelesen' : 'keine') : 'Lesefehler' + (SRV ? ' – aus Spiegel' : '') };
  startFertig();
  try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) KV_DIAG.persist = await navigator.storage.persist(); else KV_DIAG.persist = true; } catch { }
  const vm = location.hash.match(/^#verbinden=(.+)$/);
  if (vm) { history.replaceState(null, '', location.pathname + '#/uebersicht'); const c = codeLesen(decodeURIComponent(vm[1])); const anders = c && SRV && SRV.url && (SRV.url !== c.url || SRV.key !== c.key); if (c && anders && !confirm('Dieses Gerät ist schon mit einem Server verbunden.\n\nWirklich auf den Server aus diesem Link umstellen? Nur bestätigen, wenn du den Link selbst unter Einstellungen › Abgleich erzeugt hast – ein fremder Link könnte deine Daten zu einem anderen Konto schicken.')) toast('Verbindungslink nicht übernommen – bisherige Verbindung bleibt.'); else if (c) { SRV = c; await srvSpeichern(c); await kvSet('syncBase', null); toast('Gerät verbunden – Daten werden abgeglichen …'); } else toast('Der Verbindungslink ist ungültig.', true); }
  try { await folderInit(); } catch (e) { toast('OneDrive-Ordner nicht lesbar: ' + e.message, true); }
  renderStorage(); route();
  renderSync(); gisLaden().catch(() => { });
  if (srvOk()) { syncNow(); einLaden(); }
})();
