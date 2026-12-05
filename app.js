/* KUHTIQ Belege – Angebote, Aufträge, Rechnungen. Alle Daten bleiben auf diesem Gerät bzw. im gewählten OneDrive-Ordner. */
'use strict';
const APPVERSION = '1.22.0';
const DATAFILE = 'kuhtiq-daten.json';

// ---------- Hilfen ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const num = v => { if (typeof v === 'number') return isFinite(v) ? v : 0; let s = String(v ?? '').trim().replace(/[\s€%]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = parseFloat(s); return isFinite(n) ? n : 0; };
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
function migrate(d) { const def = defaultData(); d.settings = Object.assign({}, def.settings, d.settings || {}); for (const k of ['firma', 'nummern', 'texte']) d.settings[k] = Object.assign({}, def.settings[k], d.settings[k] || {}); d.settings.texte.rechnung = String(d.settings.texte.rechnung || '').replace(/\nZahlungsbedingungen: Sofort fällig, ohne Abzug\./, ''); if (typeof d.settings.nummern.praefix !== 'object') d.settings.nummern = def.settings.nummern; d.settings.nummern.praefix.spende ||= 'SP'; d.settings.nummern.zaehler.spende ||= { jahr: 2026, naechste: 1 }; if (d.settings.mail) { d.settings.mail.absender ||= 'admin@kuhtiq.de'; if (d.settings.mail.von === undefined) d.settings.mail.von = 'vertrieb@kuhtiq.de'; } d.kunden ||= []; d.artikel ||= []; d.belege ||= []; return d; }

const DB = { data: null };
const S = () => DB.data.settings;

// ---------- Speicher: IndexedDB + OneDrive-Ordner ----------
let _db;
function idb() { return _db ||= new Promise((res, rej) => { const r = indexedDB.open('kuhtiq-belege', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function kvGet(k) { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function kvSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }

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
    if (FS.ok) { await folderSync(); toast('Ordner verbunden: ' + FS.handle.name); await pdfAlle(true); }
  } catch (e) { if (e.name !== 'AbortError') toast('Ordner konnte nicht verbunden werden: ' + e.message, true); }
  renderStorage(); route();
}
async function pdfAlle(leise) {
  if (!FS.ok) { if (!leise) await pdfsNachDrive(); return 0; }
  let n = 0;
  for (const b of DB.data.belege.filter(x => x.nummer)) { try { await writePath(pdfPfad(b), await pdfBlob(b)); b.pdfAbgelegt = FS.handle.name + ' › ' + pdfPfad(b).join(' › '); n++; } catch (e) { if (!leise) toast('Fehler bei ' + pdfName(b) + ': ' + e.message, true); } }
  await save(); if (!leise || n) toast(n + ' PDF(s) im Ordner „' + FS.handle.name + '“ abgelegt (sortiert nach Belegart › Jahr).');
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

// ---------- Abgleich Handy <-> PC (eigener Server per Google Apps Script, ohne Anmeldung) ----------
const SERVER_GS = String.raw`// KUHTIQ Belege – Server für Abgleich Handy <-> PC, Mailversand und Eingangsbelege.
// Läuft in Ihrem Google-Konto. Bitte nicht weitergeben: enthält Ihren Zugangsschlüssel.
const SCHLUESSEL = '__KEY__';
const ORDNER = 'KUHTIQ Belege';
const DOMAIN = 'kuhtiq.de';
const POSTFAECHER = ['invoice', 'office', 'vertrieb', 'einkauf'];
const APP = 'https://kuhtiq.github.io/belege/#/eingang';
const EIN = ['Eingangsbelege'];
const ST = { neu: '1 Zu prüfen', geprueft: '2 Bereit für DATEV', hochgeladen: '3 Hochgeladen', aussortiert: '0 Aussortiert', info: '4 Info & Korrespondenz' };
const BELEGARTEN = ['rechnung', 'gutschrift'];
const NACHTRAG = 'Nachträge';
const FEHLEND = 'fehlende-belege.json';
const IGNORIEREN_STD = ['ionos'];
const FEHLERDATEI = 'Fehlerprotokoll.txt';

// Einmalig ausführen (oben „Ausführen“): richtet das automatische Einsammeln alle 15 Minuten ein.
function einrichten() { triggerPruefen(); sammelnIntern(true); analyseNachholen(30); taeglich(); }

function doGet() { return ContentService.createTextOutput('KUHTIQ Belege Server läuft.'); }

function doPost(e) {
  let r;
  try { r = JSON.parse(e.postData.contents); } catch (x) { return aus({ ok: false, err: 'Ungültige Anfrage' }); }
  if (r.key !== SCHLUESSEL) { fehlerMerken('Zugriff', 'Anfrage mit falschem Schlüssel (Befehl ' + String(r.cmd).slice(0, 30) + ')', true); return aus({ ok: false, err: 'Falscher Schlüssel' }); }
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    try { triggerPruefen(); } catch (x) { }
    if (r.cmd === 'ping') return aus({ ok: true, konto: Session.getEffectiveUser().getEmail(), version: 9 });
    if (r.cmd === 'fehlerprotokoll') { const f = datei([FEHLERDATEI]); return aus({ ok: true, text: f ? f.getBlob().getDataAsString('UTF-8') : '' }); }
    if (r.cmd === 'get') { const f = datei(r.pfad); return aus({ ok: true, data: f ? f.getBlob().getDataAsString('UTF-8') : null, ver: ver(r.pfad) }); }
    if (r.cmd === 'put') {
      if (r.ver !== undefined && r.ver !== ver(r.pfad)) return aus({ ok: false, konflikt: true });
      schreiben(r.pfad, Utilities.newBlob(r.text, 'application/json', name(r.pfad)), r.text);
      return aus({ ok: true, ver: ver(r.pfad, true) });
    }
    if (r.cmd === 'pdf') { schreiben(r.pfad, Utilities.newBlob(Utilities.base64Decode(r.b64), 'application/pdf', name(r.pfad))); return aus({ ok: true }); }
    if (r.cmd === 'gibts') return aus({ ok: true, ja: !!datei(r.pfad) });
    if (r.cmd === 'mail') return aus(mail(r));
    if (r.cmd === 'eingang') return aus({ ok: true, liste: vorschlaege(register()), ab: abDatum(), ignorieren: ignorierListe(), fehlend: fehlendListe() });
    if (r.cmd === 'fehlend') return aus({ ok: true, liste: fehlendAendern(r) });
    if (r.cmd === 'eingangSammeln') { if (r.ab) PropertiesService.getScriptProperties().setProperty('ab', r.ab); const n = sammelnIntern(false) + nachtraegeOrdner(); return aus({ ok: true, neu: n, liste: vorschlaege(register()), ab: abDatum(), ignorieren: ignorierListe() }); }
    if (r.cmd === 'eingangDatei') { const e2 = register().find(x => x.id === r.id); if (!e2) throw new Error('Beleg nicht gefunden'); const b = DriveApp.getFileById(e2.datei).getBlob(); return aus({ ok: true, typ: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) }); }
    if (r.cmd === 'eingangSetzen') return aus({ ok: true, eintrag: setzen(r), liste: vorschlaege(register()), fehlend: fehlendListe() });
    if (r.cmd === 'nachtrag') { const l = register(), b = Utilities.newBlob(Utilities.base64Decode(r.b64), r.typ || 'application/pdf', r.name || 'Beleg.pdf'); const x = nachtragAnlegen(b, l, r.bezahlt); registerSpeichern(l); return aus({ ok: true, doppelt: x.doppelt || null, eintrag: x.eintrag || null, liste: vorschlaege(l) }); }
    if (r.cmd === 'hochgeladen') return aus({ ok: true, anzahl: hochgeladen(r.ids || [], r.datum, r.zurueck), liste: vorschlaege(register()) });
    if (r.cmd === 'ignorieren') { if (r.liste) PropertiesService.getScriptProperties().setProperty('ignorieren', JSON.stringify(r.liste.map(x => String(x).toLowerCase().trim()).filter(Boolean))); return aus({ ok: true, ignorieren: ignorierListe() }); }
    if (r.cmd === 'zahlungSetzen') return aus({ ok: true, eintrag: zahlungSetzen(r), liste: register() });
    if (r.cmd === 'eingangAnalyse') { const l = register(), e2 = l.find(x => x.id === r.id); if (!e2) throw new Error('Beleg nicht gefunden'); analysieren(e2, true); registerSpeichern(l); return aus({ ok: true, eintrag: e2, liste: l }); }
    if (r.cmd === 'zahlEinstellungen') { const P = PropertiesService.getScriptProperties(); if (r.zahltag !== undefined) P.setProperty('zahltag', String(r.zahltag)); if (r.kalender !== undefined) P.setProperty('kalender', r.kalender ? '1' : '0'); if (r.zahlmail !== undefined) P.setProperty('zahlmail', r.zahlmail ? '1' : '0'); if (r.jetzt) taeglich(); return aus({ ok: true, zahltag: zahltag() }); }
    if (r.cmd === 'lieferantenKorrigieren') return aus({ ok: true, geaendert: lieferantenKorrigieren(), liste: register() });
    if (r.cmd === 'lieferantenAnalyse') return aus({ ok: true, liste: lieferantenAnalyse() });
    return aus({ ok: false, err: 'Unbekannter Befehl' });
  } catch (x) {
    fehlerMerken('Befehl ' + r.cmd, x);
    return aus({ ok: false, err: String((x && x.message) || x) });
  } finally { lock.releaseLock(); }
}

// Fehlerprotokoll: nur Fehler, eine Zeile je Fehler, die letzten 300 Zeilen in „KUHTIQ Belege/Fehlerprotokoll.txt“.
function fehlerMerken(wo, x, selten) {
  try {
    if (selten) { const c = CacheService.getScriptCache(), k = 'fp:' + wo; if (c.get(k)) return; c.put(k, '1', 600); }
    const zeit = Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd HH:mm:ss');
    const text = String((x && (x.stack || x.message)) || x).replace(/\s+/g, ' ').slice(0, 500);
    const f = datei([FEHLERDATEI]), alt = f ? f.getBlob().getDataAsString('UTF-8').split('\n').filter(String) : [];
    alt.push(zeit + ' | ' + wo + ' | ' + text);
    const neu = alt.slice(-300).join('\n') + '\n';
    if (f) f.setContent(neu); else ordner([], true).createFile(FEHLERDATEI, neu, 'text/plain');
  } catch (y) { }
}
function aus(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function name(p) { return p[p.length - 1]; }
function ver(p, neu) {
  const P = PropertiesService.getScriptProperties(), k = 'v:' + p.join('/');
  let v = Number(P.getProperty(k) || 0);
  if (neu) P.setProperty(k, String(++v));
  return v;
}
function ordner(teile, anlegen) {
  const root = DriveApp.getRootFolder(), it = root.getFoldersByName(ORDNER);
  let d = it.hasNext() ? it.next() : (anlegen ? root.createFolder(ORDNER) : null);
  for (const t of teile) {
    if (!d) return null;
    const i = d.getFoldersByName(t);
    d = i.hasNext() ? i.next() : (anlegen ? d.createFolder(t) : null);
  }
  return d;
}
function datei(p) {
  const d = ordner(p.slice(0, -1), false);
  if (!d) return null;
  const i = d.getFilesByName(name(p));
  return i.hasNext() ? i.next() : null;
}
function schreiben(p, blob, text) {
  const d = ordner(p.slice(0, -1), true), i = d.getFilesByName(name(p));
  if (i.hasNext()) { const f = i.next(); if (text !== undefined) { f.setContent(text); return; } f.setTrashed(true); }
  d.createFile(blob);
}
function mail(r) {
  const ich = Session.getEffectiveUser().getEmail(), von = r.von || ich;
  const o = { attachments: [Utilities.newBlob(Utilities.base64Decode(r.pdf), 'application/pdf', r.dateiname)] };
  if (r.cc) o.cc = r.cc;
  if (von !== ich) o.from = von;
  let sig = '';
  try { const sa = Gmail.Users.Settings.SendAs.get('me', von); if (sa.displayName) o.name = sa.displayName; if (r.signatur) sig = sa.signature || ''; } catch (x) { }
  o.htmlBody = r.html + (sig ? '<br><div>' + sig + '</div>' : '');
  GmailApp.sendEmail(r.an, r.betreff, r.text, o);
  return { ok: true, signatur: !!sig };
}

// ---------- Eingangsbelege ----------
function triggerPruefen() {
  const tr = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  if (tr.indexOf('sammeln') < 0) ScriptApp.newTrigger('sammeln').timeBased().everyMinutes(15).create();
  if (tr.indexOf('taeglich') < 0) ScriptApp.newTrigger('taeglich').timeBased().everyDays(1).atHour(7).inTimezone('Europe/Berlin').create();
}
function abDatum() {
  const p = PropertiesService.getScriptProperties().getProperty('ab');
  if (p) return p;
  const d = new Date(), q = Math.floor(d.getMonth() / 3) * 3;
  return Utilities.formatDate(new Date(d.getFullYear(), q, 1), 'Europe/Berlin', 'yyyy-MM-dd');
}
function register() { const f = datei([...EIN, 'register.json']); return f ? JSON.parse(f.getBlob().getDataAsString('UTF-8')) : []; }
function registerSpeichern(l) { const t = JSON.stringify(l); schreiben([...EIN, 'register.json'], Utilities.newBlob(t, 'application/json', 'register.json'), t); }
function sammeln() { const lock = LockService.getScriptLock(); if (!lock.tryLock(60000)) return; try { sammelnIntern(true); nachtraegeOrdner(); analyseNachholen(8); md5Nachholen(null, 25); } catch (x) { fehlerMerken('Einsammeln', x); throw x; } finally { lock.releaseLock(); } }
function sammelnIntern(melden) {
  const liste = register(), bekannt = new Set(liste.map(x => x.msg));
  const kw = '{subject:rechnung subject:invoice subject:receipt subject:quittung subject:beleg subject:bill subject:gutschrift subject:zahlungsbeleg subject:"your order" filename:rechnung filename:invoice filename:receipt filename:quittung}';
  const an = POSTFAECHER.map(p => 'to:' + p + '@' + DOMAIN);
  const q = 'after:' + abDatum().replace(/-/g, '/') + ' -in:trash -in:spam -in:chats (' + an[0] + ' OR ((' + an.slice(1).join(' OR ') + ') ' + kw + ' -from:' + DOMAIN + '))';
  const threads = GmailApp.search(q, 0, 100), neu = [], tz = 'Europe/Berlin';
  const label = lbl('KUHTIQ Belege/Zu prüfen'), ign = ignorierListe();
  for (const th of threads) {
    let neuImThread = false;
    for (const m of th.getMessages()) {
      if (bekannt.has(m.getId()) || m.getDate() < new Date(abDatum())) continue;
      if (ignoriert(m.getFrom() + ' ' + m.getSubject(), ign)) { bekannt.add(m.getId()); continue; }
      const anAdr = (m.getTo() + ',' + m.getCc()).toLowerCase(), pf = POSTFAECHER.find(p => anAdr.includes(p + '@' + DOMAIN));
      if (!pf || (pf !== POSTFAECHER[0] && m.getFrom().toLowerCase().includes('@' + DOMAIN))) continue;
      const von = m.getFrom(), lief = (eigen(von) && lieferantWeitergeleitet(m.getPlainBody())) || lieferant(von), dat = Utilities.formatDate(m.getDate(), tz, 'yyyy-MM-dd');
      let atts = m.getAttachments({ includeInlineImages: false }).filter(a => /pdf|xml/i.test(a.getContentType()) || /\.(pdf|xml)$/i.test(a.getName()) || (/image\/(jpe?g|png)/i.test(a.getContentType()) && a.getSize() > 30000));
      let blobs = atts.map(a => a.copyBlob().setName(a.getName()));
      if (!blobs.length) blobs = [Utilities.newBlob('<html><head><meta charset="utf-8"></head><body><p style="font:12px Arial;color:#555">Von: ' + esc(von) + '<br>An: ' + esc(m.getTo()) + '<br>Datum: ' + m.getDate() + '<br>Betreff: ' + esc(m.getSubject()) + '</p><hr>' + m.getBody() + '</body></html>', 'text/html', 'mail.html').getAs('application/pdf').setName('E-Mail ' + m.getSubject() + '.pdf')];
      const text = m.getSubject() + '\n' + m.getPlainBody(), bet = betragRaten(text), rnr = rnrRaten(text);
      const vorher = liste.find(x => x.thread === th.getId() && x.msg !== m.getId());
      const art = artRaten(text, atts.length > 0, m.getSubject(), vorher);
      blobs.forEach((b, i) => {
        const fname = sauber(dat + ' ' + lief + ' - ' + b.getName()).slice(0, 150);
        const istPdf = /\.pdf$/i.test(b.getName()) || /pdf/.test(b.getContentType());
        const f = ordner([...EIN, ST.neu], true).createFile(b.setName(istPdf ? fname.replace(/(\.pdf)?$/i, '.pdf') : fname));
        const e2 = { id: m.getId() + '-' + i, msg: m.getId(), thread: th.getId(), datum: dat, von: von, lieferant: lief, betreff: m.getSubject(), postfach: pf + '@' + DOMAIN, datei: f.getId(), dateiname: f.getName(), md5: md5(b), betrag: bet.betrag, waehrung: bet.waehrung, rnr: rnr, art: art, bezug: art === 'verlauf' && vorher ? vorher.id : '', status: 'neu', typ: '', nr: '', notiz: '', erfasst: new Date().toISOString() };
        const dop = liste.find(x => x.md5 && x.md5 === e2.md5); if (dop) e2.dublette = dop.id;
        if (i === 0 && (art === 'rechnung' || art === 'gutschrift') && neu.filter(x => x.analysiert).length < 15) analysieren(e2, false, text);
        dublettePruefen(e2, liste);
        liste.push(e2); neu.push(e2); neuImThread = true;
      });
      bekannt.add(m.getId());
    }
    if (neuImThread) th.addLabel(label);
  }
  if (neu.length) {
    registerSpeichern(liste);
    if (melden) {
      const ich = Session.getEffectiveUser().getEmail();
      const zeilen = neu.map(e2 => '• ' + e2.datum + '  ' + e2.lieferant + '  ' + (e2.betrag ? e2.betrag.toFixed(2).replace('.', ',') + ' ' + e2.waehrung : '') + '  (' + e2.betreff + ')').join('\n');
      GmailApp.sendEmail(ich, neu.length + ' neue' + (neu.length === 1 ? 'r Beleg' : ' Belege') + ' zu prüfen – KUHTIQ Belege', 'Neu eingesammelt:\n\n' + zeilen + '\n\nJetzt prüfen und Belegtyp wählen:\n' + APP, { name: 'KUHTIQ Belege' });
    }
  }
  return neu.length;
}
function setzen(r) {
  const liste = register(), e2 = liste.find(x => x.id === r.id);
  if (!e2) throw new Error('Beleg nicht gefunden');
  ['lieferant', 'datum', 'betrag', 'waehrung', 'typ', 'notiz', 'rnr', 'art', 'label'].forEach(k => { if (r[k] !== undefined) e2[k] = r[k]; });
  if (r.zahlung) e2.zahlung = Object.assign({}, e2.zahlung || {}, r.zahlung);
  const status = r.status || e2.status, f = DriveApp.getFileById(e2.datei);
  if (r.typ && e2.lieferant) PropertiesService.getScriptProperties().setProperty('typ:' + lkey(e2.lieferant), r.typ);
  if (status === 'geprueft' && e2.art && BELEGARTEN.indexOf(e2.art) < 0) {
    const endung = (f.getName().match(/\.[a-z0-9]+$/i) || ['.pdf'])[0];
    const artName = { info: 'Info', mahnung: 'Mahnung', verlauf: 'Korrespondenz' }[e2.art] || 'Sonstiges';
    f.setName(sauber(e2.datum + ' ' + e2.lieferant + ' ' + artName + (e2.rnr ? ' zu ' + e2.rnr : '')) + endung);
    f.moveTo(ordner([...EIN, ST.info, sauber(e2.lieferant) || 'Unbekannt'], true));
  } else if (status === 'geprueft' || status === 'hochgeladen') {
    if (!e2.typ) throw new Error('Bitte einen Belegtyp wählen');
    if (!e2.nr || e2.typAlt !== e2.typ) { e2.nr = liste.filter(x => x.typ === e2.typ && x.nr && x !== e2).reduce((m, x) => Math.max(m, Number(x.nr) || 0), 0) + 1; e2.typAlt = e2.typ; }
    const endung = (f.getName().match(/\.[a-z0-9]+$/i) || ['.pdf'])[0];
    f.setName(sauber(e2.typ + ' ' + String(e2.nr).padStart(3, '0') + ' ' + e2.datum + ' ' + e2.lieferant + (e2.betrag ? ' ' + Number(e2.betrag).toFixed(2).replace('.', ',') + ' ' + (e2.waehrung || 'EUR') : '')) + endung);
    if (status === 'hochgeladen') { if (!e2.hochgeladenAm) e2.hochgeladenAm = r.hochgeladenAm || heute(); f.moveTo(hochOrdner(e2)); }
    else f.moveTo(ordner([...EIN, ST.geprueft, e2.typ], true));
  }
  else if (status === 'aussortiert') f.moveTo(ordner([...EIN, ST.aussortiert], true));
  else if (status === 'neu') f.moveTo(ordner([...EIN, ST.neu], true));
  e2.status = status; e2.dateiname = f.getName(); e2.geaendert = new Date().toISOString();
  if (r.posten) e2.posten = r.posten;
  registerSpeichern(liste);
  if (r.posten) fehlendAendern({ setzen: { id: r.posten, status: 'erledigt', belegId: e2.id, erledigtAm: heute() } });
  if (e2.msg) { try { mailAblegen(e2, liste); } catch (x) { } }
  return e2;
}
function lieferant(von) {
  const m = von.match(/^\s*"?([^"<]+?)"?\s*</), n = m ? m[1].trim() : '';
  const dom = (von.match(/@([^>\s]+)/) || [])[1] || '';
  const teil = dom.split('.').slice(-2, -1)[0] || dom;
  return sauber(n && !/no.?reply|rechnung|invoice|billing|support|service|buchhaltung|accounting|finanz|team|info|kontakt|office|mail|kundenservice|vertrieb|sales/i.test(n) ? n : teil.charAt(0).toUpperCase() + teil.slice(1)).slice(0, 40) || 'Unbekannt';
}
// Weiterleitungen von der eigenen Domain: echten Lieferanten ermitteln (Originalabsender, sonst aus dem PDF).
function eigen(von) { return String(von || '').toLowerCase().includes('@' + DOMAIN); }
function lieferantWeitergeleitet(body) {
  const re = /^[ \t>*]*(?:von|from|absender)\s*:\s*\**\s*(.+)$/gim; let m;
  while ((m = re.exec(String(body || '')))) { const v = m[1].replace(/\*/g, '').trim(); if (/@/.test(v) && !eigen(v)) return lieferant(v); }
  return '';
}
function lieferantAusPdf(t) {
  t = String(t || ''); if (!t) return '';
  const frei = /^(gmail|googlemail|outlook|hotmail|gmx|web|t-online|yahoo|icloud|paypal|google|datev|w3|adobe|microsoft|apple|elster|bzst|europa|bund|sparkasse|ksk)$/i;
  const z = {}, re = /(?:[a-z0-9._%+-]+@|www\.)([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi; let m;
  while ((m = re.exec(t))) { const d = m[1].toLowerCase(); if (d.includes(DOMAIN)) continue; const teil = d.split('.').slice(-2, -1)[0]; if (!teil || frei.test(teil)) continue; z[teil] = (z[teil] || 0) + 1; }
  const best = Object.keys(z).sort((a, b) => z[b] - z[a])[0];
  if (best) {
    const f = t.match(new RegExp('\\b(' + best.replace(/-/g, '[- ]?') + '[A-Za-zÄÖÜäöüß&.\\- ]{0,30}?\\s(?:GmbH(?: & Co\\.? KG)?|SE|AG|KG|UG|OHG|e\\.K\\.|Ltd\\.?|Inc\\.?|LLC|B\\.V\\.|S\\.?A\\.?R\\.?L\\.?))', 'i'));
    return sauber(f ? f[1] : best.charAt(0).toUpperCase() + best.slice(1)).slice(0, 40);
  }
  const g = t.match(/^\s*([A-ZÄÖÜ][A-Za-zÄÖÜäöüß&.\- ]{1,40}\s(?:GmbH(?: & Co\.? KG)?|SE|AG|KG|UG|OHG|e\.K\.|Ltd\.?|Inc\.?|LLC))\b/m);
  return g && !/kuhtiq/i.test(g[1]) ? sauber(g[1]).slice(0, 40) : '';
}
// Bestehende Eingänge von der eigenen Domain nachträglich korrigieren (nur offene).
function lieferantenKorrigieren() {
  const l = register(), aend = [];
  for (const e2 of l) {
    if (e2.status !== 'neu' || !eigen(e2.von)) continue;
    let mt = ''; try { mt = GmailApp.getMessageById(e2.msg).getPlainBody(); } catch (x) { }
    const neu = lieferantWeitergeleitet(mt) || lieferantAusPdf(pdfText(e2.datei));
    if (neu && neu !== e2.lieferant) { aend.push(e2.lieferant + ' → ' + neu + ' (' + e2.betreff + ')'); if (e2.zahlung && (!e2.zahlung.empfaenger || e2.zahlung.empfaenger === e2.lieferant)) e2.zahlung.empfaenger = neu; e2.lieferant = neu; }
  }
  if (aend.length) registerSpeichern(l);
  return aend;
}
function betragRaten(t) {
  const re = /(gesamtbetrag|rechnungsbetrag|gesamtsumme|endbetrag|zu zahlen|amount paid|amount due|total|summe|gesamt|betrag)[^0-9\n€$]{0,25}(€|EUR|USD|US\$|\$)?\s*(-?[0-9]{1,3}(?:[.,\s'][0-9]{3})*[.,][0-9]{2})\s*(€|EUR|USD|\$)?/gi;
  let m, best = null;
  while ((m = re.exec(t))) { const zahl = zahlLesen(m[3]); if (zahl > 0 && (!best || /gesamt|total|zu zahlen|amount/i.test(m[1]))) best = { betrag: zahl, waehrung: /USD|\$/.test((m[2] || '') + (m[4] || '')) ? 'USD' : 'EUR' }; }
  return best || { betrag: null, waehrung: 'EUR' };
}
function zahlLesen(s) { s = s.replace(/[\s']/g, ''); if (/,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); return Math.round(parseFloat(s) * 100) / 100; }
function sauber(s) { return String(s).replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(); }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function lbl(n) { return GmailApp.getUserLabelByName(n) || GmailApp.createLabel(n); }
// Erledigte Belege: Mail aus dem Posteingang nehmen (archivieren) und unter „KUHTIQ Belege/Erledigt“ ablegen – nichts wird gelöscht.
function mailAblegen(e2, liste) {
  const th = GmailApp.getMessageById(e2.msg).getThread();
  const offen = liste.some(x => x.thread === th.getId() && x.status === 'neu');
  if (offen) { th.addLabel(lbl('KUHTIQ Belege/Zu prüfen')); return; }
  th.removeLabel(lbl('KUHTIQ Belege/Zu prüfen'));
  const alt = GmailApp.getUserLabelByName('KUHTIQ Belege/erfasst'); if (alt) th.removeLabel(alt);
  th.addLabel(lbl('KUHTIQ Belege/Erledigt'));
  if (e2.label) th.addLabel(lbl(e2.label));
  th.moveToArchive();
}
function rnrRaten(t) {
  const re = /(?:rechnungs?\s*(?:nummer|nr\.?|no\.?)|rechnung|invoice\s*(?:number|no\.?|#)?|beleg\s*(?:nummer|nr\.?)|receipt\s*(?:number|#)?|bill\s*(?:number|#))\s*[:#]?\s*(?:nr\.?\s*)?([A-Z0-9][A-Z0-9\-\/\.]{3,30})/i;
  const m = t.match(re);
  return m && /\d/.test(m[1]) ? m[1].replace(/[.\-\/]+$/, '') : '';
}
function artRaten(t, anhang, betreff, vorher) {
  if (/mahnung|zahlungserinnerung|payment reminder|overdue|überfällig/i.test(t)) return 'mahnung';
  if (anhang && /gutschrift|credit note|refund|erstattung/i.test(t)) return 'gutschrift';
  if (anhang) return 'rechnung';
  if (vorher && /^\s*(re|aw|fw|fwd|wg)\s*:/i.test(betreff)) return 'verlauf';
  return 'info';
}

// ---------- Analyse (PDF-Text per Texterkennung) & Zahlungen ----------
function pdfText(fileId) {
  try {
    const f = DriveApp.getFileById(fileId);
    if (!/pdf|image/.test(f.getMimeType())) return '';
    const d = Drive.Files.create({ name: 'KUHTIQ-OCR-temp', mimeType: 'application/vnd.google-apps.document' }, f.getBlob(), { ocrLanguage: 'de' });
    const t = DocumentApp.openById(d.id).getBody().getText();
    DriveApp.getFileById(d.id).setTrashed(true);
    return t.slice(0, 30000);
  } catch (x) { return ''; }
}
function analysieren(e2, neuRechnen, mailText, pdfT) {
  const pt = pdfT !== undefined ? pdfT : pdfText(e2.datei);
  let mt = mailText;
  if (mt === undefined && e2.msg) { try { const m = GmailApp.getMessageById(e2.msg); mt = m.getSubject() + '\n' + m.getPlainBody(); } catch (x) { mt = e2.betreff || ''; } }
  if (mt === undefined) mt = e2.betreff || '';
  const t = pt + '\n' + mt;
  if (eigen(e2.von) && (neuRechnen || !e2.lieferant || /^kuhtiq$/i.test(e2.lieferant))) {
    const l2 = lieferantWeitergeleitet(mt) || lieferantAusPdf(pt);
    if (l2) { if (e2.zahlung && (!e2.zahlung.empfaenger || /^kuhtiq$/i.test(e2.zahlung.empfaenger))) e2.zahlung.empfaenger = l2; e2.lieferant = l2; }
  }
  const b = betragRaten(pt); if (b.betrag && (neuRechnen || !e2.betrag)) { e2.betrag = b.betrag; e2.waehrung = b.waehrung; }
  if (!e2.betrag) { const b2 = betragRaten(t); if (b2.betrag) { e2.betrag = b2.betrag; e2.waehrung = b2.waehrung; } }
  if (!e2.rnr || neuRechnen) e2.rnr = rnrRaten(pt) || e2.rnr || rnrRaten(t);
  if (!e2.zahlung || neuRechnen) e2.zahlung = zahlungRaten(t, e2.datum, e2.rnr, e2.lieferant);
  e2.analysiert = true;
}
function analyseNachholen(max) {
  const l = register(); let n = 0;
  for (const e2 of l) { if (n >= max) break; if (!e2.analysiert && (!e2.art || e2.art === 'rechnung' || e2.art === 'gutschrift')) { analysieren(e2, false); n++; } }
  if (n) registerSpeichern(l);
  return n;
}
function tagPlus(datum, n) { const d = new Date(datum + 'T12:00:00'); d.setDate(d.getDate() + n); return Utilities.formatDate(d, 'Europe/Berlin', 'yyyy-MM-dd'); }
function datumLesen(s) { const m = String(s).match(/(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{2,4})/); if (!m) return ''; const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
function ibanOk(i) { if (/^DE/.test(i) && !/^DE\d{20}$/.test(i)) return false; const r = (i.slice(4) + i.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55)); let m = 0; for (const c of r) m = (m * 10 + Number(c)) % 97; return m === 1; }
function zahlungRaten(t, datum, rnr, lieferant) {
  const z = { status: 'offen', weg: 'ueberweisung', faellig: '', skontoProz: 0, skontoBis: '', iban: '', empfaenger: lieferant || '', zweck: rnr ? 'Rechnung ' + rnr : '', quelle: 'automatisch' };
  if (/lastschrift|sepa-?mandat|mandatsreferenz|wird[^.\n]{0,60}(abgebucht|eingezogen)|buchen[^.\n]{0,40}\bab\b|direct debit|bankeinzug/i.test(t)) { z.status = 'automatisch'; z.weg = 'lastschrift'; }
  else if (/(bereits|wurde|ist)\s+(bezahlt|beglichen)|bezahlt\s+(mit|per|über|via)|payment (received|successful|confirmed)|paid (with|on|via|by)|zahlung\s+(ist\s+)?(erhalten|eingegangen)|amount paid|wurde\s+(ihrer|deiner)\s+(kreditkarte|karte)\s+belastet|kreditkarte belastet/i.test(t)) { z.status = 'bezahlt'; z.weg = /paypal/i.test(t) ? 'paypal' : /american express|amex/i.test(t) ? 'amex' : 'karte'; }
  let m;
  if ((m = t.match(/(?:zahlbar|fällig|zu zahlen|zahlungsziel|zahlungsfrist|netto|überweisen|begleichen|due date|payment due)[^\n]{0,50}?(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4})/i))) z.faellig = datumLesen(m[1]);
  else if ((m = t.match(/zahlungsziel[^\n\d]{0,25}(\d{1,3})\s*tag/i)) || (m = t.match(/(\d{1,3})\s*tage?n?\s*(?:rein\s*)?netto/i)) || (m = t.match(/\bnet\s*(\d{1,3})\b/i)) || (m = (t.match(/(?:innerhalb|binnen|within)\s+(?:von\s+)?\d{1,3}\s+(?:tagen|tage|days)/gi) || []).map(x => ({ x: x, i: t.indexOf(x) })).filter(o => !/skonto/i.test(t.slice(Math.max(0, o.i - 40), o.i + o.x.length + 40))).map(o => o.x.match(/(\d{1,3})/))[0])) z.faellig = tagPlus(datum, Number(m[1]));
  else if (/sofort\s+(fällig|zahlbar|ohne abzug)|zahlbar\s+sofort|due (upon|on) receipt/i.test(t)) z.faellig = datum;
  if ((m = t.match(/(\d{1,3})\s*tag[^\n\d]{0,50}?(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*skonto/i))) { z.skontoProz = Number(m[2].replace(',', '.')); z.skontoBis = tagPlus(datum, Number(m[1])); }
  else if ((m = t.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*skonto[^\n\d]{0,60}?(\d{1,3})\s*tag/i))) { z.skontoProz = Number(m[1].replace(',', '.')); z.skontoBis = tagPlus(datum, Number(m[2])); }
  else if ((m = t.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*skonto[^\n]{0,40}?(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4})/i))) { z.skontoProz = Number(m[1].replace(',', '.')); z.skontoBis = datumLesen(m[2]); }
  const ibans = (t.match(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?\b/g) || []).map(x => x.replace(/\s/g, '')).filter(x => x.length >= 15 && x.length <= 34 && x !== 'DE54511500180090978024' && ibanOk(x));
  if (ibans.length) z.iban = ibans[0];
  if (z.status === 'offen' && !z.faellig) z.faellig = tagPlus(datum, 14);
  if (z.status === 'automatisch' && !z.faellig) z.faellig = datum;
  return z;
}
function zahlungSetzen(r) {
  const l = register(), e2 = l.find(x => x.id === r.id);
  if (!e2) throw new Error('Beleg nicht gefunden');
  const z = Object.assign({}, e2.zahlung || {}, r.zahlung || {});
  z.protokoll = (e2.zahlung && e2.zahlung.protokoll) || [];
  if (r.eintrag) z.protokoll.push(Object.assign({ zeit: new Date().toISOString() }, r.eintrag));
  e2.zahlung = z; e2.geaendert = new Date().toISOString();
  registerSpeichern(l);
  return e2;
}
function zahltag() { return Number(PropertiesService.getScriptProperties().getProperty('zahltag') || 5); }
function heute() { return Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd'); }
function naechsterZahltag(ab) { const d = new Date(ab + 'T12:00:00'); while (d.getDay() !== zahltag()) d.setDate(d.getDate() + 1); return Utilities.formatDate(d, 'Europe/Berlin', 'yyyy-MM-dd'); }
function frist(e2) { const z = e2.zahlung || {}; return z.skontoBis && z.skontoBis >= heute() ? z.skontoBis : (z.faellig || e2.datum); }
function zahlBetrag(e2) { const z = e2.zahlung || {}; const b = Number(e2.betrag) || 0; return Math.round((z.skontoBis && z.skontoBis >= heute() && z.skontoProz ? b * (1 - z.skontoProz / 100) : b) * 100) / 100; }
function offeneZahlungen() { return register().filter(e2 => (e2.status === 'geprueft' || e2.status === 'hochgeladen') && (e2.art === 'rechnung' || !e2.art) && e2.zahlung && e2.zahlung.status === 'offen'); }
function geld(n, w) { return Number(n || 0).toFixed(2).replace('.', ',') + (w === 'USD' ? ' $' : ' €'); }
function ddmm(d) { return d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : ''; }
function taeglich() { try { taeglichIntern(); } catch (x) { fehlerMerken('Tagesroutine 7 Uhr', x); throw x; } }
function taeglichIntern() {
  const P = PropertiesService.getScriptProperties(), h = heute(), zt = naechsterZahltag(h), folgender = naechsterZahltag(tagPlus(zt, 1));
  const offen = offeneZahlungen();
  const faelligZahltag = offen.filter(e2 => frist(e2) < folgender).sort((a, b) => frist(a).localeCompare(frist(b)));
  const dringend = offen.filter(e2 => frist(e2) < zt);
  const ich = Session.getEffectiveUser().getEmail();
  const zeile = e2 => '• ' + e2.lieferant + (e2.rnr ? ' (' + e2.rnr + ')' : '') + ': ' + geld(zahlBetrag(e2), e2.waehrung) + ' bis ' + ddmm(frist(e2)) + ((e2.zahlung.skontoBis && e2.zahlung.skontoBis >= h) ? ' – mit ' + e2.zahlung.skontoProz + ' % Skonto' : '') + (e2.zahlung.iban ? '\n   IBAN ' + e2.zahlung.iban : '') + (e2.zahlung.zweck ? ' · Zweck: ' + e2.zahlung.zweck : '');
  const summe = l => geld(l.reduce((s, e2) => s + (e2.waehrung === 'USD' ? 0 : zahlBetrag(e2)), 0));
  if (P.getProperty('zahlmail') !== '0') {
    if (h === zt && faelligZahltag.length) GmailApp.sendEmail(ich, 'Heute überweisen: ' + faelligZahltag.length + ' Rechnung' + (faelligZahltag.length === 1 ? '' : 'en') + ' · ' + summe(faelligZahltag) + ' – KUHTIQ', 'Heute ist Überweisungstag. Fällig bis zum nächsten Zahltag:\n\n' + faelligZahltag.map(zeile).join('\n') + '\n\nSumme: ' + summe(faelligZahltag) + '\n\nIn der App abhaken oder als SEPA-Datei exportieren:\nhttps://kuhtiq.github.io/belege/#/zahlen', { name: 'KUHTIQ Belege' });
    else if (h !== zt && dringend.length && P.getProperty('dringend:' + h) !== '1') { GmailApp.sendEmail(ich, 'Dringend vor dem Zahltag: ' + dringend.length + ' Rechnung' + (dringend.length === 1 ? '' : 'en') + ' – KUHTIQ', 'Diese Rechnungen werden vor dem nächsten Überweisungstag (' + ddmm(zt) + ') fällig bzw. das Skonto läuft ab:\n\n' + dringend.map(zeile).join('\n') + '\n\nhttps://kuhtiq.github.io/belege/#/zahlen', { name: 'KUHTIQ Belege' }); P.setProperty('dringend:' + h, '1'); }
  }
  if (P.getProperty('kalender') !== '0') {
    try {
      const cal = CalendarApp.getDefaultCalendar(), key = 'kal:' + zt, alt = P.getProperty(key);
      let ev = null; if (alt) { try { ev = cal.getEventById(alt); } catch (x) { ev = null; } }
      if (!faelligZahltag.length) { if (ev) { ev.deleteEvent(); P.deleteProperty(key); } }
      else {
        const titel = 'Überweisungen KUHTIQ: ' + faelligZahltag.length + ' · ' + summe(faelligZahltag), text = faelligZahltag.map(zeile).join('\n') + '\n\nhttps://kuhtiq.github.io/belege/#/zahlen';
        if (ev) { ev.setTitle(titel); ev.setDescription(text); }
        else { const s = new Date(zt + 'T09:00:00'), e = new Date(zt + 'T09:30:00'); ev = cal.createEvent(titel, s, e, { description: text }); ev.addPopupReminder(30); P.setProperty(key, ev.getId()); }
      }
    } catch (x) { }
  }
}
function lieferantenAnalyse() {
  const q = 'newer_than:12m -from:' + DOMAIN + ' {subject:rechnung subject:invoice subject:receipt subject:quittung subject:beleg subject:"ihre rechnung" filename:rechnung filename:invoice filename:receipt}';
  const threads = GmailApp.search(q, 0, 400), g = {};
  for (const th of threads) {
    const m = th.getMessages()[0], von = m.getFrom(), adr = ((von.match(/<([^>]+)>/) || [, von])[1] || '').toLowerCase().trim(), dom = adr.split('@')[1] || adr;
    const an = (m.getTo() + ',' + m.getCc()).toLowerCase(), kq = (an.match(new RegExp('[a-z0-9._-]+@' + DOMAIN.replace('.', '\\.'), 'g')) || []).filter((x, i, a) => a.indexOf(x) === i);
    const k = dom; g[k] = g[k] || { domain: dom, absender: adr, name: lieferant(von), anzahl: 0, an: {}, letzte: '' };
    g[k].anzahl++; kq.forEach(x => g[k].an[x] = (g[k].an[x] || 0) + 1);
    const d = Utilities.formatDate(m.getDate(), 'Europe/Berlin', 'yyyy-MM-dd'); if (d > g[k].letzte) g[k].letzte = d;
  }
  return Object.values(g).sort((a, b) => b.anzahl - a.anzahl);
}


// ---------- Nachträge, Dubletten, DATEV-Belegtypen, Hochgeladen, Ignorieren (ab v7) ----------
function md5(blob) { return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, blob.getBytes()).map(b => ('0' + (b & 255).toString(16)).slice(-2)).join(''); }
// Prüfsummen für ältere Belege nachtragen (für die Dubletten-Erkennung).
function md5Nachholen(l, max) {
  const eigeneListe = !l; l = l || register(); let n = 0;
  for (const e2 of l) { if (n >= max) break; if (e2.md5 || !e2.datei) continue; try { e2.md5 = md5(DriveApp.getFileById(e2.datei).getBlob()); } catch (x) { e2.md5 = '-'; } n++; }
  if (n && eigeneListe) registerSpeichern(l);
  return n;
}
function lkey(s) { return String(s || '').toLowerCase().replace(/gmbh|ug|ag|kg|ltd|inc|llc|co\b|&/g, '').replace(/[^a-z0-9äöüß]/g, ''); }
function ignorierListe() { const p = PropertiesService.getScriptProperties().getProperty('ignorieren'); return p ? JSON.parse(p) : IGNORIEREN_STD; }
function ignoriert(t, ign) { t = String(t || '').toLowerCase(); return (ign || ignorierListe()).some(x => x && t.indexOf(x) >= 0); }
// Belegtyp-Vorschlag: zuerst wie zuletzt beim selben Lieferanten, sonst nach Regeln (DATEV-Reiter).
function typRaten(e2) {
  const t = (e2.lieferant + ' ' + e2.von + ' ' + e2.betreff + ' ' + e2.dateiname).toLowerCase();
  if (/hotel|premier inn|\bdb\b|deutsche bahn|bahn\.de|bahncard|flug|lufthansa|eurowings|ryanair|\baral\b|\bshell\b|\besso\b|tankstelle|tanken|parkhaus|parken|taxi|\buber\b|mietwagen|sixt|europcar/.test(t)) return 'Reisekosten';
  if (/zoll|einfuhr|eust|unicon|logistic|spedition|\bups\b|dhl|dpd|fedex|gls|hermes|guangdong|shenzhen|alibaba|1688|ig commerce|gülcan|guelcan|material|wareneingang/.test(t)) return 'Rechnungseingang';
  if (/\bkasse\b|barbeleg|kassenbon/.test(t)) return 'Kasse';
  if (/google|openai|chatgpt|\bmeta\b|facebook|instagram|shopify|steuer|kanzlei|heidinger|anwalt|rechtsanw|patent|ullrich|naumann|marke|telekom|vodafone|software|\babo\b|abonnement|lizenz|händlerbund|haendlerbund|versicherung|druck|briefheld|handschrift|amazervice|winninghunter|ihk|beitrag|gebühr|canva|adobe|microsoft/.test(t)) return 'Betriebsausgaben';
  if (/american express|amex|kontoauszug/.test(t)) return 'Sonstige';
  return '';
}
function vorschlaege(l) {
  const P = PropertiesService.getScriptProperties().getProperties();
  l.forEach(e2 => { if (!e2.typ && (e2.status === 'neu')) { e2.typVorschlag = P['typ:' + lkey(e2.lieferant)] || typRaten(e2); e2.typQuelle = P['typ:' + lkey(e2.lieferant)] ? 'lieferant' : (e2.typVorschlag ? 'regel' : ''); } });
  return l;
}
function datumRaten(t) {
  const m = String(t || '').match(/(?:rechnungsdatum|belegdatum|leistungsdatum|invoice date|date of issue|datum|date)\s*:?\s*(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4})/i);
  return m ? datumLesen(m[1]) : '';
}
// Weiche Dubletten-Prüfung: gleiche Rechnungsnummer und gleicher Betrag.
function dublettePruefen(e2, l) {
  if (e2.dublette || !e2.rnr) return;
  const d = l.find(x => x !== e2 && x.status !== 'aussortiert' && x.rnr && x.rnr.toLowerCase() === e2.rnr.toLowerCase() && (!x.betrag || !e2.betrag || Math.abs(x.betrag - e2.betrag) < 0.01));
  if (d) e2.dublette = d.id;
}
// Nachgereichter Beleg (aus der App hochgeladen oder im Drive-Ordner „Nachträge“ abgelegt).
function nachtragAnlegen(blob, l, bezahlt) {
  md5Nachholen(l, 400);
  const h = md5(blob), gleich = l.find(x => x.md5 === h);
  if (gleich) return { doppelt: { id: gleich.id, lieferant: gleich.lieferant, datum: gleich.datum, status: gleich.status, dateiname: gleich.dateiname } };
  const orig = blob.getName() || 'Beleg.pdf';
  const f = ordner([...EIN, ST.neu], true).createFile(blob);
  const pt = pdfText(f.getId());
  const stamm = sauber(orig.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g, '')).slice(0, 40);
  const e2 = { id: 'n' + Utilities.getUuid().replace(/-/g, '').slice(0, 14), msg: '', thread: '', datum: datumRaten(pt) || heute(), von: '', lieferant: lieferantAusPdf(pt) || stamm || 'Unbekannt', betreff: 'Nachgereicht: ' + orig, postfach: 'Nachtrag', datei: f.getId(), dateiname: '', md5: h, betrag: null, waehrung: 'EUR', rnr: '', art: /gutschrift|credit note|erstattung/i.test(pt) ? 'gutschrift' : 'rechnung', bezug: '', status: 'neu', typ: '', nr: '', notiz: '', quelle: 'nachtrag', erfasst: new Date().toISOString() };
  analysieren(e2, true, orig, pt);
  if (bezahlt && e2.zahlung) { e2.zahlung.status = 'bezahlt'; e2.zahlung.quelle = 'nachtrag'; }
  const endung = (orig.match(/\.[a-z0-9]+$/i) || ['.pdf'])[0];
  f.setName(sauber(e2.datum + ' ' + e2.lieferant + ' - ' + orig.replace(/\.[a-z0-9]+$/i, '')).slice(0, 150) + endung);
  e2.dateiname = f.getName();
  dublettePruefen(e2, l);
  l.push(e2);
  return { eintrag: e2 };
}
function nachtraegeOrdner() {
  const d = ordner([...EIN, NACHTRAG], true), it = d.getFiles(), l = register(); let n = 0;
  const start = Date.now();
  while (it.hasNext() && Date.now() - start < 240000) {
    const f = it.next();
    if (!/pdf|image|xml/i.test(f.getMimeType())) continue;
    const x = nachtragAnlegen(f.getBlob().setName(f.getName()), l, /bezahlt|erledigt/i.test(f.getName()));
    if (x.doppelt) f.moveTo(ordner([...EIN, NACHTRAG, 'Doppelt – schon vorhanden'], true)); else { f.setTrashed(true); n++; }
  }
  if (n) registerSpeichern(l);
  return n;
}
function quartal(d) { return 'Q' + (Math.floor((Number(String(d).slice(5, 7)) - 1) / 3) + 1); }
function hochOrdner(e2) { return ordner([...EIN, ST.hochgeladen, String(e2.datum).slice(0, 4), quartal(e2.datum), e2.typ || 'Ohne Typ'], true); }
// Belege als „zu DATEV hochgeladen“ markieren (oder zurück nach „Bereit für DATEV“).
function hochgeladen(ids, datum, zurueck) {
  const l = register(); let n = 0;
  for (const id of ids) {
    const e2 = l.find(x => x.id === id); if (!e2) continue;
    const f = DriveApp.getFileById(e2.datei);
    if (zurueck) { if (e2.status !== 'hochgeladen') continue; f.moveTo(ordner([...EIN, ST.geprueft, e2.typ], true)); e2.status = 'geprueft'; e2.hochgeladenAm = ''; }
    else { if (e2.status !== 'geprueft' || BELEGARTEN.indexOf(e2.art || 'rechnung') < 0 || !e2.typ) continue; f.moveTo(hochOrdner(e2)); e2.status = 'hochgeladen'; e2.hochgeladenAm = datum || heute(); }
    e2.geaendert = new Date().toISOString(); n++;
  }
  if (n) registerSpeichern(l);
  return n;
}
// ---------- Fehlende Belege (Bank-/Amex-Posten ohne Beleg, ab v8) ----------
function fehlendListe() { const f = datei([...EIN, FEHLEND]); return f ? JSON.parse(f.getBlob().getDataAsString('UTF-8')) : []; }
function fehlendSpeichern(l) { const t = JSON.stringify(l); schreiben([...EIN, FEHLEND], Utilities.newBlob(t, 'application/json', FEHLEND), t); }
// neu: Liste neuer Posten (gleiche id wird übersprungen); setzen: {id, ...Felder}; loeschen: id
function fehlendAendern(r) {
  const l = fehlendListe(); let geaendert = false;
  (r.neu || []).forEach(p => { if (!p || l.some(x => x.id === p.id)) return; l.push(Object.assign({ id: 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), status: 'offen', erfasst: heute() }, p)); geaendert = true; });
  if (r.setzen) { const p = l.find(x => x.id === r.setzen.id); if (p) { Object.keys(r.setzen).forEach(k => { if (k !== 'id') p[k] = r.setzen[k]; }); p.geaendert = new Date().toISOString(); geaendert = true; } }
  if (r.loeschen) { const i = l.findIndex(x => x.id === r.loeschen); if (i >= 0) { l.splice(i, 1); geaendert = true; } }
  if (geaendert) fehlendSpeichern(l);
  return l;
}
`;
let SRV = null;
const SYNC = { state: 'aus', last: null, err: '', busy: null, timer: null };
const srvOk = () => !!(SRV && SRV.url && SRV.key);
const stripSaved = d => { const c = { ...d }; delete c.savedAt; return c; };
const stj = o => JSON.stringify(o);
function codeLesen(t) { t = String(t || '').trim(); const k = t.match(/^([A-Za-z0-9_-]{30,})\.([A-Za-z0-9]{20,})$/); if (k) return { url: 'https://script.google.com/macros/s/' + k[1] + '/exec', key: k[2] }; const m = t.match(/^(https:\/\/script\.google\.com\/[^\s#]+\/exec)#([A-Za-z0-9]{20,})$/); return m ? { url: m[1], key: m[2] } : null; }
const codeVon = c => c.url + '#' + c.key;
async function srv(cmd, data = {}) {
  let r;
  try { r = await fetch(SRV.url, { method: 'POST', body: JSON.stringify({ ...data, cmd, key: SRV.key }) }); } catch (e) { throw new Error(navigator.onLine === false ? 'Keine Internetverbindung' : 'Server nicht erreichbar'); }
  let j; try { j = await r.json(); } catch { throw new Error('Server antwortet nicht richtig (Web-App für „Jeder“ freigegeben?)'); }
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
      let merged, loc;
      for (let versuch = 0; ; versuch++) {
        loc = JSON.parse(stj(DB.data));
        const g = await srv('get', { pfad: [DATAFILE] }), base = await kvGet('syncBase');
        if (g.data) {
          const rem = JSON.parse(g.data);
          const re = num(rem.epoche), le = num(loc.epoche);
          merged = migrate(re > le ? rem : le > re ? loc : (!base && !loc.belege.length) ? rem : mergeData(base, loc, rem));
          if (stj(stripSaved(merged)) === stj(stripSaved(rem))) break;
        } else merged = loc;
        merged.savedAt = new Date().toISOString();
        const p = await srv('put', { pfad: [DATAFILE], text: stj(merged), ver: g.ver });
        if (!p.konflikt) break;
        if (versuch >= 3) throw new Error('Daten wurden gleichzeitig geändert, bitte erneut abgleichen');
      }
      await kvSet('syncBase', JSON.parse(stj(merged)));
      let nochmal = false;
      if (stj(stripSaved(DB.data)) !== stj(stripSaved(loc))) { merged = mergeData(loc, DB.data, merged); nochmal = true; }
      const changed = stj(stripSaved(merged)) !== stj(stripSaved(DB.data));
      DB.data = merged; await kvSet('data', DB.data);
      doppelteNummernWarnen();
      if (changed && FS.ok) { try { await folderWrite(); } catch { } }
      SYNC.state = 'ok'; SYNC.last = new Date(); SYNC.err = '';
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
  for (const b of DB.data.belege.filter(x => x.nummer)) { try { if (!(await srv('gibts', { pfad: pdfPfad(b) })).ja) { await srvPdf(b, await pdfBlob(b)); n++; } } catch (e) { return toast('Fehler bei ' + pdfName(b) + ': ' + e.message, true); } }
  toast(n ? n + ' PDF(s) in Google Drive › KUHTIQ Belege abgelegt.' : 'Alle PDFs liegen schon in Google Drive.');
}
async function srvVerbinden(code) {
  const c = codeLesen(code);
  if (!c) return toast('Das ist kein gültiger Verbindungscode. Er sieht so aus: https://script.google.com/…/exec#Schlüssel', true);
  const alt = SRV; SRV = c;
  try { const j = await srv('ping'); await kvSet('server', c); toast('Verbunden mit Google Drive von ' + j.konto + '.'); route(); await syncNow(); }
  catch (e) { SRV = alt; toast('Verbindung fehlgeschlagen: ' + e.message, true); }
}
async function verbindenAusHash() {
  const vm = location.hash.match(/^#verbinden=(.+)$/); if (!vm) return;
  history.replaceState(null, '', location.pathname + '#/einstellungen');
  const c = codeLesen(decodeURIComponent(vm[1]));
  if (!c) { toast('Der Verbindungslink ist ungültig.', true); return route(); }
  if (!srvOk() || SRV.url !== c.url || SRV.key !== c.key) await kvSet('syncBase', null);
  await srvVerbinden(codeVon(c));
}
function neuerSchluessel() { const a = new Uint8Array(24); crypto.getRandomValues(a); return Array.from(a, x => 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 57]).join(''); }
async function serverCode() { let k = await kvGet('serverKeyNeu'); if (!k) { k = neuerSchluessel(); await kvSet('serverKeyNeu', k); } return SERVER_GS.replace('__KEY__', k); }
function geraeteLink() { const id = (SRV.url.match(/\/macros\/s\/([^/]+)\/exec$/) || [])[1]; return location.origin + location.pathname + '#verbinden=' + (id ? id + '.' + SRV.key : encodeURIComponent(codeVon(SRV))); }
function qrZeigen() {
  const el = $('#qr'); if (!el || !srvOk()) return;
  const mal = () => { el.innerHTML = ''; try { new QRCode(el, { text: geraeteLink(), width: 200, height: 200, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.L }); } catch (e) { el.textContent = 'QR-Code konnte nicht erzeugt werden – bitte den Link nutzen.'; } };
  if (window.QRCode) return mal();
  const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js'; sc.onload = mal; document.head.appendChild(sc);
}
function syncSettingsHtml() {
  if (srvOk()) return `<h2>Abgleich Handy ↔ PC</h2><div class="card">
    <p style="margin-top:0"><span class="dot ok"></span>Dieses Gerät gleicht automatisch über Ihr Google Drive ab (Ordner <b>KUHTIQ Belege</b>) – nach jeder Änderung, beim Öffnen und jede Minute. Keine Anmeldung nötig. Abgeschlossene PDFs landen dort ebenfalls, sortiert nach Belegart › Jahr.</p>
    <div class="sync" style="margin-bottom:10px"></div>
    <button class="btn pri" data-act="sync">Jetzt abgleichen</button> <button class="btn" data-act="pdf-drive">Alle PDFs in Google Drive ablegen</button>
    <h3 style="margin:18px 0 6px;font-size:15px">Weiteres Gerät verbinden</h3>
    <p class="small muted" style="margin-top:0">QR-Code mit der Handy-Kamera scannen – oder den Link auf dem anderen Gerät öffnen. Den Link nur an eigene Geräte geben.</p>
    <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center"><div id="qr" style="background:#fff;padding:8px;border-radius:8px"></div>
    <div style="flex:1;min-width:220px"><input readonly value="${esc(geraeteLink())}" onclick="this.select()"><button class="btn" style="margin-top:8px" data-act="link-kopieren">Link kopieren</button>
    <button class="btn danger" style="margin-top:8px" data-act="srv-trennen">Dieses Gerät trennen</button></div></div>
  </div>`;
  return `<h2>Abgleich Handy ↔ PC</h2><div class="card">
    <p style="margin-top:0"><span class="dot"></span>Dieses Gerät gleicht noch nicht ab.</p>
    <p><b>Schon eingerichtet?</b> Verbindungscode hier einfügen (oder auf dem PC unter Einstellungen den QR-Code scannen):</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="srvcode" placeholder="https://script.google.com/macros/s/…/exec#…" style="flex:1;min-width:220px"><button class="btn pri" data-act="srv-verbinden">Verbinden</button></div>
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

// ---------- Eingangsbelege (eingesammelt vom Server aus Gmail) ----------
const EIN = { liste: null, laden: false, err: '', filter: 'neu', ab: '', zeit: 0 };
const EIN_TYPEN_STD = ['Rechnungseingang', 'Betriebsausgaben', 'Rechnungsausgang', 'Kasse', 'Reisekosten', 'Sonstige'];
const EIN_TYPEN_HILFE = { Rechnungseingang: 'Ware, Material, Fremdleistung für Aufträge/Weiterverkauf, Versand, Zoll', Betriebsausgaben: 'Software, Abos, Beratung, Steuer, Anwalt, Marke, Werbung, Büro, Gebühren', Rechnungsausgang: 'eigene Ausgangsrechnungen', Kasse: 'Barquittungen', Reisekosten: 'Hotel, Bahn, Flug, Tanken unterwegs', Sonstige: 'Amex-Abrechnungen, Kontoauszüge, Verträge' };
const einTypen = () => (S().eingang && S().eingang.typen && S().eingang.typen.includes('Rechnungseingang') ? S().eingang.typen : EIN_TYPEN_STD);
const eingeordnet = e => e.status === 'geprueft' || e.status === 'hochgeladen';
let EINAUSW = new Set();
const RNR_RE = /(?:rechnungs?\s*(?:nummer|nr\.?|no\.?)|rechnung|invoice\s*(?:number|no\.?|#)?|beleg\s*(?:nummer|nr\.?)|receipt\s*(?:number|#)?|bill\s*(?:number|#))\s*[:#]?\s*(?:nr\.?\s*)?([A-Z0-9][A-Z0-9\-\/\.]{3,30})/i;
const einRnr = e => { if (e.rnr) return e.rnr; const m = String(e.betreff || '').match(RNR_RE); return m && /\d/.test(m[1]) ? m[1].replace(/[.\-\/]+$/, '') : ''; };
const einMail = e => ((String(e.von).match(/<([^>]+)>/) || [, e.von])[1] || '').toLowerCase().trim();
let EINQ = '';
const EIN_ARTEN = { rechnung: 'Rechnung / Beleg', gutschrift: 'Gutschrift / Erstattung', mahnung: 'Mahnung / Zahlungserinnerung', info: 'Nur Info (z. B. Abbuchung, Versand)', verlauf: 'E-Mail-Verlauf zu einer Rechnung' };
const EIN_ARTKURZ = { rechnung: 'Rechnung', gutschrift: 'Gutschrift', mahnung: 'Mahnung', info: 'Info', verlauf: 'Verlauf' };
const einArt = e => e.art || (/^E-Mail /.test(String(e.dateiname).replace(/^\S+ \S+ - /, '')) || /- E-Mail /.test(e.dateiname) ? 'info' : 'rechnung');
const istBeleg = e => ['rechnung', 'gutschrift'].includes(einArt(e));
const einLabelFuer = e => ((S().eingang || {}).labels || {})[norm(e.lieferant)] || '';
const einBetrag = e => e.betrag === null || e.betrag === undefined || e.betrag === '' ? '–' : (e.waehrung === 'USD' ? '$ ' + fmt(e.betrag) : eur(e.betrag));
async function einLaden(sammeln) {
  if (!srvOk() || EIN.laden) return;
  EIN.laden = true; if (location.hash.startsWith('#/eingang')) route();
  try {
    const j = await srv(sammeln ? 'eingangSammeln' : 'eingang', sammeln && $('#einab')?.value ? { ab: $('#einab').value } : {});
    EIN.liste = j.liste || []; EIN.ab = j.ab || ''; if (j.ignorieren) EIN.ignorieren = j.ignorieren; if (j.fehlend) HZ.fehlend = j.fehlend; EIN.err = ''; EIN.zeit = Date.now();
    setTimeout(oneDriveSpiegeln, 300);
    if (sammeln) toast(j.neu ? `${j.neu} neue${j.neu === 1 ? 'r Beleg' : ' Belege'} eingesammelt.` : 'Keine neuen Belege gefunden.');
  } catch (e) { EIN.err = /Unbekannter Befehl/.test(e.message) ? 'Der Server muss noch aktualisiert werden (neue Version bereitstellen).' : e.message; if (sammeln) toast(EIN.err, true); }
  EIN.laden = false; einBadge();
  if (location.hash.startsWith('#/eingang') || location.hash.startsWith('#/hinzu') || location.hash.startsWith('#/uebersicht') || !location.hash || location.hash === '#/') { const ae = document.activeElement; if (!(ae && ae.matches && ae.matches('input,textarea,select')) && $('#modal').hidden) route(); }
}
function einBadge() { const n = (EIN.liste || []).filter(e => e.status === 'neu').length; document.querySelectorAll('.badge').forEach(b => { b.textContent = n || ''; b.hidden = !n; }); }
function viewEingang() {
  if (!srvOk()) return `<h1>Eingangsbelege</h1><div class="empty">Dafür muss zuerst der Abgleich eingerichtet sein (Einstellungen › Abgleich Handy ↔ PC).</div>`;
  if (!EIN.liste && !EIN.laden && !EIN.err) setTimeout(() => einLaden(), 0);
  const l = EIN.liste || [], f = EIN.filter;
  const inTab = (e, k) => k === 'alle' || (k === 'neu' && e.status === 'neu') || (k === 'aussortiert' && e.status === 'aussortiert') || (k === 'geprueft' && e.status === 'geprueft' && istBeleg(e)) || (k === 'hochgeladen' && e.status === 'hochgeladen') || (k === 'info' && e.status === 'geprueft' && !istBeleg(e));
  const cnt = k => l.filter(e => inTab(e, k)).length;
  const qn = norm(EINQ);
  const rows = l.filter(e => inTab(e, f) && (!qn || norm([e.lieferant, e.betreff, einRnr(e), e.dateiname, e.notiz, e.typ, fmt(e.betrag), dde(e.datum)].join(' ')).includes(qn))).sort((a, b) => (b.datum + b.erfasst).localeCompare(a.datum + a.erfasst));
  const sum = rows.filter(e => e.waehrung !== 'USD' && istBeleg(e)).reduce((s2, e) => s2 + num(e.betrag), 0);
  const chip = e => (e.dublette && e.status === 'neu' ? '<span class="chip storniert">doppelt?</span> ' : '') + chip0(e);
  const chip0 = e => e.status === 'hochgeladen' ? `<span class="chip abgerechnet">${esc(e.typ)} · bei DATEV</span>` : e.status === 'geprueft' && !istBeleg(e) ? `<span class="chip">${EIN_ARTKURZ[einArt(e)]}</span>` : e.status === 'neu' && !istBeleg(e) ? `<span class="chip offen">prüfen · ${EIN_ARTKURZ[einArt(e)]}?</span>` : e.status === 'geprueft' ? `<span class="chip bezahlt">${esc(e.typ)} ${String(e.nr).padStart(3, '0')}</span>${einArt(e) === 'rechnung' && e.zahlung ? (e.zahlung.status === 'offen' ? ' <span class="chip offen">zu zahlen</span>' : e.zahlung.status === 'automatisch' ? ' <span class="chip">Lastschrift</span>' : ' <span class="chip bezahlt">bezahlt</span>') : ''}` : e.status === 'hochgeladen' ? `<span class="chip abgerechnet">bei DATEV</span>` : e.status === 'aussortiert' ? '<span class="chip storniert">aussortiert</span>' : '<span class="chip offen">prüfen</span>';
  return `<div class="bar"><h1 style="margin:0">Eingangsbelege</h1><span class="grow"></span><a class="btn" href="#/hinzu">+ Beleg hinzufügen</a><button class="btn pri" data-act="ein-sammeln" ${EIN.laden ? 'disabled' : ''}>${EIN.laden ? 'Lädt …' : 'Jetzt einsammeln'}</button></div>
  <div class="bar"><input class="search" placeholder="Suchen: Lieferant, Rechnungsnr., Betrag …" value="${esc(EINQ)}" data-f="einq"></div>
  <div class="tabs" style="margin-bottom:14px">${[['neu', 'Zu prüfen'], ['geprueft', 'Bereit für DATEV'], ['hochgeladen', 'Bei DATEV'], ['info', 'Info & Verlauf'], ['aussortiert', 'Aussortiert'], ['alle', 'Alle']].map(([k, t]) => `<a href="#/eingang" data-act="ein-filter" data-f="${k}" class="${f === k ? 'on' : ''}">${t}${k !== 'alle' ? ` (${cnt(k)})` : ''}</a>`).join('')}</div>
  ${EIN.err ? `<div class="banner" style="background:#f6dedb;border-color:#e3b3ad">${esc(EIN.err)}</div>` : ''}
  ${!EIN.liste ? `<div class="empty">${EIN.laden ? 'Belege werden geladen …' : 'Noch nichts geladen.'}</div>` : rows.length ? `${f === 'geprueft' ? `<div class="banner">Nach dem Hochladen zu DATEV Unternehmen online: Belege anhaken und <button class="btn sm pri" data-act="ein-hoch">Als hochgeladen markieren</button> <button class="btn sm" data-act="ein-alle">alle an/aus</button><br><span class="small muted">Sie wandern dann nach „3 Hochgeladen › Jahr › Quartal › Belegtyp“.</span></div>` : ''}<table class="list"><thead><tr>${f === 'geprueft' ? '<th></th>' : ''}<th>Datum</th><th>Lieferant</th><th class="hide-m">Betreff</th><th class="hide-m">Postfach</th><th class="r">Betrag</th><th>Status</th></tr></thead><tbody>
  ${rows.map(e => `<tr data-ein="${esc(e.id)}">${f === 'geprueft' ? `<td style="width:28px"><input type="checkbox" data-act="ein-ausw" data-id="${esc(e.id)}" ${EINAUSW.has(e.id) ? 'checked' : ''}></td>` : ''}<td class="mono">${dde(e.datum)}</td><td>${esc(e.lieferant)}</td><td class="hide-m small">${esc(e.betreff)}</td><td class="hide-m small muted">${esc(String(e.postfach).split('@')[0])}</td><td class="r mono">${einBetrag(e)}</td><td>${chip(e)}</td></tr>`).join('')}
  </tbody></table><p class="small muted">Summe der angezeigten Belege in Euro: <b>${eur(sum)}</b></p>` : `<div class="empty">${f === 'neu' ? 'Keine neuen Belege – alles geprüft.' : 'Keine Belege in dieser Ansicht.'}</div>`}
  <p class="small muted">Eingesammelt werden Rechnungen an invoice@, office@, vertrieb@ und einkauf@ seit ${EIN.ab ? dde(EIN.ab) : '–'} – automatisch alle 15 Minuten. Bei neuen Belegen kommt eine Benachrichtigung per Mail. Rechnungen aus Portalen (z. B. Alibaba) einfach an invoice@kuhtiq.de weiterleiten. Belege, die nicht per Mail kamen (Foto, PDF vom PC), im Reiter „Belege“ hinzufügen – doppelte erkennt die App.</p>`;
}
async function einOeffnen(id) {
  const e = (EIN.liste || []).find(x => x.id === id); if (!e) return;
  const vor = !e.typ && (EIN.liste || []).filter(x => x !== e && x.status === 'geprueft' && einMail(x) && einMail(x) === einMail(e)).sort((a, b) => String(b.geaendert).localeCompare(String(a.geaendert)))[0];
  const typV = e.typ || (vor && vor.typ) || e.typVorschlag || '', liefV = vor && e.status === 'neu' ? vor.lieferant : e.lieferant;
  const typen = [...einTypen(), ...(e.typ && !einTypen().includes(e.typ) ? [e.typ] : [])], opt = typen.map(t => `<option ${t === typV ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const ez = e.zahlung || { status: 'offen', faellig: '' };
  modal(`<div class="bar" style="margin-bottom:8px"><h2 style="margin:0">${esc(e.lieferant)} · ${dde(e.datum)}</h2><span class="grow"></span><button class="btn" data-m="close">Schließen</button></div>
  <div class="einbox"><div class="einprev" id="einprev"><div class="empty">PDF wird geladen …</div></div>
  <form class="grid" id="einf" style="align-content:start">
    <div class="small muted">${esc(e.betreff)}<br>an ${esc(e.postfach)} · ${esc(e.von)}</div>
    <div><label>Was ist das?</label><select name="art">${Object.entries(EIN_ARTEN).map(([k, t]) => `<option value="${k}" ${k === einArt(e) ? 'selected' : ''}>${t}</option>`).join('')}</select>${e.status === 'neu' && e.art ? '<div class="small muted" style="margin-top:3px">Vorschlag der App – bitte prüfen</div>' : ''}${e.bezug ? (() => { const b = (EIN.liste || []).find(x => x.id === e.bezug); return b ? `<div class="small muted" style="margin-top:3px">Gehört vermutlich zu: ${esc(b.lieferant)} ${esc(einRnr(b))} vom ${dde(b.datum)}</div>` : ''; })() : ''}</div>
    <div id="eintypbox"><label>Belegtyp (für DATEV)</label><select name="typ"><option value="">– bitte wählen –</option>${opt}</select>${vor ? `<div class="small muted" style="margin-top:3px">Vorschlag wie beim letzten Beleg von ${esc(vor.lieferant)}</div>` : !e.typ && e.typVorschlag ? `<div class="small muted" style="margin-top:3px">Vorschlag ${e.typQuelle === 'lieferant' ? 'wie bisher bei diesem Lieferanten' : 'nach Regel'} – bitte prüfen</div>` : ''}<div class="small muted" id="einTypHilfe" style="margin-top:3px"></div></div>
    ${e.dublette ? (() => { const d = (EIN.liste || []).find(x => x.id === e.dublette); return `<div class="banner" style="background:#fbecd0;border-color:#e8c98a">Möglicherweise doppelt${d ? `: schon vorhanden als ${esc(d.lieferant)} ${esc(einRnr(d))} vom ${dde(d.datum)} (${d.status === 'aussortiert' ? 'aussortiert' : d.status === 'neu' ? 'zu prüfen' : 'abgelegt'})` : ''}. Dann bitte „Aussortieren“.</div>`; })() : ''}
    <div class="grid g2"><div><label>Lieferant</label><input name="lieferant" value="${esc(liefV)}"></div>
    <div><label>Rechnungsnummer</label><input name="rnr" value="${esc(einRnr(e))}"></div></div>
    <div class="grid g2"><div><label>Belegdatum</label><input type="date" name="datum" value="${esc(e.datum)}"></div>
    <div><label>Betrag brutto</label><div style="display:flex;gap:6px"><input name="betrag" inputmode="decimal" value="${e.betrag === null || e.betrag === undefined ? '' : fmt(e.betrag)}" style="flex:1"><select name="waehrung" style="width:auto">${['EUR', 'USD'].map(w => `<option ${w === (e.waehrung || 'EUR') ? 'selected' : ''}>${w}</option>`).join('')}</select></div></div></div>
    <fieldset id="einzahlbox" class="zbox"><legend>Zahlung</legend>
      <div class="grid g2"><div><label>Status</label><select name="zstatus">${[['offen', 'Offen – überweisen'], ['automatisch', 'Lastschrift / wird abgebucht'], ['bezahlt', 'Bereits bezahlt']].map(([k, t]) => `<option value="${k}" ${k === ez.status ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div><label>Fällig am</label><input type="date" name="zfaellig" value="${esc(ez.faellig || '')}"></div></div>
      <div class="grid g2"><div><label>Skonto %</label><input name="zskonto" inputmode="decimal" value="${ez.skontoProz ? fmt(ez.skontoProz) : ''}" placeholder="z. B. 2"></div><div><label>Skonto bis</label><input type="date" name="zskontobis" value="${esc(ez.skontoBis || '')}"></div></div>
      <div class="grid g2"><div><label>IBAN Empfänger</label><input name="ziban" value="${esc(ibanFmt(ez.iban || ''))}" placeholder="nur bei Überweisung"></div><div><label>Verwendungszweck</label><input name="zzweck" value="${esc(ez.zweck || (einRnr(e) ? 'Rechnung ' + einRnr(e) : ''))}"></div></div>
      <div class="grid g2"><div><label>Bezahlt über</label><select name="zkonto">${zahlKonten().map(k => `<option ${k === (ez.konto || zahlKontoStd(ez)) ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div><div style="align-self:end">${e.status !== 'aussortiert' ? '<button type="button" class="btn sm" data-act="ein-analyse" data-id="' + esc(e.id) + '">PDF neu auslesen</button>' : ''}</div></div>
      ${ez.quelle === 'automatisch' && e.status === 'neu' ? '<div class="small muted">Zahlungsangaben automatisch aus der Rechnung gelesen – bitte kurz prüfen.</div>' : ''}
    </fieldset>
    <div><label>Notiz (optional)</label><input name="notiz" value="${esc(e.notiz || '')}"></div>
    <div><label>Zusätzliches Gmail-Label (optional, z. B. „Heidinger“)</label><input name="label" list="einlabels" value="${esc(e.label || einLabelFuer(e))}" placeholder="wird beim Ablegen an die Mail gehängt"><datalist id="einlabels">${[...new Set(Object.values((S().eingang || {}).labels || {}))].map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
    ${e.thread ? `<a class="small" href="https://mail.google.com/mail/u/?authuser=${encodeURIComponent(S().mail.absender || '')}#all/${esc(e.thread)}" target="_blank" rel="noopener">Mail in Gmail öffnen ↗</a>` : ''}
    ${eingeordnet(e) ? `<div class="small muted">Abgelegt als: ${esc(e.dateiname)}${e.status === 'hochgeladen' ? ` · zu DATEV hochgeladen am ${dde(e.hochgeladenAm)} <button type="button" class="btn sm" data-act="ein-hoch-zurueck" data-id="${esc(e.id)}">doch nicht hochgeladen</button>` : ''}</div>` : ''}
  </form></div>
  <div class="actions">${e.status !== 'neu' ? '<button class="btn" data-m="neu" style="margin-right:auto">Zurück zu „Zu prüfen“</button>' : ''}${e.status !== 'aussortiert' ? '<button class="btn danger" data-m="aussortiert">Aussortieren</button>' : ''}<button class="btn pri" data-m="geprueft">${eingeordnet(e) ? 'Änderungen speichern' : 'Geprüft – ablegen'}</button></div>`,
    async act => {
      const fd = Object.fromEntries(new FormData($('#einf')));
      const beleg = ['rechnung', 'gutschrift'].includes(fd.art);
      if (act === 'geprueft' && beleg && !fd.typ) return toast('Bitte einen Belegtyp wählen.', true);
      const lab = String(fd.label || '').trim();
      if (lab !== einLabelFuer({ lieferant: fd.lieferant || e.lieferant })) { S().eingang = { ...(S().eingang || {}), labels: { ...((S().eingang || {}).labels || {}), [norm(fd.lieferant || e.lieferant)]: lab } }; save(); }
      const betrag = String(fd.betrag).trim() === '' ? null : num(fd.betrag);
      try {
        const j = await srv('eingangSetzen', { id: e.id, status: act === 'geprueft' && e.status === 'hochgeladen' && beleg ? 'hochgeladen' : act, typ: fd.typ, lieferant: fd.lieferant.trim() || e.lieferant, datum: fd.datum || e.datum, betrag, waehrung: fd.waehrung, notiz: fd.notiz, rnr: fd.rnr.trim(), art: fd.art, label: lab, zahlung: fd.art === 'rechnung' ? zahlAusForm(fd, e) : undefined });
        EIN.liste = j.liste; if (j.fehlend) HZ.fehlend = j.fehlend; setTimeout(oneDriveSpiegeln, 300);
        if (act === 'geprueft' && e.status !== 'hochgeladen' && FS.ok && EIN.blob) { try { await writePath(beleg ? ['Eingangsbelege', '2 Bereit für DATEV', j.eintrag.typ, j.eintrag.dateiname] : ['Eingangsbelege', '4 Info & Korrespondenz', j.eintrag.lieferant, j.eintrag.dateiname], EIN.blob); } catch { } }
        einBadge(); route();
        toast(act === 'geprueft' ? `Abgelegt${beleg ? '' : ' unter Info & Korrespondenz'} als „${j.eintrag.dateiname}“.` : act === 'aussortiert' ? 'Beleg aussortiert.' : 'Zurück in „Zu prüfen“.');
        const naechster = act !== 'neu' && EIN.filter === 'neu' && EIN.liste.filter(x => x.status === 'neu').sort((a, b) => (b.datum + b.erfasst).localeCompare(a.datum + a.erfasst))[0];
        if (naechster) { setTimeout(() => einOeffnen(naechster.id), 50); }
        return true;
      } catch (err) { toast('Speichern fehlgeschlagen: ' + err.message, true); return false; }
    }, true);
  const artSel = $('#einf [name=art]'), typBox = $('#eintypbox');
  const artUmschalten = () => { typBox.hidden = !['rechnung', 'gutschrift'].includes(artSel.value); $('#einzahlbox').hidden = artSel.value !== 'rechnung'; };
  artSel.addEventListener('change', artUmschalten); artUmschalten();
  const typSel = $('#einf [name=typ]'), typHilfe = () => { const h = $('#einTypHilfe'); if (h) h.textContent = EIN_TYPEN_HILFE[typSel.value] || ''; };
  typSel.addEventListener('change', typHilfe); typHilfe();
  EIN.blob = null;
  try {
    const j = await srv('eingangDatei', { id });
    const bytes = Uint8Array.from(atob(j.b64), c => c.charCodeAt(0)); EIN.blob = new Blob([bytes], { type: j.typ });
    const url = URL.createObjectURL(EIN.blob), el = $('#einprev'); if (!el) return;
    el.innerHTML = /xml/.test(j.typ) ? `<div class="empty">E-Rechnung (XML) – Original wird unverändert aufbewahrt.</div><a class="btn sm" href="${url}" download="${esc(e.dateiname)}">XML herunterladen</a>` : /pdf/.test(j.typ) ? `<iframe src="${url}"></iframe><a class="btn sm" href="${url}" target="_blank" rel="noopener" style="margin-top:6px">PDF in neuem Fenster</a>` : `<img src="${url}" alt="Beleg" style="max-width:100%">`;
  } catch (err) { const el = $('#einprev'); if (el) el.innerHTML = `<div class="empty">Vorschau nicht möglich: ${esc(err.message)}</div>`; }
}
// ---------- Belege nachreichen & DATEV-Upload markieren ----------
function einNachtragForm() {
  modal(`<h2>Beleg hinzufügen</h2>
  <p class="small muted">Für Belege, die nicht per Mail gekommen sind: PDF vom PC, Foto vom Handy, E-Rechnung (XML). Mehrere auf einmal sind möglich. Bereits vorhandene Belege erkennt die App und legt sie nicht doppelt an.</p>
  <form class="grid" id="nachf"><div><label>Dateien</label><input type="file" name="dateien" multiple accept="application/pdf,image/*,.xml,.pdf"></div>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="bezahlt" style="width:auto"> Sind schon bezahlt (nicht mehr überweisen)</label>
  <div id="nachstatus" class="small"></div></form>
  <div class="actions"><button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Hochladen</button></div>`, async act => {
    if (act !== 'ok') return true;
    const files = [...($('#nachf [name=dateien]').files || [])], bez = $('#nachf [name=bezahlt]').checked, st = $('#nachstatus');
    if (!files.length) { toast('Bitte mindestens eine Datei wählen.', true); return false; }
    const neu = [], dop = [], fehl = [];
    for (const [i, f] of files.entries()) {
      st.textContent = `Lade ${i + 1} von ${files.length}: ${f.name} … (Texterkennung dauert einige Sekunden)`;
      try { const j = await srv('nachtrag', { name: f.name, typ: f.type || (/\.xml$/i.test(f.name) ? 'application/xml' : 'application/pdf'), b64: bytesB64(new Uint8Array(await f.arrayBuffer())), bezahlt: bez }); EIN.liste = j.liste; if (j.doppelt) dop.push(`${f.name} → schon vorhanden (${j.doppelt.lieferant}, ${dde(j.doppelt.datum)})`); else neu.push(j.eintrag); }
      catch (err) { fehl.push(`${f.name}: ${err.message}`); }
    }
    einBadge(); EIN.filter = 'neu'; route();
    toast(`${neu.length} Beleg${neu.length === 1 ? '' : 'e'} hinzugefügt${dop.length ? `, ${dop.length} schon vorhanden` : ''}${fehl.length ? `, ${fehl.length} Fehler` : ''}.`, !!fehl.length);
    if (dop.length || fehl.length) alert([...dop, ...fehl].join('\n'));
    if (neu.length === 1) setTimeout(() => einOeffnen(neu[0].id), 50);
    return true;
  });
}
async function einHochgeladen() {
  const ids = [...EINAUSW].filter(id => (EIN.liste || []).some(x => x.id === id && x.status === 'geprueft'));
  if (!ids.length) return toast('Bitte zuerst Belege anhaken.', true);
  if (!confirm(`${ids.length} Beleg${ids.length === 1 ? '' : 'e'} als „zu DATEV hochgeladen“ markieren?`)) return;
  try { const j = await srv('hochgeladen', { ids, datum: today() }); EIN.liste = j.liste; EINAUSW = new Set(); route(); toast(`${j.anzahl} Beleg${j.anzahl === 1 ? '' : 'e'} unter „Bei DATEV“ abgelegt.`); setTimeout(oneDriveSpiegeln, 300); }
  catch (err) { toast('Fehlgeschlagen: ' + err.message, true); }
}
// ---------- Reiter „Belege“: Belege hinzufügen, fragen, ablegen (ab 1.20.0) ----------
const HZ = { fehlend: null, laden: false, status: '', posten: '', zeigeErledigt: false, laeuft: false };
const HZ_WAS = [
  ['nachzuegler', 'Nachzügler zu einem fehlenden Posten', 'Bank- oder Amex-Buchung, zu der der Beleg fehlte – der Posten wird erledigt'],
  ['offen', 'Neue Rechnung – noch zu zahlen', 'erscheint unter „Zu zahlen“'],
  ['bezahlt', 'Schon bezahlt', 'per Karte, PayPal, bar oder schon überwiesen'],
  ['lastschrift', 'Wird abgebucht (Lastschrift)', 'nicht überweisen'],
  ['datev', 'Schon bei DATEV hochgeladen', 'wird direkt unter „3 Hochgeladen › Jahr › Quartal“ abgelegt'],
  ['info', 'Nur Info / Schriftverkehr', 'kein Beleg für DATEV, Ablage unter „4 Info & Korrespondenz“'],
  ['spaeter', 'Später entscheiden', 'bleibt im Eingang unter „Zu prüfen“']];
const hzSauber = s => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
const hzQuartal = d => 'Q' + (Math.floor((Number(String(d).slice(5, 7)) - 1) / 3) + 1);
const hzOffen = () => (HZ.fehlend || []).filter(p => p.status !== 'erledigt');
const hzWarte = ms => new Promise(r => setTimeout(r, ms));

async function hzFehlendLaden() {
  if (!srvOk() || HZ.laden) return;
  HZ.laden = true;
  try { const j = await srv('fehlend', {}); HZ.fehlend = j.liste || []; }
  catch (e) { HZ.status = /Unbekannter Befehl/.test(e.message) ? 'Der Server muss noch aktualisiert werden (neue Version bereitstellen).' : e.message; HZ.fehlend = HZ.fehlend || []; }
  HZ.laden = false;
  if (location.hash.startsWith('#/hinzu') && $('#modal').hidden) route();
}

function viewHinzu() {
  if (!srvOk()) return `<h1>Belege hinzufügen</h1><div class="empty">Dafür muss zuerst der Abgleich eingerichtet sein (Einstellungen › Abgleich Handy ↔ PC).</div>`;
  if (!HZ.fehlend && !HZ.laden) setTimeout(hzFehlendLaden, 0);
  if (!EIN.liste && !EIN.laden && !EIN.err) setTimeout(() => einLaden(), 0);
  const offen = hzOffen().sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const erl = (HZ.fehlend || []).filter(p => p.status === 'erledigt').sort((a, b) => String(b.erledigtAm || '').localeCompare(String(a.erledigtAm || '')));
  const summe = offen.filter(p => num(p.betrag) > 0).reduce((s2, p) => s2 + num(p.betrag), 0);
  const zeile = p => {
    const b = p.belegId && (EIN.liste || []).find(x => x.id === p.belegId);
    return `<tr><td class="mono">${dde(p.datum)}</td><td class="hide-m small">${esc(p.konto || '')}</td><td>${esc(p.text)}${p.hinweis ? `<div class="small muted">${esc(p.hinweis)}</div>` : ''}${p.notiz ? `<div class="small">Notiz: ${esc(p.notiz)}</div>` : ''}</td><td class="r mono">${eur(num(p.betrag))}</td>
    <td style="white-space:nowrap">${p.status === 'erledigt'
      ? `${b ? `<a href="#/hinzu" class="btn sm" data-act="hz-beleg" data-id="${esc(b.id)}">Beleg</a> ` : '<span class="chip bezahlt">erledigt</span> '}<button class="btn sm" data-act="hz-posten-offen" data-id="${esc(p.id)}">wieder offen</button>`
      : `<button class="btn sm pri" data-act="hz-posten-beleg" data-id="${esc(p.id)}">Beleg dazu</button> <button class="btn sm" data-act="hz-posten-erledigt" data-id="${esc(p.id)}">erledigt</button>`}</td></tr>`;
  };
  return `<h1>Belege hinzufügen</h1>
  <label class="dropzone" id="hzdrop"><input type="file" id="hzfile" multiple accept="application/pdf,image/*,.xml,.pdf" data-act="hz-dateien" hidden>
    <b>Dateien hierher ziehen oder hier tippen</b><br><span class="small muted">PDF, Foto oder E-Rechnung (XML) – auch mehrere auf einmal</span></label>
  <div class="bar"><label class="btn">📷 Foto aufnehmen<input type="file" accept="image/*" capture="environment" data-act="hz-dateien" hidden></label><span class="grow"></span></div>
  ${HZ.status ? `<div class="banner">${esc(HZ.status)}</div>` : ''}
  <p class="small muted">Nach dem Hochladen liest die App Lieferant, Datum und Betrag aus und fragt dich, was es ist. Dann legt sie den Beleg automatisch in Google Drive › KUHTIQ Belege › Eingangsbelege ab${FS.ok ? ' und gleich auch im OneDrive-Ordner' : ' – und im OneDrive-Ordner, sobald die App am PC geöffnet ist'}. Doppelte Belege erkennt sie.</p>
  <div class="bar" style="margin-top:18px"><h2 style="margin:0">Fehlende Belege</h2><span class="grow"></span><button class="btn sm" data-act="hz-posten-neu">+ Posten</button></div>
  <p class="small muted" style="margin-top:0">Buchungen von Konto oder Amex, zu denen der Beleg noch fehlt. Mit „Beleg dazu“ hochladen – dann ist der Posten erledigt. „erledigt“ ohne Beleg z. B. für Eigenbelege oder wenn Frau Hollmann ihn schon hat.</p>
  ${!HZ.fehlend ? `<div class="empty">${HZ.laden ? 'Wird geladen …' : 'Noch nichts geladen.'}</div>` : offen.length ? `<table class="list"><thead><tr><th>Datum</th><th class="hide-m">Konto</th><th>Buchung</th><th class="r">Betrag</th><th></th></tr></thead><tbody>${offen.map(zeile).join('')}</tbody></table>
  <p class="small muted">${offen.length} offen · Ausgaben ohne Beleg: <b>${eur(summe)}</b></p>` : '<div class="empty">Keine fehlenden Belege – alles da.</div>'}
  ${erl.length ? `<p><button class="btn sm" data-act="hz-erledigte">${HZ.zeigeErledigt ? 'Erledigte ausblenden' : `Erledigte anzeigen (${erl.length})`}</button></p>${HZ.zeigeErledigt ? `<table class="list"><tbody>${erl.map(zeile).join('')}</tbody></table>` : ''}` : ''}`;
}

// Passenden fehlenden Posten zum Beleg suchen (Betrag, Name, Datum).
function hzPunkte(e, p) {
  let s = 0;
  if (e.betrag !== null && e.betrag !== undefined && e.betrag !== '' && Math.abs(Math.abs(num(e.betrag)) - Math.abs(num(p.betrag))) < 0.011) s += 100;
  const w = norm(e.lieferant).split(/[^a-z0-9äöüß]+/).filter(x => x.length > 2 && !['gmbh', 'ltd', 'llc', 'the', 'und'].includes(x));
  if (w.some(x => norm(p.text).includes(x))) s += 40;
  const d = Math.abs((new Date(e.datum) - new Date(p.datum)) / 864e5);
  if (isFinite(d) && d <= 20) s += 20 - d;
  return s;
}

async function hzHochladen(files) {
  if (HZ.laeuft) return toast('Bitte warten, es wird noch hochgeladen.', true);
  HZ.laeuft = true;
  const vorPosten = HZ.posten; HZ.posten = '';
  const dop = [], fehl = []; let ok = 0;
  try {
    for (const [i, f] of files.entries()) {
      HZ.status = `Lade ${i + 1} von ${files.length}: ${f.name} … (Texterkennung dauert einige Sekunden)`; route();
      let j;
      try { j = await srv('nachtrag', { name: f.name, typ: f.type || (/\.xml$/i.test(f.name) ? 'application/xml' : 'application/pdf'), b64: bytesB64(new Uint8Array(await f.arrayBuffer())), bezahlt: false }); }
      catch (err) { fehl.push(`${f.name}: ${err.message}`); continue; }
      EIN.liste = j.liste; einBadge();
      if (j.doppelt) { dop.push(`${f.name} → schon vorhanden (${j.doppelt.lieferant}, ${dde(j.doppelt.datum)})`); continue; }
      HZ.status = `Beleg ${i + 1} von ${files.length}: bitte angeben, was es ist.`; route();
      if (await hzFragen(j.eintrag, f, i === 0 ? vorPosten : '', `${i + 1} von ${files.length}`)) ok++;
    }
  } finally { HZ.laeuft = false; }
  HZ.status = ''; route();
  toast(`${ok} Beleg${ok === 1 ? '' : 'e'} abgelegt${dop.length ? `, ${dop.length} schon vorhanden` : ''}${fehl.length ? `, ${fehl.length} Fehler` : ''}.`, !!fehl.length);
  if (dop.length || fehl.length) alert([...dop, ...fehl].join('\n'));
}

// Dialog „Was ist das?“ – liefert true, wenn abgelegt.
async function hzFragen(e, file, postenVor, zaehler) {
  const offen = hzOffen().map(p => ({ p, s: hzPunkte(e, p) })).sort((a, b) => b.s - a.s);
  const best = postenVor ? offen.find(x => x.p.id === postenVor) : (offen[0] && offen[0].s >= 100 ? offen[0] : null);
  const z = e.zahlung || {};
  const wasV = best ? 'nachzuegler' : !istBeleg(e) ? 'info' : z.status === 'bezahlt' ? 'bezahlt' : z.status === 'automatisch' ? 'lastschrift' : 'offen';
  const typV = (best && best.p.typ) || e.typVorschlag || '';
  const url = URL.createObjectURL(file);
  const prev = /pdf/.test(file.type) || /\.pdf$/i.test(file.name) ? `<iframe src="${url}"></iframe>` : /image/.test(file.type) ? `<img src="${url}" alt="Beleg" style="max-width:100%">` : '<div class="empty">E-Rechnung (XML) – das Original wird unverändert aufbewahrt.</div>';
  let ergebnis = false, fertig = false;
  const cb = async act => {
    const fd = Object.fromEntries(new FormData($('#hzf')));
    const was = fd.was;
    if (act === 'aussortiert') {
      try { const j = await srv('eingangSetzen', { id: e.id, status: 'aussortiert' }); EIN.liste = j.liste; einBadge(); fertig = true; return true; } catch (err) { toast('Fehlgeschlagen: ' + err.message, true); return false; }
    }
    if (act !== 'ok') return false;
    const posten = was === 'nachzuegler' ? (HZ.fehlend || []).find(p => p.id === fd.posten) : null;
    if (was === 'nachzuegler' && !posten) { toast('Bitte den passenden fehlenden Posten wählen.', true); return false; }
    const art = was === 'info' ? 'info' : (e.art === 'gutschrift' ? 'gutschrift' : 'rechnung');
    if (!['info', 'spaeter'].includes(was) && !fd.typ) { toast('Bitte einen Belegtyp wählen.', true); return false; }
    const betrag = String(fd.betrag).trim() === '' ? null : num(fd.betrag);
    const zst = { nachzuegler: 'bezahlt', offen: 'offen', bezahlt: 'bezahlt', lastschrift: 'automatisch', datev: 'bezahlt' }[was];
    const zahlung = zst ? { ...z, status: zst, faellig: was === 'offen' ? (fd.faellig || z.faellig || '') : (z.faellig || ''), empfaenger: fd.lieferant.trim() || e.lieferant, quelle: 'geprueft' } : undefined;
    if (zahlung && posten) { zahlung.konto = /amex/i.test(posten.konto) ? 'Amex' : zahlKonten()[0]; zahlung.bezahltAm = posten.datum; zahlung.bezahltBetrag = Math.abs(num(posten.betrag)); }
    else if (zahlung && zst === 'bezahlt' && !zahlung.bezahltAm) zahlung.bezahltAm = fd.datum || e.datum;
    const daten = { id: e.id, status: was === 'spaeter' ? 'neu' : was === 'datev' ? 'hochgeladen' : 'geprueft', typ: fd.typ, lieferant: fd.lieferant.trim() || e.lieferant, datum: fd.datum || e.datum, betrag, waehrung: e.waehrung || 'EUR', rnr: fd.rnr.trim(), art, notiz: fd.notiz, zahlung: art === 'rechnung' && was !== 'spaeter' ? zahlung : undefined, posten: posten ? posten.id : undefined, hochgeladenAm: was === 'datev' ? today() : undefined };
    const knopf = $('#modal [data-m="ok"]'); if (knopf) { knopf.disabled = true; knopf.textContent = 'Lege ab …'; }
    try {
      const j = await srv('eingangSetzen', daten);
      EIN.liste = j.liste; if (j.fehlend) HZ.fehlend = j.fehlend; einBadge();
      if (FS.ok) await odAblegen(j.eintrag, file);
      toast(was === 'spaeter' ? 'Liegt im Eingang unter „Zu prüfen“.' : `Abgelegt als „${j.eintrag.dateiname}“${posten ? ' – Posten erledigt' : ''}.`);
      ergebnis = was !== 'spaeter'; fertig = true; return true;
    } catch (err) { toast('Ablegen fehlgeschlagen: ' + err.message, true); if (knopf) { knopf.disabled = false; knopf.textContent = 'Ablegen'; } return false; }
  };
  modal(`<div class="bar" style="margin-bottom:8px"><h2 style="margin:0">Neuer Beleg ${esc(zaehler)}</h2><span class="grow"></span><span class="small muted">${esc(file.name)}</span></div>
  <div class="einbox"><div class="einprev">${prev}</div>
  <form class="grid" id="hzf" style="align-content:start">
    ${e.dublette ? (() => { const d = (EIN.liste || []).find(x => x.id === e.dublette); return `<div class="banner" style="background:#fbecd0;border-color:#e8c98a">Möglicherweise doppelt${d ? `: schon vorhanden als ${esc(d.lieferant)} ${esc(einRnr(d))} vom ${dde(d.datum)}` : ''}. Dann „Aussortieren“.</div>`; })() : ''}
    <div><label>Was ist das?</label><div class="hzwas">${HZ_WAS.map(([k, t, h]) => `<label><input type="radio" name="was" value="${k}" ${k === wasV ? 'checked' : ''}><span>${t}<small>${h}</small></span></label>`).join('')}</div></div>
    <div id="hzpostenbox"><label>Zu welchem fehlenden Posten?</label><select name="posten"><option value="">– bitte wählen –</option>${offen.map(({ p, s }) => `<option value="${esc(p.id)}" ${best && best.p.id === p.id ? 'selected' : ''}>${dde(p.datum)} · ${esc(p.text)} · ${eur(num(p.betrag))}${s >= 100 ? ' ✓ Betrag passt' : ''}</option>`).join('')}</select>${offen.length ? '' : '<div class="small muted">Keine offenen Posten vorhanden.</div>'}</div>
    <div id="hztypbox"><label>Belegtyp (für DATEV)</label><select name="typ"><option value="">– bitte wählen –</option>${einTypen().map(t => `<option ${t === typV ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><div class="small muted" id="hztyphilfe" style="margin-top:3px"></div></div>
    <div class="grid g2"><div><label>Lieferant</label><input name="lieferant" value="${esc(e.lieferant)}"></div><div><label>Rechnungsnummer</label><input name="rnr" value="${esc(einRnr(e))}"></div></div>
    <div class="grid g2"><div><label>Belegdatum</label><input type="date" name="datum" value="${esc(e.datum)}"></div><div><label>Betrag brutto ${e.waehrung === 'USD' ? '(USD)' : '€'}</label><input name="betrag" inputmode="decimal" value="${e.betrag === null || e.betrag === undefined ? '' : fmt(e.betrag)}"></div></div>
    <div id="hzfaelligbox"><label>Fällig am</label><input type="date" name="faellig" value="${esc(z.faellig || '')}"><div class="small muted" style="margin-top:3px">IBAN und Skonto liest die App aus der Rechnung – ändern kannst du sie später im Eingang.</div></div>
    <div><label>Notiz (optional)</label><input name="notiz" value=""></div>
    <div class="small muted">Wird automatisch die Ablage in Google Drive${FS.ok ? ' und OneDrive' : ''}.</div>
  </form></div>
  <div class="actions"><button class="btn danger" data-m="aussortiert" style="margin-right:auto">Aussortieren</button><button class="btn pri" data-m="ok">Ablegen</button></div>`, cb, true);
  const f = $('#hzf');
  const umschalten = () => {
    const was = (f.querySelector('[name=was]:checked') || {}).value;
    $('#hzpostenbox').hidden = was !== 'nachzuegler';
    $('#hztypbox').hidden = ['info', 'spaeter'].includes(was);
    $('#hzfaelligbox').hidden = was !== 'offen';
    const p = was === 'nachzuegler' && (HZ.fehlend || []).find(x => x.id === f.posten.value);
    if (p && p.typ && !f.typ.value) f.typ.value = p.typ;
    $('#hztyphilfe').textContent = EIN_TYPEN_HILFE[f.typ.value] || '';
  };
  f.addEventListener('change', umschalten); umschalten();
  // warten, bis der Dialog zu ist (auch bei Klick daneben / Esc)
  while (!fertig && !$('#modal').hidden && MODALCB === cb) await hzWarte(300);
  URL.revokeObjectURL(url);
  return ergebnis;
}

function hzPostenErledigt(id) {
  const p = (HZ.fehlend || []).find(x => x.id === id); if (!p) return;
  modal(`<h2>Ohne Beleg erledigt</h2><p class="small">${dde(p.datum)} · ${esc(p.text)} · ${eur(num(p.betrag))}</p>
  <form class="grid" id="hzerf"><div><label>Notiz (z. B. „Eigenbeleg“, „liegt Frau Hollmann vor“)</label><input name="notiz" value="${esc(p.notiz || '')}"></div></form>
  <div class="actions"><button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Als erledigt markieren</button></div>`, async act => {
    if (act !== 'ok') return true;
    try { const j = await srv('fehlend', { setzen: { id, status: 'erledigt', notiz: $('#hzerf [name=notiz]').value.trim(), erledigtAm: today() } }); HZ.fehlend = j.liste; route(); return true; }
    catch (err) { toast('Fehlgeschlagen: ' + err.message, true); return false; }
  });
}
function hzPostenForm() {
  modal(`<h2>Fehlenden Posten anlegen</h2>
  <form class="grid" id="hzpf"><div class="grid g2"><div><label>Datum</label><input type="date" name="datum" value="${today()}"></div><div><label>Konto</label><select name="konto">${['Amex', 'KSK Giro', 'PayPal', 'Bar', 'Sonstiges'].map(k => `<option>${k}</option>`).join('')}</select></div></div>
  <div><label>Buchung / Empfänger</label><input name="text"></div>
  <div class="grid g2"><div><label>Betrag €</label><input name="betrag" inputmode="decimal"></div><div><label>Belegtyp</label><select name="typ"><option value="">–</option>${einTypen().map(t => `<option>${esc(t)}</option>`).join('')}</select></div></div>
  <div><label>Hinweis (optional)</label><input name="hinweis"></div></form>
  <div class="actions"><button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Anlegen</button></div>`, async act => {
    if (act !== 'ok') return true;
    const fd = Object.fromEntries(new FormData($('#hzpf')));
    if (!fd.text.trim()) { toast('Bitte die Buchung angeben.', true); return false; }
    try { const j = await srv('fehlend', { neu: [{ datum: fd.datum, konto: fd.konto, text: fd.text.trim(), betrag: num(fd.betrag), typ: fd.typ, hinweis: fd.hinweis.trim(), quelle: 'manuell' }] }); HZ.fehlend = j.liste; route(); return true; }
    catch (err) { toast('Fehlgeschlagen: ' + err.message, true); return false; }
  });
}
// ---------- Reiter „Kontoabgleich“: Sparkasse-/Amex-CSV im Browser abgleichen (ab 1.21.0) ----------
// Die CSV-Datei verlässt das Gerät nicht. An den eigenen Server gehen nur Posten ohne Beleg (Datum, Empfänger, Betrag).
const KA = { zeilen: null, datei: '', fehler: '', filter: 'fehlt', laeuft: false, neu: 0 };
const KA_REGELN = [
  [/\bgehalt\b/i, 'Gehalt (Lohnabrechnung)'],
  [/entgeltabschluss|abrechnung \d\d\.\d\d\.\d{4} siehe anlage/i, 'Kontoentgelt – Beleg ist der Kontoauszug'],
  [/american express/i, 'Amex-Abbuchung – Abgleich über die Amex-CSV'],
  [/kreditkartenabrechn/i, 'Kreditkartenabrechnung'],
  [/\bfa \b|finanzamt|ums\.?st/i, 'Finanzamt – Bescheid hat die Steuerberaterin'],
  [/darlehen/i, 'Darlehen'],
  [/zahlung erhalten|payment received|lastschrift erhalten/i, 'Zahlung an Amex']];
const kaStichtag = () => { try { return localStorage.getItem('ka-stichtag') || '2026-10-01'; } catch { return '2026-10-01'; } };
const kaZiffern = s => String(s || '').replace(/\D+/g, ' ');
function kaDatum(s) {
  s = String(s || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d\d)-(\d\d)/))) return m[0];
  if ((m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$/))) { const j = m[3].length === 2 ? '20' + m[3] : m[3]; return `${j}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return '';
}
function kaCsv(t) {
  t = t.replace(/^﻿/, '');
  const kopf = t.split(/\r?\n/)[0] || '';
  const sep = (kopf.match(/;/g) || []).length >= (kopf.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}
// Erkennt Sparkasse (CSV-CAMT) oder Amex und liefert einheitliche Buchungen. betrag > 0 = Ausgabe.
function kaLesen(text) {
  const rows = kaCsv(text); if (rows.length < 2) throw new Error('Die Datei enthält keine Buchungen.');
  const h = rows[0].map(x => norm(x).trim()); const sp = n => h.findIndex(x => n.some(y => x === y));
  const out = [];
  if (h.includes('auftragskonto') || h.includes('buchungstag')) {
    const iD = sp(['buchungstag']), iT = sp(['buchungstext']), iV = sp(['verwendungszweck']), iN = sp(['beguenstigter/zahlungspflichtiger', 'begünstigter/zahlungspflichtiger']), iB = sp(['betrag']), iI = sp(['info']);
    if (iD < 0 || iB < 0) throw new Error('Sparkasse-Datei: Spalten „Buchungstag“/„Betrag“ fehlen.');
    rows.slice(1).forEach(r => {
      if (iI >= 0 && /vorgemerkt/i.test(r[iI] || '')) return;
      const vwz = String(r[iV] || '').replace(/\s*DATUM \d\d\.\d\d\.\d{4}, \d\d\.\d\d UHR\s*/i, ' ').replace(/\s+/g, ' ').trim();
      out.push({ konto: 'KSK Giro', pfx: 'ksk', datum: kaDatum(r[iD]), name: String(r[iN] || '').trim() || ('Sparkasse ' + String(r[iT] || '').trim().toLowerCase()), vwz, art: String(r[iT] || '').trim(), betrag: -num(r[iB]) });
    });
  } else if (h.includes('beschreibung') && h.includes('betrag')) {
    const iD = sp(['datum']), iB = sp(['betrag']), iN = sp(['beschreibung']), iV = sp(['erscheint auf ihrer abrechnung als', 'weitere details']), iR = sp(['referenz']);
    rows.slice(1).forEach(r => out.push({ konto: 'Amex', pfx: 'amex', datum: kaDatum(r[iD]), name: String(r[iN] || '').replace(/\s+/g, ' ').trim(), vwz: String(r[iV] || '').replace(/\s+/g, ' ').trim(), art: iR >= 0 ? String(r[iR] || '').trim() : '', betrag: num(r[iB]) }));
  } else throw new Error('Unbekanntes Format. Bitte die Sparkasse-Umsätze als „CSV-CAMT V2“ oder die Amex-Umsätze als CSV exportieren.');
  return out.filter(b => b.datum && b.betrag);
}
// Abgleich einer Buchung gegen Eingangsbelege und vorhandene Posten.
function kaPruefen(liste) {
  const ab = kaStichtag(), belege = (EIN.liste || []).filter(e => e.status !== 'aussortiert' && istBeleg(e)), gesehen = {};
  const tage = (a, b) => Math.abs((new Date(a) - new Date(b)) / 864e5);
  const hatBetrag = e => e.betrag !== null && e.betrag !== '' && e.betrag !== undefined;
  const punkte = (b, e) => {
    let s = 0; const d = tage(e.datum, b.datum), ziff = ' ' + kaZiffern(b.vwz) + ' ';
    if (hatBetrag(e) && Math.abs(Math.abs(num(e.betrag)) - b.betrag) < 0.011) s += d <= 75 ? 100 : 30;
    const rn = kaZiffern(e.rnr).trim().split(' ').filter(x => x.length >= 3 && !/^20\d\d$/.test(x));
    if (rn.length && rn.every(x => ziff.includes(' ' + x + ' ') || (x.length >= 5 && ziff.includes(x)))) s += 100;
    const w = norm(e.lieferant).split(/[^a-z0-9äöüß]+/).filter(x => x.length > 2 && !['gmbh', 'ltd', 'llc', 'the', 'und', 'co.', 'kg'].includes(x));
    if (w.some(x => norm(b.name + ' ' + b.vwz).includes(x))) s += 40;
    if (d <= 60) s += 10 - d / 6;
    return s;
  };
  const Z = liste.filter(b => b.datum >= ab).sort((a, b) => a.datum.localeCompare(b.datum)).map(b => {
    const cent = Math.round(Math.abs(b.betrag) * 100), k = `${b.pfx}-${b.datum}-${cent}`;
    gesehen[k] = (gesehen[k] || 0) + 1;
    return { ...b, id: gesehen[k] > 1 ? `${k}-${gesehen[k]}` : k, text: [b.name, b.vwz].filter(Boolean).join(' – ').slice(0, 140) };
  });
  Z.forEach(z => {
    if (z.betrag < 0) { z.erg = 'einnahme'; return; }
    const p = (HZ.fehlend || []).find(p => p.id === z.id || (String(p.konto || '').slice(0, 3).toLowerCase() === z.konto.slice(0, 3).toLowerCase() && Math.abs(num(p.betrag) - z.betrag) < 0.011 && tage(p.datum, z.datum) <= 4));
    if (p) { z.erg = 'liste'; z.posten = p; }
  });
  // Sichere Treffer zuerst (bester Wert gewinnt), jeder Beleg nur einmal.
  const paare = [];
  Z.filter(z => !z.erg).forEach(z => belege.forEach(e => { const s = punkte(z, e); if (s >= 100) paare.push([s, z, e]); }));
  const benutzt = new Set();
  paare.sort((x, y) => y[0] - x[0]).forEach(([s, z, e]) => { if (z.erg || benutzt.has(e.id)) return; benutzt.add(e.id); z.erg = 'beleg'; z.beleg = e; });
  Z.filter(z => !z.erg).forEach(z => {
    const regel = KA_REGELN.find(([re]) => re.test(z.name + ' ' + z.vwz + ' ' + z.art));
    if (regel) { z.erg = 'regel'; z.grund = regel[1]; return; }
    // Nur „prüfen“, wenn derselbe Lieferant einen noch nicht zugeordneten Beleg ohne oder mit ähnlichem Betrag hat.
    const v = belege.filter(e => !benutzt.has(e.id) && punkte(z, e) >= 40 && (!hatBetrag(e) || Math.abs(Math.abs(num(e.betrag)) - z.betrag) <= z.betrag * 0.25)).sort((a, b) => tage(a.datum, z.datum) - tage(b.datum, z.datum))[0];
    if (v) { z.erg = 'vielleicht'; z.beleg = v; } else z.erg = 'fehlt';
  });
  return Z;
}
const kaPosten = z => ({ id: z.id, datum: z.datum, konto: z.konto, text: z.text, betrag: Math.round(z.betrag * 100) / 100, typ: '', hinweis: 'aus Kontoabgleich' + (z.art ? ' · ' + z.art : ''), quelle: 'kontoabgleich' });

async function kaDatei(file) {
  if (KA.laeuft) return; KA.laeuft = true; KA.fehler = ''; KA.datei = file.name; KA.neu = 0;
  try {
    const buf = await file.arrayBuffer(); let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
    const buchungen = kaLesen(text);
    for (let i = 0; i < 60 && (HZ.laden || EIN.laden); i++) await hzWarte(500);
    if (!HZ.fehlend) await hzFehlendLaden();
    if (!EIN.liste) await einLaden();
    if (!HZ.fehlend || !EIN.liste) throw new Error('Belege konnten nicht geladen werden – bitte Internet prüfen und erneut versuchen.');
    KA.zeilen = kaPruefen(buchungen);
    const neu = KA.zeilen.filter(z => z.erg === 'fehlt');
    if (neu.length) {
      const j = await srv('fehlend', { neu: neu.map(kaPosten) }); HZ.fehlend = j.liste || HZ.fehlend; KA.neu = neu.length;
      KA.zeilen = KA.zeilen.map(z => z.erg === 'fehlt' ? { ...z, erg: 'liste', neuDazu: true, posten: (HZ.fehlend || []).find(p => p.id === z.id) } : z);
    }
    toast(`${KA.zeilen.length} Buchungen geprüft${KA.neu ? ` · ${KA.neu} neu unter „Fehlende Belege“` : ' · nichts Neues'}.`);
    KA.filter = KA.neu ? 'neu' : 'alle';
  } catch (e) { KA.fehler = e.message; KA.zeilen = null; }
  finally { KA.laeuft = false; route(); }
}

function viewKonto() {
  if (!srvOk()) return `<h1>Kontoabgleich</h1><div class="empty">Dafür muss zuerst der Abgleich eingerichtet sein (Einstellungen › Abgleich Handy ↔ PC).</div>`;
  if (!HZ.fehlend && !HZ.laden) setTimeout(hzFehlendLaden, 0);
  if (!EIN.liste && !EIN.laden && !EIN.err) setTimeout(() => einLaden(), 0);
  const Z = KA.zeilen || [];
  const L = { neu: 'neu in „Fehlende Belege“', fehlt: 'fehlt', vielleicht: 'prüfen', liste: 'in „Fehlende Belege“', beleg: 'Beleg da', regel: 'kein Beleg nötig', einnahme: 'Einnahme' };
  const anz = k => Z.filter(z => k === 'alle' || (k === 'neu' ? z.neuDazu : k === 'liste' ? z.erg === 'liste' : z.erg === k)).length;
  const sicht = Z.filter(z => KA.filter === 'alle' || (KA.filter === 'neu' ? z.neuDazu : z.erg === KA.filter));
  const chip = z => {
    if (z.erg === 'beleg') return `<span class="chip bezahlt">Beleg da</span><div class="small muted">${esc(z.beleg.lieferant || '')} ${z.beleg.rnr ? esc(z.beleg.rnr) : ''} · ${dde(z.beleg.datum)}</div>`;
    if (z.erg === 'vielleicht') return `<span class="chip offen">prüfen</span><div class="small muted">Vielleicht: ${esc(z.beleg.lieferant || '')} · ${eur(num(z.beleg.betrag))}</div><button class="btn sm" data-act="ka-uebernehmen" data-id="${esc(z.id)}">fehlt – in Liste</button>`;
    if (z.erg === 'liste') { const p = z.posten || {}; return `<span class="chip ${p.status === 'erledigt' ? 'bezahlt' : 'offen'}">${z.neuDazu ? 'neu – ' : ''}${p.status === 'erledigt' ? 'Posten erledigt' : 'fehlt (in Liste)'}</span>${p.status !== 'erledigt' && p.id ? ` <button class="btn sm" data-act="ka-kein" data-id="${esc(p.id)}">kein Beleg nötig</button>` : ''}`; }
    if (z.erg === 'regel') return `<span class="chip">kein Beleg nötig</span><div class="small muted">${esc(z.grund)}</div>`;
    if (z.erg === 'einnahme') return `<span class="chip">Einnahme</span>`;
    return `<span class="chip storniert">fehlt</span>`;
  };
  return `<h1>Kontoabgleich</h1>
  <p class="small muted">Umsätze von Sparkasse oder Amex als CSV hier hineinziehen. Die App gleicht sie mit den Eingangsbelegen ab. Buchungen ohne Beleg kommen automatisch in die Liste „Fehlende Belege“ (Reiter „Belege“), doppelte werden erkannt. <b>Die Datei bleibt auf diesem Gerät</b> – gespeichert werden nur die fehlenden Posten in deinem Google Drive.</p>
  <label class="dropzone" id="kadrop"><input type="file" accept=".csv,text/csv" data-act="ka-datei" hidden>
    <b>${KA.laeuft ? 'Wird geprüft …' : 'CSV-Datei hierher ziehen oder hier tippen'}</b><br><span class="small muted">Sparkasse: Umsätze › Export › „CSV-CAMT V2“ · Amex: Umsätze › Herunterladen › CSV</span></label>
  <div class="bar"><label class="small">Buchungen ab&nbsp;<input type="date" value="${esc(kaStichtag())}" data-act="ka-stichtag" style="width:auto"></label><span class="grow"></span>${KA.datei ? `<span class="small muted">${esc(KA.datei)}</span>` : ''}</div>
  ${KA.fehler ? `<div class="banner" style="background:#f6dedb;border-color:#e3b3ad">${esc(KA.fehler)}</div>` : ''}
  ${KA.zeilen ? `<div class="bar" style="flex-wrap:wrap;gap:6px">${['neu', 'alle', 'liste', 'vielleicht', 'beleg', 'regel', 'einnahme'].filter(k => k === 'alle' || anz(k)).map(k => `<button class="btn sm ${KA.filter === k ? 'pri' : ''}" data-act="ka-filter" data-f="${k}">${k === 'alle' ? 'Alle' : L[k]} (${anz(k)})</button>`).join('')}</div>
  ${sicht.length ? `<table class="list"><thead><tr><th>Datum</th><th class="hide-m">Konto</th><th>Buchung</th><th class="r">Betrag</th><th>Ergebnis</th></tr></thead><tbody>${sicht.map(z => `<tr><td class="mono">${dde(z.datum)}</td><td class="hide-m small">${esc(z.konto)}</td><td>${esc(z.name)}<div class="small muted">${esc(z.vwz)}</div></td><td class="r mono">${eur(-z.betrag)}</td><td>${chip(z)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Keine Buchungen in dieser Auswahl.</div>'}
  <p class="small muted">${Z.filter(z => z.erg !== 'einnahme').length} Ausgaben · ${anz('beleg')} mit Beleg · ${anz('liste')} in „Fehlende Belege“ · ${anz('regel')} ohne Beleg nötig${anz('vielleicht') ? ` · <b>${anz('vielleicht')} bitte prüfen</b>` : ''}. <a href="#/hinzu">Zu „Fehlende Belege“ →</a></p>` : ''}`;
}
async function kaUebernehmen(id) {
  const z = (KA.zeilen || []).find(x => x.id === id); if (!z) return;
  try { const j = await srv('fehlend', { neu: [kaPosten(z)] }); HZ.fehlend = j.liste; Object.assign(z, { erg: 'liste', neuDazu: true, posten: HZ.fehlend.find(p => p.id === z.id) }); route(); }
  catch (e) { toast('Fehlgeschlagen: ' + e.message, true); }
}
async function kaKein(id) {
  const notiz = prompt('Warum ist kein Beleg nötig? (Notiz für Frau Hollmann)', 'kein Beleg nötig'); if (notiz === null) return;
  try { const j = await srv('fehlend', { setzen: { id, status: 'erledigt', notiz: notiz.trim() || 'kein Beleg nötig', erledigtAm: today() } }); HZ.fehlend = j.liste; (KA.zeilen || []).forEach(z => { if (z.posten && z.posten.id === id) z.posten = HZ.fehlend.find(p => p.id === id); }); route(); }
  catch (e) { toast('Fehlgeschlagen: ' + e.message, true); }
}
document.addEventListener('drop', ev => { const d = ev.target.closest && ev.target.closest('#kadrop'); if (!d) return; ev.preventDefault(); const f = ev.dataTransfer.files[0]; if (f) kaDatei(f); });
document.addEventListener('dragover', ev => { const d = ev.target.closest && ev.target.closest('#kadrop'); if (d) ev.preventDefault(); });
document.addEventListener('dragover', ev => { const d = ev.target.closest && ev.target.closest('#hzdrop'); if (d) { ev.preventDefault(); d.classList.add('over'); } });
document.addEventListener('dragleave', ev => { const d = ev.target.closest && ev.target.closest('#hzdrop'); if (d) d.classList.remove('over'); });
document.addEventListener('drop', ev => { const d = ev.target.closest && ev.target.closest('#hzdrop'); if (!d) return; ev.preventDefault(); d.classList.remove('over'); const fs = [...(ev.dataTransfer.files || [])]; if (fs.length) hzHochladen(fs); });

// ---------- OneDrive-Spiegel der Eingangsbelege (gleiche Ordner wie Google Drive) ----------
function einPfad(e) {
  if (!e || !e.dateiname) return null;
  if (e.status === 'hochgeladen') return ['Eingangsbelege', '3 Hochgeladen', String(e.datum).slice(0, 4), hzQuartal(e.datum), e.typ || 'Ohne Typ', e.dateiname];
  if (e.status === 'geprueft') return istBeleg(e) ? ['Eingangsbelege', '2 Bereit für DATEV', e.typ, e.dateiname] : ['Eingangsbelege', '4 Info & Korrespondenz', hzSauber(e.lieferant) || 'Unbekannt', e.dateiname];
  return null;
}
async function odOrdner(parts) { let d = FS.handle; for (const p of parts) d = await d.getDirectoryHandle(p); return d; }
async function odGibts(parts) { try { await (await odOrdner(parts.slice(0, -1))).getFileHandle(parts[parts.length - 1]); return true; } catch { return false; } }
async function odLoeschen(parts) { try { await (await odOrdner(parts.slice(0, -1))).removeEntry(parts[parts.length - 1]); } catch { } }
async function odAblegen(e, blob) {
  const p = einPfad(e); if (!FS.ok || !p) return;
  try {
    await writePath(p, blob);
    const map = (await kvGet('odSpiegel')) || {}; if (map[e.id] && map[e.id] !== p.join('/')) await odLoeschen(map[e.id].split('/'));
    map[e.id] = p.join('/'); await kvSet('odSpiegel', map);
  } catch (err) { toast('OneDrive-Ablage fehlgeschlagen: ' + err.message, true); }
}
let ODLAUF = false;
async function oneDriveSpiegeln() {
  if (!FS.ok || !srvOk() || !EIN.liste || ODLAUF) return;
  ODLAUF = true; let n = 0;
  try {
    const map = (await kvGet('odSpiegel')) || {}; let geaendert = false;
    for (const e of EIN.liste) {
      const p = einPfad(e), key = p ? p.join('/') : '';
      if ((map[e.id] || '') === key) continue;
      if (map[e.id]) await odLoeschen(map[e.id].split('/'));
      if (e.status === 'hochgeladen' && e.typ) await odLoeschen(['Eingangsbelege', '2 Bereit für DATEV', e.typ, e.dateiname]);
      if (!key) { delete map[e.id]; geaendert = true; continue; }
      if (!(await odGibts(p))) {
        if (n >= 10) continue; // Rest beim nächsten Lauf
        const j = await srv('eingangDatei', { id: e.id });
        await writePath(p, new Blob([Uint8Array.from(atob(j.b64), c => c.charCodeAt(0))], { type: j.typ })); n++;
      }
      map[e.id] = key; geaendert = true;
    }
    if (geaendert) await kvSet('odSpiegel', map);
    if (n) toast(`${n} Eingangsbeleg${n === 1 ? '' : 'e'} im OneDrive-Ordner abgelegt.`);
  } catch (err) { console.warn('OneDrive-Spiegel', err); }
  finally { ODLAUF = false; }
  if (n >= 10) setTimeout(oneDriveSpiegeln, 2000);
}

// ---------- Zu zahlen (Eingangsrechnungen) ----------
const WTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const zahlKonten = () => ((S().zahlen || {}).konten && S().zahlen.konten.length ? S().zahlen.konten : ['Kreissparkasse', 'Amex', 'PayPal', 'Bar', 'Sonstiges']);
const zahlKontoStd = z => z.weg === 'amex' ? 'Amex' : z.weg === 'paypal' ? 'PayPal' : zahlKonten()[0];
const zahlTag = () => num((S().zahlen || {}).tag ?? 5);
const ibanFmt = i => String(i || '').replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim();
function zahlAusForm(fd, e) {
  const z = { ...(e.zahlung || {}) };
  z.status = fd.zstatus; z.faellig = fd.zfaellig; z.skontoProz = num(fd.zskonto) || 0; z.skontoBis = fd.zskontobis || ''; z.iban = String(fd.ziban || '').replace(/\s/g, '').toUpperCase(); z.zweck = fd.zzweck.trim(); z.empfaenger = fd.lieferant.trim() || e.lieferant; z.konto = fd.zkonto; z.quelle = 'geprueft';
  if (z.status === 'bezahlt' && !z.bezahltAm) { z.bezahltAm = today(); z.bezahltBetrag = num(fd.betrag); }
  return z;
}
const tagPlusApp = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
function naechsterZahltagApp(ab = today()) { let d = ab; for (let i = 0; i < 7; i++) { if (new Date(d + 'T12:00:00').getDay() === zahlTag()) return d; d = tagPlusApp(d, 1); } return ab; }
const zFrist = e => { const z = e.zahlung || {}; return z.skontoBis && z.skontoBis >= today() ? z.skontoBis : (z.faellig || e.datum); };
const zSkontoAktiv = e => { const z = e.zahlung || {}; return !!(z.skontoProz && z.skontoBis && z.skontoBis >= today()); };
const zBetrag = e => Math.round(num(e.betrag) * (zSkontoAktiv(e) ? 1 - num(e.zahlung.skontoProz) / 100 : 1) * 100) / 100;
const zOffen = () => (EIN.liste || []).filter(e => eingeordnet(e) && einArt(e) === 'rechnung' && e.zahlung && e.zahlung.status === 'offen');
function zGruppen() {
  const zt = naechsterZahltagApp(), folg = naechsterZahltagApp(tagPlusApp(zt, 1)), h = today();
  const l = zOffen().sort((a, b) => zFrist(a).localeCompare(zFrist(b)));
  return { zt, folg, ueber: l.filter(e => zFrist(e) < h), dringend: l.filter(e => zFrist(e) >= h && zFrist(e) < zt), zahltag: l.filter(e => zFrist(e) >= zt && zFrist(e) < folg), spaeter: l.filter(e => zFrist(e) >= folg) };
}
let ZAUSW = null;
function viewZahlen() {
  if (!srvOk()) return `<h1>Zu zahlen</h1><div class="empty">Dafür muss zuerst der Abgleich eingerichtet sein.</div>`;
  if (!EIN.liste && !EIN.laden && !EIN.err) setTimeout(() => einLaden(), 0);
  if (!EIN.liste) return `<h1>Zu zahlen</h1><div class="empty">Lade …</div>`;
  const g = zGruppen(), alle = EIN.liste.filter(e => eingeordnet(e) && einArt(e) === 'rechnung');
  const auto = alle.filter(e => e.zahlung && e.zahlung.status === 'automatisch' && (e.zahlung.faellig || e.datum) >= tagPlusApp(today(), -30));
  const bez = alle.filter(e => e.zahlung && e.zahlung.status === 'bezahlt').sort((a, b) => String(b.zahlung.bezahltAm || '').localeCompare(String(a.zahlung.bezahltAm || ''))).slice(0, 40);
  const ohne = alle.filter(e => !e.zahlung);
  const sum = l => l.filter(e => e.waehrung !== 'USD').reduce((s2, e) => s2 + zBetrag(e), 0);
  const skontoErsparnis = zOffen().filter(zSkontoAktiv).reduce((s2, e) => s2 + num(e.betrag) - zBetrag(e), 0);
  const zfaellig = [...g.ueber, ...g.dringend, ...g.zahltag];
  if (!ZAUSW) ZAUSW = new Set(zfaellig.filter(e => e.zahlung.iban && e.waehrung !== 'USD').map(e => e.id));
  const zeile = (e, mitAuswahl) => `<tr data-ein="${esc(e.id)}">${mitAuswahl ? `<td style="width:28px"><input type="checkbox" data-act="z-ausw" data-id="${esc(e.id)}" ${ZAUSW.has(e.id) ? 'checked' : ''} ${e.zahlung.iban && e.waehrung !== 'USD' ? '' : 'disabled title="ohne IBAN nicht in der SEPA-Datei"'}></td>` : ''}<td class="mono">${dde(zFrist(e))}${zSkontoAktiv(e) ? ` <span class="chip offen">${fmt(e.zahlung.skontoProz)} % Skonto</span>` : ''}</td><td>${esc(e.lieferant)}</td><td class="hide-m small mono">${esc(einRnr(e))}</td><td class="hide-m small mono">${e.zahlung.iban ? esc(ibanFmt(e.zahlung.iban)) : '<span class="muted">keine IBAN</span>'}</td><td class="r mono">${e.waehrung === 'USD' ? '$ ' + fmt(zBetrag(e)) : eur(zBetrag(e))}</td><td><button class="btn sm gold" data-act="z-bezahlt" data-id="${esc(e.id)}">Überwiesen</button></td></tr>`;
  const tab = (titel, l, hinweis, auswahl) => l.length ? `<h2>${titel} <span class="muted small">(${l.length} · ${eur(sum(l))})</span></h2>${hinweis ? `<p class="small muted" style="margin-top:-4px">${hinweis}</p>` : ''}<table class="list"><thead><tr>${auswahl ? '<th></th>' : ''}<th>Frist</th><th>Lieferant</th><th class="hide-m">Rechnungsnr.</th><th class="hide-m">IBAN</th><th class="r">Betrag</th><th></th></tr></thead><tbody>${l.map(e => zeile(e, auswahl)).join('')}</tbody></table>` : '';
  return `<div class="bar"><h1 style="margin:0">Zu zahlen</h1><span class="grow"></span><button class="btn" data-act="z-csv">Zahlungsprotokoll (CSV)</button><button class="btn pri" data-act="z-sepa">SEPA-Datei für ${WTAGE[zahlTag()]}</button></div>
  <div class="kpis"><div class="kpi warn"><span>Offen gesamt</span><b>${eur(sum(zOffen()))}</b></div><div class="kpi"><span>${WTAGE[zahlTag()]}, ${dde(g.zt)} überweisen</span><b>${eur(sum(zfaellig))}</b></div><div class="kpi"><span>Skonto-Ersparnis möglich</span><b>${eur(skontoErsparnis)}</b></div></div>
  ${tab('Überfällig', g.ueber, 'Frist schon vorbei – möglichst sofort überweisen.', true)}
  ${tab('Dringend vor dem Überweisungstag', g.dringend, `Frist bzw. Skonto endet vor ${WTAGE[zahlTag()]}, ${dde(g.zt)} – lieber vorher überweisen.`, true)}
  ${tab(`Am ${WTAGE[zahlTag()]}, ${dde(g.zt)} überweisen`, g.zahltag, 'Fällig bis zum übernächsten Überweisungstag – mit Skonto, wo möglich.', true)}
  ${tab('Später', g.spaeter, '', false)}
  ${!zOffen().length ? '<div class="empty">Keine offenen Rechnungen. 👍</div>' : ''}
  ${auto.length ? `<h2>Automatisch (Lastschrift) <span class="muted small">(${auto.length})</span></h2><table class="list"><tbody>${auto.map(e => `<tr data-ein="${esc(e.id)}"><td class="mono">${dde(e.zahlung.faellig || e.datum)}</td><td>${esc(e.lieferant)}</td><td class="hide-m small mono">${esc(einRnr(e))}</td><td class="r mono">${einBetrag(e)}</td><td><span class="chip">Lastschrift</span></td></tr>`).join('')}</tbody></table>` : ''}
  ${ohne.length ? `<h2>Noch ohne Zahlungsangabe <span class="muted small">(${ohne.length})</span></h2><p class="small muted" style="margin-top:-4px">Ältere Belege – öffnen und unter „Zahlung“ den Status setzen.</p><table class="list"><tbody>${ohne.map(e => `<tr data-ein="${esc(e.id)}"><td class="mono">${dde(e.datum)}</td><td>${esc(e.lieferant)}</td><td class="r mono">${einBetrag(e)}</td></tr>`).join('')}</tbody></table>` : ''}
  ${bez.length ? `<h2>Bezahlt</h2><table class="list"><thead><tr><th>Bezahlt am</th><th>Lieferant</th><th class="hide-m">Rechnungsnr.</th><th class="hide-m">Konto</th><th class="r">Betrag</th><th></th></tr></thead><tbody>${bez.map(e => `<tr data-ein="${esc(e.id)}"><td class="mono">${dde(e.zahlung.bezahltAm || '')}</td><td>${esc(e.lieferant)}</td><td class="hide-m small mono">${esc(einRnr(e))}</td><td class="hide-m small">${esc(e.zahlung.konto || '')}</td><td class="r mono">${eur(e.zahlung.bezahltBetrag ?? e.betrag)}</td><td><button class="btn sm" data-act="z-offen" data-id="${esc(e.id)}">zurück auf offen</button></td></tr>`).join('')}</tbody></table>` : ''}
  <p class="small muted">Überweisungstag: ${WTAGE[zahlTag()]} (Einstellungen › Zu zahlen). Am Überweisungstag kommt morgens eine Mail mit allen fälligen Rechnungen, im Kalender steht ein Termin „Überweisungen“. Wird etwas vorher fällig, kommt eine Extra-Mail.</p>`;
}
function zBezahltForm(e) {
  modal(`<h2>${esc(e.lieferant)} – als bezahlt dokumentieren</h2><form class="grid g2" id="zbf">
    <div><label>Bezahlt am</label><input type="date" name="am" value="${today()}"></div>
    <div><label>Betrag</label><input name="betrag" inputmode="decimal" value="${fmt(zBetrag(e))}"></div>
    <div><label>Konto</label><select name="konto">${zahlKonten().map(k => `<option ${k === zahlKontoStd(e.zahlung || {}) ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
    <div><label>Notiz (optional)</label><input name="notiz"></div>
    <div class="span2 small muted">${einRnr(e) ? 'Rechnung ' + esc(einRnr(e)) + ' · ' : ''}${zSkontoAktiv(e) ? `inkl. ${fmt(e.zahlung.skontoProz)} % Skonto (statt ${eur(e.betrag)})` : 'Rechnungsbetrag ' + einBetrag(e)}</div></form>
    <div class="actions"><button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Speichern</button></div>`,
    async act => {
      const fd = Object.fromEntries(new FormData($('#zbf')));
      try {
        const j = await srv('zahlungSetzen', { id: e.id, zahlung: { status: 'bezahlt', bezahltAm: fd.am, bezahltBetrag: num(fd.betrag), konto: fd.konto, notiz: fd.notiz }, eintrag: { aktion: 'bezahlt', am: fd.am, betrag: num(fd.betrag), konto: fd.konto, notiz: fd.notiz } });
        EIN.liste = j.liste; ZAUSW && ZAUSW.delete(e.id); route(); toast(`${e.lieferant}: als bezahlt dokumentiert.`); return true;
      } catch (err) { toast('Speichern fehlgeschlagen: ' + err.message, true); return false; }
    });
}
const sepaTxt = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^A-Za-z0-9 /\-?:().,'+]/g, ' ').replace(/\s+/g, ' ').trim();
function sepaDatei(l, datum) {
  const F = S().firma, x = s => sepaTxt(s).replace(/&/g, '+'), summe = l.reduce((s2, e) => s2 + zBetrag(e), 0).toFixed(2), id = 'KUHTIQ' + Date.now();
  const tx = l.map((e, i) => `<CdtTrfTxInf><PmtId><EndToEndId>${x((einRnr(e) || 'BELEG' + (i + 1))).slice(0, 35) || 'NOTPROVIDED'}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${zBetrag(e).toFixed(2)}</InstdAmt></Amt><Cdtr><Nm>${x(e.zahlung.empfaenger || e.lieferant).slice(0, 70)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${e.zahlung.iban}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>${x(e.zahlung.zweck || ('Rechnung ' + einRnr(e))).slice(0, 140)}</Ustrd></RmtInf></CdtTrfTxInf>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09"><CstmrCdtTrfInitn><GrpHdr><MsgId>${id}</MsgId><CreDtTm>${new Date().toISOString().slice(0, 19)}</CreDtTm><NbOfTxs>${l.length}</NbOfTxs><CtrlSum>${summe}</CtrlSum><InitgPty><Nm>${x(F.name)}</Nm></InitgPty></GrpHdr><PmtInf><PmtInfId>${id}-1</PmtInfId><PmtMtd>TRF</PmtMtd><BtchBookg>true</BtchBookg><NbOfTxs>${l.length}</NbOfTxs><CtrlSum>${summe}</CtrlSum><PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf><ReqdExctnDt><Dt>${datum}</Dt></ReqdExctnDt><Dbtr><Nm>${x(F.name)}</Nm></Dbtr><DbtrAcct><Id><IBAN>${String(F.iban).replace(/\s/g, '')}</IBAN></Id></DbtrAcct><DbtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></DbtrAgt><ChrgBr>SLEV</ChrgBr>${tx}</PmtInf></CstmrCdtTrfInitn></Document>`;
}
async function zSepa() {
  const l = zOffen().filter(e => ZAUSW && ZAUSW.has(e.id) && e.zahlung.iban && e.waehrung !== 'USD' && zBetrag(e) > 0);
  if (!l.length) return toast('Keine Rechnung mit IBAN ausgewählt.', true);
  const datum = today();
  download(new Blob([sepaDatei(l, datum)], { type: 'application/xml' }), `Sammelueberweisung ${datum} KUHTIQ.xml`);
  if (confirm(`SEPA-Datei mit ${l.length} Überweisung(en) über ${eur(l.reduce((s2, e) => s2 + zBetrag(e), 0))} wurde heruntergeladen (Ausführung ${dde(datum)}).\n\nIm Online-Banking der Kreissparkasse unter „Sammelüberweisung / SEPA-Datei hochladen“ einlesen und freigeben.\n\nJetzt alle ${l.length} als bezahlt (${zahlKonten()[0]}, ${dde(datum)}) dokumentieren?`)) {
    for (const e of l) { const j = await srv('zahlungSetzen', { id: e.id, zahlung: { status: 'bezahlt', bezahltAm: datum, bezahltBetrag: zBetrag(e), konto: zahlKonten()[0] }, eintrag: { aktion: 'bezahlt (SEPA-Datei)', am: datum, betrag: zBetrag(e), konto: zahlKonten()[0] } }); EIN.liste = j.liste; }
    ZAUSW = null; route(); toast(`${l.length} Zahlungen dokumentiert.`);
  }
}
function zCsv() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = (EIN.liste || []).filter(e => eingeordnet(e)).sort((a, b) => a.datum.localeCompare(b.datum)).map(e => { const z = e.zahlung || {}; return [dde(e.datum), e.lieferant, einRnr(e), EIN_ARTKURZ[einArt(e)], e.typ || '', String(num(e.betrag).toFixed(2)).replace('.', ','), e.waehrung || 'EUR', z.status === 'bezahlt' ? 'bezahlt' : z.status === 'automatisch' ? 'Lastschrift' : z.status === 'offen' ? 'offen' : '', dde(z.faellig || ''), dde(z.bezahltAm || ''), z.konto || '', z.bezahltBetrag !== undefined ? String(num(z.bezahltBetrag).toFixed(2)).replace('.', ',') : '', e.dateiname].map(q).join(';'); });
  const head = ['Belegdatum', 'Lieferant', 'Rechnungsnr', 'Art', 'Belegtyp', 'Betrag', 'Währung', 'Zahlstatus', 'Fällig', 'Bezahlt am', 'Konto', 'Bezahlt Betrag', 'Datei'].map(q).join(';');
  download(new Blob(['﻿' + [head, ...rows].join('\r\n')], { type: 'text/csv' }), `Eingangsbelege und Zahlungen ${today()}.csv`);
}
function zahlSettingsHtml() {
  const z = S().zahlen || {};
  return `<h2>Zu zahlen</h2><div class="card grid g3">
    <div><label>Überweisungstag</label><select data-act="z-tag">${[1, 2, 3, 4, 5].map(d => `<option value="${d}" ${d === zahlTag() ? 'selected' : ''}>${WTAGE[d]}</option>`).join('')}</select></div>
    <div><label>Erinnerung per Mail</label><select data-act="z-mail"><option value="1" ${z.mail !== false ? 'selected' : ''}>an</option><option value="0" ${z.mail === false ? 'selected' : ''}>aus</option></select></div>
    <div><label>Kalendereintrag „Überweisungen“</label><select data-act="z-kal"><option value="1" ${z.kalender !== false ? 'selected' : ''}>an (Google Kalender)</option><option value="0" ${z.kalender === false ? 'selected' : ''}>aus</option></select></div>
    <div class="span2"><label>Konten / Zahlungswege (einer pro Zeile)</label><textarea id="zkonten" style="min-height:90px">${esc(zahlKonten().join('\n'))}</textarea></div>
    <div class="small muted" style="align-self:end">Das erste Konto wird für Überweisungen und die SEPA-Datei verwendet (IBAN aus „Firma &amp; Briefpapier“).</div>
  </div>`;
}
async function zahlEinstellungenSenden(jetzt) { const z = S().zahlen || {}; try { await srv('zahlEinstellungen', { zahltag: zahlTag(), kalender: z.kalender !== false, zahlmail: z.mail !== false, jetzt: !!jetzt }); } catch (e) { toast('Server-Einstellung fehlgeschlagen: ' + e.message, true); } }
let SUCHQ = '';
function viewSuche() {
  if (srvOk() && !EIN.liste && !EIN.laden && !EIN.err) setTimeout(() => einLaden(), 0);
  const q = norm(SUCHQ), worte = q.split(/\s+/).filter(Boolean);
  const passt = txt => worte.length && worte.every(w => norm(txt).includes(w));
  const eigene = worte.length ? DB.data.belege.filter(b => passt([ART[b.art], b.nummer, kundeName(kundeById(b.kundeId)), (b.adresse || []).join(' '), dde(b.datum), fmt(calc(b).brutto), b.bezug, b.hinweise, b.positionen.map(p => p.name + ' ' + (p.beschreibung || '')).join(' ')].join(' '))).sort((a, b) => b.datum.localeCompare(a.datum)) : [];
  const ein = worte.length ? (EIN.liste || []).filter(e => passt([e.lieferant, e.betreff, einRnr(e), e.dateiname, e.notiz, e.typ, e.von, fmt(e.betrag), dde(e.datum), e.status === 'aussortiert' ? 'aussortiert' : ''].join(' '))).sort((a, b) => b.datum.localeCompare(a.datum)) : [];
  return `<h1>Belege suchen</h1>
  <div class="bar"><input class="search" id="suchq" placeholder="Rechnungsnummer, Kunde, Lieferant, Artikel, Betrag, Datum …" value="${esc(SUCHQ)}" data-f="suchq" style="max-width:none;flex:1"></div>
  ${!worte.length ? '<div class="empty">Suchbegriff eingeben – durchsucht eigene Belege (Angebote, Aufträge, Rechnungen, Spenden) und alle Eingangsbelege.</div>' : `
  <h2>Eigene Belege (${eigene.length})</h2>
  ${eigene.length ? `<table class="list"><thead><tr><th>Nummer</th><th>Kunde</th><th class="hide-m">Art</th><th class="hide-m">Datum</th><th class="r">Brutto</th><th>Status</th></tr></thead><tbody>${eigene.slice(0, 100).map(b => `<tr data-open="${b.id}"><td class="mono">${esc(b.nummer || 'Entwurf')}</td><td>${esc(kundeName(kundeById(b.kundeId)) || (b.adresse || [])[0] || '—')}</td><td class="hide-m">${ART[b.art]}</td><td class="hide-m">${dde(b.datum)}</td><td class="r mono">${eur(calc(b).brutto)}</td><td>${chipFor(b)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Keine Treffer.</div>'}
  <h2>Eingangsbelege (${ein.length})</h2>
  ${!srvOk() ? '<div class="empty">Eingangsbelege sind erst nach Einrichtung des Abgleichs durchsuchbar.</div>' : !EIN.liste ? '<div class="empty">Eingangsbelege werden geladen …</div>' : ein.length ? `<table class="list"><thead><tr><th>Datum</th><th>Lieferant</th><th class="hide-m">Rechnungsnr.</th><th class="hide-m">Typ</th><th class="r">Betrag</th><th>Status</th></tr></thead><tbody>${ein.slice(0, 100).map(e => `<tr data-ein="${esc(e.id)}"><td class="mono">${dde(e.datum)}</td><td>${esc(e.lieferant)}</td><td class="hide-m mono small">${esc(einRnr(e))}</td><td class="hide-m small">${esc(e.typ || '')}</td><td class="r mono">${einBetrag(e)}</td><td>${e.status === 'geprueft' ? '<span class="chip bezahlt">geprüft</span>' : e.status === 'aussortiert' ? '<span class="chip storniert">aussortiert</span>' : '<span class="chip offen">prüfen</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Keine Treffer.</div>'}`}`;
}
function einSettingsHtml() {
  return `<h2>Eingangsbelege</h2><div class="card grid g2">
    <div class="span2 small muted" style="margin-top:0">Belegtypen = Reiter in DATEV Unternehmen online – einer pro Zeile. Die Nummern je Typ vergibt die App fortlaufend; der Typ wird je Lieferant gemerkt.</div>
    <div><label>Belegtypen</label><textarea id="eintypen" style="min-height:170px">${esc(einTypen().join('\n'))}</textarea></div>
    <div><label>Einsammeln ab Datum</label><input type="date" id="einab" value="${esc(EIN.ab || '')}"><p class="small muted">Ältere Mails werden ignoriert. Nach einer Änderung auf „Jetzt einsammeln“ tippen.</p><button class="btn" data-act="ein-sammeln">Jetzt einsammeln</button></div>
    <div class="span2"><label>Absender ignorieren (gehören nicht zur KUHTIQ GmbH)</label><textarea id="einignorieren" style="min-height:70px" placeholder="eine Zeile je Name oder Domain, z. B. ionos">${esc((EIN.ignorieren || ['ionos']).join('\n'))}</textarea><p class="small muted">Mails, deren Absender oder Betreff einen dieser Begriffe enthält, werden nicht eingesammelt.</p></div>
  </div>`;
}
setInterval(() => { if (document.visibilityState === 'visible' && srvOk() && Date.now() - EIN.zeit > 5 * 60000) einLaden(); }, 60000);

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
const ctx = () => ({ settings: S(), calc, num, addressLines, shortNr, kunde: b => kundeById(b.kundeId), zahlungText, zeigeBank });

async function pdfBlob(b) { const doc = await KPDF.build(b, ctx()); return doc.output('blob'); }
function pdfName(b) { return `${ART[b.art]} ${(b.nummer || 'Entwurf').replace(/[\\/:*?"<>|]/g, '-')}.pdf`; }
function pdfPfad(b) { return [b.art === 'storno' ? 'Stornorechnungen' : ARTPL[b.art], b.datum.slice(0, 4), pdfName(b)]; }
async function storePdf(b, blob) {
  if (!FS.ok && FS.handle) { try { FS.ok = (await FS.handle.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch { FS.ok = false; } if (FS.ok) { try { await folderSync(); } catch { } renderStorage(); } }
  const wo = [];
  if (FS.ok) { try { await writePath(pdfPfad(b), blob); wo.push(FS.handle.name + ' › ' + pdfPfad(b).join(' › ')); } catch (e) { toast('PDF konnte nicht im OneDrive-Ordner gespeichert werden: ' + e.message, true); } }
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
  else if (view === 'uebersicht') app.innerHTML = viewUebersicht();
  else if (view === 'eingang') app.innerHTML = viewEingang();
  else if (view === 'hinzu') app.innerHTML = viewHinzu();
  else if (view === 'konto') app.innerHTML = viewKonto();
  else if (view === 'suche') { app.innerHTML = viewSuche(); }
  else if (view === 'zahlen') app.innerHTML = viewZahlen();
  if (FS.supported && !FS.ok) app.insertAdjacentHTML('afterbegin', `<div class="banner" style="background:#f6dedb;border-color:#e3b3ad"><b>Achtung:</b> Daten und PDFs werden gerade <b>nicht</b> im OneDrive-Ordner gespeichert${FS.handle ? ` (Ordner „${esc(FS.handle.name)}“ ist nicht freigegeben)` : ''}.<button class="btn pri sm" data-act="${FS.handle ? 'folder' : 'folder-new'}">${FS.handle ? 'Ordner verbinden' : 'OneDrive-Ordner wählen'}</button></div>`);
  if (!srvOk()) app.insertAdjacentHTML('afterbegin', `<div class="banner" data-syncbanner="1"><span><b>Abgleich Handy ↔ PC</b> ist auf diesem Gerät noch nicht eingerichtet.</span><a class="btn pri sm" href="#/einstellungen">Einrichten</a></div>`);
  const side = $('.side'); if (side) { side.classList.remove('more-open'); const mb = $('.more-btn'); if (mb) mb.classList.toggle('on', !!side.querySelector('a.more-item.on')); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
document.addEventListener('click', e => { const m = e.target.closest('[data-more]'); if (m) { e.preventDefault(); $('.side').classList.toggle('more-open'); } else if (!e.target.closest('.side')) $('.side')?.classList.remove('more-open'); });

// ---------- Ansicht: Belegliste ----------
let LISTQ = '';
function viewList(art) {
  const all = DB.data.belege.filter(b => b.art === art || (art === 'rechnung' && b.art === 'storno'));
  const q = norm(LISTQ);
  const rows = all.filter(b => !q || norm([b.nummer, kundeName(kundeById(b.kundeId)), (b.adresse || []).join(' ')].join(' ')).includes(q))
    .sort((a, b) => (b.datum + b.erstellt).localeCompare(a.datum + a.erstellt));
  const offen = art === 'rechnung' ? all.reduce((s, b) => s + offenBetrag(b), 0) : 0;
  return `<h1>${ARTPL[art]}</h1>
  <div class="bar"><input class="search" placeholder="Suchen nach Nummer oder Kunde…" value="${esc(LISTQ)}" data-f="listq">
  <span class="grow"></span>${art === 'rechnung' && offen ? `<span class="muted">Offen: <b>${eur(offen)}</b></span>` : ''}
  <button class="btn pri" data-act="new" data-art="${art}">+ Neue${{ angebot: 's Angebot', auftrag: 'r Auftrag', rechnung: ' Rechnung', spende: ' Sachspende' }[art]}</button></div>
  ${rows.length ? `<table class="list"><thead><tr><th>Nummer</th><th>Kunde</th><th class="hide-m">Datum</th><th class="r">Brutto</th><th>Status</th></tr></thead><tbody>
  ${rows.map(b => `<tr data-open="${b.id}"><td class="mono">${b.nummer ? esc(b.nummer) : '<span class="muted">Entwurf</span>'}${b.art === 'storno' ? ' <span class="small muted">Storno</span>' : ''}</td>
    <td>${esc(kundeName(kundeById(b.kundeId)) || (b.adresse || [])[0] || '—')}</td><td class="hide-m">${dde(b.datum)}</td>
    <td class="r mono">${eur(calc(b).brutto)}</td><td>${chipFor(b)}</td></tr>`).join('')}
  </tbody></table>` : `<div class="empty">${q ? 'Nichts gefunden.' : `Noch keine ${ARTPL[art]}. Mit „+ Neu…“ legen Sie die erste an.`}</div>`}`;
}

// ---------- Ansicht: Editor ----------
function viewEditor(b) {
  const lock = b.status !== 'entwurf';
  const ro = lock ? 'readonly' : '';
  const k = kundeById(b.kundeId);
  const c = calc(b);
  const src = b.bezugId && belegById(b.bezugId);
  const kinder = DB.data.belege.filter(x => x.bezugId === b.id);
  let banner = '';
  if (lock) {
    const acts = [];
    if (b.art === 'angebot') { acts.push(`<button class="btn" data-act="convert" data-to="auftrag">In Auftrag umwandeln</button>`, `<button class="btn gold" data-act="convert" data-to="rechnung">In Rechnung umwandeln</button>`); if (b.status === 'offen') acts.push(`<button class="btn" data-act="status" data-s="abgelehnt">Abgelehnt</button>`); }
    if (b.art === 'auftrag') acts.push(`<button class="btn gold" data-act="convert" data-to="rechnung">In Rechnung umwandeln</button>`);
    if (b.art === 'rechnung' && b.status === 'offen') acts.push(`<button class="btn gold" data-act="zahlung" data-id="${b.id}">Zahlung erfassen</button>`);
    if (b.art === 'rechnung' && b.status !== 'storniert') acts.push(`<button class="btn danger" data-act="storno">Stornieren</button>`);
    acts.unshift(`<button class="btn pri" data-act="mail">✉ Per E-Mail senden</button>`);
    banner = `<div class="banner lock"><span>🔒 <b>${ART[b.art]} ${esc(b.nummer)}</b> ist abgeschlossen und kann nicht mehr geändert werden.</span><span class="grow"></span>${acts.join('')}</div>`;
  }
  const links = [src && `aus ${ART[src.art]} <a href="#/beleg/${src.id}">${esc(src.nummer || 'Entwurf')}</a>`, ...kinder.map(x => `→ ${ART[x.art]} <a href="#/beleg/${x.id}">${esc(x.nummer || 'Entwurf')}</a>`)].filter(Boolean);
  return `<div class="bar"><a class="btn sm" href="#/belege/${b.art === 'storno' ? 'rechnung' : b.art}">← ${ARTPL[b.art === 'storno' ? 'rechnung' : b.art]}</a><span class="grow"></span>${links.length ? `<span class="small muted">${links.join(' · ')}</span>` : ''}</div>
  <h1>${ART[b.art]} ${b.nummer ? esc(b.nummer) : `<span class="muted" style="font-weight:400">Entwurf – wird ${esc(previewNumber(b.art))}</span>`} ${chipFor(b)}</h1>
  ${banner}
  <div class="ed"><div>
    <div class="card grid g2">
      <div class="span2"><label>Kunde</label>
        ${lock ? `<div class="addr">${esc(addressLines(b).join('\n'))}</div>` : `<div class="combo"><input id="kq" placeholder="Kunde suchen…" value="${esc(kundeName(k))}" data-combo="kunde" autocomplete="off"><div class="drop" id="kdrop" hidden></div></div>
        ${k ? `<div class="addr">${esc(kundeAddress(k).join('\n'))}</div>` : ''}`}
      </div>
      <div><label>${b.art === 'angebot' ? 'Angebotsdatum' : 'Datum'}</label><input type="date" value="${b.datum}" data-f="datum" ${ro}></div>
      ${b.art === 'rechnung' ? `<div><label>Leistungs-/Lieferdatum</label><input type="date" value="${b.leistungsdatum}" data-f="leistungsdatum" ${ro} placeholder=""><div class="small muted">leer = Rechnungsdatum</div></div>` : ''}
      ${b.art === 'angebot' ? `<div><label>Gültig bis</label><input type="date" value="${b.gueltigBis}" data-f="gueltigBis" ${ro}></div>` : ''}
    </div>

    <h2>Positionen</h2>
    <div class="card">
      <div class="pos-head"><span>Pos</span><span>Artikel / Leistung</span><span class="r">Menge</span><span>Einheit</span><span class="r">Preis netto</span><span class="r">Rabatt %</span><span>USt.</span><span class="r">Gesamt</span><span></span></div>
      <div id="positions">${b.positionen.map((p, i) => posRow(p, i, c.lines[i], lock)).join('')}</div>
      ${lock ? '' : `<div class="combo" style="margin-top:10px"><input id="aq" placeholder="+ Artikel suchen oder freie Position eingeben (Enter)…" data-combo="artikel" autocomplete="off"><div class="drop" id="adrop" hidden></div></div>`}
    </div>

    <h2>Texte</h2>
    <div class="card grid">
      <div><label>Einleitung (über der Tabelle, optional)</label><textarea data-f="einleitung" ${ro} style="min-height:50px">${esc(b.einleitung)}</textarea></div>
      <div><label>Bezug</label><textarea data-f="bezug" ${ro} style="min-height:44px">${esc(b.bezug)}</textarea></div>
      <div ${b.art === 'spende' ? 'hidden' : ''}><label>Zahlungsbedingung</label><select data-f="zahlung" ${lock ? 'disabled' : ''}>${zahlungOptions(b.zahlung || 'keine')}</select>${zahlungText(b, c) ? `<div class="small muted" style="margin-top:4px">${esc(zahlungText(b, c))}</div>` : ''}</div>
      <div><label>Hinweise (Lieferzeit, Versand …)</label><textarea data-f="hinweise" ${ro}>${esc(b.hinweise)}</textarea></div>
      ${c.groups.some(g => g.rate === 0) ? `<div><label>Grund für 0 % USt. (Pflichtangabe)</label><textarea data-f="steuerhinweis" ${ro} style="min-height:44px">${esc(b.steuerhinweis)}</textarea></div>` : ''}
      ${b.art === 'rechnung' || b.art === 'storno' ? `<div class="small muted">Bankverbindung und Verwendungszweck werden automatisch angefügt.</div>` : ''}
    </div>
  </div>
  <div class="ed-side">
    <div class="card tot" id="totals">${totalsHtml(b, c, lock)}</div>
    <div class="intern" id="intern">${internHtml(c)}</div>
    ${zahlungenHtml(b)}
    ${versandHtml(b)}
    <div class="card grid ed-actions">
      <button class="btn" data-act="preview"><span class="lab-d">PDF-</span>Vorschau</button>
      ${lock ? `<button class="btn pri" data-act="pdf"><span class="lab-d">PDF herunterladen${FS.ok ? ' / im Ordner speichern' : ''}</span><span class="lab-m">PDF</span></button><button class="btn" data-act="copy"><span class="lab-d">Als neuen Entwurf kopieren</span><span class="lab-m">Kopieren</span></button>`
      : `<button class="btn pri" data-act="finalize"><span class="lab-d">Abschließen &amp; Nummer vergeben</span><span class="lab-m">Abschließen</span></button>
         <button class="btn danger" data-act="delete"><span class="lab-d">Entwurf löschen</span><span class="lab-m">Löschen</span></button>`}
    </div>
  </div></div>`;
}
function posRow(p, i, L, lock) {
  const ro = lock ? 'readonly' : '', dis = lock ? 'disabled' : '';
  const ekInfo = num(p.ek) ? `EK ${fmt(p.ek, 4)} € · Marge ${num(p.preis) ? fmt((1 - num(p.ek) / (num(p.preis) * (1 - num(p.rabatt) / 100))) * 100, 1) : '–'} %` : '';
  return `<div class="pos" data-i="${i}">
    <span class="nr">${String(i + 1).padStart(2, '0')}</span>
    <div class="main"><input value="${esc(p.name)}" data-p="name" ${ro} placeholder="Bezeichnung"><textarea class="desc" data-p="beschreibung" ${ro} placeholder="Beschreibung (optional)">${esc(p.beschreibung)}</textarea>${ekInfo ? `<div class="ek">🔒 ${ekInfo}</div>` : ''}</div>
    <div data-lab="Menge"><input class="r" value="${fmt(p.menge, 3)}" data-p="menge" ${ro} inputmode="decimal"></div>
    <div data-lab="Einheit"><select data-p="einheit" ${dis}>${unitOptions(p.einheit)}</select></div>
    <div data-lab="${CUR && CUR.art === 'spende' ? 'Wert netto' : 'Preis netto'}"><input class="r" value="${fmt(p.preis, 4)}" data-p="preis" ${ro} inputmode="decimal"></div>
    <div data-lab="Rabatt %"><input class="r" value="${num(p.rabatt) ? fmt(p.rabatt, 2) : ''}" data-p="rabatt" ${ro} inputmode="decimal" placeholder="0"></div>
    <div data-lab="USt."><select data-p="steuer" ${dis}>${[19, 7, 0].map(r => `<option value="${r}" ${num(p.steuer) === r ? 'selected' : ''}>${r} %</option>`).join('')}</select></div>
    <span class="sum" data-sum>${eur(L.net)}${L.rab ? `<div class="small muted">−${fmt(L.rab)} Rabatt</div>` : ''}</span>
    <span class="tools">${lock ? '' : `<button data-act="up" title="nach oben">↑</button><button data-act="down" title="nach unten">↓</button><button data-act="delpos" title="entfernen">✕</button>`}</span>
  </div>`;
}
function totalsHtml(b, c, lock) {
  return `${c.gesamtrabattBetrag ? `<div><span>Zwischensumme</span><span class="mono">${eur(c.zwischensumme)}</span></div>` : ''}
    <div><span>Rabatt auf alles %</span><input class="r" style="width:80px;padding:4px 8px" value="${num(b.gesamtrabatt) ? fmt(b.gesamtrabatt) : ''}" placeholder="0" data-f="gesamtrabatt" ${lock ? 'readonly' : ''} inputmode="decimal"></div>
    ${c.gesamtrabattBetrag ? `<div><span>abzgl. Rabatt</span><span class="mono">−${fmt(c.gesamtrabattBetrag)} €</span></div>` : ''}
    <div><span>Netto</span><span class="mono">${eur(c.netto)}</span></div>
    ${b.art === 'spende' ? '' : c.groups.map(g => `<div><span>USt. ${g.rate} %</span><span class="mono">${eur(g.tax)}</span></div>`).join('')}
    <div class="big"><span>${b.art === 'spende' ? 'Wert' : 'Brutto'}</span><span class="mono">${eur(b.art === 'spende' ? c.netto : c.brutto)}</span></div>`;
}
function internHtml(c) {
  const sp = CUR && CUR.art === 'spende' ? `<div style="margin-top:8px">Umsatzsteuer auf die Sachspende (unentgeltliche Wertabgabe, zur Buchung): <b>${eur(c.steuer)}</b></div>` : '';
  return (c.ek ? `<b>🔒 Nur intern</b> – erscheint nie auf dem Beleg<div style="margin-top:6px">Einkauf: ${eur(c.ek)}<br>Rohertrag: <b>${eur(c.marge)}</b> (${c.netto ? fmt(c.marge / c.netto * 100, 1) : 0} %)</div>` : `<b>🔒 Nur intern</b><div class="small" style="margin-top:4px">Hinterlegen Sie Einkaufspreise bei den Artikeln, dann sehen Sie hier Ihren Rohertrag.</div>`) + sp;
}
function refreshTotals() {
  const c = calc(CUR);
  document.querySelectorAll('#positions .pos').forEach(el => { const L = c.lines[+el.dataset.i]; el.querySelector('[data-sum]').innerHTML = eur(L.net) + (L.rab ? `<div class="small muted">−${fmt(L.rab)} Rabatt</div>` : ''); });
  const tf = document.activeElement?.dataset.f === 'gesamtrabatt';
  if (!tf) $('#totals').innerHTML = totalsHtml(CUR, c, false);
  $('#intern').innerHTML = internHtml(c);
}

// ---------- Kunden ----------
let KQ = '';
function viewKunden() {
  const q = norm(KQ);
  const rows = DB.data.kunden.filter(k => !q || norm(Object.values(k).join(' ')).includes(q)).sort((a, b) => kundeName(a).localeCompare(kundeName(b), 'de'));
  return `<h1>Kunden</h1><div class="bar"><input class="search" placeholder="Suchen…" value="${esc(KQ)}" data-f="kq"><span class="grow"></span><button class="btn pri" data-act="kunde-new">+ Neuer Kunde</button></div>
  ${rows.length ? `<table class="list"><thead><tr><th>Nr.</th><th>Name</th><th class="hide-m">Ort</th><th class="hide-m">E-Mail</th><th>Art</th></tr></thead><tbody>
  ${rows.map(k => `<tr data-kunde="${k.id}"><td class="mono">${esc(k.kundennr)}</td><td>${esc(kundeName(k))}</td><td class="hide-m">${esc([k.plz, k.ort].filter(Boolean).join(' '))}</td><td class="hide-m">${esc(k.email)}</td><td><span class="chip">${k.typ === 'firma' ? 'Firma' : 'Privat'}</span></td></tr>`).join('')}
  </tbody></table>` : '<div class="empty">Keine Kunden gefunden.</div>'}`;
}
function kundeForm(k, onSave, isNew = !k) {
  k = k || { id: uid(), typ: 'firma', land: 'Deutschland', rabatt: 0 };
  const f = (key, lab, cls = '', type = 'text') => `<div class="${cls}"><label>${lab}</label><input type="${type}" name="${key}" value="${esc(key === 'rabatt' ? (num(k[key]) ? fmt(k[key]) : '') : k[key])}"></div>`;
  modal(`<h2>${isNew ? 'Neuer Kunde' : 'Kunde bearbeiten'}</h2><form class="grid g2" id="kf">
    <div class="span2"><label>Art</label><select name="typ"><option value="firma" ${k.typ === 'firma' ? 'selected' : ''}>Firma</option><option value="privat" ${k.typ === 'privat' ? 'selected' : ''}>Privatkunde</option></select></div>
    ${f('firma', 'Firmenname', 'span2')}${f('zusatz', 'Adresszusatz (z. B. Abteilung, z. Hd. …)', 'span2')}
    ${f('anrede', 'Anrede (Herr/Frau)')}<div></div>${f('vorname', 'Vorname')}${f('nachname', 'Nachname')}
    ${f('strasse', 'Straße und Hausnummer', 'span2')}${f('plz', 'PLZ')}${f('ort', 'Ort')}${f('land', 'Land')}${f('ustid', 'USt-IdNr. des Kunden')}
    ${f('email', 'E-Mail', '', 'email')}${f('telefon', 'Telefon')}${f('rabatt', 'Standardrabatt % (auf ganze Belege)')}${f('kundennr', 'Kundennummer')}
    <div class="span2"><label>Notiz (intern)</label><textarea name="notiz">${esc(k.notiz)}</textarea></div>
  </form><div class="actions">${isNew ? '' : '<button class="btn danger" data-m="del" style="margin-right:auto">Löschen</button>'}<button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Speichern</button></div>`,
    async act => {
      if (act === 'del') {
        if (DB.data.belege.some(b => b.kundeId === k.id)) return toast('Kunde hat Belege und kann nicht gelöscht werden.', true);
        if (!confirm('Kunde wirklich löschen?')) return false;
        DB.data.kunden = DB.data.kunden.filter(x => x.id !== k.id); await save(); route(); return true;
      }
      const fd = Object.fromEntries(new FormData($('#kf')));
      fd.rabatt = num(fd.rabatt);
      if (!fd.firma && !fd.nachname) return toast('Bitte Firmenname oder Nachname angeben.', true);
      Object.assign(k, fd);
      if (!k.kundennr) k.kundennr = 'K-' + (S().kundennrNaechste++);
      if (isNew) DB.data.kunden.push(k);
      await save(); onSave ? onSave(k) : route(); return true;
    });
}

// ---------- Artikel ----------
let AQ = '';
function viewArtikel() {
  const q = norm(AQ);
  const rows = DB.data.artikel.filter(a => !q || norm([a.nr, a.name, a.beschreibung].join(' ')).includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return `<h1>Artikel</h1><div class="bar"><input class="search" placeholder="Suchen…" value="${esc(AQ)}" data-f="aq"><span class="grow"></span><button class="btn pri" data-act="artikel-new">+ Neuer Artikel</button></div>
  ${rows.length ? `<table class="list"><thead><tr><th class="hide-m">Nr.</th><th>Bezeichnung</th><th class="r">VK netto</th><th class="r hide-m">EK 🔒</th><th class="r hide-m">Rabatt</th><th class="hide-m">USt.</th></tr></thead><tbody>
  ${rows.map(a => `<tr data-artikel="${a.id}"><td class="mono hide-m">${esc(a.nr)}</td><td>${esc(a.name)}</td><td class="r mono">${eur(a.vk)}</td><td class="r mono hide-m muted">${num(a.ek) ? eur(a.ek) : '–'}</td><td class="r hide-m">${num(a.rabatt) ? fmt(a.rabatt) + ' %' : ''}</td><td class="hide-m">${a.steuer} %</td></tr>`).join('')}
  </tbody></table>` : '<div class="empty">Keine Artikel gefunden.</div>'}`;
}
function artikelForm(a) {
  const isNew = !a; a = a || { id: uid(), einheit: 'Stk.', steuer: 19, ek: 0, vk: 0, rabatt: 0 };
  const f = (key, lab, cls = '', money) => `<div class="${cls}"><label>${lab}</label><input name="${key}" value="${esc(money ? (num(a[key]) || key === 'vk' ? fmt(a[key], 4) : '') : a[key])}" ${money ? 'inputmode="decimal"' : ''}></div>`;
  modal(`<h2>${isNew ? 'Neuer Artikel' : 'Artikel bearbeiten'}</h2><form class="grid g2" id="af">
    ${f('nr', 'Artikelnummer')}<div><label>Einheit</label><select name="einheit">${unitOptions(a.einheit)}</select></div>${f('name', 'Bezeichnung', 'span2')}
    <div class="span2"><label>Beschreibung (erscheint klein unter der Bezeichnung)</label><textarea name="beschreibung">${esc(a.beschreibung)}</textarea></div>
    ${f('vk', 'Verkaufspreis netto €', '', 1)}${f('ek', 'Einkaufspreis netto € 🔒 nur intern', '', 1)}
    ${f('rabatt', 'Standardrabatt %', '', 1)}<div><label>Umsatzsteuer</label><select name="steuer">${[19, 7, 0].map(r => `<option value="${r}" ${num(a.steuer) === r ? 'selected' : ''}>${r} %</option>`).join('')}</select></div>
  </form><div class="actions">${isNew ? '' : '<button class="btn danger" data-m="del" style="margin-right:auto">Löschen</button>'}<button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Speichern</button></div>`,
    async act => {
      if (act === 'del') { if (!confirm('Artikel löschen? Bestehende Belege bleiben unverändert.')) return false; DB.data.artikel = DB.data.artikel.filter(x => x.id !== a.id); await save(); route(); return true; }
      const fd = Object.fromEntries(new FormData($('#af')));
      if (!fd.name) return toast('Bitte eine Bezeichnung eingeben.', true);
      Object.assign(a, fd, { vk: num(fd.vk), ek: num(fd.ek), rabatt: num(fd.rabatt), steuer: num(fd.steuer) });
      if (isNew) DB.data.artikel.push(a);
      await save(); route(); return true;
    });
}

// ---------- Einstellungen ----------
function viewSettings() {
  const s = S(), F = s.firma, n = s.nummern, t = s.texte;
  const f = (path, lab, val, cls = '') => `<div class="${cls}"><label>${lab}</label><input data-s="${path}" value="${esc(val)}"></div>`;
  return `<h1>Einstellungen</h1>
  <h2>Speicherort (OneDrive)</h2><div class="card">
    ${FS.supported ? `<p style="margin-top:0">Wählen Sie einen Ordner <b>in Ihrem OneDrive</b>, z. B. <i>OneDrive › KUHTIQ Belege</i>. Dort speichert die App automatisch alle Daten (${DATAFILE}), jeden Tag eine Sicherung im Unterordner „Sicherungen“ und jedes abgeschlossene PDF sortiert nach Belegart und Jahr (z. B. Rechnungen › 2026).</p>
    <p>${FS.ok ? `<span class="dot ok"></span>Verbunden mit <b>${esc(FS.handle.name)}</b>` : FS.handle ? `<span class="dot"></span>Ordner „${esc(FS.handle.name)}“ muss neu freigegeben werden.` : '<span class="dot"></span>Noch kein Ordner gewählt – Daten liegen nur in diesem Browser.'}</p>
    <button class="btn pri" data-act="folder-new">${FS.handle ? 'Anderen Ordner wählen' : 'Ordner wählen'}</button> ${FS.handle && !FS.ok ? '<button class="btn" data-act="folder">Wieder verbinden</button>' : ''} ${FS.ok ? '<button class="btn" data-act="pdf-alle">Alle PDFs jetzt im Ordner ablegen</button>' : ''}
    <p class="small muted">Tipp: Wenn Chrome/Edge beim Verbinden fragt, „<b>Bei jedem Besuch zulassen</b>“ wählen – dann bleibt der Ordner auch nach einem Neustart verbunden.</p>`
    : '<p style="margin:0">Dieser Browser kann nicht direkt in Ordner speichern. Bitte am PC Chrome oder Edge verwenden. Bis dahin: regelmäßig unten „Sicherung exportieren“.</p>'}
  </div>
  ${syncSettingsHtml()}
  ${srvOk() ? einSettingsHtml() + zahlSettingsHtml() : ''}
  <h2>Firma &amp; Briefpapier</h2><div class="card grid g3">
    ${f('firma.name', 'Firmenname', F.name)}${f('firma.strasse', 'Straße', F.strasse)}${f('firma.plzOrt', 'PLZ Ort', F.plzOrt)}
    ${f('firma.gf', 'Geschäftsführer', F.gf)}${f('firma.registergericht', 'Registergericht', F.registergericht)}${f('firma.hrb', 'Handelsregister', F.hrb)}
    ${f('firma.ustid', 'USt-IdNr.', F.ustid)}${f('firma.steuernr', 'Steuernummer (optional)', F.steuernr)}<div></div>
    ${f('firma.bank', 'Bank', F.bank)}${f('firma.iban', 'IBAN', F.iban)}${f('firma.bic', 'BIC (optional)', F.bic)}
    ${f('firma.kontoinhaber', 'Kontoinhaber', F.kontoinhaber)}
  </div>
  <h2>Nummernkreise</h2><div class="card grid g3">
    ${['angebot', 'auftrag', 'rechnung', 'spende'].map(a => f(`nummern.praefix.${a}`, `Kürzel ${ART[a]}`, n.praefix[a])).join('')}
    ${['angebot', 'auftrag', 'rechnung', 'spende'].map(a => f(`nummern.zaehler.${a}.naechste`, `Nächste Nr. ${ART[a]}`, n.zaehler[a].naechste)).join('')}
    ${f('nummern.stellen', 'Stellen der laufenden Nummer', n.stellen)}${f('nummern.startNeuesJahr', 'Startnummer im neuen Jahr', n.startNeuesJahr)}<div></div>
    <div class="span2 small muted" style="align-self:end">Jede Belegart hat eine eigene, lückenlose Folge. Nächstes Angebot: <b>${esc(previewNumber('angebot'))}</b> · Auftrag: <b>${esc(previewNumber('auftrag'))}</b> · Rechnung: <b>${esc(previewNumber('rechnung'))}</b></div>
  </div>
  <h2>Standardtexte</h2><div class="card grid g2">
    ${f('texte.rabattBezeichnung', 'Bezeichnung für Rabatte', t.rabattBezeichnung)}${f('texte.angebotGueltigTage', 'Angebote gültig (Tage)', t.angebotGueltigTage)}
    <div><label>Standard-Zahlungsbedingung für neue Belege</label><select data-s="texte.zahlungStandard">${zahlungOptions(t.zahlungStandard || 'sofort')}</select></div><div></div>
    <div><label>Hinweise Rechnung</label><textarea data-s="texte.rechnung">${esc(t.rechnung)}</textarea></div>
    <div><label>Hinweise Auftragsbestätigung</label><textarea data-s="texte.auftrag">${esc(t.auftrag)}</textarea></div>
    <div><label>Hinweise Angebot</label><textarea data-s="texte.angebot">${esc(t.angebot)}</textarea></div>
    <div><label>Text Sachspende</label><textarea data-s="texte.spende">${esc(t.spende)}</textarea></div>
    <div><label>Standardgrund bei 0 % USt.</label><textarea data-s="texte.steuerhinweis">${esc(t.steuerhinweis)}</textarea></div>
  </div>
  ${mailSettingsHtml()}
  <h2>Datensicherung</h2><div class="card bar" style="margin:0">
    <button class="btn" data-act="export">Sicherung exportieren (.json)</button>
    <label class="btn" style="margin:0;color:inherit;font-size:inherit">Sicherung importieren<input type="file" accept=".json,application/json" data-act="import" hidden></label>
    <span class="grow"></span>${INSTALL ? '<button class="btn gold" data-act="install">Als App installieren</button>' : ''}
  </div>
  <details style="margin-top:16px"><summary class="small muted">Gefahrenbereich</summary><div class="card" style="margin-top:8px;border-color:#e3b3ad">
    <p style="margin-top:0"><b>Alle Belege löschen und Nummern neu starten</b><br><span class="small muted">Löscht alle Angebote, Aufträge, Rechnungen, Stornos, Spenden und Zahlungen – auf allen verbundenen Geräten. Kunden, Artikel und Einstellungen bleiben. Die Nummern beginnen wieder bei 0001. Vorher wird automatisch eine Sicherung heruntergeladen.</span></p>
    <button class="btn danger" data-act="reset-belege">Alle Belege löschen …</button></div></details>
  <p class="small muted">KUHTIQ Belege ${APPVERSION} · Daten zuletzt gespeichert: ${DB.data.savedAt ? new Date(DB.data.savedAt).toLocaleString('de-DE') : '–'}</p>`;
}

// ---------- Zahlungen ----------
const ZAHLARTEN = ['Überweisung', 'Bar', 'PayPal', 'Karte', 'Lastschrift', 'Sonstiges'];
const bezahltSumme = b => (b.zahlungen || []).reduce((s, z) => r2(s + num(z.betrag)), 0);
const istRechnung = b => b.art === 'rechnung' && b.status !== 'entwurf';
function offenBetrag(b) {
  if (!istRechnung(b) || b.status === 'storniert') return 0;
  if (b.status === 'bezahlt' && !(b.zahlungen || []).length) return 0;
  return r2(calc(b).brutto - bezahltSumme(b));
}
const bezahltAnz = b => b.status === 'bezahlt' && !(b.zahlungen || []).length ? calc(b).brutto : bezahltSumme(b);
function faellig(b) { const z = ZAHLUNG[b.zahlung]; return addDays(b.datum, z && z.tage ? z.tage : 0); }
function zahlStatus(b) {
  if (b.status === 'storniert') return 'storniert';
  if (offenBetrag(b) <= 0.005) return 'bezahlt';
  if (bezahltSumme(b) > 0) return 'teilbezahlt';
  return faellig(b) < today() ? 'ueberfaellig' : 'offen';
}
const chipFor = b => { const s = b.art === 'rechnung' && b.status !== 'entwurf' ? zahlStatus(b) : b.status; return `<span class="chip ${s}">${STATUS[s]}</span>`; };
const kundeVon = b => kundeName(kundeById(b.kundeId)) || (b.adresse || [])[0] || '';
function zahlungForm(b) {
  const o = offenBetrag(b);
  modal(`<h2>Zahlung erfassen: ${esc(b.nummer)}</h2><p class="muted" style="margin-top:0">${esc(kundeVon(b))} · Rechnungsbetrag ${eur(calc(b).brutto)} · offen ${eur(o)}</p>
  <form class="grid g2" id="zf"><div><label>Datum</label><input type="date" name="datum" value="${today()}"></div>
  <div><label>Betrag €</label><input name="betrag" inputmode="decimal" value="${fmt(o)}"></div>
  <div><label>Zahlungsart</label><select name="art">${ZAHLARTEN.map(a => `<option>${a}</option>`).join('')}</select></div>
  <div><label>Notiz (optional)</label><input name="notiz"></div></form>
  <div class="actions"><button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Zahlung speichern</button></div>`,
    async () => {
      const fd = Object.fromEntries(new FormData($('#zf'))), betrag = num(fd.betrag);
      if (!betrag) return toast('Bitte einen Betrag eingeben.', true);
      (b.zahlungen ||= []).push({ id: uid(), datum: fd.datum || today(), betrag, art: fd.art, notiz: fd.notiz });
      b.status = offenBetrag(b) <= 0.005 ? 'bezahlt' : 'offen';
      await save(); route(); toast(`Zahlung über ${eur(betrag)} erfasst.`); return true;
    });
}
function zahlungenHtml(b) {
  if (!istRechnung(b)) return '';
  const z = b.zahlungen || [], o = offenBetrag(b);
  return `<div class="card"><b>Zahlungen</b>${z.length ? z.map(x => `<div class="zrow"><span>${dde(x.datum)} · ${esc(x.art || '')}${x.notiz ? ' · ' + esc(x.notiz) : ''}</span><span class="mono">${eur(x.betrag)} <button class="btn sm" data-act="zdel" data-z="${x.id}" title="Zahlung löschen">✕</button></span></div>`).join('') : `<div class="small muted" style="margin:6px 0">${b.status === 'bezahlt' ? 'Als bezahlt markiert.' : 'Noch keine Zahlung erfasst.'}</div>`}
  <div class="zrow" style="border-top:1px solid var(--line);margin-top:6px;padding-top:6px"><span>Offen</span><b class="mono">${eur(o)}</b></div>
  <div class="small muted">Fällig am ${dde(faellig(b))}</div>
  ${b.status !== 'storniert' && o > 0.005 ? `<button class="btn gold" style="width:100%;margin-top:8px" data-act="zahlung" data-id="${b.id}">Zahlung erfassen</button>` : ''}</div>`;
}
let ZF = 'offen';
function viewZahlungen() {
  const all = DB.data.belege.filter(istRechnung);
  const rows = all.filter(b => ZF === 'alle' || (ZF === 'offen' ? ['offen', 'teilbezahlt', 'ueberfaellig'].includes(zahlStatus(b)) : zahlStatus(b) === 'bezahlt'))
    .sort((a, b) => faellig(a).localeCompare(faellig(b)));
  const offen = all.reduce((s, b) => s + offenBetrag(b), 0);
  const ueber = all.filter(b => zahlStatus(b) === 'ueberfaellig').reduce((s, b) => s + offenBetrag(b), 0);
  const y = today().slice(0, 4);
  const eing = all.flatMap(b => b.zahlungen || []).filter(z => z.datum.startsWith(y)).reduce((s, z) => s + num(z.betrag), 0);
  const tab = (k, l) => `<a href="#/zahlungen" class="${ZF === k ? 'on' : ''}" data-act="zf" data-k="${k}">${l}</a>`;
  return `<h1>Zahlungen</h1>
  <div class="kpis"><div class="kpi"><span>Offen gesamt</span><b>${eur(offen)}</b></div><div class="kpi warn"><span>davon überfällig</span><b>${eur(ueber)}</b></div><div class="kpi"><span>Zahlungseingang ${y}</span><b>${eur(eing)}</b></div></div>
  <div class="bar"><div class="tabs">${tab('offen', 'Offen')}${tab('bezahlt', 'Bezahlt')}${tab('alle', 'Alle')}</div><span class="grow"></span><button class="btn" data-act="csv">Als Tabelle exportieren (Excel)</button></div>
  ${rows.length ? `<table class="list"><thead><tr><th>Rechnung</th><th>Kunde</th><th class="hide-m">Datum</th><th class="hide-m">Fällig</th><th class="r hide-m">Betrag</th><th class="r hide-m">Bezahlt</th><th class="r">Offen</th><th>Status</th><th></th></tr></thead><tbody>
  ${rows.map(b => `<tr data-open="${b.id}"><td class="mono">${esc(b.nummer)}</td><td>${esc(kundeVon(b))}</td><td class="hide-m">${dde(b.datum)}</td><td class="hide-m">${dde(faellig(b))}</td><td class="r mono hide-m">${eur(calc(b).brutto)}</td><td class="r mono hide-m">${eur(bezahltAnz(b))}</td><td class="r mono">${eur(offenBetrag(b))}</td><td>${chipFor(b)}</td><td>${offenBetrag(b) > 0.005 ? `<button class="btn sm gold" data-act="zahlung" data-id="${b.id}">Zahlung</button>` : ''}</td></tr>`).join('')}
  </tbody></table>` : '<div class="empty">Keine Rechnungen in dieser Ansicht.</div>'}`;
}
function exportCsv() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Rechnung', 'Datum', 'Fällig', 'Kunde', 'Netto', 'USt', 'Brutto', 'Bezahlt', 'Offen', 'Status', 'Bezug'];
  const lines = DB.data.belege.filter(b => (b.art === 'rechnung' || b.art === 'storno') && b.status !== 'entwurf').sort((a, b) => a.nummer.localeCompare(b.nummer)).map(b => {
    const c = calc(b), re = b.art === 'rechnung';
    return [q(b.nummer), dde(b.datum), re ? dde(faellig(b)) : '', q(kundeVon(b)), fmt(c.netto), fmt(c.steuer), fmt(c.brutto), fmt(re ? bezahltAnz(b) : 0), fmt(offenBetrag(b)), q(re ? STATUS[zahlStatus(b)] : 'Storno'), q(b.bezug)].join(';');
  });
  download(new Blob(['﻿' + [head.join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }), `KUHTIQ Rechnungen ${today()}.csv`);
}

// ---------- E-Mail (Gmail) ----------
const GMAIL_CLIENT_ID = '750699080361-3fhgiqqc0jub0beoh6tcrictp90r1gfb.apps.googleusercontent.com';
const bytesB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const utf8B64 = s => bytesB64(new TextEncoder().encode(s));
const mimeHdr = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${utf8B64(s)}?=`;
const wrap76 = s => s.replace(/.{1,76}/g, '$&\r\n');
function anredeFuer(k) {
  if (k && k.nachname && /^herr/i.test(k.anrede || '')) return `Sehr geehrter Herr ${k.nachname},`;
  if (k && k.nachname && /^frau/i.test(k.anrede || '')) return `Sehr geehrte Frau ${k.nachname},`;
  return 'Sehr geehrte Damen und Herren,';
}
function platzhalter(text, b) {
  const c = calc(b), k = kundeById(b.kundeId), F = S().firma, z = ZAHLUNG[b.zahlung];
  const map = { anrede: anredeFuer(k), kunde: kundeVon(b), nummer: b.nummer || '', datum: dde(b.datum), betrag: eur(c.brutto), netto: eur(c.netto), faellig: dde(faellig(b)), offen: eur(b.art === 'rechnung' ? offenBetrag(b) : c.brutto), gueltig: dde(b.gueltigBis), firma: F.name, gf: F.gf, anzahlung: eur(r2(c.brutto * ((z && z.anz) || 50) / 100)), bezug: b.bezug || '' };
  return String(text || '').replace(/\{(\w+)\}/g, (m, key) => key in map ? map[key] : m);
}
const vorlagenFuer = b => (S().mail.vorlagen || []).filter(v => v.art === b.art || v.art === 'alle');
let GTOKEN = null, GCLIENT = null;
function gisLaden() {
  return window.google?.accounts?.oauth2 ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = res; s.onerror = () => rej(new Error('Google-Anmeldung konnte nicht geladen werden. Besteht eine Internetverbindung?')); document.head.appendChild(s); });
}
function tokenHolen() {
  return new Promise((res, rej) => {
    if (GTOKEN && GTOKEN.exp > Date.now() + 60000) return res(GTOKEN.token);
    const id = S().mail.clientId || GMAIL_CLIENT_ID;
    if (!id) return rej(new Error('Der Gmail-Versand ist noch nicht eingerichtet (Einstellungen › E-Mail).'));
    GCLIENT = google.accounts.oauth2.initTokenClient({ client_id: id, scope: 'https://www.googleapis.com/auth/gmail.send' + (sigGmail() ? ' https://www.googleapis.com/auth/gmail.settings.basic' : ''), login_hint: S().mail.absender || undefined,
      callback: r => r.error ? rej(new Error('Google-Anmeldung abgebrochen: ' + r.error)) : (GTOKEN = { token: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 }, res(r.access_token)),
      error_callback: e => rej(new Error('Google-Anmeldung abgebrochen' + (e && e.type ? ' (' + e.type + ')' : '') + '.')) });
    GCLIENT.requestAccessToken({ prompt: '' });
  });
}
function sigGmail() { return (S().mail.sigQuelle || 'gmail') === 'gmail'; }
function mailText(v, b) { return platzhalter(v.text, b) + (sigGmail() ? '\n\nMit freundlichen Grüßen' : '\n\nMit freundlichen Grüßen\n' + S().firma.gf + '\n\n' + (S().mail.signatur || '')); }
function htmlZuText(h) { const d = document.createElement('div'); d.innerHTML = h.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|tr|li)>/gi, '\n'); return (d.textContent || '').replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); }
let GSIG = null;
async function gmailSignatur(token) {
  if (!sigGmail()) return '';
  if (GSIG !== null) return GSIG;
  const von = S().mail.von || S().mail.absender || 'me';
  try {
    const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs/' + encodeURIComponent(von), { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 403 || r.status === 401) { GTOKEN = null; throw new Error('keine Berechtigung'); }
    GSIG = r.ok ? ((await r.json()).signature || '') : '';
  } catch (e) { GSIG = null; toast('Gmail-Signatur konnte nicht gelesen werden, Mail geht ohne Signatur.', true); return ''; }
  return GSIG;
}
function mailForm(b) {
  const k = kundeById(b.kundeId), vl = vorlagenFuer(b), v = vl[0] || { betreff: '{nummer}', text: '{anrede}\n\n' };
  gisLaden().catch(() => { });
  const opts = vl.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('') || '<option value="">(keine Vorlage)</option>';
  modal(`<h2>${ART[b.art]} ${esc(b.nummer)} per E-Mail senden</h2>
  <form class="grid g2" id="mf"><div><label>An</label><input type="email" name="an" value="${esc(k?.email || '')}" placeholder="kunde@beispiel.de"></div>
  <div><label>Kopie an (optional)</label><input type="email" name="cc"></div>
  <div class="span2"><label>Vorlage</label><select name="vorlage" data-act="vorlage">${opts}</select></div>
  <div class="span2"><label>Betreff</label><input name="betreff" value="${esc(platzhalter(v.betreff, b))}"></div>
  <div class="span2"><label>Text</label><textarea name="text" style="min-height:220px">${esc(mailText(v, b))}</textarea>${sigGmail() ? `<div class="small muted" style="margin-top:4px">✒ Ihre Gmail-Signatur von ${esc(S().mail.von || S().mail.absender)} wird beim Senden automatisch darunter gesetzt.</div>` : ''}</div>
  <div class="span2 small muted">📎 ${esc(pdfName(b))} wird angehängt. Absender: ${esc(S().mail.von || S().mail.absender || 'Ihr Gmail-Konto')}, die Mail erscheint danach in Gmail unter „Gesendet“.</div></form>
  <div class="actions"><button class="btn" data-m="close">Abbrechen</button><button class="btn ${S().mail.clientId || GMAIL_CLIENT_ID ? '' : 'pri'}" data-m="gmail">In Gmail öffnen</button>${S().mail.clientId || GMAIL_CLIENT_ID ? '<button class="btn pri" data-m="ok">Jetzt senden</button>' : ''}</div>`,
    async act => {
      const fd = Object.fromEntries(new FormData($('#mf')));
      if (act === 'gmail') {
        const q = new URLSearchParams({ view: 'cm', fs: '1', to: fd.an.trim(), su: fd.betreff, body: fd.text });
        if (fd.cc.trim()) q.set('cc', fd.cc.trim());
        if (S().mail.absender) q.set('authuser', S().mail.absender);
        const w = window.open('https://mail.google.com/mail/?' + q.toString(), '_blank');
        download(await pdfBlob(b), pdfName(b));
        (b.versand ||= []).push({ datum: new Date().toISOString(), an: fd.an.trim() + ' (über Gmail geöffnet)', betreff: fd.betreff });
        if (k && !k.email && fd.an.trim()) k.email = fd.an.trim();
        await save(); route(); toast(w ? 'Gmail ist geöffnet. Bitte das heruntergeladene PDF in die Mail ziehen und senden.' : 'Bitte Pop-ups für diese App erlauben, damit Gmail sich öffnen kann.', !w); return true;
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fd.an.trim())) return toast('Bitte eine gültige E-Mail-Adresse eingeben.', true);
      if (srvOk()) {
        toast('Wird gesendet …');
        try {
          const blob = await pdfBlob(b);
          const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222">${esc(fd.text).replace(/\r?\n/g, '<br>')}</div>`;
          const j = await srv('mail', { an: fd.an.trim(), cc: fd.cc.trim(), betreff: fd.betreff, text: fd.text, html, von: S().mail.von || '', signatur: sigGmail(), dateiname: pdfName(b), pdf: bytesB64(new Uint8Array(await blob.arrayBuffer())) });
          (b.versand ||= []).push({ datum: new Date().toISOString(), an: fd.an.trim(), betreff: fd.betreff });
          if (FS.ok) { try { await writePath(pdfPfad(b), blob); } catch { } }
          if (k && !k.email) k.email = fd.an.trim();
          await save(); closeModal(); route(); toast(`${ART[b.art]} ${b.nummer} wurde an ${fd.an.trim()} gesendet${sigGmail() && !j.signatur ? ' (ohne Signatur – Gmail API im Server-Projekt hinzufügen)' : ''}.`, sigGmail() && !j.signatur);
        } catch (e) { toast('Senden fehlgeschlagen: ' + e.message, true); }
        return false;
      }
      let token;
      try { await gisLaden(); token = await tokenHolen(); } catch (e) { return toast(e.message, true); }
      toast('Wird gesendet …');
      try {
        const sig = await gmailSignatur(token), ba = 'ka' + uid();
        const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222">${esc(fd.text).replace(/\r?\n/g, '<br>')}</div>` + (sig ? `<br><div>${sig}</div>` : '');
        const plain = fd.text + (sig ? '\n\n' + htmlZuText(sig) : '');
        const pdf = new Uint8Array(await (await pdfBlob(b)).arrayBuffer()), fn = pdfName(b), bd = 'kq' + uid();
        const mime = [S().mail.von ? `From: ${S().mail.von}` : null, `To: ${fd.an.trim()}`, fd.cc.trim() ? `Cc: ${fd.cc.trim()}` : null, `Subject: ${mimeHdr(fd.betreff)}`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${bd}"`, '',
          `--${bd}`, `Content-Type: multipart/alternative; boundary="${ba}"`, '',
          `--${ba}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(utf8B64(plain)),
          `--${ba}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(utf8B64('<html><body>' + html + '</body></html>')), `--${ba}--`, '',
          `--${bd}`, `Content-Type: application/pdf; name="${mimeHdr(fn)}"`, `Content-Disposition: attachment; filename="${mimeHdr(fn)}"`, 'Content-Transfer-Encoding: base64', '', wrap76(bytesB64(pdf)), `--${bd}--`, ''].filter(x => x !== null).join('\r\n');
        const raw = btoa(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw }) });
        if (r.status === 401) GTOKEN = null;
        if (!r.ok) throw new Error(`Gmail meldet Fehler ${r.status}: ${(await r.json().catch(() => ({}))).error?.message || ''}`);
        (b.versand ||= []).push({ datum: new Date().toISOString(), an: fd.an.trim(), betreff: fd.betreff });
        if (FS.ok) { try { await writePath(pdfPfad(b), new Blob([pdf], { type: 'application/pdf' })); b.pdfAbgelegt = FS.handle.name + ' › ' + pdfPfad(b).join(' › '); } catch { } }
        if (k && !k.email) k.email = fd.an.trim();
        await save(); closeModal(); route(); toast(`${ART[b.art]} ${b.nummer} wurde an ${fd.an.trim()} gesendet.`);
      } catch (e) { toast('Senden fehlgeschlagen: ' + e.message, true); }
      return false;
    });
}
function versandHtml(b) {
  const v = b.versand || []; if (!v.length) return '';
  return `<div class="card"><b>E-Mail-Versand</b>${v.map(x => `<div class="zrow"><span>${new Date(x.datum).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span><span class="small">${esc(x.an)}</span></div>`).join('')}</div>`;
}
function vorlageForm(v) {
  const isNew = !v; v = v || { id: uid(), name: '', art: 'rechnung', betreff: '', text: '{anrede}\n\n' };
  const arten = { angebot: 'Angebot', auftrag: 'Auftragsbestätigung', rechnung: 'Rechnung', storno: 'Stornorechnung', spende: 'Sachspende', alle: 'alle Belegarten' };
  modal(`<h2>${isNew ? 'Neue E-Mail-Vorlage' : 'E-Mail-Vorlage bearbeiten'}</h2><form class="grid g2" id="vf">
  <div><label>Name</label><input name="name" value="${esc(v.name)}"></div><div><label>Für</label><select name="art">${Object.entries(arten).map(([a, l]) => `<option value="${a}" ${a === v.art ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="span2"><label>Betreff</label><input name="betreff" value="${esc(v.betreff)}"></div>
  <div class="span2"><label>Text (Gruß und Signatur werden automatisch angefügt)</label><textarea name="text" style="min-height:180px">${esc(v.text)}</textarea></div>
  <div class="span2 small muted">Platzhalter: {anrede} {kunde} {nummer} {datum} {betrag} {netto} {offen} {faellig} {gueltig} {anzahlung} {bezug} {firma} {gf}</div></form>
  <div class="actions">${isNew ? '' : '<button class="btn danger" data-m="del" style="margin-right:auto">Löschen</button>'}<button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Speichern</button></div>`,
    async act => {
      const L = S().mail.vorlagen;
      if (act === 'del') { if (!confirm('Vorlage löschen?')) return false; S().mail.vorlagen = L.filter(x => x.id !== v.id); }
      else { const fd = Object.fromEntries(new FormData($('#vf'))); if (!fd.name) return toast('Bitte einen Namen eingeben.', true); Object.assign(v, fd); if (isNew) L.push(v); }
      await save(); route(); return true;
    });
}
function mailSettingsHtml() {
  const m = S().mail;
  return `<h2>E-Mail-Versand (Gmail)</h2><div class="card grid g2">
    <div><label>Google-Konto (Anmeldung)</label><input data-s="mail.absender" value="${esc(m.absender)}" placeholder="admin@kuhtiq.de"></div>
    <div><label>Versenden als (Von-Adresse)</label><input data-s="mail.von" value="${esc(m.von)}" placeholder="vertrieb@kuhtiq.de"></div>
    <div><label>Google-Client-ID (wird bei der Einrichtung eingetragen)</label><input data-s="mail.clientId" value="${esc(m.clientId)}" placeholder="${GMAIL_CLIENT_ID ? 'voreingestellt' : '…apps.googleusercontent.com'}"></div>
    <div class="span2"><label>Signatur</label><select data-s="mail.sigQuelle"><option value="gmail" ${(m.sigQuelle || 'gmail') === 'gmail' ? 'selected' : ''}>Gmail-Signatur der Von-Adresse übernehmen (empfohlen)</option><option value="eigen" ${m.sigQuelle === 'eigen' ? 'selected' : ''}>Eigene Signatur (Feld unten)</option></select>
      <div class="small muted" style="margin-top:4px">Bei „Gmail“ wird die Signatur genommen, die in Gmail für die Von-Adresse hinterlegt ist, inkl. Logo und Formatierung. Änderungen machen Sie nur noch in Gmail.</div></div>
    <div class="span2"><label>Eigene Signatur (nur wenn oben „Eigene“ gewählt)</label><textarea data-s="mail.signatur" style="min-height:90px">${esc(m.signatur)}</textarea></div>
    <div class="span2"><label>Vorlagen</label>${(m.vorlagen || []).map(v => `<div class="zrow" style="border-bottom:1px solid var(--line)"><span><b>${esc(v.name)}</b> <span class="small muted">· ${esc(v.betreff)}</span></span><button class="btn sm" data-act="vorlage-edit" data-id="${v.id}">Bearbeiten</button></div>`).join('')}
    <button class="btn" style="margin-top:10px" data-act="vorlage-new">+ Neue Vorlage</button></div>
  </div>`;
}

// ---------- Übersicht ----------
let UJ = null;
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
function viewUebersicht() {
  const fertig = DB.data.belege.filter(b => b.status !== 'entwurf');
  const jahre = [...new Set([today().slice(0, 4), ...fertig.map(b => b.datum.slice(0, 4))])].sort().reverse();
  const y = UJ && jahre.includes(UJ) ? UJ : jahre[0];
  const re = fertig.filter(b => (b.art === 'rechnung' || b.art === 'storno') && b.datum.startsWith(y));
  const umsatz = Array(12).fill(0), eingang = Array(12).fill(0);
  re.forEach(b => { umsatz[+b.datum.slice(5, 7) - 1] += calc(b).netto; });
  fertig.filter(istRechnung).forEach(b => (b.zahlungen || []).forEach(z => { if (z.datum.startsWith(y)) eingang[+z.datum.slice(5, 7) - 1] += num(z.betrag); }));
  const sum = a => a.reduce((s, v) => s + v, 0);
  const offen = fertig.filter(istRechnung).reduce((s, b) => s + offenBetrag(b), 0);
  const ang = fertig.filter(b => b.art === 'angebot' && b.datum.startsWith(y)), angOk = ang.filter(b => b.status === 'angenommen').length;
  const kd = {}; re.forEach(b => { const k = kundeVon(b) || '–'; kd[k] = (kd[k] || 0) + calc(b).netto; });
  const top = Object.entries(kd).filter(t => t[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 5), topMax = Math.max(1, ...top.map(t => t[1]));
  const einNeu = (EIN.liste || []).filter(e => e.status === 'neu').length;
  const zg = EIN.liste ? zGruppen() : null, zfl = zg ? [...zg.ueber, ...zg.dringend, ...zg.zahltag] : [];
  return `${zfl.length ? `<div class="banner"${zg.ueber.length || zg.dringend.length ? ' style="background:#f6dedb;border-color:#e3b3ad"' : ''}><span><b>${zfl.length} Rechnung${zfl.length === 1 ? '' : 'en'} bis ${WTAGE[zahlTag()]}, ${dde(zg.zt)} zu zahlen</b> (${eur(zfl.reduce((s2, e) => s2 + (e.waehrung === 'USD' ? 0 : zBetrag(e)), 0))})${zg.ueber.length ? ` – davon ${zg.ueber.length} überfällig` : ''}.</span><a class="btn pri sm" href="#/zahlen">Ansehen</a></div>` : ''}${einNeu ? `<div class="banner"><span><b>${einNeu} neue${einNeu === 1 ? 'r Eingangsbeleg' : ' Eingangsbelege'}</b> zu prüfen.</span><a class="btn pri sm" href="#/eingang">Jetzt prüfen</a></div>` : ''}<div class="bar"><h1 style="margin:0">Übersicht</h1><span class="grow"></span><select data-act="uj" style="width:auto">${jahre.map(j => `<option ${j === y ? 'selected' : ''}>${j}</option>`).join('')}</select></div>
  <div class="kpis"><div class="kpi"><span>Umsatz netto ${y}</span><b>${eur(sum(umsatz))}</b></div><div class="kpi"><span>Umsatz brutto ${y}</span><b>${eur(re.reduce((s, b) => s + calc(b).brutto, 0))}</b></div><div class="kpi"><span>Zahlungseingang ${y}</span><b>${eur(sum(eingang))}</b></div><div class="kpi warn"><span>Offene Posten</span><b>${eur(offen)}</b></div><div class="kpi"><span>Rechnungen ${y}</span><b>${re.filter(b => b.art === 'rechnung').length}</b></div><div class="kpi"><span>Angebote angenommen</span><b>${angOk} von ${ang.length}</b></div></div>
  <div class="card"><b>Umsatz netto und Zahlungseingang je Monat</b><div class="legend"><span class="lg a"></span>Umsatz netto <span class="lg b"></span>Zahlungseingang</div>${barChart(umsatz, eingang)}</div>
  <h2>Top-Kunden ${y} (netto)</h2><div class="card">${top.length ? top.map(([k, v]) => `<div class="hbar"><span>${esc(k)}</span><div><i style="width:${Math.max(2, v / topMax * 100)}%"></i></div><b class="mono">${eur(v)}</b></div>`).join('') : '<div class="muted">Noch keine Rechnungen in diesem Jahr.</div>'}</div>`;
}
function niceStep(x) { if (x <= 0) return 250; const p = 10 ** Math.floor(Math.log10(x)), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
function barChart(a, b) {
  const W = 720, H = 240, L = 62, B = 24, T = 10, max = Math.max(...a, ...b, 0), step = niceStep(max / 4), top = Math.max(step * 4, step * Math.ceil(max / step));
  const sy = v => T + (H - T - B) * (1 - Math.max(0, v) / top), cw = (W - L) / 12, bw = cw * 0.32;
  let g = ''; for (let v = 0; v <= top + 0.001; v += step) g += `<line x1="${L}" x2="${W}" y1="${sy(v)}" y2="${sy(v)}" class="gl"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end" class="ax">${v >= 1000 ? fmt(v / 1000, 1).replace(/,0$/, '') + ' Tsd.' : fmt(v, 0)}</text>`;
  const bars = MON.map((m, i) => { const x = L + i * cw + cw / 2; return `<rect x="${x - bw - 1}" y="${sy(a[i])}" width="${bw}" height="${sy(0) - sy(a[i])}" class="ba"><title>${m}: Umsatz netto ${eur(a[i])}</title></rect><rect x="${x + 1}" y="${sy(b[i])}" width="${bw}" height="${sy(0) - sy(b[i])}" class="bb"><title>${m}: Zahlungseingang ${eur(b[i])}</title></rect><text x="${x}" y="${H - 6}" text-anchor="middle" class="ax">${m}</text>`; }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Umsatz und Zahlungseingang je Monat">${g}${bars}</svg>`;
}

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
      .map(k => `<div data-pick="${k.id}"><span>${esc(kundeName(k))}</span><span class="small muted">${esc(k.ort)}</span></div>`);
    items.push(`<div data-pick="__new"><b>+ Neuen Kunden anlegen${q ? ': „' + esc(input.value) + '“' : ''}</b></div>`);
  } else {
    items = DB.data.artikel.filter(a => !q || norm([a.nr, a.name].join(' ')).includes(q)).slice(0, 12)
      .map(a => `<div data-pick="${a.id}"><span>${esc(a.name)}</span><span class="small muted">${eur(a.vk)}</span></div>`);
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

// ---------- Ereignisse ----------
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.f === 'einq' || el.dataset.f === 'suchq') { if (el.dataset.f === 'einq') EINQ = el.value; else SUCHQ = el.value; const f = el.dataset.f, pos = el.selectionStart; route(); const n = $(`[data-f="${f}"]`); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (el.dataset.f === 'listq') { LISTQ = el.value; const pos = el.selectionStart; route(); const n = $('[data-f="listq"]'); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (el.dataset.f === 'kq' || el.dataset.f === 'aq') { if (el.dataset.f === 'kq') KQ = el.value; else AQ = el.value; const f = el.dataset.f, pos = el.selectionStart; route(); const n = $(`[data-f="${f}"]`); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (el.dataset.combo) return comboUpdate(el);
  if (!CUR || CUR.status !== 'entwurf') return;
  if (el.dataset.p) { const i = +el.closest('.pos').dataset.i; const p = CUR.positionen[i]; p[el.dataset.p] = ['menge', 'preis', 'rabatt', 'steuer'].includes(el.dataset.p) ? num(el.value) : el.value; refreshTotals(); debounceSave(); }
  else if (el.dataset.f && el.closest('.ed')) { CUR[el.dataset.f] = el.dataset.f === 'gesamtrabatt' ? num(el.value) : el.value; if (el.dataset.f === 'gesamtrabatt') refreshTotals(); debounceSave(); }
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.act === 'z-ausw') { ZAUSW = ZAUSW || new Set(); el.checked ? ZAUSW.add(el.dataset.id) : ZAUSW.delete(el.dataset.id); return; }
  if (el.dataset.act === 'z-tag' || el.dataset.act === 'z-mail' || el.dataset.act === 'z-kal') { const z = { ...(S().zahlen || {}) }; if (el.dataset.act === 'z-tag') z.tag = num(el.value); if (el.dataset.act === 'z-mail') z.mail = el.value === '1'; if (el.dataset.act === 'z-kal') z.kalender = el.value === '1'; S().zahlen = z; await save(); await zahlEinstellungenSenden(true); toast('Gespeichert'); return; }
  if (el.id === 'zkonten') { S().zahlen = { ...(S().zahlen || {}), konten: el.value.split('\n').map(x => x.trim()).filter(Boolean) }; await save(); toast('Konten gespeichert'); return; }
  if (el.dataset.act === 'ka-datei') { const f = el.files && el.files[0]; el.value = ''; if (f) kaDatei(f); return; }
  if (el.dataset.act === 'ka-stichtag') { try { localStorage.setItem('ka-stichtag', el.value || '2026-10-01'); } catch { } toast('Gespeichert – gilt ab der nächsten eingelesenen Datei.'); return; }
  if (el.dataset.act === 'hz-dateien') { const fs = [...(el.files || [])]; el.value = ''; if (fs.length) hzHochladen(fs); return; }
  if (el.dataset.act === 'ein-ausw') { el.checked ? EINAUSW.add(el.dataset.id) : EINAUSW.delete(el.dataset.id); return; }
  if (el.id === 'einignorieren') { try { const j = await srv('ignorieren', { liste: el.value.split('\n').map(x => x.trim()).filter(Boolean) }); EIN.ignorieren = j.ignorieren; toast('Gespeichert – diese Absender werden ab jetzt ignoriert.'); } catch (err) { toast('Speichern fehlgeschlagen: ' + err.message, true); } return; }
  if (el.id === 'eintypen') { S().eingang = { ...(S().eingang || {}), typen: el.value.split('\n').map(x => x.trim()).filter(Boolean) }; await save(); toast('Belegtypen gespeichert'); return; }
  if (el.dataset.s) { // Einstellungen
    const path = el.dataset.s.split('.'); let o = S(); while (path.length > 1) o = o[path.shift()];
    const old = o[path[0]]; o[path[0]] = typeof old === 'number' ? num(el.value) : el.value;
    await save(); if (el.dataset.s.startsWith('nummern')) route(); else toast('Gespeichert'); return;
  }
  if (el.dataset.act === 'import') return importFile(el.files[0]);
  if (el.dataset.act === 'uj') { UJ = el.value; return route(); }
  if (el.dataset.act === 'vorlage' && CUR) { const v = S().mail.vorlagen.find(x => x.id === el.value); if (v) { const f = $('#mf'); f.betreff.value = platzhalter(v.betreff, CUR); f.text.value = mailText(v, CUR); } return; }
  if (CUR && CUR.status === 'entwurf' && (el.dataset.p === 'steuer' || el.dataset.f === 'datum' || el.dataset.f === 'zahlung')) { if (el.dataset.f === 'datum' && CUR.art === 'angebot') CUR.gueltigBis = addDays(el.value, num(S().texte.angebotGueltigTage) || 14); await save(); route(); }
  else if (CUR && el.closest?.('.pos,.tot')) { const ae = document.activeElement; await save(); if (!ae || !ae.closest('.pos,.tot')) route(); }
});
document.addEventListener('focusout', e => {
  const el = e.target;
  if (el.dataset?.combo) setTimeout(() => { const d = $(el.dataset.combo === 'kunde' ? '#kdrop' : '#adrop'); if (d) d.hidden = true; }, 180);
  if (CUR && CUR.status === 'entwurf' && el.dataset?.p && ['menge', 'preis', 'rabatt'].includes(el.dataset.p)) el.value = el.dataset.p === 'rabatt' && !num(el.value) ? '' : fmt(el.value, el.dataset.p === 'preis' ? 4 : el.dataset.p === 'menge' ? 3 : 2);
  if (CUR && el.dataset?.f === 'gesamtrabatt') refreshTotals();
});
document.addEventListener('focusin', e => { if (e.target.dataset?.combo) comboUpdate(e.target); });
document.addEventListener('keydown', e => {
  const el = e.target;
  if (el.dataset?.combo) {
    const d = $(el.dataset.combo === 'kunde' ? '#kdrop' : '#adrop'); if (!d || d.hidden) return;
    const items = [...d.children]; let i = items.findIndex(x => x.classList.contains('act'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[i]?.classList.remove('act'); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items[i].classList.add('act'); items[i].scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter') { e.preventDefault(); const it = items[i]; if (it) comboPick(el.dataset.combo, it.dataset.pick, el.value.trim()); }
    if (e.key === 'Escape') d.hidden = true;
  }
  if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
});
document.addEventListener('mousedown', e => { const it = e.target.closest('.drop [data-pick]'); if (it) { e.preventDefault(); const input = it.parentElement.previousElementSibling; comboPick(input.dataset.combo, it.dataset.pick, input.value.trim()); } });
let saveT; function debounceSave() { clearTimeout(saveT); saveT = setTimeout(save, 600); }

document.addEventListener('click', async e => {
  const tr = !e.target.closest('[data-act]') && e.target.closest('tr[data-open],tr[data-kunde],tr[data-artikel],tr[data-ein]');
  if (tr && tr.dataset.ein) return einOeffnen(tr.dataset.ein);
  if (tr) { if (tr.dataset.open) location.hash = '#/beleg/' + tr.dataset.open; else if (tr.dataset.kunde) kundeForm(kundeById(tr.dataset.kunde)); else artikelForm(DB.data.artikel.find(a => a.id === tr.dataset.artikel)); return; }
  const btn = e.target.closest('[data-act]'); if (!btn || btn.tagName === 'INPUT') return;
  const act = btn.dataset.act;
  try {
    switch (act) {
      case 'folder': return folderConnect(false);
      case 'folder-new': return folderConnect(true);
      case 'pdf-alle': return pdfAlle(false);
      case 'pdf-drive': return pdfsNachDrive();
      case 'ein-sammeln': return einLaden(true);
      case 'z-bezahlt': { const x = (EIN.liste || []).find(y => y.id === btn.dataset.id); if (x) zBezahltForm(x); return; }
      case 'z-offen': { if (!confirm('Zahlung zurück auf „offen“ setzen?')) return; const j = await srv('zahlungSetzen', { id: btn.dataset.id, zahlung: { status: 'offen', bezahltAm: '', bezahltBetrag: null }, eintrag: { aktion: 'zurück auf offen', am: today() } }); EIN.liste = j.liste; return route(); }
      case 'z-ausw': { ZAUSW = ZAUSW || new Set(); btn.checked ? ZAUSW.add(btn.dataset.id) : ZAUSW.delete(btn.dataset.id); return; }
      case 'z-sepa': return zSepa();
      case 'z-csv': return zCsv();
      case 'ein-analyse': { btn.disabled = true; btn.textContent = 'Lese …'; try { const j = await srv('eingangAnalyse', { id: btn.dataset.id }); EIN.liste = j.liste; closeModal(); einOeffnen(btn.dataset.id); toast('Rechnung neu ausgelesen.'); } catch (err) { toast('Auslesen fehlgeschlagen: ' + err.message, true); btn.disabled = false; btn.textContent = 'PDF neu auslesen'; } return; }
      case 'ein-filter': { e.preventDefault(); EIN.filter = btn.dataset.f; return route(); }
      case 'ein-ausw': return;
      case 'ein-alle': { const ids = (EIN.liste || []).filter(x => x.status === 'geprueft' && istBeleg(x)).map(x => x.id); EINAUSW = EINAUSW.size >= ids.length ? new Set() : new Set(ids); return route(); }
      case 'ein-hoch': return einHochgeladen();
      case 'ein-hoch-zurueck': { if (!confirm('Beleg zurück nach „Bereit für DATEV“?')) return; const j = await srv('hochgeladen', { ids: [btn.dataset.id], zurueck: true }); EIN.liste = j.liste; closeModal(); route(); setTimeout(oneDriveSpiegeln, 300); toast('Zurück in „Bereit für DATEV“.'); return; }
      case 'ein-nachtrag': location.hash = '#/hinzu'; return;
      case 'ka-filter': { KA.filter = btn.dataset.f; return route(); }
      case 'ka-uebernehmen': return kaUebernehmen(btn.dataset.id);
      case 'ka-kein': return kaKein(btn.dataset.id);
      case 'hz-posten-beleg': { HZ.posten = btn.dataset.id; $('#hzfile')?.click(); return; }
      case 'hz-posten-erledigt': return hzPostenErledigt(btn.dataset.id);
      case 'hz-posten-offen': { const j = await srv('fehlend', { setzen: { id: btn.dataset.id, status: 'offen', belegId: '', erledigtAm: '' } }); HZ.fehlend = j.liste; return route(); }
      case 'hz-posten-neu': return hzPostenForm();
      case 'hz-erledigte': { HZ.zeigeErledigt = !HZ.zeigeErledigt; return route(); }
      case 'hz-beleg': { e.preventDefault(); return einOeffnen(btn.dataset.id); }
      case 'sync': { if (!srvOk()) { location.hash = '#/einstellungen'; return; } const ok = await syncNow(); toast(ok ? 'Abgleich fertig – Handy und PC sind auf demselben Stand.' : 'Abgleich nicht möglich: ' + SYNC.err, !ok); return; }
      case 'srv-verbinden': return srvVerbinden($('#srvcode').value);
      case 'srv-url': { const u = $('#srvurl').value.trim().replace(/[?#].*$/, ''); if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)) return toast('Bitte die Web-App-URL einfügen (endet auf /exec).', true); const k = await kvGet('serverKeyNeu'); if (!k) return toast('Bitte zuerst den Server-Code kopieren (Schritt 2).', true); return srvVerbinden(u + '#' + k); }
      case 'gs-kopieren': { try { await navigator.clipboard.writeText(await serverCode()); toast('Server-Code kopiert – jetzt im Apps-Script-Editor einfügen.'); } catch { toast('Kopieren nicht möglich – bitte am PC in Chrome/Edge versuchen.', true); } return; }
      case 'link-kopieren': { try { await navigator.clipboard.writeText(geraeteLink()); toast('Link kopiert.'); } catch { toast('Kopieren nicht möglich – Link bitte markieren und kopieren.', true); } return; }
      case 'srv-trennen': { if (!confirm('Dieses Gerät vom Abgleich trennen? Die Daten bleiben auf dem Gerät und in Google Drive erhalten.')) return; SRV = null; await kvSet('server', null); await kvSet('syncBase', null); SYNC.state = 'aus'; route(); renderSync(); return; }
      case 'new': { const b = newBeleg(btn.dataset.art); await save(); location.hash = '#/beleg/' + b.id; setTimeout(() => $('#kq')?.focus(), 50); return; }
      case 'kunde-new': return kundeForm(null);
      case 'artikel-new': return artikelForm(null);
      case 'up': case 'down': case 'delpos': {
        const i = +btn.closest('.pos').dataset.i, P = CUR.positionen;
        if (act === 'delpos') P.splice(i, 1); else { const j = act === 'up' ? i - 1 : i + 1; if (j < 0 || j >= P.length) return;[P[i], P[j]] = [P[j], P[i]]; }
        await save(); return route();
      }
      case 'preview': return preview(CUR);
      case 'finalize': return finalize(CUR);
      case 'pdf': { const blob = await pdfBlob(CUR); const ok = await storePdf(CUR, blob); download(blob, pdfName(CUR)); if (ok) toast('PDF im OneDrive-Ordner gespeichert'); return; }
      case 'delete': { if (!confirm('Diesen Entwurf löschen?')) return; DB.data.belege = DB.data.belege.filter(b => b !== CUR); const art = CUR.art; CUR = null; await save(); location.hash = '#/belege/' + art; return; }
      case 'convert': { const to = btn.dataset.to; const nb = newBeleg(to, CUR); if (CUR.art === 'angebot' && CUR.status === 'offen') CUR.status = 'angenommen'; if (CUR.art === 'auftrag' && to === 'rechnung') CUR.status = 'abgerechnet'; await save(); location.hash = '#/beleg/' + nb.id; toast(`${ART[to]} als Entwurf angelegt – bitte prüfen und abschließen.`); return; }
      case 'copy': { const nb = newBeleg(CUR.art === 'storno' ? 'rechnung' : CUR.art); Object.assign(nb, { kundeId: CUR.kundeId, positionen: structuredClone(CUR.positionen), gesamtrabatt: CUR.gesamtrabatt, hinweise: CUR.hinweise, zahlung: CUR.zahlung, einleitung: CUR.einleitung }); await save(); location.hash = '#/beleg/' + nb.id; return; }
      case 'status': { CUR.status = btn.dataset.s; await save(); return route(); }
      case 'storno': return storno(CUR);
      case 'zahlung': return zahlungForm(belegById(btn.dataset.id));
      case 'zdel': { if (!confirm('Diese Zahlung löschen?')) return; CUR.zahlungen = (CUR.zahlungen || []).filter(z => z.id !== btn.dataset.z); CUR.status = offenBetrag(CUR) <= 0.005 && (CUR.zahlungen.length || CUR.status !== 'bezahlt') ? 'bezahlt' : 'offen'; await save(); return route(); }
      case 'zf': { e.preventDefault(); ZF = btn.dataset.k; return route(); }
      case 'csv': return exportCsv();
      case 'mail': return mailForm(CUR);
      case 'vorlage-new': return vorlageForm(null);
      case 'vorlage-edit': return vorlageForm(S().mail.vorlagen.find(v => v.id === btn.dataset.id));
      case 'reset-belege': {
        const n = DB.data.belege.length;
        if (prompt(`Wirklich alle ${n} Belege auf allen Geräten löschen und die Nummern neu starten?\n\nZum Bestätigen bitte LÖSCHEN eintippen:`) !== 'LÖSCHEN') return toast('Abgebrochen – nichts gelöscht.');
        download(new Blob([JSON.stringify(DB.data, null, 1)], { type: 'application/json' }), `kuhtiq-sicherung-vor-loeschen-${today()}.json`);
        const y = new Date().getFullYear();
        DB.data.belege = [];
        for (const z of Object.values(S().nummern.zaehler)) { z.jahr = y; z.naechste = 1; }
        DB.data.epoche = num(DB.data.epoche) + 1;
        await save(); route();
        if (srvOk()) { const ok = await syncNow(); return toast(ok ? `${n} Belege gelöscht – auch auf den anderen Geräten. Nummern starten wieder bei 0001.` : 'Lokal gelöscht, Abgleich aber fehlgeschlagen: ' + SYNC.err, !ok); }
        return toast(`${n} Belege gelöscht. Nummern starten wieder bei 0001.`);
      }
      case 'export': { download(new Blob([JSON.stringify(DB.data, null, 1)], { type: 'application/json' }), `kuhtiq-sicherung-${today()}.json`); return; }
      case 'install': { if (INSTALL) { INSTALL.prompt(); INSTALL = null; } return; }
    }
  } catch (err) { console.error(err); toast(err.message, true); }
});

async function preview(b) {
  const url = URL.createObjectURL(await pdfBlob(b));
  modal(`<div class="bar" style="margin-bottom:10px"><h2 style="margin:0">Vorschau ${esc(b.nummer || '(Entwurf)')}</h2><span class="grow"></span><button class="btn" data-m="close">Schließen</button></div><iframe src="${url}"></iframe>`, null, true);
}
async function finalize(b) {
  const probs = [];
  if (!b.kundeId) probs.push('Kein Kunde gewählt.');
  if (!b.positionen.length) probs.push('Keine Positionen.');
  if (b.positionen.some(p => !String(p.name).trim())) probs.push('Eine Position hat keine Bezeichnung.');
  const c = calc(b); if (c.groups.some(g => g.rate === 0) && !String(b.steuerhinweis).trim()) probs.push('Bei 0 % USt. muss der Grund angegeben werden.');
  if (probs.length) return toast(probs.join(' '), true);
  const what = previewNumber(b.art);
  if (!confirm(`${ART[b.art]} abschließen?\n\nDie Nummer wird vergeben (voraussichtlich ${what}) und der Beleg kann danach nicht mehr geändert werden.`)) return;
  if (srvOk() && !(await syncNow()) && !confirm(`Der Abgleich mit Google Drive hat nicht geklappt (${SYNC.err}).\n\nTrotzdem abschließen? Wenn auf dem anderen Gerät gleichzeitig ein Beleg abgeschlossen wurde, kann eine Nummer doppelt vergeben werden.`)) return;
  b = belegById(b.id) || b; if (CUR && CUR.id === b.id) CUR = b;
  if (b.nummer) { route(); return toast(`Dieser Beleg wurde schon auf einem anderen Gerät abgeschlossen (${b.nummer}).`, true); }
  b.adresse = kundeAddress(kundeById(b.kundeId));
  if (b.art === 'rechnung' && !b.leistungsdatum) b.leistungsdatum = b.datum;
  assignNumber(b);
  b.status = 'offen'; b.abgeschlossen = new Date().toISOString();
  await save();
  await nummerSofortAbgleichen(); b = belegById(b.id) || b; if (CUR && CUR.id === b.id) CUR = b;
  const blob = await pdfBlob(b);
  const ok = await storePdf(b, blob);
  if (!ok) download(blob, pdfName(b));
  route(); toast(`${ART[b.art]} ${b.nummer} abgeschlossen${ok ? ' – PDF liegt in ' + b.pdfAbgelegt : ' – PDF wurde nur heruntergeladen'}.`);
  preview(b);
}
async function storno(b) {
  if (!confirm(`Rechnung ${b.nummer} stornieren?\n\nEs wird eine Stornorechnung mit negativen Beträgen erstellt. Die Original-Rechnung bleibt erhalten.`)) return;
  if (srvOk() && !(await syncNow()) && !confirm(`Der Abgleich mit Google Drive hat nicht geklappt (${SYNC.err}).\n\nTrotzdem stornieren? Es kann eine Nummer doppelt vergeben werden.`)) return;
  b = belegById(b.id) || b;
  if (b.status === 'storniert') { route(); return toast('Diese Rechnung wurde schon storniert.', true); }
  let s = newBeleg('storno');
  Object.assign(s, { kundeId: b.kundeId, adresse: b.adresse, positionen: b.positionen.map(p => ({ ...p, menge: -num(p.menge) })), gesamtrabatt: b.gesamtrabatt, vorgang: b.vorgang, vorgangRechnung: b.nummer, bezugId: b.id, leistungsdatum: b.leistungsdatum || b.datum, steuerhinweis: b.steuerhinweis, bezug: `Storno zur Rechnung ${b.nummer} vom ${dde(b.datum)}`, hinweise: 'Der Betrag wird verrechnet bzw. erstattet.' });
  assignNumber(s); s.status = 'offen'; s.abgeschlossen = new Date().toISOString();
  b.status = 'storniert';
  await save();
  await nummerSofortAbgleichen(); const sid = s.id; s = belegById(sid) || s;
  const blob = await pdfBlob(s); if (!(await storePdf(s, blob))) download(blob, pdfName(s));
  location.hash = '#/beleg/' + s.id; toast(`Stornorechnung ${s.nummer} erstellt.`);
}
async function importFile(file) {
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (!d.settings || !Array.isArray(d.belege)) throw new Error('Das ist keine KUHTIQ-Sicherung.');
    if (!confirm(`Sicherung vom ${d.savedAt ? new Date(d.savedAt).toLocaleString('de-DE') : '?'} mit ${d.belege.length} Belegen und ${d.kunden.length} Kunden laden?\n\nDie aktuellen Daten werden ersetzt (sie bleiben in der Tagessicherung erhalten).`)) return;
    DB.data = migrate(d); await save(); route(); toast('Sicherung geladen');
  } catch (e) { toast('Import fehlgeschlagen: ' + e.message, true); }
}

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
