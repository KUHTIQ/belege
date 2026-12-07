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

        print('F6. Alte Server-Liste überschreibt keine neue Änderung (1.29.2)')
        r = page.evaluate('''async (id) => {
          const alt = srv; let gib; const warte = new Promise(r => gib = r);
          srv = async (cmd, d) => { if (cmd === 'eingang') { const j = await alt(cmd, d); await warte; j.liste = j.liste.map(x => x.id === id ? { ...x, betrag: 1 } : x); return j; } return alt(cmd, d); };
          const lauf = einLaden();
          const e = EIN.liste.find(x => x.id === id);
          einSpeichernHintergrund(e, { id, status: e.status, typ: e.typ, lieferant: e.lieferant, datum: e.datum, betrag: 77.7, art: 'rechnung' }, null, true, { leise: true });
          gib(); await lauf; await EIN_WARTE; srv = alt;
          return EIN.liste.find(x => x.id === id).betrag; }''', eid)
        ok(r == 77.7, f'neuer Betrag bleibt stehen ({r})')
        ok(next(x for x in roh(page, {**k, 'cmd': 'eingang'})['liste'] if x['id'] == eid)['betrag'] == 77.7, 'neuer Betrag auf dem Server')
        ok(page.evaluate('() => num("1.250") === 1250 && num("1.250,50") === 1250.5 && num("12.5") === 12.5 && num("-12,50") === -12.5'), 'Betragsfeld: „1.250“ = 1250, „12.5“ = 12,5')

        print('F7. DATEV: Haken für alle')
        page.evaluate('''() => { EIN.filter = 'geprueft'; location.hash = '#/eingang'; route(); }''')
        page.wait_for_selector('[data-act="ein-alle-haken"]')
        page.click('[data-act="ein-alle-haken"]')
        r = page.evaluate('''() => [EINAUSW.size, EIN.liste.filter(x => x.status === 'geprueft' && istBeleg(x)).length, document.querySelector('[data-act="ein-alle-haken"]').checked]''')
        ok(r[0] == r[1] and r[0] > 0 and r[2], f'Kopf-Haken hakt alle an ({r[0]} von {r[1]})')
        page.click('[data-act="ein-alle-haken"]')
        ok(page.evaluate('() => EINAUSW.size') == 0, 'nochmal klicken = alle aus')

        print('F8. Abgleich: ohne Änderung nur Versionsnummer (1.29.2)')
        r = page.evaluate('''async () => { const alt = srv, log = []; srv = async (cmd, d) => { const j = await alt(cmd, d); log.push(cmd + (d.nurWennNeuer !== undefined ? ':frage' : '') + (j.gleich ? ':gleich' : '')); return j; };
          await syncNow(); await syncNow(); DB.data.kunden.push({ id: uid(), typ: 'firma', firma: 'Neu GmbH' }); await syncNow(); await syncNow(); srv = alt; return log.filter(x => x.startsWith('get') || x === 'put'); }''')
        ok(r[r.index('put') + 1] == 'get:frage:gleich', f'zweiter Abgleich lädt keine Daten ({r})')
        ok('put' in r[2:] and r[-1] == 'get:frage:gleich', 'Änderung wird hochgeladen, danach wieder nur Versionsnummer')

        print('F9. Betrag aus der Rechnung lesen (Server v20)')
        import subprocess
        out = subprocess.run(['node', os.path.join(os.path.dirname(__file__), 'betrag.js')], capture_output=True, text=True)
        ok(out.returncode == 0, 'Beispielrechnungen: ' + (out.stdout.strip().splitlines() or ['?'])[-1] + (out.stderr[:200] if out.returncode else ''))

        print('F10. Server beschäftigt: App wiederholt selbst (1.29.2)')
        r = page.evaluate('''async () => { const f0 = window.fetch; let n = 0;
          window.fetch = async (u, o) => { if (JSON.parse(o.body).cmd === 'fehlend' && n++ === 0) return new Response(JSON.stringify({ ok: false, beschaeftigt: true, err: 'beschäftigt' })); return f0(u, o); };
          try { const j = await srv('fehlend', {}); return [n, Array.isArray(j.liste)]; } finally { window.fetch = f0; } }''')
        ok(r == [2, True], f'nach „beschäftigt“ automatisch nochmal gefragt ({r})')
        ok('tryLock(90000)' in open(os.path.join(os.path.dirname(__file__), '..', 'server', 'server.gs'), encoding='utf-8').read(), 'Server wartet bis 90 s und antwortet dann lesbar')

        print('F11. Betrag ändern, während die Liste im Hintergrund neu geladen wurde (1.29.2)')
        page.evaluate('''(id) => { closeModal(); location.hash = '#/eingang'; EIN.filter = 'geprueft'; route(); einOeffnen(id); }''', eid)
        page.wait_for_selector('#einf [name=betrag]')
        page.evaluate('() => { EIN.liste = JSON.parse(JSON.stringify(EIN.liste)); }')  # wie ein einLaden() bei offenem Fenster
        page.fill('#einf [name=betrag]', '88,40')
        page.click('#modal [data-m="geprueft"]')
        ok(page.evaluate('(id) => EIN.liste.find(x => x.id === id).betrag', eid) == 88.4, 'neuer Betrag sofort in der Liste')
        page.evaluate('() => EIN_WARTE')
        ok(next(x for x in roh(page, {**k, 'cmd': 'eingang'})['liste'] if x['id'] == eid)['betrag'] == 88.4, 'neuer Betrag auf dem Server')
        ok(page.evaluate('(id) => EIN.liste.find(x => x.id === id).betrag', eid) == 88.4 and '88,40' in page.evaluate('() => $("#app").textContent'), 'Liste zeigt den neuen Betrag')

        print('F12. Server lange belegt (z. B. während DATEV-Versand): Betrag geht nicht verloren (1.29.3)')
        page.evaluate('''(id) => { closeModal(); location.hash = '#/eingang'; EIN.filter = 'geprueft'; route(); einOeffnen(id); }''', eid)
        page.wait_for_selector('#einf [name=betrag]')
        page.evaluate('''() => { EIN_GEDULD_MS = 30; const f0 = window.fetch; window.__f0 = f0; let n = 0;
          window.fetch = async (u, o) => { if (JSON.parse(o.body).cmd === 'eingangSetzen' && n++ < 5) return new Response(JSON.stringify({ ok: false, beschaeftigt: true, err: 'Server ist gerade beschäftigt – bitte gleich nochmal.' })); return f0(u, o); }; }''')
        page.fill('#einf [name=betrag]', '296,13')
        page.click('#modal [data-m="geprueft"]')
        page.evaluate('() => EIN_WARTE')
        page.evaluate('() => { window.fetch = window.__f0; }')
        ok(next(x for x in roh(page, {**k, 'cmd': 'eingang'})['liste'] if x['id'] == eid)['betrag'] == 296.13, 'nach mehrfachem „beschäftigt“ steht der neue Betrag auf dem Server')
        ok(page.evaluate('(id) => EIN.liste.find(x => x.id === id).betrag', eid) == 296.13, 'App zeigt den neuen Betrag')

        print('F13. Mehrere Belege hineinziehen: nächste Datei lädt schon hoch, während die erste beschrieben wird (1.29.3)')
        page.evaluate('''([pdf]) => { closeModal(); location.hash = '#/hinzu'; route(); window.__n = 0; const s0 = srv; window.__s0 = s0;
          srv = async (cmd, d, ...r) => { if (cmd === 'nachtrag') window.__n++; return s0(cmd, d, ...r); };
          window.__hoch = hzHochladen([new File([pdf + '%a'], 'A.pdf', { type: 'application/pdf' }), new File([pdf + '%b'], 'B.pdf', { type: 'application/pdf' })]); }''', [PDF])
        page.wait_for_selector('#hzf')
        page.wait_for_function('window.__n === 2', timeout=10000)
        ok(page.evaluate('() => window.__n') == 2, 'zweite Datei wird hochgeladen, während der erste Dialog offen ist')
        page.click('#modal [data-m="aussortiert"]')
        page.wait_for_selector('#hzf')
        page.click('#modal [data-m="aussortiert"]')
        page.evaluate('() => window.__hoch')
        page.evaluate('() => { srv = window.__s0; }')
        ok(page.evaluate('() => !HZ.laeuft && $("#modal").hidden'), 'beide abgearbeitet, Fenster zu')

        print('F15. Kontoabgleich: „Bisher eingelesen“ steht oben und erscheint auch leer (1.29.4)')
        page.evaluate('''() => { S().kaZeitraeume = []; location.hash = '#/konto'; route(); }''')
        page.wait_for_function('location.hash === "#/konto"')
        page.evaluate('() => route()')
        txt = page.evaluate('() => $("#app").textContent')
        ok('Bisher eingelesen' in txt and 'Noch keine Einlesung gespeichert' in txt, 'leere Übersicht mit Erklärung')
        ok(txt.index('Bisher eingelesen') < txt.index('CSV-Datei hierher'), 'Übersicht steht oben')

        print('F14. Kontoabgleich merkt sich den Zeitraum jeder Datei (1.29.3)')
        kopf = 'Auftragskonto;Buchungstag;Buchungstext;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Betrag\n'
        csv1 = kopf + 'DE00;03.11.26;Lastschrift;X;Händler A;-10,00\nDE00;28.11.26;Lastschrift;Y;Händler B;-20,00\n'
        page.evaluate('''async (t) => { location.hash = '#/konto'; await kaDatei(new File([t], 'umsatz.csv')); route(); }''', csv1)
        txt = page.evaluate('() => $("#app").textContent')
        ok('03.11.2026 bis 28.11.2026' in txt and 'ab 29.11.2026' in txt, 'Zeitraum und „nächstes Mal ab“ werden angezeigt')
        ok(page.evaluate('() => S().kaZeitraeume.length === 1 && S().kaZeitraeume[0].bis === "2026-11-28" && !("betrag" in S().kaZeitraeume[0])'), 'Zeitraum gespeichert (ohne Beträge)')
        csv2 = kopf + 'DE00;05.12.26;Lastschrift;Z;Händler C;-30,00\n'
        page.evaluate('''async (t) => { await kaDatei(new File([t], 'umsatz2.csv')); route(); }''', csv2)
        txt = page.evaluate('() => $("#app").textContent')
        ok('29.11.2026 bis 04.12.2026' in txt, 'Lücke zum letzten Stand wird gemeldet')
        ok('Bisher eingelesen' in txt and 'abgeglichen bis 05.12.2026' in txt, 'Übersicht „Bisher eingelesen“ mit Stand je Konto')
        page.evaluate('''async (t) => { await kaDatei(new File([t], 'umsatz2.csv')); }''', csv2)
        ok(page.evaluate('() => S().kaZeitraeume.length') == 2, 'gleiche Datei nochmal: kein doppelter Eintrag')

        print('F16. Eingang: „Aussortiert“/„Selbst ablegen“ leeren – nur Ansicht (1.29.4)')
        page.evaluate('''() => { S().einGeleert = {}; EIN.zeigeGeleert = ''; EINQ = '';
          const b = { lieferant: 'X', betreff: '', postfach: 'invoice@kuhtiq.de', von: '', datei: '', dateiname: 'a.pdf', betrag: 1, waehrung: 'EUR', rnr: '', art: 'rechnung', typ: '', nr: '', notiz: '' };
          EIN.liste = [{ ...b, id: 'ta1', lieferant: 'Muell Eins', datum: '2026-11-01', status: 'aussortiert', erfasst: '2026-11-01T10:00:00Z', geaendert: '2026-11-02T10:00:00Z' },
            { ...b, id: 'ta2', lieferant: 'Muell Zwei', datum: '2026-11-03', status: 'aussortiert', erfasst: '2026-11-03T10:00:00Z' },
            { ...b, id: 'te1', lieferant: 'Urkunde Eins', datum: '2026-11-04', status: 'eigen', erfasst: '2026-11-04T10:00:00Z' }];
          EIN.filter = 'aussortiert'; location.hash = '#/eingang'; route(); }''')
        page.wait_for_function('location.hash === "#/eingang"')
        ok(page.locator('[data-act="ein-leeren"]').count() == 1, 'Knopf „Liste leeren“ da')
        page.click('[data-act="ein-leeren"]')
        txt = page.evaluate('() => $("#app").textContent')
        ok('Muell Eins' not in txt and 'Muell Zwei' not in txt, 'Liste ist leer')
        ok('2 geleerte wieder anzeigen' in txt and 'Aussortiert (0)' in txt, 'Zähler 0 und „… 2 geleerte wieder anzeigen“')
        ok(page.evaluate('() => EIN.liste.length === 3 && !!S().einGeleert.aussortiert && !S().einGeleert.eigen'), 'nichts gelöscht, nur Zeitpunkt gemerkt (nur für diesen Reiter)')
        page.click('[data-act="ein-geleert-zeigen"]')
        ok('Muell Eins' in page.evaluate('() => $("#app").textContent'), 'geleerte wieder anzeigen')
        page.click('[data-act="ein-geleert-zeigen"]')
        page.evaluate('() => { EINQ = "Muell"; route(); }')
        ok('Muell Zwei' in page.evaluate('() => $("#app").textContent'), 'Suche findet geleerte')
        page.evaluate('''() => { EINQ = ''; EIN.liste.push({ ...EIN.liste[0], id: 'ta3', lieferant: 'Muell Neu', status: 'aussortiert', erfasst: '2026-12-01T10:00:00Z', geaendert: new Date(Date.now() + 60000).toISOString() }); route(); }''')
        txt = page.evaluate('() => $("#app").textContent')
        ok('Muell Neu' in txt and 'Muell Eins' not in txt, 'später Aussortiertes erscheint wieder')
        page.evaluate('''() => { EIN.filter = 'eigen'; route(); }''')
        ok('Urkunde Eins' in page.evaluate('() => $("#app").textContent'), '„Selbst ablegen“ unberührt')
        page.evaluate('() => { EIN.liste = null; S().einGeleert = {}; EIN.filter = "neu"; }')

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
