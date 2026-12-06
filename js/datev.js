/* KUHTIQ Operator – DATEV Upload Mail und Wochenabschluss (ab 1.25.8, braucht Server v13).
   Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html.
   Alles bleibt ausgeblendet, bis der Server v13 meldet (DATEV zusätzlich erst mit mindestens einer Adresse).
   Die DATEV-Empfangsadressen liegen nur im eigenen Google-Server (Skript-Eigenschaften), nie in der App-Datei. */
'use strict';

// ---------- Server-Version (einmal je Sitzung) ----------
const SV = { version: null, laeuft: null };
function srvVersion() {
  if (!srvOk()) return Promise.resolve(0);
  if (SV.version !== null) return Promise.resolve(SV.version);
  if (!SV.laeuft) SV.laeuft = srv('ping').then(j => (SV.version = Number(j.version) || 0)).catch(() => 0).finally(() => { SV.laeuft = null; });
  return SV.laeuft;
}

// ---------- DATEV Upload Mail ----------
const DATEV = { geladen: false, laedt: false, adressen: {}, freitag: false, absender: '', absenderOk: false, err: '' };
const datevAktiv = () => DATEV.geladen && Object.keys(DATEV.adressen).length > 0;
async function datevLaden(neu) {
  if (!srvOk() || DATEV.laedt || (DATEV.geladen && !neu)) return false;
  DATEV.laedt = true;
  try {
    if ((await srvVersion()) < 13) return false;
    const j = await srv('datevEinstellungen', {});
    Object.assign(DATEV, { geladen: true, adressen: j.adressen || {}, freitag: !!j.freitag, absender: j.absender || '', absenderOk: !!j.absenderOk, err: '' });
    return true;
  } catch (e) { DATEV.err = e.message; return false; }
  finally { DATEV.laedt = false; }
}
// Im Reiter „Bereit für DATEV“: nach dem Laden einmal neu zeichnen, damit der Knopf erscheint.
function datevImEingang() { if (!DATEV.geladen) datevLaden().then(neu => { if (neu && datevAktiv() && location.hash.startsWith('#/eingang') && $('#modal').hidden) route(); }); }
function datevBannerHtml() {
  if (!datevAktiv()) return `<div class="banner">Nach dem Hochladen zu DATEV Unternehmen online: Belege anhaken und <button class="btn sm pri" data-act="ein-hoch">Als hochgeladen markieren</button> <button class="btn sm" data-act="ein-alle">alle an/aus</button><br><span class="small muted">Sie wandern dann nach „3 Hochgeladen › Jahr › Quartal › Belegtyp“.</span></div>`;
  // Ab Server v19: erfolgreich gesendet = erledigt, der Beleg liegt danach unter „Bei DATEV“ (Entscheidung Kai 06.12.).
  if (SV.version >= 19) return `<div class="banner"><span>Belege anhaken (oben links alle auf einmal – oder gar keinen, dann gehen alle) und <button class="btn sm pri" data-act="datev-senden">An DATEV senden</button> <button class="btn sm" data-act="ein-alle">alle an/aus</button> – je Beleg eine Mail an die Upload-Mail-Adresse des Belegtyps; danach liegen sie unter „Bei DATEV“.<br><span class="small muted">Kommt etwas nicht an, schickt DATEV eine Fehler-Mail. Belege mit „von Hand zu DATEV“ (XML/Bilder) selbst in DATEV hochladen und dann <button class="btn sm" data-act="ein-hoch">Als hochgeladen markieren</button></span></span></div>`;
  return `<div class="banner"><span>Belege anhaken und <button class="btn sm pri" data-act="datev-senden">An DATEV senden</button> – je Beleg eine Mail an die Upload-Mail-Adresse des Belegtyps. Sind sie in DATEV Unternehmen online angekommen: anhaken und <button class="btn sm" data-act="ein-hoch">Als übernommen markieren</button> <button class="btn sm" data-act="ein-alle">alle an/aus</button><br><span class="small muted">„gesendet“ heißt noch nicht übernommen – erst „Als übernommen markieren“ legt sie nach „3 Hochgeladen“.</span></span></div>`;
}
function datevChip(e) {
  const d = e.datev; if (!d) return '';
  if (d.status === 'versendet') return ` <span class="chip offen" title="${esc('gesendet am ' + dde(String(d.versendetAm || '').slice(0, 10)) + ' an ' + (d.an || ''))}">an DATEV gesendet</span>`;
  if (d.status === 'uebernommen') return d.versendetAm ? ` <span class="chip bezahlt" title="${esc('gesendet am ' + dde(String(d.versendetAm).slice(0, 10)) + ' an ' + (d.an || ''))}">an DATEV gesendet</span>` : '';
  if (d.vonHand) return ` <span class="chip pruefen" title="${esc('DATEV Upload Mail nimmt nur PDF/TIF: ' + d.vonHand)}">von Hand zu DATEV</span>`;
  const f = (d.protokoll || []).slice(-1)[0];
  return f && f.aktion === 'Fehler' ? ` <span class="chip storniert" title="${esc(f.text || '')}">DATEV-Fehler</span>` : '';
}
async function datevSendenKnopf() {
  // Ab 1.29.2: nichts angehakt = alle aus „Bereit für DATEV“ anbieten.
  const bereit = (EIN.liste || []).filter(x => x.status === 'geprueft' && istBeleg(x) && !x._speichert);
  let l = bereit.filter(x => EINAUSW.has(x.id));
  if (!l.length) { if (!bereit.length) return toast('Keine Belege unter „Bereit für DATEV“.', true); l = bereit; }
  const ohne = l.filter(x => !DATEV.adressen[x.typ]), schon = l.filter(x => x.datev && x.datev.status === 'versendet');
  let erneut = false;
  if (schon.length) erneut = confirm(`${schon.length} der angehakten Belege wurde${schon.length === 1 ? '' : 'n'} schon an DATEV gesendet.\n\nOK = trotzdem noch einmal senden, Abbrechen = diese auslassen.`);
  const hand = l.filter(x => x.datev && x.datev.vonHand);
  const ids = l.filter(x => DATEV.adressen[x.typ] && !hand.includes(x) && (erneut || !schon.includes(x))).map(x => x.id);
  if (!ids.length && hand.length) return toast('Diese Belege bitte von Hand in DATEV hochladen (Upload Mail nimmt nur PDF/TIF).', true);
  if (!ids.length) return toast(ohne.length ? 'Für diese Belegtypen ist noch keine DATEV-Adresse eingetragen (Einstellungen › DATEV Upload Mail).' : 'Nichts zu senden.', true);
  if (!confirm(`${ids.length} Beleg${ids.length === 1 ? '' : 'e'} an DATEV senden?${ohne.length ? `\n\n${ohne.length} ohne DATEV-Adresse für ihren Belegtyp werden ausgelassen.` : ''}${hand.length ? `\n\n${hand.length} müssen von Hand hochgeladen werden (kein PDF/TIF) und werden ausgelassen.` : ''}`)) return;
  // Ab 1.29.2 in Paketen zu 5: Fortschritt sichtbar, Liste wird zwischendurch aktualisiert.
  const erg = []; let fehler = null;
  for (let i = 0; i < ids.length; i += 5) {
    toast(`Wird an DATEV gesendet … ${Math.min(i + 5, ids.length)} von ${ids.length}`);
    try { const j = await srv('datevSenden', { ids: ids.slice(i, i + 5), erneut }); erg.push(...j.ergebnis); einListeUebernehmen(j.liste); route(); if (j.ergebnis.some(x => /Tageslimit/.test(x.err || ''))) break; }
    catch (err) { fehler = err; break; }
  }
  EINAUSW = new Set(); route();
  if (fehler && !erg.length) return toast('Senden an DATEV fehlgeschlagen: ' + fehler.message, true);
  try {
    const gut = erg.filter(x => x.ok).length, schlecht = erg.filter(x => !x.ok);
    if (fehler) schlecht.push({ err: 'abgebrochen: ' + fehler.message });
    if (gut) setTimeout(oneDriveSpiegeln, 300);
    toast(`${gut} an DATEV gesendet` + (gut && SV.version >= 19 ? ' – liegen jetzt unter „Bei DATEV“.' : '.') + (schlecht.length ? ` ${schlecht.length} nicht: ${[...new Set(schlecht.map(x => x.err))].join('; ')}` : ''), !!schlecht.length);
  } catch (err) { toast('Senden an DATEV fehlgeschlagen: ' + err.message, true); }
}
// Einstellungen › DATEV Upload Mail + Wochenmail (Inhalt wird nachgeladen)
async function datevEinstellungenZeigen() {
  const box = $('#datevbox'); if (!box) return;
  if (!srvOk()) { box.innerHTML = ''; return; }
  const v = await srvVersion();
  if (!$('#datevbox')) return;
  if (v < 13) { box.innerHTML = `<h2>DATEV Upload Mail &amp; Wochenabschluss</h2><div class="card small muted">Braucht das Server-Update (v13). Bis dahin wie bisher von Hand hochladen.</div>`; return; }
  await datevLaden(true);
  let woche = null; try { woche = await srv('wochenabschluss', {}); } catch { }
  if (!$('#datevbox')) return;
  box.innerHTML = `<h2>DATEV Upload Mail</h2><div class="card">
    ${DATEV.err ? `<div class="banner err"><span>${esc(DATEV.err)}</span></div>` : ''}
    <p class="small muted" style="margin-top:0">In DATEV Unternehmen online: Belegübersicht › Einstellungen › Upload Mail › Konfigurieren. Dort je Belegtyp die Empfangsadresse kopieren und hier eintragen. Die Adressen werden nur im eigenen Google-Server gespeichert. Leer lassen = dieser Belegtyp wird nicht gesendet.</p>
    <div class="grid g2">${einTypen().map(t => `<div><label>${esc(t)}</label><input type="email" data-datev="${esc(t)}" value="${esc(DATEV.adressen[t] || '')}" placeholder="Adresse aus DATEV" autocomplete="off"></div>`).join('')}</div>
    <div class="grid g2" style="margin-top:10px"><div><label>Freitags um 7 Uhr automatisch senden</label><select data-act="datev-freitag"><option value="0" ${DATEV.freitag ? '' : 'selected'}>aus (nur per Knopf)</option><option value="1" ${DATEV.freitag ? 'selected' : ''}>an – alles aus „Bereit für DATEV“</option></select></div>
    <div class="small ${DATEV.absenderOk ? 'muted' : ''}" style="align-self:end">${DATEV.absenderOk ? '✓ Absender ' + esc(DATEV.absender) + ' ist eingerichtet. In DATEV muss er als Absender bestätigt sein.' : '⚠ Absender ' + esc(DATEV.absender || 'operator@') + ' ist im Google-Konto nicht als „Senden als“-Adresse eingerichtet – Senden geht erst danach.'}</div></div>
    <p style="margin-bottom:0"><button class="btn pri" data-act="datev-speichern">DATEV-Adressen speichern</button></p></div>
  <h2>Wochenabschluss</h2><div class="card grid g2">
    <div><label>Wochenmail freitags um 7 Uhr</label><select data-act="woche-an"><option value="1" ${!woche || woche.an ? 'selected' : ''}>an</option><option value="0" ${woche && !woche.an ? 'selected' : ''}>aus</option></select></div>
    <div class="small muted" style="align-self:end">Geht nur an dein eigenes Konto. Betreff ohne Beträge. Test: Übersicht › Wochenabschluss › „Wochenmail jetzt senden“.</div></div>`;
}
async function datevSpeichern() {
  const adressen = {}; document.querySelectorAll('[data-datev]').forEach(i => { if (i.value.trim()) adressen[i.dataset.datev] = i.value.trim(); });
  try { const j = await srv('datevEinstellungen', { adressen }); Object.assign(DATEV, { geladen: true, adressen: j.adressen || {}, err: '' }); toast(Object.keys(DATEV.adressen).length + ' DATEV-Adresse(n) gespeichert.'); datevEinstellungenZeigen(); }
  catch (e) { toast(e.message, true); }
}
async function datevFreitag(an) { try { const j = await srv('datevEinstellungen', { freitag: an }); DATEV.freitag = !!j.freitag; toast(an ? 'Freitags werden bereite Belege automatisch an DATEV gesendet.' : 'Automatisches Senden aus.'); } catch (e) { toast(e.message, true); } }

// ---------- Wochenabschluss ----------
// Kundenrechnungen rechnet die App (die Daten liegen hier) und meldet sie dem Server für die Freitagsmail.
function kundenKennzahlen() {
  const re = DB.data.belege.filter(b => b.status !== 'entwurf' && istRechnung(b) && offenBetrag(b) > 0.005), ueber = re.filter(b => zahlStatus(b) === 'ueberfaellig');
  const s = l => r2(l.reduce((x, b) => x + offenBetrag(b), 0));
  return { offen: re.length, offenSumme: s(re), ueberfaellig: ueber.length, ueberfaelligSumme: s(ueber) };
}
let KZ_GEMELDET = 0;
async function kennzahlenMelden(sofort) {
  if (!srvOk() || (!sofort && Date.now() - KZ_GEMELDET < 30 * 60e3)) return;
  if ((await srvVersion()) < 13) return;
  try { await srv('kennzahlen', { kennzahlen: kundenKennzahlen() }); KZ_GEMELDET = Date.now(); } catch { }
}
const WOCHE = { daten: null, laedt: false, err: '' };
function wocheKachelHtml() {
  if (!srvOk() || SV.version === null || SV.version < 13) { if (srvOk() && SV.version === null) srvVersion().then(v => { if (v >= 13 && location.hash.startsWith('#/uebersicht')) route(); }); return ''; }
  if (!WOCHE.daten && !WOCHE.laedt && !WOCHE.err) { WOCHE.laedt = true; srv('wochenabschluss', {}).then(j => { WOCHE.daten = j.zahlen; }).catch(e => { WOCHE.err = e.message; }).finally(() => { WOCHE.laedt = false; if (location.hash.startsWith('#/uebersicht') && $('#modal').hidden) route(); }); }
  const z = WOCHE.daten, k = kundenKennzahlen();
  const zeile = (t, w, warn) => `<div class="zrow"><span>${t}</span><span class="mono${warn ? ' warnwert' : ''}">${w}</span></div>`;
  return `<h2>Wochenabschluss</h2><div class="card">${WOCHE.err ? `<div class="small muted">Nicht ladbar: ${esc(WOCHE.err)}</div>` : !z ? '<div class="small muted">Wird geladen …</div>' : `
    ${zeile('Neu eingegangen (7 Tage)', z.neu)}${zeile('Noch „Zu prüfen“', z.zuPruefen, z.zuPruefen > 0)}
    ${zeile(`Zu zahlen bis ${WTAGE[zahlTag()]}, ${dde(z.zahltag)}`, `${z.zahlen.anzahl} · ${eur(z.zahlen.summe)}`)}${zeile('Überfällig', z.ueberfaellig.anzahl ? `${z.ueberfaellig.anzahl} · ${eur(z.ueberfaellig.summe)}` : '0', z.ueberfaellig.anzahl > 0)}
    ${zeile('Bereit für DATEV, noch nicht gesendet', z.datevBereit)}${zeile('An DATEV gesendet, noch nicht unter „Bei DATEV“', z.datevVersendet, z.datevVersendet > 0)}
    ${zeile('Fehlende Belege offen', z.fehlend, z.fehlend > 0)}${zeile('Offene Kundenrechnungen', `${k.offen} · ${eur(k.offenSumme)}`)}${zeile('davon überfällig', k.ueberfaellig ? `${k.ueberfaellig} · ${eur(k.ueberfaelligSumme)}` : '0', k.ueberfaellig > 0)}`}
    <p style="margin-bottom:0"><button class="btn sm" data-act="woche-senden">Wochenmail jetzt senden</button> <span class="small muted">geht nur an dein eigenes Konto</span></p></div>`;
}
async function wochenmailJetzt() {
  if (!confirm('Wochenmail jetzt an dein eigenes Konto senden (Test)?')) return;
  try { await kennzahlenMelden(true); const j = await srv('wochenabschluss', { senden: true }); WOCHE.daten = j.zahlen; route(); toast('Wochenmail gesendet.'); }
  catch (e) { toast('Wochenmail fehlgeschlagen: ' + e.message, true); }
}
async function wocheAn(an) { try { await srv('wochenabschluss', { an }); toast(an ? 'Wochenmail freitags an.' : 'Wochenmail aus.'); } catch (e) { toast(e.message, true); } }
