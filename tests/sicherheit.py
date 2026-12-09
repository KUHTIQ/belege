"""Sicherheitstests (ab 1.25.8 / Server v13). Aufruf im Repo-Ordner:  python3 tests/sicherheit.py
(läuft auch in tests/regression.py mit).

S1  Content-Security-Policy: fremde/eingeschleuste Scripte werden vom Browser blockiert.
S2  XSS: Texte aus fremden Mails/PDFs/CSV (Lieferant, Betreff, Rechnungsnr., Notiz, Dateiname, IBAN, Posten,
    Bank-CSV) werden in allen Reitern und Fenstern nur als Text angezeigt.
S3  Server: falscher Schlüssel, Pfad-Ausbruch, fremde Datei-IDs, Daten-Schutz bei „put“, Mail-Grenzen, Dateiarten.
S4  DATEV Upload Mail: nur DATEV-Adressen, nur Dateien aus „2 Bereit für DATEV“, kein Doppelversand, Status getrennt.
S5  Wochenabschluss: Mail nur an das eigene Konto, Betreff ohne Beträge.
S6  Exporte: CSV-Formel-Einschleusung, SEPA nur mit gültiger IBAN, sichere Dateiart für Vorschauen.
S7  Verbindungslink: fremder Link ersetzt eine bestehende Verbindung nicht ohne Rückfrage.
Server-Teile laufen mit dem ECHTEN server/server.gs (tests/gs_attrappe.js bildet Google nach).
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, FEHLER, warten
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = 'k' * 24
ZAHL = [0]
# Typische Einschleus-Versuche: Tag, Attribut-Ausbruch mit " und ', Script-URL
GIFT = '<img src=x onerror="window.__xss=(window.__xss||0)+1">"\'><svg onload=window.__xss=1>`${1}`'


def ok(bed, text):
    ZAHL[0] += 1
    if not bed:
        print('  FEHLER ' + text)
        FEHLER.append('Sicherheit: ' + text)


def attrappe(page, base):
    page.goto(base + 'index.html')
    page.wait_for_function('typeof DB !== "undefined" && DB.data')
    page.add_script_tag(path=os.path.join(ROOT, 'tests', 'gs_attrappe.js'))
    page.evaluate('''async (k) => { const c = await (await fetch('server/server.gs')).text(); GsAttrappe.starten(c, k);
      SRV = { url: 'https://script.google.com/macros/s/TEST/exec', key: k }; await kvSet('server', SRV); }''', KEY)


def roh(page, body):
    """Server direkt aufrufen (wie ein Angreifer mit oder ohne Schlüssel)."""
    return page.evaluate('''async (b) => (await fetch('https://script.google.com/macros/s/TEST/exec', { method: 'POST', body: JSON.stringify(b) })).json()''', body)


def xss_frei(page, wo):
    page.wait_for_timeout(150)
    n = page.evaluate('''() => ({ xss: window.__xss || 0, img: document.querySelectorAll('img[src="x"], svg[onload]').length })''')
    ok(n['xss'] == 0 and n['img'] == 0, f'kein eingeschleuster Code in {wo} ({n})')


def main(einzeln=True):
    srv, base = server_starten()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()

        print('S1. Content-Security-Policy')
        ctx = browser.new_context(service_workers='block')
        ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")  # App-Sperre in diesen Tests offen; geprüft in tests/sperre.py
        page = ctx.new_page()
        fehler = []
        page.on('pageerror', lambda e: fehler.append(str(e)))
        page.goto(base + 'index.html')
        warten(page, 'typeof DB !== "undefined" && !!DB.data')  # ohne eval: CSP der App (M-A01)
        idx = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
        ok('http-equiv="Content-Security-Policy"' in idx and "object-src 'none'" in idx and "base-uri 'none'" in idx, 'CSP-Meta-Tag vorhanden')
        ok('<script>' not in idx, 'kein Inline-Script in index.html')
        r = page.evaluate('''() => { const s = document.createElement('script'); s.textContent = 'window.__inline = 1'; document.head.appendChild(s);
          const verstoss = []; document.addEventListener('securitypolicyviolation', v => verstoss.push(v.violatedDirective));
          const ext = document.createElement('script'); ext.src = 'https://example.org/boese.js'; document.head.appendChild(ext);
          const d = document.createElement('div'); d.innerHTML = '<img src=x onerror="window.__handler=1">'; document.body.appendChild(d);
          return new Promise(res => setTimeout(() => res({ inline: window.__inline || 0, ev: verstoss.some(v => /script-src/.test(v)) && !window.__boese ? 'blockiert' : 'erlaubt', handler: window.__handler || 0 }), 500)); }''')
        ok(r['inline'] == 0, 'eingeschleustes Inline-Script blockiert')
        ok(r['ev'] == 'blockiert', 'Script von fremdem Server blockiert')
        ok(r['handler'] == 0, 'onerror-Attribut blockiert (zweite Verteidigungslinie)')
        fremd = page.evaluate('''() => fetch('https://example.org/x').then(() => 'erlaubt').catch(() => 'blockiert')''')
        ok(fremd == 'blockiert', 'Daten an fremde Server blockiert (connect-src)')
        ok(page.evaluate('''() => { try { codeLesen('https://evil.example/exec#' + 'a'.repeat(24)); return codeLesen('https://evil.example/exec#' + 'a'.repeat(24)) === null; } catch (e) { return true; } }'''), 'Verbindungscode nur für script.google.com')
        ok(not fehler, 'keine Skriptfehler mit CSP ' + '; '.join(fehler))
        ctx.close()

        # Ab hier mit nachgebildetem Google (new Function im Testcode braucht bypass_csp – die Escapes werden so OHNE CSP-Schutz geprüft)
        ctx = browser.new_context(service_workers='block', bypass_csp=True, accept_downloads=True)
        ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")  # App-Sperre in diesen Tests offen; geprüft in tests/sperre.py
        page = ctx.new_page()
        fehler = []
        dialoge = []
        page.on('pageerror', lambda e: fehler.append(str(e)))
        page.on('dialog', lambda d: (dialoge.append(d.message), d.accept()))
        attrappe(page, base)

        print('S2. XSS – fremde Texte in allen Reitern und Fenstern')
        page.evaluate('''(g) => {
          const z = { status: 'offen', weg: 'ueberweisung', faellig: '2026-12-01', iban: g, empfaenger: g, zweck: g, skontoProz: 0, protokoll: [{ zeit: g, aktion: g }] };
          GsAttrappe.beleg({ id: 'x1', msg: 'm1', thread: 't1', datum: '2026-12-01', lieferant: g, betreff: g, von: g, rnr: g, notiz: g, label: g, dateiname: g + '.pdf', betrag: 10, typVorschlag: g }, g);
          GsAttrappe.beleg({ id: 'x2', msg: 'm2', thread: 't2', datum: '2026-12-02', lieferant: g, betreff: g, rnr: g, dateiname: g + '.pdf', betrag: 20, status: 'geprueft', typ: 'Betriebsausgaben', nr: 1, zahlung: z, datev: { status: 'versendet', an: g, versendetAm: g, protokoll: [{ aktion: 'Fehler', text: g }] } });
          GsAttrappe.beleg({ id: 'x3', msg: 'm3', thread: 't3', datum: '2026-12-03', lieferant: g, betreff: g, dateiname: g + '.pdf', betrag: 30, status: 'geprueft', art: 'mahnung', bezug: 'x1', dublette: 'x1' });
          GsAttrappe.beleg({ id: 'x4', msg: 'm4', thread: 't4', datum: '2026-12-04', lieferant: g, betreff: g, dateiname: g + '.pdf', betrag: 40, status: 'hochgeladen', typ: g, nr: 2, hochgeladenAm: '2026-12-05' });
        }''', GIFT)
        page.evaluate('''(g) => srv('fehlend', { neu: [{ datum: '2026-12-01', konto: g, text: g, betrag: 12, typ: g, hinweis: g, notiz: g }] })''', GIFT)
        page.evaluate('async () => { await einLaden(); await hzFehlendLaden(); }')
        for f in ['neu', 'geprueft', 'hochgeladen', 'info', 'alle']:
            page.evaluate('(f) => { EIN.filter = f; location.hash = "#/eingang"; route(); }', f)
            xss_frei(page, f'Eingang › {f}')
        for id in ['x1', 'x2', 'x3', 'x4']:
            page.evaluate('(id) => einOeffnen(id)', id)
            page.wait_for_timeout(300)
            xss_frei(page, f'Prüf-Fenster {id}')
            page.evaluate('closeModal()')
        for h in ['#/zahlen', '#/hinzu', '#/uebersicht', '#/einstellungen']:
            page.evaluate('(h) => { location.hash = h; }', h)
            page.wait_for_timeout(300)
            xss_frei(page, h)
        page.evaluate('''(g) => { SUCHQ = 'x'; location.hash = '#/suche'; route(); }''', GIFT)
        page.evaluate('''() => { const i = document.querySelector('#view input, main input'); if (i) { i.value = 'svg'; i.dispatchEvent(new Event('input', { bubbles: true })); } }''')
        xss_frei(page, 'Suche')
        # Reiter „Belege“: „Was ist das?“-Fenster mit fremdem Dateinamen
        page.evaluate('''(g) => { location.hash = '#/hinzu'; route(); }''', GIFT)
        page.evaluate('''() => { const e = EIN.liste.find(x => x.id === 'x1'); if (typeof hzFragen === 'function') { try { hzFragen(e, new File(['%PDF-1.4'], e.dateiname, { type: 'text/html' })); } catch (x) { } } }''')
        page.wait_for_timeout(300)
        xss_frei(page, 'Reiter Belege › Was ist das?')
        page.evaluate('closeModal()')
        # Bank-CSV mit eingeschleusten Texten
        csv = 'Auftragskonto;Buchungstag;Buchungstext;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Betrag\n' + \
              'DE00;01.12.26;' + GIFT.replace(';', ',') + ';' + GIFT.replace(';', ',') + ';' + GIFT.replace(';', ',') + ';-12,34\n'
        page.evaluate('''async (t) => { location.hash = '#/konto'; await kaDatei(new File([t], 'x<img src=x onerror=window.__xss=1>.csv')); KA.filter = 'alle'; route(); }''', csv)
        xss_frei(page, 'Kontoabgleich')
        # Fehlerprotokoll/Toasts: Meldung mit HTML
        page.evaluate('''(g) => toast(g, true)''', GIFT)
        xss_frei(page, 'Hinweis (toast)')
        # Gmail-Signatur wird inert gelesen
        r = page.evaluate('''(g) => { htmlZuText(g + '<br>Gruß'); return new Promise(res => setTimeout(() => res(window.__xss || 0), 200)); }''', GIFT)
        ok(r == 0, 'Gmail-Signatur wird ohne Ausführen in Text umgewandelt')
        ok(not fehler, 'keine Skriptfehler bei fremden Texten ' + '; '.join(fehler[:3]))

        print('S3. Server – Schlüssel, Pfade, Datei-IDs, Daten, Mail')
        for body, was in [({'cmd': 'ping'}, 'ohne Schlüssel'), ({'cmd': 'ping', 'key': 'falsch'}, 'falscher Schlüssel'), ({'cmd': 'ping', 'key': ['k' * 24]}, 'Schlüssel als Liste'),
                          ({'cmd': 'ping', 'key': 'k' * 23}, 'Schlüssel ein Zeichen zu kurz'), ({'cmd': 'ping', 'key': 'k' * 25}, 'Schlüssel ein Zeichen zu lang'), ({'cmd': 'get', 'key': 'K' * 24, 'pfad': ['kuhtiq-daten.json']}, 'Groß/klein')]:
            j = roh(page, body)
            ok(not j.get('ok') and 'Schlüssel' in j.get('err', ''), f'{was} abgelehnt')
        ok(roh(page, {'cmd': 'ping', 'key': KEY}).get('version') >= 13, 'Server meldet mindestens v13')
        k = {'key': KEY}
        for pfad, was in [(['Eingangsbelege', 'register.json'], 'Register'), (['..', 'x.json'], '..'), (['a/b.json'], 'Schrägstrich'), ([], 'leer'), ('kuhtiq-daten.json', 'kein Array'), (['Fehlerprotokoll.txt'], 'Nicht-JSON')]:
            j = roh(page, {**k, 'cmd': 'get', 'pfad': pfad})
            ok(not j.get('ok'), f'get {was} abgelehnt')
        j = roh(page, {**k, 'cmd': 'put', 'pfad': ['Eingangsbelege', 'register.json'], 'text': '[]', 'ver': 0})
        ok(not j.get('ok') and len(page.evaluate('GsAttrappe.register()')) == 4, 'put auf Register abgelehnt, Register unverändert')
        j = roh(page, {**k, 'cmd': 'put', 'pfad': ['kuhtiq-daten.json'], 'text': 'kaputt', 'ver': 0})
        ok(not j.get('ok'), 'put mit ungültigen Daten abgelehnt')
        j = roh(page, {**k, 'cmd': 'put', 'pfad': ['kuhtiq-daten.json'], 'text': '{"belege":[]}'})
        ok(j.get('konflikt'), 'put ohne Versionsstand wird nicht blind überschrieben')
        v = roh(page, {**k, 'cmd': 'get', 'pfad': ['kuhtiq-daten.json']})['ver']
        roh(page, {**k, 'cmd': 'put', 'pfad': ['kuhtiq-daten.json'], 'text': '{"belege":[1]}', 'ver': v})
        v = roh(page, {**k, 'cmd': 'get', 'pfad': ['kuhtiq-daten.json']})['ver']
        roh(page, {**k, 'cmd': 'put', 'pfad': ['kuhtiq-daten.json'], 'text': '{"belege":[2]}', 'ver': v})
        sich = page.evaluate('''() => Object.values(GsAttrappe.ST.dateien).filter(d => d.ordner === 'KUHTIQ Belege/Sicherungen Server').length''')
        ok(sich == 1, f'Tagessicherung vor dem Überschreiben (1 Kopie je Tag, gefunden {sich})')
        # Server-Daten wieder auf den App-Stand setzen (die Test-Daten oben sind keine gültigen Belege und würden beim nächsten Abgleich übernommen)
        v = roh(page, {**k, 'cmd': 'get', 'pfad': ['kuhtiq-daten.json']})['ver']
        roh(page, {**k, 'cmd': 'put', 'pfad': ['kuhtiq-daten.json'], 'text': page.evaluate('() => JSON.stringify(DB.data)'), 'ver': v})
        pdf_b64 = page.evaluate("btoa('%PDF-1.4 test')")
        for pfad, b64, was in [(['Eingangsbelege', '2026', 'x.pdf'], pdf_b64, 'in Eingangsbelege'), (['Rechnungen', '2026', 'x.json'], pdf_b64, 'Endung .json'),
                               (['Rechnungen', '2026', 'x.pdf'], page.evaluate("btoa('<html>')"), 'kein PDF-Inhalt'), (['Rechnungen', '..', 'x.pdf'], pdf_b64, '..')]:
            j = roh(page, {**k, 'cmd': 'pdf', 'pfad': pfad, 'b64': b64})
            ok(not j.get('ok'), f'pdf {was} abgelehnt')
        ok(roh(page, {**k, 'cmd': 'pdf', 'pfad': ['Rechnungen', '2026', 'RE-2026-0001.pdf'], 'b64': pdf_b64}).get('ok'), 'pdf an richtiger Stelle erlaubt')
        fremd = page.evaluate('''() => { const id = 'fremd1'; GsAttrappe.ST.dateien[id] = { name: 'privat.pdf', typ: 'application/pdf', bytes: new TextEncoder().encode('%PDF geheim'), ordner: 'Privat' }; return id; }''')
        for body in [{'cmd': 'eingangDatei', 'id': fremd}, {'cmd': 'eingangSetzen', 'id': fremd, 'status': 'geprueft'}, {'cmd': 'eingangAnalyse', 'id': fremd}, {'cmd': 'datevSenden', 'ids': [fremd]}]:
            j = roh(page, {**k, **body})
            ok(not j.get('ok') or all(not x.get('ok') for x in j.get('ergebnis', [{}])), f'{body["cmd"]} mit fremder Datei-ID abgelehnt')
        ok(page.evaluate("GsAttrappe.ST.dateien.fremd1.ordner") == 'Privat', 'fremde Datei unberührt')
        # Mail
        page.evaluate('GsAttrappe.ST.mails.length = 0')
        gut = {**k, 'cmd': 'mail', 'an': 'kunde@beispiel.de', 'betreff': 'Rechnung', 'text': GIFT, 'html': '<a href="https://phish.example">Hier klicken</a>', 'von': 'vertrieb@kuhtiq.de', 'pdf': pdf_b64, 'dateiname': 'RE.pdf'}
        ok(roh(page, gut).get('ok'), 'normale Mail an Kunden geht')
        m = page.evaluate('GsAttrappe.ST.mails[0]')
        ok('phish.example' not in m['o'].get('htmlBody', '') and '<img' not in m['o'].get('htmlBody', ''), 'fremdes HTML wird nicht versendet, Text ist maskiert')
        for zus, was in [({'an': ','.join(f'a{i}@x.de' for i in range(6))}, '6 Empfänger'), ({'an': 'kein-mail'}, 'ungültige Adresse'), ({'an': 'a@x.de\nBcc: b@y.de'}, 'Kopfzeilen-Einschleusung'),
                         ({'von': 'chef@bank.example'}, 'fremder Absender'), ({'pdf': page.evaluate("btoa('MZ exe')")}, 'Anhang kein PDF'), ({'an': ''}, 'ohne Empfänger')]:
            j = roh(page, {**gut, **zus})
            ok(not j.get('ok'), f'Mail {was} abgelehnt')
        for i in range(40):
            j = roh(page, gut)
            if not j.get('ok'):
                break
        ok('Tageslimit' in j.get('err', ''), f'Tageslimit für Kundenmails greift ({len(page.evaluate("GsAttrappe.ST.mails"))} Mails)')
        prot = page.evaluate('''() => { const d = Object.values(GsAttrappe.ST.dateien).find(x => x.name === 'Mailprotokoll.txt'); return d ? new TextDecoder().decode(d.bytes) : ''; }''')
        ok('kunde@beispiel.de' in prot, 'jede Mail steht im Mailprotokoll')
        j = roh(page, {**k, 'cmd': 'nachtrag', 'name': 'x.html', 'typ': 'text/html', 'b64': page.evaluate("btoa('<script>alert(1)</script>')")})
        typ = page.evaluate('''(id) => { const e = GsAttrappe.register().find(x => x.id === id); return e ? GsAttrappe.ST.dateien[e.datei].typ : ''; }''', (j.get('eintrag') or {}).get('id'))
        ok(typ == 'application/octet-stream', f'Nachtrag als HTML wird nicht als HTML gespeichert ({typ})')

        print('S4. DATEV Upload Mail')
        j = roh(page, {**k, 'cmd': 'datevEinstellungen', 'adressen': {'Betriebsausgaben': 'boese@gmail.com'}})
        ok(not j.get('ok'), 'Nicht-DATEV-Adresse abgelehnt')
        j = roh(page, {**k, 'cmd': 'datevEinstellungen', 'adressen': {'Betriebsausgaben': 'x@evil-datev.de.example'}})
        ok(not j.get('ok'), 'Schein-DATEV-Domain abgelehnt')
        j = roh(page, {**k, 'cmd': 'datevEinstellungen', 'adressen': {'Betriebsausgaben': 'x@mail.datev.de'}})
        ok(not j.get('ok'), 'andere datev.de-Adresse (nicht Upload Mail) abgelehnt')
        j = roh(page, {**k, 'cmd': 'datevEinstellungen', 'adressen': {'Betriebsausgaben': 'ba-123@uploadmail.datev.de'}, 'freitag': False})
        ok(j.get('ok') and j['adressen'] == {'Betriebsausgaben': 'ba-123@uploadmail.datev.de'} and j['absenderOk'], 'DATEV-Adresse gespeichert, Absender ok')
        ok('datev.de' not in json.dumps(page.evaluate('DB.data')), 'Adresse nicht in den App-Daten')
        page.evaluate('''() => { GsAttrappe.beleg({ id: 'd1', msg: 'md1', thread: 'td1', datum: '2026-12-01', lieferant: 'Lief', betrag: 5 }); GsAttrappe.beleg({ id: 'd2', msg: 'md2', thread: 'td2', datum: '2026-12-01', lieferant: 'Lief2', betrag: 6 }); GsAttrappe.ST.mails.length = 0; }''')
        for id in ['d1', 'd2']:
            roh(page, {**k, 'cmd': 'eingangSetzen', 'id': id, 'status': 'geprueft', 'art': 'rechnung', 'typ': 'Betriebsausgaben'})
        j = roh(page, {**k, 'cmd': 'datevSenden', 'ids': ['d1', 'x1']})
        e = {x['id']: x for x in j['ergebnis']}
        ok(e['d1']['ok'] and not e['x1']['ok'], 'nur „Bereit für DATEV“ wird gesendet')
        m = page.evaluate('GsAttrappe.ST.mails')
        ok(len(m) == 1 and m[0]['an'] == 'ba-123@uploadmail.datev.de' and m[0]['o'].get('from') == 'operator@kuhtiq.de' and len(m[0]['o'].get('attachments', [])) == 1, 'eine Mail je Beleg, an DATEV, von operator@, genau ein Anhang')
        reg = {x['id']: x for x in page.evaluate('GsAttrappe.register()')}
        d1o = page.evaluate('''() => { const e = GsAttrappe.register().find(x => x.id === 'd1'); return GsAttrappe.ST.dateien[e.datei].ordner; }''')
        ok(reg['d1']['status'] == 'hochgeladen' and reg['d1']['datev']['status'] == 'uebernommen' and reg['d1']['hochgeladenAm'] and reg['d1']['datev']['versendetAm'], 'v19: gesendet = erledigt → Status „hochgeladen“, DATEV „übernommen“')
        ok('3 Hochgeladen/2026/Q4/Betriebsausgaben' in d1o, f'v19: Datei liegt danach in „3 Hochgeladen › 2026 › Q4 › Belegtyp“ ({d1o})')
        ok([p['aktion'] for p in reg['d1']['datev']['protokoll']][-2:] == ['versendet', 'nach „3 Hochgeladen“'], 'Versandprotokoll bleibt und nennt das Verschieben')
        j = roh(page, {**k, 'cmd': 'datevSenden', 'ids': ['d1']})
        ok(not j['ergebnis'][0]['ok'] and len(page.evaluate('GsAttrappe.ST.mails')) == 1, 'kein Doppelversand')
        j = roh(page, {**k, 'cmd': 'datevSenden', 'ids': ['d1'], 'erneut': True})
        ok(not j['ergebnis'][0]['ok'] and len(page.evaluate('GsAttrappe.ST.mails')) == 1, 'auch „erneut“ sendet nichts, was schon unter „Bei DATEV“ liegt')
        roh(page, {**k, 'cmd': 'hochgeladen', 'ids': ['d1'], 'zurueck': True})
        d1 = next(x for x in page.evaluate('GsAttrappe.register()') if x['id'] == 'd1')
        ok(d1['status'] == 'geprueft' and d1['datev']['status'] == 'versendet' and not d1['hochgeladenAm'], '„doch nicht hochgeladen“ → zurück nach „Bereit“, Status „versendet“')
        page.evaluate('''() => { const e = GsAttrappe.register().find(x => x.id === 'd2'); GsAttrappe.ST.dateien[e.datei].ordner = 'KUHTIQ Belege/Privat'; }''')
        j = roh(page, {**k, 'cmd': 'datevSenden', 'ids': ['d2']})
        ok(not j['ergebnis'][0]['ok'] and 'Bereit' in j['ergebnis'][0]['err'], 'Datei außerhalb „2 Bereit für DATEV“ wird nicht gesendet')
        roh(page, {**k, 'cmd': 'hochgeladen', 'ids': ['d1'], 'datum': '2026-12-06'})
        d1 = next(x for x in page.evaluate('GsAttrappe.register()') if x['id'] == 'd1')
        ok(d1['status'] == 'hochgeladen' and d1['datev']['status'] == 'uebernommen', '„Als hochgeladen markieren“ (alter Stand „versendet“) → übernommen + „3 Hochgeladen“')
        roh(page, {**k, 'cmd': 'hochgeladen', 'ids': ['d1'], 'zurueck': True})
        # v18: nur PDF/TIF – XML, Bilder, falsches PDF werden „von Hand“ markiert, nicht gesendet
        n0 = len(page.evaluate('GsAttrappe.ST.mails'))
        page.evaluate('''() => {
          GsAttrappe.beleg({ id: 'dx', datum: '2026-12-01', lieferant: 'LX', betrag: 7, dateiname: 'r.xml' });
          GsAttrappe.beleg({ id: 'dj', datum: '2026-12-01', lieferant: 'LJ', betrag: 8, dateiname: 'r.jpg' });
          GsAttrappe.beleg({ id: 'df', datum: '2026-12-01', lieferant: 'LF', betrag: 9, dateiname: 'r.pdf' });
          GsAttrappe.beleg({ id: 'dt', datum: '2026-12-01', lieferant: 'LT', betrag: 9, dateiname: 'r.tif' });
          const R = GsAttrappe.register(), D = GsAttrappe.ST.dateien, f = id => D[R.find(x => x.id === id).datei];
          f('dx').typ = 'application/xml'; f('dj').typ = 'image/jpeg'; f('df').bytes = new TextEncoder().encode('<html>');
          f('dt').typ = 'image/tiff'; f('dt').bytes = new Uint8Array([73, 73, 42, 0, 8, 0, 0, 0]);
        }''')
        for id in ['dx', 'dj', 'df', 'dt']:
            roh(page, {**k, 'cmd': 'eingangSetzen', 'id': id, 'status': 'geprueft', 'art': 'rechnung', 'typ': 'Betriebsausgaben'})
        j = roh(page, {**k, 'cmd': 'datevSenden', 'ids': ['dx', 'dj', 'df', 'dt']})
        e = {x['id']: x for x in j['ergebnis']}
        ok(not e['dx']['ok'] and 'von Hand' in e['dx']['err'] and 'XML' in e['dx']['err'], 'XML (E-Rechnung) wird nicht gesendet → von Hand')
        ok(not e['dj']['ok'] and 'JPG' in e['dj']['err'], 'JPG wird nicht gesendet → von Hand')
        ok(not e['df']['ok'] and 'PDF' in e['df']['err'], '„PDF“ ohne PDF-Inhalt wird nicht gesendet')
        ok(e['dt']['ok'], 'TIF wird gesendet')
        ok(len(page.evaluate('GsAttrappe.ST.mails')) == n0 + 1, 'nur eine Mail (TIF) verschickt')
        reg = {x['id']: x for x in page.evaluate('GsAttrappe.register()')}
        ok(reg['dx']['datev'].get('vonHand') and not reg['dx']['datev'].get('status') and reg['dx']['status'] == 'geprueft', 'XML bleibt „Bereit“, Markierung „von Hand“')
        ok(not reg['dt']['datev'].get('vonHand') and reg['dt']['status'] == 'hochgeladen' and reg['dt']['datev']['status'] == 'uebernommen', 'TIF versendet → „Bei DATEV“')
        ok(page.evaluate('''() => { const R = GsAttrappe.register(), D = GsAttrappe.ST.dateien; return ['dx','dj','df'].every(id => D[R.find(x => x.id === id).datei].ordner.includes('2 Bereit für DATEV')); }'''), 'nicht gesendete bleiben in „2 Bereit für DATEV“')
        # alte, zu weit gefasste Adresse wird beim Senden abgelehnt
        page.evaluate('''() => GsAttrappe.ST.props && (GsAttrappe.ST.props['datev:adressen'] = JSON.stringify({ Betriebsausgaben: 'x@mail.datev.de' }))''')
        if page.evaluate("!!GsAttrappe.ST.props"):
            j = roh(page, {**k, 'cmd': 'datevSenden', 'ids': ['d1'], 'erneut': True})
            ok(not j['ergebnis'][0]['ok'] and 'Upload-Mail' in j['ergebnis'][0]['err'], 'gespeicherte Nicht-Upload-Mail-Adresse wird beim Senden abgelehnt')
            roh(page, {**k, 'cmd': 'datevEinstellungen', 'adressen': {'Betriebsausgaben': 'ba-123@uploadmail.datev.de'}})
        page.evaluate("GsAttrappe.ST.aliases.length = 0")
        j = roh(page, {**k, 'cmd': 'datevSenden', 'ids': ['d1'], 'erneut': True})
        ok(not j.get('ok') and 'Senden als' in j.get('err', ''), 'ohne Absender operator@ wird nichts gesendet')
        page.evaluate("GsAttrappe.ST.aliases.push('operator@kuhtiq.de')")
        # App: Knopf erscheint, Chip „an DATEV gesendet“
        page.evaluate('async () => { SV.version = null; DATEV.geladen = false; await einLaden(); EIN.filter = "geprueft"; location.hash = "#/eingang"; route(); }')
        page.wait_for_timeout(600)
        ok(page.evaluate('!!document.querySelector("[data-act=datev-senden]")'), 'Knopf „An DATEV senden“ sichtbar (Server v13 + Adresse)')
        ok('an DATEV gesendet' in page.evaluate('document.querySelector("main").innerText'), 'Chip „an DATEV gesendet“')
        txt = page.evaluate('document.querySelector("main").textContent')
        ok('Als übernommen markieren' not in txt and 'unter „Bei DATEV“' in txt and page.evaluate('!!document.querySelector("[data-act=ein-hoch]")'), 'v19: kein „Als übernommen markieren“, Hinweis „Bei DATEV“, „Als hochgeladen markieren“ bleibt für „von Hand“')
        page.evaluate('() => { EIN.filter = "hochgeladen"; route(); }')
        page.wait_for_timeout(300)
        ok('an DATEV gesendet' in page.evaluate('document.querySelector("main").textContent'), 'Reiter „Bei DATEV“: Chip „an DATEV gesendet“ sichtbar')
        # Freitags-Automatik: gleiches Verhalten (gesendet = „Bei DATEV“), „von Hand“ wird übersprungen
        page.evaluate('''() => { GsAttrappe.beleg({ id: 'dfr', datum: '2026-11-20', lieferant: 'LFr', betrag: 4 }); GsAttrappe.ST.mails.length = 0; }''')
        roh(page, {**k, 'cmd': 'eingangSetzen', 'id': 'dfr', 'status': 'geprueft', 'art': 'rechnung', 'typ': 'Betriebsausgaben'})
        roh(page, {**k, 'cmd': 'datevEinstellungen', 'freitag': True})
        page.evaluate('() => GsAttrappe.freitag()')
        reg = {x['id']: x for x in page.evaluate('GsAttrappe.register()')}
        dm = [m for m in page.evaluate('GsAttrappe.ST.mails') if 'uploadmail.datev.de' in m['an']]
        ok(len(dm) == 1 and reg['dfr']['status'] == 'hochgeladen' and reg['dfr']['datev']['status'] == 'uebernommen' and 'Q4' in page.evaluate("GsAttrappe.ordnerVon('dfr')"), 'Freitags-Automatik: nur der neue Beleg gesendet → „Bei DATEV“')
        ok(reg['dx']['status'] == 'geprueft' and reg['d1']['status'] == 'geprueft', 'Freitags-Automatik: „von Hand“ und schon Gesendetes bleiben liegen')
        roh(page, {**k, 'cmd': 'datevEinstellungen', 'freitag': False})

        print('S5. Wochenabschluss')
        page.evaluate('() => { GsAttrappe.ST.mails.length = 0; KZ_GEMELDET = Date.now() + 864e5; }')
        roh(page, {**k, 'cmd': 'kennzahlen', 'kennzahlen': {'offen': 2, 'offenSumme': 300, 'ueberfaellig': 1, 'ueberfaelligSumme': 100}})
        j = roh(page, {**k, 'cmd': 'wochenabschluss', 'senden': True})
        m = page.evaluate('GsAttrappe.ST.mails')
        ok(j.get('ok') and len(m) == 1 and m[0]['an'] == 'test@example.org', 'Wochenmail nur an das eigene Konto')
        ok('€' not in m[0]['betreff'] and not any(ch.isdigit() and ',' in m[0]['betreff'] for ch in m[0]['betreff']), f'Betreff ohne Beträge ({m[0]["betreff"]})')
        print(m[0]['text']) if einzeln else None
        ok('Kundenrechnungen' in m[0]['text'] and 'gesendet, aber noch nicht unter „Bei DATEV“: 2' in m[0]['text'], 'Wochenmail enthält DATEV-Stand und Kundenrechnungen')
        z = j['zahlen']
        ok(z['datevVersendet'] == 2 and z['kunden']['offen'] == 2, 'Zahlen stimmen')
        roh(page, {**k, 'cmd': 'wochenabschluss', 'an': False})
        ok(not roh(page, {**k, 'cmd': 'wochenabschluss'})['an'], 'Wochenmail abschaltbar')
        page.evaluate('() => { WOCHE.daten = null; location.hash = "#/uebersicht"; route(); }')
        page.wait_for_timeout(600)
        print(page.evaluate('() => [SV.version, WOCHE.err, document.querySelector("main").innerText.slice(0, 300)]')) if einzeln else None
        ok('Wochenabschluss' in page.evaluate('document.querySelector("main").textContent') and 'Wochenmail jetzt senden' in page.evaluate('document.querySelector("main").textContent'), 'Kachel „Wochenabschluss“ in der Übersicht')
        page.evaluate('() => { location.hash = "#/einstellungen"; route(); }')
        page.wait_for_timeout(800)
        ok(page.evaluate('!!document.querySelector("[data-datev=Betriebsausgaben]")'), 'Einstellungen › DATEV Upload Mail sichtbar')

        print('S6. Exporte und Dateiarten')
        r = page.evaluate('''() => [csvZelle('=HYPERLINK("http://x")'), csvZelle('+1'), csvZelle('@SUM(A1)'), csvZelle('-12,50'), csvZelle('Müller "GmbH"')]''')
        ok(r[0].startswith('"\'=') and r[1].startswith('"\'+') and r[2].startswith('"\'@'), f'Formeln entschärft {r[:3]}')
        ok(r[3] == '"-12,50"' and r[4] == '"Müller ""GmbH"""', f'Zahlen und Text unverändert {r[3:]}')
        r = page.evaluate('''() => [sicherTyp('text/html'), sicherTyp('image/svg+xml'), sicherTyp('text/html; name=a.pdf'), sicherTyp('application/pdf'), sicherTyp('', 'a.pdf'), sicherTyp('image/jpeg'), sicherTyp('application/xhtml+xml')]''')
        ok(r == ['application/octet-stream', 'application/octet-stream', 'application/octet-stream', 'application/pdf', 'application/pdf', 'image/jpeg', 'application/octet-stream'], f'Vorschau nur als PDF/Bild/XML {r}')
        ok(page.evaluate("[ibanOk('DE89 3704 0044 0532 0130 00'), ibanOk('DE89370400440532013001'), ibanOk('DE89<x>')]") == [True, False, False], 'IBAN-Prüfung')
        xml = page.evaluate('''(g) => sepaDatei([{ id: 's', lieferant: g, betrag: 5, waehrung: 'EUR', rnr: g, zahlung: { iban: 'DE89 3704 0044 0532 0130 00', zweck: g, empfaenger: g } }], '2026-12-06')''', GIFT)
        ok('<img' not in xml and '<svg' not in xml and '<IBAN>DE89370400440532013000</IBAN>' in xml, 'SEPA-Datei maskiert Texte, IBAN ohne Leerzeichen')

        print('S7. Verbindungslink')
        dialoge.clear()
        page.on('dialog', lambda d: None)
        ctx2 = browser.new_context(service_workers='block')
        ctx2.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")  # App-Sperre in diesen Tests offen; geprüft in tests/sperre.py
        p2 = ctx2.new_page()
        d2 = []
        p2.on('dialog', lambda d: (d2.append(d.message), d.dismiss()))
        p2.goto(base + 'index.html')
        warten(p2, 'typeof DB !== "undefined" && !!DB.data')  # ohne eval: CSP der App (M-A01)
        p2.evaluate('''async () => { await kvSet('server', { url: 'https://script.google.com/macros/s/' + 'A'.repeat(40) + '/exec', key: 'a'.repeat(24) }); }''')
        p2.goto('about:blank')
        p2.goto(base + 'index.html#verbinden=' + 'B' * 40 + '.' + 'b' * 24)
        for _ in range(40):
            p2.wait_for_timeout(100)
            if p2.evaluate('() => typeof SRV !== "undefined" && !!SRV'):
                break
        p2.wait_for_timeout(300)
        ok(d2 and 'schon mit einem Server verbunden' in d2[0], 'fremder Link fragt nach')
        ok(p2.evaluate('SRV.url').find('A' * 40) > 0 and 'verbinden' not in p2.evaluate('location.hash'), 'bei „Abbrechen“ bleibt die alte Verbindung, Link verschwindet aus der Adresszeile')
        ctx2.close()
        browser.close()
    srv.shutdown()
    print(f'  {ZAHL[0]} Sicherheitsprüfungen, {len([f for f in FEHLER if f.startswith("Sicherheit")])} Fehler')
    return [f for f in FEHLER if f.startswith('Sicherheit')] if not einzeln else None


if __name__ == '__main__':
    main()
    if FEHLER:
        sys.exit(1)
