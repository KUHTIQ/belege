/* KUHTIQ Operator – Zu zahlen (Eingangsrechnungen, SEPA). Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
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
  if (z.status !== 'bezahlt') { z.bezahltAm = ''; z.bezahltBetrag = null; }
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
  const tx = l.map((e, i) => `<CdtTrfTxInf><PmtId><EndToEndId>${x((einRnr(e) || 'BELEG' + (i + 1))).slice(0, 35) || 'NOTPROVIDED'}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${zBetrag(e).toFixed(2)}</InstdAmt></Amt><Cdtr><Nm>${x(e.zahlung.empfaenger || e.lieferant).slice(0, 70)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${String(e.zahlung.iban).replace(/\s/g, '').toUpperCase()}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>${x(e.zahlung.zweck || ('Rechnung ' + einRnr(e))).slice(0, 140)}</Ustrd></RmtInf></CdtTrfTxInf>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09"><CstmrCdtTrfInitn><GrpHdr><MsgId>${id}</MsgId><CreDtTm>${new Date().toISOString().slice(0, 19)}</CreDtTm><NbOfTxs>${l.length}</NbOfTxs><CtrlSum>${summe}</CtrlSum><InitgPty><Nm>${x(F.name)}</Nm></InitgPty></GrpHdr><PmtInf><PmtInfId>${id}-1</PmtInfId><PmtMtd>TRF</PmtMtd><BtchBookg>true</BtchBookg><NbOfTxs>${l.length}</NbOfTxs><CtrlSum>${summe}</CtrlSum><PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf><ReqdExctnDt><Dt>${datum}</Dt></ReqdExctnDt><Dbtr><Nm>${x(F.name)}</Nm></Dbtr><DbtrAcct><Id><IBAN>${String(F.iban).replace(/\s/g, '')}</IBAN></Id></DbtrAcct><DbtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></DbtrAgt><ChrgBr>SLEV</ChrgBr>${tx}</PmtInf></CstmrCdtTrfInitn></Document>`;
}
async function zSepa() {
  const alle = zOffen().filter(e => ZAUSW && ZAUSW.has(e.id) && e.zahlung.iban && e.waehrung !== 'USD' && zBetrag(e) > 0), l = alle.filter(e => ibanOk(e.zahlung.iban));
  if (l.length < alle.length) toast(`${alle.length - l.length} Rechnung(en) mit ungültiger IBAN ausgelassen – bitte IBAN im Beleg prüfen.`, true);
  if (!l.length) return toast('Keine Rechnung mit IBAN ausgewählt.', true);
  const datum = today();
  download(new Blob([sepaDatei(l, datum)], { type: 'application/xml' }), `Sammelueberweisung ${datum} KUHTIQ.xml`);
  if (confirm(`SEPA-Datei mit ${l.length} Überweisung(en) über ${eur(l.reduce((s2, e) => s2 + zBetrag(e), 0))} wurde heruntergeladen (Ausführung ${dde(datum)}).\n\nIm Online-Banking der Kreissparkasse unter „Sammelüberweisung / SEPA-Datei hochladen“ einlesen und freigeben.\n\nJetzt alle ${l.length} als bezahlt (${zahlKonten()[0]}, ${dde(datum)}) dokumentieren?`)) {
    for (const e of l) { const j = await srv('zahlungSetzen', { id: e.id, zahlung: { status: 'bezahlt', bezahltAm: datum, bezahltBetrag: zBetrag(e), konto: zahlKonten()[0] }, eintrag: { aktion: 'bezahlt (SEPA-Datei)', am: datum, betrag: zBetrag(e), konto: zahlKonten()[0] } }); EIN.liste = j.liste; }
    ZAUSW = null; route(); toast(`${l.length} Zahlungen dokumentiert.`);
  }
}
function zCsv() {
  const q = csvZelle;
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
  const ein = worte.length ? (EIN.liste || []).filter(e => passt([e.lieferant, e.betreff, einRnr(e), e.dateiname, e.notiz, e.typ, e.von, fmt(e.betrag), dde(e.datum), e.status === 'aussortiert' ? 'aussortiert' : e.status === 'eigen' ? 'selbst ablegen' : ''].join(' '))).sort((a, b) => b.datum.localeCompare(a.datum)) : [];
  return `<h1>Belege suchen</h1>
  <div class="bar"><input class="search" id="suchq" placeholder="Rechnungsnummer, Kunde, Lieferant, Artikel, Betrag, Datum …" value="${esc(SUCHQ)}" data-f="suchq" style="max-width:none;flex:1"></div>
  ${!worte.length ? '<div class="empty">Suchbegriff eingeben – durchsucht eigene Belege (Angebote, Aufträge, Rechnungen, Spenden) und alle Eingangsbelege.</div>' : `
  <h2>Eigene Belege (${eigene.length})</h2>
  ${eigene.length ? `<table class="list"><thead><tr><th>Nummer</th><th>Kunde</th><th class="hide-m">Art</th><th class="hide-m">Datum</th><th class="r">Brutto</th><th>Status</th></tr></thead><tbody>${eigene.slice(0, 100).map(b => `<tr data-open="${esc(b.id)}"><td class="mono">${esc(b.nummer || 'Entwurf')}</td><td>${esc(kundeName(kundeById(b.kundeId)) || (b.adresse || [])[0] || '—')}</td><td class="hide-m">${ART[b.art]}</td><td class="hide-m">${dde(b.datum)}</td><td class="r mono">${eur(calc(b).brutto)}</td><td>${chipFor(b)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Keine Treffer.</div>'}
  <h2>Eingangsbelege (${ein.length})</h2>
  ${!srvOk() ? '<div class="empty">Eingangsbelege sind erst nach Einrichtung des Abgleichs durchsuchbar.</div>' : !EIN.liste ? '<div class="empty">Eingangsbelege werden geladen …</div>' : ein.length ? `<table class="list"><thead><tr><th>Datum</th><th>Lieferant</th><th class="hide-m">Rechnungsnr.</th><th class="hide-m">Typ</th><th class="r">Betrag</th><th>Status</th></tr></thead><tbody>${ein.slice(0, 100).map(e => `<tr data-ein="${esc(e.id)}"><td class="mono">${dde(e.datum)}</td><td>${esc(e.lieferant)}</td><td class="hide-m mono small">${esc(einRnr(e))}</td><td class="hide-m small">${esc(e.typ || '')}</td><td class="r mono">${einBetrag(e)}</td><td>${e.status === 'geprueft' ? '<span class="chip bezahlt">geprüft</span>' : e.status === 'aussortiert' ? '<span class="chip storniert">aussortiert</span>' : e.status === 'eigen' ? '<span class="chip">selbst ablegen</span>' : '<span class="chip offen">prüfen</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Keine Treffer.</div>'}`}`;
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
