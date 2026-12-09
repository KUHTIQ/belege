/* Testhilfe: führt den echten Server-Code (server/server.gs) im Browser aus – mit nachgebildeten
   Google-Diensten (Drive, Gmail, Eigenschaften). Nur für tests/korrektur.py, wird von der App nie geladen.
   GsAttrappe.starten(code) ersetzt fetch() für script.google.com. Jeder Aufruf lädt den Code neu
   (wie bei Apps Script: Merker wie REG_MERK gelten nur je Aufruf). */
(function () {
  const ST = { dateien: {}, ordner: new Set(['']), props: {}, threads: {}, msgThread: {}, labels: new Set(), pdfText: {}, nr: 0, aufrufe: [], mails: [], aliases: ['vertrieb@kuhtiq.de', 'operator@kuhtiq.de'], cache: {}, suche: [], suchen: [], threadMsgs: {} };
  const neueId = () => 'f' + (++ST.nr);
  const kind = (pfad, n) => (pfad ? pfad + '/' : '') + n;
  const it = l => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const enc = s => new TextEncoder().encode(s);
  function blob(daten, typ, name) {
    const bytes = typeof daten === 'string' ? enc(daten) : (daten || new Uint8Array());
    const b = { _bytes: bytes, _typ: typ || 'application/octet-stream', _name: name || '' };
    b.getDataAsString = () => new TextDecoder().decode(b._bytes); b.getBytes = () => Array.from(b._bytes);
    b.getContentType = () => b._typ; b.getName = () => b._name; b.setName = n => { b._name = n; return b; }; b.copyBlob = () => blob(b._bytes, b._typ, b._name);
    b.getAs = () => b; return b;
  }
  function datei(id) {
    const d = ST.dateien[id]; if (!d) throw new Error('Datei fehlt: ' + id);
    return { getId: () => id, getName: () => d.name, setName: n => { d.name = n; }, getMimeType: () => d.typ, moveTo: o => { d.ordner = o._pfad; }, setTrashed: () => { d.ordner = '#papierkorb'; }, setContent: t => { d.bytes = enc(t); }, getBlob: () => blob(d.bytes, d.typ, d.name), getParents: () => it([ordner(d.ordner)]), makeCopy: (n, o) => { const id2 = neueId(); ST.dateien[id2] = { name: n, typ: d.typ, bytes: d.bytes, ordner: o._pfad }; return datei(id2); } };
  }
  function ordner(pfad) {
    return {
      _pfad: pfad, getId: () => 'o:' + pfad,
      getFoldersByName: n => it(ST.ordner.has(kind(pfad, n)) ? [ordner(kind(pfad, n))] : []),
      createFolder: n => { ST.ordner.add(kind(pfad, n)); return ordner(kind(pfad, n)); },
      getFilesByName: n => it(Object.keys(ST.dateien).filter(id => ST.dateien[id].ordner === pfad && ST.dateien[id].name === n).map(datei)),
      getFiles: () => it(Object.keys(ST.dateien).filter(id => ST.dateien[id].ordner === pfad).map(datei)),
      createFile: (b, inhalt, typ) => { if (typeof b === 'string') b = blob(inhalt, typ, b); const id = neueId(); ST.dateien[id] = { name: b.getName(), typ: b.getContentType(), bytes: b._bytes, ordner: pfad }; return datei(id); }
    };
  }
  function thread(id) {
    const t = ST.threads[id] || (ST.threads[id] = { labels: new Set(), archiviert: false, gelesen: false, gelesenMsg: new Set() });
    return { getId: () => id, addLabel: l => t.labels.add(l.name), removeLabel: l => t.labels.delete(l.name), moveToArchive: () => { t.archiviert = true; }, moveToInbox: () => { t.archiviert = false; }, markRead: () => { t.gelesen = true; }, getLabels: () => [...t.labels].map(lbl), isInInbox: () => !t.archiviert, getMessages: () => { if (ST.abbruchThread === id) throw new Error('harter Abbruch (Test)'); return (ST.threadMsgs[id] || []).map(nachricht); } };
  }
  // Test-Mail: { id, datum, von, an, cc, betreff, text, anhaenge: [{ typ, name, groesse, inhalt }] }
  function nachricht(n) {
    return { getId: () => n.id, getDate: () => new Date(n.datum || '2026-12-01T10:00:00'), getFrom: () => n.von || '', getTo: () => n.an || '', getCc: () => n.cc || '', getSubject: () => n.betreff || '', getPlainBody: () => n.text || '', getBody: () => n.text || '',
      getThread: () => thread(ST.msgThread[n.id]), markRead: () => { ST.threads[ST.msgThread[n.id]].gelesenMsg.add(n.id); },
      getAttachments: () => (n.anhaenge || []).map(a => ({ getContentType: () => a.typ, getName: () => a.name, getSize: () => a.groesse || 50000, copyBlob: () => blob(a.inhalt || '%PDF-1.4 ' + n.id + a.name, a.typ, a.name) })) };
  }
  const lbl = n => ({ name: n, getName: () => n });
  const zwei = n => String(n).padStart(2, '0');
  const google = {
    DriveApp: { getRootFolder: () => ordner(''), getFileById: datei },
    Drive: { Files: { create: () => { throw new Error('keine Texterkennung im Test'); } } },
    GmailApp: { getMessageById: m => ({ getThread: () => thread(ST.msgThread[m] || 't-' + m), markRead: () => { thread(ST.msgThread[m] || 't-' + m); ST.threads[ST.msgThread[m] || 't-' + m].gelesenMsg.add(m); }, getSubject: () => '', getPlainBody: () => '' }), getUserLabelByName: n => ST.labels.has(n) ? lbl(n) : null, createLabel: n => { ST.labels.add(n); return lbl(n); }, search: (q, s, n) => { ST.suchen.push(q); return ST.suche.slice(s || 0, (s || 0) + (n || 500)).map(thread); }, getAliases: () => ST.aliases.slice(), sendEmail: (an, betreff, text, o) => { if (ST.beiMail) ST.beiMail(ST.mails.length); ST.mails.push({ an, betreff, text, o: o || {} }); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in ST.props ? ST.props[k] : null), setProperty: (k, v) => { ST.props[k] = String(v); }, getProperties: () => ({ ...ST.props }) }) },
    LockService: { getScriptLock: () => ({ waitLock: () => { }, tryLock: () => { ST.sperreVersuche = (ST.sperreVersuche || 0) + 1; return !ST.sperreBelegt; }, releaseLock: () => { } }) }, // ST.sperreBelegt = true: ein anderer Lauf hält die Sperre (Paket A)
    CacheService: { getScriptCache: () => ({ get: k => (k in ST.cache ? ST.cache[k] : null), put: (k, v) => { ST.cache[k] = String(v); } }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'test@example.org' }) },
    ScriptApp: { getProjectTriggers: () => [{ getHandlerFunction: () => 'sammeln' }, { getHandlerFunction: () => 'taeglich' }] },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ _t: t, setMimeType() { return this; } }) },
    Utilities: {
      formatDate: (d, tz, f) => f === 'u' ? (ST.wochentag || String(d.getDay() || 7)) : f === 'w' ? String(Math.ceil((((d - new Date(d.getFullYear(), 0, 1)) / 864e5) + 1) / 7)) : f.replace('yyyy', d.getFullYear()).replace('MM', zwei(d.getMonth() + 1)).replace('dd', zwei(d.getDate())).replace('HH', zwei(d.getHours())).replace('mm', zwei(d.getMinutes())).replace('ss', zwei(d.getSeconds())),
      newBlob: blob, getUuid: () => crypto.randomUUID(), base64Decode: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)),
      base64Encode: a => btoa(String.fromCharCode(...a)), computeDigest: (alg, bytes) => { const h = new Array(16).fill(7); bytes.forEach((b, i) => { h[i % 16] = (h[i % 16] * 31 + b + i) & 255; }); return h; }, DigestAlgorithm: { MD5: 'md5' }
    },
    DocumentApp: {}
  };
  const namen = Object.keys(google);
  let CODE = '';
  // Testanteile: OCR-Text kommt aus ST.pdfText (statt Google-Texterkennung)
  const ZUSATZ = '\nfunction pdfText(id) { return (__ST.pdfText[id] || ""); }\nfunction laufzeit() { return __ST.laufzeit ? __ST.laufzeit() : 0; }\nreturn { doPost: doPost, gmailNachholen: gmailNachholen, sammelnIntern: sammelnIntern, privatAufraeumen: privatAufraeumen, freitagsRoutine: freitagsRoutine };';
  const laden = () => new Function(...namen, '__ST', CODE + ZUSATZ)(...namen.map(n => google[n]), ST);
  function aufruf(body) {
    const s = laden();
    return JSON.parse(s.doPost({ postData: { contents: body } })._t);
  }
  const echt = window.fetch.bind(window);
  window.GsAttrappe = {
    ST,
    starten(code, schluessel) {
      CODE = code.replace('__KEY__', schluessel);
      window.fetch = async (url, opt) => {
        if (!String(url).startsWith('https://script.google.com/')) return echt(url, opt);
        const r = JSON.parse(opt.body); ST.aufrufe.push(r);
        const j = aufruf(opt.body);
        return { ok: true, json: async () => JSON.parse(JSON.stringify(j)) };
      };
    },
    // Eingangsbeleg anlegen, wie ihn sammelnIntern() ablegen würde (Datei in „1 Zu prüfen“, Mail-Thread mit Label).
    beleg(e, inhalt) {
      const id = neueId(), name = e.dateiname || (e.datum + ' ' + e.lieferant + ' - Rechnung.pdf');
      ST.ordner.add('KUHTIQ Belege'); ST.ordner.add('KUHTIQ Belege/Eingangsbelege'); ST.ordner.add('KUHTIQ Belege/Eingangsbelege/1 Zu prüfen');
      ST.dateien[id] = { name, typ: 'application/pdf', bytes: enc('%PDF-1.4 ' + (inhalt || e.id)), ordner: 'KUHTIQ Belege/Eingangsbelege/1 Zu prüfen' };
      if (e.msg) { ST.msgThread[e.msg] = e.thread; thread(e.thread).addLabel(lbl('KUHTIQ Belege/Zu prüfen')); ST.labels.add('KUHTIQ Belege/Zu prüfen'); }
      const voll = Object.assign({ von: 'Lieferant <rechnung@lieferant.example>', betreff: 'Rechnung', postfach: 'invoice@kuhtiq.de', datei: id, dateiname: name, md5: id, waehrung: 'EUR', rnr: '', art: 'rechnung', bezug: '', status: 'neu', typ: '', nr: '', notiz: '', erfasst: new Date().toISOString() }, e);
      if (inhalt) ST.pdfText[id] = inhalt;
      const pfad = 'KUHTIQ Belege/Eingangsbelege', reg = Object.keys(ST.dateien).find(k => ST.dateien[k].ordner === pfad && ST.dateien[k].name === 'register.json');
      const liste = reg ? JSON.parse(new TextDecoder().decode(ST.dateien[reg].bytes)) : [];
      liste.push(voll);
      if (reg) ST.dateien[reg].bytes = enc(JSON.stringify(liste)); else ST.dateien[neueId()] = { name: 'register.json', typ: 'application/json', bytes: enc(JSON.stringify(liste)), ordner: pfad };
      return voll;
    },
    register() { const k = Object.keys(ST.dateien).find(x => ST.dateien[x].ordner === 'KUHTIQ Belege/Eingangsbelege' && ST.dateien[x].name === 'register.json'); return k ? JSON.parse(new TextDecoder().decode(ST.dateien[k].bytes)) : []; },
    ordnerVon(id) { const e = this.register().find(x => x.id === id); return e ? ST.dateien[e.datei].ordner.replace('KUHTIQ Belege/Eingangsbelege/', '') : null; },
    labels(threadId) { return [...((ST.threads[threadId] || {}).labels || [])].sort(); },
    archiviert(threadId) { return !!(ST.threads[threadId] || {}).archiviert; },
    gelesen(threadId) { return !!(ST.threads[threadId] || {}).gelesen; },
    gelesenMsg(threadId, m) { const t = ST.threads[threadId]; return !!(t && (t.gelesen || t.gelesenMsg.has(m))); },
    nachholen() { return laden().gmailNachholen(15); },
    // Mail-Verlauf für GmailApp.search() bereitstellen (die Suche liefert im Test alle; der Server muss selbst filtern)
    mail(threadId, msgs, labels) { ST.suche.push(threadId); ST.threadMsgs[threadId] = msgs; thread(threadId); msgs.forEach(m => { ST.msgThread[m.id] = threadId; }); (labels || []).forEach(l => { ST.labels.add(l); ST.threads[threadId].labels.add(l); }); },
    sammeln() { return laden().sammelnIntern(false); },
    privat() { return laden().privatAufraeumen(30); },
    // Freitagsroutine auslösen (ST.wochentag = '5' simuliert Freitag)
    freitag() { const alt = ST.wochentag; ST.wochentag = '5'; try { return laden().freitagsRoutine(); } finally { ST.wochentag = alt; } }
  };
})();
