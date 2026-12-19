/* KUHTIQ Operator – Abgleich Handy ↔ PC über den eigenen Server (Server-Code liegt in server/server.gs). Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
// ---------- Abgleich Handy <-> PC (eigener Server per Google Apps Script, ohne Anmeldung) ----------
let SRV = null;
const SYNC = { state: 'aus', last: null, err: '', busy: null, timer: null };
const srvOk = () => !!(SRV && SRV.url && SRV.key);
// Testmodus (ab 1.31.0, M-A03): nur auf diesem Gerät (?testmodus=1 bzw. ?testmodus=0, nie im Abgleich) UND nur ohne Server-Verbindung.
// Gefährliche Testfunktionen (Alle Belege löschen) gibt es nur hier – ein produktiv verbundenes Gerät kann sie nie auslösen.
function testmodus() { let an = false; try { const q = new URLSearchParams(location.search).get('testmodus'); if (q === '1' || q === '0') localStorage.setItem('kuhtiq-testmodus', q); an = localStorage.getItem('kuhtiq-testmodus') === '1'; } catch (e) { } return an && !srvOk(); }
const stripSaved = d => { const c = { ...d }; delete c.savedAt; return c; };
const stj = o => JSON.stringify(o);
function codeLesen(t) { t = String(t || '').trim(); const vl = t.match(/#verbinden=(.+)$/); if (vl) { try { t = decodeURIComponent(vl[1]).trim(); } catch { return null; } } const k = t.match(/^([A-Za-z0-9_-]{30,})\.([A-Za-z0-9]{20,})$/); if (k) return { url: 'https://script.google.com/macros/s/' + k[1] + '/exec', key: k[2] }; const m = t.match(/^(https:\/\/script\.google\.com\/[^\s#]+\/exec)#([A-Za-z0-9]{20,})$/); return m ? { url: m[1], key: m[2] } : null; }
const codeVon = c => c.url + '#' + c.key;
async function srv(cmd, data = {}, ziel = SRV, versuch = 0) {
  let r;
  try { r = await fetch(ziel.url, { method: 'POST', body: JSON.stringify({ ...data, cmd, key: ziel.key }) }); } catch (e) { throw new Error(navigator.onLine === false ? 'Keine Internetverbindung' : 'Server nicht erreichbar'); }
  let j; try { j = await r.json(); } catch { throw new Error('Server antwortet nicht richtig (Web-App für „Jeder“ freigegeben?)'); }
  // Ab 1.29.2: Server beschäftigt (Sperre belegt) → bis zu zweimal selbst wiederholen, statt die Änderung zu verlieren.
  if (!j.ok && j.beschaeftigt && versuch < 2) { await new Promise(res => setTimeout(res, 3000)); return srv(cmd, data, ziel, versuch + 1); }
  if (!j.ok && !j.konflikt) throw new Error(j.err || 'Unbekannter Serverfehler');
  return j;
}
function mergeList(base, loc, rem) {
  const B = new Map((base || []).map(x => [x.id, stj(x)])), R = new Map(rem.map(x => [x.id, x])), out = [], seen = new Set();
  for (const l of loc) {
    seen.add(l.id); const r = R.get(l.id), b = B.get(l.id);
    if (r) out.push(stj(r) !== b && stj(l) === b ? r : l);
    else if (b === undefined || stj(l) !== b) out.push(l);
  }
  for (const r of rem) if (!seen.has(r.id)) { const b = B.get(r.id); if (b === undefined || stj(r) !== b) out.push(r); }
  return out;
}
function mergeData(base, loc, rem) {
  const m = { ...loc };
  for (const k of ['kunden', 'artikel', 'belege']) m[k] = mergeList(base && base[k], loc[k] || [], rem[k] || []);
  const bs = (base && base.settings) || {}, ls = loc.settings || {}, rs = rem.settings || {};
  m.settings = { ...ls };
  for (const k of new Set([...Object.keys(ls), ...Object.keys(rs)])) if (k in rs && stj(rs[k]) !== stj(bs[k]) && stj(ls[k]) === stj(bs[k])) m.settings[k] = rs[k];
  m.settings.nummern = JSON.parse(stj(m.settings.nummern || {}));
  const z = (m.settings.nummern.zaehler ||= {});
  for (const s of [ls, rs]) for (const [a, c] of Object.entries((s.nummern && s.nummern.zaehler) || {})) { const cur = z[a]; if (!cur || c.jahr > cur.jahr || (c.jahr === cur.jahr && c.naechste > cur.naechste)) z[a] = { ...c }; }
  m.settings.kundennrNaechste = Math.max(num(ls.kundennrNaechste), num(rs.kundennrNaechste)) || ls.kundennrNaechste;
  return m;
}
function syncNow() {
  if (!srvOk()) { SYNC.state = 'aus'; renderSync(); return Promise.resolve(false); }
  if (SYNC.busy) return SYNC.busy;
  SYNC.busy = (async () => {
    try {
      SYNC.state = 'laeuft'; renderSync();
      // Ab 1.26.2: Gerätedaten beim Start nicht lesbar → erst nachlesen; klappt es nicht, nur die Server-Daten anzeigen (nichts löschen, nichts hochladen)
      await leseFehlerBeheben();
      if (DB.leseFehler) {
        const g = await srv('get', { pfad: [DATAFILE] });
        if (g.data) { DB.data = migrate(JSON.parse(g.data)); if (CUR) CUR = belegById(CUR.id) || CUR; route(); }
        SYNC.state = 'fehler'; SYNC.err = 'Gerätespeicher nicht lesbar – Server-Daten angezeigt, Änderungen werden nicht gespeichert. Bitte App neu öffnen.'; return false;
      }
      // Ab 1.31.0 (M-A03): Ein im Testmodus geleertes Gerät gleicht nie wieder ab – seine Testdaten/Nummern dürfen nie in die echten Daten gelangen.
      if (DB.data.testdaten) { SYNC.state = 'fehler'; SYNC.err = 'Auf diesem Gerät liegen Testdaten (Testmodus) – Abgleich gesperrt. Zum produktiven Arbeiten eine Sicherung importieren oder die App-Daten dieses Browsers löschen.'; return false; }
      let merged, loc, endVer;
      // Ab 1.29.2: Nichts geändert (hier und auf dem Server)? Dann nur die Versionsnummer fragen statt jede Minute alle Daten zu laden.
      const sv = await kvGet('syncVer');
      for (let versuch = 0; ; versuch++) {
        loc = JSON.parse(stj(DB.data));
        const base = await kvGet('syncBase');
        const unveraendert = versuch === 0 && typeof sv === 'number' && base && Date.now() - (SYNC.vollAm || 0) < 10 * 60000 && stj(stripSaved(loc)) === stj(stripSaved(base)); // spätestens alle 10 Min. doch alles laden
        const g = await srv('get', unveraendert ? { pfad: [DATAFILE], nurWennNeuer: sv } : { pfad: [DATAFILE] });
        if (!g.gleich) SYNC.vollAm = Date.now();
        if (g.gleich) { SYNC.state = 'ok'; SYNC.last = new Date(); SYNC.err = ''; kennzahlenMelden(); return true; }
        if (g.data) {
          const rem = JSON.parse(g.data);
          const re = num(rem.epoche), le = num(loc.epoche);
          merged = migrate(re > le ? rem : le > re ? loc : (!base && !loc.belege.length) ? rem : mergeData(base, loc, rem));
          if (stj(stripSaved(merged)) === stj(stripSaved(rem))) { endVer = g.ver; break; }
        } else merged = loc;
        merged.savedAt = new Date().toISOString();
        const p = await srv('put', { pfad: [DATAFILE], text: stj(merged), ver: g.ver });
        if (!p.konflikt) { endVer = p.ver; break; }
        if (versuch >= 3) throw new Error('Daten wurden gleichzeitig geändert, bitte erneut abgleichen');
      }
      await kvSet('syncBase', JSON.parse(stj(merged)));
      await kvSet('syncVer', typeof endVer === 'number' ? endVer : null);
      let nochmal = false;
      if (stj(stripSaved(DB.data)) !== stj(stripSaved(loc))) { merged = mergeData(loc, DB.data, merged); nochmal = true; }
      const changed = stj(stripSaved(merged)) !== stj(stripSaved(DB.data));
      DB.data = merged; await kvSet('data', DB.data);
      doppelteNummernWarnen();
      if (changed && FS.ok) { try { await folderWrite(); } catch { } }
      SYNC.state = 'ok'; SYNC.last = new Date(); SYNC.err = ''; kennzahlenMelden();
      if (nochmal) syncSoon();
      if (changed) { if (CUR) CUR = belegById(CUR.id) || CUR; const ae = document.activeElement; if (!(ae && ae.matches && ae.matches('input,textarea,select')) && $('#modal').hidden) route(); }
      return true;
    } catch (e) { SYNC.state = 'fehler'; SYNC.err = e.message; return false; }
    finally { SYNC.busy = null; renderSync(); }
  })();
  return SYNC.busy;
}
// Vergebene Nummer sofort zum Server schicken, damit das andere Gerät sie nicht noch einmal vergibt.
async function nummerSofortAbgleichen() { if (srvOk()) { clearTimeout(SYNC.timer); if (SYNC.busy) await SYNC.busy; await syncNow(); } }
function doppelteNummern() { const g = {}; for (const b of DB.data.belege) if (b.nummer) (g[b.nummer] ||= []).push(b); return Object.keys(g).filter(n => g[n].length > 1); }
function doppelteNummernWarnen() { const d = doppelteNummern(); if (d.length) toast('Achtung: Nummer doppelt vergeben (' + d.join(', ') + '). Bitte einen der Belege stornieren und Kai/Claude Bescheid geben.', true); }
function syncSoon() { clearTimeout(SYNC.timer); if (srvOk()) SYNC.timer = setTimeout(syncNow, 1500); }
function syncText() { return !srvOk() ? '☁ Abgleich einrichten' : SYNC.state === 'ok' ? '☁ Abgeglichen ' + SYNC.last.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : SYNC.state === 'laeuft' ? '☁ Gleicht ab …' : SYNC.state === 'fehler' ? '☁ Offline – erneut' : '☁ Abgleich …'; }
function renderSync() {
  document.querySelectorAll('.sync').forEach(el => { el.innerHTML = `<button class="syncbtn ${srvOk() ? SYNC.state : 'aus'}" data-act="sync" title="${esc(SYNC.err || 'Handy und PC abgleichen')}">${syncText()}</button>`; });
  if (srvOk()) document.querySelectorAll('[data-syncbanner]').forEach(e => e.remove());
}
async function srvPdf(b, blob) { await srv('pdf', { pfad: pdfPfad(b), b64: bytesB64(new Uint8Array(await blob.arrayBuffer())) }); return 'Google Drive › KUHTIQ Belege › ' + pdfPfad(b).join(' › '); }
async function pdfsNachDrive() {
  if (!srvOk()) return toast('Der Abgleich ist auf diesem Gerät noch nicht eingerichtet.', true);
  let n = 0; toast('PDFs werden in Google Drive abgelegt …');
  // Ab 1.31.0 (M-A02): fehlende PDFs nur als Original (aus OneDrive) oder aus dem eingefrorenen Stand mit passendem SHA-256 – nie neu aus aktuellen Einstellungen
  let fehlt = 0;
  for (const b of DB.data.belege.filter(x => x.nummer)) {
    try {
      if ((await srv('gibts', { pfad: pdfPfad(b) })).ja) continue;
      const p = await ausgestelltesPdf(b);
      if (p.quelle === 'rekonstruktion') { fehlt++; continue; }
      await srvPdf(b, p.blob); n++;
    } catch (e) { return toast('Fehler bei ' + pdfName(b) + ': ' + e.message, true); }
  }
  toast((n ? n + ' PDF(s) in Google Drive › KUHTIQ Belege abgelegt.' : 'Alle vorhandenen PDFs liegen schon in Google Drive.') + (fehlt ? ' ' + fehlt + ' ältere Belege ohne Original – „Ausgestellte PDFs prüfen“ zeigt sie.' : ''));
}
async function srvVerbinden(code) {
  const c = codeLesen(code);
  if (!c) return toast('Das ist kein gültiger Verbindungscode. Er sieht so aus: https://script.google.com/…/exec#Schlüssel', true);
  // Ab 1.28.1: erst prüfen, dann umstellen – bis dahin läuft kein Abgleich gegen den neuen Server.
  try { const j = await srv('ping', {}, c); if (!/@kuhtiq\.de$/i.test(String(j.konto || '')) && !confirm('Achtung: Dieser Server gehört zum Google-Konto „' + (j.konto || 'unbekannt') + '“, nicht zu @kuhtiq.de. Trotzdem verbinden?')) throw new Error('abgebrochen'); SRV = c; await srvSpeichern(c); toast('Verbunden mit Google Drive von ' + j.konto + '.'); route(); await syncNow(); }
  catch (e) { toast('Verbindung fehlgeschlagen: ' + e.message, true); }
}
// Verbindungslink (#verbinden=…). Ab 1.28.1: bei aktiver App-Sperre nur im Arbeitsspeicher merken (nie gespeichert, sofort aus der Adresse entfernt)
// und erst nach dem Entsperren verarbeiten – vorher ging er hinter der Sperre verloren.
let VERBINDEN_WARTET = null;
async function verbindenAusHash() {
  const vm = location.hash.match(/^#verbinden=(.+)$/); if (!vm) return;
  history.replaceState(null, '', location.pathname + '#/einstellungen');
  VERBINDEN_WARTET = vm[1];
  // Ab 1.33.0: iPhone/iPad – Link wurde im Browser geöffnet (z. B. per Kamera-Scan), nicht in der App auf dem Home-Bildschirm.
  // Beide haben getrennten Speicher → erst fragen, statt still im Browser zu verbinden. Link bleibt nur im Arbeitsspeicher.
  VERBINDEN_IM_BROWSER = iosImBrowser();
  if (VERBINDEN_IM_BROWSER) { toast('Link im Browser geöffnet, nicht in der KUHTIQ-App – bitte Hinweis lesen.', true); route(); return setTimeout(() => { const e = $('#vb-hinweis'); if (e) e.scrollIntoView({ block: 'center' }); }, 200); }
  if (typeof SPERRE !== 'undefined' && SPERRE.zu) { toast('Verbindungslink erkannt – bitte zuerst entsperren.'); return route(); }
  await verbindenWeiter();
}
// iPhone/iPad erkennen (iPadOS meldet sich als Mac mit Touch) und ob die App vom Home-Bildschirm läuft.
function istIOS() { try { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); } catch { return false; } }
function alsApp() { try { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; } catch { return false; } }
const iosImBrowser = () => istIOS() && !alsApp();
let VERBINDEN_IM_BROWSER = false;
const wartenderLink = () => VERBINDEN_WARTET ? location.origin + location.pathname + '#verbinden=' + VERBINDEN_WARTET : '';
async function verbindenWeiter() {
  if (!VERBINDEN_WARTET || VERBINDEN_IM_BROWSER || (typeof SPERRE !== 'undefined' && SPERRE.zu)) return;
  const roh = VERBINDEN_WARTET; VERBINDEN_WARTET = null;
  let c = null; try { c = codeLesen(decodeURIComponent(roh)); } catch { }
  if (!c) { toast('Der Verbindungslink ist ungültig.', true); return route(); }
  if (srvOk() && SRV.url === c.url && SRV.key === c.key) { toast('Dieses Gerät ist schon mit diesem Server verbunden.'); return route(); }
  if (srvOk() && !confirm('Dieses Gerät ist schon mit einem Server verbunden.\n\nWirklich auf den Server aus diesem Link umstellen? Nur bestätigen, wenn du den Link selbst unter Einstellungen › Abgleich erzeugt hast – ein fremder Link könnte deine Daten zu einem anderen Konto schicken.')) { toast('Verbindungslink nicht übernommen – bisherige Verbindung bleibt.'); return route(); }
  const altBase = await kvGet('syncBase').catch(() => null);
  await kvSet('syncBase', null); await kvSet('syncVer', null).catch(() => { });
  await srvVerbinden(codeVon(c));
  if (!srvOk() || SRV.url !== c.url || SRV.key !== c.key) await kvSet('syncBase', altBase).catch(() => { }); // abgebrochen/fehlgeschlagen → alter Stand bleibt
}
function neuerSchluessel() { const a = new Uint8Array(24); crypto.getRandomValues(a); return Array.from(a, x => 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 57]).join(''); }
async function serverCode() { let k = await kvGet('serverKeyNeu'); if (!k) { k = neuerSchluessel(); await kvSet('serverKeyNeu', k); } const r = await fetch('server/server.gs', { cache: 'no-cache' }); if (!r.ok) throw new Error('Server-Code nicht ladbar (' + r.status + ')'); return (await r.text()).replace('__KEY__', k); }
function geraeteLink() { const id = (SRV.url.match(/\/macros\/s\/([^/]+)\/exec$/) || [])[1]; return location.origin + location.pathname + '#verbinden=' + (id ? id + '.' + SRV.key : encodeURIComponent(codeVon(SRV))); }
function qrZeigen() {
  const el = $('#qr'); if (!el || !srvOk()) return;
  const mal = () => { el.innerHTML = ''; try { new QRCode(el, { text: geraeteLink(), width: 200, height: 200, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.L }); } catch (e) { el.textContent = 'QR-Code konnte nicht erzeugt werden – bitte den Link nutzen.'; } };
  if (window.QRCode) return mal();
  const sc = document.createElement('script'); sc.src = 'vendor/qrcode.min.js'; sc.onload = mal; document.head.appendChild(sc);
}
// Ab 1.27.0: „☁ Abgleich einrichten“ springt auch dann zum Feld, wenn man schon in den Einstellungen ist.
function srvFeldZeigen() { const f = $('#srvcode'); if (!f) return; f.scrollIntoView({ block: 'center', behavior: 'smooth' }); f.focus({ preventScroll: true }); }
function verbindenBrowserHtml() {
  if (!VERBINDEN_WARTET || !VERBINDEN_IM_BROWSER) return '';
  return `<div class="card" id="vb-hinweis" style="border:2px solid var(--warn-line)">
    <p style="margin-top:0"><b>Du hast den Verbindungslink im Browser geöffnet – nicht in der KUHTIQ-App.</b></p>
    <p>Auf dem iPhone haben Browser und die App auf dem Home-Bildschirm <b>getrennten Speicher</b>. Eine Verbindung hier gilt nicht für die App.</p>
    <ol style="padding-left:20px;line-height:1.6;margin:0 0 10px"><li>„Link kopieren“ tippen.</li><li>KUHTIQ über das Symbol auf dem Home-Bildschirm öffnen und entsperren.</li><li>Einstellungen › Abgleich › „Link aus Zwischenablage einfügen“.</li></ol>
    <button class="btn pri" data-act="vb-kopieren">Link kopieren</button> <button class="btn" data-act="vb-hier">Trotzdem hier im Browser verbinden</button> <button class="btn" data-act="vb-verwerfen">Verwerfen</button>
  </div>`;
}
function syncSettingsHtml() { return verbindenBrowserHtml() + syncSettingsHtmlGrund(); }
async function linkAusZwischenablage() {
  let t = '';
  try { t = await navigator.clipboard.readText(); } catch { const f = $('#srvcode'); if (f) f.focus(); return toast('Einfügen nicht erlaubt – bitte ins Feld tippen, lange drücken › „Einsetzen“, dann „Verbinden“.', true); }
  if (!codeLesen(t)) return toast('In der Zwischenablage ist kein Verbindungslink. Bitte am PC unter Einstellungen › Abgleich „Link kopieren“ nutzen.', true);
  return srvVerbinden(t);
}
function syncSettingsHtmlGrund() {
  if (srvOk()) return `<h2>Abgleich Handy ↔ PC</h2><div class="card">
    <p style="margin-top:0"><span class="dot ok"></span>Dieses Gerät gleicht automatisch über Ihr Google Drive ab (Ordner <b>KUHTIQ Belege</b>) – nach jeder Änderung, beim Öffnen und jede Minute. Keine Anmeldung nötig. Abgeschlossene PDFs landen dort ebenfalls, sortiert nach Belegart › Jahr.</p>
    <div class="sync" style="margin-bottom:10px"></div>
    <button class="btn pri" data-act="sync">Jetzt abgleichen</button> <button class="btn" data-act="pdf-drive">Alle PDFs in Google Drive ablegen</button>
    <h3 style="margin:18px 0 6px;font-size:15px">Weiteres Gerät verbinden</h3>
    <p class="small muted" style="margin-top:0">QR-Code mit der Handy-Kamera scannen – oder den Link auf dem anderen Gerät öffnen. Den Link nur an eigene Geräte geben.</p>
    <p class="small hinweis-ios" style="margin-top:0"><b>iPhone/iPad mit KUHTIQ auf dem Home-Bildschirm: nicht scannen.</b> Die Kamera öffnet den Link im Browser – die App auf dem Home-Bildschirm hat einen eigenen Speicher und bleibt dann unverbunden. Stattdessen: „Link kopieren“ › an dich selbst schicken › auf dem iPhone lange drücken › „Kopieren“ › in der App unter Einstellungen › Abgleich „Link aus Zwischenablage einfügen“. Nachricht danach löschen.</p>
    <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center"><div id="qr" style="background:#fff;padding:8px;border-radius:8px"></div>
    <div style="flex:1;min-width:220px"><input readonly value="${esc(geraeteLink())}" data-sel="1"><button class="btn" style="margin-top:8px" data-act="link-kopieren">Link kopieren</button>
    <button class="btn danger" style="margin-top:8px" data-act="srv-trennen">Dieses Gerät trennen</button></div></div>
  </div>`;
  return `<h2>Abgleich Handy ↔ PC</h2><div class="card">
    <p style="margin-top:0"><span class="dot"></span>Dieses Gerät gleicht noch nicht ab.</p>
    <p><b>Schon eingerichtet?</b> Verbindungscode hier einfügen (oder auf dem PC unter Einstellungen den QR-Code scannen – iPhone mit KUHTIQ auf dem Home-Bildschirm: nicht scannen, Link einfügen):</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="srvcode" placeholder="https://script.google.com/macros/s/…/exec#…" style="flex:1;min-width:220px"><button class="btn pri" data-act="srv-verbinden">Verbinden</button></div>
    <p style="margin:8px 0 0"><button class="btn" data-act="srv-einfuegen">Link aus Zwischenablage einfügen</button> <span class="small muted">– iPhone: Link vorher lange drücken › „Kopieren“.</span></p>
    <details style="margin-top:14px"><summary><b>Erstmalig einrichten (einmalig, ca. 5 Minuten am PC)</b></summary>
    <ol style="padding-left:20px;line-height:1.6">
      <li><a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com › Neues Projekt</a> öffnen (als ${esc(S().mail.absender || 'admin@kuhtiq.de')}).</li>
      <li>Den gesamten Text im Editor löschen und diesen Server-Code einfügen: <button class="btn sm" data-act="gs-kopieren">Server-Code kopieren</button></li>
      <li>Links bei „Dienste“ auf <b>+</b> › <b>Gmail API</b> › Hinzufügen (für Signatur und Absendername).</li>
      <li>Speichern, dann oben rechts <b>Bereitstellen › Neue Bereitstellung</b> › Typ <b>Web-App</b>: „Ausführen als: Ich“, „Zugriff: Jeder“ › Bereitstellen › Zugriff autorisieren.</li>
      <li>Die angezeigte <b>Web-App-URL</b> kopieren und hier einfügen: <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"><input id="srvurl" placeholder="https://script.google.com/macros/s/…/exec" style="flex:1;min-width:220px"><button class="btn pri" data-act="srv-url">Verbinden</button></div></li>
    </ol></details>
  </div>`;
}
setInterval(() => { if (document.visibilityState === 'visible' && srvOk()) syncNow(); }, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && srvOk()) syncNow(); });
window.addEventListener('online', () => { if (srvOk()) syncNow(); });

// Ab 1.31.0 (M-A02): Bestand prüfen – wo liegt das Original jedes ausgestellten Belegs? Fehlt es überall, wird der Beleg gekennzeichnet (b.pdfFehlt).
// Neu erzeugt wird nichts; eine Rekonstruktion entsteht nur auf Knopfdruck im Beleg (eigener Dateiname, ersetzt nie ein Original).
async function pdfBestandPruefen() {
  const l = DB.data.belege.filter(x => x.nummer), erg = { geprueft: 0, onedrive: 0, drive: 0, fehlt: [], abweichend: [] };
  for (const b of l) {
    erg.geprueft++;
    let lokal = false, drive = false;
    if (FS.ok) { try { const f = await readPath(pdfPfad(b)); lokal = true; const sha = b.ausgestellt && b.ausgestellt.pdf && b.ausgestellt.pdf.sha256; if (sha && (await sha256Hex(new Uint8Array(await f.arrayBuffer()))) !== sha) erg.abweichend.push(b.nummer); } catch { } }
    if (srvOk()) { try { drive = !!(await srv('gibts', { pfad: pdfPfad(b) })).ja; } catch { } }
    if (lokal) erg.onedrive++; if (drive) erg.drive++;
    if (!lokal && !drive && (FS.ok || srvOk())) { b.pdfFehlt = today(); erg.fehlt.push(b.nummer); } else if (lokal || drive) delete b.pdfFehlt;
  }
  await save();
  return erg;
}
