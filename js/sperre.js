/* KUHTIQ Operator – App-Sperre (ab 1.26.0). Klassisches Script (kein Modul), lädt vor start.js.
   Passwort (PBKDF2-SHA256, nur auf diesem Gerät) und optional Face ID / Fingerabdruck / Windows Hello (WebAuthn, Gerät selbst).
   Einstellungen je Gerät in IndexedDB („sperre“), nie im Abgleich. Entsperrt-Zustand nur in sessionStorage dieses Fensters.
   Hinweis: Die Sperre schützt vor fremdem Zugriff auf ein liegengelassenes Gerät; die gespeicherten Daten selbst sind nicht verschlüsselt. */
'use strict';
const SPERRE = { cfg: null, zu: true, el: null, warte: 0 };
const SP_OFFEN = 'kuhtiq-offen', SP_ITER = 310000, SP_MIN_LEN = 6;
const spB64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const spB64u = b => spB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const spBin = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const spZufall = n => crypto.getRandomValues(new Uint8Array(n));
const spMinuten = () => Math.max(1, +(SPERRE.cfg && SPERRE.cfg.minuten) || 10);

async function spHash(pw, salt, iter) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pw).normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  return spB64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, 256));
}
function spGleich(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function spPwPruefen(pw) { const c = SPERRE.cfg; return !!(c && c.hash) && spGleich(await spHash(pw, spBin(c.salt), c.iter), c.hash); }
async function spCfgSpeichern() { await kvSet('sperre', SPERRE.cfg); }
async function spNeuesPasswort(pw) { const salt = spZufall(16); SPERRE.cfg = Object.assign({ v: 1, minuten: 10, bio: null, fehl: 0 }, SPERRE.cfg || {}, { salt: spB64(salt), iter: SP_ITER, hash: await spHash(pw, salt, SP_ITER), fehl: 0 }); await spCfgSpeichern(); }
function spPwFehler(pw, pw2) { if (String(pw).length < SP_MIN_LEN) return `Bitte mindestens ${SP_MIN_LEN} Zeichen.`; if (pw !== pw2) return 'Die beiden Eingaben stimmen nicht überein.'; return ''; }

// ---------- Face ID / Fingerabdruck / Windows Hello (WebAuthn, ohne Server) ----------
async function spBioMoeglich() { try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; } }
function spBioName() { const u = navigator.userAgent; return /iPhone|iPad|Macintosh/.test(u) ? 'Face ID / Touch ID' : /Windows/.test(u) ? 'Windows Hello' : /Android/.test(u) ? 'Fingerabdruck / Gesicht' : 'Gerätesperre (Biometrie)'; }
// Muss direkt im Klick aufgerufen werden (Safari verlangt eine Nutzeraktion).
async function spBioAnlegen() {
  const c = await navigator.credentials.create({ publicKey: {
    challenge: spZufall(32), rp: { name: 'KUHTIQ Operator' },
    user: { id: spZufall(16), name: 'KUHTIQ Operator', displayName: 'KUHTIQ Operator (dieses Gerät)' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    timeout: 60000, attestation: 'none' } });
  const r = c.response; let pk = null, alg = -7;
  try { pk = r.getPublicKey ? r.getPublicKey() : null; alg = r.getPublicKeyAlgorithm ? r.getPublicKeyAlgorithm() : -7; } catch { }
  return { id: spB64(c.rawId), pk: pk ? spB64(pk) : null, alg };
}
function spDerZuRoh(der) { // ECDSA-Signatur DER → r||s (je 32 Byte) für WebCrypto
  let i = 2; if (der[1] & 0x80) i += der[1] & 0x7f;
  const teil = () => { i++; const l = der[i++]; let v = der.slice(i, i + l); i += l; while (v.length > 32 && v[0] === 0) v = v.slice(1); const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
  const r = teil(), s = teil(), o = new Uint8Array(64); o.set(r); o.set(s, 32); return o;
}
async function spBioPruefen() {
  const b = SPERRE.cfg && SPERRE.cfg.bio; if (!b) return false;
  const ch = spZufall(32);
  const a = await navigator.credentials.get({ publicKey: { challenge: ch, allowCredentials: [{ type: 'public-key', id: spBin(b.id) }], userVerification: 'required', timeout: 60000 } });
  if (!a || spB64(a.rawId) !== b.id) return false;
  const ad = new Uint8Array(a.response.authenticatorData), cdj = new Uint8Array(a.response.clientDataJSON);
  const cd = JSON.parse(new TextDecoder().decode(cdj));
  if (cd.type !== 'webauthn.get' || cd.challenge !== spB64u(ch) || cd.origin !== location.origin) return false;
  if ((ad[32] & 0x05) !== 0x05) return false; // anwesend + Gerät hat die Person geprüft (Face ID, Fingerabdruck, PIN)
  if (!b.pk) return true;
  const daten = new Uint8Array(ad.length + 32); daten.set(ad); daten.set(new Uint8Array(await crypto.subtle.digest('SHA-256', cdj)), ad.length);
  const sig = new Uint8Array(a.response.signature);
  if (b.alg === -257) { const k = await crypto.subtle.importKey('spki', spBin(b.pk), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']); return crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, sig, daten); }
  const k = await crypto.subtle.importKey('spki', spBin(b.pk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, spDerZuRoh(sig), daten);
}

// ---------- Sperrbildschirm ----------
function spOffenMerken() { try { const t = +sessionStorage.getItem(SP_OFFEN) || 0; sessionStorage.setItem(SP_OFFEN, String(Math.max(t, Date.now()))); } catch { } } // nie zurückdrehen (Tests setzen einen Wert in der Zukunft)
function spNochOffen() { let t = 0; try { t = +sessionStorage.getItem(SP_OFFEN) || 0; } catch { } return t > 0 && Date.now() - t < spMinuten() * 60000; }
function spLogo() { return `<img src="${themeAktuell() === 'dunkel' ? 'logo-dunkel.png' : 'logo.jpg'}" alt="KUHTIQ" class="sp-logo">`; }
function spZeigen(html) {
  if (!SPERRE.el) { SPERRE.el = document.createElement('div'); SPERRE.el.id = 'sperre'; SPERRE.el.setAttribute('role', 'dialog'); SPERRE.el.setAttribute('aria-modal', 'true'); document.body.appendChild(SPERRE.el); SPERRE.el.addEventListener('submit', spSubmit); SPERRE.el.addEventListener('click', spKlick); }
  SPERRE.el.innerHTML = `<div class="sp-box">${spLogo()}${html}</div>`; SPERRE.el.hidden = false;
  document.documentElement.classList.add('gesperrt');
  setTimeout(() => SPERRE.el && SPERRE.el.querySelector('input')?.focus(), 30);
}
function spMeldung(t, gut) { const m = SPERRE.el && SPERRE.el.querySelector('.sp-msg'); if (m) { m.textContent = t; m.className = 'sp-msg' + (gut ? ' gut' : ''); } }
function spEinrichtenHtml(bio) {
  return `<h1>App-Sperre einrichten</h1><p class="muted">Lege ein Passwort für <b>dieses Gerät</b> fest. Es wird bei jedem Öffnen und nach ${spMinuten()} Minuten ohne Nutzung abgefragt.</p>
  <form data-sp="einrichten" autocomplete="off"><label>Neues Passwort (mind. ${SP_MIN_LEN} Zeichen)</label><input type="password" name="pw" autocomplete="new-password" required>
  <label>Passwort wiederholen</label><input type="password" name="pw2" autocomplete="new-password" required>
  ${bio ? `<label class="sp-chk"><input type="checkbox" name="bio" checked> Zusätzlich mit ${esc(spBioName())} entsperren</label>` : ''}
  <p class="sp-msg"></p><button class="btn gold sp-gross" type="submit">Sperre einrichten</button></form>
  <p class="small muted">Das Passwort bleibt nur auf diesem Gerät. Bitte merken (z. B. in 1Password) – vergessen heißt: Gerät neu verbinden.</p>`;
}
function spEntsperrenHtml() {
  const b = SPERRE.cfg.bio;
  return `<h1>Gesperrt</h1>${b ? `<button class="btn gold sp-gross" type="button" data-sp="bio">Mit ${esc(spBioName())} entsperren</button><p class="small muted sp-oder">oder mit Passwort</p>` : '<p class="muted">Bitte Passwort eingeben.</p>'}
  <form data-sp="entsperren" autocomplete="off"><input type="password" name="pw" autocomplete="current-password" placeholder="Passwort" aria-label="Passwort" required>
  <p class="sp-msg"></p><button class="btn ${b ? '' : 'gold '}sp-gross" type="submit">Entsperren</button></form>
  <p><a href="#" class="small muted" data-sp="vergessen">Passwort vergessen?</a></p>`;
}
async function spSperren(bioSofort) {
  SPERRE.zu = true;
  try { sessionStorage.removeItem(SP_OFFEN); } catch { }
  try { SPERRE.cfg = (await kvGet('sperre')) || null; } catch { SPERRE.cfg = null; }
  if (!SPERRE.cfg || !SPERRE.cfg.hash) return spZeigen(spEinrichtenHtml(await spBioMoeglich()));
  spZeigen(spEntsperrenHtml());
  // Face ID erst, wenn die App ihre Daten gelesen hat (iOS kappt während Face ID die Speicherverbindung)
  if (bioSofort && SPERRE.cfg.bio) startBereit.then(() => { if (SPERRE.zu) spBioVersuch(true); });
}
function spOeffnen() {
  SPERRE.zu = false; spOffenMerken();
  if (SPERRE.el) { SPERRE.el.hidden = true; SPERRE.el.innerHTML = ''; }
  document.documentElement.classList.remove('gesperrt');
  if (typeof verbindenWeiter === 'function') startBereit.then(verbindenWeiter); // wartender Verbindungslink (ab 1.28.1)
}
async function spBioVersuch(still) {
  try { if (await spBioPruefen()) { SPERRE.cfg.fehl = 0; await spCfgSpeichern(); return spOeffnen(); } if (!still) spMeldung('Nicht erkannt – bitte Passwort eingeben.'); }
  catch (e) { if (!still) spMeldung(e && e.name === 'NotAllowedError' ? 'Abgebrochen – bitte erneut tippen oder Passwort eingeben.' : 'Ging nicht – bitte Passwort eingeben.'); }
}
async function spSubmit(e) {
  e.preventDefault(); const f = e.target, art = f.dataset.sp, btn = f.querySelector('button[type=submit]');
  if (art === 'einrichten') {
    const pw = f.pw.value, fehler = spPwFehler(pw, f.pw2.value); if (fehler) return spMeldung(fehler);
    let bio = null, bioMsg = '';
    if (f.bio && f.bio.checked) { try { bio = await spBioAnlegen(); } catch (x) { bioMsg = ' ' + spBioName() + ' wurde nicht eingerichtet – geht später unter Einstellungen › App-Sperre.'; } }
    btn.disabled = true; await spNeuesPasswort(pw); SPERRE.cfg.bio = bio; await spCfgSpeichern();
    spOeffnen(); toast('App-Sperre eingerichtet.' + bioMsg, !!bioMsg); return;
  }
  if (art === 'entsperren') {
    const jetzt = Date.now(); if (SPERRE.warte > jetzt) return spMeldung(`Zu viele Fehlversuche – bitte ${Math.ceil((SPERRE.warte - jetzt) / 1000)} Sekunden warten.`);
    btn.disabled = true; const ok = await spPwPruefen(f.pw.value); btn.disabled = false;
    if (ok) { SPERRE.cfg.fehl = 0; await spCfgSpeichern(); return spOeffnen(); }
    SPERRE.cfg.fehl = (SPERRE.cfg.fehl || 0) + 1; await spCfgSpeichern(); f.pw.value = '';
    if (SPERRE.cfg.fehl >= 5) { SPERRE.warte = Date.now() + Math.min(300, 30 * 2 ** (SPERRE.cfg.fehl - 5)) * 1000; return spMeldung(`Falsches Passwort (${SPERRE.cfg.fehl}×) – kurze Wartezeit.`); }
    return spMeldung('Falsches Passwort.');
  }
  if (art === 'reset') {
    if (f.wort.value.trim().toUpperCase() !== 'LÖSCHEN') return spMeldung('Bitte genau LÖSCHEN eintippen.');
    btn.disabled = true; await spGeraetZuruecksetzen();
  }
}
function spKlick(e) {
  const a = e.target.closest('[data-sp]'); if (!a || a.tagName === 'FORM') return;
  e.preventDefault();
  if (a.dataset.sp === 'bio') return spBioVersuch(false);
  if (a.dataset.sp === 'zurueck') return spSperren(false);
  if (a.dataset.sp === 'vergessen') spZeigen(`<h1>Passwort vergessen</h1><p>Das Passwort lässt sich nicht wiederherstellen. Du kannst <b>dieses Gerät zurücksetzen</b>: Alle App-Daten <b>auf diesem Gerät</b> werden gelöscht, danach verbindest du es neu (QR-Code von einem anderen Gerät unter Einstellungen › Abgleich).</p>
    <p class="muted small">Rechnungen, Belege und PDFs bleiben auf dem Server, in Google Drive und OneDrive erhalten. Verloren gehen nur Änderungen, die noch nicht abgeglichen waren.</p>
    <form data-sp="reset" autocomplete="off"><label>Zum Bestätigen LÖSCHEN eintippen</label><input name="wort" autocomplete="off"><p class="sp-msg"></p>
    <button class="btn danger sp-gross" type="submit">Dieses Gerät zurücksetzen</button></form><p><a href="#" class="small muted" data-sp="zurueck">Zurück</a></p>`);
}
async function spGeraetZuruecksetzen() {
  try { (await idb()).close(); } catch { }
  await new Promise(res => { const r = indexedDB.deleteDatabase('kuhtiq-belege'); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  try { sessionStorage.clear(); } catch { }
  try { for (const k of Object.keys(localStorage)) if (k !== 'kuhtiq-theme') localStorage.removeItem(k); } catch { }
  location.replace(location.pathname + '#/einstellungen'); location.reload();
}

// ---------- Automatisch sperren ----------
let spLetzte = 0;
function spAktiv() { if (SPERRE.zu) return; const j = Date.now(); if (j - spLetzte > 5000) { spLetzte = j; spOffenMerken(); } }
function spPruefen() { if (!SPERRE.zu && !spNochOffen()) spSperren(!document.hidden); }
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(t => document.addEventListener(t, spAktiv, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!SPERRE.zu) spOffenMerken(); } else { spPruefen(); leseFehlerBeheben(); } });
window.addEventListener('focus', spPruefen);
setInterval(spPruefen, 20000);
// Sofort beim Laden: gesperrt, außer dieses Fenster wurde eben erst entsperrt (z. B. Neuladen nach App-Update)
(function () { let t = 0; try { t = +sessionStorage.getItem(SP_OFFEN) || 0; } catch { } if (t > 0 && Date.now() - t < 60 * 60000) { SPERRE.zu = false; kvGet('sperre').then(c => { SPERRE.cfg = c || null; spPruefen(); }).catch(() => { }); } else spSperren(true); })();

// ---------- Einstellungen › App-Sperre ----------
function sperreEinstellungenHtml() {
  setTimeout(sperreEinstellungenFuellen, 0);
  return `<h2>App-Sperre</h2><div class="card" id="sperrekarte"><p style="margin:0">Wird geladen …</p></div>`;
}
async function sperreEinstellungenFuellen() {
  const el = document.getElementById('sperrekarte'); if (!el) return;
  try { SPERRE.cfg = (await kvGet('sperre')) || null; } catch { }
  const c = SPERRE.cfg, bioOk = await spBioMoeglich(), name = esc(spBioName());
  if (!document.getElementById('sperrekarte')) return;
  el.innerHTML = c && c.hash ? `<p style="margin-top:0">✔ Passwort ist eingerichtet${c.bio ? ` · ✔ ${name} an` : ''}. Gilt nur für dieses Gerät.</p>
    <div class="row"><div><label>Sperren nach</label><select data-act="sperre-min">${[1, 5, 10, 15, 30, 60].map(m => `<option value="${m}" ${spMinuten() === m ? 'selected' : ''}>${m} Min. ohne Nutzung</option>`).join('')}</select></div></div>
    <p style="margin-bottom:0"><button class="btn sm" data-act="sperre-pw">Passwort ändern</button>
    ${c.bio ? `<button class="btn sm" data-act="sperre-bio-aus">${name} ausschalten</button>` : bioOk ? `<button class="btn sm gold" data-act="sperre-bio-an">${name} einschalten</button>` : ''}
    <button class="btn sm" data-act="sperre-jetzt">Jetzt sperren</button></p>
    ${!c.bio && !bioOk ? `<p class="small muted" style="margin-bottom:0">Face ID / Fingerabdruck ist in diesem Browser nicht verfügbar.</p>` : ''}`
    : `<p style="margin-top:0">Noch kein Passwort auf diesem Gerät.</p><button class="btn gold sm" data-act="sperre-jetzt">Jetzt einrichten</button>`;
}
async function sperreAktion(act, el) {
  if (act === 'sperre-jetzt') return spSperren(false);
  if (act === 'sperre-min') { SPERRE.cfg.minuten = +el.value || 10; await spCfgSpeichern(); spOffenMerken(); return toast('Gespeichert'); }
  if (act === 'sperre-bio-aus') { SPERRE.cfg.bio = null; await spCfgSpeichern(); toast(spBioName() + ' ausgeschaltet'); return sperreEinstellungenFuellen(); }
  if (act === 'sperre-bio-an') { try { SPERRE.cfg.bio = await spBioAnlegen(); await spCfgSpeichern(); toast(spBioName() + ' eingeschaltet'); } catch (e) { toast(spBioName() + ' wurde nicht eingerichtet (abgebrochen oder nicht möglich).', true); } return sperreEinstellungenFuellen(); }
  if (act === 'sperre-pw') return modal(`<h2>Passwort ändern</h2><label>Bisheriges Passwort</label><input type="password" id="spalt" autocomplete="current-password">
    <label>Neues Passwort (mind. ${SP_MIN_LEN} Zeichen)</label><input type="password" id="spneu" autocomplete="new-password"><label>Neues Passwort wiederholen</label><input type="password" id="spneu2" autocomplete="new-password">
    <p class="small" id="spmsg"></p><div class="actions"><button class="btn" data-m="close">Abbrechen</button><button class="btn gold" data-m="ok">Speichern</button></div>`, async a => {
      if (a !== 'ok') return true;
      const m = $('#spmsg'), neu = $('#spneu').value, f = spPwFehler(neu, $('#spneu2').value);
      if (!(await spPwPruefen($('#spalt').value))) { m.textContent = 'Das bisherige Passwort stimmt nicht.'; return false; }
      if (f) { m.textContent = f; return false; }
      await spNeuesPasswort(neu); toast('Passwort geändert'); sperreEinstellungenFuellen(); return true;
    });
}
