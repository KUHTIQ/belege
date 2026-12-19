"""Handy-Breite (ab 1.32.4): kein Element ragt über den Bildschirmrand (iPhone verschob sonst die ganze Seite seitlich). Ab 1.32.5 zusätzlich: Eingangskarten schlank (Datum einzeilig, Lieferant sichtbar, Karte ≤ 150 px).

Aufruf im Repo-Ordner:  python3 tests/breite.py
Prüft 360/375/390/430 px mit langen Namen in allen Hauptseiten, allen Eingang-Reitern und im Prüf-Fenster.
Gezählt wird jedes sichtbare Element, dessen rechter Rand außerhalb liegt und das nicht in einem eigenen Scroll-Bereich steckt.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, warten
from playwright.sync_api import sync_playwright

FEHLER = []
ZAHL = [0]
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
LISTE = [dict(id='e%d' % i, status=s, datum='2026-12-1%d' % (i % 9), erfasst='2026-12-18T10:00:0%d' % (i % 9), lieferant='Google Cloud EMEA Limited Ireland Sehr Langer Name %d' % i,
              betreff='Ihre Rechnung Nr. INV-2026-1234567890-%d für Dezember' % i, betrag='1234,56', waehrung='EUR', typ='Eingangsrechnung',
              dateiname='Rechnung_INV-2026-1234567890_sehr_lang_%d.pdf' % i, postfach='invoice@kuhtiq.de', von='billing-noreply-sehr-lange-adresse@google.com')
         for i, s in enumerate(['neu'] * 4 + ['geprueft'] * 3 + ['hochgeladen'] * 3 + ['eigen'] * 2 + ['aussortiert'] * 2)]
for _e in LISTE:  # ab 1.32.5: zwei Schilder je Zeile wie im Echtbetrieb („… · bei DATEV“ + „an DATEV gesendet“)
    if _e['status'] in ('geprueft', 'hochgeladen'):
        _e.update(typ='Rechnungseingang', nr=7, datev={'status': 'versendet', 'versendetAm': '2026-12-14T10:00', 'an': 'x'})
KARTE = '''() => [...document.querySelectorAll('table.ein-liste tbody tr')].map(tr => { const d = tr.querySelector('.ein-dat'), l = tr.querySelector('.ein-lief'); return { h: Math.round(tr.getBoundingClientRect().height), d: d ? Math.round(d.getBoundingClientRect().height) : 0, l: l ? Math.round(l.getBoundingClientRect().width) : 0 }; })'''
DATEN = '''(l) => { SRV = { url: 'https://script.google.com/macros/s/TEST/exec', key: 'x'.repeat(24) }; EIN.liste = l; EIN.laden = false; einLaden = async () => {}; hzFehlendLaden = async () => {};
  const k = { id: uid(), typ: 'firma', firma: 'Sehr lange Firmenbezeichnung Handelsgesellschaft mbH & Co. KG Niederlassung', strasse: 'X', plz: '1', ort: 'Y', land: 'Deutschland', rabatt: 0, kundennr: 'K-9' }; DB.data.kunden.push(k);
  for (let i = 0; i < 3; i++) { const b = newBeleg('rechnung'); b.kundeId = k.id; b.positionen = [{ id: uid(), name: 'Notfallhammer mit Gurtschneider extra lange Bezeichnung', beschreibung: '', einheit: 'Stk.', menge: 3, preis: 12.5, ek: 0, steuer: 19, rabatt: 0 }]; DB.data.belege.push(b); } }'''
MESS = '''(w) => { const bad = []; for (const el of document.querySelectorAll('body *')) { const cs = getComputedStyle(el); if (cs.position === 'fixed' || cs.display === 'none') continue; const r = el.getBoundingClientRect(); if (!r.width || r.right <= w + 1) continue; let par = el.parentElement, inner = false; while (par && par !== document.body) { const o = getComputedStyle(par).overflowX; if (/auto|scroll|hidden|clip/.test(o) && par.getBoundingClientRect().right <= w + 1) { inner = true; break; } par = par.parentElement; } if (!inner) bad.push((el.tagName + '.' + (el.className.baseVal ?? el.className)).slice(0, 40) + ' r=' + Math.round(r.right)); } return bad.slice(0, 4); }'''


def ok(bed, text):
    ZAHL[0] += 1
    print(('  ok   ' if bed else '  FEHLER ') + text)
    if not bed:
        FEHLER.append('Breite: ' + text)


def main():
    srv, base = server_starten()
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for w, h in [(360, 780), (375, 812), (390, 844), (430, 932)]:
            ctx = b.new_context(service_workers='block', bypass_csp=True, user_agent=UA, viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True)
            ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")
            ctx.route('https://**', lambda r: r.abort())
            p = ctx.new_page()
            p.goto(base + 'index.html')
            warten(p, 'typeof DB !== "undefined" && !!DB.data && !!KV_DIAG.start')
            p.evaluate(DATEN, LISTE)
            schlecht = {}
            for v in ['uebersicht', 'belege/rechnung', 'belege/angebot', 'zahlungen', 'einstellungen', 'hinzu', 'kunden', 'datev', 'kontoabgleich', 'eingang']:
                for tab in (['neu', 'geprueft', 'hochgeladen', 'info', 'eigen', 'aussortiert', 'alle'] if v == 'eingang' else [None]):
                    if tab:
                        p.evaluate('(t) => { EIN.filter = t; }', tab)
                    p.evaluate("(v) => { location.hash = '#/x'; location.hash = '#/' + v; }", v)
                    p.wait_for_timeout(250)
                    r = p.evaluate(MESS, w)
                    if r:
                        schlecht[v + (' ' + tab if tab else '')] = r
                    if tab in ('geprueft', 'hochgeladen'):
                        k = p.evaluate(KARTE)
                        if not k or any(x['h'] > 150 or x['d'] > 24 or x['l'] < 150 for x in k):
                            schlecht['Karten ' + tab] = (k or ['keine'])[:2]
            p.evaluate("() => einOeffnen('e0')")
            p.wait_for_timeout(500)
            r = p.evaluate(MESS, w)
            if r:
                schlecht['Prüf-Fenster'] = r
            ok(not schlecht, f'{w} px: nichts ragt heraus {schlecht if schlecht else ""}')
            ctx.close()
        b.close()
    srv.shutdown()
    print(f'{ZAHL[0]} Prüfungen, {len(FEHLER)} Fehler.')
    return FEHLER


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
