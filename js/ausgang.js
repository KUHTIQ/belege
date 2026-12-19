/* KUHTIQ Operator – Ausgangsbelege: Listen, Editor, Kunden, Artikel, Einstellungen, Zahlungen, E-Mail, Übersicht. Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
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
  ${rows.map(b => `<tr data-open="${esc(b.id)}"><td class="mono">${b.nummer ? esc(b.nummer) : '<span class="muted">Entwurf</span>'}${b.art === 'storno' ? ' <span class="small muted">Storno</span>' : ''}</td>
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
    if (b.art === 'rechnung' && b.status === 'offen') acts.push(`<button class="btn gold" data-act="zahlung" data-id="${esc(b.id)}">Zahlung erfassen</button>`);
    if (b.art === 'rechnung' && b.status !== 'storniert') acts.push(`<button class="btn danger" data-act="storno">Stornieren</button>`);
    acts.unshift(`<button class="btn pri" data-act="mail">✉ Per E-Mail senden</button>`);
    banner = `<div class="banner lock"><span>🔒 <b>${ART[b.art]} ${esc(b.nummer)}</b> ist abgeschlossen und kann nicht mehr geändert werden.</span><span class="grow"></span>${acts.join('')}</div>` + ausgestelltHinweis(b);
  }
  const links = [src && `aus ${ART[src.art]} <a href="#/beleg/${esc(src.id)}">${esc(src.nummer || 'Entwurf')}</a>`, ...kinder.map(x => `→ ${ART[x.art]} <a href="#/beleg/${esc(x.id)}">${esc(x.nummer || 'Entwurf')}</a>`)].filter(Boolean);
  return `<div class="bar"><a class="btn sm" href="#/belege/${b.art === 'storno' ? 'rechnung' : b.art}">← ${ARTPL[b.art === 'storno' ? 'rechnung' : b.art]}</a><span class="grow"></span>${links.length ? `<span class="small muted">${links.join(' · ')}</span>` : ''}</div>
  <h1>${ART[b.art]} ${b.nummer ? esc(b.nummer) : `<span class="muted" style="font-weight:400">Entwurf – wird ${esc(previewNumber(b.art))}</span>`} ${chipFor(b)}</h1>
  ${banner}
  <div class="ed"><div>
    <div class="card grid g2">
      <div class="span2"><label>Kunde</label>
        ${lock ? `<div class="addr">${esc(addressLines(b).join('\n'))}</div>` : `<div class="combo"><input id="kq" placeholder="Kunde suchen…" value="${esc(kundeName(k))}" data-combo="kunde" autocomplete="off"><div class="drop" id="kdrop" hidden></div></div>
        ${k ? `<div class="addr">${esc(kundeAddress(k).join('\n'))}</div>` : ''}`}
      </div>
      <div><label>${b.art === 'angebot' ? 'Angebotsdatum' : 'Datum'}</label><input type="date" value="${esc(b.datum)}" data-f="datum" ${ro}></div>
      ${b.art === 'rechnung' ? `<div><label>Leistungs-/Lieferdatum</label><input type="date" value="${esc(b.leistungsdatum)}" data-f="leistungsdatum" ${ro} placeholder=""><div class="small muted">leer = Rechnungsdatum</div></div>` : ''}
      ${b.art === 'angebot' ? `<div><label>Gültig bis</label><input type="date" value="${esc(b.gueltigBis)}" data-f="gueltigBis" ${ro}></div>` : ''}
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
      ${lock ? `<button class="btn pri" data-act="pdf"><span class="lab-d">PDF herunterladen</span><span class="lab-m">PDF</span></button><button class="btn" data-act="copy"><span class="lab-d">Als neuen Entwurf kopieren</span><span class="lab-m">Kopieren</span></button>`
      : `<button class="btn pri" data-act="finalize"><span class="lab-d">Abschließen &amp; Nummer vergeben</span><span class="lab-m">Abschließen</span></button>
         <button class="btn danger" data-act="delete"><span class="lab-d">Entwurf löschen</span><span class="lab-m">Löschen</span></button>`}
    </div>
  </div></div>`;
}
// Ab 1.31.0 (M-A02): Herkunft des PDFs eines ausgestellten Belegs
function ausgestelltHinweis(b) {
  if (!b.nummer) return '';
  if (b.pdfFehlt) return `<div class="banner warn" id="pdffehlt"><span><b>Kein Original-PDF gefunden</b> (geprüft am ${esc(dde(b.pdfFehlt))}) – weder im OneDrive-Ordner noch in Google Drive. Eine Rekonstruktion wird mit den <i>heutigen</i> Firmendaten erzeugt, eigens so benannt und ersetzt nie ein Original.</span><span class="grow"></span><button class="btn" data-act="pdf-rekon">Rekonstruktion erzeugen</button></div>`;
  const A = b.ausgestellt;
  if (!A) return `<p class="small muted" id="pdfherkunft" style="margin:6px 0 0">Ausgestellt vor Version 1.31 – maßgeblich ist das abgelegte Original-PDF.</p>`;
  const sha = A.pdf && A.pdf.sha256;
  return (summenGleich(b) ? '' : `<div class="banner err"><span>Die Summen stimmen nicht mehr mit dem ausgestellten Stand überein (ausgestellt: ${esc(eur(A.summen.brutto))}). Bitte prüfen – das ausgestellte PDF bleibt maßgeblich.</span></div>`)
    + `<p class="small muted" id="pdfherkunft" style="margin:6px 0 0">Eingefroren am ${esc(new Date(A.zeit).toLocaleString('de-DE'))} (Version ${esc(A.app)})${sha ? ` · PDF-Prüfsumme <span class="mono" title="SHA-256 ${esc(sha)}">${esc(sha.slice(0, 16))}…</span>` : ''}</p>`;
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
  ${rows.map(k => `<tr data-kunde="${esc(k.id)}"><td class="mono">${esc(k.kundennr)}</td><td>${esc(kundeName(k))}</td><td class="hide-m">${esc([k.plz, k.ort].filter(Boolean).join(' '))}</td><td class="hide-m">${esc(k.email)}</td><td><span class="chip">${k.typ === 'firma' ? 'Firma' : 'Privat'}</span></td></tr>`).join('')}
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
  ${rows.map(a => `<tr data-artikel="${esc(a.id)}"><td class="mono hide-m">${esc(a.nr)}</td><td>${esc(a.name)}</td><td class="r mono">${eur(a.vk)}</td><td class="r mono hide-m muted">${num(a.ek) ? eur(a.ek) : '–'}</td><td class="r hide-m">${num(a.rabatt) ? fmt(a.rabatt) + ' %' : ''}</td><td class="hide-m">${a.steuer} %</td></tr>`).join('')}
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
  setTimeout(speicherAnzeigen, 0); setTimeout(datevEinstellungenZeigen, 0); setTimeout(() => systemZeigen(false), 0);
  const s = S(), F = s.firma, n = s.nummern, t = s.texte;
  const f = (path, lab, val, cls = '') => `<div class="${cls}"><label>${lab}</label><input data-s="${path}" value="${esc(val)}"></div>`;
  return `<h1>Einstellungen</h1>
  <h2>Darstellung</h2><div class="card"><div class="tabs">${[['dunkel', '☾ Dunkel'], ['hell', '☀ Hell']].map(([k, l]) => `<a href="#/einstellungen" data-act="theme" data-t="${k}" class="${themeAktuell() === k ? 'on' : ''}">${l}</a>`).join('')}</div><p class="small muted" style="margin-bottom:0">Gilt für dieses Gerät. Rechnungen und Angebote (PDF) bleiben immer im hellen KUHTIQ-Briefpapier.</p></div>
  ${sperreEinstellungenHtml()}
  <h2>Speicher auf diesem Gerät</h2><div class="card"><p id="speicher" style="margin:0">Wird gemessen …</p><p class="small muted" style="margin-bottom:0">App-Dateien = die App selbst (für den schnellen Start). Daten = Rechnungen, Kunden usw., nötig zum Arbeiten. PDFs aus dem Eingang werden nicht dauerhaft gespeichert. In Downloads landet nur etwas, wenn Sie selbst auf „PDF“ oder „Export“ tippen.</p>
    <details style="margin-top:8px"><summary class="small">Speicher-Diagnose (für Fehlersuche)</summary><div id="kvdiag" class="small">Wird geprüft …</div></details></div>
  <h2>Speicherort (OneDrive)</h2><div class="card">
    ${FS.supported ? `<p style="margin-top:0">Wählen Sie einen Ordner <b>in Ihrem OneDrive</b>, z. B. <i>OneDrive › KUHTIQ Belege</i>. Dort speichert die App automatisch alle Daten (${DATAFILE}), jeden Tag eine Sicherung im Unterordner „Sicherungen“ und jedes abgeschlossene PDF sortiert nach Belegart und Jahr (z. B. Rechnungen › 2026).</p>
    <p>${FS.ok ? `<span class="dot ok"></span>Verbunden mit <b>${esc(FS.handle.name)}</b>` : FS.handle ? `<span class="dot"></span>Ordner „${esc(FS.handle.name)}“ muss neu freigegeben werden.` : '<span class="dot"></span>Noch kein Ordner gewählt – Daten liegen nur in diesem Browser.'}</p>
    <button class="btn pri" data-act="folder-new">${FS.handle ? 'Anderen Ordner wählen' : 'Ordner wählen'}</button> ${FS.handle && !FS.ok ? '<button class="btn" data-act="folder">Wieder verbinden</button>' : ''} ${FS.ok ? '<button class="btn" data-act="pdf-alle">Alle PDFs jetzt im Ordner ablegen</button>' : ''}
    <p class="small muted">Tipp: Wenn Chrome/Edge beim Verbinden fragt, „<b>Bei jedem Besuch zulassen</b>“ wählen – dann bleibt der Ordner auch nach einem Neustart verbunden.</p>`
    : '<p style="margin:0">Dieser Browser kann nicht direkt in Ordner speichern. Bitte am PC Chrome oder Edge verwenden. Bis dahin: regelmäßig unten „Sicherung exportieren“.</p>'}
  </div>
  ${syncSettingsHtml()}
  ${srvOk() ? einSettingsHtml() + zahlSettingsHtml() + '<div id="datevbox"></div>' : ''}
  <div id="systembox"></div>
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
    <button class="btn" data-act="pdf-bestand" title="Sucht für jeden ausgestellten Beleg das Original-PDF in OneDrive und Google Drive und kennzeichnet fehlende">Ausgestellte PDFs prüfen</button>
    <label class="btn" style="margin:0;color:inherit;font-size:inherit">Sicherung importieren<input type="file" accept=".json,application/json" data-act="import" hidden></label>
    <span class="grow"></span>${INSTALL ? '<button class="btn gold" data-act="install">Als App installieren</button>' : ''}
  </div>
  ${testmodus() ? `<details style="margin-top:16px"><summary class="small muted">Gefahrenbereich (Testmodus)</summary><div class="card gefahr" style="margin-top:8px">
    <p style="margin-top:0"><b>Alle Belege löschen und Nummern neu starten</b><br><span class="small muted">Nur im Testmodus und nur auf diesem nicht verbundenen Gerät. Löscht alle Angebote, Aufträge, Rechnungen, Stornos, Spenden und Zahlungen. Kunden, Artikel und Einstellungen bleiben. Die Nummern beginnen wieder bei 0001. Vorher wird automatisch eine Sicherung heruntergeladen.</span></p>
    <button class="btn danger" data-act="reset-belege">Alle Belege löschen …</button></div></details>` : ''}
  <p class="small muted">KUHTIQ Operator ${APPVERSION} · Daten zuletzt gespeichert: ${DB.data.savedAt ? new Date(DB.data.savedAt).toLocaleString('de-DE') : '–'}</p>`;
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
  return `<div class="card"><b>Zahlungen</b>${z.length ? z.map(x => `<div class="zrow"><span>${dde(x.datum)} · ${esc(x.art || '')}${x.notiz ? ' · ' + esc(x.notiz) : ''}</span><span class="mono">${eur(x.betrag)} <button class="btn sm" data-act="zdel" data-z="${esc(x.id)}" title="Zahlung löschen">✕</button></span></div>`).join('') : `<div class="small muted" style="margin:6px 0">${b.status === 'bezahlt' ? 'Als bezahlt markiert.' : 'Noch keine Zahlung erfasst.'}</div>`}
  <div class="zrow" style="border-top:1px solid var(--line);margin-top:6px;padding-top:6px"><span>Offen</span><b class="mono">${eur(o)}</b></div>
  <div class="small muted">Fällig am ${dde(faellig(b))}</div>
  ${b.status !== 'storniert' && o > 0.005 ? `<button class="btn gold" style="width:100%;margin-top:8px" data-act="zahlung" data-id="${esc(b.id)}">Zahlung erfassen</button>` : ''}</div>`;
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
  ${rows.map(b => `<tr data-open="${esc(b.id)}"><td class="mono">${esc(b.nummer)}</td><td>${esc(kundeVon(b))}</td><td class="hide-m">${dde(b.datum)}</td><td class="hide-m">${dde(faellig(b))}</td><td class="r mono hide-m">${eur(calc(b).brutto)}</td><td class="r mono hide-m">${eur(bezahltAnz(b))}</td><td class="r mono">${eur(offenBetrag(b))}</td><td>${chipFor(b)}</td><td>${offenBetrag(b) > 0.005 ? `<button class="btn sm gold" data-act="zahlung" data-id="${esc(b.id)}">Zahlung</button>` : ''}</td></tr>`).join('')}
  </tbody></table>` : '<div class="empty">Keine Rechnungen in dieser Ansicht.</div>'}`;
}
function exportCsv() {
  const q = csvZelle;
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
function htmlZuText(h) { const d = new DOMParser().parseFromString('<div>' + String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|tr|li)>/gi, '\n') + '</div>', 'text/html'); return (d.body.textContent || '').replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); }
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
  const opts = vl.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('') || '<option value="">(keine Vorlage)</option>';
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
        const pg = b.nummer ? await ausgestelltesPdf(b) : { blob: await pdfBlob(b), name: pdfName(b) }; // ab 1.31.0: Original bzw. eingefrorenes PDF
        if (pg.quelle === 'rekonstruktion' && !confirm(rekonFrage(b))) return;
        const w = window.open('https://mail.google.com/mail/?' + q.toString(), '_blank');
        download(pg.blob, pg.name);
        (b.versand ||= []).push({ datum: new Date().toISOString(), an: fd.an.trim() + ' (über Gmail geöffnet)', betreff: fd.betreff });
        if (k && !k.email && fd.an.trim()) k.email = fd.an.trim();
        await save(); route(); toast(w ? 'Gmail ist geöffnet. Bitte das heruntergeladene PDF in die Mail ziehen und senden.' : 'Bitte Pop-ups für diese App erlauben, damit Gmail sich öffnen kann.', !w); return true;
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fd.an.trim())) return toast('Bitte eine gültige E-Mail-Adresse eingeben.', true);
      if (srvOk()) {
        toast('Wird gesendet …');
        try {
          const ps = b.nummer ? await ausgestelltesPdf(b) : { blob: await pdfBlob(b), name: pdfName(b) }, blob = ps.blob; // ab 1.31.0: Original bzw. eingefrorenes PDF
          if (ps.quelle === 'rekonstruktion' && !confirm(rekonFrage(b))) return false;
          const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222">${esc(fd.text).replace(/\r?\n/g, '<br>')}</div>`;
          const j = await srv('mail', { an: fd.an.trim(), cc: fd.cc.trim(), betreff: fd.betreff, text: fd.text, html, von: S().mail.von || '', signatur: sigGmail(), dateiname: ps.name, pdf: bytesB64(new Uint8Array(await blob.arrayBuffer())) });
          (b.versand ||= []).push({ datum: new Date().toISOString(), an: fd.an.trim(), betreff: fd.betreff });
          if (FS.ok && ps.quelle !== 'rekonstruktion') { try { if (!(await gibtsLokal(pdfPfad(b)))) await writePath(pdfPfad(b), blob); } catch { } } // nie ein vorhandenes Original überschreiben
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
        const pq = b.nummer ? await ausgestelltesPdf(b) : { blob: await pdfBlob(b), name: pdfName(b) }, pdf = new Uint8Array(await pq.blob.arrayBuffer()), fn = pq.name, bd = 'kq' + uid(); if (pq.quelle === 'rekonstruktion' && !confirm(rekonFrage(b))) return; // ab 1.31.0: Original bzw. eingefrorenes PDF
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
        if (FS.ok && pq.quelle !== 'rekonstruktion') { try { if (!(await gibtsLokal(pdfPfad(b)))) await writePath(pdfPfad(b), new Blob([pdf], { type: 'application/pdf' })); b.pdfAbgelegt = FS.handle.name + ' › ' + pdfPfad(b).join(' › '); } catch { } } // nie überschreiben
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
    <div class="span2"><label>Vorlagen</label>${(m.vorlagen || []).map(v => `<div class="zrow" style="border-bottom:1px solid var(--line)"><span><b>${esc(v.name)}</b> <span class="small muted">· ${esc(v.betreff)}</span></span><button class="btn sm" data-act="vorlage-edit" data-id="${esc(v.id)}">Bearbeiten</button></div>`).join('')}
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
  // Monatswerte für die Mini-Kurven (laufendes Jahr nur bis zum aktuellen Monat)
  const bis = y === today().slice(0, 4) ? +today().slice(5, 7) : 12;
  const brutto = Array(12).fill(0), anzRe = Array(12).fill(0), anzAng = Array(12).fill(0);
  re.forEach(b => { const m = +b.datum.slice(5, 7) - 1; brutto[m] += calc(b).brutto; if (b.art === 'rechnung') anzRe[m]++; });
  ang.forEach(b => { anzAng[+b.datum.slice(5, 7) - 1]++; });
  let lauf = 0; const offenVerlauf = brutto.map((v, i) => (lauf += v - eingang[i], Math.max(0, lauf)));
  const offenRe = fertig.filter(b => istRechnung(b) && offenBetrag(b) > 0.005).length;
  const hinweise = `${zfl.length ? `<div class="banner${zg.ueber.length || zg.dringend.length ? ' err' : ''}"><span><b>${zfl.length} Rechnung${zfl.length === 1 ? '' : 'en'} bis ${WTAGE[zahlTag()]}, ${dde(zg.zt)} zu zahlen</b> (${eur(zfl.reduce((s2, e) => s2 + (e.waehrung === 'USD' ? 0 : zBetrag(e)), 0))})${zg.ueber.length ? ` – davon ${zg.ueber.length} überfällig` : ''}.</span><a class="btn pri sm" href="#/zahlen">Ansehen</a></div>` : ''}${einNeu ? `<div class="banner"><span><b>${einNeu} neue${einNeu === 1 ? 'r Eingangsbeleg' : ' Eingangsbelege'}</b> zu prüfen.</span><a class="btn pri sm" href="#/eingang">Jetzt prüfen</a></div>` : ''}`;
  const jahrWahl = `<select data-act="uj" aria-label="Jahr">${jahre.map(j => `<option ${j === y ? 'selected' : ''}>${j}</option>`).join('')}</select>`;
  return `${hinweise ? `<div class="vx-warnings">${hinweise}</div>` : ''}<section class="vx-dash" aria-label="Übersicht">${vexaFigur()}<div class="vx-content">${vexaTitel()}${vexaModule(offenRe, offen, eur(sum(eingang)), y, EIN.liste ? einNeu : null)}
  <div class="vx-panels"><section class="vx-glass vx-chart" aria-label="Umsatz netto und Zahlungseingang je Monat"><div class="vx-panel-title">${VXI.bars}<h2>Umsatz und Zahlungen</h2>${jahrWahl}</div><div class="vx-legend"><span><i class="lg a"></i> Umsatz netto</span><span><i class="lg b"></i> Zahlungseingang</span></div>${barChart(umsatz, eingang, true)}</section>
  ${vexaVorgaenge(EIN.liste ? einNeu : null, offenRe, zg ? zfl.length : null)}</div>
  <div class="vx-glass vx-lower"><span>Umsatz netto ${y} <b>${eur(sum(umsatz))}</b></span><span>Rechnungen ${y} <b>${re.filter(b => b.art === 'rechnung').length}</b></span><span>Angebote angenommen <b>${angOk} von ${ang.length}</b></span></div></div></section>
  <div class="vx-mehr"><h2>Kennzahlen ${y}</h2><div class="kpis">${kpiKachel(`Umsatz netto ${y}`, eur(sum(umsatz)), umsatz.slice(0, bis))}${kpiKachel(`Umsatz brutto ${y}`, eur(sum(brutto)), brutto.slice(0, bis))}${kpiKachel(`Zahlungseingang ${y}`, eur(sum(eingang)), eingang.slice(0, bis))}${kpiKachel('Offene Posten', eur(offen), offenVerlauf.slice(0, bis), 'warn')}${kpiKachel(`Rechnungen ${y}`, re.filter(b => b.art === 'rechnung').length, anzRe.slice(0, bis))}${kpiKachel('Angebote angenommen', `${angOk} von ${ang.length}`, anzAng.slice(0, bis))}</div>
  ${wocheKachelHtml()}
  <h2>Top-Kunden ${y} (netto)</h2><div class="card">${top.length ? top.map(([k, v]) => `<div class="hbar"><span>${esc(k)}</span><div><i style="width:${Math.max(2, v / topMax * 100)}%"></i></div><b class="mono">${eur(v)}</b></div>`).join('') : '<div class="muted">Noch keine Rechnungen in diesem Jahr.</div>'}</div></div>`;
}
// 1.32.3 VEXA V3: Übersicht nach der fertigen ChatGPT-Vorlage (KUHTIQ_VEXA_Cockpit_V3) – reine Darstellung.
// Schnellaktionen/Kacheln/Vorgänge nutzen nur die vorhandenen Wege (data-act="new", #/eingang, #/belege/rechnung, #/zahlen, #/zahlungen),
// Zahlen nur aus vorhandenen Daten (keine erfundenen Werte). VEXA ist eine statische Grafik, keine KI.
const VXI = {
  invoice: '<svg viewBox="0 0 24 24" class="svgic vx-icon" aria-hidden="true"><path d="M4 3h10l5 5v13H4zM14 3v5h5M8 12h7M8 16h7M13 11c-5-3-7 6-1 6h2"/></svg>',
  addfile: '<svg viewBox="0 0 24 24" class="svgic vx-icon" aria-hidden="true"><path d="M4 3h10l5 5v4M14 3v5h5M4 3v18h10M17 15v7m-3.5-3.5h7M8 12h4"/></svg>',
  stack: '<svg viewBox="0 0 24 24" class="svgic vx-icon" aria-hidden="true"><path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/></svg>',
  coin: '<svg viewBox="0 0 24 24" class="svgic vx-icon" aria-hidden="true"><ellipse cx="9" cy="5" rx="6" ry="3"/><path d="M3 5v8c0 3 12 4 12 0V5M3 9c0 3 12 4 12 0M3 13v4c0 3 7 4 11 2M15 10c6-1 9 1 6 3-2 2-8 1-8-1M21 13v5c0 2-5 4-8 1v-5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" class="svgic vx-icon" aria-hidden="true"><path d="M4 3h10l5 5v4M14 3v5h5M4 3v18h8"/><circle cx="17" cy="17" r="5"/><path d="M17 14v3l2 1"/></svg>',
  bars: '<svg viewBox="0 0 24 24" class="svgic vx-icon" aria-hidden="true"><path d="M4 20v-7m5 7V8m5 12V4m5 16V1"/></svg>',
  check: '<svg viewBox="0 0 24 24" class="svgic vx-icon" aria-hidden="true"><path d="m4 12 5 5L20 5"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" class="svgic vx-icon" aria-hidden="true"><path d="M5 19 19 5M8 5h11v11"/></svg>'
};
function vexaTitel() {
  return `<header class="vx-heading"><h1 class="vx-h1"><span class="vx-metal">KUHTIQ</span><span class="vx-sr"> Operator – Übersicht</span></h1><div class="vx-operator" aria-hidden="true"><span></span><b>OPERATOR</b><span></span></div><p>Business Control Center</p></header>`;
}
function vexaModule(offenAnz, offenSumme, eingangSumme, jahr, pruefAnz) {
  const kachel = (href, ic, titel, wert, unter) => `<a class="vx-glass vx-kpi" href="${href}"><span class="vx-kpi-label">${ic}<span>${titel}</span></span><strong>${wert}</strong><small>${unter || '&nbsp;'}</small><span class="vx-chev" aria-hidden="true">›</span></a>`;
  return `<div class="vx-actions" role="group" aria-label="Schnellaktionen">
    <button class="vx-glass vx-action vx-active" data-act="new" data-art="rechnung">${VXI.invoice}<span>Rechnung<br> erstellen</span></button>
    <button class="vx-glass vx-action" data-act="new" data-art="angebot">${VXI.addfile}<span>Angebot<br> erstellen</span></button>
    <a class="vx-glass vx-action" href="#/eingang">${VXI.stack}<span>Belege<br> prüfen</span></a>
  </div>
  <div class="vx-metrics">${kachel('#/belege/rechnung', VXI.clock, 'Offene Rechnungen', offenAnz, eur(offenSumme))}${kachel('#/zahlungen', VXI.coin, 'Zahlungseingänge', eingangSumme, jahr)}${kachel('#/eingang', VXI.stack, 'Belege zur Prüfung', pruefAnz === null ? '–' : pruefAnz, pruefAnz === null ? 'wird geladen' : 'Offen')}</div>`;
}
// Offene Vorgänge: nur echte Zustände mit vorhandenen Zielen (keine erfundenen Aufgaben)
function vexaVorgaenge(pruefAnz, offenAnz, zahlAnz) {
  const zeile = (href, ic, text, wert) => `<a class="vx-workrow" href="${href}">${ic}<span>${text}</span><b>${wert}</b></a>`;
  return `<section class="vx-glass vx-sidepanel" aria-label="Offene Vorgänge"><div class="vx-panel-title">${VXI.check}<h2>Offene Vorgänge</h2></div>
    ${zeile('#/eingang', VXI.stack, 'Eingangsbelege prüfen', pruefAnz === null ? '–' : pruefAnz)}${zeile('#/belege/rechnung', VXI.clock, 'Offene Rechnungen', offenAnz)}${zahlAnz ? zeile('#/zahlen', VXI.arrow, 'Rechnungen zu zahlen', zahlAnz) : zeile('#/zahlungen', VXI.coin, 'Zahlungen ansehen', '›')}
    <a class="btn pri vx-full" href="#/eingang">Belege prüfen <span aria-hidden="true">›</span></a></section>`;
}
function vexaFigur() {
  return `<div class="vx-art" aria-hidden="true"><picture><source media="(max-width:720px)" srcset="img/vexa-v3-mobile.webp"><img src="img/vexa-v3.webp" alt="" width="1024" height="1536" decoding="async"></picture></div>
  <div class="vx-vexa-label vx-glass" aria-hidden="true"><div class="vx-metal vx-vexa-name">VEXA</div><div class="vx-wave"></div><p>Dein Business.<br>Unter Kontrolle.</p></div>`;
}
// Kennzahl-Kachel mit Mini-Kurve (eigenes SVG, Farben über CSS-Variablen --spark-*)
let SPARK_ID = 0;
function kpiKachel(titel, wert, reihe, cls = '') { return `<div class="kpi${cls ? ' ' + cls : ''}"><span>${titel}</span><b>${wert}</b>${sparkline(reihe)}</div>`; }
function sparkline(r) {
  if (!r || r.length < 2 || !r.some(v => v)) return '<svg class="spark leer" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="120" y1="30" y2="30"/></svg>';
  const W = 120, H = 34, P = 4, max = Math.max(...r), min = Math.min(0, ...r), id = 'sp' + (++SPARK_ID);
  const pt = r.map((v, i) => [i / (r.length - 1) * W, P + (H - 2 * P) * (1 - (v - min) / ((max - min) || 1))]);
  const linie = pt.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' '), l = pt[pt.length - 1];
  return `<div class="spark-box"><svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="sp-f1"/><stop offset="1" class="sp-f2"/></linearGradient><linearGradient id="${id}l" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="sp-l1"/><stop offset=".55" class="sp-l2"/><stop offset="1" class="sp-l3"/></linearGradient></defs><path d="${linie} L${W} ${H} L0 ${H} Z" fill="url(#${id}f)"/><path d="${linie}" class="sp-linie" stroke="url(#${id}l)" vector-effect="non-scaling-stroke"/></svg><i class="sp-punkt" style="left:${(l[0] / W * 100).toFixed(1)}%;top:${(l[1] / H * 100).toFixed(1)}%"></i></div>`;
}
function niceStep(x) { if (x <= 0) return 250; const p = 10 ** Math.floor(Math.log10(x)), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
function barChart(a, b, kompakt) {
  const W = kompakt ? 440 : 720, H = kompakt ? 200 : 240, L = kompakt ? 44 : 62, B = 24, T = 10, max = Math.max(...a, ...b, 0), step = niceStep(max / 4), top = Math.max(step * 4, step * Math.ceil(max / step));
  const sy = v => T + (H - T - B) * (1 - Math.max(0, v) / top), cw = (W - L) / 12, bw = cw * 0.32;
  let g = ''; for (let v = 0; v <= top + 0.001; v += step) g += `<line x1="${L}" x2="${W}" y1="${sy(v)}" y2="${sy(v)}" class="gl"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end" class="ax">${v >= 1000 ? fmt(v / 1000, 1).replace(/,0$/, '') + ' Tsd.' : fmt(v, 0)}</text>`;
  const bars = MON.map((m, i) => { const x = L + i * cw + cw / 2; return `<rect x="${x - bw - 1}" y="${sy(a[i])}" width="${bw}" height="${sy(0) - sy(a[i])}" rx="2" class="ba"><title>${m}: Umsatz netto ${eur(a[i])}</title></rect><rect x="${x + 1}" y="${sy(b[i])}" width="${bw}" height="${sy(0) - sy(b[i])}" rx="2" class="bb"><title>${m}: Zahlungseingang ${eur(b[i])}</title></rect><text x="${x}" y="${H - 6}" text-anchor="middle" class="ax">${m}</text>`; }).join('');
  const defs = '<defs><linearGradient id="kq-ga" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="ga1"/><stop offset=".4" class="ga2"/><stop offset="1" class="ga3"/></linearGradient><linearGradient id="kq-gb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="gb1"/><stop offset=".45" class="gb2"/><stop offset="1" class="gb3"/></linearGradient></defs>';
  return `<svg viewBox="0 0 ${W} ${H}" class="chart${kompakt ? ' vx-chart-svg' : ''}" role="img" aria-label="Umsatz und Zahlungseingang je Monat">${defs}${g}${bars}</svg>`;
}
