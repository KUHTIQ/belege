"""Abnahmetest Paket A: Geräteabgleich (Abschnitt 5 aus regression.py) N-mal hintereinander, je mit frischem
nachgebildetem Server und zwei frischen Geräten. Jeder Fehlschlag wird mit Lauf-Nummer und Ursache ausgegeben.

Aufruf im Repo-Ordner:  python3 tests/abgleich30.py [Anzahl, Standard 30]
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, FakeServer, geraet, RECHNUNG_ANLEGEN, abgleich_nummern
from playwright.sync_api import sync_playwright


def main(anzahl=30):
    srv, base = server_starten()
    fehllaeufe = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for lauf in range(1, anzahl + 1):
            meldungen = []
            def ok(bed, text):
                if not bed:
                    meldungen.append(text)
            fake = FakeServer()
            try:
                c1, pc = geraet(browser, base, fake, 'PC')
                pc.evaluate(RECHNUNG_ANLEGEN, 'Vorlauf')
                ok(pc.evaluate('syncNow()'), 'PC gleicht ab')
                c2, handy = geraet(browser, base, fake, 'Handy')
                ok(handy.evaluate('syncNow()'), 'Handy gleicht ab')
                abgleich_nummern(pc, handy, ok)
                ok(not pc.errors and not handy.errors, 'Skriptfehler: ' + '; '.join(pc.errors + handy.errors))
                c1.close(); c2.close()
            except Exception as e:
                meldungen.append('Ausnahme: ' + str(e).splitlines()[0][:160])
            print(f'  Lauf {lauf:2d}: ' + ('ok' if not meldungen else 'FEHLER – ' + ' | '.join(meldungen)))
            if meldungen:
                fehllaeufe.append((lauf, meldungen))
        browser.close()
    srv.shutdown()
    print(f'{anzahl - len(fehllaeufe)}/{anzahl} Läufe fehlerfrei.')
    return fehllaeufe


if __name__ == '__main__':
    f = main(int(sys.argv[1]) if len(sys.argv) > 1 else 30)
    sys.exit(1 if f else 0)
