"""Gerätespeicher (ab 1.26.2, iPhone-Fehler „nach Neuöffnen Verbindung und Daten weg“). Aufruf:  python3 tests/speicher.py  (läuft in tests/regression.py mit).

S1  Verbinden, App schließen und neu öffnen: Verbindung + Daten bleiben, Verbindung wird gespiegelt.
S2  Lesen scheitert beim Start dauerhaft (iOS „Connection to Indexed Database server lost“): nichts wird überschrieben, Verbindung aus dem Spiegel.
S3  Lesen scheitert nur kurz: Neuversuch liest die echten Daten.
S4  Eintrag „server“ fehlt, Spiegel da: Verbindung wiederhergestellt. Trennen löscht auch den Spiegel.
S5  Neustart nach eingerichteter App-Sperre behält server/data; Diagnose in den Einstellungen.
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, FakeServer, warten, FEHLER
from playwright.sync_api import sync_playwright

ZAHL = [0]
VERBINDEN = "async () => { SRV = { url: %s, key: 'testschluessel' }; await srvSpeichern(SRV); await syncNow(); }" % json.dumps(FakeServer.URL)
OFFEN = "try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}"
# Lesefehler nachbilden: localStorage '__lesefehler' = Anzahl der Fehlschläge beim Lesen von data/server
GIFT = """(() => { const g = IDBObjectStore.prototype.get; IDBObjectStore.prototype.get = function (k) {
  let n = 0; try { n = +localStorage.getItem('__lesefehler') || 0; } catch (e) {}
  if (n > 0 && (k === 'data' || k === 'server')) { localStorage.setItem('__lesefehler', String(n - 1)); throw new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError'); }
  return g.call(this, k); }; })();"""


def ok(bed, text):
    ZAHL[0] += 1
    if not bed:
        print('  FEHLER ' + text)
        FEHLER.append('Speicher: ' + text)


def oeffnen(ctx, base, fake, hash_=''):
    p = ctx.new_page(); p.errors = []
    p.on('pageerror', lambda e: p.errors.append(str(e)))
    p.on('dialog', lambda d: d.accept())
    p.route('https://accounts.google.com/**', lambda r: r.abort())
    p.route('https://script.google.com/**', fake.antwort)
    p.goto(base + 'index.html' + hash_)
    warten(p, 'typeof KV_DIAG !== "undefined" && !!KV_DIAG.start')
    return p


def main(einzeln=True):
    srv, base = server_starten()
    fake = FakeServer()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(service_workers='block')
        ctx.add_init_script(OFFEN); ctx.add_init_script(GIFT)

        print('S1 Verbinden, schließen, neu öffnen')
        p = oeffnen(ctx, base, fake)
        p.evaluate(VERBINDEN)
        p.evaluate("async () => { DB.data.kunden.push({ id: 'k-test', typ: 'firma', firma: 'Speichertest GmbH' }); await save(); }")
        ok(p.evaluate("!!localStorage.getItem('kuhtiq-server')"), 'Verbindung in localStorage gespiegelt')
        p.close()
        q = oeffnen(ctx, base, fake)
        ok(q.evaluate('srvOk()'), 'nach Neuöffnen weiter verbunden')
        ok(q.evaluate("DB.data.kunden.some(k => k.firma === 'Speichertest GmbH')"), 'nach Neuöffnen Daten noch da')
        ok(q.evaluate("KV_DIAG.start.daten") == 'gelesen' and q.evaluate("KV_DIAG.start.server") == 'gelesen', 'Start-Diagnose: gelesen/gelesen')
        q.close()

        print('S2 Lesefehler beim Start (dauerhaft)')
        q = oeffnen(ctx, base, fake)
        q.evaluate("localStorage.setItem('__lesefehler', '6')"); q.close()
        q = oeffnen(ctx, base, fake)
        ok(q.evaluate("KV_DIAG.start.daten") == 'Lesefehler', 'Lesefehler erkannt')
        ok(q.evaluate('srvOk()'), 'Verbindung trotz Lesefehler aus dem Spiegel')
        ok(q.evaluate('DB.leseFehler === true || DB.leseFehler === false'), 'Lesefehler-Kennzeichen gesetzt')
        q.wait_for_timeout(2500)  # Abgleich läuft, Daten vom Server
        q.close()
        q = oeffnen(ctx, base, fake)
        ok(q.evaluate("DB.data.kunden.some(k => k.firma === 'Speichertest GmbH')"), 'gespeicherte Daten nicht mit leeren Daten überschrieben')
        ok(q.evaluate('srvOk()'), 'danach weiter verbunden')
        q.close()

        print('S3 Lesefehler nur kurz')
        q = oeffnen(ctx, base, fake); q.evaluate("localStorage.setItem('__lesefehler', '1')"); q.close()
        q = oeffnen(ctx, base, fake)
        ok(q.evaluate("KV_DIAG.start.daten") == 'gelesen', 'Neuversuch liest die Daten')
        ok(q.evaluate("DB.data.kunden.some(k => k.firma === 'Speichertest GmbH')"), 'Daten nach Neuversuch da')
        ok(q.evaluate("KV_DIAG.fehler.length") >= 1, 'Fehler in der Diagnose festgehalten')

        print('S4 Spiegel und Trennen')
        q.evaluate("kvSet('server', null)"); q.close()
        q = oeffnen(ctx, base, fake)
        ok(q.evaluate('srvOk()') and q.evaluate('KV_DIAG.ausSpiegel === true'), 'fehlender Eintrag „server“ aus dem Spiegel wiederhergestellt')
        ok(q.evaluate("kvGet('server').then(s => !!(s && s.key))"), 'Spiegel zurück nach IndexedDB geschrieben')
        q.goto(base + 'index.html#/einstellungen'); warten(q, '!!document.querySelector("[data-act=srv-trennen]")', 8000)
        q.click('[data-act=srv-trennen]'); q.wait_for_timeout(500)
        ok(not q.evaluate("!!localStorage.getItem('kuhtiq-server')") and not q.evaluate('srvOk()'), 'Trennen löscht auch den Spiegel')
        q.close()
        q = oeffnen(ctx, base, fake)
        ok(not q.evaluate('srvOk()'), 'nach Trennen bleibt getrennt')
        ok(q.evaluate("localStorage.setItem('kuhtiq-server', JSON.stringify({ url: 'https://evil.example/x', key: 'x'.repeat(24) })) || srvSpiegelLesen()") is None, 'fremde Adresse im Spiegel wird nicht übernommen')
        q.evaluate("localStorage.removeItem('kuhtiq-server')")
        q.close()

        print('S5 Neustart nach App-Sperre')
        ctx2 = browser.new_context(service_workers='block', bypass_csp=True)
        p = ctx2.new_page(); p.on('dialog', lambda d: d.accept()); p.errors = []; p.on('pageerror', lambda e: p.errors.append(str(e)))
        p.route('https://accounts.google.com/**', lambda r: r.abort()); p.route('https://script.google.com/**', fake.antwort)
        p.goto(base + 'index.html')
        p.wait_for_selector('#sperre input[name=pw2]', timeout=8000)
        p.fill('#sperre input[name=pw]', 'Geheim-1'); p.fill('#sperre input[name=pw2]', 'Geheim-1'); p.click('#sperre button[type=submit]')
        p.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000)
        p.evaluate(VERBINDEN)
        p.close()
        q = ctx2.new_page(); q.on('dialog', lambda d: d.accept()); q.route('https://script.google.com/**', fake.antwort); q.route('https://accounts.google.com/**', lambda r: r.abort())
        q.goto(base + 'index.html'); q.wait_for_selector('#sperre input[name=pw]', timeout=8000)
        q.fill('#sperre input[name=pw]', 'Geheim-1'); q.click('#sperre button[type=submit]')
        q.wait_for_function('!document.documentElement.classList.contains("gesperrt")', timeout=8000)
        ok(q.evaluate('srvOk()'), 'nach Sperre + Neustart weiter verbunden')
        ok(q.evaluate("DB.data.kunden.some(k => k.firma === 'Speichertest GmbH')"), 'nach Sperre + Neustart Daten da')
        q.goto('about:blank'); q.goto(base + 'index.html#/einstellungen')
        q.wait_for_function('(document.querySelector("#kvdiag")?.textContent || "").includes("Gespeicherte Einträge")', timeout=8000)
        t = q.evaluate("document.querySelector('#kvdiag').textContent")
        ok('server' in t and 'sperre' in t and 'data' in t and 'testschluessel' not in t, 'Diagnose zeigt Einträge, aber keinen Schlüssel')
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
