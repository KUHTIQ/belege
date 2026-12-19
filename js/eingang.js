/* KUHTIQ Operator – Eingangsbelege, Belege nachreichen, Reiter „Belege“, OneDrive-Spiegel. Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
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
// Dateien der Eingangsbelege einmal laden und merken (Vorschau öffnet dann sofort; Server ist langsam)
const EIN_DATEIEN = new Map();
function einDatei(id) {
  if (!EIN_DATEIEN.has(id)) EIN_DATEIEN.set(id, srv('eingangDatei', { id }).catch(err => { EIN_DATEIEN.delete(id); throw err; }));
  return EIN_DATEIEN.get(id);
}
async function einVorladen() {
  const ids = (EIN.liste || []).filter(e => e.status === 'neu').slice(0, 15).map(e => e.id);
  for (const id of ids) { if (EIN_DATEIEN.has(id)) continue; try { await einDatei(id); } catch { } }
}
// Ab 1.29.2: Zähler für lokale Änderungen. Kommt eine Liste vom Server, die VOR einer Änderung angefragt wurde, wird sie verworfen
// (sonst zeigte die App z. B. kurz den alten Betrag oder einen schon an DATEV gesendeten Beleg wieder unter „Bereit für DATEV“).
let EIN_GEN = 0;
async function einLaden(sammeln) {
  if (!srvOk() || EIN.laden || EIN_OFFEN) return;
  EIN.laden = true; if (location.hash.startsWith('#/eingang')) route();
  try {
    let j, neu = 0;
    for (let v = 0; ; v++) {
      const gen = EIN_GEN;
      j = await srv(sammeln && !v ? 'eingangSammeln' : 'eingang', sammeln && !v && $('#einab')?.value ? { ab: $('#einab').value } : {});
      if (!v) neu = j.neu || 0;
      if (gen === EIN_GEN && !EIN_OFFEN) break;
      // Liste ist älter als eine Änderung in der App: noch speichernd → später nochmal; sonst gleich frisch holen.
      if (EIN_OFFEN || v >= 2) { EIN.laden = false; setTimeout(() => einLaden(), 2000); if (sammeln) toast(neu ? `${neu} neue${neu === 1 ? 'r Beleg' : ' Belege'} eingesammelt.` : 'Keine neuen Belege gefunden.'); return; }
    }
    j.neu = neu;
    EIN.liste = j.liste || []; EIN.ab = j.ab || ''; if (j.ignorieren) EIN.ignorieren = j.ignorieren; if (j.fehlend) HZ.fehlend = j.fehlend; EIN.err = ''; EIN.zeit = Date.now();
    setTimeout(oneDriveSpiegeln, 300); setTimeout(einVorladen, 800);
    if (sammeln) toast(j.neu ? `${j.neu} neue${j.neu === 1 ? 'r Beleg' : ' Belege'} eingesammelt.` : 'Keine neuen Belege gefunden.');
  } catch (e) { EIN.err = /Unbekannter Befehl/.test(e.message) ? 'Der Server muss noch aktualisiert werden (neue Version bereitstellen).' : e.message; if (sammeln) toast(EIN.err, true); }
  EIN.laden = false; einBadge();
  if (location.hash.startsWith('#/eingang') || location.hash.startsWith('#/hinzu') || location.hash.startsWith('#/uebersicht') || !location.hash || location.hash === '#/') { const ae = document.activeElement; if (!(ae && ae.matches && ae.matches('input,textarea,select')) && $('#modal').hidden) route(); }
}
function einBadge() { const n = (EIN.liste || []).filter(e => e.status === 'neu').length; document.querySelectorAll('.badge').forEach(b => { b.textContent = n || ''; b.hidden = !n; }); }
const EIN_LEERBAR = ['aussortiert', 'eigen'];
const einGeleert = () => (S().einGeleert && typeof S().einGeleert === 'object') ? S().einGeleert : {};
function einLeeren(k) {
  if (!EIN_LEERBAR.includes(k)) return;
  const l = (EIN.liste || []).filter(e => e.status === k);
  const t = l.reduce((m, e) => { const z = String(e.geaendert || e.erfasst || ''); return z > m ? z : m; }, new Date().toISOString());
  S().einGeleert = { ...einGeleert(), [k]: t }; EIN.zeigeGeleert = ''; save(); route();
  toast(`Liste geleert (${l.length}). Die Belege bleiben gespeichert – „… geleerte wieder anzeigen“ holt sie zurück in die Ansicht.`);
}
function viewEingang() {
  if (!srvOk()) return `<h1>Eingangsbelege</h1><div class="empty">Dafür muss zuerst der Abgleich eingerichtet sein (Einstellungen › Abgleich Handy ↔ PC).</div>`;
  if (!EIN.liste && !EIN.laden && !EIN.err) setTimeout(() => einLaden(), 0);
  const l = EIN.liste || [], f = EIN.filter;
  const inTab = (e, k) => k === 'alle' || (k === 'neu' && e.status === 'neu') || (k === 'aussortiert' && e.status === 'aussortiert') || (k === 'eigen' && e.status === 'eigen') || (k === 'geprueft' && e.status === 'geprueft' && istBeleg(e)) || (k === 'hochgeladen' && e.status === 'hochgeladen') || (k === 'info' && e.status === 'geprueft' && !istBeleg(e));
  // Ab 1.29.4: „Aussortiert“ und „Selbst ablegen“ lassen sich leeren – nur die Ansicht. Register, Gmail, Ablage, Dublettenschutz und Suche bleiben.
  const qn = norm(EINQ), gl = einGeleert();
  const versteckt = (e, k) => !!gl[k] && EIN_LEERBAR.includes(k) && e.status === k && String(e.geaendert || e.erfasst || '') <= gl[k];
  const sichtbar = (e, k) => inTab(e, k) && (!versteckt(e, k) || !!qn || EIN.zeigeGeleert === k);
  const cnt = k => l.filter(e => inTab(e, k) && !versteckt(e, k)).length;
  const nGeleert = EIN_LEERBAR.includes(f) ? l.filter(e => inTab(e, f) && versteckt(e, f)).length : 0;
  const rows = l.filter(e => sichtbar(e, f) && (!qn || norm([e.lieferant, e.betreff, einRnr(e), e.dateiname, e.notiz, e.typ, fmt(e.betrag), dde(e.datum)].join(' ')).includes(qn))).sort((a, b) => (b.datum + b.erfasst).localeCompare(a.datum + a.erfasst));
  const sum = rows.filter(e => e.waehrung !== 'USD' && istBeleg(e)).reduce((s2, e) => s2 + num(e.betrag), 0);
  const chip = e => e._speichert ? '<span class="chip">speichert …</span>' : (e.dublette && e.status === 'neu' ? '<span class="chip storniert">doppelt?</span> ' : '') + chip0(e);
  const chip0 = e => e.status === 'hochgeladen' ? `<span class="chip abgerechnet">${esc(e.typ)} · bei DATEV</span>${datevChip(e)}` : e.status === 'geprueft' && !istBeleg(e) ? `<span class="chip">${EIN_ARTKURZ[einArt(e)]}</span>` : e.status === 'neu' && !istBeleg(e) ? `<span class="chip offen">prüfen · ${EIN_ARTKURZ[einArt(e)]}?</span>` : e.status === 'geprueft' ? `<span class="chip bezahlt">${esc(e.typ)} ${String(e.nr).padStart(3, '0')}</span>${datevChip(e)}${einArt(e) === 'rechnung' && e.zahlung ? (e.zahlung.status === 'offen' ? ' <span class="chip offen">zu zahlen</span>' : e.zahlung.status === 'automatisch' ? ' <span class="chip">Lastschrift</span>' : ' <span class="chip bezahlt">bezahlt</span>') : ''}` : e.status === 'hochgeladen' ? `<span class="chip abgerechnet">bei DATEV</span>` : e.status === 'aussortiert' ? '<span class="chip storniert">aussortiert</span>' : e.status === 'eigen' ? '<span class="chip">selbst ablegen</span>' : '<span class="chip offen">prüfen</span>';
  return `<div class="bar"><h1 style="margin:0">Eingangsbelege</h1><span class="grow"></span><a class="btn" href="#/hinzu">+ Beleg hinzufügen</a><button class="btn pri" data-act="ein-sammeln" ${EIN.laden ? 'disabled' : ''}>${EIN.laden ? 'Lädt …' : 'Jetzt einsammeln'}</button></div>
  <div class="bar"><input class="search" placeholder="Suchen: Lieferant, Rechnungsnr., Betrag …" value="${esc(EINQ)}" data-f="einq"></div>
  <div class="tabs" style="margin-bottom:14px">${[['neu', 'Zu prüfen'], ['geprueft', 'Bereit für DATEV'], ['hochgeladen', 'Bei DATEV'], ['info', 'Info & Verlauf'], ['eigen', 'Selbst ablegen'], ['aussortiert', 'Aussortiert'], ['alle', 'Alle']].map(([k, t]) => `<a href="#/eingang" data-act="ein-filter" data-f="${k}" class="${f === k ? 'on' : ''}">${t}${k !== 'alle' ? ` (${cnt(k)})` : ''}</a>`).join('')}</div>
  ${EIN.err ? `<div class="banner err">${esc(EIN.err)}</div>` : ''}${FS.ok ? odHinweisHtml() : ''}
  ${EIN.liste && EIN_LEERBAR.includes(f) && (cnt(f) || nGeleert) ? `<div class="bar" style="flex-wrap:wrap;gap:6px">${cnt(f) ? `<button class="btn sm" data-act="ein-leeren" data-f="${f}" title="Blendet die Liste aus. Die Belege bleiben gespeichert (Drive/OneDrive), doppelte werden weiter erkannt, die Suche findet sie.">Liste leeren</button>` : ''}${nGeleert ? `<button class="btn sm" data-act="ein-geleert-zeigen" data-f="${f}">${EIN.zeigeGeleert === f ? `${nGeleert} geleerte wieder ausblenden` : `… ${nGeleert} geleerte wieder anzeigen`}</button>` : ''}<span class="small muted">Leeren blendet nur aus – nichts wird gelöscht.</span></div>` : ''}
  ${!EIN.liste ? `<div class="empty">${EIN.laden ? 'Belege werden geladen …' : 'Noch nichts geladen.'}</div>` : rows.length ? `${f === 'geprueft' ? (datevImEingang(), datevBannerHtml()) : ''}<table class="list ein-liste"><thead><tr>${f === 'geprueft' ? `<th style="width:28px"><input type="checkbox" data-act="ein-alle-haken" title="alle an/aus" aria-label="alle Belege anhaken" ${rows.length && rows.every(e => EINAUSW.has(e.id)) ? 'checked' : ''}></th>` : ''}<th>Datum</th><th>Lieferant</th><th class="hide-m">Betreff</th><th class="hide-m">Postfach</th><th class="r">Betrag</th><th>Status</th></tr></thead><tbody>
  ${rows.map(e => `<tr data-ein="${esc(e.id)}">${f === 'geprueft' ? `<td class="ein-hak" style="width:28px"><input type="checkbox" data-act="ein-ausw" data-id="${esc(e.id)}" ${EINAUSW.has(e.id) ? 'checked' : ''}></td>` : ''}<td class="mono ein-dat">${dde(e.datum)}</td><td class="ein-lief">${esc(e.lieferant)}</td><td class="hide-m small">${esc(e.betreff)}</td><td class="hide-m small muted">${esc(String(e.postfach).split('@')[0])}</td><td class="r mono ein-betrag">${einBetrag(e)}</td><td class="ein-st">${chip(e)}</td></tr>`).join('')}
  </tbody></table><p class="small muted">Summe der angezeigten Belege in Euro: <b>${eur(sum)}</b></p>` : `<div class="empty">${f === 'neu' ? 'Keine neuen Belege – alles geprüft.' : 'Keine Belege in dieser Ansicht.'}</div>`}
  <p class="small muted">Eingesammelt werden Rechnungen an invoice@, office@, vertrieb@ und einkauf@ (an admin@ nur Mails mit Rechnungs-PDF/-XML) seit ${EIN.ab ? dde(EIN.ab) : '–'} – automatisch alle 15 Minuten. Bei neuen Belegen kommt eine Benachrichtigung per Mail. Rechnungen aus Portalen (z. B. Alibaba) einfach an invoice@kuhtiq.de weiterleiten. Belege, die nicht per Mail kamen (Foto, PDF vom PC), im Reiter „Belege“ hinzufügen – doppelte erkennt die App.</p>`;
}
// Ab 1.31.0: jedes Öffnen bekommt eine Nummer. Eine spät eintreffende PDF eines vorher geöffneten Belegs wird verworfen
// (sonst konnte sie im Fenster des neuen Belegs erscheinen und unter dessen Namen abgelegt werden), und das automatische
// Öffnen des nächsten Belegs nach dem Speichern unterbleibt, wenn inzwischen ein anderer Beleg geöffnet wurde.
let EIN_FENSTER = 0;
async function einOeffnen(id) {
  const e = (EIN.liste || []).find(x => x.id === id); if (!e) return;
  const fenster = ++EIN_FENSTER;
  // Vorschlag aus dem letzten Beleg desselben Absenders – nur bei echten Lieferanten-Adressen. Eigene Weiterleitungen (@kuhtiq.de) und Sammel-Absender haben viele Lieferanten.
  const vorOk = m => m && !m.includes('@kuhtiq.') && !/@(gmail|googlemail|outlook|hotmail|gmx|web|t-online|yahoo|icloud)\./.test(m);
  const vor = !e.typ && vorOk(einMail(e)) && (EIN.liste || []).filter(x => x !== e && x.status === 'geprueft' && einMail(x) === einMail(e)).sort((a, b) => String(b.geaendert).localeCompare(String(a.geaendert)))[0];
  const typV = e.typ || (vor && vor.typ) || e.typVorschlag || '', liefV = e.lieferant;
  const typen = [...einTypen(), ...(e.typ && !einTypen().includes(e.typ) ? [e.typ] : [])], opt = typen.map(t => `<option ${t === typV ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const ez = e.zahlung || { status: 'offen', faellig: e.datum ? tagPlusApp(e.datum, 14) : '' };
  // Fehlender Posten (Bank/Amex): beim Prüfen zuordnen oder wieder lösen. Liste nur, wenn geladen.
  if (!HZ.fehlend && !HZ.laden) hzFehlendLaden();
  const postenL = HZ.fehlend ? [...(HZ.fehlend || []).filter(p => p.id === e.posten), ...hzOffen().filter(p => p.id !== e.posten).map(p => ({ ...p, _s: hzPunkte(e, p) })).sort((a, b) => b._s - a._s)] : null;
  // Ab 1.31.1: Blättern in der Liste, die hinter dem Fenster angezeigt wird (gleiche Reihenfolge), ohne zu speichern.
  const listeIds = [...document.querySelectorAll('#app tr[data-ein]')].map(t => t.dataset.ein), pos = listeIds.indexOf(id);
  const blaettern = pos >= 0 && listeIds.length > 1 ? `<button class="btn" data-m="einvor" ${pos > 0 ? '' : 'disabled'} title="Vorheriger Beleg (ohne Speichern)">‹ Vorheriger</button><span class="small muted" id="einpos">${pos + 1} von ${listeIds.length}</span><button class="btn" data-m="einweiter" ${pos < listeIds.length - 1 ? '' : 'disabled'} title="Nächster Beleg (ohne Speichern)">Nächster ›</button>` : '';
  modal(`<div class="bar" style="margin-bottom:8px"><h2 style="margin:0">${esc(e.lieferant)} · ${dde(e.datum)}</h2><span class="grow"></span>${blaettern}<button class="btn" data-m="close">Schließen</button></div>
  <div class="einbox"><div class="einprev" id="einprev"><div class="empty">PDF wird geladen …</div></div>
  <form class="grid" id="einf" style="align-content:start">
    <div class="small muted">${esc(e.betreff)}<br>an ${esc(e.postfach)} · ${esc(e.von)}</div>
    <div><label>Was ist das?</label><select name="art">${Object.entries(EIN_ARTEN).map(([k, t]) => `<option value="${k}" ${k === einArt(e) ? 'selected' : ''}>${t}</option>`).join('')}</select>${e.status === 'neu' && e.art ? '<div class="small muted" style="margin-top:3px">Vorschlag der App – bitte prüfen</div>' : ''}${e.bezug ? (() => { const b = (EIN.liste || []).find(x => x.id === e.bezug); return b ? `<div class="small muted" style="margin-top:3px">Gehört vermutlich zu: ${esc(b.lieferant)} ${esc(einRnr(b))} vom ${dde(b.datum)}</div>` : ''; })() : ''}</div>
    <div id="eintypbox"><label>Belegtyp (für DATEV)</label><select name="typ"><option value="">– bitte wählen –</option>${opt}</select>${vor ? `<div class="small muted" style="margin-top:3px">Vorschlag wie beim letzten Beleg von ${esc(vor.lieferant)}</div>` : !e.typ && e.typVorschlag ? `<div class="small muted" style="margin-top:3px">Vorschlag ${e.typQuelle === 'lieferant' ? 'wie bisher bei diesem Lieferanten' : 'nach Regel'} – bitte prüfen</div>` : ''}<div class="small muted" id="einTypHilfe" style="margin-top:3px"></div></div>
    ${e.dublette ? (() => { const d = (EIN.liste || []).find(x => x.id === e.dublette); return `<div class="banner warn">Möglicherweise doppelt${d ? `: schon vorhanden als ${esc(d.lieferant)} ${esc(einRnr(d))} vom ${dde(d.datum)} (${d.status === 'aussortiert' ? 'aussortiert' : d.status === 'neu' ? 'zu prüfen' : 'abgelegt'})` : ''}. Dann bitte „Aussortieren“.</div>`; })() : ''}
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
      ${ez.quelle === 'automatisch' && e.status === 'neu' ? '<div class="small muted">Zahlungsangaben automatisch aus der Rechnung gelesen – bitte kurz prüfen.</div>' : ''}${!e.zahlung ? '<div class="small muted">Noch nicht aus der Rechnung gelesen (Fälligkeit vorerst +14 Tage). „PDF neu auslesen“ füllt Fälligkeit, IBAN und Skonto.</div>' : ''}
    </fieldset>
    <div id="einmahnhilfe" class="banner warn" hidden><span>Mahnungen erscheinen nicht unter „Zu zahlen“ – dort steht die eigentliche Rechnung. Ist die Rechnung nicht im Eingang und noch zu zahlen, hier „Rechnung / Beleg“ wählen.</span></div>
    ${postenL && postenL.length ? `<div id="einpostenbox"><label>Gehört zu fehlendem Posten (Bank/Amex, optional)</label><select name="posten"><option value="">– keiner –</option>${postenL.map(p => `<option value="${esc(p.id)}" ${p.id === e.posten ? 'selected' : ''}>${dde(p.datum)} · ${esc(p.text)} · ${eur(num(p.betrag))}${p.id === e.posten ? ' (zugeordnet)' : p._s >= 100 ? ' ✓ Betrag passt' : ''}</option>`).join('')}</select><div class="small muted" style="margin-top:3px">Mit Posten gilt die Rechnung als bezahlt (Datum der Buchung).</div></div>` : ''}
    <div><label>Notiz (optional)</label><input name="notiz" value="${esc(e.notiz || '')}"></div>
    <div><label>Zusätzliches Gmail-Label (optional, z. B. „Heidinger“)</label><input name="label" list="einlabels" value="${esc(e.label || einLabelFuer(e))}" placeholder="wird beim Ablegen an die Mail gehängt"><datalist id="einlabels">${[...new Set(Object.values((S().eingang || {}).labels || {}))].map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
    ${e.thread ? `<a class="small" href="https://mail.google.com/mail/u/?authuser=${encodeURIComponent(S().mail.absender || '')}#all/${esc(e.thread)}" target="_blank" rel="noopener">Mail in Gmail öffnen ↗</a>` : ''}
    ${eingeordnet(e) ? `<div class="small muted">Abgelegt als: ${esc(e.dateiname)}${e.status === 'hochgeladen' ? ` · zu DATEV hochgeladen am ${dde(e.hochgeladenAm)} <button type="button" class="btn sm" data-act="ein-hoch-zurueck" data-id="${esc(e.id)}">doch nicht hochgeladen</button>` : ''}</div>` : ''}
  </form></div>
  <div class="actions">${e.status !== 'neu' ? '<button class="btn" data-m="neu" style="margin-right:auto">Zurück zu „Zu prüfen“</button>' : ''}${e.status !== 'eigen' ? '<button class="btn" data-m="eigen" title="Urkunde oder Dokument ohne Bezug zur Buchhaltung – geht nicht zu DATEV, du legst es selbst ab">Kein Beleg – selbst ablegen</button>' : ''}${e.status !== 'aussortiert' ? '<button class="btn danger" data-m="aussortiert">Aussortieren</button>' : ''}<button class="btn pri" data-m="geprueft">${eingeordnet(e) ? 'Änderungen speichern' : 'Geprüft – ablegen'}</button></div>`,
    async act => {
      if (act === 'einvor' || act === 'einweiter') {
        const ziel = listeIds[pos + (act === 'einvor' ? -1 : 1)]; if (!ziel) return false;
        if (JSON.stringify([...new FormData($('#einf'))]) !== formStart && !confirm('Deine Änderungen an diesem Beleg sind noch nicht gespeichert. Trotzdem zum nächsten Beleg wechseln?')) return false;
        einOeffnen(ziel); return false;
      }
      const fd = Object.fromEntries(new FormData($('#einf')));
      const beleg = ['rechnung', 'gutschrift'].includes(fd.art);
      if (act === 'eigen' && !(await einEigenMoeglich())) return false;
      if (act === 'neu' && e.status === 'hochgeladen' && !confirm('Dieser Beleg ist schon bei DATEV hochgeladen. Trotzdem zurück zu „Zu prüfen“?\n\nWenn er dort falsch ist, bitte in DATEV Unternehmen online löschen und nach dem neuen Ablegen wieder hochladen.')) return false;
      if (act === 'geprueft' && beleg && !fd.typ) return toast('Bitte einen Belegtyp wählen.', true);
      const lab = String(fd.label || '').trim();
      if (lab !== einLabelFuer({ lieferant: fd.lieferant || e.lieferant })) { S().eingang = { ...(S().eingang || {}), labels: { ...((S().eingang || {}).labels || {}), [norm(fd.lieferant || e.lieferant)]: lab } }; save(); }
      const betrag = String(fd.betrag).trim() === '' ? null : num(fd.betrag);
      const posten = act === 'geprueft' && beleg && fd.posten ? (HZ.fehlend || []).find(p => p.id === fd.posten) : null;
      const zahlung = fd.art === 'rechnung' && act !== 'eigen' ? zahlAusForm(fd, e) : undefined;
      if (zahlung && posten && posten.id !== e.posten) { zahlung.status = 'bezahlt'; zahlung.bezahltAm = posten.datum; zahlung.bezahltBetrag = Math.abs(num(posten.betrag)); zahlung.konto = /amex/i.test(posten.konto) ? 'Amex' : zahlKonten()[0]; }
      const daten = { id: e.id, status: act === 'geprueft' && e.status === 'hochgeladen' && beleg ? 'hochgeladen' : act, typ: beleg ? fd.typ : e.typ, lieferant: fd.lieferant.trim() || e.lieferant, datum: fd.datum || e.datum, betrag, waehrung: fd.waehrung, notiz: fd.notiz, rnr: fd.rnr.trim(), art: fd.art, label: lab, zahlung, posten: 'posten' in fd ? (posten ? posten.id : '') : undefined };
      // Sofort in der App übernehmen, Server (Drive-Ablage, Gmail-Label) arbeitet im Hintergrund – der Google-Server braucht dafür oft 5–15 Sekunden.
      einSpeichernHintergrund(e, daten, act === 'geprueft' && e.status !== 'hochgeladen' && FS.ok && fenster === EIN_FENSTER ? EIN.blob : null, beleg);
      einBadge(); route();
      const naechster = act !== 'neu' && EIN.filter === 'neu' && EIN.liste.filter(x => x.status === 'neu' && !x._speichert).sort((a, b) => (b.datum + b.erfasst).localeCompare(a.datum + a.erfasst))[0];
      if (naechster) { setTimeout(() => { if (EIN_FENSTER === fenster && $('#modal').hidden) einOeffnen(naechster.id); }, 50); }
      return true;
    }, true);
  const artSel = $('#einf [name=art]'), typBox = $('#eintypbox');
  const artUmschalten = () => { typBox.hidden = !['rechnung', 'gutschrift'].includes(artSel.value); $('#einzahlbox').hidden = artSel.value !== 'rechnung'; $('#einmahnhilfe').hidden = artSel.value !== 'mahnung'; const pb = $('#einpostenbox'); if (pb) pb.hidden = typBox.hidden; };
  artSel.addEventListener('change', artUmschalten); artUmschalten();
  const typSel = $('#einf [name=typ]'), typHilfe = () => { const h = $('#einTypHilfe'); if (h) h.textContent = EIN_TYPEN_HILFE[typSel.value] || ''; };
  typSel.addEventListener('change', typHilfe); typHilfe();
  const formStart = JSON.stringify([...new FormData($('#einf'))]);
  EIN.blob = null;
  try {
    const j = await einDatei(id);
    if (fenster !== EIN_FENSTER) return; // inzwischen anderer Beleg geöffnet
    const bytes = Uint8Array.from(atob(j.b64), c => c.charCodeAt(0)); EIN.blob = new Blob([bytes], { type: sicherTyp(j.typ, e.dateiname) }); j.typ = EIN.blob.type;
    const el = $('#einprev'); if (!el) return;
    if (!(await belegAnsicht(el, EIN.blob, e.dateiname))) { const url = URL.createObjectURL(EIN.blob); el.innerHTML = `<div class="empty">E-Rechnung (XML) – Original wird unverändert aufbewahrt.</div><a class="btn sm" href="${url}" download="${esc(e.dateiname)}">XML herunterladen</a>`; }
  } catch (err) { if (fenster !== EIN_FENSTER) return; const el = $('#einprev'); if (el) el.innerHTML = `<div class="empty">Vorschau nicht möglich: ${esc(err.message)}</div>`; }
}
// Speichern im Hintergrund: Eintrag sofort lokal ändern, Aufrufe nacheinander an den Server (der arbeitet ohnehin einen nach dem anderen ab).
let EIN_WARTE = Promise.resolve(), EIN_OFFEN = 0;
// „Selbst ablegen“ braucht Server v11 – ältere Server würden den Beleg nicht verschieben. Version einmal je Sitzung abfragen.
let EIN_SRVV = null;
async function einEigenMoeglich() {
  if (EIN_SRVV === null) { try { EIN_SRVV = Number((await srv('ping')).version) || 0; } catch { return true; } }
  if (EIN_SRVV >= 11) return true;
  toast('„Selbst ablegen“ braucht das Server-Update (v11). Bis dahin bitte „Aussortieren“ nehmen.', true); return false;
}
// Ab 1.29.1 auch für den Reiter „Belege“: opt.od = Datei für die OneDrive-Ablage (alle Ordner), opt.leise = keine Erfolgsmeldung.
// Ab 1.29.3: Ist der Server gerade belegt (z. B. während „An DATEV senden“) oder das Internet kurz weg, bleibt die Änderung in der App
// und wird bis zu ~4 Minuten lang immer wieder geschickt – vorher ging sie nach zwei Versuchen verloren (Betrag sprang zurück).
let EIN_GEDULD_MS = 8000; // Wartezeit zwischen den Versuchen (Tests setzen sie herunter)
const einVoruebergehend = err => /beschäftigt|nicht erreichbar|Internetverbindung|antwortet nicht/i.test(String(err && err.message));
async function srvGeduldig(cmd, data) {
  for (let i = 0; ; i++) {
    try { return await srv(cmd, data); }
    catch (err) { if (i >= 8 || !einVoruebergehend(err)) throw err; if (i === 1) toast('Server ist gerade beschäftigt – deine Änderung bleibt gespeichert und wird gleich nachgeschickt.'); await new Promise(r => setTimeout(r, Math.min(30000, EIN_GEDULD_MS * (i + 1)))); }
  }
}
function einFehlerMelden(text) { toast(text, true); setTimeout(() => { try { alert(text); } catch { } }, 50); }
function einSpeichernHintergrund(e, daten, blob, beleg, opt = {}) {
  // Ab 1.29.2: immer den aktuellen Eintrag der Liste ändern – war das Fenster offen, während die Liste neu geladen wurde, zeigt e auf einen alten Stand
  // (dann blieb die Änderung, z. B. ein korrigierter Betrag, in der Liste unsichtbar bzw. der Beleg tauchte wieder unter „Zu prüfen“ auf).
  e = (EIN.liste || []).find(x => x.id === e.id) || e;
  const vorher = { ...e };
  ['lieferant', 'datum', 'betrag', 'waehrung', 'typ', 'notiz', 'rnr', 'art', 'label'].forEach(k => { if (daten[k] !== undefined) e[k] = daten[k]; });
  if (daten.zahlung) e.zahlung = { ...(e.zahlung || {}), ...daten.zahlung };
  e.status = daten.status; e.geaendert = new Date().toISOString(); e._speichert = true; EIN_OFFEN++; EIN_GEN++;
  if (e.status !== 'hochgeladen') e.hochgeladenAm = '';
  const altPosten = e.posten || '';
  if (['neu', 'aussortiert', 'eigen'].includes(e.status) || !['rechnung', 'gutschrift'].includes(einArt(e))) e.posten = ''; else if (daten.posten !== undefined) e.posten = daten.posten;
  // Fehlende Posten gleich mit umstellen (der Server macht dasselbe und schickt danach die richtige Liste).
  const pv = HZ.fehlend ? HZ.fehlend.map(p => ({ ...p })) : null;
  if (HZ.fehlend && altPosten !== (e.posten || '')) HZ.fehlend.forEach(p => {
    if (p.id === altPosten) Object.assign(p, { status: 'offen', belegId: '', erledigtAm: '' });
    if (p.id === e.posten) Object.assign(p, { status: 'erledigt', belegId: e.id, erledigtAm: today() });
  });
  EIN_WARTE = EIN_WARTE.then(async () => {
    try {
      const j = await srvGeduldig('eingangSetzen', { ...daten, knapp: true });
      const i = (EIN.liste || []).findIndex(x => x.id === e.id);
      if (i >= 0) EIN.liste[i] = j.eintrag; if (j.fehlend) HZ.fehlend = j.fehlend;
      EIN_GEN++; if (--EIN_OFFEN === 0) einNachSpeichern(j);
      if (opt.od && FS.ok) await odAblegen(j.eintrag, opt.od);
      if (blob) { try { await writePath(beleg ? ['Eingangsbelege', '2 Bereit für DATEV', j.eintrag.typ, j.eintrag.dateiname] : ['Eingangsbelege', '4 Info & Korrespondenz', j.eintrag.lieferant, j.eintrag.dateiname], blob); } catch { } }
      if (!EIN_OFFEN) setTimeout(oneDriveSpiegeln, 300);
      if (!opt.leise) toast(daten.status === 'geprueft' || daten.status === 'hochgeladen' ? `Gespeichert: „${j.eintrag.dateiname}“.` : daten.status === 'aussortiert' ? 'Beleg aussortiert.' : daten.status === 'eigen' ? 'Liegt unter „Selbst ablegen“ – geht nicht zu DATEV.' : 'Zurück in „Zu prüfen“.');
    } catch (err) {
      EIN_OFFEN--; const i = (EIN.liste || []).findIndex(x => x.id === e.id); if (i >= 0) EIN.liste[i] = vorher; if (pv) HZ.fehlend = pv;
      einFehlerMelden(`NICHT gespeichert (${vorher.lieferant}${daten.betrag !== undefined && daten.betrag !== null ? ', Betrag ' + fmt(daten.betrag) : ''}): ${err.message} – bitte den Beleg nochmal öffnen und speichern.`);
    }
    einBadge(); einNeuZeichnen();
  });
}
// Warteschlange leer: Liste vom Server übernehmen, falls er sie mitschickt (alter Server). Ab v20 (knapp) ändert der Server beim Speichern
// nur diesen einen Beleg – den hat die App schon aus j.eintrag; die ganze Liste kommt beim nächsten normalen Laden.
function einNachSpeichern(j) { if (j && Array.isArray(j.liste)) EIN.liste = j.liste; }
// Liste vom Server übernehmen, aber Einträge, die gerade im Hintergrund gespeichert werden, so lassen wie in der App.
function einListeUebernehmen(l) {
  if (!Array.isArray(l)) return;
  const lokal = new Map((EIN.liste || []).filter(x => x._speichert).map(x => [x.id, x]));
  EIN.liste = lokal.size ? l.map(x => lokal.get(x.id) || x) : l; EIN_GEN++;
}
// Zahlung sofort lokal ändern, Server im Hintergrund (ab 1.29.1).
function einZahlungHintergrund(e, daten, meldung) {
  e = (EIN.liste || []).find(x => x.id === e.id) || e;
  const vorher = { ...e, zahlung: e.zahlung ? { ...e.zahlung } : e.zahlung };
  e.zahlung = { ...(e.zahlung || {}), ...daten.zahlung }; e._speichert = true; EIN_OFFEN++; EIN_GEN++;
  EIN_WARTE = EIN_WARTE.then(async () => {
    try {
      const j = await srvGeduldig('zahlungSetzen', { ...daten, knapp: true });
      const i = (EIN.liste || []).findIndex(x => x.id === e.id); if (i >= 0) EIN.liste[i] = j.eintrag;
      EIN_GEN++; if (--EIN_OFFEN === 0) einNachSpeichern(j);
      if (meldung) toast(meldung);
    } catch (err) {
      EIN_OFFEN--; const i = (EIN.liste || []).findIndex(x => x.id === e.id); if (i >= 0) EIN.liste[i] = vorher;
      einFehlerMelden(`Zahlung NICHT gespeichert (${vorher.lieferant}): ${err.message} – bitte nochmal.`);
    }
    einBadge(); einNeuZeichnen();
  });
}
function einNeuZeichnen() { if (!['#/eingang', '#/zahlen', '#/hinzu'].some(h => location.hash.startsWith(h))) return; const ae = document.activeElement; if (!(ae && ae.matches && ae.matches('input,textarea,select')) && $('#modal').hidden) route(); }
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
      try { const j = await srv('nachtrag', { name: f.name, typ: f.type || (/\.xml$/i.test(f.name) ? 'application/xml' : 'application/pdf'), b64: bytesB64(new Uint8Array(await f.arrayBuffer())), text: await pdfTextLesen(f), bezahlt: bez }); EIN.liste = j.liste; if (j.doppelt) dop.push(`${f.name} → schon vorhanden (${j.doppelt.lieferant}, ${dde(j.doppelt.datum)})`); else neu.push(j.eintrag); }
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
  try { const j = await srv('hochgeladen', { ids, datum: today() }); einListeUebernehmen(j.liste); EINAUSW = new Set(); route(); toast(`${j.anzahl} Beleg${j.anzahl === 1 ? '' : 'e'} unter „Bei DATEV“ abgelegt.`); setTimeout(oneDriveSpiegeln, 300); }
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

// Fehlende Posten: sofort in der App ändern, Server im Hintergrund (ab 1.29.1). Bei Fehler wird die Liste neu vom Server geholt.
let HZ_OFFEN = 0;
function hzFehlendHintergrund(daten) {
  HZ_OFFEN++;
  EIN_WARTE = EIN_WARTE.then(async () => {
    try { const j = await srv('fehlend', daten); if (--HZ_OFFEN === 0 && j.liste) HZ.fehlend = j.liste; }
    catch (err) { HZ_OFFEN--; toast('Speichern fehlgeschlagen: ' + err.message + ' – bitte nochmal.', true); if (!HZ_OFFEN) { HZ.fehlend = null; await hzFehlendLaden(); } }
    einNeuZeichnen();
  });
}
function hzPostenSetzen(id, felder) {
  const p = (HZ.fehlend || []).find(x => x.id === id); if (!p) return;
  Object.assign(p, felder); route();
  hzFehlendHintergrund({ setzen: { id, ...felder } });
}
const hzNeueId = () => 'p' + [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
async function hzFehlendLaden() {
  if (!srvOk() || HZ.laden) return;
  HZ.laden = true;
  try { const j = await srv('fehlend', {}); HZ.fehlend = j.liste || []; }
  catch (e) { HZ.status = /Unbekannter Befehl/.test(e.message) ? 'Der Server muss noch aktualisiert werden (neue Version bereitstellen).' : e.message; HZ.fehlend = HZ.fehlend || []; }
  HZ.laden = false;
  if ((location.hash.startsWith('#/hinzu') || location.hash.startsWith('#/konto')) && $('#modal').hidden) route();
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
  const dop = [], fehl = []; let ok = 0, fertigHoch = 0;
  // Ab 1.29.3: alle Dateien gleich nacheinander hochladen (der Server liest jede mehrere Sekunden lang aus), während du die erste schon
  // beschreibst. Vorher startete die nächste Datei erst nach dem Ablegen der vorigen – jede Datei hieß dann erneut warten.
  let kette = Promise.resolve();
  const auftraege = files.map(f => {
    const p = kette.then(async () => {
      const gen = EIN_GEN;
      const j = await srv('nachtrag', { name: f.name, typ: f.type || (/\.xml$/i.test(f.name) ? 'application/xml' : 'application/pdf'), b64: bytesB64(new Uint8Array(await f.arrayBuffer())), text: await pdfTextLesen(f), bezahlt: false });
      fertigHoch++; hzStatusZeigen();
      // Liste nur übernehmen, wenn sich in der App seitdem nichts geändert hat – sonst nur den neuen Beleg ergänzen.
      if (gen === EIN_GEN && !EIN_OFFEN) einListeUebernehmen(j.liste);
      else if (j.eintrag && EIN.liste && !EIN.liste.some(x => x.id === j.eintrag.id)) { EIN.liste.push(j.eintrag); EIN_GEN++; }
      einBadge();
      return j;
    });
    kette = p.catch(() => { fertigHoch++; });
    return p;
  });
  let aktuell = 0;
  function hzStatusZeigen() { HZ.status = `Beleg ${aktuell + 1} von ${files.length}` + (fertigHoch < files.length ? ` · hochgeladen ${fertigHoch} von ${files.length} (Texterkennung dauert je Datei einige Sekunden)` : ''); if (location.hash.startsWith('#/hinzu') && $('#modal').hidden) route(); const w = $('#hzwarte'); if (w) w.textContent = HZ.status; }
  try {
    for (const [i, f] of files.entries()) {
      aktuell = i; hzStatusZeigen();
      let j;
      const schon = await Promise.race([auftraege[i].then(() => true, () => true), hzWarte(300).then(() => false)]);
      if (!schon) hzWarteFenster(f, `${i + 1} von ${files.length}`);
      try { j = await auftraege[i]; }
      catch (err) { fehl.push(`${f.name}: ${err.message}`); continue; }
      if (j.doppelt) { dop.push(`${f.name} → schon vorhanden (${j.doppelt.lieferant}, ${dde(j.doppelt.datum)})`); continue; }
      const e = (EIN.liste || []).find(x => x.id === j.eintrag.id) || j.eintrag;
      if (await hzFragen(e, f, i === 0 ? vorPosten : '', `${i + 1} von ${files.length}`)) ok++;
    }
  } finally { HZ.laeuft = false; if ($('#hzwarte')) closeModal(); }
  HZ.status = ''; route();
  toast(`${ok} Beleg${ok === 1 ? '' : 'e'} abgelegt${dop.length ? `, ${dop.length} schon vorhanden` : ''}${fehl.length ? `, ${fehl.length} Fehler` : ''}.`, !!fehl.length);
  if (dop.length || fehl.length) alert([...dop, ...fehl].join('\n'));
}
// Solange der Server die Datei noch ausliest: Vorschau schon zeigen, damit man den Beleg ansehen kann.
function hzWarteFenster(file, zaehler) {
  modal(`<div class="bar" style="margin-bottom:8px"><h2 style="margin:0">Neuer Beleg ${esc(zaehler)}</h2><span class="grow"></span><span class="small muted">${esc(file.name)}</span></div>
  <div class="einbox"><div class="einprev" id="hzprev"><div class="empty">E-Rechnung (XML)</div></div><div class="grid" style="align-content:start"><div class="banner"><span><b>Wird gelesen …</b> Betrag, Datum und Lieferant werden gleich ausgefüllt.</span></div><div class="small muted" id="hzwarte">${esc(HZ.status || '')}</div></div></div>`, async () => false, true);
  belegAnsicht($('#hzprev'), new Blob([file], { type: sicherTyp(file.type, file.name) }), file.name);
}

// Dialog „Was ist das?“ – liefert true, wenn abgelegt.
async function hzFragen(e, file, postenVor, zaehler) {
  const offen = hzOffen().map(p => ({ p, s: hzPunkte(e, p) })).sort((a, b) => b.s - a.s);
  const best = postenVor ? offen.find(x => x.p.id === postenVor) : (offen[0] && offen[0].s >= 100 ? offen[0] : null);
  const z = e.zahlung || {};
  const wasV = best ? 'nachzuegler' : !istBeleg(e) ? 'info' : z.status === 'bezahlt' ? 'bezahlt' : z.status === 'automatisch' ? 'lastschrift' : 'offen';
  const typV = (best && best.p.typ) || e.typVorschlag || '';
  let ergebnis = false, fertig = false;
  const cb = async act => {
    const fd = Object.fromEntries(new FormData($('#hzf')));
    const was = fd.was;
    if (act === 'aussortiert' || act === 'eigen') {
      if (act === 'eigen' && !(await einEigenMoeglich())) return false;
      einSpeichernHintergrund(e, { id: e.id, status: act }, null, false, { leise: true }); einBadge(); fertig = true; return true;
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
    // Ab 1.29.1: Dialog schließt sofort, gespeichert wird im Hintergrund (Google braucht dafür oft 3–10 Sekunden).
    einSpeichernHintergrund(e, daten, null, was !== 'info', { od: file, leise: true });
    einBadge();
    ergebnis = was !== 'spaeter'; fertig = true; return true;
  };
  modal(`<div class="bar" style="margin-bottom:8px"><h2 style="margin:0">Neuer Beleg ${esc(zaehler)}</h2><span class="grow"></span><span class="small muted">${esc(file.name)}</span></div>
  <div class="einbox"><div class="einprev" id="hzprev"><div class="empty">E-Rechnung (XML) – das Original wird unverändert aufbewahrt.</div></div>
  <form class="grid" id="hzf" style="align-content:start">
    ${e.dublette ? (() => { const d = (EIN.liste || []).find(x => x.id === e.dublette); return `<div class="banner warn">Möglicherweise doppelt${d ? `: schon vorhanden als ${esc(d.lieferant)} ${esc(einRnr(d))} vom ${dde(d.datum)}` : ''}. Dann „Aussortieren“.</div>`; })() : ''}
    <div><label>Was ist das?</label><div class="hzwas">${HZ_WAS.map(([k, t, h]) => `<label><input type="radio" name="was" value="${k}" ${k === wasV ? 'checked' : ''}><span>${t}<small>${h}</small></span></label>`).join('')}</div></div>
    <div id="hzpostenbox"><label>Zu welchem fehlenden Posten?</label><select name="posten"><option value="">– bitte wählen –</option>${offen.map(({ p, s }) => `<option value="${esc(p.id)}" ${best && best.p.id === p.id ? 'selected' : ''}>${dde(p.datum)} · ${esc(p.text)} · ${eur(num(p.betrag))}${s >= 100 ? ' ✓ Betrag passt' : ''}</option>`).join('')}</select>${offen.length ? '' : '<div class="small muted">Keine offenen Posten vorhanden.</div>'}</div>
    <div id="hztypbox"><label>Belegtyp (für DATEV)</label><select name="typ"><option value="">– bitte wählen –</option>${einTypen().map(t => `<option ${t === typV ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><div class="small muted" id="hztyphilfe" style="margin-top:3px"></div></div>
    <div class="grid g2"><div><label>Lieferant</label><input name="lieferant" value="${esc(e.lieferant)}"></div><div><label>Rechnungsnummer</label><input name="rnr" value="${esc(einRnr(e))}"></div></div>
    <div class="grid g2"><div><label>Belegdatum</label><input type="date" name="datum" value="${esc(e.datum)}"></div><div><label>Betrag brutto ${e.waehrung === 'USD' ? '(USD)' : '€'}</label><input name="betrag" inputmode="decimal" value="${e.betrag === null || e.betrag === undefined ? '' : fmt(e.betrag)}"></div></div>
    <div id="hzfaelligbox"><label>Fällig am</label><input type="date" name="faellig" value="${esc(z.faellig || '')}"><div class="small muted" style="margin-top:3px">IBAN und Skonto liest die App aus der Rechnung – ändern kannst du sie später im Eingang.</div></div>
    <div><label>Notiz (optional)</label><input name="notiz" value=""></div>
    <div class="small muted">Wird automatisch die Ablage in Google Drive${FS.ok ? ' und OneDrive' : ''}.</div>
  </form></div>
  <div class="actions"><button class="btn danger" data-m="aussortiert" style="margin-right:auto">Aussortieren</button><button class="btn" data-m="eigen" title="Urkunde oder Dokument ohne Bezug zur Buchhaltung – geht nicht zu DATEV, du legst es selbst ab">Kein Beleg – selbst ablegen</button><button class="btn pri" data-m="ok">Ablegen</button></div>`, cb, true);
  belegAnsicht($('#hzprev'), new Blob([file], { type: sicherTyp(file.type, file.name) }), file.name);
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
  return ergebnis;
}

function hzPostenErledigt(id) {
  const p = (HZ.fehlend || []).find(x => x.id === id); if (!p) return;
  modal(`<h2>Ohne Beleg erledigt</h2><p class="small">${dde(p.datum)} · ${esc(p.text)} · ${eur(num(p.betrag))}</p>
  <form class="grid" id="hzerf"><div><label>Notiz (z. B. „Eigenbeleg“, „liegt Frau Hollmann vor“)</label><input name="notiz" value="${esc(p.notiz || '')}"></div></form>
  <div class="actions"><button class="btn" data-m="close">Abbrechen</button><button class="btn pri" data-m="ok">Als erledigt markieren</button></div>`, async act => {
    if (act !== 'ok') return true;
    hzPostenSetzen(id, { status: 'erledigt', notiz: $('#hzerf [name=notiz]').value.trim(), erledigtAm: today() }); return true;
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
    const p = { id: hzNeueId(), status: 'offen', erfasst: today(), datum: fd.datum, konto: fd.konto, text: fd.text.trim(), betrag: num(fd.betrag), typ: fd.typ, hinweis: fd.hinweis.trim(), quelle: 'manuell' };
    HZ.fehlend = [...(HZ.fehlend || []), p]; route();
    hzFehlendHintergrund({ neu: [p] }); return true;
  });
}

// ---------- OneDrive-Spiegel der Eingangsbelege (gleiche Ordner wie Google Drive) ----------
function einPfad(e) {
  if (!e || !e.dateiname) return null;
  if (e.status === 'hochgeladen') return ['Eingangsbelege', '3 Hochgeladen', String(e.datum).slice(0, 4), hzQuartal(e.datum), e.typ || 'Ohne Typ', e.dateiname];
  if (e.status === 'eigen') return ['Eingangsbelege', '5 Selbst ablegen', e.dateiname];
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
let ODLAUF = 0;
// Ab 1.30.1: jeder Beleg einzeln abgesichert (ein Fehler hält die anderen nicht mehr auf), jeder Schritt mit Zeitlimit
// (ein hängender Zugriff blockiert nicht mehr alle folgenden Läufe), Ergebnis in OD_STAND für den Hinweis im Eingang.
const OD_STAND = { zeit: 0, offen: 0, fehler: [], gemeldet: 0 };
const odFrist = (pr, ms = 60000) => Promise.race([pr, new Promise((_, nein) => setTimeout(() => nein(new Error('Zeitüberschreitung')), ms))]);
function odOffen(map) { return (EIN.liste || []).filter(e => { const p = einPfad(e); return (map[e.id] || '') !== (p ? p.join('/') : ''); }).length; }
async function oneDriveSpiegeln(vonHand) {
  if (!FS.ok || !srvOk() || !EIN.liste) return;
  if (ODLAUF && Date.now() - ODLAUF < 180000) return; // läuft schon (höchstens 3 Min., danach gilt er als hängengeblieben)
  ODLAUF = Date.now(); let n = 0, mehr = false; const fehler = [];
  let map = {};
  try {
    map = (await kvGet('odSpiegel')) || {};
    for (const e of EIN.liste) {
      const p = einPfad(e), key = p ? p.join('/') : '';
      if ((map[e.id] || '') === key) continue;
      try {
        if (map[e.id]) await odFrist(odLoeschen(map[e.id].split('/')));
        if (e.status === 'hochgeladen' && e.typ) await odFrist(odLoeschen(['Eingangsbelege', '2 Bereit für DATEV', e.typ, e.dateiname]));
        if (!key) { delete map[e.id]; continue; }
        if (!(await odFrist(odGibts(p)))) {
          if (n >= 10) { mehr = true; continue; } // Rest beim nächsten Lauf
          const j = await odFrist(einDatei(e.id), 120000);
          await odFrist(writePath(p, new Blob([Uint8Array.from(atob(j.b64), c => c.charCodeAt(0))], { type: j.typ })));
          n++;
        }
        map[e.id] = key; await kvSet('odSpiegel', map);
      } catch (err) { fehler.push({ name: e.dateiname || e.betreff || e.id, msg: err && err.message || String(err) }); console.warn('OneDrive-Spiegel', e.dateiname, err); }
    }
  } catch (err) { fehler.push({ name: 'OneDrive-Ordner', msg: err && err.message || String(err) }); console.warn('OneDrive-Spiegel', err); }
  finally { ODLAUF = 0; }
  const vorher = odHinweisHtml();
  OD_STAND.zeit = Date.now(); OD_STAND.fehler = fehler; OD_STAND.offen = odOffen(map);
  if (n) toast(`${n} Eingangsbeleg${n === 1 ? '' : 'e'} im OneDrive-Ordner abgelegt.`);
  if (fehler.length && (vonHand || (!n && Date.now() - OD_STAND.gemeldet > 600000))) OD_STAND.gemeldet = Date.now(), toast(`OneDrive: ${fehler.length} Beleg${fehler.length === 1 ? '' : 'e'} nicht abgelegt – ${fehler[0].name}: ${fehler[0].msg}`, true);
  else if (vonHand && !n) toast('OneDrive-Ordner ist vollständig.');
  if (location.hash.startsWith('#/eingang') && odHinweisHtml() !== vorher) route(); // nur neu zeichnen, wenn sich der Hinweis ändert
  if (mehr) setTimeout(oneDriveSpiegeln, 2000);
}
function odHinweisHtml() {
  if (!EIN.liste || !OD_STAND.zeit) return '';
  if (!OD_STAND.offen && !OD_STAND.fehler.length) return '';
  return `<div class="banner warn"><span><b>OneDrive:</b> ${OD_STAND.offen} Beleg${OD_STAND.offen === 1 ? '' : 'e'} noch nicht im OneDrive-Ordner${OD_STAND.fehler.length ? ` – zuletzt fehlgeschlagen: ${esc(OD_STAND.fehler[0].name)} (${esc(OD_STAND.fehler[0].msg)})` : ''}. <button class="btn sm pri" data-act="od-spiegeln">Jetzt in OneDrive ablegen</button></span></div>`;
}

// Ab 1.30.1: beim Zurückkehren in die App (PC) fehlende OneDrive-Ablagen nachholen, höchstens alle 2 Min.
let OD_SICHTBAR = 0;
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && FS.ok && Date.now() - OD_SICHTBAR > 120000) { OD_SICHTBAR = Date.now(); setTimeout(oneDriveSpiegeln, 1500); } });
