/* KUHTIQ Operator – Reiter „Kontoabgleich“ (Sparkasse-/Amex-CSV). Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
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
  const ab = kaStichtag(), belege = (EIN.liste || []).filter(e => e.status !== 'aussortiert' && e.status !== 'eigen' && istBeleg(e)), gesehen = {};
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
// Ab 1.29.3: Zeitraum jeder eingelesenen Datei merken (Konto, erste und letzte Buchung, Anzahl – keine Beträge, kein Dateiname),
// damit man beim nächsten Export weiß, ab welchem Datum. Wird mit den App-Daten zwischen Handy und PC abgeglichen.
const KA_ZEIT_MAX = 60;
const kaZeitraeume = () => Array.isArray(S().kaZeitraeume) ? S().kaZeitraeume : [];
const kaTagPlus = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
function kaZeitraumMerken(buchungen) {
  const je = {};
  buchungen.forEach(b => { const k = je[b.konto] ||= { konto: b.konto, von: b.datum, bis: b.datum, anzahl: 0 }; if (b.datum < k.von) k.von = b.datum; if (b.datum > k.bis) k.bis = b.datum; k.anzahl++; });
  KA.zeitraum = Object.values(je).map(k => {
    // Lücke zum bisher letzten Stand dieses Kontos?
    const letzte = kaZeitraeume().filter(x => x.konto === k.konto).reduce((m, x) => (!m || x.bis > m.bis ? x : m), null);
    return { ...k, eingelesen: today(), luecke: letzte && k.von > kaTagPlus(letzte.bis, 1) ? { von: kaTagPlus(letzte.bis, 1), bis: kaTagPlus(k.von, -1) } : null };
  });
  const alt = kaZeitraeume().filter(x => !KA.zeitraum.some(k => k.konto === x.konto && k.von === x.von && k.bis === x.bis));
  S().kaZeitraeume = [...KA.zeitraum.map(({ luecke, ...k }) => k), ...alt].sort((a, b) => b.bis.localeCompare(a.bis) || a.konto.localeCompare(b.konto)).slice(0, KA_ZEIT_MAX);
  save();
}
// Übersicht: je Konto der bisher abgedeckte Zeitraum und ab wann der nächste Export beginnen sollte.
// Ab 1.29.4: steht oben und erscheint auch leer (frühere Einlesungen vor 1.29.3 wurden nicht mitgeschrieben);
// dazu je Konto die letzte Buchung ohne Beleg aus „Fehlende Belege“ als Orientierung.
function kaLetzteOhneBeleg() {
  const je = {};
  (HZ.fehlend || []).forEach(p => { if (!p.konto || !p.datum) return; if (!je[p.konto] || p.datum > je[p.konto]) je[p.konto] = p.datum; });
  return je;
}
function kaZeitraumHtml() {
  const l = kaZeitraeume(), ohne = kaLetzteOhneBeleg();
  const ohneHtml = Object.keys(ohne).length ? `<p class="small muted">Zur Orientierung – letzte Buchung ohne Beleg je Konto (aus „Fehlende Belege“): ${Object.keys(ohne).sort().map(k => `${esc(k)} <b>${dde(ohne[k])}</b>`).join(' · ')}</p>` : '';
  if (!l.length) return `<h2>Bisher eingelesen</h2><div class="empty" style="text-align:left">Noch keine Einlesung gespeichert. Ab jetzt merkt sich die App bei jeder CSV, von wann bis wann sie reicht und ab welchem Datum du das nächste Mal exportieren musst. (Frühere Einlesungen wurden noch nicht mitgeschrieben.)</div>${ohneHtml}`;
  const konten = [...new Set(l.map(x => x.konto))].sort();
  const stand = konten.map(k => { const xs = l.filter(x => x.konto === k); const bis = xs.reduce((m, x) => x.bis > m ? x.bis : m, ''), von = xs.reduce((m, x) => !m || x.von < m ? x.von : m, ''); return { k, von, bis }; });
  return `<h2>Bisher eingelesen</h2>
  <div class="grid g2">${stand.map(x => `<div class="card"><b>${esc(x.k)}</b><div class="small">abgeglichen bis <b>${dde(x.bis)}</b></div><div class="small muted">Nächster Export: <b>ab ${dde(kaTagPlus(x.bis, 1))}</b></div></div>`).join('')}</div>
  <details style="margin-top:8px"><summary class="small">Alle eingelesenen Dateien (${l.length})</summary><table class="list"><thead><tr><th>Konto</th><th>Zeitraum</th><th class="r">Buchungen</th><th class="hide-m">eingelesen am</th></tr></thead><tbody>${l.map(x => `<tr><td>${esc(x.konto)}</td><td class="mono">${dde(x.von)} – ${dde(x.bis)}</td><td class="r mono">${esc(String(x.anzahl))}</td><td class="hide-m mono">${dde(x.eingelesen)}</td></tr>`).join('')}</tbody></table></details>${ohneHtml}`;
}
const kaPosten = z => ({ id: z.id, datum: z.datum, konto: z.konto, text: z.text, betrag: Math.round(z.betrag * 100) / 100, typ: '', hinweis: 'aus Kontoabgleich' + (z.art ? ' · ' + z.art : ''), quelle: 'kontoabgleich' });

async function kaDatei(file) {
  if (KA.laeuft) return; KA.laeuft = true; KA.fehler = ''; KA.zeitraum = null; KA.datei = file.name; KA.neu = 0;
  try {
    const buf = await file.arrayBuffer(); let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
    const buchungen = kaLesen(text);
    for (let i = 0; i < 60 && (HZ.laden || EIN.laden); i++) await hzWarte(500);
    if (!HZ.fehlend) await hzFehlendLaden();
    if (!EIN.liste) await einLaden();
    if (!HZ.fehlend || !EIN.liste) throw new Error('Belege konnten nicht geladen werden – bitte Internet prüfen und erneut versuchen.');
    KA.zeilen = kaPruefen(buchungen);
    kaZeitraumMerken(buchungen);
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
  ${kaZeitraumHtml()}
  <label class="dropzone" id="kadrop"><input type="file" accept=".csv,text/csv" data-act="ka-datei" hidden>
    <b>${KA.laeuft ? 'Wird geprüft …' : 'CSV-Datei hierher ziehen oder hier tippen'}</b><br><span class="small muted">Sparkasse: Umsätze › Export › „CSV-CAMT V2“ · Amex: Umsätze › Herunterladen › CSV</span></label>
  <div class="bar"><label class="small">Buchungen ab&nbsp;<input type="date" value="${esc(kaStichtag())}" data-act="ka-stichtag" style="width:auto"></label><span class="grow"></span>${KA.datei ? `<span class="small muted">${esc(KA.datei)}</span>` : ''}</div>
  ${KA.fehler ? `<div class="banner err">${esc(KA.fehler)}</div>` : ''}
  ${KA.zeitraum && KA.zeilen ? KA.zeitraum.map(k => `<div class="banner"><span><b>${esc(k.konto)}: Buchungen vom ${dde(k.von)} bis ${dde(k.bis)}</b> (${k.anzahl} Buchungen) eingelesen. Nächstes Mal ab <b>${dde(kaTagPlus(k.bis, 1))}</b> exportieren.${k.von < kaStichtag() ? ` Berücksichtigt ab ${dde(kaStichtag())} (Einstellung „Buchungen ab“).` : ''}</span></div>${k.luecke ? `<div class="banner warn"><span><b>Lücke:</b> Für ${esc(k.konto)} fehlen die Buchungen vom ${dde(k.luecke.von)} bis ${dde(k.luecke.bis)} – diesen Zeitraum bitte noch exportieren und einlesen.</span></div>` : ''}`).join('') : ''}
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
