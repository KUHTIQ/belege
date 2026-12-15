"""Korrektur-Wege im Eingang (ab 1.25.7): jede Fehlbedienung muss sich über „Zurück zu „Zu prüfen““
vollständig zurücksetzen und neu bewerten lassen – und auch direkt („Änderungen speichern“) korrigieren lassen.

Läuft mit dem ECHTEN Server-Code (server/server.gs) im Browser, Google-Dienste nachgebildet (tests/gs_attrappe.js).
Aufruf im Repo-Ordner:  python3 tests/korrektur.py   (wird auch von tests/regression.py aufgerufen)

Geprüft je Ausgangszustand × Ziel: Status, Drive-Ordner, Dateiname, Gmail-Label/Archiv, „Zu zahlen“,
Zahlungsstatus, Fehlende-Belege-Posten, DATEV-Datum, OneDrive-Pfad (einPfad), Kontoabgleich-Auswahl.
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, FEHLER
ZAHL = [0]


def ok(bed, text):
    ZAHL[0] += 1
    if not bed:
        print('  FEHLER ' + text)
        FEHLER.append(text)
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = 'k' * 24
TEXT = 'Rechnung RE-{n} Gesamtbetrag 119,00 EUR zahlbar bis 20.12.2026 IBAN DE89 3704 0044 0532 0130 00 2% Skonto bei Zahlung innerhalb 7 Tagen'

START = ['rechnung-offen', 'rechnung-bezahlt', 'rechnung-lastschrift', 'rechnung-ueberwiesen', 'rechnung-posten', 'gutschrift',
         'mahnung', 'info', 'verlauf', 'hochgeladen', 'aussortiert', 'eigen', 'mahnung-eingesammelt']
ZIEL = ['rechnung-offen', 'rechnung-lastschrift', 'rechnung-bezahlt', 'rechnung-posten', 'gutschrift', 'mahnung', 'info', 'verlauf', 'aussortiert', 'eigen']


class App:
    def __init__(self, page):
        self.p = page
        self.n = 0

    def js(self, code, arg=None):
        return self.p.evaluate(code, arg)

    def warten(self):
        self.p.wait_for_function('EIN_OFFEN === 0', timeout=8000)
        self.p.wait_for_timeout(30)

    def neuer_beleg(self, art='rechnung'):
        self.n += 1
        n = self.n
        e = {'id': f'm{n}-0', 'msg': f'm{n}', 'thread': f't{n}', 'datum': '2026-12-01', 'lieferant': f'Lieferant {n}', 'betrag': 119.0, 'art': art, 'rnr': f'RE-{n}'}
        self.js('([e, t]) => GsAttrappe.beleg(e, t)', [e, TEXT.format(n=n)])
        if art in ('rechnung', 'gutschrift'):  # so wie sammelnIntern: Rechnungen werden gleich ausgelesen
            self.js("(id) => srv('eingangAnalyse', { id })", e['id'])
        self.js('async () => { while (EIN.laden) await new Promise(r => setTimeout(r, 50)); await einLaden(); }')
        return e['id']

    def posten(self, betrag=119.0):
        j = self.js("(b) => srv('fehlend', { neu: [{ datum: '2026-12-03', konto: 'Amex', text: 'Testbuchung', betrag: b, typ: 'Betriebsausgaben' }] }).then(j => { HZ.fehlend = j.liste; return j.liste[j.liste.length - 1].id; })", betrag)
        return j

    def oeffnen(self, id):
        self.js('(id) => { closeModal(); einOeffnen(id); }', id)
        self.p.wait_for_selector('#einf')

    def klick(self, m):
        self.p.wait_for_selector(f'#modal [data-m="{m}"]', timeout=20000)
        self.p.click(f'#modal [data-m="{m}"]')
        self.warten()

    def ablegen(self, id, ziel, posten_id=None):
        """Im Prüf-Fenster einordnen (Ziel aus ZIEL)."""
        self.oeffnen(id)
        f = '#einf '
        if ziel in ('aussortiert', 'eigen'):
            self.klick(ziel)
            return
        art = ziel.split('-')[0]
        self.p.select_option(f + '[name=art]', art)
        if art in ('rechnung', 'gutschrift'):
            self.p.select_option(f + '[name=typ]', 'Betriebsausgaben')
        if art == 'rechnung':
            zst = {'offen': 'offen', 'lastschrift': 'automatisch', 'bezahlt': 'bezahlt', 'posten': 'offen'}[ziel.split('-')[1]]
            self.p.select_option(f + '[name=zstatus]', zst)
        if ziel == 'rechnung-posten':
            self.p.select_option(f + '[name=posten]', posten_id)
        self.klick('geprueft')

    def herstellen(self, start):
        """Beleg im gewünschten Ausgangszustand erzeugen – über dieselben Wege wie Kai."""
        info = {}
        if start == 'mahnung-eingesammelt':  # Server hat „Mahnung“ geraten → nie ausgelesen, keine Zahlungsdaten
            return self.neuer_beleg('mahnung'), info
        id = self.neuer_beleg()
        if start in ('rechnung-offen', 'rechnung-bezahlt', 'rechnung-lastschrift', 'gutschrift', 'mahnung', 'info', 'verlauf', 'aussortiert', 'eigen'):
            self.ablegen(id, start)
        elif start == 'rechnung-ueberwiesen':
            self.ablegen(id, 'rechnung-offen')
            self.js("(id) => srv('zahlungSetzen', { id, zahlung: { status: 'bezahlt', bezahltAm: '2026-12-04', bezahltBetrag: 119, konto: 'Kreissparkasse' }, eintrag: { aktion: 'bezahlt', am: '2026-12-04' } }).then(j => { EIN.liste = j.liste; })", id)
        elif start == 'rechnung-posten':
            info['posten'] = self.posten()
            self.ablegen(id, 'rechnung-posten', info['posten'])
        elif start == 'hochgeladen':
            self.ablegen(id, 'rechnung-offen')
            self.js("(id) => srv('hochgeladen', { ids: [id], datum: '2026-12-04' }).then(j => { EIN.liste = j.liste; })", id)
        return id, info

    def zustand(self, id):
        return self.js('''(id) => { const e = EIN.liste.find(x => x.id === id), r = GsAttrappe.register().find(x => x.id === id);
          return { app: e, srv: r, ordner: GsAttrappe.ordnerVon(id), labels: GsAttrappe.labels(r.thread), archiviert: GsAttrappe.archiviert(r.thread), gelesen: GsAttrappe.gelesen(r.thread),
            zuZahlen: zOffen().some(x => x.id === id), pfad: (einPfad(e) || []).join('/'), fehlend: HZ.fehlend,
            kontoabgleich: e.status !== 'aussortiert' && e.status !== 'eigen' && istBeleg(e) }; }''', id)


def pruefen_zurueck(a, id, start, info):
    z = a.zustand(id)
    t = f'[{start} → Zurück]'
    ok(z['srv']['status'] == 'neu' and z['app']['status'] == 'neu', f'{t} Status „neu“ (App+Server)')
    ok(z['ordner'] == '1 Zu prüfen', f'{t} Datei liegt in „1 Zu prüfen“ ({z["ordner"]})')
    ok(z['labels'] == ['KUHTIQ Belege/Zu prüfen'] and not z['archiviert'], f'{t} Gmail: nur „Zu prüfen“, im Posteingang ({z["labels"]}, archiviert={z["archiviert"]})')
    ok(not z['zuZahlen'], f'{t} nicht unter „Zu zahlen“')
    ok(not z['srv'].get('hochgeladenAm') and not z['app'].get('hochgeladenAm'), f'{t} kein DATEV-Datum mehr')
    ok(not z['srv'].get('posten') and not z['app'].get('posten'), f'{t} kein Posten mehr verknüpft')
    ok(z['pfad'] == '', f'{t} kein OneDrive-Pfad (Kopie wird entfernt)')
    if info.get('posten'):
        p = next(x for x in z['fehlend'] if x['id'] == info['posten'])
        ok(p['status'] == 'offen' and not p.get('belegId'), f'{t} Posten „Fehlende Belege“ wieder offen')


def pruefen_ziel(a, id, start, ziel, info, weg):
    z = a.zustand(id)
    t = f'[{start} → {weg} → {ziel}]'
    e, s = z['app'], z['srv']
    art = ziel.split('-')[0]
    ok(json.dumps({k: e.get(k) for k in ('status', 'art', 'typ', 'dateiname')}) == json.dumps({k: s.get(k) for k in ('status', 'art', 'typ', 'dateiname')}), f'{t} App und Server gleich')
    if ziel in ('aussortiert', 'eigen'):
        ok(s['status'] == ziel and z['ordner'] == {'aussortiert': '0 Aussortiert', 'eigen': '5 Selbst ablegen'}[ziel], f'{t} Status/Ordner ({s["status"]}, {z["ordner"]})')
        ok(not z['zuZahlen'] and not z['kontoabgleich'], f'{t} nicht Zu zahlen / Kontoabgleich')
        ok(not s.get('posten'), f'{t} kein Posten verknüpft')
    else:
        ok(s['art'] == art, f'{t} Art {s["art"]}')
        if art in ('rechnung', 'gutschrift'):
            zst = s['status']
            ok(zst == ('hochgeladen' if weg == 'direkt' and start == 'hochgeladen' else 'geprueft'), f'{t} Status {zst}')
            erw = ('3 Hochgeladen/2026/Q4/Betriebsausgaben' if zst == 'hochgeladen' else '2 Bereit für DATEV/Betriebsausgaben')
            ok(z['ordner'] == erw, f'{t} Ordner {z["ordner"]}')
            ok(s['dateiname'].startswith('Betriebsausgaben ') and s['typ'] == 'Betriebsausgaben', f'{t} Dateiname/Belegtyp {s["dateiname"]}')
            ok(z['pfad'].endswith(s['dateiname']) and ('Bereit für DATEV' in z['pfad'] or zst == 'hochgeladen'), f'{t} OneDrive-Pfad {z["pfad"]}')
            ok(z['kontoabgleich'], f'{t} im Kontoabgleich berücksichtigt')
        else:
            ok(s['status'] == 'geprueft' and z['ordner'].startswith('4 Info & Korrespondenz/'), f'{t} Info-Ordner {z["ordner"]}')
            ok(not z['kontoabgleich'], f'{t} nicht im Kontoabgleich')
        zahl = s.get('zahlung') or {}
        if ziel == 'rechnung-offen':
            ok(z['zuZahlen'] and zahl.get('status') == 'offen' and not zahl.get('bezahltAm'), f'{t} unter „Zu zahlen“, offen ({zahl.get("status")}, bezahltAm={zahl.get("bezahltAm")!r})')
            ok(bool(zahl.get('faellig')), f'{t} Fälligkeit gesetzt ({zahl.get("faellig")})')
        elif ziel == 'rechnung-lastschrift':
            ok(not z['zuZahlen'] and zahl.get('status') == 'automatisch' and not zahl.get('bezahltAm'), f'{t} Lastschrift, nicht Zu zahlen')
        elif ziel in ('rechnung-bezahlt', 'rechnung-posten'):
            ok(not z['zuZahlen'] and zahl.get('status') == 'bezahlt' and zahl.get('bezahltAm'), f'{t} bezahlt mit Datum')
        else:
            ok(not z['zuZahlen'], f'{t} nicht unter „Zu zahlen“')
        if ziel == 'rechnung-posten':
            p = next(x for x in z['fehlend'] if x['id'] == info['ziel_posten'])
            ok(s.get('posten') == p['id'] and p['status'] == 'erledigt' and p.get('belegId') == id, f'{t} Posten verknüpft + erledigt')
        elif info.get('posten'):
            p = next(x for x in z['fehlend'] if x['id'] == info['posten'])
            behalten = weg == 'direkt' and art in ('rechnung', 'gutschrift')
            ok((p['status'] == 'erledigt') == behalten, f'{t} alter Posten {"bleibt erledigt" if behalten else "wieder offen"} ({p["status"]})')
    erledigt = ziel != 'neu'
    if erledigt:
        ok('KUHTIQ Belege/Erledigt' in z['labels'] and 'KUHTIQ Belege/Zu prüfen' not in z['labels'] and z['archiviert'], f'{t} Gmail „Erledigt“, archiviert ({z["labels"]})')
        ok(z['gelesen'], f'{t} Gmail als gelesen markiert')


def main(einzeln=True):
    srv, base = server_starten()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(service_workers='block', bypass_csp=True)  # Testattrappe nutzt new Function/Inline-Script; CSP prüft tests/sicherheit.py
        ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")  # App-Sperre in diesen Tests offen; geprüft in tests/sperre.py
        page = ctx.new_page()
        fehler = []
        page.on('pageerror', lambda e: fehler.append(str(e)))
        page.on('dialog', lambda d: d.accept())
        page.goto(base + 'index.html')
        page.wait_for_function('typeof DB !== "undefined" && DB.data')
        page.add_script_tag(path=os.path.join(ROOT, 'tests', 'gs_attrappe.js'))
        page.evaluate('''async (k) => { const c = await (await fetch('server/server.gs')).text(); GsAttrappe.starten(c, k);
          SRV = { url: 'https://script.google.com/macros/s/TEST/exec', key: k }; await kvSet('server', SRV); location.hash = '#/eingang'; await einLaden(); await hzFehlendLaden(); }''', KEY)
        a = App(page)
        print('K1. Server-Version')
        ok(page.evaluate("srv('ping').then(j => j.version)") >= 12, 'Server meldet v12')

        print('K2. Zurück zu „Zu prüfen“ und neu einordnen (alle Ausgangszustände × Ziele)')
        for start in ([] if os.environ.get("NUR_K6") else START):
            for ziel in ZIEL:
                id, info = a.herstellen(start)
                if start != 'mahnung-eingesammelt':
                    a.oeffnen(id)
                    a.klick('neu')
                pruefen_zurueck(a, id, start, info)
                if ziel == 'rechnung-posten':
                    info['ziel_posten'] = a.posten()
                a.ablegen(id, ziel, info.get('ziel_posten'))
                pruefen_ziel(a, id, start, ziel, info, 'Zurück')

        print('K3. Direkt korrigieren ohne „Zurück“ (Art wechseln + „Änderungen speichern“)')
        for start in [s for s in ([] if os.environ.get("NUR_K6") else START) if s not in ('aussortiert', 'eigen', 'mahnung-eingesammelt')]:
            for ziel in ['rechnung-offen', 'rechnung-bezahlt', 'gutschrift', 'mahnung', 'info', 'aussortiert', 'eigen']:
                id, info = a.herstellen(start)
                a.ablegen(id, ziel)
                pruefen_ziel(a, id, start, ziel, info, 'direkt')

        print('K4. „PDF neu auslesen“ behält die gewählte Art')
        id = a.neuer_beleg('mahnung')
        a.oeffnen(id)
        ok(page.evaluate("$('#einzahlbox').hidden && !$('#einmahnhilfe').hidden"), 'Mahnung: Zahlungsteil aus, Hinweis zu „Zu zahlen“ sichtbar')
        page.select_option('#einf [name=art]', 'rechnung')
        ok(page.evaluate("!$('#einzahlbox').hidden && $('#einf [name=zstatus]').value === 'offen' && !!$('#einf [name=zfaellig]').value"), 'nach Wechsel auf Rechnung: Zahlung „offen“ wählbar, Fälligkeit vorbelegt')
        page.select_option('#einf [name=typ]', 'Betriebsausgaben')
        page.click('#einf [data-act="ein-analyse"]')
        page.wait_for_function("document.querySelector('#einf [name=ziban]') && document.querySelector('#einf [name=ziban]').value.length > 10", timeout=8000)
        ok(page.evaluate("$('#einf [name=art]').value === 'rechnung' && !$('#einzahlbox').hidden && $('#einf [name=typ]').value === 'Betriebsausgaben'"), 'nach „PDF neu auslesen“: Art Rechnung + Belegtyp bleiben, Zahlung sichtbar')
        ok(page.evaluate("$('#einf [name=zfaellig]').value") == '2026-12-20', 'Fälligkeit aus der Rechnung gelesen')
        a.klick('geprueft')
        ok(page.evaluate("(id) => zOffen().some(x => x.id === id)", id), 'danach unter „Zu zahlen“')

        print('K5. Zahlung bezahlt → offen setzt Bezahlt-Datum zurück')
        id, _ = a.herstellen('rechnung-bezahlt')
        a.oeffnen(id)
        page.select_option('#einf [name=zstatus]', 'offen')
        a.klick('geprueft')
        z = a.zustand(id)['srv']['zahlung']
        ok(z['status'] == 'offen' and not z.get('bezahltAm') and not z.get('bezahltBetrag'), f'bezahltAm/-Betrag gelöscht ({z.get("bezahltAm")!r})')

        print('K6. Reiter „Belege“ („Was ist das?“): Nachzügler und „schon bei DATEV“ lassen sich zurücksetzen')
        for was in ('nachzuegler', 'datev', 'offen'):
            pid = a.posten() if was == 'nachzuegler' else None
            a.n += 1
            e = page.evaluate('''async ([n, t]) => { const r = await srv('nachtrag', { name: 'Beleg' + n + '.pdf', typ: 'application/pdf', b64: btoa('%PDF-1.4 nachtrag ' + n), bezahlt: false }); EIN.liste = r.liste; return r.eintrag; }''', [a.n, ''])
            page.evaluate('''(e) => { window.__hz = hzFragen(e, new File(['%PDF-1.4'], 'Beleg.pdf', { type: 'application/pdf' }), '', '1 von 1'); }''', e)
            page.wait_for_selector('#hzf')
            page.check(f'#hzf [name=was][value={was}]')
            if was == 'nachzuegler':
                page.select_option('#hzf [name=posten]', pid)
            page.select_option('#hzf [name=typ]', 'Betriebsausgaben')
            page.click('#modal [data-m="ok"]')
            page.wait_for_function('window.__hz && $("#modal").hidden', timeout=8000)
            page.evaluate('window.__hz')
            s = a.zustand(e['id'])['srv']
            ok(s['status'] == ('hochgeladen' if was == 'datev' else 'geprueft'), f'[Belege/{was}] abgelegt ({s["status"]})')
            a.oeffnen(e['id'])
            a.klick('neu')
            z = a.zustand(e['id'])
            ok(z['srv']['status'] == 'neu' and z['ordner'] == '1 Zu prüfen' and not z['srv'].get('hochgeladenAm') and not z['srv'].get('posten'), f'[Belege/{was} → Zurück] vollständig zurückgesetzt ({z["ordner"]})')
            if pid:
                p = next(x for x in z['fehlend'] if x['id'] == pid)
                ok(p['status'] == 'offen', f'[Belege/{was} → Zurück] Posten wieder offen')
            a.ablegen(e['id'], 'rechnung-offen')
            ok(a.zustand(e['id'])['zuZahlen'], f'[Belege/{was} → Zurück → Rechnung offen] unter „Zu zahlen“')

        print('K7. Posten tauschen und lösen im Prüf-Fenster')
        id, info = a.herstellen('rechnung-posten')
        p2 = a.posten()
        a.oeffnen(id)
        page.select_option('#einf [name=posten]', p2)
        a.klick('geprueft')
        z = a.zustand(id)
        f = {x['id']: x for x in z['fehlend']}
        ok(z['srv']['posten'] == p2 and f[p2]['status'] == 'erledigt' and f[info['posten']]['status'] == 'offen', 'Posten getauscht: neuer erledigt, alter wieder offen')
        a.oeffnen(id)
        page.select_option('#einf [name=posten]', '')
        a.klick('geprueft')
        z = a.zustand(id)
        ok(not z['srv'].get('posten') and next(x for x in z['fehlend'] if x['id'] == p2)['status'] == 'offen', 'Posten gelöst: wieder offen')

        print('K8. Gmail nach dem Ablegen (ab v14): archiviert + gelesen, offene Nachbarn')
        page.evaluate('''() => { if (window.__srvLog) return; window.__srvLog = []; const o = srv; srv = async (cmd, data, ...r) => { const t = Date.now(); try { const j = await o(cmd, data, ...r); window.__srvLog.push([cmd, data && data.id, data && data.status, 'ok', Date.now() - t]); return j; } catch (e) { window.__srvLog.push([cmd, data && data.id, data && data.status, String(e.message).slice(0, 80), Date.now() - t]); throw e; } }; }''')
        neu = lambda e: page.evaluate('async (e) => { GsAttrappe.beleg(e, "x"); while (EIN.laden) await new Promise(r => setTimeout(r, 50)); await einLaden(); }', e)
        def fertig(id, neu_erwartet=False):
            try:
                page.wait_for_function('([id, n]) => { const r = GsAttrappe.register().find(x => x.id === id); return r && (n ? r.status === "neu" : r.status !== "neu"); }', arg=[id, neu_erwartet], timeout=25000)
            except Exception:  # gezielte Diagnose statt nur „Timeout“
                d = page.evaluate('''(id) => { const r = GsAttrappe.register().find(x => x.id === id) || {}; const l = (EIN.liste || []).find(x => x.id === id) || {};
                  return { srv: r.status, app: l.status, offen: EIN_OFFEN, laden: !!EIN.laden, modal: !$('#modal').hidden, toast: $('#toast').hidden ? '' : $('#toast').textContent, sperre: !!GsAttrappe.ST.sperreBelegt, aufrufe: (window.__srvLog || []).slice(-8) }; }''', id)
                print('  DIAGNOSE K8', id, d)
                raise
        g = lambda t: page.evaluate('(t) => ({ l: GsAttrappe.labels(t), a: GsAttrappe.archiviert(t), r: GsAttrappe.gelesen(t) })', t)
        # a) zwei Anhänge derselben Mail (z. B. PDF + XML): erster abgelegt → Mail erledigt
        neu({'id': 'gk8x1-0', 'msg': 'gk8x1', 'thread': 'tgk8x1', 'datum': '2026-12-01', 'lieferant': 'Alto', 'art': 'rechnung'})
        neu({'id': 'gk8x1-1', 'msg': 'gk8x1', 'thread': 'tgk8x1', 'datum': '2026-12-01', 'lieferant': 'Alto', 'art': 'rechnung', 'md5': 'gk8x1x'})
        a.ablegen('gk8x1-0', 'rechnung-bezahlt')
        fertig('gk8x1-0')
        z = g('tgk8x1')
        ok(z['a'] and z['r'] and 'KUHTIQ Belege/Erledigt' in z['l'], f'zweiter Anhang derselben Mail hält sie nicht im Posteingang ({z})')
        # b) andere Mail im selben Verlauf noch offen → bleibt im Posteingang, abgelegte Mail aber gelesen
        neu({'id': 'gk8x2-0', 'msg': 'gk8x2', 'thread': 'tgk8x2', 'datum': '2026-12-01', 'lieferant': 'Alto', 'art': 'rechnung'})
        neu({'id': 'gk8x3-0', 'msg': 'gk8x3', 'thread': 'tgk8x2', 'datum': '2026-12-02', 'lieferant': 'Alto', 'art': 'rechnung', 'md5': 'gk8x3x'})
        a.ablegen('gk8x2-0', 'rechnung-bezahlt')
        fertig('gk8x2-0')
        z = g('tgk8x2')
        ok(not z['a'] and 'KUHTIQ Belege/Zu prüfen' in z['l'] and page.evaluate("GsAttrappe.gelesenMsg('tgk8x2', 'gk8x2')"), f'offene Nachbar-Mail: bleibt im Posteingang, abgelegte Mail gelesen ({z})')
        a.ablegen('gk8x3-0', 'rechnung-bezahlt')
        fertig('gk8x3-0')
        z = g('tgk8x2')
        ok(z['a'] and z['r'] and 'KUHTIQ Belege/Zu prüfen' not in z['l'], f'nach der zweiten: Verlauf erledigt ({z})')
        # d) Postfach-Label „7. Invoice“ wird abgenommen, „Zurück“ heftet es wieder an
        neu({'id': 'gk8x5-0', 'msg': 'gk8x5', 'thread': 'tgk8x5', 'datum': '2026-12-01', 'lieferant': 'Alto', 'art': 'rechnung', 'md5': 'gk8x5x'})
        page.evaluate("() => { GsAttrappe.ST.threads['tgk8x5'].labels.add('7. Invoice'); GsAttrappe.ST.labels.add('7. Invoice'); GsAttrappe.ST.threads['tgk8x5'].labels.add('Privat'); }")
        a.ablegen('gk8x5-0', 'rechnung-bezahlt')
        fertig('gk8x5-0')
        z = g('tgk8x5')
        ok('7. Invoice' not in z['l'] and 'Privat' in z['l'] and z['a'] and z['r'], f'„7. Invoice“ abgenommen, fremde Labels bleiben ({z})')
        # Nachladen, bis die App den abgelegten Stand vom Server kennt (sonst fehlt „Zurück“ – Zeitproblem im Test, nicht in der App).
        page.evaluate('async () => { for (let i = 0; i < 40; i++) { await EIN_WARTE; while (EIN.laden || EIN_OFFEN > 0) await new Promise(r => setTimeout(r, 100)); await einLaden(); const e = (EIN.liste || []).find(x => x.id === "gk8x5-0"); if (e && e.status !== "neu") return; await new Promise(r => setTimeout(r, 250)); } }')
        # Nach dem Ablegen öffnet die App ggf. selbst den nächsten offenen Beleg – kurz warten, dann gezielt öffnen.
        page.wait_for_timeout(1500)
        for _ in range(5):
            a.oeffnen('gk8x5-0')
            if page.evaluate('() => !!document.querySelector(\'#modal [data-m="neu"]\')'): break
            page.wait_for_timeout(1000)
        a.klick('neu')
        fertig('gk8x5-0', True)
        z = g('tgk8x5')
        ok('7. Invoice' in z['l'] and not z['a'], f'„Zurück“: „7. Invoice“ wieder dran, im Posteingang ({z})')
        # c) Altfall: schon abgelegt, Mail aber noch im Posteingang → Einsammeln zieht nach
        neu({'id': 'gk8x4-0', 'msg': 'gk8x4', 'thread': 'tgk8x4', 'datum': '2026-12-01', 'lieferant': 'Alto', 'art': 'rechnung', 'status': 'geprueft', 'typ': 'Rechnungseingang'})
        n = page.evaluate('(() => { let s = 0, k; for (let i = 0; i < 20 && (k = GsAttrappe.nachholen()); i++) s += k; return s; })()')
        z = g('tgk8x4')
        ok(n >= 1 and z['a'] and z['r'] and 'KUHTIQ Belege/Erledigt' in z['l'], f'Altfall beim Einsammeln nachgezogen ({n}, {z})')
        ok(page.evaluate("GsAttrappe.register().find(x => x.id === 'gk8x4-0').gmail") == 'ok', 'Register merkt „gmail: ok“')
        ok(page.evaluate('GsAttrappe.nachholen()') == 0, 'zweiter Lauf: nichts mehr zu tun')

        print('K9. Einsammeln im ganzen Konto (nur Rechnungs-Anhang, ab v15 auch Google Payments) und private Absender (IONOS) wegräumen')
        pdf = lambda n: {'typ': 'application/pdf', 'name': n}
        A = 'Kai <admin@kuhtiq.de>'
        page.evaluate('''() => {
          const M = (id, von, an, betreff, anh) => ({ id, von, an, betreff, text: betreff, anhaenge: anh, datum: '2026-12-03T10:00:00' });
          const P = n => ({ typ: 'application/pdf', name: n });
          GsAttrappe.mail('tk9a', [M('k9a', 'Shop <billing@shop.example>', 'admin@kuhtiq.de', 'Ihre Rechnung 4711', [P('RE-4711.pdf')])], ['1. ADMIN']);
          GsAttrappe.mail('tk9b', [M('k9b', 'Shop <info@shop.example>', 'admin@kuhtiq.de', 'Unser Newsletter', [P('katalog.pdf')])]);
          GsAttrappe.mail('tk9c', [M('k9c', 'Shop <billing@shop.example>', 'admin@kuhtiq.de', 'Ihre Rechnung 4712', [])]);
          GsAttrappe.mail('tk9d', [M('k9d', 'Google Payments <payments-noreply@google.com>', 'admin@kuhtiq.de', 'Rechnung Google Workspace', [P('invoice.pdf')])]);
          GsAttrappe.mail('tk9e', [M('k9e', 'Kai <kai@kuhtiq.de>', 'admin@kuhtiq.de', 'Rechnung weitergeleitet', [P('rechnung.pdf')])]);
          GsAttrappe.mail('tk9f', [M('k9f', 'Lieferant <x@lief.example>', 'admin@kuhtiq.de', 'Lieferschein', [P('Invoice_99.pdf'), { typ: 'image/png', name: 'logo.png', groesse: 90000 }])]);
          GsAttrappe.mail('tk9g', [M('k9g', 'Lieferant <x@lief.example>', 'invoice@kuhtiq.de, admin@kuhtiq.de', 'Rechnung 5', [P('r5.pdf')])]);
          GsAttrappe.mail('tk9h', [M('k9h', 'IONOS <rechnung@ionos.de>', 'invoice@kuhtiq.de', 'Ihre IONOS Rechnung', [P('ionos.pdf')])], ['7. Invoice']);
          GsAttrappe.mail('tk9i', [M('k9i', 'IONOS <rechnung@ionos.de>', 'admin@kuhtiq.de', 'Ihre IONOS Rechnung alt', [P('ionos2.pdf')])], ['1. ADMIN', 'Wichtig']);
          GsAttrappe.mail('tk9j', [M('k9j', 'Google <no-reply@accounts.google.com>', 'admin@kuhtiq.de', 'Sicherheitswarnung', [])]);
          GsAttrappe.mail('tk9k', [M('k9k', 'Hotel <buchung@hotel.example>', 'kai@kuhtiq.de', 'Ihre Rechnung Zimmer 12', [P('Rechnung_12.pdf')])]);
          GsAttrappe.mail('tk9l', [{ id: 'k9l', von: 'Kai <kai@kuhtiq.de>', an: 'admin@kuhtiq.de', betreff: 'WG: Rechnung 77', text: '---------- Weitergeleitete Nachricht ---------\\nVon: Druckerei <rechnung@druck.example>\\nBetreff: Rechnung 77', anhaenge: [P('Rechnung-77.pdf')], datum: '2026-12-03T10:00:00' }]);
          GsAttrappe.mail('tk9m', [M('k9m', 'KUHTIQ Vertrieb <vertrieb@kuhtiq.de>', 'kunde@firma.example', 'Rechnung RE-2026-0042', [P('RE-2026-0042.pdf')])]);
          GsAttrappe.mail('tk9n', [M('k9n', 'Google Payments <payments-noreply@google.com>', 'admin@kuhtiq.de', 'Google Workspace: Ihre Rechnung', [])]);
          const T = (id, von, betreff, text, anh) => ({ id, von, an: 'admin@kuhtiq.de', betreff, text, anhaenge: anh, datum: '2026-12-03T10:00:00' });
          GsAttrappe.mail('tk9o', [T('k9o', 'Mick <mick@spedition.example>', 'Transport inkl. Zollabwicklung', 'Hallo, anbei unsere Invoice zum Transport.', [P('U-10-2609-018604.pdf')])]);
          GsAttrappe.mail('tk9p', [T('k9p', 'Kanzlei <info@heidinger-stb.example>', 'BWA 09/2026', 'Anbei die BWA. Ihre Rechnung folgt.', [P('BWA_09_2026.pdf')])]);
          GsAttrappe.mail('tk9q', [T('k9q', 'Kanzlei <info@heidinger-stb.example>', 'Mandanten-Information E-Rechnung', 'Info', [P('Mandanteninfo.pdf')])]);
          GsAttrappe.mail('tk9r', [T('k9r', 'Kanzlei <info@heidinger-stb.example>', 'Rechnung Nr. 2026-123', 'Anbei', [P('Rechnung.pdf')])]);
          GsAttrappe.mail('tk9s', [T('k9s', 'Fimeya <x@fimeya.example>', 'Ihre Anfrage', 'Die Rechnung folgt nach Auftrag.', [P('Angebot_123.pdf')])]);
          GsAttrappe.mail('tk9t', [T('k9t', 'Spedition <s@sped.example>', 'Commercial Invoice', 'invoice attached', [P('Commercial_Invoice_09.pdf'), P('Proforma-Rechnung.pdf')])]);
          GsAttrappe.mail('tk9u', [{ id: 'k9u', von: 'Kai <kai@kuhtiq.de>', an: 'admin@kuhtiq.de', betreff: 'WG: Transport', text: '---------- Weitergeleitete Nachricht ---------\\nVon: Spedition <s@sped.example>\\nBetreff: Transport\\nanbei die invoice', anhaenge: [P('dok.pdf')], datum: '2026-12-03T10:00:00' }]);
          GsAttrappe.mail('tk9w', [T('k9w', 'DATEV <noreply@service.datev.de>', 'Upload Mail: Beleg konnte nicht verarbeitet werden', 'Ihre Upload Mail wurde abgelehnt.', [P('2026-12-01 Lief - Rechnung.pdf')])]);
          GsAttrappe.mail('tk9x', [T('k9x', 'DATEV eG <rechnung@datev.de>', 'Ihre Rechnung 12/2026', 'Anbei Ihre Rechnung.', [P('Rechnung_DATEV.pdf')])]);
          GsAttrappe.mail('tk9v', [T('k9v', 'Shop <info@shop.example>', 'Ihre Bestellung', 'Wir haben eine Rechnungsadresse.', [P('agb.pdf')])]);
        }''')
        n = page.evaluate('GsAttrappe.sammeln()')
        reg = {x['msg']: x for x in page.evaluate('GsAttrappe.register()') if x['msg'].startswith('k9')}
        ok('k9a' in reg and reg['k9a']['postfach'] == 'admin@kuhtiq.de' and reg['k9a']['status'] == 'neu', f'admin@ mit Rechnungs-PDF eingesammelt ({sorted(reg)})')
        ok('k9f' in reg and len([x for x in page.evaluate('GsAttrappe.register()') if x['msg'] == 'k9f']) == 1, 'admin@: Stichwort im Dateinamen reicht, Bild nicht mitgenommen')
        ok('k9g' in reg and reg['k9g']['postfach'] == 'invoice@kuhtiq.de', 'an invoice@ und admin@: zählt als invoice@')
        ok('k9d' in reg and reg['k9d']['postfach'] == 'admin@kuhtiq.de', 'v15: Google Payments mit Rechnungs-PDF wird eingesammelt')
        ok('k9k' in reg, 'v15: Rechnung an andere Adresse im Konto (kai@/Bcc) wird eingesammelt')
        ok('k9l' in reg and reg['k9l']['lieferant'] != 'Kai', f'v15: echte Weiterleitung (WG:) von eigener Adresse eingesammelt ({reg.get("k9l", {}).get("lieferant")})')
        for m, was in [('k9b', 'ohne Rechnungs-Stichwort'), ('k9c', 'ohne Anhang'), ('k9e', 'eigene Adresse ohne Weiterleitung'), ('k9h', 'IONOS an invoice@'), ('k9i', 'IONOS an admin@'), ('k9j', 'Google-Kontomail ohne Anhang'), ('k9m', 'eigene ausgehende Rechnung'), ('k9n', 'Google ohne Anhang')]:
            ok(m not in reg, f'Konto/privat: {was} nicht eingesammelt')
        ok('k9o' in reg and reg['k9o']['postfach'] == 'admin@kuhtiq.de', 'v16: Stichwort nur im Mailtext + PDF wird eingesammelt (Unicorn-Fall)')
        ok('k9r' in reg, 'v16: Steuerberater mit „Rechnung Nr“ im Betreff wird eingesammelt')
        for m, was in [('k9p', 'Steuerberater-BWA (Rechnung nur im Text)'), ('k9q', 'Steuerberater-Mandanteninfo'), ('k9s', 'Angebot-PDF (Rechnung im Text)'), ('k9t', 'Commercial Invoice/Proforma'), ('k9u', 'eigene Weiterleitung mit Stichwort nur im Text'), ('k9v', '„Rechnungsadresse“ im Text ohne Rechnungs-Stichwort')]:
            ok(m not in reg, f'v16: {was} nicht eingesammelt')
        ok('k9w' not in reg, 'v19: DATEV-Fehler-Mail der Upload Mail (an admin@, mit PDF) wird nicht als Beleg eingesammelt')
        ok('k9x' in reg, 'v19: echte DATEV-Rechnung wird weiter eingesammelt')
        ok(n == 9, f'genau 9 neue Belege ({n})')
        ok(any('{rechnung invoice' in q and q.count('-from:kuhtiq.de') >= 2 for q in page.evaluate('GsAttrappe.ST.suchen')), 'v16: Suche umfasst Mailtext, ohne eigene Absender')
        ok(any('has:attachment' in q and '-in:sent' in q and 'google.com' not in q for q in page.evaluate('GsAttrappe.ST.suchen')), 'Suche umfasst das ganze Konto nur mit Anhang, ohne Google-Ausschluss')
        p = page.evaluate('GsAttrappe.privat()')
        g9 = lambda t: page.evaluate('(t) => ({ l: GsAttrappe.labels(t), a: GsAttrappe.archiviert(t), r: GsAttrappe.gelesen(t) })', t)
        for t in ['tk9h', 'tk9i']:
            z = g9(t)
            ok('Privat/IONOS' in z['l'] and '7. Invoice' not in z['l'] and '1. ADMIN' not in z['l'] and z['a'] and z['r'], f'IONOS {t}: Label „Privat/IONOS“, Postfach-Label ab, gelesen, archiviert ({z})')
        ok('Wichtig' in g9('tk9i')['l'], 'fremde Labels bei IONOS bleiben')
        z = g9('tk9a')
        ok('Privat/IONOS' not in z['l'] and not z['a'], 'andere Mails bleiben unberührt')
        ok(p == 2 and page.evaluate('GsAttrappe.privat()') == 0, f'IONOS: 2 Verläufe, zweiter Lauf nichts mehr ({p})')
        page.evaluate("() => { GsAttrappe.ST.props['gmail:privat'] = JSON.stringify({ 'shop.example': 'Privat/Shop' }); }")
        page.evaluate('GsAttrappe.privat()')
        ok('Privat/Shop' in g9('tk9b')['l'] and g9('tk9b')['a'], 'Privat-Regeln über Skript-Eigenschaft änderbar')
        page.evaluate("() => { delete GsAttrappe.ST.props['gmail:privat']; GsAttrappe.ST.suche.length = 0; }")
        ok(not fehler, 'keine Skriptfehler ' + '; '.join(fehler[:3]))
        print(f'  {ZAHL[0]} Prüfungen, {len(FEHLER)} Fehler')
        browser.close()
    srv.shutdown()
    if not einzeln:
        return list(FEHLER)
    if einzeln:
        print()
        if FEHLER:
            print(f'{len(FEHLER)} Fehler.')
            for x in FEHLER[:40]:
                print('  -', x)
            sys.exit(1)
        print('Alle Korrektur-Tests bestanden.')


if __name__ == '__main__':
    main()
