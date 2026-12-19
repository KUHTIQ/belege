"""Abnahmetests Paket A, Teil 1 (M-A02, M-A03, M-A06) – ohne echte Daten, ohne echten Server.

Aufruf im Repo-Ordner:  python3 tests/paket_a.py
A2  Ausgestellte Dokumente einfrieren: eingefrorener Stand, gleiches PDF trotz geänderter Firmendaten (SHA-256),
    vorhandene PDFs werden nie überschrieben (SHA-256 vor/nach), fehlende ältere PDFs gekennzeichnet, Rekonstruktion eigens benannt,
    Server schreibt Ausgangs-PDFs nur einmal.
A3  „Alle Belege löschen“ nur im Testmodus auf nicht verbundenem Gerät; danach kein Abgleich mehr.
A6  Einsammeln mit Zeitgrenze + Zwischenspeichern (auch bei hartem Abbruch), DATEV speichert nach jeder Mail,
    Freitags-DATEV nur mit Server-Sperre.
Der OneDrive-Ordner wird mit dem privaten Browser-Dateisystem (OPFS) nachgebildet.
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, warten
from sicherheit import attrappe, roh, KEY
from playwright.sync_api import sync_playwright

FEHLER = []
ZAHL = [0]


def ok(bed, text):
    ZAHL[0] += 1
    print(('  ok   ' if bed else '  FEHLER ') + text)
    if not bed:
        FEHLER.append('Paket A: ' + text)


ONEDRIVE = '''async () => { FS.handle = await navigator.storage.getDirectory(); FS.ok = true; return true; }'''
RECHNUNG = '''async (text) => {
  let k = DB.data.kunden.find(x => x.firma === 'Testkunde GmbH');
  if (!k) { k = { id: uid(), typ: 'firma', firma: 'Testkunde GmbH', strasse: 'Teststr. 1', plz: '12345', ort: 'Teststadt', land: 'Deutschland', rabatt: 0, kundennr: 'K-' + (S().kundennrNaechste++) }; DB.data.kunden.push(k); }
  const b = newBeleg('rechnung'); b.kundeId = k.id;
  b.positionen = [{ id: uid(), name: text, beschreibung: '', einheit: 'Stk.', menge: 3, preis: 12.5, ek: 0, steuer: 19, rabatt: 0 }];
  await save(); await finalize(b); return belegById(b.id).id;
}'''
SHA_DATEI = '''async (pfad) => { try { const f = await readPath(pfad); return await sha256Hex(new Uint8Array(await f.arrayBuffer())); } catch (e) { return null; } }'''


def neue_seite(browser, base, server=True):
    ctx = browser.new_context(service_workers='block', accept_downloads=True, bypass_csp=True)
    ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")
    page = ctx.new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.route('https://accounts.google.com/**', lambda r: r.abort())
    if server:
        attrappe(page, base)
    else:
        page.goto(base + 'index.html')
    warten(page, 'typeof DB !== "undefined" && !!DB.data && !!KV_DIAG.start')
    return ctx, page


def a2(browser, base):
    print('A2. Ausgestellte Dokumente einfrieren (M-A02)')
    ctx, p = neue_seite(browser, base)
    p.evaluate(ONEDRIVE)
    p.evaluate('() => { S().firma.name = "KUHTIQ GmbH (alt)"; S().firma.iban = "DE02120300000000202051"; }')
    bid = p.evaluate(RECHNUNG, 'Einfrier-Artikel')
    b = p.evaluate('(id) => belegById(id)', bid)
    A = b.get('ausgestellt') or {}
    ok(b.get('nummer') and A.get('schema') == 1 and A.get('firma', {}).get('name') == 'KUHTIQ GmbH (alt)', f'Abschluss friert Firmendaten ein ({b.get("nummer")})')
    ok(A.get('firma', {}).get('iban') == 'DE02120300000000202051' and A.get('app') == p.evaluate('APPVERSION') and A.get('texte'), 'Bank, Texte und App-Version eingefroren')
    ok(A.get('summen', {}).get('brutto') == 44.63 and A.get('summen', {}).get('netto') == 37.5, f'Summen eingefroren ({A.get("summen")})')
    sha = (A.get('pdf') or {}).get('sha256', '')
    ok(len(sha) == 64, 'SHA-256 des ausgestellten PDFs festgehalten')
    pfad = p.evaluate('(id) => pdfPfad(belegById(id))', bid)
    ok(p.evaluate(SHA_DATEI, pfad) == sha, 'PDF im OneDrive-Ordner = festgehaltene Prüfsumme')
    drive = p.evaluate('''(pf) => { const D = GsAttrappe.ST.dateien; return Object.values(D).some(d => d.ordner === 'KUHTIQ Belege/' + pf[0] + '/' + pf[1] && d.name === pf[2]); }''', pfad)
    ok(drive, 'PDF auch in Google Drive (Nachbildung) abgelegt')
    # Firmendaten ändern → PDF bleibt Byte für Byte gleich
    p.evaluate('() => { S().firma.name = "KUHTIQ GmbH (NEU)"; S().firma.iban = "DE89370400440532013000"; S().texte.rabattBezeichnung = "Nachlass"; }')
    neu = p.evaluate('''async (id) => sha256Hex(new Uint8Array(await (await pdfBlob(belegById(id))).arrayBuffer()))''', bid)
    ok(neu == sha, 'nach Änderung der Firmendaten entsteht dasselbe PDF (SHA-256 gleich)')
    ok(p.evaluate('''async (id) => (await ausgestelltesPdf(belegById(id))).quelle''', bid) == 'original', 'Download/Mail nehmen das Original aus OneDrive')
    # Entwurf nutzt die neuen Daten (nur ausgestellte sind eingefroren)
    txt = p.evaluate('''async () => { const b = newBeleg('rechnung'); b.kundeId = DB.data.kunden[0].id; b.positionen = [{ id: uid(), name: 'x', menge: 1, preis: 1, steuer: 19, rabatt: 0, ek: 0 }];
      const t = await (await pdfBlob(b)).text(); DB.data.belege = DB.data.belege.filter(x => x !== b); return t; }''')
    ok('Entwurf' in txt or len(txt) > 1000, 'Entwurf lässt sich weiter erzeugen')
    # Vorhandenes PDF nie überschreiben: OneDrive-Datei manipulieren → pdfAlle / storePdf / pdfFesthalten lassen sie stehen
    p.evaluate('''async (pf) => { await writePath(pf, new Blob(['%PDF-1.4 fremder Inhalt'], { type: 'application/pdf' })); }''', pfad)
    vorher = p.evaluate(SHA_DATEI, pfad)
    p.evaluate('() => pdfAlle(true)')
    p.evaluate('''async (id) => { const b = belegById(id); await storePdf(b, await pdfBlob(b)); }''', bid)
    ok(p.evaluate(SHA_DATEI, pfad) == vorher, 'vorhandene Datei wird nie überschrieben (SHA-256 vor = nach)')
    e = p.evaluate('pdfBestandPruefen()')
    ok(b['nummer'] in e['abweichend'], f'Bestandsprüfung meldet die abweichende Datei ({e["abweichend"]})')
    ok(p.evaluate('''async (id) => (await ausgestelltesPdf(belegById(id))).quelle''', bid) == 'eingefroren', 'abweichendes OneDrive-PDF wird nicht als Original verwendet')
    # Fehlendes PDF eines eingefrorenen Belegs wird mit identischer Prüfsumme nachgelegt
    bid2 = p.evaluate(RECHNUNG, 'Zweiter Artikel')
    pfad2 = p.evaluate('(id) => pdfPfad(belegById(id))', bid2)
    sha2 = p.evaluate('(id) => belegById(id).ausgestellt.pdf.sha256', bid2)
    p.evaluate('''async (pf) => { let d = FS.handle; for (const x of pf.slice(0, -1)) d = await d.getDirectoryHandle(x); await d.removeEntry(pf[pf.length - 1]); }''', pfad2)
    p.evaluate('() => pdfAlle(true)')
    ok(p.evaluate(SHA_DATEI, pfad2) == sha2, 'fehlendes PDF wird aus dem eingefrorenen Stand identisch nachgelegt')
    # Älterer Beleg (vor 1.31, ohne eingefrorenen Stand) ohne Original → nicht neu erzeugt, gekennzeichnet, Rekonstruktion nur auf Knopfdruck
    alt = p.evaluate('''async () => { const b = newBeleg('rechnung'); b.kundeId = DB.data.kunden[0].id; b.positionen = [{ id: uid(), name: 'Alt', menge: 1, preis: 50, steuer: 19, rabatt: 0, ek: 0 }];
      b.nummer = 'RE-2025-0099'; b.datum = '2025-11-02'; b.status = 'offen'; b.abgeschlossen = '2025-11-02T10:00:00.000Z'; await save(); return b.id; }''')
    altpfad = p.evaluate('(id) => pdfPfad(belegById(id))', alt)
    p.evaluate('() => pdfAlle(true)')
    ok(p.evaluate(SHA_DATEI, altpfad) is None, 'älterer Beleg ohne Original wird beim Ordner-Abgleich NICHT neu erzeugt')
    p.evaluate('() => pdfsNachDrive()')
    ok(not p.evaluate('''(pf) => Object.values(GsAttrappe.ST.dateien).some(d => d.name === pf[2])''', altpfad), '… und auch nicht nach Google Drive geschrieben')
    e = p.evaluate('pdfBestandPruefen()')
    ok('RE-2025-0099' in e['fehlt'] and p.evaluate('(id) => !!belegById(id).pdfFehlt', alt), 'Bestandsprüfung kennzeichnet ihn als „ohne Original“')
    p.evaluate('(id) => { location.hash = "#/beleg/" + id; }', alt)
    p.wait_for_timeout(300)
    ok(p.evaluate('!!document.querySelector("#pdffehlt [data-act=pdf-rekon]")'), 'Hinweis + Knopf „Rekonstruktion erzeugen“ im Beleg')
    with p.expect_download() as dl:
        p.evaluate('document.querySelector("#pdffehlt [data-act=pdf-rekon]").click()')  # per Skript: Hinweisbox (#toast) liegt sonst über dem Knopf
    name = dl.value.suggested_filename
    ok('(Rekonstruktion ' in name, f'Rekonstruktion eigens benannt ({name})')
    p.wait_for_timeout(300)
    ok(p.evaluate(SHA_DATEI, altpfad) is None, 'Rekonstruktion ersetzt nie den Original-Dateinamen')
    r = p.evaluate('(id) => belegById(id).rekonstruktionen || []', alt)
    ok(len(r) == 1 and len(r[0]['sha256']) == 64, 'Rekonstruktion im Beleg vermerkt (mit Prüfsumme)')
    p.evaluate('(id) => { location.hash = "#/beleg/" + id; }', bid)
    p.wait_for_timeout(300)
    ok('Eingefroren am' in p.evaluate('document.querySelector("#pdfherkunft")?.textContent || ""'), 'eingefrorener Beleg zeigt Herkunft + Prüfsumme')
    # Server: Ausgangs-PDF nur einmal schreiben
    k = {'key': KEY}
    import base64
    a = base64.b64encode(b'%PDF-1.4 erstes').decode()
    z = base64.b64encode(b'%PDF-1.4 zweites').decode()
    pf = ['Rechnungen', '2026', 'Test Einmal.pdf']
    j1 = roh(p, {**k, 'cmd': 'pdf', 'pfad': pf, 'b64': a})
    j2 = roh(p, {**k, 'cmd': 'pdf', 'pfad': pf, 'b64': z})
    inhalt = p.evaluate('''() => { const d = Object.values(GsAttrappe.ST.dateien).find(x => x.name === 'Test Einmal.pdf'); return new TextDecoder().decode(d.bytes); }''')
    ok(j1.get('ok') and j2.get('ok') and j2.get('vorhanden') and 'erstes' in inhalt, 'Server überschreibt ein vorhandenes Ausgangs-PDF nicht (v23)')
    # 15.12.: Versand aus der App (Server-Weg) und Vorschau nehmen das Original und überschreiben es nie
    leg = p.evaluate('''async () => { const b = newBeleg('rechnung'); b.kundeId = DB.data.kunden[0].id; b.positionen = [{ id: uid(), name: 'Altbeleg', menge: 1, preis: 10, steuer: 19, rabatt: 0, ek: 0 }];
      b.nummer = 'RE-2025-0098'; b.datum = '2025-10-02'; b.status = 'offen'; b.abgeschlossen = '2025-10-02T10:00:00.000Z'; await save();
      await writePath(pdfPfad(b), new Blob(['%PDF-1.4 ORIGINAL ohne USt-IdNr'], { type: 'application/pdf' })); return b.id; }''')
    legpfad = p.evaluate('(id) => pdfPfad(belegById(id))', leg)
    vor = p.evaluate(SHA_DATEI, legpfad)
    vorher_mails = p.evaluate('GsAttrappe.ST.mails.length')
    p.evaluate('(id) => { mailForm(belegById(id)); document.querySelector("#mf [name=an]").value = "kunde@example.com"; document.querySelector("[data-m=ok]").click(); }', leg)
    warten(p, f'GsAttrappe.ST.mails.length > {vorher_mails}')
    ok(p.evaluate(SHA_DATEI, legpfad) == vor, 'Versand über den Server überschreibt das Original nicht')
    att = p.evaluate('''async () => { const o = GsAttrappe.ST.mails[GsAttrappe.ST.mails.length - 1].o; const a = (o.attachments || [])[0]; if (!a) return ''; const by = a.getBytes ? a.getBytes() : a.bytes; return new TextDecoder().decode(new Uint8Array(by)); }''')
    ok('ORIGINAL ohne USt-IdNr' in att, 'verschickt wird das Original-PDF, nicht eine Neuerzeugung')
    ok(p.evaluate('''async (id) => { await preview(belegById(id)); const ok = !!document.querySelector('#modal iframe'); closeModal(); return ok; }''', leg), 'Vorschau eines ausgestellten Belegs zeigt das Original')
    ok(p.evaluate(SHA_DATEI, legpfad) == vor, 'Vorschau ändert keine Datei')
    # Eingefrorene Firmendaten tragen die USt-IdNr. (1.30.2 + M-A02)
    ok(p.evaluate('(id) => !!String(belegById(id).ausgestellt.firma.ustid || belegById(id).ausgestellt.firma.steuernr || "").trim()', bid), 'eingefrorener Stand enthält USt-IdNr./Steuernummer')
    ok(not p.errors, 'keine Skriptfehler ' + '; '.join(p.errors))
    ctx.close()


def a3(browser, base):
    print('A3. Löschen nur im Testmodus (M-A03)')
    ctx, p = neue_seite(browser, base)
    p.evaluate('() => { location.hash = "#/einstellungen"; }'); p.wait_for_timeout(300)
    ok(not p.evaluate('!!document.querySelector("[data-act=reset-belege]")'), 'verbundenes Gerät: kein Lösch-Knopf')
    p.evaluate('() => { localStorage.setItem("kuhtiq-testmodus", "1"); route(); }'); p.wait_for_timeout(200)
    ok(not p.evaluate('!!document.querySelector("[data-act=reset-belege]")'), 'auch mit Testmodus kein Lösch-Knopf, solange verbunden')
    n = p.evaluate('DB.data.belege.length')
    p.evaluate('''() => { const b = document.createElement('button'); b.dataset.act = 'reset-belege'; document.querySelector('main').appendChild(b); b.click(); }''')
    p.wait_for_timeout(300)
    ok(p.evaluate('DB.data.belege.length') == n, 'eingeschleuster Lösch-Knopf löscht auf verbundenem Gerät nichts')
    ctx.close()
    ctx, p = neue_seite(browser, base, server=False)
    p.evaluate(RECHNUNG, 'Testbeleg')
    p.evaluate('() => { location.hash = "#/einstellungen"; }'); p.wait_for_timeout(300)
    ok(not p.evaluate('!!document.querySelector("[data-act=reset-belege]")'), 'nicht verbunden, ohne Testmodus: kein Lösch-Knopf')
    p.goto(base + 'index.html?testmodus=1#/einstellungen')
    warten(p, 'typeof DB !== "undefined" && !!DB.data && !!KV_DIAG.start'); p.wait_for_timeout(300)
    ok(p.evaluate('!!document.querySelector("[data-act=reset-belege]")'), 'Testmodus (?testmodus=1) auf nicht verbundenem Gerät: Knopf da')
    p.evaluate('() => { window.prompt = () => "LÖSCHEN"; }')
    with p.expect_download():
        p.evaluate('document.querySelector("[data-act=reset-belege]").click()')
    p.wait_for_timeout(300)
    ok(p.evaluate('DB.data.belege.length') == 0 and p.evaluate('DB.data.testdaten === true'), 'Testmodus: gelöscht und als Testdaten markiert')
    ok(p.evaluate('DB.data.epoche || 0') == 0, 'keine neue Epoche (könnte sonst beim Verbinden alle Geräte leeren)')
    p.evaluate('''() => { SRV = { url: 'https://script.google.com/macros/s/TEST/exec', key: 'x'.repeat(24) }; }''')
    p.route('https://script.google.com/**', lambda r: r.fulfill(status=200, body='{"ok":true}'))
    ok(p.evaluate('syncNow()') is False and 'Testdaten' in p.evaluate('SYNC.err'), 'Gerät mit Testdaten gleicht nie ab')
    ctx.close()


def a6(browser, base):
    print('A6. Zeitwächter, Zwischenspeichern, Sperre Freitags-DATEV (M-A06)')
    ctx, p = neue_seite(browser, base)
    k = {'key': KEY}
    mails = ''' (n, t) => { for (let i = 1; i <= n; i++) GsAttrappe.mail(t + i, [{ id: t + 'm' + i, datum: '2026-12-0' + (1 + i % 8) + 'T10:00:00', von: 'Lief ' + i + ' <r@lief' + i + '.example>', an: 'invoice@kuhtiq.de', betreff: 'Rechnung ' + i, text: 'Rechnung Betrag 10,00 EUR', anhaenge: [{ typ: 'application/pdf', name: 'Rechnung' + i + '.pdf' }] }]); } '''
    p.evaluate('(n) => { GsAttrappe.ST.props.ab = "2026-11-01"; }', 0)
    p.evaluate('(' + mails + ')(12, "z")')
    # Zeitgrenze nach 7 Mails
    p.evaluate('''() => { let z = 0; GsAttrappe.ST.laufzeit = () => (++z > 7 ? 999999 : 0); }''')
    n1 = p.evaluate('GsAttrappe.sammeln()')
    r1 = p.evaluate('GsAttrappe.register().length')
    ok(0 < n1 < 12 and r1 == n1, f'Zeitgrenze: Lauf hört sauber auf, alles Begonnene gespeichert ({n1} von 12)')
    ok('Zeitgrenze' in p.evaluate('''() => { const d = Object.values(GsAttrappe.ST.dateien).find(x => x.name === 'Fehlerprotokoll.txt'); return d ? new TextDecoder().decode(d.bytes) : ''; }'''), 'Abbruch steht im Fehlerprotokoll')
    p.evaluate('() => { GsAttrappe.ST.laufzeit = null; }')
    n2 = p.evaluate('GsAttrappe.sammeln()')
    reg = p.evaluate('GsAttrappe.register()')
    ok(n1 + n2 == 12 and len(reg) == 12 and len({x['msg'] for x in reg}) == 12, f'nächster Lauf holt den Rest, keine Doppelten ({n2})')
    # Harter Abbruch mitten im Lauf (wie Googles 6-Min.-Grenze): Zwischenstand ist gespeichert
    p.evaluate('(' + mails + ')(9, "h")')
    p.evaluate('() => { GsAttrappe.ST.abbruchThread = "h8"; }')
    try:
        p.evaluate('GsAttrappe.sammeln()')
        hart = False
    except Exception:
        hart = True
    neu = [x for x in p.evaluate('GsAttrappe.register()') if x['msg'].startswith('hm')]
    ok(hart and len(neu) >= 5, f'harter Abbruch: Zwischenstand gespeichert ({len(neu)} von 7 begonnenen; vorher 0)')
    p.evaluate('() => { GsAttrappe.ST.abbruchThread = null; }')
    p.evaluate('GsAttrappe.sammeln()')
    hm = [x['msg'] for x in p.evaluate('GsAttrappe.register()') if x['msg'].startswith('hm')]
    ok(len(hm) == 9 and len(set(hm)) == 9, 'nach dem Abbruch: Rest nachgeholt, keine Doppelten')
    # DATEV: Register nach jeder gesendeten Mail gespeichert
    roh(p, {**k, 'cmd': 'datevEinstellungen', 'adressen': {'Betriebsausgaben': 'ba-1@uploadmail.datev.de'}, 'freitag': False})
    ids = [x['id'] for x in p.evaluate('GsAttrappe.register()')][:3]
    for i in ids:
        roh(p, {**k, 'cmd': 'eingangSetzen', 'id': i, 'status': 'geprueft', 'art': 'rechnung', 'typ': 'Betriebsausgaben'})
    p.evaluate('''() => { GsAttrappe.ST.mails.length = 0; GsAttrappe.ST.stand = []; GsAttrappe.ST.beiMail = n => { GsAttrappe.ST.stand.push(GsAttrappe.register().filter(x => x.datev && x.datev.status).length); }; }''')
    j = roh(p, {**k, 'cmd': 'datevSenden', 'ids': ids})
    stand = p.evaluate('GsAttrappe.ST.stand')
    ok(all(x['ok'] for x in j['ergebnis']) and stand == [0, 1, 2], f'DATEV: vor jeder weiteren Mail ist die vorige im Register gespeichert ({stand})')
    p.evaluate('() => { GsAttrappe.ST.beiMail = null; }')
    # Freitags-DATEV nur mit Sperre
    p.evaluate('''(i) => { GsAttrappe.beleg({ id: 'fr1', datum: '2026-11-20', lieferant: 'LFr', betrag: 4 }); GsAttrappe.ST.mails.length = 0; }''', 0)
    roh(p, {**k, 'cmd': 'eingangSetzen', 'id': 'fr1', 'status': 'geprueft', 'art': 'rechnung', 'typ': 'Betriebsausgaben'})
    roh(p, {**k, 'cmd': 'datevEinstellungen', 'freitag': True})
    p.evaluate('() => { GsAttrappe.ST.sperreBelegt = true; GsAttrappe.ST.sperreVersuche = 0; GsAttrappe.freitag(); }')
    dm = [m for m in p.evaluate('GsAttrappe.ST.mails') if 'uploadmail' in m['an']]
    ok(not dm and p.evaluate('GsAttrappe.ST.sperreVersuche') >= 1, 'Freitags-DATEV wartet auf die Sperre und sendet nicht, solange ein anderer Lauf sie hält')
    ok('übersprungen' in p.evaluate('''() => new TextDecoder().decode(Object.values(GsAttrappe.ST.dateien).find(x => x.name === 'Fehlerprotokoll.txt').bytes)'''), 'übersprungener Freitags-Versand steht im Fehlerprotokoll')
    p.evaluate('''() => { GsAttrappe.ST.sperreBelegt = false; for (const k of Object.keys(GsAttrappe.ST.props)) if (k.startsWith('freitag:')) delete GsAttrappe.ST.props[k]; GsAttrappe.freitag(); }''')
    dm = [m for m in p.evaluate('GsAttrappe.ST.mails') if 'uploadmail' in m['an']]
    ok(len(dm) == 1, 'mit freier Sperre: Freitags-Versand wie bisher (genau eine Mail)')
    p.evaluate('() => { GsAttrappe.ST.sperreBelegt = true; }')
    j = roh(p, {**k, 'cmd': 'datevSenden', 'ids': ['fr1'], 'erneut': True})
    ok(not j.get('ok') and j.get('beschaeftigt') and len([m for m in p.evaluate('GsAttrappe.ST.mails') if 'uploadmail' in m['an']]) == 1, '„An DATEV senden“ aus der App läuft nie parallel zu einem Lauf mit Sperre')
    p.evaluate('() => { GsAttrappe.ST.sperreBelegt = false; }')
    ok(roh(p, {**k, 'cmd': 'ping'}).get('version') >= 23, 'Server meldet Version ≥ 23 (ab Paket A Teil 2: 24)')
    ok(not p.errors, 'keine Skriptfehler ' + '; '.join(p.errors))
    ctx.close()


def a7(browser, base):
    print('A7. Prüf-Fenster Eingang: schneller Wechsel (Befund K8, 15.12.)')
    ctx, p = neue_seite(browser, base)
    for n in (1, 2, 3):
        p.evaluate('(n) => GsAttrappe.beleg({ id: "fw" + n + "-0", msg: "fw" + n, thread: "tfw" + n, datum: "2026-12-0" + n, lieferant: "Fenster " + n, art: "rechnung" }, "Inhalt-" + n)', n)
    p.evaluate('async () => { while (EIN.laden) await new Promise(r => setTimeout(r, 50)); await einLaden(); }')
    # a) PDF von Beleg 1 kommt erst, nachdem Beleg 2 geöffnet wurde → darf nicht in Fenster 2 landen
    p.evaluate("""() => { const o = srv; window.__srvOrig = o; srv = async (cmd, d, ...r) => { if (cmd === 'eingangDatei' && d && d.id === 'fw1-0') await new Promise(x => setTimeout(x, 700)); return o(cmd, d, ...r); }; }""")
    p.evaluate('() => { einOeffnen("fw1-0"); }')
    p.wait_for_timeout(100)
    p.evaluate('() => { closeModal(); einOeffnen("fw2-0"); }')
    p.wait_for_timeout(1500)
    titel = p.evaluate('document.querySelector("#modal h2")?.textContent || ""')
    blob = p.evaluate('async () => EIN.blob ? new TextDecoder().decode(new Uint8Array(await EIN.blob.arrayBuffer())) : ""')
    ok('Fenster 2' in titel and 'Inhalt-2' in blob and 'Inhalt-1' not in blob, f'spät geladene PDF des vorigen Belegs wird verworfen ({titel!r})')
    p.evaluate('() => { srv = window.__srvOrig; closeModal(); }')
    # b) nach dem Speichern öffnet die App den nächsten Beleg – aber nicht, wenn inzwischen ein anderer geöffnet wurde
    p.evaluate('() => { EIN.filter = "neu"; einOeffnen("fw3-0"); }')
    p.wait_for_selector('#einf')
    p.evaluate('async () => { document.querySelector("#modal [data-m=aussortiert]").click(); await new Promise(r => setTimeout(r, 10)); closeModal(); einOeffnen("fw1-0"); }')
    p.wait_for_timeout(600)
    titel = p.evaluate('document.querySelector("#modal h2")?.textContent || ""')
    ok('Fenster 1' in titel, f'automatisches „nächster Beleg“ überschreibt kein selbst geöffnetes Fenster ({titel!r})')
    ok(not p.errors, 'keine Skriptfehler ' + '; '.join(p.errors))
    ctx.close()


def a8(browser, base):
    print('A8. Prüf-Fenster Eingang: Vorheriger / Nächster (1.31.1)')
    ctx, p = neue_seite(browser, base)
    for n in (1, 2, 3):
        p.evaluate('(n) => GsAttrappe.beleg({ id: "bl" + n + "-0", msg: "bl" + n, thread: "tbl" + n, datum: "2026-12-1" + n, lieferant: "Blaettern " + n, art: "rechnung" }, "Inhalt-" + n)', n)
    p.evaluate('async () => { while (EIN.laden) await new Promise(r => setTimeout(r, 50)); await einLaden(); EIN.filter = "neu"; location.hash = "#/eingang"; route(); }')
    p.wait_for_selector('#app tr[data-ein]')
    ids = p.evaluate('[...document.querySelectorAll("#app tr[data-ein]")].map(t => t.dataset.ein)')
    ok(len(ids) >= 3, f'Liste hat Belege ({len(ids)})')
    p.evaluate('(id) => einOeffnen(id)', ids[0]); p.wait_for_selector('#einf')
    ok(p.evaluate('document.querySelector("#modal [data-m=einvor]").disabled'), 'erster Beleg: „Vorheriger“ gesperrt')
    ok(p.evaluate('document.querySelector("#einpos").textContent') == f'1 von {len(ids)}', 'Anzeige „1 von N“')
    titel1 = p.evaluate('document.querySelector("#modal h2").textContent')
    p.click('#modal [data-m=einweiter]'); p.wait_for_timeout(400)
    titel2 = p.evaluate('document.querySelector("#modal h2").textContent')
    zweiter = p.evaluate('(id) => EIN.liste.find(x => x.id === id).lieferant', ids[1])
    ok(zweiter in titel2 and titel2 != titel1, f'„Nächster“ öffnet den nächsten Beleg der Liste ({titel2!r})')
    ok(p.evaluate('document.querySelector("#einpos").textContent') == f'2 von {len(ids)}', 'Anzeige „2 von N“')
    ok(p.evaluate('(id) => EIN.liste.find(x => x.id === id).status', ids[0]) == 'neu', 'vorheriger Beleg unverändert (nichts gespeichert)')
    p.click('#modal [data-m=einvor]'); p.wait_for_timeout(400)
    ok(p.evaluate('document.querySelector("#modal h2").textContent') == titel1, '„Vorheriger“ führt zurück')
    # ungespeicherte Änderung: Rückfrage, bei „Abbrechen“ bleibt das Fenster
    p.fill('#einf [name=notiz]', 'geändert')
    p.evaluate('() => { window.__frage = 0; window.__conf = window.confirm; window.confirm = () => { window.__frage++; return false; }; }')
    p.click('#modal [data-m=einweiter]'); p.wait_for_timeout(300)
    ok(p.evaluate('window.__frage') == 1 and p.evaluate('document.querySelector("#modal h2").textContent') == titel1, 'bei ungespeicherter Änderung Rückfrage, „Abbrechen“ bleibt beim Beleg')
    p.evaluate('() => { window.confirm = window.__conf; }')
    p.evaluate('closeModal()')
    ok(not p.errors, 'keine Skriptfehler ' + '; '.join(p.errors))
    ctx.close()


def main():
    srv, base = server_starten()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for t in (a2, a3, a6, a7, a8):
            try:
                t(browser, base)
            except Exception as e:
                ok(False, f'{t.__name__}: Ausnahme {str(e).splitlines()[0][:200]}')
        browser.close()
    srv.shutdown()
    print(f'{ZAHL[0]} Prüfungen, {len(FEHLER)} Fehler.')
    return FEHLER


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
