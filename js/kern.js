/* KUHTIQ Operator – Angebote, Aufträge, Rechnungen. Alle Daten bleiben auf diesem Gerät bzw. im gewählten OneDrive-Ordner. */
/* KUHTIQ Operator – Kern: Hilfen, Datenmodell, Speicher, Rechnen, Kunden, Nummern, Belege, Router, Modal, Combo-Suche. Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
const APPVERSION = '1.34.1';
const DATAFILE = 'kuhtiq-daten.json';

// ---------- Hilfen ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Sicherheit (1.25.8): CSV-Zelle gegen Formel-Einschleusung (Excel/LibreOffice), sichere Dateiart für Vorschauen, IBAN-Prüfung
const csvZelle = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t) && !/^-?\d[\d.,]*$/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
const sicherTyp = (typ, name) => { const t = String(typ || '').toLowerCase(), n = String(name || '').toLowerCase(); if (/^application\/pdf\b/.test(t) || (!t && /\.pdf$/.test(n))) return 'application/pdf'; const m = t.match(/^image\/(png|jpeg|jpg|gif|webp|heic|heif)\b/); if (m) return 'image/' + (m[1] === 'jpg' ? 'jpeg' : m[1]); if (/^(application|text)\/xml\b/.test(t) || (!t && /\.xml$/.test(n))) return 'application/xml'; return 'application/octet-stream'; };
const ibanOk = v => { const s = String(v || '').replace(/\s/g, '').toUpperCase(); if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false; const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55); let m = 0; for (const ch of r) m = (m * 10 + +ch) % 97; return m === 1; };
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const num = v => { if (typeof v === 'number') return isFinite(v) ? v : 0; let s = String(v ?? '').trim().replace(/[\s€%]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); /* ab 1.29.1: „1.250“ = 1250 */ const n = parseFloat(s); return isFinite(n) ? n : 0; };
const fmt = (n, max = 2) => num(n).toLocaleString('de-DE', { minimumFractionDigits: Math.min(2, max), maximumFractionDigits: max });
const eur = n => KPDF.money(num(n));
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const dde = KPDF.dde;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const norm = s => String(s ?? '').toLowerCase();
const ART = { angebot: 'Angebot', auftrag: 'Auftrag', rechnung: 'Rechnung', storno: 'Stornorechnung', spende: 'Sachspende' };
const ARTPL = { angebot: 'Angebote', auftrag: 'Aufträge', rechnung: 'Rechnungen', spende: 'Sachspenden' };
const PREFIX = { angebot: 'AN-', auftrag: 'AB-', rechnung: '', storno: 'ST-' };
const STATUS = { entwurf: 'Entwurf', offen: 'Offen', angenommen: 'Angenommen', abgelehnt: 'Abgelehnt', abgerechnet: 'Abgerechnet', bezahlt: 'Bezahlt', storniert: 'Storniert', teilbezahlt: 'Teilbezahlt', ueberfaellig: 'Überfällig' };

const EINHEITEN = ['Stk.', 'pauschal', 'Std.', 'm', 'lfm', 'm²', 'm³', 'km', 'Paar', 'Satz', 'Set', 'Paket', 'Karton', 'Palette', 'Rolle', 'Flasche'];
const unitOptions = cur => (cur && !EINHEITEN.includes(cur) ? [cur, ...EINHEITEN] : EINHEITEN).map(u => `<option ${u === (cur || 'Stk.') ? 'selected' : ''}>${esc(u)}</option>`).join('');
const ZAHLUNG = {
  sofort: { label: 'Sofort fällig, ohne Abzug' },
  t7: { label: '7 Tage netto', tage: 7 },
  t14: { label: '14 Tage netto', tage: 14 },
  t30: { label: '30 Tage netto', tage: 30 },
  sk14: { label: '14 Tage netto, 7 Tage 2 % Skonto', tage: 14, skTage: 7, sk: 2 },
  sk30: { label: '30 Tage netto, 10 Tage 2 % Skonto', tage: 30, skTage: 10, sk: 2 },
  anz50: { label: '50 % Vorkasse, 50 % nach Lieferung', anz: 50 },
  vorkasse: { label: 'Vorkasse' },
  bar: { label: 'Barzahlung bei Übergabe' },
  bezahlt: { label: 'Bereits bezahlt' },
  keine: { label: '(keine Angabe)' }
};
const zahlungOptions = cur => Object.entries(ZAHLUNG).map(([k, z]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(z.label)}</option>`).join('');
function zahlungText(b, c) {
  const z = ZAHLUNG[b.zahlung]; if (!z || b.zahlung === 'keine' || b.art === 'storno') return '';
  const re = b.art === 'rechnung', P = 'Zahlungsbedingungen: ';
  if (b.zahlung === 'sofort') return P + 'Sofort fällig, ohne Abzug.';
  if (b.zahlung === 'vorkasse') return P + 'Vorkasse. Die Lieferung erfolgt nach Zahlungseingang.';
  if (z.anz) { c = c || calc(b); const a = r2(c.brutto * z.anz / 100); return P + `${z.anz} % Vorkasse (${eur(a)}) sofort fällig, Restzahlung ${100 - z.anz} % (${eur(r2(c.brutto - a))}) nach Lieferung.`; }
  if (b.zahlung === 'bar') return P + 'Barzahlung bei Übergabe.';
  if (b.zahlung === 'bezahlt') return re ? 'Der Rechnungsbetrag wurde bereits dankend erhalten.' : '';
  let s = P + `Zahlbar innerhalb von ${z.tage} Tagen ohne Abzug` + (re ? `, spätestens bis ${dde(addDays(b.datum, z.tage))}.` : ' nach Rechnungsstellung.');
  if (z.sk) {
    if (re) { c = c || calc(b); const sk = r2(c.brutto * z.sk / 100); s += ` Bei Zahlung bis ${dde(addDays(b.datum, z.skTage))} gewähren wir ${z.sk} % Skonto (${eur(sk)}), Zahlbetrag dann ${eur(r2(c.brutto - sk))}.`; }
    else s += ` Bei Zahlung innerhalb von ${z.skTage} Tagen ${z.sk} % Skonto.`;
  }
  return s;
}
const zeigeBank = b => b.art === 'rechnung' && !['bar', 'bezahlt'].includes(b.zahlung);

function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, err ? 6000 : 2600); }

// ---------- Datenmodell ----------
function defaultData() {
  return {
    version: 1, savedAt: null,
    settings: {
      firma: {
        name: 'KUHTIQ GmbH', strasse: 'Im Anger 10', plzOrt: '65529 Waldems', gf: 'Kai Humm',
        registergericht: 'Amtsgericht Wiesbaden', hrb: 'HRB34493', ustid: 'DE363 569 255', steuernr: '',
        bank: 'Kreissparkasse Limburg', iban: 'DE54 5115 0018 0090 9780 24', bic: '', kontoinhaber: 'Kai Uwe Humm'
      },
      nummern: { praefix: { angebot: 'AN', auftrag: 'AB', rechnung: 'RE', spende: 'SP' }, stellen: 4, startNeuesJahr: 1, zaehler: { angebot: { jahr: 2026, naechste: 1 }, auftrag: { jahr: 2026, naechste: 1 }, rechnung: { jahr: 2026, naechste: 1 }, spende: { jahr: 2026, naechste: 1 } } },
      texte: {
        rabattBezeichnung: 'Sonderrabatt', angebotGueltigTage: 14,
        angebot: '',
        auftrag: 'Vielen Dank für Ihren Auftrag, den wir hiermit bestätigen.\nLieferzeit: 1 bis 3 Tage nach Zahlungseingang',
        rechnung: 'Lieferzeit: 1 bis 3 Tage nach Zahlungseingang\nDer Versand der Ware erfolgt nach Zahlungseingang.', zahlungStandard: 'sofort',
        spende: 'Die oben aufgeführten Gegenstände wurden unentgeltlich als Sachspende zur Förderung des Feuerwehrwesens und des Ehrenamts übergeben. Eine Gegenleistung wurde nicht vereinbart.\nDer angegebene Wert entspricht dem Einkaufspreis zum Zeitpunkt der Übergabe.\nWir bitten um Ausstellung einer Zuwendungsbestätigung (Sachzuwendung) nach amtlichem Muster.',
        steuerhinweis: 'Steuerfreie innergemeinschaftliche Lieferung gem. § 4 Nr. 1b UStG.'
      },
      kundennrNaechste: 1001,
      mail: { absender: 'admin@kuhtiq.de', von: 'vertrieb@kuhtiq.de', clientId: '', signatur: 'KUHTIQ GmbH · Im Anger 10 · 65529 Waldems\nGeschäftsführer: Kai Humm · Amtsgericht Wiesbaden · HRB34493 · USt-IdNr. DE363 569 255', vorlagen: [
        { id: 'v1', name: 'Angebot', art: 'angebot', betreff: 'Ihr Angebot {nummer} von der {firma}', text: '{anrede}\n\nvielen Dank für Ihre Anfrage. Anbei erhalten Sie unser Angebot {nummer} vom {datum} über {betrag} (brutto). Das Angebot ist gültig bis {gueltig}.\n\nFür Rückfragen stehe ich Ihnen gerne zur Verfügung. Wir freuen uns auf Ihren Auftrag.' },
        { id: 'v2', name: 'Angebot nachfassen', art: 'angebot', betreff: 'Nachfrage zu unserem Angebot {nummer}', text: '{anrede}\n\nvor einigen Tagen haben wir Ihnen unser Angebot {nummer} über {betrag} gesendet. Haben Sie noch Fragen dazu? Das Angebot gilt noch bis {gueltig}. Zur Sicherheit finden Sie es noch einmal im Anhang.' },
        { id: 'v3', name: 'Auftragsbestätigung', art: 'auftrag', betreff: 'Auftragsbestätigung {nummer}', text: '{anrede}\n\nvielen Dank für Ihren Auftrag. Anbei erhalten Sie unsere Auftragsbestätigung {nummer} vom {datum} über {betrag}. Bitte prüfen Sie die Angaben und melden Sie sich, falls etwas nicht stimmt.' },
        { id: 'v4', name: 'Rechnung', art: 'rechnung', betreff: 'Rechnung {nummer} von der {firma}', text: '{anrede}\n\nanbei erhalten Sie unsere Rechnung {nummer} vom {datum} über {betrag}.\nBitte überweisen Sie den Betrag bis {faellig} unter Angabe der Rechnungsnummer {nummer}.\n\nVielen Dank für Ihren Auftrag.' },
        { id: 'v5', name: 'Rechnung mit 50 % Anzahlung', art: 'rechnung', betreff: 'Rechnung {nummer}: Anzahlung', text: '{anrede}\n\nanbei erhalten Sie unsere Rechnung {nummer} vom {datum} über {betrag}.\nBitte überweisen Sie die Anzahlung von {anzahlung} umgehend unter Angabe der Rechnungsnummer {nummer}. Der Restbetrag ist nach Lieferung fällig.' },
        { id: 'v6', name: 'Zahlungserinnerung', art: 'rechnung', betreff: 'Zahlungserinnerung zur Rechnung {nummer}', text: '{anrede}\n\nsicher ist es Ihrer Aufmerksamkeit entgangen: Unsere Rechnung {nummer} vom {datum} war am {faellig} fällig. Offen ist noch ein Betrag von {offen}.\nBitte überweisen Sie den Betrag in den nächsten Tagen. Sollten Sie bereits gezahlt haben, betrachten Sie diese Nachricht bitte als gegenstandslos.' },
        { id: 'v7', name: 'Stornorechnung', art: 'storno', betreff: 'Stornorechnung {nummer}', text: '{anrede}\n\nanbei erhalten Sie unsere Stornorechnung {nummer}. {bezug}' },
        { id: 'v8', name: 'Sachspende', art: 'spende', betreff: 'Sachspende {nummer}: Bitte um Zuwendungsbestätigung', text: '{anrede}\n\nanbei erhalten Sie den Beleg {nummer} zu unserer Sachspende vom {datum} im Wert von {netto}. Wir würden uns freuen, wenn Sie uns dafür eine Zuwendungsbestätigung (Sachzuwendung) nach amtlichem Muster ausstellen.' }
      ] }
    },
    kunden: [{ id: uid(), kundennr: 'K-1000', typ: 'firma', firma: 'Malerbetriebe Hermann Brück GmbH & Co. KG', zusatz: '', anrede: '', vorname: '', nachname: '', strasse: 'Geister Landweg 8-13', plz: '48153', ort: 'Münster', land: 'Deutschland', email: '', telefon: '', ustid: '', rabatt: 0, notiz: '' }],
    artikel: [
      { id: uid(), nr: 'RE-001', name: 'Rettungsengel® Notfallstift 2-in-1', beschreibung: '', einheit: 'Stk.', ek: 0, vk: 10.92, steuer: 19, rabatt: 0 },
      { id: uid(), nr: 'VS-001', name: 'Verpackung und Versand', beschreibung: '', einheit: 'pauschal', ek: 0, vk: 10.08, steuer: 19, rabatt: 0 }
    ],
    belege: []
  };
}
function migrate(d) { const def = defaultData(); d.settings = Object.assign({}, def.settings, d.settings || {}); for (const k of ['firma', 'nummern', 'texte']) d.settings[k] = Object.assign({}, def.settings[k], d.settings[k] || {}); if (!String(d.settings.firma.ustid || '').trim() && !String(d.settings.firma.steuernr || '').trim()) d.settings.firma.ustid = def.settings.firma.ustid; d.settings.texte.rechnung = String(d.settings.texte.rechnung || '').replace(/\nZahlungsbedingungen: Sofort fällig, ohne Abzug\./, ''); if (typeof d.settings.nummern.praefix !== 'object') d.settings.nummern = def.settings.nummern; d.settings.nummern.praefix.spende ||= 'SP'; d.settings.nummern.zaehler.spende ||= { jahr: 2026, naechste: 1 }; if (d.settings.mail) { d.settings.mail.absender ||= 'admin@kuhtiq.de'; if (d.settings.mail.von === undefined) d.settings.mail.von = 'vertrieb@kuhtiq.de'; } d.kunden ||= []; d.artikel ||= []; d.belege ||= []; return d; }

const DB = { data: null };
const S = () => DB.data.settings;

// ---------- Speicher: IndexedDB + OneDrive-Ordner ----------
let _db;
// Ab 1.26.2: robuster Gerätespeicher. iOS (Home-Bildschirm-App) verliert die IndexedDB-Verbindung z. B. während Face ID oder nach dem
// Hintergrund („Connection to Indexed Database server lost“). Dann: Verbindung neu öffnen und den Zugriff bis zu 3× wiederholen.
// Schreiben mit durability 'strict' (wirklich auf dem Speicher, bevor „fertig“ gemeldet wird). Diagnose in KV_DIAG (Einstellungen).
const KV_DIAG = { fehler: [], geschrieben: {}, start: null };
function kvFehler(wo, e) { KV_DIAG.fehler.push({ zeit: new Date().toISOString(), wo, text: String((e && (e.name + ': ' + e.message)) || e) }); if (KV_DIAG.fehler.length > 20) KV_DIAG.fehler.shift(); }
function idbVergessen() { const alt = _db; _db = null; if (alt) alt.then(d => { try { d.close(); } catch { } }, () => { }); }
function idb() {
  return _db ||= new Promise((res, rej) => {
    const r = indexedDB.open('kuhtiq-belege', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { try { db.close(); } catch { } _db = null; }; db.onclose = () => { _db = null; }; res(db); };
    r.onerror = () => { _db = null; rej(r.error); };
    r.onblocked = () => kvFehler('öffnen', 'blockiert');
  });
}
async function kvMitNeuversuch(wo, fn) {
  for (let i = 0; ; i++) {
    try { return await fn(await idb()); }
    catch (e) { kvFehler(wo, e); if (i >= 2) throw e; idbVergessen(); await new Promise(r => setTimeout(r, 200 * (i + 1))); }
  }
}
function kvGet(k) { return kvMitNeuversuch('lesen ' + k, db => new Promise((res, rej) => { const tx = db.transaction('kv'), q = tx.objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); tx.onabort = () => rej(tx.error || new Error('Lesen abgebrochen')); })); }
async function leseFehlerBeheben() {
  if (!DB.leseFehler) return;
  let roh; try { roh = await kvGet('data'); } catch { return; }
  DB.leseFehler = false; KV_DIAG.nachgelesen = new Date().toISOString();
  if (roh && roh.savedAt && (!DB.data.savedAt || roh.savedAt > DB.data.savedAt)) { DB.data = migrate(roh); try { route(); } catch { } }
}
async function kvSet(k, v) {
  if (k === 'data' && DB.leseFehler) { await leseFehlerBeheben(); if (DB.leseFehler) { kvFehler('schreiben data', 'übersprungen – Gerätedaten beim Start nicht lesbar'); return; } if (v !== DB.data) v = DB.data; }
  return kvMitNeuversuch('schreiben ' + k, db => new Promise((res, rej) => {
    let tx; try { tx = db.transaction('kv', 'readwrite', { durability: 'strict' }); } catch { tx = db.transaction('kv', 'readwrite'); }
    tx.objectStore('kv').put(v, k);
    tx.oncomplete = () => { KV_DIAG.geschrieben[k] = new Date().toISOString(); res(); };
    tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Speichern abgebrochen'));
  }));
}
function kvSchluessel() { return kvMitNeuversuch('Schlüssel', db => new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error); })); }
// Verbindung zum Server zusätzlich in localStorage spiegeln (gleiche Herkunft, gleicher Schutz wie IndexedDB) – falls iOS IndexedDB-Einträge verliert.
const SRV_SPIEGEL = 'kuhtiq-server';
function srvSpiegeln(c) { try { if (c && c.url && c.key) localStorage.setItem(SRV_SPIEGEL, JSON.stringify({ url: c.url, key: c.key })); else localStorage.removeItem(SRV_SPIEGEL); } catch { } }
function srvSpiegelLesen() { try { const c = JSON.parse(localStorage.getItem(SRV_SPIEGEL) || 'null'); return c && typeof c.url === 'string' && /^https:\/\/script\.google\.com\//.test(c.url) && typeof c.key === 'string' && c.key.length >= 8 ? c : null; } catch { return null; } }
async function srvSpeichern(c) { srvSpiegeln(c); await kvSet('server', c || null); }
let startFertig; const startBereit = new Promise(r => startFertig = r);

const FS = { handle: null, ok: false, supported: 'showDirectoryPicker' in window, error: '' };
async function writePath(parts, content) {
  let d = FS.handle;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
  const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
  const w = await fh.createWritable(); await w.write(content); await w.close();
}
async function folderInit() {
  if (!FS.supported) return;
  FS.handle = await kvGet('dir');
  if (FS.handle) { try { FS.ok = (await FS.handle.queryPermission({ mode: 'readwrite' })) === 'granted'; } catch { FS.ok = false; } if (FS.ok) await folderSync(); }
}
async function folderConnect(pickNew) {
  try {
    if (pickNew || !FS.handle) { FS.handle = await window.showDirectoryPicker({ id: 'kuhtiq', mode: 'readwrite', startIn: 'documents' }); await kvSet('dir', FS.handle); }
    FS.ok = (await FS.handle.requestPermission({ mode: 'readwrite' })) === 'granted';
    if (FS.ok) { await folderSync(); toast('Ordner verbunden: ' + FS.handle.name); await pdfAlle(true); if (typeof oneDriveSpiegeln === 'function') setTimeout(() => oneDriveSpiegeln(true), 300); }
  } catch (e) { if (e.name !== 'AbortError') toast('Ordner konnte nicht verbunden werden: ' + e.message, true); }
  renderStorage(); route();
}
async function pdfAlle(leise) {
  if (!FS.ok) { if (!leise) await pdfsNachDrive(); return 0; }
  let n = 0;
  // Ab 1.31.0 (M-A02): nur FEHLENDE PDFs ablegen, nie vorhandene überschreiben. Neu erzeugt wird nur aus dem eingefrorenen Stand und nur,
  // wenn das Ergebnis Byte für Byte dem Original entspricht (SHA-256). Ältere Belege ohne eingefrorenen Stand werden nicht neu erzeugt, sondern gekennzeichnet.
  let fehlt = 0;
  for (const b of DB.data.belege.filter(x => x.nummer)) {
    try {
      if (await gibtsLokal(pdfPfad(b))) continue;
      const sha = b.ausgestellt && b.ausgestellt.pdf && b.ausgestellt.pdf.sha256;
      if (sha) { const blob = await pdfBlob(b); if ((await sha256Hex(new Uint8Array(await blob.arrayBuffer()))) === sha) { await writePath(pdfPfad(b), blob); b.pdfAbgelegt = FS.handle.name + ' › ' + pdfPfad(b).join(' › '); n++; continue; } }
      fehlt++;
    } catch (e) { if (!leise) toast('Fehler bei ' + pdfName(b) + ': ' + e.message, true); }
  }
  await save(); if (!leise || n) toast(n + ' fehlende PDF(s) im Ordner „' + FS.handle.name + '“ abgelegt.' + (fehlt ? ' ' + fehlt + ' ältere Belege haben dort kein PDF – „Ausgestellte PDFs prüfen“ in den Einstellungen zeigt sie.' : ''));
  if (!leise && srvOk()) await pdfsNachDrive();
  return n;
}
async function folderSync() {
  try {
    const fh = await FS.handle.getFileHandle(DATAFILE);
    const d = JSON.parse(await (await fh.getFile()).text());
    if (!DB.data.savedAt || (d.savedAt && d.savedAt > DB.data.savedAt)) { DB.data = migrate(d); await kvSet('data', DB.data); }
    else if (d.savedAt !== DB.data.savedAt) await folderWrite();
  } catch (e) { if (e.name === 'NotFoundError') await folderWrite(); else { FS.error = e.message; throw e; } }
}
async function folderWrite() {
  await writePath([DATAFILE], JSON.stringify(DB.data, null, 1));
  const t = today();
  if ((await kvGet('lastBackup')) !== t) { await writePath(['Sicherungen', `kuhtiq-daten-${t}.json`], JSON.stringify(DB.data)); await kvSet('lastBackup', t); }
  if ((await kvGet('sicherungAufgeraeumt')) !== t) { try { await sicherungenAufraeumen(t); await kvSet('sicherungAufgeraeumt', t); } catch (e) { console.warn('Sicherungen aufräumen:', e); } }
}
// Ab 1.34.0 (M-A07): OneDrive-Tagessicherungen „Sicherungen/kuhtiq-daten-JJJJ-MM-TT.json“ – die letzten 30 + die erste jedes Monats bleiben.
// Nur diese Dateien, nie Belege oder andere Dateien; nur wenn die heutige Sicherung vorhanden und lesbar ist. Gelöschtes liegt im OneDrive-Papierkorb.
const SICH_RE = /^kuhtiq-daten-(\d{4}-\d{2}-\d{2})\.json$/;
async function sicherungenAufraeumen(t) {
  const d = await FS.handle.getDirectoryHandle('Sicherungen');
  try { const h = JSON.parse(await (await (await d.getFileHandle(`kuhtiq-daten-${t}.json`)).getFile()).text()); if (!h || !Array.isArray(h.belege)) return 0; } catch { return 0; }
  const tage = [];
  for await (const [n, h] of d.entries()) { const m = SICH_RE.exec(n); if (m && h.kind === 'file') tage.push(m[1]); }
  tage.sort().reverse();
  const erster = {}; tage.forEach(x => { const mo = x.slice(0, 7); if (!erster[mo] || x < erster[mo]) erster[mo] = x; });
  let n = 0;
  for (const x of tage.slice(30)) { if (erster[x.slice(0, 7)] === x) continue; await d.removeEntry(`kuhtiq-daten-${x}.json`); n++; }
  return n;
}
async function save() {
  DB.data.savedAt = new Date().toISOString();
  await kvSet('data', DB.data);
  if (FS.ok) { try { await folderWrite(); FS.error = ''; } catch (e) { FS.ok = false; FS.error = e.message; toast('Speichern im Ordner fehlgeschlagen – Daten sind lokal gesichert. ' + e.message, true); } }
  renderStorage();
  syncSoon();
}
function renderStorage() {
  const el = $('#storage'); if (!el) return;
  if (!FS.supported) { el.innerHTML = `<span class="dot"></span>Nur lokal gespeichert<br><span class="small">Ordner-Speicherung braucht Chrome oder Edge am PC.</span>`; return; }
  if (FS.ok) el.innerHTML = `<span class="dot ok"></span>Gespeichert in<br><b>${esc(FS.handle.name)}</b>`;
  else if (FS.handle) el.innerHTML = `<span class="dot"></span>Ordner nicht verbunden<button class="btn sm" data-act="folder">„${esc(FS.handle.name)}“ verbinden</button>`;
  else el.innerHTML = `<span class="dot"></span>Noch kein Speicherordner<button class="btn sm" data-act="folder-new">OneDrive-Ordner wählen</button>`;
}


// ---------- Rechnen ----------
function calc(b) {
  const rates = {}; let zw = 0, ek = 0;
  const lines = b.positionen.map(p => {
    const brutto = r2(num(p.menge) * num(p.preis));
    const rab = r2(brutto * num(p.rabatt) / 100);
    const net = r2(brutto - rab);
    const rate = num(p.steuer);
    rates[rate] = r2((rates[rate] || 0) + net); zw = r2(zw + net); ek += num(p.menge) * num(p.ek);
    return { brutto, rab, net };
  });
  const gr = num(b.gesamtrabatt); let grAmt = 0;
  const groups = Object.keys(rates).map(Number).sort((a, b) => b - a).map(rate => {
    const ra = r2(rates[rate] * gr / 100); grAmt = r2(grAmt + ra);
    const net = r2(rates[rate] - ra); return { rate, net, tax: r2(net * rate / 100) };
  });
  const netto = r2(zw - grAmt), steuer = r2(groups.reduce((s, g) => s + g.tax, 0));
  return { lines, zwischensumme: zw, gesamtrabattBetrag: grAmt, netto, groups, steuer, brutto: r2(netto + steuer), ek: r2(ek), marge: r2(netto - ek) };
}

// ---------- Kunden / Adressen ----------
const kundeById = id => DB.data.kunden.find(k => k.id === id);
const kundeName = k => !k ? '' : (k.typ === 'firma' && k.firma ? k.firma : [k.vorname, k.nachname].filter(Boolean).join(' ') || k.firma);
function kundeAddress(k) {
  if (!k) return [];
  const person = [k.anrede, k.vorname, k.nachname].filter(Boolean).join(' ');
  const l = [];
  if (k.typ === 'firma' && k.firma) { l.push(k.firma); if (k.zusatz) l.push(k.zusatz); else if (person) l.push('z. Hd. ' + person); }
  else l.push(person || k.firma);
  if (k.strasse) l.push(k.strasse);
  l.push([k.plz, k.ort].filter(Boolean).join(' '));
  if (k.land && !/^(deutschland|de|germany)$/i.test(k.land.trim())) l.push(k.land.toUpperCase());
  return l.filter(Boolean);
}
const addressLines = b => b.adresse ? b.adresse : kundeAddress(kundeById(b.kundeId));

// ---------- Nummern ----------
const NKEY = art => art === 'storno' ? 'rechnung' : art;
function fmtNr(art, y, z) { const n = S().nummern; return `${n.praefix[NKEY(art)]}-${y}-${String(z).padStart(num(n.stellen) || 4, '0')}`; }
function takeNumber(art, datum) {
  const n = S().nummern, c = n.zaehler[NKEY(art)], y = +datum.slice(0, 4);
  if (y > c.jahr) { c.jahr = y; c.naechste = num(n.startNeuesJahr) || 1; }
  return fmtNr(art, y, c.naechste++);
}
function previewNumber(art) {
  const n = S().nummern, c = n.zaehler[NKEY(art)], y = new Date().getFullYear();
  return fmtNr(art, y, y > c.jahr ? (num(n.startNeuesJahr) || 1) : c.naechste);
}
function assignNumber(b) {
  b.nummer = takeNumber(b.art, b.datum);
  if (DB.data.belege.some(x => x !== b && x.nummer === b.nummer)) throw new Error(`Die Nummer ${b.nummer} ist schon vergeben. Bitte unter Einstellungen den Zähler prüfen.`);
}
const shortNr = b => b.nummer;

// ---------- Belege ----------
function newBeleg(art, src) {
  const t = S().texte, d = today();
  const b = { id: uid(), art, status: 'entwurf', nummer: null, vorgang: null, datum: d, leistungsdatum: '', gueltigBis: art === 'angebot' ? addDays(d, num(t.angebotGueltigTage) || 14) : '', kundeId: null, adresse: null, positionen: [], gesamtrabatt: 0, einleitung: '', bezug: '', hinweise: t[art] || '', zahlung: art === 'storno' || art === 'spende' ? 'keine' : (t.zahlungStandard || 'sofort'), steuerhinweis: t.steuerhinweis, bezugId: null, erstellt: new Date().toISOString() };
  if (src) {
    Object.assign(b, { kundeId: src.kundeId, positionen: structuredClone(src.positionen), gesamtrabatt: src.gesamtrabatt, vorgang: src.vorgang, bezugId: src.id, steuerhinweis: src.steuerhinweis, zahlung: src.zahlung || b.zahlung });
    if (src.art === 'angebot') b.bezug = `Bezug: Angebot ${src.nummer} vom ${dde(src.datum)}`;
    if (src.art === 'auftrag') b.bezug = src.bezug ? src.bezug + `\nAuftragsbestätigung ${src.nummer} vom ${dde(src.datum)}` : `Bezug: Auftragsbestätigung ${src.nummer} vom ${dde(src.datum)}`;
  }
  DB.data.belege.push(b); return b;
}
const belegById = id => DB.data.belege.find(b => b.id === id);
// Ab 1.31.0 (M-A02): Ausgestellte Belege tragen einen eingefrorenen Stand (b.ausgestellt) – Firma, Bank, Texte, Kunde, Summen, Version.
// Das PDF wird daraus erzeugt, nie aus den aktuellen Einstellungen. Ältere Belege (ohne b.ausgestellt) gelten als „vor 1.31 ausgestellt“.
const ctx = b => {
  const A = b && b.ausgestellt, basis = { settings: S(), calc, num, addressLines, shortNr, kunde: x => kundeById(x.kundeId), zahlungText, zeigeBank };
  return A ? Object.assign(basis, { settings: Object.assign({}, S(), { firma: A.firma, texte: A.texte }), kunde: () => A.kunde }) : basis;
};
function einfrieren(b) {
  const c = calc(b), k = kundeById(b.kundeId) || {};
  b.ausgestellt = { schema: 1, zeit: b.abgeschlossen, app: APPVERSION, firma: structuredClone(S().firma), texte: structuredClone(S().texte), kunde: { id: k.id || '', kundennr: k.kundennr || '', name: kundeName(k) }, summen: { netto: c.netto, steuer: c.steuer, brutto: c.brutto, gruppen: c.groups.map(g => ({ satz: g.rate, netto: g.net, steuer: g.tax })) } };
}
async function sha256Hex(bytes) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(x => x.toString(16).padStart(2, '0')).join(''); }
async function pdfBlob(b) {
  const doc = await KPDF.build(b, ctx(b));
  // Ausgestellte Belege: Erstellungsdatum und Datei-Kennung fest → dasselbe PDF entsteht jedes Mal Byte für Byte gleich (prüfbar per SHA-256)
  if (b.nummer) { doc.setCreationDate(new Date(b.abgeschlossen || (b.datum + 'T12:00:00'))); doc.setFileId((await sha256Hex(new TextEncoder().encode('kuhtiq-beleg:' + b.id))).slice(0, 32).toUpperCase()); }
  return doc.output('blob');
}
const summenGleich = b => { const A = b.ausgestellt; if (!A || !A.summen) return true; const c = calc(b); return c.netto === A.summen.netto && c.steuer === A.summen.steuer && c.brutto === A.summen.brutto; };
async function readPath(parts) {
  let d = FS.handle;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
  return (await d.getFileHandle(parts[parts.length - 1])).getFile();
}
async function gibtsLokal(parts) { try { await readPath(parts); return true; } catch { return false; } }
// Das maßgebliche PDF eines ausgestellten Belegs: Original aus OneDrive, sonst aus dem eingefrorenen Stand neu (nur wenn der SHA-256 passt).
// Ältere Belege ohne Original → Rekonstruktion (deutlich so benannt). Rückgabe { blob, quelle: 'original'|'eingefroren'|'rekonstruktion', name }.
async function ausgestelltesPdf(b) {
  const A = b.ausgestellt, sha = A && A.pdf && A.pdf.sha256;
  if (FS.ok) { try { const f = await readPath(pdfPfad(b)); const by = new Uint8Array(await f.arrayBuffer()); if (!sha || (await sha256Hex(by)) === sha) return { blob: new Blob([by], { type: 'application/pdf' }), quelle: 'original', name: pdfName(b) }; } catch { } }
  if (A) {
    const blob = await pdfBlob(b), h = await sha256Hex(new Uint8Array(await blob.arrayBuffer()));
    if (!sha || h === sha) return { blob, quelle: 'eingefroren', name: pdfName(b) };
  }
  return { blob: await pdfBlob(b), quelle: 'rekonstruktion', name: pdfName(b).replace(/\.pdf$/, ` (Rekonstruktion ${today()}).pdf`) };
}
const rekonFrage = b => `Für ${b.nummer} wurde kein Original-PDF gefunden.\n\nVerschickt würde eine Rekonstruktion mit den HEUTIGEN Firmendaten (Dateiname „… (Rekonstruktion …).pdf“). Sie kann vom ursprünglich ausgestellten Beleg abweichen.\n\nTrotzdem so verschicken?`;
function pdfName(b) { return `${ART[b.art]} ${(b.nummer || 'Entwurf').replace(/[\\/:*?"<>|]/g, '-')}.pdf`; }
function pdfPfad(b) { return [b.art === 'storno' ? 'Stornorechnungen' : ARTPL[b.art], b.datum.slice(0, 4), pdfName(b)]; }
async function storePdf(b, blob) {
  if (!FS.ok && FS.handle) { try { FS.ok = (await FS.handle.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch { FS.ok = false; } if (FS.ok) { try { await folderSync(); } catch { } renderStorage(); } }
  const wo = [];
  // Ab 1.31.0 (M-A02): ausgestellte PDFs werden nur einmal geschrieben – ein vorhandenes Original wird nie überschrieben
  if (FS.ok) { try { if (!(b.nummer && await gibtsLokal(pdfPfad(b)))) await writePath(pdfPfad(b), blob); wo.push(FS.handle.name + ' › ' + pdfPfad(b).join(' › ')); } catch (e) { toast('PDF konnte nicht im OneDrive-Ordner gespeichert werden: ' + e.message, true); } }
  if (srvOk()) { try { wo.push(await srvPdf(b, blob)); } catch (e) { toast('PDF konnte nicht in Google Drive gespeichert werden: ' + e.message, true); } }
  if (!wo.length) { toast('Achtung: Das PDF wurde weder in OneDrive noch in Google Drive abgelegt, nur heruntergeladen.', true); return false; }
  b.pdfAbgelegt = wo.join(' und '); await kvSet('data', DB.data); return true;
}
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

// ---------- Router ----------
let CUR = null; // aktueller Beleg im Editor
function route() {
  if (/^#verbinden=/.test(location.hash)) { verbindenAusHash(); return; }
  const h = location.hash.replace(/^#\/?/, '') || 'uebersicht';
  const [view, arg] = h.split('/');
  document.querySelectorAll('.side a').forEach(a => a.classList.toggle('on', a.dataset.nav === (view === 'belege' ? arg : view === 'beleg' ? (belegById(arg)?.art === 'storno' ? 'rechnung' : belegById(arg)?.art) : view)));
  const app = $('#app');
  if (view !== 'beleg') CUR = null;
  if (view === 'belege') app.innerHTML = viewList(arg || 'rechnung');
  else if (view === 'beleg') { CUR = belegById(arg); app.innerHTML = CUR ? viewEditor(CUR) : '<div class="empty">Beleg nicht gefunden.</div>'; }
  else if (view === 'kunden') app.innerHTML = viewKunden();
  else if (view === 'artikel') app.innerHTML = viewArtikel();
  else if (view === 'einstellungen') { app.innerHTML = viewSettings(); setTimeout(qrZeigen, 0); }
  else if (view === 'zahlungen') app.innerHTML = viewZahlungen();
  else if (view === 'uebersicht') { app.innerHTML = viewUebersicht(); if (typeof systemBanner === 'function') setTimeout(() => systemBanner().catch(() => { }), 0); }
  else if (view === 'eingang') app.innerHTML = viewEingang();
  else if (view === 'hinzu') app.innerHTML = viewHinzu();
  else if (view === 'konto') app.innerHTML = viewKonto();
  else if (view === 'suche') { app.innerHTML = viewSuche(); }
  else if (view === 'zahlen') app.innerHTML = viewZahlen();
  if (FS.supported && !FS.ok) app.insertAdjacentHTML('afterbegin', `<div class="banner err"><span><b>Achtung:</b> Daten und PDFs werden gerade <b>nicht</b> im OneDrive-Ordner gespeichert${FS.handle ? ` (Ordner „${esc(FS.handle.name)}“ ist nicht freigegeben)` : ''}.</span><button class="btn pri sm" data-act="${FS.handle ? 'folder' : 'folder-new'}">${FS.handle ? 'Ordner verbinden' : 'OneDrive-Ordner wählen'}</button></div>`);
  if (!srvOk()) app.insertAdjacentHTML('afterbegin', `<div class="banner" data-syncbanner="1"><span><b>Abgleich Handy ↔ PC</b> ist auf diesem Gerät noch nicht eingerichtet.</span><a class="btn pri sm" href="#/einstellungen">Einrichten</a></div>`);
  const side = $('.side'); if (side) { side.classList.remove('more-open'); const mb = $('.more-btn'); if (mb) mb.classList.toggle('on', !!side.querySelector('a.more-item.on')); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
document.addEventListener('click', e => { const m = e.target.closest('[data-more]'); if (m) { e.preventDefault(); $('.side').classList.toggle('more-open'); } else if (!e.target.closest('.side')) $('.side')?.classList.remove('more-open'); });


// ---------- Modal ----------
let MODALCB = null;
function modal(html, cb, wide) { const m = $('#modal'); m.innerHTML = `<div class="box ${wide ? 'wide' : ''}">${html}</div>`; m.hidden = false; MODALCB = cb; m.querySelector('input,select,textarea')?.focus(); }
function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; MODALCB = null; }
$('#modal').addEventListener('click', async e => {
  if (e.target.id === 'modal') return closeModal();
  const a = e.target.closest('[data-m]')?.dataset.m; if (!a) return;
  if (a === 'close') return closeModal();
  if (MODALCB && (await MODALCB(a)) === true) closeModal();
});

// ---------- Combo-Suche (Kunde / Artikel) ----------
function comboUpdate(input) {
  const type = input.dataset.combo, q = norm(input.value);
  const drop = $(type === 'kunde' ? '#kdrop' : '#adrop');
  let items;
  if (type === 'kunde') {
    items = DB.data.kunden.filter(k => !q || norm([kundeName(k), k.ort, k.kundennr, k.nachname].join(' ')).includes(q)).slice(0, 12)
      .map(k => `<div data-pick="${esc(k.id)}"><span>${esc(kundeName(k))}</span><span class="small muted">${esc(k.ort)}</span></div>`);
    items.push(`<div data-pick="__new"><b>+ Neuen Kunden anlegen${q ? ': „' + esc(input.value) + '“' : ''}</b></div>`);
  } else {
    items = DB.data.artikel.filter(a => !q || norm([a.nr, a.name].join(' ')).includes(q)).slice(0, 12)
      .map(a => `<div data-pick="${esc(a.id)}"><span>${esc(a.name)}</span><span class="small muted">${eur(a.vk)}</span></div>`);
    if (q) items.push(`<div data-pick="__free"><span>Freie Position: <b>${esc(input.value)}</b></span></div>`);
  }
  drop.innerHTML = items.join(''); drop.hidden = !items.length;
  drop.firstElementChild?.classList.add('act');
}
async function comboPick(type, id, text) {
  if (type === 'kunde') {
    if (id === '__new') return kundeForm(text ? { id: uid(), typ: 'firma', land: 'Deutschland', firma: text, rabatt: 0 } : null, k => { if (!DB.data.kunden.includes(k)) DB.data.kunden.push(k); setKunde(k); }, true);
    setKunde(kundeById(id));
  } else {
    const a = id !== '__free' && DB.data.artikel.find(x => x.id === id);
    CUR.positionen.push(a ? { artikelId: a.id, name: a.name, beschreibung: a.beschreibung || '', menge: 1, einheit: a.einheit, preis: CUR.art === 'spende' && num(a.ek) ? a.ek : a.vk, ek: a.ek, rabatt: a.rabatt || 0, steuer: a.steuer }
      : { artikelId: null, name: text, beschreibung: '', menge: 1, einheit: 'Stk.', preis: 0, ek: 0, rabatt: 0, steuer: 19 });
    await save(); route();
    const rows = document.querySelectorAll('#positions .pos'); rows[rows.length - 1]?.querySelector('[data-p="menge"]')?.select();
    $('#aq')?.focus();
  }
}
async function setKunde(k) { CUR.kundeId = k.id; if (num(k.rabatt) && !num(CUR.gesamtrabatt)) CUR.gesamtrabatt = num(k.rabatt); await save(); route(); }

// ---------- Darstellung (hell/dunkel) ----------
function themeAktuell() { return document.documentElement.dataset.theme === 'hell' ? 'hell' : 'dunkel'; }
function themeSetzen(t) {
  t = t === 'hell' ? 'hell' : 'dunkel';
  try { localStorage.setItem('kuhtiq-theme', t); } catch (e) {}
  document.documentElement.dataset.theme = t;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dunkel' ? '#07110E' : '#004225';
}

// ---------- Speicher auf diesem Gerät (Einstellungen) ----------
async function speicherAnzeigen() {
  const el = document.getElementById('speicher'); if (!el) return;
  const mb = n => (n / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' MB';
  let app = 0, daten = 0, gesamt = null;
  try { daten = new Blob([JSON.stringify(DB.data || {})]).size; } catch { }
  try { for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) { const x = await c.match(r); if (x) app += (await x.clone().blob()).size; } } } catch { }
  try { if (navigator.storage && navigator.storage.estimate) gesamt = (await navigator.storage.estimate()).usage; } catch { }
  if (!document.getElementById('speicher')) return;
  el.innerHTML = `App-Dateien: <b>${mb(app)}</b> · Daten: <b>${mb(daten)}</b>${gesamt != null ? ` · insgesamt laut Browser: <b>${mb(gesamt)}</b>` : ''}`;
  speicherDiagnose();
}
// Ab 1.26.2: Diagnose für den Gerätespeicher (zeigt keine Inhalte, keine Schlüssel – nur welche Einträge da sind und was beim Start passiert ist)
async function speicherDiagnose() {
  const el = document.getElementById('kvdiag'); if (!el) return;
  let keys = '–', persist = '–';
  try { keys = (await kvSchluessel()).map(String).filter(k => /^[\w-]{1,30}$/.test(k)).sort().join(', ') || 'keine'; } catch (e) { keys = 'nicht lesbar (' + (e && e.name || 'Fehler') + ')'; }
  try { persist = navigator.storage && navigator.storage.persisted ? ((await navigator.storage.persisted()) ? 'ja' : 'nein') : 'unbekannt'; } catch { }
  const st = KV_DIAG.start || {}, zeit = t => t ? new Date(t).toLocaleString('de-DE') : '–';
  const g = Object.keys(KV_DIAG.geschrieben).sort().map(k => esc(k) + ' ' + esc(zeit(KV_DIAG.geschrieben[k]).slice(-8))).join(' · ') || 'noch nichts';
  if (!document.getElementById('kvdiag')) return;
  el.innerHTML = `<p style="margin-top:0">Gespeicherte Einträge: <b>${esc(keys)}</b><br>Beim Start (${esc(zeit(st.zeit))}): Daten ${esc(st.daten || '–')}, Verbindung ${esc(st.server || '–')}<br>
    Speicher dauerhaft geschützt: <b>${esc(persist)}</b> · Verbindung gespiegelt: <b>${srvSpiegelLesen() ? 'ja' : 'nein'}</b><br>Zuletzt gespeichert: ${g}</p>
    ${KV_DIAG.fehler.length ? `<p class="small" style="margin-bottom:0">Speicherfehler: ${KV_DIAG.fehler.slice(-5).map(f => esc(zeit(f.zeit).slice(-8) + ' ' + f.wo + ': ' + f.text)).join('<br>')}</p>` : '<p class="small muted" style="margin-bottom:0">Keine Speicherfehler seit dem Öffnen.</p>'}`;
}
