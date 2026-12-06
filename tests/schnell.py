"""Ab 1.29.1: Knöpfe im Reiter „Belege“ und „Zu zahlen“ reagieren sofort, gespeichert wird im Hintergrund.
Prüft mit dem echten server/server.gs (Attrappe), dass die Änderungen sofort sichtbar sind und danach auf dem Server stehen."""
import os
import sys
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from regression import server_starten  # noqa: E402
from sicherheit import attrappe, roh, KEY  # noqa: E402

FEHLER = []


def ok(bed, text):
    print(('  ok   ' if bed else '  FEHLER ') + text)
    if not bed:
        FEHLER.append(text)


# Kleines, gültiges PDF (nur für den Upload-Weg)
PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'


def main():
    srv, base = server_starten()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(service_workers='block', bypass_csp=True)
        ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")
        page = ctx.new_page()
        fehler = []
        page.on('pageerror', lambda e: fehler.append(str(e)))
        attrappe(page, base)
        k = {'key': KEY}

        print('F1. Fehlender Posten anlegen, „erledigt“, „wieder offen“')
        page.goto(base + 'index.html#/hinzu')
        page.wait_for_function('typeof DB !== "undefined" && DB.data')
        page.wait_for_function('HZ.fehlend !== null')
        r = page.evaluate('''() => { const p = { id: hzNeueId(), status: 'offen', erfasst: today(), datum: '2026-11-03', konto: 'Amex', text: 'Testhändler', betrag: 12.5, typ: '', hinweis: '', quelle: 'manuell' };
          HZ.fehlend = [...(HZ.fehlend || []), p]; route(); hzFehlendHintergrund({ neu: [p] }); return [p.id, document.body.textContent.includes('Testhändler')]; }''')
        pid = r[0]
        ok(r[1], 'neuer Posten sofort sichtbar')
        page.evaluate('() => EIN_WARTE')
        ok(any(p['id'] == pid for p in roh(page, {**k, 'cmd': 'fehlend'})['liste']), 'Posten steht auf dem Server (gleiche ID)')
        t0 = page.evaluate('''(id) => { const t = performance.now(); hzPostenSetzen(id, { status: 'erledigt', notiz: 'Eigenbeleg', erledigtAm: today() }); return [performance.now() - t, HZ.fehlend.find(p => p.id === id).status]; }''', pid)
        ok(t0[1] == 'erledigt' and t0[0] < 300, f'„erledigt“ sofort in der App ({t0[0]:.0f} ms)')
        page.evaluate('() => EIN_WARTE')
        sp = next(p for p in roh(page, {**k, 'cmd': 'fehlend'})['liste'] if p['id'] == pid)
        ok(sp['status'] == 'erledigt' and sp.get('notiz') == 'Eigenbeleg', '„erledigt“ steht auf dem Server')
        page.evaluate('(id) => hzPostenSetzen(id, { status: "offen", belegId: "", erledigtAm: "" })', pid)
        page.evaluate('() => EIN_WARTE')
        sp = next(p for p in roh(page, {**k, 'cmd': 'fehlend'})['liste'] if p['id'] == pid)
        ok(sp['status'] == 'offen', '„wieder offen“ steht auf dem Server')

        print('F2. Beleg dazu: Dialog schließt sofort, Posten erledigt, Beleg abgelegt')
        j = page.evaluate('''async (pdf) => { const j = await srv('nachtrag', { name: 'Testhaendler.pdf', typ: 'application/pdf', b64: btoa(pdf), bezahlt: false }); einListeUebernehmen(j.liste); return j; }''', PDF)
        eid = j['eintrag']['id']
        page.evaluate('''([id, pid, pdf]) => { const e = EIN.liste.find(x => x.id === id); window.__erg = hzFragen(e, new File([pdf], 'Testhaendler.pdf', { type: 'application/pdf' }), pid, '1 von 1'); }''', [eid, pid, PDF])
        page.wait_for_selector('#hzf')
        page.evaluate('''() => { const f = $('#hzf'); f.querySelector('[name=was][value=nachzuegler]').checked = true; f.dispatchEvent(new Event('change')); f.typ.value = 'Betriebsausgaben'; }''')
        t = page.evaluate('''async () => { const t = performance.now(); $('#modal [data-m="ok"]').click(); const erg = await window.__erg; return [performance.now() - t, erg, $('#modal').hidden]; }''')
        ok(t[1] is True and t[2] is True and t[0] < 1000, f'Dialog nach „Ablegen“ sofort zu ({t[0]:.0f} ms)')
        lokal = page.evaluate('([id, pid]) => [EIN.liste.find(x => x.id === id).status, HZ.fehlend.find(p => p.id === pid).status]', [eid, pid])
        ok(lokal == ['geprueft', 'erledigt'], f'Beleg und Posten sofort in der App umgestellt {lokal}')
        page.evaluate('() => EIN_WARTE')
        se = next(x for x in roh(page, {**k, 'cmd': 'eingang'})['liste'] if x['id'] == eid)
        sp = next(p for p in roh(page, {**k, 'cmd': 'fehlend'})['liste'] if p['id'] == pid)
        ok(se['status'] == 'geprueft' and se['typ'] == 'Betriebsausgaben' and se['posten'] == pid, 'Beleg auf dem Server abgelegt und mit Posten verbunden')
        ok(sp['status'] == 'erledigt' and sp.get('belegId') == eid, 'Posten auf dem Server erledigt')
        ok(page.evaluate('(id) => !EIN.liste.find(x => x.id === id)._speichert', eid), 'Hinweis „speichert …“ wieder weg')

        print('F3. Fehler beim Speichern: App nimmt die Änderung zurück')
        page.evaluate('() => { window.__srvAlt = srv; srv = async () => { throw new Error("Test-Ausfall"); }; }')
        page.evaluate('(id) => hzPostenSetzen(id, { status: "offen", belegId: "", erledigtAm: "" })', pid)
        page.evaluate('() => EIN_WARTE')
        page.evaluate('() => { srv = window.__srvAlt; }')
        page.evaluate('() => hzFehlendLaden()')
        page.wait_for_function('HZ.fehlend !== null && !HZ.laden')
        ok(page.evaluate('(id) => HZ.fehlend.find(p => p.id === id).status', pid) == 'erledigt', 'nach Fehler wieder Stand vom Server')

        print('F4. Zu zahlen: „als bezahlt“ sofort, danach auf dem Server')
        j = page.evaluate('''async (pdf) => { const j = await srv('nachtrag', { name: 'Zweite.pdf', typ: 'application/pdf', b64: btoa(pdf + ' '), bezahlt: false }); einListeUebernehmen(j.liste); return j; }''', PDF)
        zid = j['eintrag']['id']
        r = page.evaluate('''(id) => { const e = EIN.liste.find(x => x.id === id); const t = performance.now();
          einZahlungHintergrund(e, { id, zahlung: { status: 'bezahlt', bezahltAm: '2026-12-01', bezahltBetrag: 5, konto: 'Amex' }, eintrag: { aktion: 'bezahlt', am: '2026-12-01' } });
          return [performance.now() - t, EIN.liste.find(x => x.id === id).zahlung.status]; }''', zid)
        ok(r[1] == 'bezahlt' and r[0] < 300, f'Zahlung sofort umgestellt ({r[0]:.0f} ms)')
        page.evaluate('() => EIN_WARTE')
        sz = next(x for x in roh(page, {**k, 'cmd': 'eingang'})['liste'] if x['id'] == zid)
        ok(sz['zahlung']['status'] == 'bezahlt' and sz['zahlung']['protokoll'][-1]['aktion'] == 'bezahlt', 'Zahlung mit Protokoll auf dem Server')

        print('F5. Server v20: Lesen ohne Sperre, Schreiben mit')
        ok(roh(page, {**k, 'cmd': 'ping'})['version'] >= 20, 'Server meldet v20')
        ok(roh(page, {'key': 'falsch' * 4, 'cmd': 'fehlend'}).get('ok') is False, 'Lesen ohne Schlüssel weiter abgelehnt')
        ok(not fehler, 'keine Skriptfehler ' + '; '.join(fehler))
        browser.close()
    srv.shutdown()
    print(f'  {len(FEHLER)} Fehler' if FEHLER else '  Alle Schnell-Prüfungen bestanden')
    return FEHLER


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
