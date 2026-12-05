// KUHTIQ Belege – Server für Abgleich Handy <-> PC, Mailversand und Eingangsbelege.
// Läuft in Ihrem Google-Konto. Bitte nicht weitergeben: enthält Ihren Zugangsschlüssel.
const SCHLUESSEL = '__KEY__';
const ORDNER = 'KUHTIQ Belege';
const DOMAIN = 'kuhtiq.de';
const POSTFAECHER = ['invoice', 'office', 'vertrieb', 'einkauf'];
const APP = 'https://kuhtiq.github.io/belege/#/eingang';
const EIN = ['Eingangsbelege'];
const ST = { neu: '1 Zu prüfen', geprueft: '2 Bereit für DATEV', hochgeladen: '3 Hochgeladen', aussortiert: '0 Aussortiert', eigen: '5 Selbst ablegen', info: '4 Info & Korrespondenz' };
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
    if (r.cmd === 'ping') return aus({ ok: true, konto: Session.getEffectiveUser().getEmail(), version: 12 });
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
    if (r.cmd === 'eingangSetzen') { const e2 = setzen(r); return aus({ ok: true, eintrag: e2, liste: vorschlaege(register()), fehlend: r.posten || r.postenGeaendert ? fehlendListe() : undefined }); }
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
let REG_MERK = null; // Register einmal je Aufruf lesen
function register() { if (REG_MERK) return JSON.parse(JSON.stringify(REG_MERK)); const f = datei([...EIN, 'register.json']); REG_MERK = f ? JSON.parse(f.getBlob().getDataAsString('UTF-8')) : []; return JSON.parse(JSON.stringify(REG_MERK)); }
function registerSpeichern(l) { const t = JSON.stringify(l); schreiben([...EIN, 'register.json'], Utilities.newBlob(t, 'application/json', 'register.json'), t); REG_MERK = JSON.parse(t); }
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
  else if (status === 'eigen') f.moveTo(ordner([...EIN, ST.eigen], true));
  else if (status === 'neu') f.moveTo(ordner([...EIN, ST.neu], true));
  e2.status = status; e2.dateiname = f.getName(); e2.geaendert = new Date().toISOString();
  if (status !== 'hochgeladen') e2.hochgeladenAm = '';
  // Fehlender Posten (ab v12): zurück zu „Zu prüfen“, Aussortieren, Selbst ablegen oder Art ohne Beleg lösen die Verbindung und öffnen den Posten wieder.
  const keinBeleg = ['neu', 'aussortiert', 'eigen'].indexOf(status) >= 0 || BELEGARTEN.indexOf(e2.art || 'rechnung') < 0;
  const neuP = keinBeleg ? '' : (r.posten !== undefined ? r.posten : e2.posten || ''), altP = e2.posten || '';
  e2.posten = neuP;
  registerSpeichern(liste);
  if (altP && altP !== neuP) { fehlendAendern({ setzen: { id: altP, status: 'offen', belegId: '', erledigtAm: '' } }); r.postenGeaendert = true; }
  if (neuP && neuP !== altP) { fehlendAendern({ setzen: { id: neuP, status: 'erledigt', belegId: e2.id, erledigtAm: heute() } }); r.postenGeaendert = true; }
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
  // Rang: Endbetrag schlägt Gesamt schlägt Summe/Betrag; Zwischensumme, Netto, Steuer zählen nie (sonst wurde z. B. der Nettobetrag übernommen).
  const re = /([a-zäöüß]*)\s?(offener betrag|gesamtbetrag|rechnungsbetrag|gesamtsumme|endbetrag|zu zahlen|amount paid|amount due|total|summe|gesamt|betrag)[^0-9\n€$]{0,25}(€|EUR|USD|US\$|\$)?\s*(-?[0-9]{1,3}(?:[.,\s'][0-9]{3})*[.,][0-9]{2})\s*(€|EUR|USD|\$)?/gi;
  const rang = w => /offener betrag|rechnungsbetrag|gesamtbetrag|endbetrag|zu zahlen|amount due|amount paid/i.test(w) ? 3 : /gesamtsumme|total|gesamt/i.test(w) ? 2 : 1;
  let m, best = null;
  while ((m = re.exec(t))) {
    const vorn = (m[1] + m[2]).toLowerCase(), rest = m[0].toLowerCase();
    if (/zwischen|netto|steuer|mwst|ust|vat|tax|subtotal|bezahlt/.test(vorn) || /netto|steuer|mwst|exkl|zzgl/.test(rest)) continue;
    const zahl = zahlLesen(m[4]), r = rang(m[2]);
    if (zahl > 0 && (!best || r >= best.rang)) best = { betrag: zahl, waehrung: /USD|\$/.test((m[3] || '') + (m[5] || '')) ? 'USD' : 'EUR', rang: r };
  }
  return best ? { betrag: best.betrag, waehrung: best.waehrung } : { betrag: null, waehrung: 'EUR' };
}
function zahlLesen(s) { s = s.replace(/[\s']/g, ''); if (/,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); return Math.round(parseFloat(s) * 100) / 100; }
function sauber(s) { return String(s).replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(); }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function lbl(n) { return GmailApp.getUserLabelByName(n) || GmailApp.createLabel(n); }
// Erledigte Belege: Mail aus dem Posteingang nehmen (archivieren) und unter „KUHTIQ Belege/Erledigt“ ablegen – nichts wird gelöscht.
function mailAblegen(e2, liste) {
  const th = GmailApp.getMessageById(e2.msg).getThread();
  const offen = liste.some(x => x.thread === th.getId() && x.status === 'neu');
  if (offen) { th.addLabel(lbl('KUHTIQ Belege/Zu prüfen')); const erl = GmailApp.getUserLabelByName('KUHTIQ Belege/Erledigt'); if (erl) th.removeLabel(erl); th.moveToInbox(); return; }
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
  const d = l.find(x => x !== e2 && x.status !== 'aussortiert' && x.status !== 'eigen' && x.rnr && x.rnr.toLowerCase() === e2.rnr.toLowerCase() && (!x.betrag || !e2.betrag || Math.abs(x.betrag - e2.betrag) < 0.01));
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
