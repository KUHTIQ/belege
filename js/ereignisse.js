/* KUHTIQ Operator – Ereignisse (Eingaben, Klicks). Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html. */
'use strict';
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
  if (el.dataset.act === 'sperre-min') return sperreAktion('sperre-min', el);
  if (el.dataset.act === 'datev-freitag') return datevFreitag(el.value === '1');
  if (el.dataset.act === 'woche-an') return wocheAn(el.value === '1');
  if (el.dataset.act === 'z-tag' || el.dataset.act === 'z-mail' || el.dataset.act === 'z-kal') { const z = { ...(S().zahlen || {}) }; if (el.dataset.act === 'z-tag') z.tag = num(el.value); if (el.dataset.act === 'z-mail') z.mail = el.value === '1'; if (el.dataset.act === 'z-kal') z.kalender = el.value === '1'; S().zahlen = z; await save(); await zahlEinstellungenSenden(true); toast('Gespeichert'); return; }
  if (el.id === 'zkonten') { S().zahlen = { ...(S().zahlen || {}), konten: el.value.split('\n').map(x => x.trim()).filter(Boolean) }; await save(); toast('Konten gespeichert'); return; }
  if (el.dataset.act === 'ka-datei') { const f = el.files && el.files[0]; el.value = ''; if (f) kaDatei(f); return; }
  if (el.dataset.act === 'ka-stichtag') { try { localStorage.setItem('ka-stichtag', el.value || '2026-10-01'); } catch { } toast('Gespeichert – gilt ab der nächsten eingelesenen Datei.'); return; }
  if (el.dataset.act === 'hz-dateien') { const fs = [...(el.files || [])]; el.value = ''; if (fs.length) hzHochladen(fs); return; }
  if (el.dataset.act === 'ein-alle-haken') { const ids = (EIN.liste || []).filter(x => x.status === 'geprueft' && istBeleg(x)).map(x => x.id); EINAUSW = el.checked ? new Set(ids) : new Set(); return route(); }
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

document.addEventListener('click', e => { if (e.target.matches && e.target.matches('[data-sel]')) e.target.select(); });
document.addEventListener('click', async e => {
  const tr = !e.target.closest('[data-act]') && e.target.closest('tr[data-open],tr[data-kunde],tr[data-artikel],tr[data-ein]');
  if (tr && tr.dataset.ein) return einOeffnen(tr.dataset.ein);
  if (tr) { if (tr.dataset.open) location.hash = '#/beleg/' + tr.dataset.open; else if (tr.dataset.kunde) kundeForm(kundeById(tr.dataset.kunde)); else artikelForm(DB.data.artikel.find(a => a.id === tr.dataset.artikel)); return; }
  const btn = e.target.closest('[data-act]'); if (!btn || btn.tagName === 'INPUT') return;
  const act = btn.dataset.act;
  if (act === 'theme') { e.preventDefault(); themeSetzen(btn.dataset.t); return route(); }
  if (act.startsWith('sperre-')) { if (act !== 'sperre-min') { e.preventDefault(); sperreAktion(act, btn); } return; }
  try {
    switch (act) {
      case 'folder': return folderConnect(false);
      case 'od-spiegeln': toast('Lege fehlende Belege im OneDrive-Ordner ab …'); return oneDriveSpiegeln(true);
      case 'folder-new': return folderConnect(true);
      case 'pdf-alle': return pdfAlle(false);
      case 'pdf-drive': return pdfsNachDrive();
      case 'ein-sammeln': return einLaden(true);
      case 'z-bezahlt': { const x = (EIN.liste || []).find(y => y.id === btn.dataset.id); if (x) zBezahltForm(x); return; }
      case 'z-offen': { if (!confirm('Zahlung zurück auf „offen“ setzen?')) return; const e0 = (EIN.liste || []).find(x => x.id === btn.dataset.id); if (!e0) return; einZahlungHintergrund(e0, { id: e0.id, zahlung: { status: 'offen', bezahltAm: '', bezahltBetrag: null }, eintrag: { aktion: 'zurück auf offen', am: today() } }); return route(); }
      case 'z-ausw': { ZAUSW = ZAUSW || new Set(); btn.checked ? ZAUSW.add(btn.dataset.id) : ZAUSW.delete(btn.dataset.id); return; }
      case 'z-sepa': return zSepa();
      case 'z-csv': return zCsv();
      case 'ein-analyse': { btn.disabled = true; btn.textContent = 'Lese …'; try { const f0 = $('#einf'), alt = f0 ? Object.fromEntries(new FormData(f0)) : {}; const j = await srv('eingangAnalyse', { id: btn.dataset.id }); einListeUebernehmen(j.liste); closeModal(); einOeffnen(btn.dataset.id);
        // Eingaben (Art, Belegtyp, Lieferant …) behalten – nur die Zahlungsangaben kommen neu aus der Rechnung.
        const f1 = $('#einf'); if (f1) { ['art', 'typ', 'lieferant', 'rnr', 'datum', 'betrag', 'waehrung', 'notiz', 'label', 'posten'].forEach(k => { if (alt[k] !== undefined && f1.elements[k]) f1.elements[k].value = alt[k]; }); f1.elements.art.dispatchEvent(new Event('change')); f1.elements.typ.dispatchEvent(new Event('change')); }
        toast('Rechnung neu ausgelesen.'); } catch (err) { toast('Auslesen fehlgeschlagen: ' + err.message, true); btn.disabled = false; btn.textContent = 'PDF neu auslesen'; } return; }
      case 'ein-filter': { e.preventDefault(); EIN.filter = btn.dataset.f; return route(); }
      case 'ein-leeren': return einLeeren(btn.dataset.f);
      case 'ein-geleert-zeigen': { EIN.zeigeGeleert = EIN.zeigeGeleert === btn.dataset.f ? '' : btn.dataset.f; return route(); }
      case 'ein-ausw': case 'ein-alle-haken': return;
      case 'ein-alle': { const ids = (EIN.liste || []).filter(x => x.status === 'geprueft' && istBeleg(x)).map(x => x.id); EINAUSW = EINAUSW.size >= ids.length ? new Set() : new Set(ids); return route(); }
      case 'ein-hoch': return einHochgeladen();
      case 'datev-senden': return datevSendenKnopf();
      case 'datev-speichern': return datevSpeichern();
      case 'woche-senden': return wochenmailJetzt();
      case 'ein-hoch-zurueck': { if (!confirm('Beleg zurück nach „Bereit für DATEV“?')) return; const j = await srv('hochgeladen', { ids: [btn.dataset.id], zurueck: true }); einListeUebernehmen(j.liste); closeModal(); route(); setTimeout(oneDriveSpiegeln, 300); toast('Zurück in „Bereit für DATEV“.'); return; }
      case 'ein-nachtrag': location.hash = '#/hinzu'; return;
      case 'ka-filter': { KA.filter = btn.dataset.f; return route(); }
      case 'ka-uebernehmen': return kaUebernehmen(btn.dataset.id);
      case 'ka-kein': return kaKein(btn.dataset.id);
      case 'hz-posten-beleg': { HZ.posten = btn.dataset.id; $('#hzfile')?.click(); return; }
      case 'hz-posten-erledigt': return hzPostenErledigt(btn.dataset.id);
      case 'hz-posten-offen': return hzPostenSetzen(btn.dataset.id, { status: 'offen', belegId: '', erledigtAm: '' });
      case 'hz-posten-neu': return hzPostenForm();
      case 'hz-erledigte': { HZ.zeigeErledigt = !HZ.zeigeErledigt; return route(); }
      case 'hz-beleg': { e.preventDefault(); return einOeffnen(btn.dataset.id); }
      case 'sync': { if (!srvOk()) { location.hash = '#/einstellungen'; setTimeout(srvFeldZeigen, 200); return; } const ok = await syncNow(); toast(ok ? 'Abgleich fertig – Handy und PC sind auf demselben Stand.' : 'Abgleich nicht möglich: ' + SYNC.err, !ok); return; }
      case 'srv-verbinden': return srvVerbinden($('#srvcode').value);
      case 'srv-einfuegen': return linkAusZwischenablage();
      case 'vb-kopieren': { try { await navigator.clipboard.writeText(wartenderLink()); toast('Link kopiert – jetzt KUHTIQ über das Symbol auf dem Home-Bildschirm öffnen.'); } catch { toast('Kopieren nicht möglich – bitte den Link auf dem PC erneut kopieren und schicken.', true); } return; }
      case 'vb-hier': { VERBINDEN_IM_BROWSER = false; if (typeof SPERRE !== 'undefined' && SPERRE.zu) { toast('Bitte zuerst entsperren.'); return route(); } route(); return verbindenWeiter(); }
      case 'vb-verwerfen': { VERBINDEN_WARTET = null; VERBINDEN_IM_BROWSER = false; toast('Verbindungslink verworfen.'); return route(); }
      case 'srv-url': { const u = $('#srvurl').value.trim().replace(/[?#].*$/, ''); if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)) return toast('Bitte die Web-App-URL einfügen (endet auf /exec).', true); const k = await kvGet('serverKeyNeu'); if (!k) return toast('Bitte zuerst den Server-Code kopieren (Schritt 2).', true); return srvVerbinden(u + '#' + k); }
      case 'gs-kopieren': { try { await navigator.clipboard.writeText(await serverCode()); toast('Server-Code kopiert – jetzt im Apps-Script-Editor einfügen.'); } catch { toast('Kopieren nicht möglich – bitte am PC in Chrome/Edge versuchen.', true); } return; }
      case 'link-kopieren': { try { await navigator.clipboard.writeText(geraeteLink()); toast('Link kopiert.'); } catch { toast('Kopieren nicht möglich – Link bitte markieren und kopieren.', true); } return; }
      case 'srv-trennen': { if (!confirm('Dieses Gerät vom Abgleich trennen? Die Daten bleiben auf dem Gerät und in Google Drive erhalten.')) return; SRV = null; await srvSpeichern(null); await kvSet('syncBase', null); SYNC.state = 'aus'; route(); renderSync(); return; }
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
      case 'pdf': { if (CUR.nummer) { const p = await ausgestelltesPdf(CUR); download(p.blob, p.name); if (p.quelle === 'rekonstruktion') toast('Hinweis: kein Original-PDF gefunden – heruntergeladen wurde eine Rekonstruktion mit den heutigen Einstellungen.', true); return; } const blob = await pdfBlob(CUR); const ok = await storePdf(CUR, blob); download(blob, pdfName(CUR)); if (ok) toast('PDF im OneDrive-Ordner gespeichert'); return; }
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
        if (!testmodus()) return toast('Löschen ist nur im Testmodus auf einem nicht verbundenen Gerät möglich – nichts gelöscht.', true);
        const n = DB.data.belege.length;
        if (prompt(`Wirklich alle ${n} Belege auf allen Geräten löschen und die Nummern neu starten?\n\nZum Bestätigen bitte LÖSCHEN eintippen:`) !== 'LÖSCHEN') return toast('Abgebrochen – nichts gelöscht.');
        download(new Blob([JSON.stringify(DB.data, null, 1)], { type: 'application/json' }), `kuhtiq-sicherung-vor-loeschen-${today()}.json`);
        const y = new Date().getFullYear();
        DB.data.belege = [];
        for (const z of Object.values(S().nummern.zaehler)) { z.jahr = y; z.naechste = 1; }
        DB.data.testdaten = true; // nie mehr abgleichen (abgleich.js); keine neue Epoche mehr – die hätte beim späteren Verbinden alle Geräte geleert
        await save(); route();
        return toast(`${n} Belege gelöscht. Nummern starten wieder bei 0001.`);
      }
      case 'system-neu': return systemZeigen(true);          // ab 1.34.0 (M-A05)
      case 'system-sicherung': return systemSicherungPruefen(btn);
      case 'pdf-bestand': {
        if (!FS.ok && !srvOk()) return toast('Weder OneDrive-Ordner noch Abgleich verbunden – nichts zu prüfen.', true);
        toast('Ausgestellte PDFs werden geprüft …');
        const e = await pdfBestandPruefen(); route();
        return toast(`${e.geprueft} Belege geprüft: ${e.onedrive} im OneDrive-Ordner, ${e.drive} in Google Drive.` + (e.fehlt.length ? ` Ohne Original: ${e.fehlt.join(', ')} (im Beleg gekennzeichnet).` : ' Keiner ohne Original.') + (e.abweichend.length ? ` ACHTUNG – Prüfsumme weicht ab: ${e.abweichend.join(', ')}.` : ''), !!(e.fehlt.length || e.abweichend.length));
      }
      case 'pdf-rekon': {
        const b = CUR; if (!b || !b.nummer) return;
        if (!confirm(`Für ${b.nummer} eine Rekonstruktion mit den heutigen Firmendaten erzeugen?\n\nSie wird als eigene Datei „… (Rekonstruktion ${dde(today())}).pdf“ abgelegt und ersetzt kein Original.`)) return;
        const blob = await pdfBlob(b), by = new Uint8Array(await blob.arrayBuffer()), name = pdfName(b).replace(/\.pdf$/, ` (Rekonstruktion ${today()}).pdf`), pfad = [...pdfPfad(b).slice(0, 2), name], wo = [];
        if (FS.ok) { try { if (!(await gibtsLokal(pfad))) await writePath(pfad, blob); wo.push('OneDrive'); } catch { } }
        if (srvOk()) { try { await srv('pdf', { pfad, b64: bytesB64(by) }); wo.push('Google Drive'); } catch { } }
        (b.rekonstruktionen ||= []).push({ datum: new Date().toISOString(), name, sha256: await sha256Hex(by), abgelegt: wo.join(' und ') || 'nur heruntergeladen' });
        await save(); download(blob, name); route();
        return toast(`Rekonstruktion ${name} erzeugt` + (wo.length ? ' und in ' + wo.join(' und ') + ' abgelegt.' : ' (nur heruntergeladen).'));
      }
      case 'export': { download(new Blob([JSON.stringify(DB.data, null, 1)], { type: 'application/json' }), `kuhtiq-sicherung-${today()}.json`); return; }
      case 'install': { if (INSTALL) { INSTALL.prompt(); INSTALL = null; } return; }
    }
  } catch (err) { console.error(err); toast(err.message, true); }
});

async function preview(b) {
  const p = b.nummer ? await ausgestelltesPdf(b) : { blob: await pdfBlob(b) }; // ab 1.31.0: ausgestellte Belege zeigen das Original
  const url = URL.createObjectURL(p.blob);
  modal(`<div class="bar" style="margin-bottom:10px"><h2 style="margin:0">Vorschau ${esc(b.nummer || '(Entwurf)')}${p.quelle === 'rekonstruktion' ? ' <span class="small muted">(Rekonstruktion – kein Original gefunden)</span>' : ''}</h2><span class="grow"></span><button class="btn" data-m="close">Schließen</button></div><iframe src="${url}"></iframe>`, null, true);
}
async function finalize(b) {
  const probs = [];
  if (!b.kundeId) probs.push('Kein Kunde gewählt.');
  if (!b.positionen.length) probs.push('Keine Positionen.');
  if (b.positionen.some(p => !String(p.name).trim())) probs.push('Eine Position hat keine Bezeichnung.');
  const c = calc(b); if (c.groups.some(g => g.rate === 0) && !String(b.steuerhinweis).trim()) probs.push('Bei 0 % USt. muss der Grund angegeben werden.');
  const F = DB.data.settings.firma || {}; if (b.art !== 'spende' && !String(F.ustid || '').trim() && !String(F.steuernr || '').trim()) probs.push('In den Einstellungen fehlt die USt-IdNr. bzw. Steuernummer der Firma (Pflichtangabe).');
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
  einfrieren(b); // ab 1.31.0 (M-A02)
  await save();
  await nummerSofortAbgleichen(); b = belegById(b.id) || b; if (CUR && CUR.id === b.id) CUR = b;
  const blob = await pdfBlob(b);
  await pdfFesthalten(b, blob);
  const ok = await storePdf(b, blob);
  if (!ok) download(blob, pdfName(b));
  route(); toast(`${ART[b.art]} ${b.nummer} abgeschlossen${ok ? ' – PDF liegt in ' + b.pdfAbgelegt : ' – PDF wurde nur heruntergeladen'}.`);
  preview(b);
}
// Ab 1.31.0 (M-A02): Prüfsumme des ausgestellten PDFs festhalten (einmalig – ein vorhandener Wert wird nie ersetzt)
async function pdfFesthalten(b, blob) {
  if (!b.ausgestellt || (b.ausgestellt.pdf && b.ausgestellt.pdf.sha256)) return;
  const by = new Uint8Array(await blob.arrayBuffer());
  b.ausgestellt.pdf = { sha256: await sha256Hex(by), bytes: by.length, name: pdfName(b), erzeugt: new Date().toISOString() };
  await save();
}
async function storno(b) {
  if (!confirm(`Rechnung ${b.nummer} stornieren?\n\nEs wird eine Stornorechnung mit negativen Beträgen erstellt. Die Original-Rechnung bleibt erhalten.`)) return;
  if (srvOk() && !(await syncNow()) && !confirm(`Der Abgleich mit Google Drive hat nicht geklappt (${SYNC.err}).\n\nTrotzdem stornieren? Es kann eine Nummer doppelt vergeben werden.`)) return;
  b = belegById(b.id) || b;
  if (b.status === 'storniert') { route(); return toast('Diese Rechnung wurde schon storniert.', true); }
  let s = newBeleg('storno');
  Object.assign(s, { kundeId: b.kundeId, adresse: b.adresse, positionen: b.positionen.map(p => ({ ...p, menge: -num(p.menge) })), gesamtrabatt: b.gesamtrabatt, vorgang: b.vorgang, vorgangRechnung: b.nummer, bezugId: b.id, leistungsdatum: b.leistungsdatum || b.datum, steuerhinweis: b.steuerhinweis, bezug: `Storno zur Rechnung ${b.nummer} vom ${dde(b.datum)}`, hinweise: 'Der Betrag wird verrechnet bzw. erstattet.' });
  assignNumber(s); s.status = 'offen'; s.abgeschlossen = new Date().toISOString();
  einfrieren(s); // ab 1.31.0 (M-A02)
  b.status = 'storniert';
  await save();
  await nummerSofortAbgleichen(); const sid = s.id; s = belegById(sid) || s;
  const blob = await pdfBlob(s); await pdfFesthalten(s, blob); if (!(await storePdf(s, blob))) download(blob, pdfName(s));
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
