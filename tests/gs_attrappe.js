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
    return { getId: () => id, getName: () => d.name, isTrashed: () => d.ordner === '#papierkorb', setName: n => { d.name = n; }, getMimeType: () => d.typ, moveTo: o => { d.ordner = o._pfad; }, setTrashed: () => { d.ordner = '#papierkorb'; }, setContent: t => { d.bytes = enc(t); }, getBlob: () => blob(d.bytes, d.typ, d.name), getParents: () => it([ordner(d.ordner)]), makeCopy: (n, o) => { const id2 = neueId(); ST.dateien[id2] = { name: n, typ: d.typ, bytes: d.bytes, ordner: o._pfad }; return datei(id2); } };
  }
  function ordner(pfad) {
    return {
      get _pfad() { return pfad; }, getId: () => 'o:' + pfad,
      getFoldersByName: n => it(ST.ordner.has(kind(pfad, n)) ? [ordner(kind(pfad, n))] : []),
      createFolder: n => { ST.ordner.add(kind(pfad, n)); return ordner(kind(pfad, n)); },
      getFilesByName: n => it(Object.keys(ST.dateien).filter(id => ST.dateien[id].ordner === pfad && ST.dateien[id].name === n).map(datei)),
      getFiles: () => it(Object.keys(ST.dateien).filter(id => ST.dateien[id].ordner === pfad).map(datei)),
      getName: () => pfad.split('/').pop(), // ab v24
      isTrashed: () => !ST.ordner.has(pfad), // Korrektur 19.12.: Papierkorb-Ordner zählen nicht
      setName: n => { const neu = kind(pfad.split('/').slice(0, -1).join('/'), n); [...ST.ordner].filter(o => o === pfad || o.startsWith(pfad + '/')).forEach(o => { ST.ordner.delete(o); ST.ordner.add(neu + o.slice(pfad.length)); }); Object.values(ST.dateien).forEach(d => { if (d.ordner === pfad || d.ordner.startsWith(pfad + '/')) d.ordner = neu + d.ordner.slice(pfad.length); }); pfad = neu; },
      getFolders: () => it([...ST.ordner].filter(o => o.startsWith(pfad + '/') && !o.slice(pfad.length + 1).includes('/')).map(ordner)),
      setTrashed: () => { [...ST.ordner].filter(o => o === pfad || o.startsWith(pfad + '/')).forEach(o => ST.ordner.delete(o)); Object.values(ST.dateien).forEach(d => { if (d.ordner === pfad || d.ordner.startsWith(pfad + '/')) d.ordner = '#papierkorb'; }); },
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
  // echtes SHA-256 (synchron) für Manifest-Tests ab v24 – gleiche Werte wie Windows Get-FileHash
  function sha256Bytes(bytes) {
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const b = Array.from(bytes, x => x & 255), l = b.length * 8; b.push(0x80); while (b.length % 64 !== 56) b.push(0);
    for (let i = 7; i >= 0; i--) b.push(i > 3 ? 0 : (l >>> (i * 8)) & 255);
    const r = (x, n) => (x >>> n) | (x << (32 - n)), w = new Array(64);
    for (let o = 0; o < b.length; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = (b[o + 4 * i] << 24) | (b[o + 4 * i + 1] << 16) | (b[o + 4 * i + 2] << 8) | b[o + 4 * i + 3];
      for (let i = 16; i < 64; i++) { const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
      let [a, bb, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) { const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0; h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0; }
      [a, bb, c, d, e, f, g, h].forEach((x, i) => { H[i] = (H[i] + x) | 0; });
    }
    const out = []; H.forEach(x => { for (let i = 3; i >= 0; i--) { const v = (x >>> (i * 8)) & 255; out.push(v > 127 ? v - 256 : v); } }); return out;
  }
  const zwei = n => String(n).padStart(2, '0');
  const google = {
    DriveApp: { getRootFolder: () => ordner(''), getFileById: datei },
    Drive: { Files: { create: () => { throw new Error('keine Texterkennung im Test'); }, update: (meta, id) => { if (ST.ohneDriveDienst) throw new Error('Drive-Dienst aus (Test)'); (ST.gesperrt ||= {})[id] = meta; return {}; }, get: (id) => { if (ST.ohneDriveDienst) throw new Error('Drive-Dienst aus (Test)'); const g = (ST.gesperrt || {})[id]; return { contentRestrictions: g ? g.contentRestrictions : [] }; } } },
    GmailApp: { getMessageById: m => ({ getThread: () => thread(ST.msgThread[m] || 't-' + m), markRead: () => { thread(ST.msgThread[m] || 't-' + m); ST.threads[ST.msgThread[m] || 't-' + m].gelesenMsg.add(m); }, getSubject: () => '', getPlainBody: () => '' }), getUserLabelByName: n => ST.labels.has(n) ? lbl(n) : null, createLabel: n => { ST.labels.add(n); return lbl(n); }, search: (q, s, n) => { ST.suchen.push(q); return ST.suche.slice(s || 0, (s || 0) + (n || 500)).map(thread); }, getAliases: () => ST.aliases.slice(), sendEmail: (an, betreff, text, o) => { if (ST.beiMail) ST.beiMail(ST.mails.length); ST.mails.push({ an, betreff, text, o: o || {} }); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in ST.props ? ST.props[k] : null), setProperty: (k, v) => { ST.props[k] = String(v); }, deleteProperty: k => { delete ST.props[k]; }, getProperties: () => ({ ...ST.props }) }) },
    LockService: { getScriptLock: () => ({ waitLock: () => { }, tryLock: () => { ST.sperreVersuche = (ST.sperreVersuche || 0) + 1; if (ST.beiSperre) { const h = ST.beiSperre; ST.beiSperre = null; h(); } return !ST.sperreBelegt; }, releaseLock: () => { } }) }, // ST.sperreBelegt = true: ein anderer Lauf hält die Sperre (Paket A)
    CacheService: { getScriptCache: () => ({ get: k => (k in ST.cache ? ST.cache[k] : null), put: (k, v) => { ST.cache[k] = String(v); } }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'test@example.org' }) },
    ScriptApp: { getProjectTriggers: () => [{ getHandlerFunction: () => 'sammeln' }, { getHandlerFunction: () => 'taeglich' }] },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ _t: t, setMimeType() { return this; } }) },
    Utilities: {
      formatDate: (d, tz, f) => f === 'u' ? (ST.wochentag || String(d.getDay() || 7)) : f === 'w' ? String(Math.ceil((((d - new Date(d.getFullYear(), 0, 1)) / 864e5) + 1) / 7)) : f.replace('yyyy', d.getFullYear()).replace('MM', zwei(d.getMonth() + 1)).replace('dd', zwei(d.getDate())).replace('HH', zwei(d.getHours())).replace('mm', zwei(d.getMinutes())).replace('ss', zwei(d.getSeconds())),
      newBlob: blob, getUuid: () => crypto.randomUUID(), base64Decode: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)),
      base64Encode: a => btoa(String.fromCharCode(...a)), computeDigest: (alg, bytes) => { if (alg === 'sha256') return sha256Bytes(bytes); const h = new Array(16).fill(7); bytes.forEach((b, i) => { h[i % 16] = (h[i % 16] * 31 + b + i) & 255; }); return h; }, DigestAlgorithm: { MD5: 'md5', SHA_256: 'sha256' }
    },
    DocumentApp: {}
  };
  const namen = Object.keys(google);
  let CODE = '';
  // Testanteile: OCR-Text kommt aus ST.pdfText (statt Google-Texterkennung)
  const ZUSATZ = '\nfunction pdfText(id) { return (__ST.pdfText[id] || ""); }\nfunction laufzeit() { return __ST.laufzeit ? __ST.laufzeit() : 0; }\nreturn { doPost: doPost, gmailNachholen: gmailNachholen, sammelnIntern: sammelnIntern, privatAufraeumen: privatAufraeumen, freitagsRoutine: freitagsRoutine, taeglich: taeglich, sammeln: sammeln, sicherungenPruefen: sicherungenPruefen, sperrenAufraeumen: sperrenAufraeumen };';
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
    taeglich() { return laden().taeglich(); },            // 7-Uhr-Lauf inkl. Tagessicherung + Aufräumen (ab v24)
    sammelnLauf() { return laden().sammeln(); },          // 15-Minuten-Auslöser (mit Lebenszeichen, ab v24)
    pruefen(n) { return laden().sicherungenPruefen(n); },
    freitag() { const alt = ST.wochentag; ST.wochentag = '5'; try { return laden().freitagsRoutine(); } finally { ST.wochentag = alt; } }
  };
})();
