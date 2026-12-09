"""Regressionstests KUHTIQ Belege (ohne echte Daten, ohne echten Server).

Aufruf im Repo-Ordner:  python3 tests/regression.py
Voraussetzung: pip install playwright && python3 -m playwright install chromium

Prüft: App lädt ohne Fehler, Version passt, Beleg anlegen + abschließen,
lückenlose Nummernfolge inkl. Storno, PDF-Erzeugung, Abgleich zweier Geräte
über einen nachgebildeten Server (Nummern dürfen nicht doppelt vergeben werden),
Service-Worker-Cache-Liste, Korrektur-Wege im Eingang (tests/korrektur.py).
"""
import http.server, json, os, re, socketserver, sys, threading, functools
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEHLER = []


def ok(bed, text):
    print(('  ok   ' if bed else '  FEHLER ') + text)
    if not bed:
        FEHLER.append(text)


def server_starten():
    class Leise(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    h = functools.partial(Leise, directory=ROOT)
    s = socketserver.TCPServer(('127.0.0.1', 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f'http://127.0.0.1:{s.server_address[1]}/'


class FakeServer:
    """Bildet die Befehle get/put/pdf/gibts des Apps-Script-Servers nach."""
    URL = 'https://script.google.com/macros/s/TEST/exec'

    def __init__(self):
        self.dateien, self.versionen, self.aufrufe = {}, {}, []

    def antwort(self, route):
        r = json.loads(route.request.post_data or '{}')
        self.aufrufe.append(r.get('cmd'))
        if r.get('key') != 'testschluessel':
            j = {'ok': False, 'err': 'Falscher Schlüssel'}
        else:
            p = '/'.join(r.get('pfad') or [])
            cmd = r.get('cmd')
            if cmd == 'ping':
                j = {'ok': True, 'konto': 'test@example.org', 'version': 8}
            elif cmd == 'get':
                j = {'ok': True, 'data': self.dateien.get(p), 'ver': self.versionen.get(p, 0)}
            elif cmd == 'put':
                if r.get('ver') is not None and r['ver'] != self.versionen.get(p, 0):
                    j = {'ok': False, 'konflikt': True}
                else:
                    self.dateien[p] = r['text']
                    self.versionen[p] = self.versionen.get(p, 0) + 1
                    j = {'ok': True, 'ver': self.versionen[p]}
            elif cmd in ('pdf',):
                self.dateien[p] = '<pdf>'
                j = {'ok': True}
            elif cmd == 'gibts':
                j = {'ok': True, 'ja': p in self.dateien}
            else:  # eingang, fehlend, … – leere Antworten genügen hier
                j = {'ok': True, 'liste': [], 'fehlend': [], 'eingang': []}
        route.fulfill(status=200, content_type='application/json', body=json.dumps(j))


def warten(page, ausdruck, ms=30000):
    """Wie wait_for_function, aber ohne eval im Browser (die CSP der App verbietet es; wait_for_function scheiterte dadurch zufällig)."""
    for _ in range(ms // 100):
        if page.evaluate(ausdruck):
            return
        page.wait_for_timeout(100)
    raise TimeoutError('Zeitüberschreitung: ' + ausdruck)


def geraet(browser, base, fake, name):
    ctx = browser.new_context(service_workers='block', accept_downloads=True)
    ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")  # App-Sperre in diesen Tests offen; geprüft in tests/sperre.py
    page = ctx.new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    page.route('https://script.google.com/**', fake.antwort)
    page.goto(base + 'index.html')
    warten(page, 'typeof DB !== "undefined" && !!DB.data && !!document.querySelector("main, #main, .shell")')
    page.evaluate('''async () => { SRV = { url: %s, key: 'testschluessel' }; await kvSet('server', SRV); }''' % json.dumps(FakeServer.URL))
    page.geraet = name
    return ctx, page


RECHNUNG_ANLEGEN = '''async (text) => {
  let k = DB.data.kunden.find(x => x.firma === 'Testkunde GmbH');
  if (!k) { k = { id: uid(), typ: 'firma', firma: 'Testkunde GmbH', strasse: 'Teststr. 1', plz: '12345', ort: 'Teststadt', land: 'Deutschland', rabatt: 0, kundennr: 'K-' + (S().kundennrNaechste++) }; DB.data.kunden.push(k); }
  const b = newBeleg('rechnung');
  b.kundeId = k.id;
  b.positionen = [{ id: uid(), name: text, beschreibung: '', einheit: 'Stk.', menge: 2, preis: 10, ek: 0, steuer: 19, rabatt: 0 }];
  await save();
  await finalize(b);
  return belegById(b.id).nummer;
}'''


def main():
    srv, base = server_starten()
    fake = FakeServer()
    jahr = None
    with sync_playwright() as p:
        browser = p.chromium.launch()
        print('1. App laden')
        ctx1, pc = geraet(browser, base, fake, 'PC')
        ver = pc.evaluate('APPVERSION')
        ok(re.match(r'^\d+\.\d+\.\d+$', ver) is not None, f'APPVERSION = {ver}')
        sw = open(os.path.join(ROOT, 'sw.js'), encoding='utf-8').read()
        ok(not pc.errors, 'keine Skriptfehler beim Start ' + '; '.join(pc.errors))

        print('2. Service Worker')
        dateien = re.search(r"const FILES = \[(.*?)\]", sw).group(1)
        for f in re.findall(r"'([^']+)'", dateien):
            if f.startswith('http') or f == './':
                continue
            ok(os.path.exists(os.path.join(ROOT, f)), f'sw.js-Datei vorhanden: {f}')
        ok(re.search(r"const CACHE = 'kuhtiq-belege-v\d+'", sw) is not None, 'sw.js hat versionierten Cache-Namen')

        print('3. Beleg anlegen + Nummernfolge')
        n1 = pc.evaluate(RECHNUNG_ANLEGEN, 'Testartikel A')
        n2 = pc.evaluate(RECHNUNG_ANLEGEN, 'Testartikel B')
        jahr = n1.split('-')[1] if n1 else '?'
        ok(re.match(r'^RE-\d{4}-\d{4}$', n1 or ''), f'erste Rechnung {n1}')
        ok(n1 and n2 and int(n2[-4:]) == int(n1[-4:]) + 1, f'Folgenummer {n2}')
        storno = pc.evaluate('''async (nr) => { const b = DB.data.belege.find(x => x.nummer === nr); await storno(b); return DB.data.belege.find(x => x.art === 'storno' && x.vorgangRechnung === nr)?.nummer; }''', n2)
        ok(storno and int(storno[-4:]) == int(n2[-4:]) + 1, f'Storno im selben Nummernkreis {storno}')
        ok(pc.evaluate('(nr) => DB.data.belege.find(x => x.nummer === nr).status', n2) == 'storniert', 'Original ist „storniert“')

        print('4. PDF')
        pdf = pc.evaluate('''async (nr) => { const b = DB.data.belege.find(x => x.nummer === nr); const blob = await pdfBlob(b); const t = await blob.slice(0, 5).text(); return [blob.size, t]; }''', n1)
        ok(pdf[1] == '%PDF-' and pdf[0] > 3000, f'PDF erzeugt ({pdf[0]} Bytes)')
        ok('pdf' in fake.aufrufe, 'PDF an Server (Drive) übergeben')
        # 1.30.2: Brieffuß muss „USt-IdNr. <Nummer>“ tragen (Pflichtangabe § 14 UStG), nie nur „Ust.“
        import base64, io
        from pypdf import PdfReader
        b64 = pc.evaluate('''async (nr) => { const b = DB.data.belege.find(x => x.nummer === nr); const u8 = new Uint8Array(await (await pdfBlob(b)).arrayBuffer()); let s = ''; u8.forEach(c => s += String.fromCharCode(c)); return btoa(s); }''', n1)
        txt = PdfReader(io.BytesIO(base64.b64decode(b64))).pages[0].extract_text()
        fuss = pc.evaluate('DB.data.settings.firma.ustid')
        ok(fuss and ('USt-IdNr. ' + fuss) in txt, 'Brieffuß enthält USt-IdNr. mit Nummer')
        ok(re.search(r'Ust\.\s*$', txt, re.M) is None, 'Brieffuß endet nicht mit leerem „Ust.“')
        ok(pc.evaluate("migrate({ settings: { firma: { ustid: '', steuernr: '' } } }).settings.firma.ustid") == pc.evaluate('defaultData().settings.firma.ustid'), 'leere USt-IdNr. wird beim Laden ergänzt')
        ok(pc.evaluate("migrate({ settings: { firma: { ustid: '', steuernr: '123/456' } } }).settings.firma.ustid") == '', 'mit Steuernummer bleibt USt-IdNr. leer')

        print('5. Abgleich zweier Geräte')
        ok(pc.evaluate('syncNow()'), 'PC gleicht ab')
        ctx2, handy = geraet(browser, base, fake, 'Handy')
        r = handy.evaluate('syncNow().then(r => [r, SYNC.err])')
        ok(r[0], 'Handy gleicht ab ' + r[1])
        ok(handy.evaluate('(nr) => !!DB.data.belege.find(x => x.nummer === nr)', n1), 'Handy sieht Rechnung vom PC')
        nh = handy.evaluate(RECHNUNG_ANLEGEN, 'Testartikel Handy')
        np = pc.evaluate(RECHNUNG_ANLEGEN, 'Testartikel PC')
        alle = pc.evaluate('syncNow().then(() => DB.data.belege.filter(b => b.nummer).map(b => b.nummer))')
        ok(nh != np, f'keine doppelte Nummer (Handy {nh}, PC {np})')
        ok(len(alle) == len(set(alle)), f'alle Nummern eindeutig: {sorted(alle)}')
        handy.evaluate('syncNow()')
        ok(sorted(handy.evaluate('DB.data.belege.filter(b => b.nummer).map(b => b.nummer)')) == sorted(alle), 'beide Geräte haben denselben Stand')
        ok(not pc.errors and not handy.errors, 'keine Skriptfehler ' + '; '.join(pc.errors + handy.errors))

        print('6. Alle Reiter öffnen')
        idx = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
        for h in sorted(set(re.findall(r'href="(#/[^"]+)"', idx))) + ['#/beleg/' + pc.evaluate('(nr) => DB.data.belege.find(x => x.nummer === nr).id', n1)]:
            vorher = len(pc.errors)
            pc.evaluate('(h) => { location.hash = h; }', h)
            pc.wait_for_timeout(250)
            inhalt = pc.evaluate('document.querySelector("#view, main")?.innerText.trim().length || 0')
            ok(len(pc.errors) == vorher and inhalt > 0, f'Reiter {h} ' + '; '.join(pc.errors[vorher:]))

        print('7. Server-Code (server/server.gs)')
        gs = pc.evaluate('serverCode()')
        ok('__KEY__' not in gs and "const SCHLUESSEL = '" in gs, 'Schlüssel wird beim Einrichten eingesetzt')
        ok(pc.evaluate('(c) => { try { new Function(c); return true; } catch (e) { return e.message; } }', gs) is True, 'server.gs ist gültiges JavaScript')
        ok('${' not in gs and '`' not in gs, 'server.gs ohne Backticks/${ (Übertragung in den Editor)')
        for f in re.findall(r'<script src="(js/[^"]+)"', idx):
            ok(f in sw, f'{f} steht im Offline-Cache (sw.js)')

        print('8. Falscher Schlüssel wird abgelehnt')
        msg = pc.evaluate('''async () => { const alt = SRV; SRV = { url: alt.url, key: 'falsch' }; try { await srv('ping'); return 'angenommen'; } catch (e) { return e.message; } finally { SRV = alt; } }''')
        ok('Schlüssel' in msg, f'Antwort: {msg}')

        print('9. QR-Code lokal, keine fremden Script-Quellen')
        fremd = [f + ': ' + m for f in [os.path.join('js', x) for x in os.listdir(os.path.join(ROOT, 'js'))] + ['index.html', 'pdf.js']
                 for m in re.findall(r'https://(?:cdnjs|cdn\.jsdelivr|unpkg|code\.jquery)[^\'"\s]*', open(os.path.join(ROOT, f), encoding='utf-8').read())]
        ok(not fremd, 'keine Scripte von fremden Servern ' + '; '.join(fremd))
        ok('vendor/qrcode.min.js' in sw, 'QR-Bibliothek im Offline-Cache (sw.js)')
        pc.evaluate('''() => { const d = document.createElement('div'); d.id = 'qr'; document.body.appendChild(d); qrZeigen(); }''')
        warten(pc, '!!document.querySelector("#qr canvas, #qr img")', 5000)
        ok(pc.evaluate('typeof QRCode') == 'function', 'QR-Code aus vendor/qrcode.min.js erzeugt')
        browser.close()
    srv.shutdown()
    print('10. Korrektur-Wege im Eingang (tests/korrektur.py, echter Server-Code)')
    sys.path.insert(0, os.path.join(ROOT, 'tests'))
    import korrektur
    FEHLER.extend(korrektur.main(einzeln=False))
    print('11. Sicherheit (tests/sicherheit.py: CSP, XSS, Server-Grenzen, DATEV, Wochenabschluss, Exporte)')
    import sicherheit
    FEHLER.extend(sicherheit.main(einzeln=False) or [])
    print('12. App-Sperre (tests/sperre.py: Passwort, Zeitsperre, Face ID/Windows Hello, Zurücksetzen)')
    import sperre
    sperre.main(einzeln=False)
    print('13. Gerätespeicher (tests/speicher.py: Neuöffnen behält Verbindung + Daten, Lesefehler überschreiben nichts)')
    import speicher
    speicher.main(einzeln=False)
    print('14. Sofortige Reaktion (tests/schnell.py: Belege/Zu zahlen im Hintergrund speichern, Server v20)')
    import schnell
    FEHLER.extend(schnell.main())
    print('15. OneDrive-Ablage (tests/onedrive.py: einzelner Fehler stoppt nicht alles, Hinweis + Knopf, nach Verbinden sofort)')
    import onedrive
    FEHLER.extend(onedrive.main())
    print()
    if FEHLER:
        print(f'{len(FEHLER)} Fehler.')
        sys.exit(1)
    print('Alle Tests bestanden.')


if __name__ == '__main__':
    main()
