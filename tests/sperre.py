"""App-Sperre (ab 1.26.0). Aufruf im Repo-Ordner:  python3 tests/sperre.py  (läuft auch in tests/regression.py mit).

P1  Erster Start: Einrichten erzwungen, App-Inhalt verdeckt, Passwortregeln, kein Klartext gespeichert.
P2  Neuladen im selben Fenster (App-Update) bleibt offen; neues Fenster ist gesperrt; falsches/richtiges Passwort.
P3  Automatisch sperren nach Zeit ohne Nutzung; Wartezeit nach 5 Fehlversuchen.
P4  Einstellungen: Passwort ändern (altes Passwort nötig), Sperrzeit.
P5  Face ID / Windows Hello (virtueller Geräte-Authentifikator): einschalten, entsperren, ohne Personenprüfung abgelehnt.
P6  Passwort vergessen: Gerät zurücksetzen löscht nur dieses Gerät, danach Einrichten.
P7  Verbindungslink bei aktiver Sperre: gemerkt (nicht gespeichert, aus der Adresse entfernt), erst nach dem Entsperren verbunden; Umstellen fragt nach.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, FEHLER
from playwright.sync_api import sync_playwright

ZAHL = [0]


def ok(bed, text):
    ZAHL[0] += 1
    if not bed:
        print('  FEHLER ' + text)
        FEHLER.append('Sperre: ' + text)


def gesperrt(p):
    return p.evaluate("!!document.querySelector('#sperre:not([hidden])') && getComputedStyle(document.querySelector('.shell')).visibility === 'hidden'")


def text(p):
    return p.evaluate("document.querySelector('#sperre')?.textContent || ''")


def warte_sperre(p, wort):
    p.wait_for_function('(w) => (document.querySelector("#sperre:not([hidden])")?.textContent || "").includes(w)', arg=wort, timeout=8000)


def main(einzeln=True):
    srv, base = server_starten()
    base = base.replace('127.0.0.1', 'localhost')  # WebAuthn braucht einen Namen statt IP
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(service_workers='block', bypass_csp=True)  # wait_for_function braucht eval; CSP prüfen regression.py und sicherheit.py
        p = ctx.new_page(); p.errors = []
        p.on('pageerror', lambda e: p.errors.append(str(e)))
        p.on('dialog', lambda d: d.accept())
        p.route('https://accounts.google.com/**', lambda r: r.abort())

        print('P1 Erster Start')
        p.goto(base + 'index.html#/einstellungen'); warte_sperre(p, 'einrichten')
        ok(gesperrt(p), 'App-Inhalt ist verdeckt, bis die Sperre eingerichtet ist')
        p.fill('#sperre input[name=pw]', '123'); p.fill('#sperre input[name=pw2]', '123'); p.click('#sperre button[type=submit]')
        ok('mindestens' in text(p), 'zu kurzes Passwort abgelehnt')
        p.fill('#sperre input[name=pw]', 'Geheim-1'); p.fill('#sperre input[name=pw2]', 'Geheim-2'); p.click('#sperre button[type=submit]')
        ok('stimmen nicht' in text(p), 'ungleiche Wiederholung abgelehnt')
        p.fill('#sperre input[name=pw]', 'Geheim-1'); p.fill('#sperre input[name=pw2]', 'Geheim-1'); p.click('#sperre button[type=submit]')
        p.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000)
        ok(not gesperrt(p), 'nach dem Einrichten offen')
        cfg = p.evaluate("kvGet('sperre').then(c => JSON.stringify(c))")
        ok('Geheim-1' not in cfg and '"hash"' in cfg and '"salt"' in cfg, 'nur Hash + Salt gespeichert, kein Klartext')
        ok(p.evaluate("JSON.stringify(DB.data).includes('sperre')") is False, 'Sperre steht nicht in den abgeglichenen Daten')

        print('P2 Neuladen / neues Fenster')
        p.reload(); p.wait_for_function('typeof DB !== "undefined" && DB.data'); p.wait_for_timeout(300)
        ok(not gesperrt(p), 'Neuladen im selben Fenster (App-Update) bleibt offen')
        q = ctx.new_page(); q.errors = []; q.on('pageerror', lambda e: q.errors.append(str(e)))
        q.goto(base + 'index.html'); warte_sperre(q, 'Gesperrt')
        ok(gesperrt(q), 'neues Fenster ist gesperrt')
        q.fill('#sperre input[name=pw]', 'falsch!!'); q.click('#sperre button[type=submit]'); q.wait_for_timeout(1200)
        ok('Falsches Passwort' in text(q) and gesperrt(q), 'falsches Passwort abgelehnt')
        q.fill('#sperre input[name=pw]', 'Geheim-1'); q.click('#sperre button[type=submit]')
        q.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000)
        ok(not gesperrt(q), 'richtiges Passwort entsperrt')

        print('P3 Zeitsperre, Fehlversuche')
        q.evaluate("sessionStorage.setItem('kuhtiq-offen', String(Date.now() - 11 * 60000)); spPruefen()"); warte_sperre(q, 'Gesperrt')
        ok(gesperrt(q), 'nach 10 Min. ohne Nutzung gesperrt')
        for i in range(5):
            q.fill('#sperre input[name=pw]', 'falsch' + str(i)); q.click('#sperre button[type=submit]'); q.wait_for_timeout(1100)
        q.fill('#sperre input[name=pw]', 'Geheim-1'); q.click('#sperre button[type=submit]'); q.wait_for_timeout(500)
        ok('warten' in text(q) and gesperrt(q), 'nach 5 Fehlversuchen Wartezeit (auch richtiges Passwort wartet)')
        q.evaluate('SPERRE.warte = 0')
        q.fill('#sperre input[name=pw]', 'Geheim-1'); q.click('#sperre button[type=submit]')
        q.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000)
        ok(q.evaluate("kvGet('sperre').then(c => c.fehl)") == 0, 'Fehlerzähler nach Erfolg zurückgesetzt')
        q.close()

        print('P4 Einstellungen')
        p.goto(base + 'index.html#/einstellungen'); p.wait_for_function('document.querySelector("#sperrekarte")?.textContent.includes("eingerichtet")', timeout=8000)
        p.click('[data-act="sperre-pw"]')
        p.fill('#spalt', 'nicht-es'); p.fill('#spneu', 'Neu-2026!'); p.fill('#spneu2', 'Neu-2026!'); p.click('[data-m="ok"]'); p.wait_for_timeout(1200)
        ok('stimmt nicht' in p.evaluate("document.querySelector('#spmsg').textContent"), 'Passwort ändern nur mit altem Passwort')
        p.fill('#spalt', 'Geheim-1'); p.click('[data-m="ok"]'); p.wait_for_timeout(1500)
        ok(p.evaluate("spPwPruefen('Neu-2026!')") is True and p.evaluate("spPwPruefen('Geheim-1')") is False, 'neues Passwort gilt, altes nicht mehr')
        p.select_option('[data-act="sperre-min"]', '5'); p.wait_for_timeout(400)
        ok(p.evaluate("kvGet('sperre').then(c => c.minuten)") == 5, 'Sperrzeit 5 Min. gespeichert')

        print('P5 Face ID / Windows Hello')
        cdp = ctx.new_cdp_session(p); cdp.send('WebAuthn.enable')
        auth = cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True, 'hasUserVerification': True, 'isUserVerified': True, 'automaticPresenceSimulation': True}})['authenticatorId']
        p.goto('about:blank'); p.goto(base + 'index.html#/einstellungen')
        p.wait_for_selector('[data-act="sperre-bio-an"]', timeout=8000)
        p.click('[data-act="sperre-bio-an"]'); p.wait_for_selector('[data-act="sperre-bio-aus"]', timeout=8000)
        b = p.evaluate("kvGet('sperre').then(c => c.bio)")
        ok(bool(b and b['id'] and b['pk']), 'Geräte-Schlüssel angelegt (öffentlicher Schlüssel gespeichert)')
        p.click('[data-act="sperre-jetzt"]'); warte_sperre(p, 'Gesperrt')
        p.click('#sperre [data-sp="bio"]')
        p.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000)
        ok(not gesperrt(p), 'mit Face ID/Windows Hello entsperrt (Signatur geprüft)')
        cdp.send('WebAuthn.setUserVerified', {'authenticatorId': auth, 'isUserVerified': False})
        p.evaluate('spSperren(false)'); warte_sperre(p, 'Gesperrt')
        p.click('#sperre [data-sp="bio"]'); p.wait_for_timeout(2500)
        ok(gesperrt(p), 'ohne Personenprüfung (UV) bleibt gesperrt')
        ok(p.evaluate("(async () => { const b = SPERRE.cfg.bio; SPERRE.cfg.bio = Object.assign({}, b, { id: btoa('x'.repeat(16)) }); try { return await spBioPruefen(); } catch (e) { return 'fehler'; } finally { SPERRE.cfg.bio = b; } })()") in (False, 'fehler'), 'fremder Geräte-Schlüssel entsperrt nicht')
        p.fill('#sperre input[name=pw]', 'Neu-2026!'); p.click('#sperre button[type=submit]')
        p.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000)

        print('P7 Verbindungslink hinter der Sperre')
        aufrufe = []
        def fake(route):
            import json
            body = json.loads(route.request.post_data or '{}'); aufrufe.append((route.request.url, body.get('cmd')))
            antw = {'ok': True, 'konto': 'admin@kuhtiq.de', 'version': 18} if body.get('cmd') == 'ping' else {'ok': True, 'fehlt': True}
            route.fulfill(status=200, content_type='application/json', body=json.dumps(antw))
        ctx.route('https://script.google.com/macros/s/**', fake)
        id1, k1 = 'A' * 40, 'Schluessel1Schluessel1ab'
        q = ctx.new_page(); q.errors = []; q.on('pageerror', lambda e: q.errors.append(str(e))); q.on('dialog', lambda d: d.accept())
        q.goto(base + 'index.html#verbinden=' + id1 + '.' + k1); warte_sperre(q, 'Gesperrt'); q.wait_for_timeout(1500)
        ok(gesperrt(q), 'mit Link geöffnet: trotzdem gesperrt')
        ok(k1 not in q.evaluate('location.href'), 'Schlüssel sofort aus der Adresse entfernt')
        ok(q.evaluate("kvGet('server').then(s => JSON.stringify(s || null))").find(k1) < 0 and not aufrufe, 'vor dem Entsperren nichts verbunden, kein Serveraufruf')
        ok(k1 not in q.evaluate("JSON.stringify(sessionStorage) + JSON.stringify(localStorage)"), 'wartender Link nirgends gespeichert (nur Arbeitsspeicher)')
        q.fill('#sperre input[name=pw]', 'Neu-2026!'); q.click('#sperre button[type=submit]')
        q.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000)
        q.wait_for_function('(k) => SRV && SRV.key === k', arg=k1, timeout=8000)
        ok(q.evaluate("kvGet('server').then(s => s && s.key)") == k1, 'nach dem Entsperren verbunden und gespeichert')
        ok(any(c == 'ping' and id1 in u for u, c in aufrufe), 'Server vor dem Verbinden geprüft (ping)')
        q.close()
        id2, k2 = 'B' * 40, 'Schluessel2Schluessel2cd'
        fragen = []
        r = ctx.new_page(); r.errors = []; r.on('pageerror', lambda e: r.errors.append(str(e)))
        r.on('dialog', lambda d: (fragen.append(d.message), d.dismiss()))
        r.goto(base + 'index.html#verbinden=' + id2 + '.' + k2); warte_sperre(r, 'Gesperrt'); r.wait_for_timeout(800)
        ok(not fragen, 'keine Rückfrage hinter der Sperre')
        r.fill('#sperre input[name=pw]', 'Neu-2026!'); r.click('#sperre button[type=submit]')
        r.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000); r.wait_for_timeout(1500)
        ok(any('schon mit einem Server verbunden' in f for f in fragen), 'Umstellen auf anderen Server fragt nach dem Entsperren nach')
        ok(r.evaluate("kvGet('server').then(s => s && s.key)") == k1, 'abgelehnt → bisherige Verbindung bleibt')
        ok(not q.errors and not r.errors, 'keine Skriptfehler (P7) ' + '; '.join(q.errors + r.errors))
        r.close(); ctx.unroute('https://script.google.com/macros/s/**')

        print('P6 Passwort vergessen')
        p.evaluate("kvSet('server', { url: 'https://script.google.com/macros/s/TEST/exec', key: 'x'.repeat(24) })")
        p.evaluate('spSperren(false)'); warte_sperre(p, 'Gesperrt')
        p.click('#sperre [data-sp="vergessen"]'); warte_sperre(p, 'zurücksetzen')
        p.fill('#sperre input[name=wort]', 'nein'); p.click('#sperre button[type=submit]')
        ok('LÖSCHEN' in text(p) and p.evaluate("kvGet('server').then(s => !!s)") is True, 'ohne LÖSCHEN passiert nichts')
        p.fill('#sperre input[name=wort]', 'löschen'); p.click('#sperre button[type=submit]')
        warte_sperre(p, 'einrichten')
        ok(p.evaluate("kvGet('server').then(s => !s)") is True and p.evaluate("kvGet('sperre').then(s => !s)") is True, 'Gerät zurückgesetzt (Verbindung + Sperre weg), Einrichten erscheint')
        ok(not p.errors, 'keine Skriptfehler ' + '; '.join(p.errors))
        browser.close()
    srv.shutdown()
    print(f'  {ZAHL[0]} Prüfungen')
    if einzeln:
        print('Alle Tests bestanden.' if not FEHLER else f'{len(FEHLER)} Fehler.')
        sys.exit(1 if FEHLER else 0)
    return FEHLER


if __name__ == '__main__':
    main()
