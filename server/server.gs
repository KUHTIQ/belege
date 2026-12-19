// KUHTIQ Operator (früher KUHTIQ Belege) – Server für Abgleich Handy <-> PC, Mailversand und Eingangsbelege.
// Läuft in Ihrem Google-Konto. Bitte nicht weitergeben: enthält Ihren Zugangsschlüssel.
const SCHLUESSEL = '__KEY__';
const ORDNER = 'KUHTIQ Belege';
const DOMAIN = 'kuhtiq.de';
const POSTFAECHER = ['invoice', 'office', 'vertrieb', 'einkauf'];
// Ab v14: Postfach-Labels aus den Gmail-Filtern; beim Ablegen abnehmen (gemerkt in e2.gmailLabels, „Zurück“ heftet sie wieder an).
// Andere Liste: Skript-Eigenschaft 'gmail:postfachLabels' (JSON-Liste).
const POSTFACH_LABELS = ['7. Invoice', '3. Office', '3. Vertrieb', '3. Einkauf', '1. ADMIN'];
// Ab v14: Mails direkt an admin@ nur mit Rechnungs-Anhang (PDF/XML + Stichwort in Betreff oder Dateiname); nie von eigenen Adressen oder Google/Systemen.
const ADMIN_POSTFACH = 'admin';
const RECHNUNG_RE = /rechnung|invoice|receipt|quittung|beleg|bill|gutschrift|zahlungsbeleg|your order/i;
// Ab v19: Rückmeldungen der DATEV Upload Mail (z. B. Fehler-Mail an admin@, oft mit dem Original-PDF) sind kein neuer Beleg.
const DATEV_RUECKMELDUNG_RE = /upload[- ]?mail/i;
const SYSTEM_RE = /mailer-daemon|postmaster@/i; // ab v15: Google-Absender (z. B. Google Payments) nicht mehr ausgeschlossen – Rechnungs-Anhang entscheidet
// Ab v14: private (ignorierte) Absender in Gmail wegräumen: Stichwort → Label; Postfach-Labels ab, gelesen, archiviert. Nie in die App.
// Andere Regeln: Skript-Eigenschaft 'gmail:privat' (JSON-Objekt).
const PRIVAT_STD = { ionos: 'Privat/IONOS' };
// Ab v16: Rechnungs-Stichwort auch im Mailtext (nur mit PDF/XML-Anhang, nie von eigenen Adressen).
const RECHNUNG_TEXT_RE = /\brechnung(?!s?(adresse|anschrift|empfänger))|\binvoice|\breceipt|\bquittung|\bgutschrift|zahlungsbeleg/i;
// Ab v16: keine Belege – Anhänge mit diesen Namen zählen nicht (Angebote, Proforma, eigene Commercial Invoices).
const KEIN_BELEG_RE = /angebot|offre|quotation|proforma|pro[\s_\-]?forma|commercial[\s_\-]*invoice/i;
// Ab v16: Steuerberater – nur mit „Rechnung Nr“ im Betreff (sonst BWA, Jahresabschluss, Mandanten-Infos). Andere Liste: Skript-Eigenschaft 'gmail:steuerberater' (JSON-Liste).
const STEUERBERATER_STD = ['heidinger'];
const STB_RECHNUNG_RE = /rechnung\s*(nr|nummer|no)\b/i;
const APP = 'https://kuhtiq.github.io/belege/#/eingang';
const EIN = ['Eingangsbelege'];
const ST = { neu: '1 Zu prüfen', geprueft: '2 Bereit für DATEV', hochgeladen: '3 Hochgeladen', aussortiert: '0 Aussortiert', eigen: '5 Selbst ablegen', info: '4 Info & Korrespondenz' };
const BELEGARTEN = ['rechnung', 'gutschrift'];
const NACHTRAG = 'Nachträge';
const FEHLEND = 'fehlende-belege.json';
const IGNORIEREN_STD = ['ionos'];
const FEHLERDATEI = 'Fehlerprotokoll.txt';
const MAILPROTOKOLL = 'Mailprotokoll.txt';
const SICHERUNGEN = 'Sicherungen Server';
const VERSION = 24;
// Ab v24 (Paket A Teil 2): Tagessicherung mit verkettetem Manifest (M-A04), Lebenszeichen/Systemzustand (M-A05),
// Aufräumen alter Tagessperren und Sicherungen (M-A07), Laufzeiten je Routine (M-A08), Fehlversuche im echten Stundenfenster (M-A10).
const APPDATEI = 'kuhtiq-daten.json';  // Datenstand der App (wie in der App: DATAFILE)
const TAG_PRAEFIX = 'Tag ';           // „Sicherungen Server/Tag JJJJ-MM-TT“ = Tagessicherung mit manifest.json
const TAG_BEHALTEN = 30;              // 30 Tagessicherungen + die erste jedes Monats dauerhaft
const SPERREN_TAGE = 60;              // Tagessperren älter als 60 Tage werden gelöscht
const SPERRE_RE = /^(?:zaehl:[\w-]+:|freitag:|dringend:|kal:|fehlwarn:)(\d{4}-\d{2}-\d{2})$/; // NUR diese Eigenschaften sind reine Tagessperren
const FLUECHTIG_RE = /^(?:zaehl:|freitag:|dringend:|kal:|sich:|lauf:|fehlwarn:|manifest:)/; // nicht in die Einstellungs-Sicherung
const FEHL_SCHWELLE = 25;             // Fehlversuche je Stunde bis zur Warnung
const FEHL_FENSTER_MS = 3600000;      // echtes Stundenfenster (Zeitstempel je Fehlversuch)
const FEHL_MAILS_MAX = 5;             // höchstens so viele Warnmails je Tag (erste sofort, danach nur neue auffällige Ereignisse)
const WIN_MAX = 10;                   // höchstens so viele Windows-Rechner im Systemzustand
const MAIL_TAGESLIMIT = 30;         // Versand von Rechnungen/Angeboten an Kunden je Tag
const DATEV_TAGESLIMIT = 150;       // Versand an DATEV Upload Mail je Tag
const DATEV_ABSENDER = 'operator@' + DOMAIN; // ab v17 (vorher vertrieb@); Kundenbelege gehen weiter von vertrieb@
const SYSTEM_ABSENDER = 'operator@' + DOMAIN; // ab v17: eigene Hinweis-Mails (Zahltag, neue Belege, Wochenabschluss)
const SYSTEM_NAME = 'KUHTIQ Operator';
const DATEV_DOMAIN = /^uploadmail\.datev\.de$/i; // ab v18: Empfangsadressen nur DATEV Upload Mail (vorher alles bei datev.de)
const DATEV_MAX_BYTES = 20 * 1024 * 1024; // größere Dateien von Hand hochladen
const AUSGANG_ORDNER = ['Angebote', 'Aufträge', 'Rechnungen', 'Sachspenden', 'Stornorechnungen'];
// Ab v23 (M-A06): Zeitwächter. Google bricht jeden Lauf nach 6 Min. hart ab – vorher sauber aufhören und Zwischenstände speichern.
const LAUF_T0 = Date.now();          // Start dieses Laufs (globaler Code läuft bei jedem Aufruf neu)
const ZEITGRENZE_MS = 240000;        // ab 4 Min. keine neue Arbeit mehr beginnen (Rest im nächsten Lauf)
const ZWISCHEN_ALLE = 5;             // Einsammeln: Register nach je 5 neuen Belegen zwischenspeichern
function laufzeit() { return Date.now() - LAUF_T0; }
function zeitKnapp() { return laufzeit() > ZEITGRENZE_MS; }

// Einmalig ausführen (oben „Ausführen“): richtet das automatische Einsammeln alle 15 Minuten ein.
function einrichten() { triggerPruefen(); sammelnIntern(true); analyseNachholen(30); taeglich(); }

// Ab v17: eigene Hinweis-Mails an das eigene Konto, als „KUHTIQ Operator“ von operator@ (wenn als „Senden als“ eingerichtet, sonst vom Konto selbst).
function systemMail(betreff, text) {
  const o = { name: SYSTEM_NAME };
  try { if (GmailApp.getAliases().map(a => a.toLowerCase()).indexOf(SYSTEM_ABSENDER) >= 0) o.from = SYSTEM_ABSENDER; } catch (x) { }
  GmailApp.sendEmail(Session.getEffectiveUser().getEmail(), betreff, text, o);
}

function doGet() { return ContentService.createTextOutput('KUHTIQ Operator Server läuft.'); }

function doPost(e) {
  let r;
  try { r = JSON.parse(e.postData.contents); } catch (x) { return aus({ ok: false, err: 'Ungültige Anfrage' }); }
  if (!r || typeof r !== 'object' || !schluesselOk(r.key)) { fehlversuch(r && r.cmd, r && r.rechner); return aus({ ok: false, err: 'Falscher Schlüssel' }); }
  // Ab v20: Nur-Lesen-Befehle warten nicht auf die Sperre (sonst stehen Knöpfe in der App hinter dem minütlichen Abgleich und dem Einsammeln an).
  try {
    if (r.cmd === 'ping') return aus({ ok: true, konto: Session.getEffectiveUser().getEmail(), version: VERSION });
    if (r.cmd === 'fehlerprotokoll') { const f = datei([FEHLERDATEI]); return aus({ ok: true, text: f ? f.getBlob().getDataAsString('UTF-8') : '' }); }
    if (r.cmd === 'get') { pfadPruefen(r.pfad, 'daten'); if (r.nurWennNeuer !== undefined && ver(r.pfad) === r.nurWennNeuer) return aus({ ok: true, gleich: true, ver: r.nurWennNeuer }); const f = datei(r.pfad); return aus({ ok: true, data: f ? f.getBlob().getDataAsString('UTF-8') : null, ver: ver(r.pfad) }); }
    if (r.cmd === 'gibts') { pfadPruefen(r.pfad, 'pdf'); return aus({ ok: true, ja: !!datei(r.pfad) }); }
    if (r.cmd === 'eingang') return aus({ ok: true, liste: vorschlaege(register()), ab: abDatum(), ignorieren: ignorierListe(), fehlend: fehlendListe() });
    if (r.cmd === 'fehlend' && !r.neu && !r.setzen && !r.loeschen) return aus({ ok: true, liste: fehlendListe() });
    // Ab v24: Systemzustand (nur Lesen), Lebenszeichen der Windows-Automatik, Tagessicherung für die OneDrive-Kopie, Manifest-Prüfung
    if (r.cmd === 'systemzustand') return aus({ ok: true, zustand: systemzustand() });
    if (r.cmd === 'lebenszeichen') { winLebenszeichen(r); return aus({ ok: true }); }
    if (r.cmd === 'sicherungHolen') return aus(Object.assign({ ok: true }, sicherungHolen()));
    if (r.cmd === 'sicherungPruefen') return aus({ ok: true, ergebnis: sicherungenPruefen(Number(r.tage) || 14) });
  } catch (x) {
    fehlerMerken('Befehl ' + r.cmd, x);
    return aus({ ok: false, err: String((x && x.message) || x) });
  }
  // Ab v20: bis 90 s warten (DATEV-Versand/Einsammeln halten die Sperre manchmal länger als 30 s) und dann eine lesbare Antwort statt eines Abbruchs –
  // vorher endete der Aufruf nach 30 s mit einem Google-Fehler und die Änderung (z. B. ein korrigierter Betrag) ging verloren.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(90000)) { fehlerMerken('Befehl ' + r.cmd, 'Server beschäftigt (Sperre nach 90 s nicht frei)', true); return aus({ ok: false, beschaeftigt: true, err: 'Server ist gerade beschäftigt – bitte gleich nochmal.' }); }
  try {
    try { triggerPruefen(); } catch (x) { }
    if (r.cmd === 'put') {
      pfadPruefen(r.pfad, 'daten');
      if (typeof r.text !== 'string' || r.text.length > 20e6) throw new Error('Daten fehlen oder zu groß');
      try { const d = JSON.parse(r.text); if (!d || typeof d !== 'object' || !Array.isArray(d.belege)) throw 0; } catch (x) { throw new Error('Daten sind kein gültiger Stand der App'); }
      if (r.ver === undefined || r.ver !== ver(r.pfad)) return aus({ ok: false, konflikt: true });
      tagesSicherung(r.pfad);
      schreiben(r.pfad, Utilities.newBlob(r.text, 'application/json', name(r.pfad)), r.text);
      return aus({ ok: true, ver: ver(r.pfad, true) });
    }
    // Ab v23 (M-A02): Ausgangs-PDFs nur einmal schreiben – ein vorhandenes Original wird nie überschrieben
    if (r.cmd === 'pdf') { pfadPruefen(r.pfad, 'pdf'); pdfPruefen(r.b64); if (datei(r.pfad)) return aus({ ok: true, vorhanden: true }); schreiben(r.pfad, Utilities.newBlob(Utilities.base64Decode(r.b64), 'application/pdf', name(r.pfad))); return aus({ ok: true }); }
    if (r.cmd === 'mail') return aus(mail(r));
    if (r.cmd === 'fehlend') return aus({ ok: true, liste: fehlendAendern(r) });
    if (r.cmd === 'eingangSammeln') { if (r.ab) PropertiesService.getScriptProperties().setProperty('ab', r.ab); const n = sammelnIntern(false) + nachtraegeOrdner(); return aus({ ok: true, neu: n, liste: vorschlaege(register()), ab: abDatum(), ignorieren: ignorierListe() }); }
    if (r.cmd === 'eingangDatei') { const e2 = register().find(x => x.id === r.id); if (!e2) throw new Error('Beleg nicht gefunden'); const b = DriveApp.getFileById(e2.datei).getBlob(); return aus({ ok: true, typ: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) }); }
    // Ab v20: mit knapp:true ohne die ganze Liste (die App holt sie danach einmal ohne Sperre) – spart je Klick die Übertragung aller Belege.
    if (r.cmd === 'eingangSetzen') { const e2 = setzen(r); return aus({ ok: true, eintrag: e2, liste: r.knapp ? undefined : vorschlaege(register()), fehlend: r.posten || r.postenGeaendert ? fehlendListe() : undefined }); }
    if (r.cmd === 'nachtrag') { const l = register(), b = Utilities.newBlob(Utilities.base64Decode(String(r.b64 || '')), dateiTyp(r.typ, r.name), sauber(r.name || 'Beleg.pdf').slice(0, 150) || 'Beleg.pdf'); const x = nachtragAnlegen(b, l, r.bezahlt, r.text); registerSpeichern(l); return aus({ ok: true, doppelt: x.doppelt || null, eintrag: x.eintrag || null, liste: vorschlaege(l) }); }
    if (r.cmd === 'hochgeladen') return aus({ ok: true, anzahl: hochgeladen(r.ids || [], r.datum, r.zurueck), liste: vorschlaege(register()) });
    if (r.cmd === 'ignorieren') { if (r.liste) PropertiesService.getScriptProperties().setProperty('ignorieren', JSON.stringify(r.liste.map(x => String(x).toLowerCase().trim()).filter(Boolean))); return aus({ ok: true, ignorieren: ignorierListe() }); }
    if (r.cmd === 'zahlungSetzen') return aus({ ok: true, eintrag: zahlungSetzen(r), liste: r.knapp ? undefined : register() });
    if (r.cmd === 'eingangAnalyse') { const l = register(), e2 = l.find(x => x.id === r.id); if (!e2) throw new Error('Beleg nicht gefunden'); analysieren(e2, true); registerSpeichern(l); return aus({ ok: true, eintrag: e2, liste: l }); }
    if (r.cmd === 'zahlEinstellungen') { const P = PropertiesService.getScriptProperties(); if (r.zahltag !== undefined) P.setProperty('zahltag', String(r.zahltag)); if (r.kalender !== undefined) P.setProperty('kalender', r.kalender ? '1' : '0'); if (r.zahlmail !== undefined) P.setProperty('zahlmail', r.zahlmail ? '1' : '0'); if (r.jetzt) taeglichKern(); return aus({ ok: true, zahltag: zahltag() }); }
    if (r.cmd === 'lieferantenKorrigieren') return aus({ ok: true, geaendert: lieferantenKorrigieren(), liste: register() });
    if (r.cmd === 'datevEinstellungen') return aus(Object.assign({ ok: true }, datevEinstellungen(r)));
    if (r.cmd === 'datevSenden') { const erg = datevSenden(r.ids || [], !!r.erneut); return aus({ ok: true, ergebnis: erg, liste: vorschlaege(register()) }); }
    if (r.cmd === 'kennzahlen') { kennzahlenMerken(r.kennzahlen); return aus({ ok: true }); }
    if (r.cmd === 'wochenabschluss') { if (r.an !== undefined) PropertiesService.getScriptProperties().setProperty('wochenmail', r.an ? '1' : '0'); if (r.senden) wochenmail(true); return aus({ ok: true, zahlen: wochenZahlen(), an: wochenmailAn() }); }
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
    const text = schwaerzen(String((x && (x.stack || x.message)) || x)).replace(/\s+/g, ' ').slice(0, 500);
    const f = datei([FEHLERDATEI]), alt = f ? f.getBlob().getDataAsString('UTF-8').split('\n').filter(String) : [];
    alt.push(zeit + ' | ' + schwaerzen(wo) + ' | ' + text);
    const neu = alt.slice(-300).join('\n') + '\n';
    if (f) f.setContent(neu); else ordner([], true).createFile(FEHLERDATEI, neu, 'text/plain');
  } catch (y) { }
}
function aus(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ---------- Sicherheit (ab v13) ----------
// Schlüssel zeitkonstant vergleichen (keine Rückschlüsse über die Antwortzeit).
function schluesselOk(k) {
  if (typeof k !== 'string' || SCHLUESSEL.length < 20 || SCHLUESSEL === '__' + 'KEY__') return false;
  let d = k.length ^ SCHLUESSEL.length;
  for (let i = 0; i < SCHLUESSEL.length; i++) d |= SCHLUESSEL.charCodeAt(i) ^ (k.charCodeAt(i % Math.max(1, k.length)) || 0);
  return d === 0;
}
// Fehlversuche zählen und protokollieren; bei vielen Fehlversuchen Warnmail an das eigene Konto.
// Der Schlüssel hat ~140 Bit – Durchprobieren ist aussichtslos; die Zählung dient der Erkennung.
// Gegenprüfung 19.12.: Der Zähler liegt im Zwischenspeicher (CacheService: begrenzt, nicht dauerhaft garantiert) – er ist ein
// ERKENNUNGSHINWEIS, kein vollständiger Sicherheitsnachweis. Maßgeblich bleibt das Fehlerprotokoll.
// Ab v24 (M-A10): echtes Stundenfenster (Zeitstempel je Fehlversuch statt eines Zählers, dessen Ablauf sich bei jedem Fehlversuch verlängerte).
// Erste Warnung sofort bei Erreichen der Schwelle; danach am selben Tag nur bei neuem Befehl, neuer (angegebener) Quelle oder deutlichem Anstieg,
// höchstens FEHL_MAILS_MAX je Tag. Der Rechnername kommt aus einer NICHT geprüften Anfrage und gilt nur als „angegeben“.
function fehlBereinigen(s, n) { return String(s || '').replace(/[^\w-]/g, '').slice(0, n); }
// Korrektur Gegenprüfung (M-A10): Befehl und Rechnername einer NICHT geprüften Anfrage werden nicht frei übernommen –
// nur bekannte Befehlsnamen, nur Windows-taugliche Rechnernamen (max. 15 Zeichen). Ein 24-stelliger Schlüssel passt in keines davon.
const BEFEHLE = ['ping', 'fehlerprotokoll', 'get', 'gibts', 'eingang', 'fehlend', 'systemzustand', 'lebenszeichen', 'sicherungHolen', 'sicherungPruefen', 'put', 'pdf', 'mail', 'eingangSammeln', 'eingangDatei', 'eingangSetzen', 'nachtrag', 'hochgeladen', 'ignorieren', 'zahlungSetzen', 'eingangAnalyse', 'zahlEinstellungen', 'lieferantenKorrigieren', 'datevEinstellungen', 'datevSenden', 'kennzahlen', 'wochenabschluss', 'lieferantenAnalyse'];
function fehlBefehl(c) { return typeof c === 'string' && BEFEHLE.indexOf(c) >= 0 ? c : (c === undefined || c === null || c === '' ? '-' : 'unbekannt'); }
function fehlQuelle(q) { if (q === undefined || q === null || q === '') return ''; const t = String(q); return /^[A-Za-z0-9_-]{1,15}$/.test(t) && !schluesselIn(t) ? t : 'ungueltig'; }
// Entfernt den echten Schlüssel ausdrücklich aus jedem Text, der protokolliert oder gemeldet wird (unabhängig von seiner Länge).
function schluesselIn(t) { return SCHLUESSEL.length >= 8 && SCHLUESSEL !== '__' + 'KEY__' && String(t).indexOf(SCHLUESSEL) >= 0; }
function schwaerzen(t) { t = String(t); return SCHLUESSEL.length >= 8 && SCHLUESSEL !== '__' + 'KEY__' ? t.split(SCHLUESSEL).join('<Schlüssel>') : t; }
function eindeutig(l) { return l.filter((x, i) => l.indexOf(x) === i); }
function fehlStand() {
  let l = []; try { l = JSON.parse(CacheService.getScriptCache().get('fehl:zeiten') || '[]'); } catch (x) { l = []; }
  const g = Date.now() - FEHL_FENSTER_MS; l = (Array.isArray(l) ? l : []).filter(z => Array.isArray(z) && z[0] >= g);
  return { liste: l, n: l.length, erster: l.length ? new Date(l[0][0]).toISOString() : null, letzter: l.length ? new Date(l[l.length - 1][0]).toISOString() : null };
}
function fehlversuch(cmd, rechner) {
  try {
    const c = CacheService.getScriptCache(), befehl = fehlBefehl(cmd), quelle = fehlQuelle(rechner);
    const s = fehlStand(); s.liste.push([Date.now(), befehl, quelle]);
    const l = s.liste.slice(-400), n = l.length;
    c.put('fehl:zeiten', JSON.stringify(l), 21600);
    fehlerMerken('Zugriff', 'Anfrage mit falschem Schlüssel (Befehl ' + befehl + (quelle ? ', Rechner angegeben: ' + quelle : '') + ', ' + n + ' in der letzten Stunde)', true);
    if (n < FEHL_SCHWELLE) return;
    const P = PropertiesService.getScriptProperties(), k = 'fehlwarn:' + heute();
    let w = null; try { w = JSON.parse(P.getProperty(k) || 'null'); } catch (x) { w = null; }
    const befehle = eindeutig(l.map(z => z[1])), quellen = eindeutig(l.map(z => z[2]).filter(Boolean));
    let grund = '';
    if (!w) grund = 'Schwelle erreicht';
    else {
      const nb = befehle.filter(b => w.befehle.indexOf(b) < 0), nq = quellen.filter(q => w.quellen.indexOf(q) < 0);
      if (nb.length) grund = 'neuer Befehl: ' + nb.join(', ');
      else if (nq.length) grund = 'neue Quelle (angegeben, nicht geprüft): ' + nq.join(', ');
      else if (n >= 2 * w.n) grund = 'deutlicher Anstieg (' + w.n + ' → ' + n + ' je Stunde)';
    }
    if (!grund) return; // gleichartige Wiederholung → gebündelt (steht im Fehlerprotokoll)
    const mails = (w ? w.mails : 0) + 1;
    P.setProperty(k, JSON.stringify({ n: Math.max(n, w ? w.n : 0), befehle: eindeutig((w ? w.befehle : []).concat(befehle)), quellen: eindeutig((w ? w.quellen : []).concat(quellen)), mails: mails }));
    if (mails > FEHL_MAILS_MAX) return;
    const zeit = iso => Utilities.formatDate(new Date(iso), 'Europe/Berlin', 'dd.MM.yyyy HH:mm');
    const zaehle = (i, x) => l.filter(z => z[i] === x).length;
    systemMail('Warnung: Zugriffe mit falschem Schlüssel – KUHTIQ Operator',
      'Der Server hat in der letzten Stunde ' + n + ' Anfragen mit falschem Schlüssel bekommen (Anlass dieser Meldung: ' + grund + ').\n\n' +
      'Zeitraum: ' + zeit(l[0][0]) + ' bis ' + zeit(l[n - 1][0]) + '\n' +
      'Befehle: ' + befehle.map(b => b + ' (' + zaehle(1, b) + ')').join(', ') + '\n' +
      'Rechner (nur angegeben, nicht geprüft): ' + (quellen.length ? quellen.map(q => q + ' (' + zaehle(2, q) + ')').join(', ') : 'keine Angabe') + '\n\n' +
      'Häufigste Ursache: eine eigene Windows-Automatik läuft nach einem Schlüsselwechsel noch mit dem alten Schlüssel. Abhilfe: auf jedem Rechner im Projektordner „Automatik › Einrichten.cmd“ ausführen.\n' +
      'Ab Windows-Automatik 2 stoppt der Rechner nach 3 Fehlversuchen selbst und legt „Automatik › GESTOPPT <Rechner>.txt“ an.\n\n' +
      'Weitere gleichartige Zugriffe werden heute gebündelt (Fehlerprotokoll); neu auffällige Ereignisse werden weiter gemeldet' + (mails === FEHL_MAILS_MAX ? ' – dies war die letzte Warnmail für heute.' : '.') + '\n' +
      'Bei Verdacht auf einen fremden Zugriff: Schlüssel wechseln.');
  } catch (x) { }
}
// Pfade: nur Namen (keine leeren, keine Steuerzeichen, keine Schrägstriche).
// „daten“ = JSON-Datei direkt in „KUHTIQ Belege“; „pdf“ = Ausgangsbeleg-Ordner/Jahr/Datei.pdf. Eingangsbelege und Register sind so nicht erreichbar.
function pfadPruefen(p, art) {
  const ok = Array.isArray(p) && p.length >= 1 && p.length <= 4 && p.every(t => typeof t === 'string' && t.trim() && t.length <= 150 && !/[\/\\\u0000-\u001f]/.test(t) && t !== '.' && t !== '..');
  if (!ok) throw new Error('Ungültiger Pfad');
  if (art === 'daten' && !(p.length === 1 && /\.json$/i.test(p[0]))) throw new Error('Ungültiger Pfad');
  if (art === 'pdf' && !(p.length === 3 && AUSGANG_ORDNER.indexOf(p[0]) >= 0 && /^\d{4}$/.test(p[1]) && /\.pdf$/i.test(p[2]))) throw new Error('Ungültiger Pfad');
}
function pdfPruefen(b64) {
  if (typeof b64 !== 'string' || !b64 || b64.length > 20e6) throw new Error('PDF fehlt oder ist zu groß');
  const kopf = Utilities.newBlob(Utilities.base64Decode(b64.slice(0, 12))).getDataAsString();
  if (kopf.indexOf('%PDF') !== 0) throw new Error('Datei ist kein PDF');
}
// Dateiart für hochgeladene Belege: nur PDF, Bilder und XML (E-Rechnung) – nie HTML/SVG.
function dateiTyp(typ, name) {
  const t = String(typ || '').toLowerCase(), n = String(name || '').toLowerCase();
  if (/^application\/pdf\b/.test(t) || (!t && /\.pdf$/.test(n))) return 'application/pdf';
  const m = t.match(/^image\/(png|jpe?g|gif|webp|heic|heif)\b/); if (m) return 'image/' + m[1].replace('jpg', 'jpeg');
  if (/^(application|text)\/xml\b/.test(t) || /\.xml$/.test(n)) return 'application/xml';
  return 'application/octet-stream';
}
// Vor dem Überschreiben der App-Daten einmal täglich eine Kopie anlegen (Ordner „Sicherungen Server“, die letzten 30 bleiben).
function tagesSicherung(p) {
  try {
    const P = PropertiesService.getScriptProperties(), k = 'sich:' + p.join('/'), h = heute();
    if (P.getProperty(k) === h) return;
    const f = datei(p); if (!f) return;
    const d = ordner([SICHERUNGEN], true), stamm = name(p).replace(/\.json$/i, '');
    f.makeCopy(stamm + ' ' + h + '.json', d);
    const alle = [], it = d.getFiles(); while (it.hasNext()) { const x = it.next(); if (x.getName().indexOf(stamm + ' ') === 0) alle.push(x); }
    alle.sort((a, b) => b.getName().localeCompare(a.getName())).slice(30).forEach(x => x.setTrashed(true));
    P.setProperty(k, h);
  } catch (x) { fehlerMerken('Sicherung', x); }
}
// Protokoll aller Mails, die der Server verschickt (ohne Inhalt): Kunde, DATEV, Wochenmail.
function mailProtokoll(zeile) {
  // Ab v20 auch mehrere Zeilen auf einmal (DATEV-Versand schreibt die Datei nur einmal statt je Beleg).
  try {
    const zeilen = [].concat(zeile).filter(Boolean); if (!zeilen.length) return;
    const zeit = Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd HH:mm:ss');
    const f = datei([MAILPROTOKOLL]), alt = f ? f.getBlob().getDataAsString('UTF-8').split('\n').filter(String) : [];
    zeilen.forEach(z => alt.push(zeit + ' | ' + String(z).replace(/\s+/g, ' ').slice(0, 400)));
    const neu = alt.slice(-1000).join('\n') + '\n';
    if (f) f.setContent(neu); else ordner([], true).createFile(MAILPROTOKOLL, neu, 'text/plain');
  } catch (x) { }
}
function tagesZaehler(art, max) {
  const P = PropertiesService.getScriptProperties(), k = 'zaehl:' + art + ':' + heute(), n = Number(P.getProperty(k) || 0);
  if (n >= max) throw new Error('Tageslimit erreicht (' + max + ' Mails) – aus Sicherheitsgründen morgen wieder möglich.');
  P.setProperty(k, String(n + 1));
}
const MAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
function adressen(s) { return String(s || '').split(/[,;]/).map(x => x.trim()).filter(Boolean); }

function name(p) { return p[p.length - 1]; }
function ver(p, neu) {
  const P = PropertiesService.getScriptProperties(), k = 'v:' + p.join('/');
  let v = Number(P.getProperty(k) || 0);
  if (neu) P.setProperty(k, String(++v));
  return v;
}
// Ordner einmal je Aufruf suchen und merken (jeder Drive-Zugriff kostet Zeit).
const ORDNER_MERK = {};
function ordner(teile, anlegen) {
  const k0 = '\u0001';
  let d = ORDNER_MERK[k0];
  if (!d) { const root = DriveApp.getRootFolder(), it = root.getFoldersByName(ORDNER); d = it.hasNext() ? it.next() : (anlegen ? root.createFolder(ORDNER) : null); if (d) ORDNER_MERK[k0] = d; }
  let k = k0;
  for (const t of teile) {
    if (!d) return null;
    k += '/' + t;
    if (ORDNER_MERK[k]) { d = ORDNER_MERK[k]; continue; }
    const i = d.getFoldersByName(t);
    d = i.hasNext() ? i.next() : (anlegen ? d.createFolder(t) : null);
    if (d) ORDNER_MERK[k] = d;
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
  const ich = Session.getEffectiveUser().getEmail(), von = String(r.von || ich).trim();
  // Ab v13: nur eigene Absender, höchstens 5 gültige Empfänger, genau ein PDF, Text statt fremdem HTML, Tageslimit, Protokoll.
  if (!new RegExp('@' + DOMAIN.replace('.', '\\.') + '$', 'i').test(von)) throw new Error('Absender muss eine @' + DOMAIN + '-Adresse sein');
  const an = adressen(r.an), cc = adressen(r.cc);
  if (!an.length || an.length + cc.length > 5 || !an.concat(cc).every(a => MAIL_RE.test(a))) throw new Error('Ungültige Empfänger');
  pdfPruefen(r.pdf);
  const betreff = String(r.betreff || '').replace(/[\r\n]+/g, ' ').slice(0, 200), text = String(r.text || '').slice(0, 20000);
  tagesZaehler('mail', MAIL_TAGESLIMIT);
  const o = { attachments: [Utilities.newBlob(Utilities.base64Decode(r.pdf), 'application/pdf', (sauber(r.dateiname || 'Beleg').replace(/\.pdf$/i, '').slice(0, 120) || 'Beleg') + '.pdf')] };
  if (cc.length) o.cc = cc.join(',');
  if (von.toLowerCase() !== ich.toLowerCase()) o.from = von;
  let sig = '';
  try { const sa = Gmail.Users.Settings.SendAs.get('me', von); if (sa.displayName) o.name = sa.displayName; if (r.signatur) sig = sa.signature || ''; } catch (x) { }
  o.htmlBody = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222">' + esc(text).replace(/\r?\n/g, '<br>') + '</div>' + (sig ? '<br><div>' + sig + '</div>' : '');
  GmailApp.sendEmail(an.join(','), betreff, text, o);
  mailProtokoll('Kunde | an ' + an.concat(cc).join(', ') + ' | ' + betreff);
  return { ok: true, signatur: !!sig };
}

// ---------- Eingangsbelege ----------
function triggerPruefen() {
  // Ab v20 höchstens alle 6 Stunden (die Abfrage der Trigger kostet bei jedem Klick Zeit).
  const c = CacheService.getScriptCache(); if (c.get('trigger:ok')) return;
  const tr = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  if (tr.indexOf('sammeln') < 0) ScriptApp.newTrigger('sammeln').timeBased().everyMinutes(15).create();
  if (tr.indexOf('taeglich') < 0) ScriptApp.newTrigger('taeglich').timeBased().everyDays(1).atHour(7).inTimezone('Europe/Berlin').create();
  c.put('trigger:ok', '1', 21600);
}
function abDatum() {
  const p = PropertiesService.getScriptProperties().getProperty('ab');
  if (p) return p;
  const d = new Date(), q = Math.floor(d.getMonth() / 3) * 3;
  return Utilities.formatDate(new Date(d.getFullYear(), q, 1), 'Europe/Berlin', 'yyyy-MM-dd');
}
let REG_MERK = null; // Register einmal je Aufruf lesen
function register() { if (REG_MERK) return JSON.parse(JSON.stringify(REG_MERK)); const f = datei([...EIN, 'register.json']); REG_MERK = f ? JSON.parse(f.getBlob().getDataAsString('UTF-8')) : []; return JSON.parse(JSON.stringify(REG_MERK)); }
function registerSpeichern(l) { const t = JSON.stringify(l); schreiben([...EIN, 'register.json'], Utilities.newBlob(t, 'application/json', 'register.json'), t); REG_MERK = JSON.parse(t); }
function sammeln() { const lock = LockService.getScriptLock(), T0 = Date.now(); if (!lock.tryLock(60000)) return; try { // ab v20: Nachzügler-Arbeit nur, solange der Lauf kurz ist (die App wartet sonst auf die Sperre)
   const neu = sammelnIntern(true); if (laufzeit() < 150000) { try { gmailNachholen(15); } catch (x) { fehlerMerken('Gmail nachholen', x, true); } } if (laufzeit() < 180000) { try { privatAufraeumen(30); } catch (x) { fehlerMerken('Privat aufräumen', x, true); } } if (!zeitKnapp()) nachtraegeOrdner(); if (Date.now() - T0 < 20000) analyseNachholen(4); if (Date.now() - T0 < 25000) md5Nachholen(null, 25);
   laufMerken('sammeln', T0, true, { neu: Number(neu) || 0, zeitgrenze: zeitKnapp() }); } catch (x) { laufMerken('sammeln', T0, false, { fehler: kurz(x) }); fehlerMerken('Einsammeln', x); throw x; } finally { lock.releaseLock(); } }
// ---------- Lebenszeichen und Systemzustand (ab v24, M-A05/M-A08) ----------
// Jede Routine hinterlegt am Ende „lauf:<name>“ = Zeit, ok, Dauer (ms) und kurze Kennzahlen – nie Inhalte, nie Schlüssel.
function kurz(x) { return schwaerzen(String((x && x.message) || x)).replace(/\s+/g, ' ').slice(0, 160); }
function laufMerken(name, t0, ok, info) {
  try { PropertiesService.getScriptProperties().setProperty('lauf:' + name, JSON.stringify(Object.assign({ zeit: new Date().toISOString(), ok: !!ok, dauer: Date.now() - t0 }, info || {}))); } catch (x) { }
}
// Rückmeldung der Windows-Automatik (Rechnername = Angabe des Rechners, nicht geprüft; Anfrage selbst ist mit Schlüssel geprüft).
function winLebenszeichen(r) {
  const rn = fehlBereinigen(r.rechner, 40); if (!rn) throw new Error('Rechnername fehlt');
  const P = PropertiesService.getScriptProperties(), k = 'lauf:win:' + rn;
  if (P.getProperty(k) === null && Object.keys(P.getProperties()).filter(x => x.indexOf('lauf:win:') === 0).length >= WIN_MAX) throw new Error('Zu viele Rechner');
  const e = r.ergebnis && typeof r.ergebnis === 'object' ? r.ergebnis : {}, zahl = v => Math.max(0, Math.min(1e6, Math.round(Number(v) || 0)));
  P.setProperty(k, JSON.stringify({ zeit: new Date().toISOString(), ok: !!e.ok, belege: zahl(e.belege), abgelegt: zahl(e.abgelegt), fehler: zahl(e.fehler), abweichungen: zahl(e.abweichungen), sicherung: fehlBereinigen(e.sicherung, 12), skript: fehlBereinigen(e.skript, 12), warnung: String(e.warnung || '').replace(/[^\w äöüÄÖÜß.,:()-]/g, '').slice(0, 120) }));
}
function systemzustand() {
  const P = PropertiesService.getScriptProperties().getProperties(), lauf = {}, windows = {};
  Object.keys(P).forEach(k => {
    if (k.indexOf('lauf:') !== 0) return;
    let v; try { v = JSON.parse(P[k]); } catch (x) { return; }
    if (k.indexOf('lauf:win:') === 0) windows[k.slice(9)] = v; else lauf[k.slice(5)] = v;
  });
  let fehler24 = null;
  try {
    const f = datei([FEHLERDATEI]), grenze = Utilities.formatDate(new Date(Date.now() - 864e5), 'Europe/Berlin', 'yyyy-MM-dd HH:mm:ss');
    fehler24 = f ? f.getBlob().getDataAsString('UTF-8').split('\n').filter(z => z && z.slice(0, 19) >= grenze && z.indexOf(' | Zugriff | ') < 0).length : 0;
  } catch (x) { fehler24 = null; }
  const fv = fehlStand();
  return { jetzt: new Date().toISOString(), version: VERSION, lauf: lauf, windows: windows, fehler24: fehler24, fehlversuche: { stunde: fv.n, erster: fv.erster, letzter: fv.letzter }, datevFreitag: P['datev:freitag'] === '1', manifest: P['manifest:letzt'] ? P['manifest:letzt'].split('|')[0] : null, manifestSha: P['manifest:letzt'] ? P['manifest:letzt'].split('|')[1] || null : null, fehlversucheHinweis: 'Zwischenspeicher – Erkennungshinweis, kein vollständiger Nachweis' };
}
function sammelnIntern(melden) {
  const liste = register(), bekannt = new Set(liste.map(x => x.msg));
  const kw = '{subject:rechnung subject:invoice subject:receipt subject:quittung subject:beleg subject:bill subject:gutschrift subject:zahlungsbeleg subject:"your order" filename:rechnung filename:invoice filename:receipt filename:quittung}';
  const kwText = '{rechnung invoice receipt quittung gutschrift zahlungsbeleg}'; // ab v16: Stichwort auch im Mailtext (nur mit Anhang)
  const an = POSTFAECHER.map(p => 'to:' + p + '@' + DOMAIN);
  // Ab v15: zusätzlich ALLE Mails im Konto (admin@, Aliase, Bcc, Weiterleitungen) mit Anhang + Rechnungs-Stichwort; Feinprüfung in postfachVon().
  const q = 'after:' + abDatum().replace(/-/g, '/') + ' -in:trash -in:spam -in:chats (' + an[0] + ' OR ((' + an.slice(1).join(' OR ') + ') ' + kw + ' -from:' + DOMAIN + ') OR (has:attachment ' + kw + ' -in:sent) OR (has:attachment ' + kwText + ' -in:sent -from:' + DOMAIN + '))';
  const threads = [], neu = [], tz = 'Europe/Berlin';
  for (let s = 0; s < 500; s += 100) { const t = GmailApp.search(q, s, 100); threads.push(...t); if (t.length < 100) break; }
  const label = lbl('KUHTIQ Belege/Zu prüfen'), ign = ignorierListe();
  let gespeichert = 0, abgebrochen = false;
  for (const th of threads) {
    if (zeitKnapp()) { abgebrochen = true; break; }
    let neuImThread = false;
    for (const m of th.getMessages()) {
      if (zeitKnapp()) { abgebrochen = true; break; } // nicht begonnene Mails holt der nächste Lauf (Register kennt sie nicht)
      if (bekannt.has(m.getId()) || m.getDate() < new Date(abDatum())) continue;
      if (ignoriert(m.getFrom() + ' ' + m.getSubject(), ign)) { bekannt.add(m.getId()); continue; }
      const pf = postfachVon(m);
      if (!pf) continue;
      const von = m.getFrom(), lief = (eigen(von) && lieferantWeitergeleitet(m.getPlainBody())) || lieferant(von), dat = Utilities.formatDate(m.getDate(), tz, 'yyyy-MM-dd');
      let atts = m.getAttachments({ includeInlineImages: false }).filter(a => /pdf|xml/i.test(a.getContentType()) || /\.(pdf|xml)$/i.test(a.getName()) || (pf !== ADMIN_POSTFACH && /image\/(jpe?g|png)/i.test(a.getContentType()) && a.getSize() > 30000));
      if (pf === ADMIN_POSTFACH) atts = atts.filter(a => !KEIN_BELEG_RE.test(a.getName()));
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
      if (neu.length - gespeichert >= ZWISCHEN_ALLE) { registerSpeichern(liste); gespeichert = neu.length; } // ab v23: Zwischenstand – ein harter Abbruch verliert höchstens 4 Belege
    }
    if (neuImThread) th.addLabel(label);
  }
  if (abgebrochen) fehlerMerken('Einsammeln', 'Zeitgrenze nach ' + Math.round(laufzeit() / 1000) + ' s erreicht – ' + neu.length + ' Belege gespeichert, Rest im nächsten Lauf', true);
  if (neu.length) {
    if (neu.length > gespeichert) registerSpeichern(liste);
    if (melden) {
      const ich = Session.getEffectiveUser().getEmail();
      const zeilen = neu.map(e2 => '• ' + e2.datum + '  ' + e2.lieferant + '  ' + (e2.betrag ? e2.betrag.toFixed(2).replace('.', ',') + ' ' + e2.waehrung : '') + '  (' + e2.betreff + ')').join('\n');
      systemMail(neu.length + ' neue' + (neu.length === 1 ? 'r Beleg' : ' Belege') + ' zu prüfen – KUHTIQ Operator', 'Neu eingesammelt:\n\n' + zeilen + '\n\nJetzt prüfen und Belegtyp wählen:\n' + APP);
    }
  }
  return neu.length;
}
// Ab v14: Postfach der Mail bestimmen (invoice zuerst). Sonst (ab v15: jede Adresse im Konto) nur mit Rechnungs-Anhang → admin@.
function postfachVon(m) {
  const anAdr = (m.getTo() + ',' + m.getCc()).toLowerCase(), von = String(m.getFrom() || '').toLowerCase();
  if (/[@.]datev\.de\b/.test(von) && (DATEV_RUECKMELDUNG_RE.test(m.getSubject()) || DATEV_RUECKMELDUNG_RE.test(m.getPlainBody()))) return null;
  const pf = POSTFAECHER.find(p => anAdr.includes(p + '@' + DOMAIN));
  if (pf) return (pf !== POSTFAECHER[0] && von.includes('@' + DOMAIN)) ? null : pf;
  // Ab v15: jede andere Mail im Konto (nicht nur an admin@). Eigene Adressen nur als echte Weiterleitung (WG:/Fwd: mit fremdem Originalabsender),
  // nie von admin@ oder den Postfach-Adressen selbst (= eigene ausgehende Mails).
  if (SYSTEM_RE.test(von)) return null;
  if (von.includes('@' + DOMAIN)) {
    if (POSTFAECHER.concat([ADMIN_POSTFACH]).some(p => von.includes(p + '@' + DOMAIN))) return null;
    if (!/^\s*(wg|fwd?|fw|aw:\s*wg)\s*:/i.test(m.getSubject()) || !lieferantWeitergeleitet(m.getPlainBody())) return null;
  }
  // Ab v16: Steuerberater nur mit „Rechnung Nr“ im Betreff; Angebot/Proforma/Commercial-Invoice-Anhänge zählen nicht.
  if (steuerberaterListe().some(w => von.includes(w)) && !STB_RECHNUNG_RE.test(m.getSubject())) return null;
  const pdfXml = m.getAttachments({ includeInlineImages: false }).filter(a => (/pdf|xml/i.test(a.getContentType()) || /\.(pdf|xml)$/i.test(a.getName())) && !KEIN_BELEG_RE.test(a.getName()));
  if (!pdfXml.length) return null;
  if (RECHNUNG_RE.test(m.getSubject()) || pdfXml.some(a => RECHNUNG_RE.test(a.getName()))) return ADMIN_POSTFACH;
  // Ab v16: Stichwort nur im Mailtext – nie bei eigenen Adressen (auch nicht weitergeleitet), nie bei Angebot/Proforma im Betreff.
  if (von.includes('@' + DOMAIN) || KEIN_BELEG_RE.test(m.getSubject())) return null;
  return RECHNUNG_TEXT_RE.test(m.getPlainBody()) ? ADMIN_POSTFACH : null;
}
function steuerberaterListe() {
  try { const p = PropertiesService.getScriptProperties().getProperty('gmail:steuerberater'); if (p) return JSON.parse(p).map(w => String(w).toLowerCase()).filter(Boolean); } catch (x) { }
  return STEUERBERATER_STD;
}
function privatRegeln() { try { const p = PropertiesService.getScriptProperties().getProperty('gmail:privat'); if (p) return JSON.parse(p); } catch (x) { } return PRIVAT_STD; }
// Ab v14: Mails privater Absender (z. B. IONOS) – auch alte – mit eigenem Label versehen, Postfach-Labels ab, gelesen, archiviert (höchstens n Verläufe je Lauf).
function privatAufraeumen(n) {
  const regeln = privatRegeln(), weg = postfachLabels(); let z = 0;
  for (const wort of Object.keys(regeln)) {
    const ziel = String(regeln[wort] || ''), w = String(wort).toLowerCase().replace(/[^a-z0-9.\-]/g, '');
    if (!ziel || !w) continue;
    const zielSuche = ziel.toLowerCase().replace(/[\s\/]+/g, '-');
    for (const th of GmailApp.search('{from:' + w + ' subject:' + w + '} -in:trash -in:spam -label:' + zielSuche, 0, n)) {
      if (z >= n) return z;
      if (!th.getMessages().some(m => ignoriert(m.getFrom() + ' ' + m.getSubject(), [w]))) continue;
      const namen = th.getLabels().map(l => l.getName());
      if (namen.indexOf(ziel) >= 0 && !th.isInInbox()) continue;
      th.addLabel(lbl(ziel));
      namen.filter(x => weg.indexOf(x) >= 0).forEach(x => th.removeLabel(GmailApp.getUserLabelByName(x)));
      th.markRead(); th.moveToArchive(); z++;
    }
  }
  return z;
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
  else if (status === 'eigen') f.moveTo(ordner([...EIN, ST.eigen], true));
  else if (status === 'neu') f.moveTo(ordner([...EIN, ST.neu], true));
  e2.status = status; e2.dateiname = f.getName(); e2.geaendert = new Date().toISOString();
  if (status !== 'hochgeladen') e2.hochgeladenAm = '';
  // Fehlender Posten (ab v12): zurück zu „Zu prüfen“, Aussortieren, Selbst ablegen oder Art ohne Beleg lösen die Verbindung und öffnen den Posten wieder.
  const keinBeleg = ['neu', 'aussortiert', 'eigen'].indexOf(status) >= 0 || BELEGARTEN.indexOf(e2.art || 'rechnung') < 0;
  const neuP = keinBeleg ? '' : (r.posten !== undefined ? r.posten : e2.posten || ''), altP = e2.posten || '';
  e2.posten = neuP;
  if (!e2.msg) registerSpeichern(liste); // ab v20: mit Gmail nur einmal speichern (nach dem Ablegen der Mail)
  if (altP && altP !== neuP) { fehlendAendern({ setzen: { id: altP, status: 'offen', belegId: '', erledigtAm: '' } }); r.postenGeaendert = true; }
  if (neuP && neuP !== altP) { fehlendAendern({ setzen: { id: neuP, status: 'erledigt', belegId: e2.id, erledigtAm: heute() } }); r.postenGeaendert = true; }
  if (e2.msg) { try { mailAblegen(e2, liste); } catch (x) { fehlerMerken('Gmail ablegen ' + e2.id, x); e2.gmail = 'fehler'; } registerSpeichern(liste); }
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
  // Ab v20: Zahl darf auch in der nächsten Zeile stehen (OCR trennt Tabellenzellen); „inkl. MwSt“ zählt (nur netto/zzgl./Steuerzeilen nicht);
  // bei gleichem Rang gewinnt der größere Betrag (Endbetrag ist meist der größte).
  const re = /([a-zäöüß]*)[ \t]?(offener betrag|gesamtbetrag|rechnungsbetrag|rechnungssumme|bruttobetrag|gesamtsumme|endbetrag|endsumme|zahlbetrag|zu zahlen|amount paid|amount due|balance due|grand total|total amount|invoice total|total|summe|gesamt|brutto|betrag)([^0-9€$]{0,40}?)(€|EUR|USD|US\$|\$)?[ \t]*(-?[0-9]{1,3}(?:[.,\s'][0-9]{3})*[.,][0-9]{2})(?![0-9]|\.[0-9])[ \t]*(€|EUR|USD|\$)?/gi; // ab v21: kein Datum (01.12.2026)
  const rang = w => /offener betrag|rechnungsbetrag|rechnungssumme|gesamtbetrag|bruttobetrag|endbetrag|endsumme|zahlbetrag|zu zahlen|amount due|amount paid|balance due|grand total|total amount|invoice total/i.test(w) ? 3 : /gesamtsumme|total|gesamt|brutto/i.test(w) ? 2 : 1;
  let m, best = null;
  while ((m = re.exec(t))) {
    const vorn = (m[1] + m[2]).toLowerCase(), mitte = m[3].toLowerCase();
    if ((m[3].match(/\n/g) || []).length > 2) continue;
    if (/zwischen|netto|steuer|mwst|ust|vat|tax|subtotal|bezahlt|rabatt|skonto|versand|anzahl|menge/.test(vorn)) continue;
    if (/netto|exkl|excl|zzgl|zuzügl|ohne|subtotal|steuer(?!n)|vat\s*\d|mwst\s*\d|ust\s*\d|\d\s*%/.test(mitte.replace(/inkl\.?\s*(\d+\s*%\s*)?(mwst|ust|vat|steuer)|incl\.?\s*(\d+\s*%\s*)?(vat|tax)|inklusive\s*(mwst|ust)/g, ''))) continue;
    let zahl = zahlLesen(m[5]); const r = rang(m[2]);
    // Ab v22: Texterkennung stapelt Spalten („Zahlungsbetrag\n181,28 €\n34,44 €\n215,72 €“) – folgen zwei reine Betragszeilen
    // mit netto + Steuer = brutto, gilt der Bruttobetrag.
    if (/\n/.test(m[3])) {
      const z = t.slice(re.lastIndex).split('\n').slice(1, 3), bz = /^[ \t]*(?:€|EUR|USD|\$)?[ \t]*(-?[0-9]{1,3}(?:[.,\s'][0-9]{3})*[.,][0-9]{2})[ \t]*(?:€|EUR|USD|\$)?[ \t]*$/i;
      const a = z.length === 2 && z[0].match(bz), b = a && z[1].match(bz);
      if (b) { const st = zahlLesen(a[1]), br = zahlLesen(b[1]); if (Math.abs(zahl + st - br) < 0.015) zahl = br; }
    }
    if (zahl !== 0 && (!best || r > best.rang || (r === best.rang && Math.abs(zahl) >= Math.abs(best.betrag)))) best = { betrag: zahl, waehrung: /USD|\$/.test((m[4] || '') + (m[6] || '')) ? 'USD' : 'EUR', rang: r };
    re.lastIndex = m.index + m[1].length + m[2].length; // überlappende Treffer zulassen
  }
  return best ? { betrag: best.betrag, waehrung: best.waehrung } : { betrag: null, waehrung: 'EUR' };
}
function zahlLesen(s) { s = s.replace(/[\s']/g, ''); if (/,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); return Math.round(parseFloat(s) * 100) / 100; }
function sauber(s) { return String(s).replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(); }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function lbl(n) { return GmailApp.getUserLabelByName(n) || GmailApp.createLabel(n); }
// Erledigte Belege: Mail aus dem Posteingang nehmen (archivieren) und unter „KUHTIQ Belege/Erledigt“ ablegen – nichts wird gelöscht.
function mailAblegen(e2, liste) {
  // Ab v14: als gelesen markieren; nur eine ANDERE noch offene Mail im Verlauf hält ihn im Posteingang
  // (weitere Anhänge derselben Mail und Dubletten nicht). Ergebnis steht in e2.gmail ('ok' | 'offen').
  const m = GmailApp.getMessageById(e2.msg), th = m.getThread();
  const offen = liste.some(x => x.thread === th.getId() && x.msg !== e2.msg && x.status === 'neu' && !x.dublette);
  if (e2.status === 'neu') {
    th.addLabel(lbl('KUHTIQ Belege/Zu prüfen')); const erl = GmailApp.getUserLabelByName('KUHTIQ Belege/Erledigt'); if (erl) th.removeLabel(erl);
    (e2.gmailLabels || []).forEach(n => th.addLabel(lbl(n))); e2.gmailLabels = [];
    th.moveToInbox(); e2.gmail = ''; return;
  }
  if (offen) { m.markRead(); th.addLabel(lbl('KUHTIQ Belege/Zu prüfen')); th.moveToInbox(); e2.gmail = 'offen'; return; }
  th.removeLabel(lbl('KUHTIQ Belege/Zu prüfen'));
  const alt = GmailApp.getUserLabelByName('KUHTIQ Belege/erfasst'); if (alt) th.removeLabel(alt);
  th.addLabel(lbl('KUHTIQ Belege/Erledigt'));
  if (e2.label) th.addLabel(lbl(e2.label));
  const weg = postfachLabels(), am = th.getLabels().map(l => l.getName()).filter(n => weg.indexOf(n) >= 0);
  am.forEach(n => th.removeLabel(GmailApp.getUserLabelByName(n)));
  e2.gmailLabels = Array.from(new Set((e2.gmailLabels || []).concat(am)));
  th.markRead();
  th.moveToArchive();
  e2.gmail = 'ok';
}
function postfachLabels() { try { const p = PropertiesService.getScriptProperties().getProperty('gmail:postfachLabels'); if (p) return JSON.parse(p); } catch (x) { } return POSTFACH_LABELS; }
// Ab v14: schon abgelegte Belege, deren Mail noch nicht sauber erledigt ist, beim Einsammeln nachziehen (höchstens n je Lauf).
function gmailNachholen(n) {
  const liste = register(); let z = 0, geaendert = false;
  for (const e2 of liste) {
    if (z >= n) break;
    if (!e2.msg || e2.status === 'neu' || e2.gmail === 'ok' || e2.gmail === 'fehler') continue;
    z++;
    try { mailAblegen(e2, liste); geaendert = true; } catch (x) { fehlerMerken('Gmail ablegen ' + e2.id, x, true); e2.gmail = 'fehler'; geaendert = true; }
  }
  if (geaendert) registerSpeichern(liste);
  return z;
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
  for (const e2 of l) { if (n >= max) break; if (!e2.analysiert && e2.status === 'neu' && (!e2.art || e2.art === 'rechnung' || e2.art === 'gutschrift')) { analysieren(e2, false); n++; } } // ab v20: nur „Zu prüfen“ – geprüfte Belege nie mehr nachträglich überschreiben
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
// 7-Uhr-Auslöser. Ab v24: danach Tagessicherung mit Manifest (M-A04) und Aufräumen (M-A07), je mit Lebenszeichen.
// „Jetzt ausführen“ aus der App (zahlEinstellungen) ruft nur taeglichKern() – ohne Sicherung/Aufräumen, weil die App dabei die Sperre hält.
function taeglich() {
  taeglichKern();
  const T1 = Date.now();
  // Korrektur Gegenprüfung: Aufräumen alter Tagessicherungen NUR, wenn die heutige Sicherung vollständig ist UND die Manifest-Prüfung
  // ohne Abweichung durchlief und dabei die heutige als neueste bestätigt hat. Sonst bleibt alles stehen (Sicherung hat Vorrang).
  // Ist heute schon gesichert, bleibt das Lebenszeichen der Sicherung unverändert (kein Überschreiben mit „ok“ ohne Prüfung).
  try {
    const s = tagesSicherungVoll();
    if (!s.schon) {
      const p = sicherungenPruefen(7), frei = p.ok && p.neuestes === s.ordner && p.neuestesGeprueft;
      let entfernt = 0;
      if (frei) { try { entfernt = tagSicherungenAufraeumen(ordner([SICHERUNGEN], false), heute()); } catch (y) { fehlerMerken('Sicherung aufräumen', y); } }
      laufMerken('sicherung', T1, p.ok, Object.assign({}, s, { geprueft: p.geprueft, abweichungen: p.abweichungen.length, warnungen: p.warnungen.length ? p.warnungen.join('; ').slice(0, 160) : '', entfernt: entfernt, aufraeumen: frei ? 'ja' : 'ausgesetzt' }));
      if (p.abweichungen.length) fehlerMerken('Sicherung prüfen', p.abweichungen.join('; '));
    }
  }
  catch (x) { laufMerken('sicherung', T1, false, { fehler: kurz(x) }); fehlerMerken('Tagessicherung', x); }
  const T2 = Date.now();
  try { laufMerken('aufraeumen', T2, true, { sperren: sperrenAufraeumen() }); } catch (x) { laufMerken('aufraeumen', T2, false, { fehler: kurz(x) }); fehlerMerken('Aufräumen', x); }
}
function taeglichKern() {
  const T0 = Date.now(); let ok = true, fehler = '';
  try { taeglichIntern(); } catch (x) { ok = false; fehler = kurz(x); fehlerMerken('Tagesroutine 7 Uhr', x); }
  try { freitagsRoutine(); } catch (x) { ok = false; fehler = fehler || kurz(x); fehlerMerken('Freitagsroutine', x); }
  laufMerken('taeglich', T0, ok, fehler ? { fehler: fehler } : {});
}
function taeglichIntern() {
  const P = PropertiesService.getScriptProperties(), h = heute(), zt = naechsterZahltag(h), folgender = naechsterZahltag(tagPlus(zt, 1));
  const offen = offeneZahlungen();
  const faelligZahltag = offen.filter(e2 => frist(e2) < folgender).sort((a, b) => frist(a).localeCompare(frist(b)));
  const dringend = offen.filter(e2 => frist(e2) < zt);
  const ich = Session.getEffectiveUser().getEmail();
  const zeile = e2 => '• ' + e2.lieferant + (e2.rnr ? ' (' + e2.rnr + ')' : '') + ': ' + geld(zahlBetrag(e2), e2.waehrung) + ' bis ' + ddmm(frist(e2)) + ((e2.zahlung.skontoBis && e2.zahlung.skontoBis >= h) ? ' – mit ' + e2.zahlung.skontoProz + ' % Skonto' : '') + (e2.zahlung.iban ? '\n   IBAN ' + e2.zahlung.iban : '') + (e2.zahlung.zweck ? ' · Zweck: ' + e2.zahlung.zweck : '');
  const summe = l => geld(l.reduce((s, e2) => s + (e2.waehrung === 'USD' ? 0 : zahlBetrag(e2)), 0));
  if (P.getProperty('zahlmail') !== '0') {
    if (h === zt && faelligZahltag.length) systemMail('Heute überweisen: ' + faelligZahltag.length + ' Rechnung' + (faelligZahltag.length === 1 ? '' : 'en') + ' · ' + summe(faelligZahltag) + ' – KUHTIQ', 'Heute ist Überweisungstag. Fällig bis zum nächsten Zahltag:\n\n' + faelligZahltag.map(zeile).join('\n') + '\n\nSumme: ' + summe(faelligZahltag) + '\n\nIn der App abhaken oder als SEPA-Datei exportieren:\nhttps://kuhtiq.github.io/belege/#/zahlen');
    else if (h !== zt && dringend.length && P.getProperty('dringend:' + h) !== '1') { systemMail('Dringend vor dem Zahltag: ' + dringend.length + ' Rechnung' + (dringend.length === 1 ? '' : 'en') + ' – KUHTIQ', 'Diese Rechnungen werden vor dem nächsten Überweisungstag (' + ddmm(zt) + ') fällig bzw. das Skonto läuft ab:\n\n' + dringend.map(zeile).join('\n') + '\n\nhttps://kuhtiq.github.io/belege/#/zahlen'); P.setProperty('dringend:' + h, '1'); }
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
  const d = l.find(x => x !== e2 && x.status !== 'aussortiert' && x.status !== 'eigen' && x.rnr && x.rnr.toLowerCase() === e2.rnr.toLowerCase() && (!x.betrag || !e2.betrag || Math.abs(x.betrag - e2.betrag) < 0.01));
  if (d) e2.dublette = d.id;
}
// Nachgereichter Beleg (aus der App hochgeladen oder im Drive-Ordner „Nachträge“ abgelegt).
// Ab v21: Die App schickt den Text eingebetteter PDFs mit (pdf.js) – dann entfällt die Texterkennung (spart je Beleg mehrere Sekunden).
// Nur wenn darin ein Betrag erkennbar ist; sonst (Scan, Foto, ungewöhnlicher Aufbau) wie bisher per Texterkennung.
function textAusApp(t) { t = typeof t === 'string' ? t.slice(0, 30000) : ''; return t.replace(/\s/g, '').length >= 80 && betragRaten(t).betrag !== null ? t : ''; }
function nachtragAnlegen(blob, l, bezahlt, appText) {
  md5Nachholen(l, 400);
  const h = md5(blob), gleich = l.find(x => x.md5 === h);
  if (gleich) return { doppelt: { id: gleich.id, lieferant: gleich.lieferant, datum: gleich.datum, status: gleich.status, dateiname: gleich.dateiname } };
  const orig = blob.getName() || 'Beleg.pdf';
  const f = ordner([...EIN, ST.neu], true).createFile(blob);
  const pt = textAusApp(appText) || pdfText(f.getId());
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
    if (zurueck) { if (e2.status !== 'hochgeladen') continue; f.moveTo(ordner([...EIN, ST.geprueft, e2.typ], true)); e2.status = 'geprueft'; e2.hochgeladenAm = ''; if (e2.datev && e2.datev.status === 'uebernommen') { e2.datev.status = 'versendet'; e2.datev.uebernommenAm = ''; } }
    else { if (e2.status !== 'geprueft' || BELEGARTEN.indexOf(e2.art || 'rechnung') < 0 || !e2.typ) continue; f.moveTo(hochOrdner(e2)); e2.status = 'hochgeladen'; e2.hochgeladenAm = datum || heute(); if (e2.datev && e2.datev.status === 'versendet') { e2.datev.status = 'uebernommen'; e2.datev.uebernommenAm = e2.hochgeladenAm; } }
    e2.geaendert = new Date().toISOString(); n++;
  }
  if (n) registerSpeichern(l);
  return n;
}
// ---------- Fehlende Belege (Bank-/Amex-Posten ohne Beleg, ab v8) ----------
let FEHL_MERK = null; // ab v20: Liste einmal je Aufruf lesen
function fehlendListe() { if (FEHL_MERK === null) { const f = datei([...EIN, FEHLEND]); FEHL_MERK = f ? f.getBlob().getDataAsString('UTF-8') : '[]'; } return JSON.parse(FEHL_MERK); }
function fehlendSpeichern(l) { const t = JSON.stringify(l); schreiben([...EIN, FEHLEND], Utilities.newBlob(t, 'application/json', FEHLEND), t); FEHL_MERK = t; }
// neu: Liste neuer Posten (gleiche id wird übersprungen); setzen: {id, ...Felder}; loeschen: id
function fehlendAendern(r) {
  const l = fehlendListe(); let geaendert = false;
  (r.neu || []).forEach(p => { if (!p || l.some(x => x.id === p.id)) return; l.push(Object.assign({ id: 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), status: 'offen', erfasst: heute() }, p)); geaendert = true; });
  if (r.setzen) { const p = l.find(x => x.id === r.setzen.id); if (p) { Object.keys(r.setzen).forEach(k => { if (k !== 'id') p[k] = r.setzen[k]; }); p.geaendert = new Date().toISOString(); geaendert = true; } }
  if (r.loeschen) { const i = l.findIndex(x => x.id === r.loeschen); if (i >= 0) { l.splice(i, 1); geaendert = true; } }
  if (geaendert) fehlendSpeichern(l);
  return l;
}

// ---------- DATEV Upload Mail (ab v13) ----------
// Je Belegtyp eine Empfangsadresse aus DATEV Unternehmen online (Belegübersicht › Einstellungen › Upload Mail).
// Gespeichert nur hier in den Skript-Eigenschaften, nie in der App-Datei oder im Repo. Absender: operator@ (ab v17, muss in DATEV bestätigt sein).
function datevAdressen() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('datev:adressen') || '{}') || {}; } catch (x) { return {}; } }
function datevAbsenderOk() { try { return GmailApp.getAliases().map(a => a.toLowerCase()).indexOf(DATEV_ABSENDER) >= 0 || Session.getEffectiveUser().getEmail().toLowerCase() === DATEV_ABSENDER; } catch (x) { return false; } }
function datevEinstellungen(r) {
  const P = PropertiesService.getScriptProperties();
  if (r.adressen && typeof r.adressen === 'object') {
    const neu = {};
    Object.keys(r.adressen).slice(0, 20).forEach(typ => {
      const a = String(r.adressen[typ] || '').trim().toLowerCase(), t = String(typ).trim().slice(0, 60);
      if (!a || !t) return;
      if (!MAIL_RE.test(a) || !DATEV_DOMAIN.test(a.split('@')[1])) throw new Error('„' + a + '“ ist keine DATEV-Adresse (erlaubt sind nur Adressen …@uploadmail.datev.de).');
      neu[t] = a;
    });
    P.setProperty('datev:adressen', JSON.stringify(neu));
  }
  if (r.freitag !== undefined) P.setProperty('datev:freitag', r.freitag ? '1' : '0');
  return { adressen: datevAdressen(), freitag: P.getProperty('datev:freitag') === '1', absender: DATEV_ABSENDER, absenderOk: datevAbsenderOk() };
}
// Liegt die Datei wirklich in „Eingangsbelege/2 Bereit für DATEV/<Belegtyp>“? (Nur eigene Ablage wird versendet.)
function imBereitOrdner(f, typ) {
  const ziel = ordner([...EIN, ST.geprueft, typ], false); if (!ziel) return false;
  const it = f.getParents(); while (it.hasNext()) if (it.next().getId() === ziel.getId()) return true;
  return false;
}
// Ab v18: DATEV Upload Mail nimmt nur PDF (auch ZUGFeRD) und TIF/TIFF – keine XRechnung-XML, keine JPG/PNG.
// Prüft Dateiendung, Dateiart UND Dateianfang. Rückgabe: '' = ok, sonst Grund für „von Hand hochladen“.
function datevDateiGrund(f, blob) {
  const n = String(f.getName() || '').toLowerCase(), t = String(f.getMimeType() || '').toLowerCase();
  const pdf = /\.pdf$/.test(n) && t === 'application/pdf', tif = /\.tiff?$/.test(n) && t === 'image/tiff';
  if (!pdf && !tif) return /\.xml$/.test(n) || /xml/.test(t) ? 'XML/E-Rechnung' : 'Dateiart ' + (n.match(/\.([a-z0-9]{1,6})$/) || ['', t || '?'])[1].toUpperCase();
  const b = (blob || f.getBlob()).getBytes();
  if (b.length > DATEV_MAX_BYTES) return 'größer als 20 MB';
  const kopf = String.fromCharCode.apply(null, b.slice(0, 1024).map(x => x & 255));
  if (pdf && kopf.indexOf('%PDF') < 0) return 'kein gültiges PDF';
  if (tif && !/^(II\*\u0000|MM\u0000\*)/.test(kopf)) return 'kein gültiges TIF';
  return '';
}
// Je Beleg eine Mail mit genau der Original-Datei. Ab v19 (Entscheidung Kai 06.12.): erfolgreich versendet = erledigt →
// Beleg wandert sofort nach „3 Hochgeladen“ (Status hochgeladen, DATEV-Status uebernommen). Kontrolle: DATEV schickt bei Problemen eine Fehler-Mail.
function datevSenden(ids, erneut) {
  const adr = datevAdressen(), l = register(), erg = [], prot = [];
  if (!Object.keys(adr).length) throw new Error('Noch keine DATEV-Adresse eingetragen (Einstellungen › DATEV Upload Mail).');
  if (!datevAbsenderOk()) throw new Error('Der Absender ' + DATEV_ABSENDER + ' ist im Gmail-Konto nicht als „Senden als“-Adresse eingerichtet.');
  for (const id of ids.slice(0, 200)) {
    if (zeitKnapp()) { erg.push({ id: id, ok: false, err: 'Zeitgrenze erreicht – nicht gesendet, bitte erneut „An DATEV senden“' }); continue; } // ab v23
    const e2 = l.find(x => x.id === id);
    const fehler = t => { erg.push({ id: id, ok: false, err: t }); if (e2) { e2.datev = e2.datev || {}; (e2.datev.protokoll = e2.datev.protokoll || []).push({ zeit: new Date().toISOString(), aktion: 'Fehler', text: t }); } };
    if (!e2) { erg.push({ id: id, ok: false, err: 'Beleg nicht gefunden' }); continue; }
    if (e2.status !== 'geprueft' || BELEGARTEN.indexOf(e2.art || 'rechnung') < 0 || !e2.typ) { fehler('nicht „Bereit für DATEV“'); continue; }
    if (e2.datev && (e2.datev.status === 'versendet' || e2.datev.status === 'uebernommen') && !erneut) { erg.push({ id: id, ok: false, err: 'schon versendet' }); continue; }
    const an = adr[e2.typ]; if (!an) { fehler('keine DATEV-Adresse für „' + e2.typ + '“'); continue; }
    let f; try { f = DriveApp.getFileById(e2.datei); } catch (x) { fehler('Datei nicht lesbar'); continue; }
    if (!imBereitOrdner(f, e2.typ)) { fehler('Datei liegt nicht in „2 Bereit für DATEV › ' + e2.typ + '“'); continue; }
    if (!MAIL_RE.test(an) || !DATEV_DOMAIN.test(an.split('@')[1])) { fehler('DATEV-Adresse für „' + e2.typ + '“ ist keine Upload-Mail-Adresse – bitte neu eintragen'); continue; }
    const blob = f.getBlob(), grund = datevDateiGrund(f, blob);
    if (grund) { e2.datev = e2.datev || {}; e2.datev.vonHand = grund; fehler('von Hand hochladen (' + grund + ')'); continue; }
    try {
      tagesZaehler('datev', DATEV_TAGESLIMIT);
      GmailApp.sendEmail(an, sauber(f.getName()).slice(0, 150), 'Beleg ' + f.getName() + ' (KUHTIQ GmbH, ' + e2.typ + ').', { attachments: [blob], from: DATEV_ABSENDER, name: 'KUHTIQ GmbH' });
      const jetzt = new Date().toISOString();
      e2.datev = Object.assign({}, e2.datev || {}, { status: 'versendet', versendetAm: jetzt, an: an }); delete e2.datev.vonHand;
      (e2.datev.protokoll = e2.datev.protokoll || []).push({ zeit: jetzt, aktion: 'versendet', an: an });
      prot.push('DATEV | an ' + an + ' | ' + f.getName());
      registerSpeichern(l); // ab v23: sofort festhalten, dass diese Mail raus ist – sonst würde sie nach einem Abbruch erneut gesendet
      try {
        f.moveTo(hochOrdner(e2));
        e2.status = 'hochgeladen'; e2.hochgeladenAm = heute(); e2.datev.status = 'uebernommen'; e2.datev.uebernommenAm = e2.hochgeladenAm;
        e2.datev.protokoll.push({ zeit: new Date().toISOString(), aktion: 'nach „3 Hochgeladen“' });
      } catch (x) { e2.datev.protokoll.push({ zeit: new Date().toISOString(), aktion: 'Fehler', text: 'gesendet, aber nicht verschoben: ' + String((x && x.message) || x) }); fehlerMerken('DATEV verschieben', x); }
      e2.geaendert = new Date().toISOString();
      registerSpeichern(l);
      erg.push({ id: id, ok: true });
    } catch (x) { fehler(String((x && x.message) || x)); if (/Tageslimit/.test(String(x && x.message))) break; }
  }
  registerSpeichern(l);
  mailProtokoll(prot);
  return erg;
}

// ---------- Wochenabschluss / Wochenmail (ab v13, freitags 7 Uhr) ----------
function wochenmailAn() { return PropertiesService.getScriptProperties().getProperty('wochenmail') !== '0'; }
// Kennzahlen zu Kundenrechnungen rechnet die App (Daten liegen dort) und meldet sie hierher.
function kennzahlenMerken(k) {
  if (!k || typeof k !== 'object') return;
  const z = x => Math.max(0, Math.round((Number(x) || 0) * 100) / 100);
  PropertiesService.getScriptProperties().setProperty('kennzahlen', JSON.stringify({ offen: z(k.offen), offenSumme: z(k.offenSumme), ueberfaellig: z(k.ueberfaellig), ueberfaelligSumme: z(k.ueberfaelligSumme), stand: new Date().toISOString() }));
}
function wochenZahlen() {
  const l = register(), h = heute(), vor7 = tagPlus(h, -7), zt = naechsterZahltag(h), folgender = naechsterZahltag(tagPlus(zt, 1));
  const offen = offeneZahlungen(), summe = a => Math.round(a.reduce((s, e2) => s + (e2.waehrung === 'USD' ? 0 : zahlBetrag(e2)), 0) * 100) / 100;
  const bisZahltag = offen.filter(e2 => frist(e2) < folgender), ueber = offen.filter(e2 => frist(e2) < h);
  const bereit = l.filter(e2 => e2.status === 'geprueft' && BELEGARTEN.indexOf(e2.art || 'rechnung') >= 0);
  let kunden = null; try { kunden = JSON.parse(PropertiesService.getScriptProperties().getProperty('kennzahlen') || 'null'); } catch (x) { }
  return {
    stand: h, zahltag: zt,
    neu: l.filter(e2 => String(e2.erfasst || e2.datum).slice(0, 10) >= vor7).length,
    zuPruefen: l.filter(e2 => e2.status === 'neu').length,
    zahlen: { anzahl: bisZahltag.length, summe: summe(bisZahltag) },
    ueberfaellig: { anzahl: ueber.length, summe: summe(ueber) },
    datevBereit: bereit.filter(e2 => !(e2.datev && e2.datev.status === 'versendet')).length,
    datevVersendet: bereit.filter(e2 => e2.datev && e2.datev.status === 'versendet').length,
    fehlend: fehlendListe().filter(p => p.status !== 'erledigt').length,
    kunden: kunden
  };
}
function wochenmail(test) {
  const z = wochenZahlen(), ich = Session.getEffectiveUser().getEmail(), g = n => geld(n, 'EUR');
  const kw = Utilities.formatDate(new Date(), 'Europe/Berlin', 'w');
  const k = z.kunden, zeilen = [
    'Wochenabschluss KUHTIQ (Stand ' + ddmm(z.stand) + ')', '',
    'Eingang',
    '• neu eingegangen (7 Tage): ' + z.neu,
    '• noch „Zu prüfen“: ' + z.zuPruefen, '',
    'Zahlungen',
    '• zu zahlen bis Zahltag ' + ddmm(z.zahltag) + ': ' + z.zahlen.anzahl + ' Rechnung(en), ' + g(z.zahlen.summe),
    '• überfällig: ' + z.ueberfaellig.anzahl + (z.ueberfaellig.anzahl ? ', ' + g(z.ueberfaellig.summe) : ''), '',
    'DATEV',
    '• „Bereit für DATEV“, noch nicht versendet: ' + z.datevBereit,
    '• gesendet, aber noch nicht unter „Bei DATEV“: ' + z.datevVersendet,
    '• fehlende Belege offen: ' + z.fehlend, '',
    'Kundenrechnungen',
    k ? '• offen: ' + k.offen + ' (' + g(k.offenSumme) + '), davon überfällig: ' + k.ueberfaellig + (k.ueberfaellig ? ' (' + g(k.ueberfaelligSumme) + ')' : '') + ' – Stand App ' + ddmm(String(k.stand).slice(0, 10)) : '• noch keine Zahlen (App einmal öffnen)', '',
    'Zur App: https://kuhtiq.github.io/belege/#/uebersicht'
  ];
  // Betreff ohne Beträge (Vorschau auf Sperrbildschirmen).
  systemMail((test ? 'Test: ' : '') + 'Wochenabschluss KW ' + kw + ' – KUHTIQ Operator', zeilen.join('\n'));
  mailProtokoll('Wochenmail | an ' + ich + (test ? ' (Test)' : ''));
}
// Freitags in der 7-Uhr-Routine: optional alles Bereite an DATEV senden, danach Wochenmail.
function freitagsRoutine() {
  const P = PropertiesService.getScriptProperties(), h = heute();
  if (Utilities.formatDate(new Date(), 'Europe/Berlin', 'u') !== '5' || P.getProperty('freitag:' + h) === '1') return;
  P.setProperty('freitag:' + h, '1');
  if (P.getProperty('datev:freitag') === '1' && Object.keys(datevAdressen()).length) {
    // Ab v23 (M-A06): nur mit Server-Sperre – nie gleichzeitig mit „An DATEV senden“ aus der App (doPost hält dieselbe Sperre).
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(120000)) fehlerMerken('Freitag DATEV', 'Server beschäftigt – Freitags-Versand übersprungen', true);
    else {
      try {
        REG_MERK = null; // Register nach dem Warten frisch lesen (die App kann es inzwischen geändert haben)
        const adr = datevAdressen(), ids = register().filter(e2 => e2.status === 'geprueft' && BELEGARTEN.indexOf(e2.art || 'rechnung') >= 0 && e2.typ && adr[e2.typ] && !(e2.datev && (e2.datev.status || e2.datev.vonHand))).map(e2 => e2.id);
        if (ids.length) { try { datevSenden(ids, false); } catch (x) { fehlerMerken('Freitag DATEV', x); } }
      } finally { lock.releaseLock(); }
    }
  }
  if (wochenmailAn()) { try { wochenmail(false); } catch (x) { fehlerMerken('Wochenmail', x); } }
}

// ---------- Tagessicherung mit verkettetem Manifest (ab v24, M-A04) ----------
// Einmal täglich (7-Uhr-Lauf) unter Server-Sperre in EINEM Lauf: App-Daten, Register, fehlende Belege, Einstellungen (ohne Tagessperren;
// der Schlüssel steht im Code, nicht in den Eigenschaften) + manifest.json in „Sicherungen Server/Tag JJJJ-MM-TT“.
// Manifest: SHA-256 je Sicherungsdatei (Manipulationsnachweis), MD5 der Belegdateien nur zur Änderungserkennung, Bestandsliste der
// vergebenen Belegnummern (ohne Kundendaten) und SHA-256 des vorigen Manifests (Verkettung). Schutz gegen Versehen und unbemerkte
// Einzeländerungen – nicht gegen jemanden mit vollem Zugriff auf das Google-Konto.
function sha256(bytes) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(b => ('0' + (b & 255).toString(16)).slice(-2)).join(''); }
function einstellungenSicherung() { const P = PropertiesService.getScriptProperties().getProperties(), o = {}; Object.keys(P).sort().forEach(k => { if (!FLUECHTIG_RE.test(k)) o[k] = P[k]; }); return o; }
// Korrektur Gegenprüfung 19.12.: Ordner/Dateien im Drive-Papierkorb zählen nicht (DriveApp liefert sie sonst mit).
function lebt(x) { try { return !(x.isTrashed && x.isTrashed()); } catch (y) { return true; } }
function tagOrdner(basis) { const l = [], it = basis.getFolders(); while (it.hasNext()) { const f = it.next(), m = /^Tag (\d{4}-\d{2}-\d{2})$/.exec(f.getName()); if (m && lebt(f)) l.push({ f: f, tag: m[1] }); } return l.sort((a, b) => a.tag.localeCompare(b.tag)); }
function dateiIn(d, n) { const i = d.getFilesByName(n); while (i.hasNext()) { const f = i.next(); if (lebt(f)) return f; } return null; }
function jsonGueltig(t) { try { const x = JSON.parse(t); return !!x && typeof x === 'object'; } catch (y) { return false; } }
// Notwendige Sicherungsdateien: fehlen sie oder sind sie kein gültiges JSON, ist die Sicherung UNVOLLSTÄNDIG (Fehler, kein „fertig“).
// Optional: fehlende-belege.json (gibt es erst, wenn fehlende Belege erfasst wurden) – fehlt sie, steht das als „optional, fehlt“ im Manifest.
const SICH_NOTWENDIG = [APPDATEI, 'register.json', 'einstellungen.json'];
// Schreibsperre der Sicherungsdateien (Drive-Dienst, Inhalt nur lesbar). Gelingt sie nicht, bleibt die Sicherung gültig, die Ampel zeigt gelb.
function schreibsperre(ids) { try { ids.forEach(id => Drive.Files.update({ contentRestrictions: [{ readOnly: true, reason: 'KUHTIQ Tagessicherung – nicht ändern' }] }, id)); return true; } catch (x) { return false; } }
function zeitstempel() { return Utilities.formatDate(new Date(), 'Europe/Berlin', 'HHmmss'); }
// Ablauf (unter Server-Sperre): Merker „manifest:tag“ UNTER der Sperre erneut prüfen → Aufbau in „Tag JJJJ-MM-TT (in Arbeit)“ →
// notwendige Dateien prüfen → manifest.json (vollstaendig: true) → erst dann Umbenennen in „Tag JJJJ-MM-TT“ und Merker setzen.
// Eine fertige Sicherung wird nie ersetzt. Unvollständige Läufe heißen „… (unvollständig HHMMSS)“, zählen nicht als Sicherung und
// sind nie Grundlage für Kette oder Aufräumen.
function tagesSicherungVoll() {
  const P = PropertiesService.getScriptProperties(), h = heute(), name0 = TAG_PRAEFIX + h;
  if (P.getProperty('manifest:tag') === h) return { schon: true, ordner: name0 };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(120000)) throw new Error('Server beschäftigt – Tagessicherung beim nächsten 7-Uhr-Lauf');
  try {
    if (P.getProperty('manifest:tag') === h) return { schon: true, ordner: name0 }; // paralleler Lauf war schneller
    REG_MERK = null; FEHL_MERK = null; // frisch lesen
    const basis = ordner([SICHERUNGEN], true);
    // Fertige Sicherung von heute ohne Merker (Abbruch zwischen Umbenennen und Merker): übernehmen statt ersetzen.
    const da = basis.getFoldersByName(name0);
    while (da.hasNext()) {
      const f = da.next(); if (!lebt(f)) continue;
      const mf = dateiIn(f, 'manifest.json'); let m = null;
      if (mf) { try { m = JSON.parse(mf.getBlob().getDataAsString('UTF-8')); } catch (y) { m = null; } }
      if (m && m.vollstaendig === true && m.tag === h) { P.setProperty('manifest:letzt', name0 + '|' + sha256(mf.getBlob().getBytes())); P.setProperty('manifest:tag', h); return { schon: true, uebernommen: true, ordner: name0 }; }
      f.setName(name0 + ' (unvollständig ' + zeitstempel() + ')'); // unbrauchbar unter dem Endnamen → beiseite, nicht löschen
    }
    const arbeit = name0 + ' (in Arbeit)', alt = basis.getFoldersByName(arbeit);
    while (alt.hasNext()) { const x = alt.next(); if (lebt(x)) x.setTrashed(true); } // abgebrochener eigener Aufbau von heute (nie eine fertige Sicherung)
    const d = basis.createFolder(arbeit), dateien = [], ids = [];
    const ablegen = (n, text, quelle, v, notwendig) => { const b = Utilities.newBlob(text, 'application/json', n), by = b.getBytes(), e = { name: n, quelle: quelle, notwendig: notwendig, bytes: by.length, sha256: sha256(by), ver: v }; if (notwendig && !jsonGueltig(text)) e.ungueltig = true; ids.push(d.createFile(b).getId()); dateien.push(e); };
    [[APPDATEI, [APPDATEI], true], ['register.json', EIN.concat(['register.json']), true], [FEHLEND, EIN.concat([FEHLEND]), false]].forEach(q => {
      const f = datei(q[1]);
      if (!f) { dateien.push({ name: q[0], quelle: q[1].join('/'), notwendig: q[2], fehlt: true }); return; }
      ablegen(q[0], f.getBlob().getDataAsString('UTF-8'), q[1].join('/'), q[1].length === 1 ? ver(q[1]) : null, q[2]);
    });
    ablegen('einstellungen.json', JSON.stringify(einstellungenSicherung(), null, 1), 'Skript-Eigenschaften ohne Tagessperren', null, true);
    const mangel = dateien.filter(x => x.notwendig && (x.fehlt || x.ungueltig)).map(x => x.name + (x.fehlt ? ' fehlt' : ' ist kein gültiges JSON'));
    if (mangel.length) {
      d.setName(name0 + ' (unvollständig ' + zeitstempel() + ')');
      throw new Error('Tagessicherung unvollständig – ' + mangel.join(', ') + ' (nicht als Sicherung gewertet, kein Aufräumen)');
    }
    const belege = register().map(e2 => ({ id: e2.id, datei: e2.dateiname || '', status: e2.status || '', md5_aenderungserkennung: e2.md5 || null }));
    let nummern = [];
    try { const a = JSON.parse(datei([APPDATEI]).getBlob().getDataAsString('UTF-8')); nummern = (a.belege || []).filter(b => b && b.nummer).map(b => ({ nummer: String(b.nummer), art: String(b.art || ''), datum: String(b.datum || ''), status: String(b.status || ''), pdf_sha256: (b.ausgestellt && b.ausgestellt.pdf && b.ausgestellt.pdf.sha256) || null })).sort((x, y) => x.nummer.localeCompare(y.nummer)); } catch (x) { nummern = []; }
    const vor = P.getProperty('manifest:letzt'), teile = vor ? vor.split('|') : null;
    const m = { schema: 2, vollstaendig: true, erstellt: new Date().toISOString(), tag: h, server: VERSION, notwendig: SICH_NOTWENDIG, vorgaenger: teile ? { ordner: teile[0], sha256: teile[1] } : null, dateien: dateien, belegdateien: belege, nummern: nummern,
      hinweis: 'sha256 = Manipulationsnachweis der Sicherungsdateien; md5_aenderungserkennung = nur Änderungserkennung der Belegdateien in Drive. Verkettung über das SHA-256 des vorigen Manifests. Schützt nicht gegen jemanden mit vollem Zugriff auf das Google-Konto.' };
    const mb = Utilities.newBlob(JSON.stringify(m, null, 1), 'application/json', 'manifest.json'), msha = sha256(mb.getBytes());
    ids.push(d.createFile(mb).getId());
    d.setName(name0); // erst jetzt fertig
    P.setProperty('manifest:letzt', name0 + '|' + msha); P.setProperty('manifest:tag', h);
    const gesperrt = schreibsperre(ids);
    return { ordner: name0, vollstaendig: true, dateien: dateien.filter(x => !x.fehlt).length, fehlen: dateien.filter(x => x.fehlt).map(x => x.name + ' (optional)').join(', '), nummern: nummern.length, schreibsperre: gesperrt };
  } finally { lock.releaseLock(); }
}
// Aufbewahrung (M-A07): die letzten 30 Tagessicherungen + die erste jedes Monats dauerhaft. Wird NUR von taeglich() aufgerufen, nachdem
// die heutige Sicherung vollständig angelegt UND fehlerfrei geprüft wurde. Gelöscht wird in den Drive-Papierkorb (30 Tage wiederherstellbar).
// Jede planmäßig entfernte Sicherung wird in „manifest:entfernt“ vermerkt – so unterscheidet die Prüfung „aufgeräumt“ von „unerwartet verschwunden“.
function tagSicherungenAufraeumen(basis, h) {
  if (!basis) return 0;
  const tage = tagOrdner(basis).reverse();
  if (!tage.length || tage[0].tag !== h || !dateiIn(tage[0].f, 'manifest.json')) return 0;
  const erster = {}; tage.forEach(x => { const mo = x.tag.slice(0, 7); if (!erster[mo] || x.tag < erster[mo]) erster[mo] = x.tag; });
  const P = PropertiesService.getScriptProperties(); let weg = []; try { weg = JSON.parse(P.getProperty('manifest:entfernt') || '[]'); } catch (y) { weg = []; }
  let n = 0;
  tage.slice(TAG_BEHALTEN).forEach(x => { if (erster[x.tag.slice(0, 7)] === x.tag) return; try { x.f.setTrashed(true); weg.push(x.f.getName()); n++; } catch (y) { fehlerMerken('Sicherung aufräumen', y, true); } });
  if (n) P.setProperty('manifest:entfernt', JSON.stringify(weg.slice(-400)));
  return n;
}
// Prüft die letzten Tagessicherungen: jede Datei gegen ihr SHA-256 im Manifest, notwendige Dateien vorhanden und gültig, Manifest als
// vollständig markiert, jedes Manifest gegen den Verweis im Nachfolger, das neueste gegen den Merker „manifest:letzt“, Schreibsperre der neuesten.
// ok = mindestens eine Sicherung geprüft UND keine Abweichung. Ohne geprüfte Sicherung gibt es nie „ok“.
function sicherungenPruefen(max) {
  const P = PropertiesService.getScriptProperties(), letzt = P.getProperty('manifest:letzt'), t = letzt ? letzt.split('|') : null;
  const abw = [], hinweise = [], warnungen = [], aus = (g, ng) => ({ geprueft: g, ok: g > 0 && !abw.length, neuestes: t ? t[0] : null, neuestesGeprueft: !!ng, abweichungen: abw, hinweise: hinweise, warnungen: warnungen });
  let weg = []; try { weg = JSON.parse(P.getProperty('manifest:entfernt') || '[]'); } catch (y) { weg = []; }
  const basis = ordner([SICHERUNGEN], false), alle = basis ? tagOrdner(basis) : [];
  if (!alle.length) {
    if (t) abw.push(t[0] + ': neueste Tagessicherung fehlt (laut Merker vorhanden, im Ordner „' + SICHERUNGEN + '“ nicht gefunden)');
    else hinweise.push('noch keine Tagessicherung');
    return aus(0, false);
  }
  const tage = alle.slice(-Math.max(1, Math.min(60, max || 14))), shaVon = {};
  let ohneOptional = 0;
  tage.forEach(x => {
    const n = x.f.getName(), mf = dateiIn(x.f, 'manifest.json');
    if (!mf) { abw.push(n + ': manifest.json fehlt'); return; }
    const mby = mf.getBlob().getBytes(); shaVon[n] = sha256(mby);
    let m; try { m = JSON.parse(mf.getBlob().getDataAsString('UTF-8')); } catch (y) { abw.push(n + ': manifest.json nicht lesbar'); return; }
    if (!m || typeof m !== 'object') { abw.push(n + ': manifest.json ungültig'); return; }
    if (m.vollstaendig !== true) abw.push(n + ': nicht als vollständig markiert');
    const liste = Array.isArray(m.dateien) ? m.dateien : [];
    SICH_NOTWENDIG.forEach(nn => { const dd = liste.find(z => z && z.name === nn); if (!dd || dd.fehlt || !dd.sha256) abw.push(n + ': notwendige Datei ' + nn + ' fehlt'); });
    liste.forEach(dd => {
      if (!dd || !dd.name) return;
      if (dd.fehlt) { if (SICH_NOTWENDIG.indexOf(dd.name) < 0) ohneOptional++; return; }
      const f = dateiIn(x.f, dd.name);
      if (!f) { abw.push(n + ': ' + dd.name + ' fehlt'); return; }
      const by = f.getBlob().getBytes();
      if (sha256(by) !== dd.sha256) abw.push(n + ': ' + dd.name + ' verändert');
      else if (SICH_NOTWENDIG.indexOf(dd.name) >= 0 && !jsonGueltig(f.getBlob().getDataAsString('UTF-8'))) abw.push(n + ': ' + dd.name + ' ist kein gültiges JSON');
    });
    x.m = m;
  });
  if (ohneOptional) hinweise.push('optionale Datei fehlende-belege.json in ' + ohneOptional + ' Sicherung(en) nicht vorhanden (kein Fehler)');
  tage.forEach(x => {
    if (!x.m || !x.m.vorgaenger) return;
    const v = x.m.vorgaenger, n = x.f.getName();
    if (shaVon[v.ordner] !== undefined) { if (shaVon[v.ordner] !== v.sha256) abw.push(n + ': Kette unterbrochen (Manifest ' + v.ordner + ' verändert)'); return; }
    if (tage.some(y => y.f.getName() === v.ordner)) return; // im Prüfbereich, Manifest fehlt → oben schon gemeldet
    if (alle.some(y => y.f.getName() === v.ordner)) return; // vorhanden, liegt nur außerhalb des Prüfbereichs
    if (weg.indexOf(v.ordner) >= 0) hinweise.push(n + ': Vorgänger ' + v.ordner + ' planmäßig aufgeräumt');
    else abw.push(n + ': Vorgänger ' + v.ordner + ' fehlt unerwartet (nicht planmäßig aufgeräumt)');
  });
  let ng = false;
  if (t) {
    const neu = alle.find(y => y.f.getName() === t[0]);
    if (!neu) abw.push(t[0] + ': neueste Tagessicherung fehlt (Manifest laut Merker vorhanden)');
    else {
      let s = shaVon[t[0]]; if (s === undefined) { const mf = dateiIn(neu.f, 'manifest.json'); s = mf ? sha256(mf.getBlob().getBytes()) : null; if (!mf) abw.push(t[0] + ': manifest.json fehlt'); }
      if (s && s !== t[1]) abw.push(t[0] + ': neuestes Manifest verändert');
      else if (s) ng = tage.indexOf(neu) >= 0;
      if (alle[alle.length - 1] !== neu) abw.push(alle[alle.length - 1].f.getName() + ': Sicherung neuer als der Merker (' + t[0] + ') – nicht vom Server angelegt');
      // Schreibsperre der neuesten Sicherung (fehlt sie → Warnung, Ampel mindestens gelb)
      let ohne = 0, unklar = false; const it = neu.f.getFiles();
      while (it.hasNext()) { const f = it.next(); if (!lebt(f)) continue; try { const g = Drive.Files.get(f.getId(), { fields: 'contentRestrictions' }), cr = (g && g.contentRestrictions) || []; if (!cr.some(c => c && c.readOnly)) ohne++; } catch (y) { unklar = true; } }
      if (unklar) warnungen.push(t[0] + ': Schreibsperre nicht prüfbar');
      else if (ohne) warnungen.push(t[0] + ': ' + ohne + ' Datei(en) ohne Schreibsperre');
    }
  } else hinweise.push('kein Merker der neuesten Sicherung (erste Sicherung steht noch aus)');
  return aus(tage.filter(x => x.m).length, ng);
}
// Neueste FERTIGE Tagessicherung (laut Merker „manifest:letzt“) für die OneDrive-Kopie der Windows-Automatik (nur Lesen), mit Referenz-SHA-256 des Manifests.
function sicherungHolen() {
  const basis = ordner([SICHERUNGEN], false); if (!basis) return { keine: true };
  const letzt = PropertiesService.getScriptProperties().getProperty('manifest:letzt'); if (!letzt) return { keine: true };
  const t = letzt.split('|'), x = tagOrdner(basis).find(y => y.f.getName() === t[0]); if (!x) return { keine: true, fehlt: t[0] };
  const dateien = [], it = x.f.getFiles();
  while (it.hasNext()) { const f = it.next(); if (lebt(f)) dateien.push({ name: f.getName(), b64: Utilities.base64Encode(f.getBlob().getBytes()) }); }
  return { ordner: x.f.getName(), manifestSha: t[1], dateien: dateien };
}

// ---------- Aufräumen (ab v24, M-A07) ----------
// Löscht NUR Skript-Eigenschaften, die ausschließlich eine Tagessperre sind (zaehl:*:Datum, freitag:, dringend:, kal:, fehlwarn:) und älter
// als 60 Tage. Nie: typ:*, v:*, sich:*, DATEV, Ignorier-/Privat-Regeln, Einstellungen, Lebenszeichen, Manifest-Merker.
function sperrenAufraeumen() {
  const P = PropertiesService.getScriptProperties(), alle = P.getProperties(), grenze = tagPlus(heute(), -SPERREN_TAGE);
  let n = 0;
  Object.keys(alle).forEach(k => { const m = SPERRE_RE.exec(k); if (m && m[1] < grenze) { P.deleteProperty(k); n++; } });
  return n;
}
