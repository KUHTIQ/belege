/* KUHTIQ Operator – Systemzustand (ab 1.34.0, Paket A Teil 2: M-A05, M-A10; braucht Server v24).
   Klassisches Script (kein Modul): alle Dateien teilen sich die globalen Namen, Reihenfolge siehe index.html.
   Zeigt je Routine ein Lebenszeichen als Ampel mit Text: grün = Nachweis frisch und fehlerfrei, gelb = verspätet,
   rot = Fehler/gestört/gestoppt, grau = unbekannt (kein oder kein lesbares Lebenszeichen). Grün gibt es nur mit Nachweis.
   Gestoppte Windows-Automatik (Datei „Automatik/GESTOPPT <Rechner>.txt“ im OneDrive-Projektordner) bleibt sichtbar, bis sie aufgehoben ist.
   Rechnernamen stammen von den Rechnern selbst und gelten nur als „angegeben“. */
'use strict';

const SYS = { zustand: null, zeit: 0, err: '', gestoppt: [], laeuft: null, pruefung: null };
const SYS_MIN = 6e4, SYS_STD = 36e5;
// Grenzen (Minuten): bis „gruen“ grün, bis „gelb“ gelb, darüber rot. Windows: bis „gelb“ gelb (Rechner aus), darüber grau (veraltet).
const SYS_GRENZEN = { sammeln: { gruen: 35, gelb: 120 }, taeglich: { gruen: 26 * 60, gelb: 50 * 60 }, sicherung: { gruen: 26 * 60, gelb: 50 * 60 }, aufraeumen: { gruen: 26 * 60, gelb: 50 * 60 }, windows: { gruen: 45, gelb: 24 * 60 } };
const SYS_RANG = { rot: 3, grau: 2, gelb: 1, gruen: 0 };
const SYS_WORT = { gruen: 'in Ordnung', gelb: 'verspätet', rot: 'gestört', grau: 'unbekannt' };

function sysAlter(iso, jetzt) { const t = Date.parse(iso || ''); return isNaN(t) ? null : Math.max(0, (jetzt - t) / SYS_MIN); }
function sysDauer(min) { return min === null ? '–' : min < 90 ? Math.round(min) + ' Min.' : min < 48 * 60 ? Math.round(min / 60) + ' Std.' : Math.round(min / 1440) + ' Tagen'; }
function sysZeit(iso) { const d = new Date(iso); return isNaN(d) ? '–' : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }

// Reine Bewertung (ohne Seiteneffekte, testbar): z = Antwort „systemzustand“, gestoppt = [{ rechner, text }], jetzt = ms.
// stoppBekannt = false: gestoppte Rechner sind auf diesem Gerät nicht prüfbar (kein OneDrive-Ordner) → ausdrücklich „unbekannt“.
function systemBewerten(z, gestoppt, jetzt, stoppBekannt = true) {
  const zeilen = [];
  const routine = (key, name) => {
    const l = z.lauf && z.lauf[key], g = SYS_GRENZEN[key];
    if (!l || typeof l !== 'object') return zeilen.push({ key, name, ampel: 'grau', text: 'unbekannt – noch kein Lebenszeichen' });
    const a = sysAlter(l.zeit, jetzt);
    if (a === null) return zeilen.push({ key, name, ampel: 'grau', text: 'unbekannt – Lebenszeichen nicht lesbar' });
    const seit = 'letzter Lauf ' + sysZeit(l.zeit) + (l.dauer !== undefined ? ' (' + (Math.round(l.dauer / 100) / 10).toLocaleString('de-DE') + ' s)' : '');
    if (!l.ok) return zeilen.push({ key, name, ampel: 'rot', text: 'Fehler beim ' + seit + (l.fehler ? ': ' + l.fehler : '') });
    if (key === 'sicherung' && l.abweichungen) return zeilen.push({ key, name, ampel: 'rot', text: l.abweichungen + ' Abweichung(en) bei der Manifest-Prüfung – ' + seit });
    // Korrektur Gegenprüfung: Grün für die Sicherung nur mit Nachweis „vollständig + geprüft“; fehlende Schreibsperre oder Warnung → gelb.
    if (key === 'sicherung' && (l.vollstaendig !== true || !(l.geprueft > 0))) return zeilen.push({ key, name, ampel: 'rot', text: 'keine vollständige, geprüfte Sicherung nachgewiesen – ' + seit });
    const zusatz = key === 'sicherung' ? (l.ordner ? ' · ' + l.ordner : '') + (l.fehlen ? ' · ' + l.fehlen + ' nicht vorhanden' : '') + (l.aufraeumen === 'ausgesetzt' ? ' · Aufräumen ausgesetzt' : '') : key === 'aufraeumen' && l.sperren !== undefined ? ' · ' + l.sperren + ' alte Tagessperren entfernt' : '';
    if (key === 'sicherung' && (l.schreibsperre === false || l.warnungen) && a <= g.gelb) return zeilen.push({ key, name, ampel: 'gelb', text: (l.schreibsperre === false ? 'ohne Schreibsperre' : '') + (l.schreibsperre === false && l.warnungen ? ' · ' : '') + (l.warnungen || '') + ' – ' + seit + zusatz });
    if (a <= g.gruen) return zeilen.push({ key, name, ampel: 'gruen', text: seit + zusatz });
    if (a <= g.gelb) return zeilen.push({ key, name, ampel: 'gelb', text: 'verspätet: ' + seit + ', vor ' + sysDauer(a) });
    zeilen.push({ key, name, ampel: 'rot', text: 'gestört: seit ' + sysDauer(a) + ' kein Lauf (' + seit + ')' });
  };
  routine('sammeln', 'Einsammeln (alle 15 Min.)');
  routine('taeglich', '7-Uhr-Routine');
  routine('sicherung', 'Tagessicherung + Manifest');
  routine('aufraeumen', 'Aufräumen');
  // Windows-Automatik: je Rechner eine Zeile; für die Gesamtampel zählt der Wächter insgesamt.
  const win = z.windows || {}, namen = [...new Set(Object.keys(win).concat(gestoppt.map(g => g.rechner)))].sort(), rechner = [];
  for (const n of namen) {
    const w = win[n], g = gestoppt.find(x => x.rechner === n), a = w ? sysAlter(w.zeit, jetzt) : null, G = SYS_GRENZEN.windows;
    let ampel, text, hinweis = false;
    if (g) { ampel = 'rot'; text = 'GESTOPPT – ' + (g.text || 'falscher Schlüssel') + ' · Abhilfe: auf diesem Rechner „Automatik › Einrichten.cmd“ ausführen'; }
    else if (!w || a === null) { ampel = 'grau'; text = 'unbekannt – kein Lebenszeichen' + (stoppBekannt ? '' : ' · Stoppzustand unbekannt'); }
    else if (!w.ok) { ampel = 'rot'; text = 'Fehler beim letzten Lauf ' + sysZeit(w.zeit) + (w.warnung ? ': ' + w.warnung : ''); }
    else if (a > G.gelb) { ampel = 'grau'; text = 'veraltet – letztes Lebenszeichen vor ' + sysDauer(a) + ' (Rechner aus, gestoppt oder Automatik nicht eingerichtet)' + (stoppBekannt ? '' : ' · Stoppzustand unbekannt'); }
    else if (w.abweichungen) { ampel = 'gelb'; hinweis = true; text = w.abweichungen + ' Abweichung(en) Drive ↔ OneDrive (siehe „Automatik › Abweichungen " + n + ".txt“) · letzter Lauf ' + sysZeit(w.zeit); }
    else if (w.warnung) { ampel = 'gelb'; hinweis = true; text = w.warnung + ' · letzter Lauf ' + sysZeit(w.zeit); }
    else if (a > G.gruen) { ampel = 'gelb'; text = 'letzter Lauf vor ' + sysDauer(a) + ' (Rechner vermutlich aus)'; }
    else { ampel = 'gruen'; text = 'letzter Lauf ' + sysZeit(w.zeit) + ' · ' + (w.belege || 0) + ' Belege geprüft' + (w.sicherung ? ' · Sicherung ' + w.sicherung + ' in OneDrive' : ''); }
    rechner.push({ key: 'win:' + n, name: 'Windows „' + n + '“ (angegeben)', ampel, text, unter: true, hinweis });
  }
  let wAmpel = 'grau', wText = 'kein Rechner meldet sich – Windows-Automatik auf PC/Laptop einrichten';
  if (rechner.some(r => r.ampel === 'rot')) { wAmpel = 'rot'; wText = rechner.filter(r => r.ampel === 'rot').length + ' Rechner gestoppt oder mit Fehler'; }
  else if (rechner.some(r => r.ampel === 'gruen')) { wAmpel = rechner.some(r => r.hinweis) ? 'gelb' : 'gruen'; wText = rechner.filter(r => r.ampel === 'gruen').length + ' von ' + rechner.length + ' Rechner(n) aktuell – bestätigt nur, dass mindestens ein Rechner arbeitet, nicht den Zustand aller Geräte' + (stoppBekannt ? '' : ' · Stoppzustand der übrigen unbekannt (hier nicht prüfbar)'); }
  else if (rechner.some(r => r.ampel === 'gelb')) { wAmpel = 'gelb'; wText = 'kein Rechner in den letzten 45 Min. – vermutlich alle aus'; }
  zeilen.push({ key: 'windows', name: 'Windows-Automatik (Wächter)', ampel: wAmpel, text: wText }, ...rechner);
  // Fehlerprotokoll und Fehlversuche
  if (z.fehler24 === null || z.fehler24 === undefined) zeilen.push({ key: 'fehler', name: 'Fehlerprotokoll', ampel: 'grau', text: 'unbekannt – nicht lesbar' });
  else zeilen.push({ key: 'fehler', name: 'Fehlerprotokoll', ampel: z.fehler24 ? 'gelb' : 'gruen', text: z.fehler24 ? z.fehler24 + ' neue Zeile(n) in 24 Std. (Google Drive › KUHTIQ Belege › Fehlerprotokoll.txt)' : 'keine neuen Fehler in 24 Std.' });
  const fv = z.fehlversuche || {};
  zeilen.push({ key: 'zugriff', name: 'Zugriffe mit falschem Schlüssel', ampel: fv.stunde >= 25 ? 'rot' : fv.stunde > 0 ? 'gelb' : 'gruen', text: (fv.stunde ? fv.stunde + ' in der letzten Stunde (' + sysZeit(fv.erster) + ' – ' + sysZeit(fv.letzter) + ')' : 'keine in der letzten Stunde') + ' · Erkennungshinweis aus dem Zwischenspeicher, kein vollständiger Nachweis' });
  const gesamt = zeilen.filter(r => !r.unter).reduce((m, r) => SYS_RANG[r.ampel] > SYS_RANG[m] ? r.ampel : m, 'gruen');
  return { gesamt, zeilen, datevFreitag: !!z.datevFreitag };
}

// Gestoppte Rechner aus dem OneDrive-Projektordner lesen (nur am PC/Laptop mit verbundenem Ordner).
async function sysGestopptLesen() {
  if (!FS.ok || !FS.handle) return { bekannt: false, liste: [] };
  try {
    const d = await FS.handle.getDirectoryHandle('Automatik'), liste = [];
    for await (const [n, h] of d.entries()) {
      const m = /^GESTOPPT (.+)\.txt$/i.exec(n); if (!m || h.kind !== 'file') continue;
      let text = ''; try { text = (await (await h.getFile()).text()).split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 2).join(' · ').slice(0, 200); } catch { }
      liste.push({ rechner: m[1].replace(/[^\w-]/g, '').slice(0, 40), text });
    }
    return { bekannt: true, liste };
  } catch (e) { return { bekannt: e && e.name === 'NotFoundError', liste: [] }; }
}

async function systemLaden(neu) {
  if (!neu && SYS.zustand && Date.now() - SYS.zeit < 10 * SYS_MIN) return SYS;
  if (SYS.laeuft) return SYS.laeuft;
  SYS.laeuft = (async () => {
    const g = await sysGestopptLesen(); SYS.gestoppt = g.liste; SYS.gestopptBekannt = g.bekannt;
    if (!srvOk()) { SYS.zustand = null; SYS.err = 'Abgleich nicht eingerichtet – Server-Zustand unbekannt.'; }
    else if ((await srvVersion()) < 24) { SYS.zustand = null; SYS.err = 'Braucht das Server-Update v24 (Paket A Teil 2).'; }
    else { try { SYS.zustand = (await srv('systemzustand')).zustand; SYS.err = ''; } catch (e) { SYS.zustand = null; SYS.err = 'Server nicht erreichbar – Zustand unbekannt (' + e.message + ').'; } }
    SYS.zeit = Date.now(); return SYS;
  })().finally(() => { SYS.laeuft = null; });
  return SYS.laeuft;
}
function sysErgebnis() {
  if (SYS.zustand) return systemBewerten(SYS.zustand, SYS.gestoppt, Date.now(), !!SYS.gestopptBekannt);
  const zeilen = [{ key: 'server', name: 'Server', ampel: 'grau', text: SYS.err || 'unbekannt' }];
  SYS.gestoppt.forEach(g => zeilen.push({ key: 'win:' + g.rechner, name: 'Windows „' + g.rechner + '“ (angegeben)', ampel: 'rot', text: 'GESTOPPT – ' + (g.text || '') + ' · Abhilfe: „Automatik › Einrichten.cmd“' }));
  return { gesamt: SYS.gestoppt.length ? 'rot' : 'grau', zeilen, datevFreitag: false };
}
const sysPunkt = a => `<span class="dot ${a === 'gruen' ? 'ok' : a === 'rot' ? 'rot' : a === 'grau' ? 'grau' : ''}"></span>`;

// Einstellungen › Systemzustand (Inhalt wird nachgeladen, wie DATEV)
async function systemZeigen(neu) {
  const box = $('#systembox'); if (!box) return;
  await systemLaden(neu);
  if (!$('#systembox')) return;
  const e = sysErgebnis(), p = SYS.pruefung;
  box.innerHTML = `<h2>Systemzustand</h2><div class="card">
    <p style="margin-top:0">${sysPunkt(e.gesamt)}<b>Gesamt: ${SYS_WORT[e.gesamt]}</b> <span class="small muted">· geprüft ${sysZeit(new Date(SYS.zeit).toISOString())}</span></p>
    <table class="sys"><tbody>${e.zeilen.map(r => `<tr data-sys="${esc(r.key)}" data-ampel="${r.ampel}"><td${r.unter ? ' style="padding-left:18px"' : ''}>${sysPunkt(r.ampel)}${esc(r.name)}</td><td class="small"><b>${SYS_WORT[r.ampel]}</b> – ${esc(r.text)}</td></tr>`).join('')}</tbody></table>
    ${!SYS.gestopptBekannt && FS.supported ? '<p class="small muted">Gestoppte Windows-Rechner sind nur mit verbundenem OneDrive-Projektordner sichtbar.</p>' : !FS.supported ? '<p class="small muted">Auf diesem Gerät ohne OneDrive-Ordner: ein gestoppter Windows-Rechner erscheint hier als „veraltet“, sobald sein Lebenszeichen älter als 24 Std. ist.</p>' : ''}
    <p class="small muted">DATEV-Freitags-Automatik: <b>${e.datevFreitag ? 'an' : 'aus'}</b> · Grün nur mit frischem, fehlerfreiem Lebenszeichen; fehlende oder veraltete Angaben stehen als „unbekannt“.</p>
    ${p ? `<p class="small" data-sys-pruefung="1">${p.err ? '⚠ Prüfung fehlgeschlagen: ' + esc(p.err) : p.abweichungen.length ? '⚠ <b>' + p.abweichungen.length + ' Abweichung(en)</b> in den letzten ' + p.geprueft + ' Tagessicherungen: ' + esc(p.abweichungen.join('; ')) : !(p.geprueft > 0) || p.ok === false ? '⚠ Keine Tagessicherung geprüft – kein Nachweis.' : '✓ ' + p.geprueft + ' Tagessicherung(en) geprüft – alle Dateien und die Manifest-Kette unverändert.'}${p.warnungen && p.warnungen.length ? ' <b>⚠ ' + esc(p.warnungen.join('; ')) + '</b>' : ''}${p.hinweise && p.hinweise.length ? ' <span class="muted">(' + esc(p.hinweise.join('; ')) + ')</span>' : ''}</p>` : ''}
    <p style="margin-bottom:0"><button class="btn" data-act="system-neu">Neu prüfen</button> ${SYS.zustand ? '<button class="btn" data-act="system-sicherung" title="Prüft die Tagessicherungen in Google Drive gegen ihr Manifest (SHA-256 und Verkettung)">Tagessicherungen prüfen</button>' : ''}</p></div>`;
}
async function systemSicherungPruefen(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Prüfe …'; }
  try { SYS.pruefung = (await srv('sicherungPruefen', { tage: 14 })).ergebnis; } catch (e) { SYS.pruefung = { err: e.message, abweichungen: [] }; }
  systemZeigen(false);
}
// Übersicht: Hinweis nur bei „gestört“ oder gestopptem Rechner (höchstens alle 10 Min. eine Server-Abfrage).
async function systemBanner() {
  await systemLaden(false);
  if (!location.hash.startsWith('#/uebersicht') && location.hash !== '' && location.hash !== '#/') return;
  const e = sysErgebnis(), app = $('#app');
  if (!app || app.querySelector('[data-sysbanner]')) return;
  const gestoppt = e.zeilen.filter(r => r.key.startsWith('win:') && /^GESTOPPT/.test(r.text));
  if (e.gesamt !== 'rot' && !gestoppt.length) return;
  const was = gestoppt.length ? 'Windows-Automatik gestoppt auf ' + gestoppt.map(r => r.name.replace(/^Windows „|“ \(angegeben\)$/g, '')).join(', ') + ' – dort „Automatik › Einrichten.cmd“ ausführen.' : e.zeilen.filter(r => r.ampel === 'rot' && !r.unter).map(r => r.name).join(', ') + ' gestört.';
  app.insertAdjacentHTML('afterbegin', `<div class="banner err" data-sysbanner="1"><span><b>Systemzustand:</b> ${esc(was)}</span><a class="btn sm" href="#/einstellungen">Details</a></div>`);
}
