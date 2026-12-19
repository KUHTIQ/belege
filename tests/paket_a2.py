"""Abnahmetests Paket A, Teil 2 (M-A04, M-A05, M-A07, M-A08, M-A10) – ohne echte Daten, ohne echten Server.

Aufruf im Repo-Ordner:  python3 tests/paket_a2.py
B1  Tagessicherung mit Manifest: Inhalt, SHA-256 (gegen WebCrypto), Nummern ohne Kundendaten, Einstellungen ohne Tagessperren,
    einmal je Tag, Verkettung, Schreibsperre (mit/ohne Drive-Dienst), Manifest-Prüfung erkennt veränderte Datei und Manifest.
B2  Aufbewahrung der Tagessicherungen (30 + erste je Monat), nichts gelöscht ohne heutige Sicherung.
B3  Aufräumen: nur Tagessperren > 60 Tage, alle anderen Eigenschaften unverändert.
B4  Lebenszeichen: Einsammeln/7-Uhr/Sicherung/Aufräumen mit Zeit, Dauer, ok/Fehler; Windows-Lebenszeichen; Grenzen.
B5  Fehlversuche (M-A10): echtes Stundenfenster, erste Warnung sofort, Bündelung, neue Ereignisse, Obergrenze, kein Schlüssel in Mail.
B6  Systemzustand-Bewertung in der App (grün/gelb/rot/grau, Windows-Wächter, gestoppter Rechner).
B7  Systemzustand in der App: Einstellungen, Übersicht-Hinweis bei gestopptem Rechner, Manifest-Prüfung per Knopf, eingeschleuste Texte.
B8  OneDrive-Tagessicherungen der App aufräumen (30 + erste je Monat, fremde Dateien bleiben).
B9  Alter Server (v23): App zeigt „Server-Update v24“, nichts bricht.
B10 Windows-Automatik 2 (statisch – PowerShell läuft in der Testumgebung nicht): Stopp-Regeln, Aufheben nur nach Verbindungstest,
    keine Schlüssel/Links in Protokollen. Das echte Verhalten unter Windows ist erst beim Einrichten nachweisbar (siehe Status).
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, warten
from sicherheit import attrappe, roh, KEY
from paket_a import neue_seite, ONEDRIVE, RECHNUNG
from playwright.sync_api import sync_playwright

FEHLER = []
ZAHL = [0]


def ok(bed, text):
    ZAHL[0] += 1
    print(('  ok   ' if bed else '  FEHLER ') + text)
    if not bed:
        FEHLER.append('Paket A2: ' + text)


HEUTE = '''() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }'''
TAG_PLUS = '''(n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }'''
# Dateien eines Ordners im nachgebildeten Drive (Name → Text)
ORDNER = '''(o) => { const r = {}; for (const [id, d] of Object.entries(GsAttrappe.ST.dateien)) if (d.ordner === o) r[d.name] = { id, text: new TextDecoder().decode(d.bytes) }; return r; }'''
SHA = '''async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('')'''
SICH = 'KUHTIQ Belege/Sicherungen Server'
# Ordner im nachgebildeten Drive umbenennen (simuliert eine Sicherung von einem früheren Tag)
UMBENENNEN = '''([alt, neu]) => { const S = GsAttrappe.ST; S.ordner.delete(alt); S.ordner.add(neu); Object.values(S.dateien).forEach(d => { if (d.ordner === alt) d.ordner = neu; }); }'''


def props(p):
    return p.evaluate('() => ({ ...GsAttrappe.ST.props })')


def b1(browser, base):
    print('B1. Tagessicherung mit verkettetem Manifest (M-A04)')
    ctx, p = neue_seite(browser, base)
    p.evaluate(ONEDRIVE)
    p.evaluate(RECHNUNG, 'Sicherungs-Artikel')
    p.evaluate('() => syncNow()')
    warten(p, '() => Object.values(GsAttrappe.ST.dateien).some(d => d.name === "kuhtiq-daten.json")')
    p.evaluate('''() => { const P = GsAttrappe.ST.props; P['zaehl:mail:2026-12-01'] = '3'; P['freitag:2026-12-04'] = '1'; P['typ:lieferant'] = 'Betriebsausgaben'; P['datev:freitag'] = '0'; }''')
    p.evaluate('''() => GsAttrappe.beleg({ id: 'e1', datum: '2026-12-02', lieferant: 'Lieferant Eins', status: 'neu' })''')
    heute = p.evaluate(HEUTE)
    p.evaluate('GsAttrappe.taeglich()')
    tag = SICH + '/Tag ' + heute
    d = p.evaluate(ORDNER, tag)
    ok(set(d) == {'kuhtiq-daten.json', 'register.json', 'einstellungen.json', 'manifest.json'}, f'Ordner „Tag {heute}“ mit Daten, Register, Einstellungen, Manifest ({sorted(d)})')
    m = json.loads(d['manifest.json']['text'])
    gleich = all(p.evaluate(SHA, d[x['name']]['text']) == x['sha256'] for x in m['dateien'] if not x.get('fehlt'))
    ok(gleich and len(m['dateien']) == 4, 'SHA-256 im Manifest = WebCrypto-SHA-256 jeder Datei')
    ok(any(x['name'] == 'fehlende-belege.json' and x.get('fehlt') for x in m['dateien']), 'fehlende Quelle (noch keine fehlende-belege.json) ausdrücklich als „fehlt“ vermerkt')
    nr = m.get('nummern', [])
    ok(len(nr) == 1 and nr[0]['nummer'] and len(nr[0].get('pdf_sha256') or '') == 64 and 'Testkunde' not in json.dumps(m), f'Nummern-Bestandsliste mit PDF-Prüfsumme, ohne Kundendaten ({nr})')
    ok(m['belegdateien'][0]['md5_aenderungserkennung'] and m['vorgaenger'] is None and m['server'] == 24, 'Belegdateien nur mit MD5 (Änderungserkennung); erste Sicherung ohne Vorgänger; Server 24')
    e = json.loads(d['einstellungen.json']['text'])
    ok('typ:lieferant' in e and 'datev:freitag' in e and not any(k.startswith(('zaehl:', 'freitag:', 'lauf:', 'manifest:')) for k in e), 'Einstellungen gesichert, ohne Tagessperren/Lebenszeichen')
    ok(SICH not in json.dumps(e) and KEY not in json.dumps(m) + json.dumps(e), 'kein Schlüssel in Sicherung/Manifest')
    gesp = p.evaluate('() => Object.keys(GsAttrappe.ST.gesperrt || {})')
    ok(set(gesp) == {v['id'] for v in d.values()}, 'Schreibsperre für alle 4 Dateien gesetzt')
    L = json.loads(props(p)['lauf:sicherung'])
    ok(L['ok'] and L['schreibsperre'] is True and L['geprueft'] == 1 and L['abweichungen'] == 0, f'Lebenszeichen Sicherung: ok, geprüft, 0 Abweichungen ({L})')
    # zweimal am selben Tag → keine zweite Sicherung
    n0 = p.evaluate('() => [...GsAttrappe.ST.ordner].filter(o => o.startsWith("' + SICH + '/Tag ")).length')
    p.evaluate('GsAttrappe.taeglich()')
    n1 = p.evaluate('() => [...GsAttrappe.ST.ordner].filter(o => o.startsWith("' + SICH + '/Tag ")).length')
    ok(n0 == n1 == 1 and json.loads(props(p)['lauf:sicherung']).get('schon'), 'zweiter Lauf am selben Tag legt keine zweite Sicherung an')
    # Verkettung: heutige Sicherung wird „gestern“, neuer Lauf
    p.evaluate(UMBENENNEN, [tag, SICH + '/Tag 2000-01-02'])
    alt_sha = props(p)['manifest:letzt'].split('|')[1]
    p.evaluate('''() => { const P = GsAttrappe.ST.props; P['manifest:letzt'] = 'Tag 2000-01-02|' + P['manifest:letzt'].split('|')[1]; delete P['manifest:tag']; GsAttrappe.ST.ohneDriveDienst = true; }''')
    p.evaluate('GsAttrappe.taeglich()')
    m2 = json.loads(p.evaluate(ORDNER, tag)['manifest.json']['text'])
    ok(m2['vorgaenger'] == {'ordner': 'Tag 2000-01-02', 'sha256': alt_sha}, 'neues Manifest verweist auf SHA-256 des vorigen (Kette)')
    L = json.loads(props(p)['lauf:sicherung'])
    ok(L['ok'] and L['schreibsperre'] is False, 'ohne Drive-Dienst: Sicherung trotzdem gültig, Lebenszeichen sagt „ohne Schreibsperre“')
    r = p.evaluate('GsAttrappe.pruefen(14)')
    ok(r['geprueft'] == 2 and r['abweichungen'] == [], f'Prüfung: 2 Sicherungen, Kette intakt ({r})')
    # absichtlich veränderte Datei / verändertes Manifest
    p.evaluate('''() => { const d = Object.values(GsAttrappe.ST.dateien).find(x => x.ordner.endsWith('Tag 2000-01-02') && x.name === 'register.json'); d.bytes = new TextEncoder().encode('[]'); }''')
    r = p.evaluate('GsAttrappe.pruefen(14)')
    ok(any('register.json verändert' in a for a in r['abweichungen']), f'veränderte Sicherungsdatei erkannt ({r["abweichungen"]})')
    p.evaluate('''() => { const d = Object.values(GsAttrappe.ST.dateien).find(x => x.ordner.endsWith('Tag 2000-01-02') && x.name === 'manifest.json'); d.bytes = new TextEncoder().encode(new TextDecoder().decode(d.bytes).replace('"schema": 1', '"schema":1')); }''')
    r = p.evaluate('GsAttrappe.pruefen(14)')
    ok(any('Kette unterbrochen' in a for a in r['abweichungen']), 'verändertes Manifest bricht die Kette – erkannt')
    rr = roh(p, {'key': KEY, 'cmd': 'sicherungPruefen', 'tage': 14})
    ok(rr['ok'] and len(rr['ergebnis']['abweichungen']) >= 2, 'Server-Befehl „sicherungPruefen“ meldet die Abweichungen')
    ok(not roh(p, {'key': 'falsch' * 5, 'cmd': 'sicherungHolen'})['ok'], 'Sicherung holen ohne Schlüssel abgelehnt')
    h = roh(p, {'key': KEY, 'cmd': 'sicherungHolen'})
    ok(h['ok'] and h['ordner'] == 'Tag ' + heute and len(h['dateien']) == 4, 'Server-Befehl „sicherungHolen“ liefert die neueste Tagessicherung (für die OneDrive-Kopie)')
    ok(not p.errors, 'keine Skriptfehler ' + ' | '.join(p.errors[:2]))
    ctx.close()


def b2(browser, base):
    print('B2. Aufbewahrung der Tagessicherungen (M-A07)')
    ctx, p = neue_seite(browser, base)
    # 40 frühere Tagessicherungen: 01.10.–09.11.2026
    p.evaluate('''() => { const S = GsAttrappe.ST; S.ordner.add('KUHTIQ Belege'); S.ordner.add('KUHTIQ Belege/Sicherungen Server');
      for (let i = 0; i < 40; i++) { const d = new Date(2026, 9, 1 + i), t = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), o = 'KUHTIQ Belege/Sicherungen Server/Tag ' + t;
        S.ordner.add(o); S.dateien['alt' + i] = { name: 'manifest.json', typ: 'application/json', bytes: new TextEncoder().encode('{"schema":1,"dateien":[]}'), ordner: o }; } }''')
    # Sperre belegt → keine Sicherung → nichts gelöscht
    p.evaluate('() => { GsAttrappe.ST.sperreBelegt = true; }')
    p.evaluate('GsAttrappe.taeglich()')
    n = p.evaluate('() => [...GsAttrappe.ST.ordner].filter(o => /Sicherungen Server\\/Tag /.test(o)).length')
    L = json.loads(props(p)['lauf:sicherung'])
    ok(n == 40 and not L['ok'] and 'beschäftigt' in L['fehler'], f'ohne heutige Sicherung (Sperre belegt): nichts gelöscht, Lebenszeichen „Fehler“ ({n})')
    p.evaluate('() => { GsAttrappe.ST.sperreBelegt = false; }')
    p.evaluate('GsAttrappe.taeglich()')
    tage = p.evaluate('() => [...GsAttrappe.ST.ordner].filter(o => /Sicherungen Server\\/Tag /.test(o)).map(o => o.slice(-10)).sort()')
    heute = p.evaluate(HEUTE)
    ok(len(tage) == 31 and tage[-1] == heute and '2026-10-01' in tage and '2026-10-02' not in tage and '2026-10-11' not in tage and '2026-10-12' in tage,
       f'30 neueste + erste des Monats bleiben, 10 alte im Papierkorb ({len(tage)}: {tage[:3]} …)')
    ok(json.loads(props(p)['lauf:sicherung'])['entfernt'] == 10, 'Anzahl entfernter Sicherungen im Lebenszeichen')
    ok(p.evaluate('() => Object.values(GsAttrappe.ST.dateien).filter(d => d.ordner === "#papierkorb" && d.name === "manifest.json").length') == 10, 'entfernte Sicherungen liegen im Drive-Papierkorb (wiederherstellbar)')
    ctx.close()


def b3(browser, base):
    print('B3. Aufräumen der Tagessperren (M-A07)')
    ctx, p = neue_seite(browser, base)
    alt = p.evaluate(TAG_PLUS, -61)
    grenz = p.evaluate(TAG_PLUS, -60)
    neu = p.evaluate(TAG_PLUS, -5)
    zukunft = p.evaluate(TAG_PLUS, 14)
    vorher = {f'zaehl:mail:{alt}': '3', f'zaehl:datev:{alt}': '9', f'freitag:{alt}': '1', f'dringend:{alt}': '1', f'kal:{alt}': 'ev1', f'fehlwarn:{alt}': '{}',
              f'zaehl:mail:{grenz}': '1', f'zaehl:mail:{neu}': '2', f'kal:{zukunft}': 'ev2', f'freitag:{neu}': '1',
              'typ:lieferant': 'Betriebsausgaben', 'v:kuhtiq-daten.json': '17', 'sich:kuhtiq-daten.json': alt, 'datev:adressen': '{}', 'ignorieren': '["ionos"]',
              'gmail:privat': '{}', 'zahltag': '5', 'manifest:letzt': 'Tag x|y', 'lauf:sammeln': '{}', f'zaehl:{alt}': '1', f'kal:{alt}:x': '1'}
    p.evaluate('(v) => { Object.assign(GsAttrappe.ST.props, v); }', vorher)
    p.evaluate('GsAttrappe.taeglich()')
    nachher = props(p)
    weg = {k for k in vorher if k not in nachher}
    erwartet = {f'zaehl:mail:{alt}', f'zaehl:datev:{alt}', f'freitag:{alt}', f'dringend:{alt}', f'kal:{alt}', f'fehlwarn:{alt}'}
    ok(weg == erwartet, f'genau die 6 Tagessperren > 60 Tage gelöscht ({sorted(weg)})')
    ok(all(nachher.get(k) == v for k, v in vorher.items() if k not in erwartet and not k.startswith('lauf:') and not k.startswith('manifest:')), 'alle anderen Eigenschaften unverändert (inkl. 60-Tage-Grenze, Zukunft, Regeln, Versionen, sich:, unbekannte Formen)')
    L = json.loads(nachher['lauf:aufraeumen'])
    ok(L['ok'] and L['sperren'] == 6, 'Lebenszeichen Aufräumen mit Anzahl')
    ctx.close()


def b4(browser, base):
    print('B4. Lebenszeichen und Laufzeiten (M-A05, M-A08)')
    ctx, p = neue_seite(browser, base)
    p.evaluate('GsAttrappe.sammelnLauf()')
    p.evaluate('GsAttrappe.taeglich()')
    P = props(p)
    s, t = json.loads(P['lauf:sammeln']), json.loads(P['lauf:taeglich'])
    ok(s['ok'] and 'zeit' in s and isinstance(s['dauer'], int) and 'neu' in s, f'Einsammeln: Zeit, Dauer, ok, Anzahl neu ({s})')
    ok(t['ok'] and isinstance(t['dauer'], int) and 'lauf:sicherung' in P and 'lauf:aufraeumen' in P, '7-Uhr-Routine, Sicherung, Aufräumen mit Lebenszeichen')
    # Fehler beim Einsammeln → Lebenszeichen „Fehler“ (Register unlesbar)
    p.evaluate('''() => { const d = Object.values(GsAttrappe.ST.dateien).find(x => x.name === 'register.json'); if (d) d.bytes = new TextEncoder().encode('{kaputt'); else { GsAttrappe.ST.ordner.add('KUHTIQ Belege/Eingangsbelege'); GsAttrappe.ST.dateien.kaputt = { name: 'register.json', typ: 'application/json', bytes: new TextEncoder().encode('{kaputt'), ordner: 'KUHTIQ Belege/Eingangsbelege' }; } }''')
    try:
        p.evaluate('GsAttrappe.sammelnLauf()')
    except Exception:
        pass
    s = json.loads(props(p)['lauf:sammeln'])
    ok(not s['ok'] and s.get('fehler'), f'Fehler beim Einsammeln → Lebenszeichen „Fehler“ mit Kurztext ({s.get("fehler")})')
    z = roh(p, {'key': KEY, 'cmd': 'systemzustand'})
    ok(z['ok'] and set(z['zustand']['lauf']) >= {'sammeln', 'taeglich', 'sicherung', 'aufraeumen'} and z['zustand']['version'] == 24, 'Befehl „systemzustand“ liefert alle Lebenszeichen')
    ok(z['zustand']['fehler24'] >= 1, f'neue Zeilen im Fehlerprotokoll gezählt ({z["zustand"]["fehler24"]})')
    ok(not roh(p, {'key': 'x' * 24, 'cmd': 'systemzustand'})['ok'], 'Systemzustand ohne Schlüssel abgelehnt')
    r = roh(p, {'key': KEY, 'cmd': 'lebenszeichen', 'rechner': 'KAI<img src=x>-PC', 'ergebnis': {'ok': True, 'belege': 103, 'abgelegt': 1, 'fehler': 0, 'abweichungen': 0, 'sicherung': '2026-12-19', 'skript': '2', 'warnung': '<b>x</b>'}})
    w = json.loads(props(p).get('lauf:win:KAIimgsrcx-PC', 'null') or 'null')
    ok(r['ok'] and w and w['belege'] == 103 and '<' not in w['warnung'], 'Windows-Lebenszeichen gespeichert, Rechnername und Text bereinigt')
    for i in range(12):
        roh(p, {'key': KEY, 'cmd': 'lebenszeichen', 'rechner': f'PC{i}', 'ergebnis': {'ok': True}})
    n = len([k for k in props(p) if k.startswith('lauf:win:')])
    ok(n == 10, f'höchstens 10 Windows-Rechner ({n})')
    ok(not roh(p, {'key': 'y' * 24, 'cmd': 'lebenszeichen', 'rechner': 'FREMD', 'ergebnis': {'ok': True}})['ok'] and 'lauf:win:FREMD' not in props(p), 'Lebenszeichen ohne Schlüssel abgelehnt')
    ctx.close()


def b5(browser, base):
    print('B5. Fehlversuche im echten Stundenfenster, Warnmails (M-A10)')
    ctx, p = neue_seite(browser, base)
    falsch = 'F' * 24
    mails = lambda: p.evaluate('() => GsAttrappe.ST.mails.filter(m => /falschem Schlüssel/.test(m.betreff)).map(m => m.text)')
    for i in range(24):
        roh(p, {'key': falsch, 'cmd': 'eingang', 'rechner': 'KAI-PC-NEU'})
    ok(len(mails()) == 0, '24 Fehlversuche: noch keine Warnung')
    roh(p, {'key': falsch, 'cmd': 'eingang', 'rechner': 'KAI-PC-NEU'})
    m = mails()
    ok(len(m) == 1, 'Schwelle (25 in einer Stunde) → erste Warnung sofort')
    t = m[0] if m else ''
    ok('eingang (25)' in t and 'KAI-PC-NEU (25)' in t and 'nicht geprüft' in t and 'Zeitraum:' in t and 'Einrichten.cmd' in t, 'Warnung nennt Befehl, angegebene Quelle (nicht geprüft), Anzahl, Zeitraum, Abhilfe')
    ok(falsch not in t and KEY not in t and 'script.google.com' not in t, 'kein Schlüssel, kein Verbindungslink in der Warnung')
    for i in range(20):
        roh(p, {'key': falsch, 'cmd': 'eingang', 'rechner': 'KAI-PC-NEU'})
    ok(len(mails()) == 1, 'gleichartige Wiederholungen gebündelt (keine weitere Mail)')
    roh(p, {'key': falsch, 'cmd': 'put', 'rechner': 'KAI-PC-NEU'})
    ok(len(mails()) == 2 and 'neuer Befehl: put' in mails()[-1], 'neuer Befehl wird nicht unterdrückt')
    roh(p, {'key': falsch, 'cmd': 'eingang', 'rechner': 'SURFACE8PRO-HUM'})
    ok(len(mails()) == 3 and 'neue Quelle' in mails()[-1], 'neue (angegebene) Quelle wird nicht unterdrückt')
    for i in range(60):
        roh(p, {'key': falsch, 'cmd': 'eingang', 'rechner': 'KAI-PC-NEU'})
    ok(len(mails()) == 4 and 'deutlicher Anstieg' in mails()[-1], 'deutlicher Anstieg (Verdopplung) wird gemeldet')
    for c in ['a1', 'a2', 'a3', 'a4']:
        roh(p, {'key': falsch, 'cmd': c})
    ok(len(mails()) == 5 and 'letzte Warnmail für heute' in mails()[-1], 'höchstens 5 Warnmails je Tag, die letzte sagt es')
    z = roh(p, {'key': KEY, 'cmd': 'systemzustand'})['zustand']['fehlversuche']
    ok(z['stunde'] >= 100 and z['erster'] and z['letzter'], f'Systemzustand zeigt Fehlversuche der letzten Stunde ({z["stunde"]})')
    # echtes Stundenfenster: alle Zeitstempel 2 Std. alt → zählen nicht mehr
    p.evaluate('''() => { const c = GsAttrappe.ST.cache, l = JSON.parse(c['fehl:zeiten']); c['fehl:zeiten'] = JSON.stringify(l.map(z => [z[0] - 2 * 3600000, z[1], z[2]])); }''')
    ok(roh(p, {'key': KEY, 'cmd': 'systemzustand'})['zustand']['fehlversuche']['stunde'] == 0, 'nach 2 Std. ohne Fehlversuch: Zähler 0 (echtes Stundenfenster)')
    roh(p, {'key': falsch, 'cmd': 'eingang'})
    ok(roh(p, {'key': KEY, 'cmd': 'systemzustand'})['zustand']['fehlversuche']['stunde'] == 1, 'neuer Fehlversuch zählt neu ab 1 (alter Zähler verlängerte sich bisher endlos)')
    fp = p.evaluate('''() => { const d = Object.values(GsAttrappe.ST.dateien).find(x => x.name === 'Fehlerprotokoll.txt'); return d ? new TextDecoder().decode(d.bytes) : ''; }''')
    ok('Rechner angegeben: KAI-PC-NEU' in fp and falsch not in fp, 'Fehlerprotokoll mit angegebenem Rechner, ohne Schlüssel')
    ctx.close()


def b6(browser, base):
    print('B6. Bewertung Systemzustand in der App (M-A05)')
    ctx, p = neue_seite(browser, base, server=False)
    B = '''([z, g, minuten]) => { const j = Date.now(), iso = m => new Date(j - m * 60000).toISOString();
      const fix = o => { if (o && typeof o === 'object') for (const k in o) { if (k === 'zeit' && typeof o[k] === 'number') o[k] = iso(o[k]); else fix(o[k]); } return o; };
      return systemBewerten(fix(z), g, j); }'''
    gut = {'lauf': {'sammeln': {'zeit': 10, 'ok': True, 'dauer': 2000}, 'taeglich': {'zeit': 600, 'ok': True}, 'sicherung': {'zeit': 600, 'ok': True, 'ordner': 'Tag x', 'schreibsperre': True}, 'aufraeumen': {'zeit': 600, 'ok': True, 'sperren': 0}},
           'windows': {'KAI-PC-NEU': {'zeit': 5, 'ok': True, 'belege': 103}, 'SURFACE8PRO-HUM': {'zeit': 3000, 'ok': True}}, 'fehler24': 0, 'fehlversuche': {'stunde': 0}}
    r = p.evaluate(B, [gut, [], 0])
    am = {z['key']: z['ampel'] for z in r['zeilen']}
    ok(r['gesamt'] == 'gruen' and am['windows'] == 'gruen' and am['win:SURFACE8PRO-HUM'] == 'grau', f'alles frisch → grün; veralteter Laptop nur als Detail grau ({r["gesamt"]})')
    def mit(pfad, wert):
        z = json.loads(json.dumps(gut)); o = z
        for k in pfad[:-1]:
            o = o[k]
        o[pfad[-1]] = wert
        return p.evaluate(B, [z, [], 0])
    r = mit(['lauf', 'sammeln', 'zeit'], 60)
    ok(r['gesamt'] == 'gelb' and r['zeilen'][0]['ampel'] == 'gelb', 'Einsammeln 60 Min. alt → gelb (verspätet)')
    r = mit(['lauf', 'sammeln', 'zeit'], 180)
    ok(r['gesamt'] == 'rot' and 'gestört' in r['zeilen'][0]['text'], 'Einsammeln 3 Std. alt → rot (gestört)')
    r = mit(['lauf', 'sammeln'], {'zeit': 5, 'ok': False, 'fehler': 'x'})
    ok(r['gesamt'] == 'rot', 'Einsammeln mit Fehler → rot')
    z = json.loads(json.dumps(gut)); del z['lauf']['taeglich']
    r = p.evaluate(B, [z, [], 0])
    ok(r['gesamt'] == 'grau' and r['zeilen'][1]['text'].startswith('unbekannt'), 'fehlendes Lebenszeichen → grau „unbekannt“, nie grün')
    r = mit(['lauf', 'sammeln', 'zeit'], 'kein Datum')
    ok(r['zeilen'][0]['ampel'] == 'grau', 'unlesbares Lebenszeichen → grau')
    r = mit(['fehler24'], None)
    ok(r['gesamt'] == 'grau', 'Fehlerprotokoll nicht lesbar → grau')
    r = mit(['windows'], {})
    ok({z['key']: z['ampel'] for z in r['zeilen']}['windows'] == 'grau', 'kein Windows-Rechner meldet sich → Wächter grau')
    r = mit(['windows'], {'KAI-PC-NEU': {'zeit': 120, 'ok': True}})
    ok({z['key']: z['ampel'] for z in r['zeilen']}['windows'] == 'gelb', 'alle Rechner > 45 Min. still → gelb (vermutlich aus)')
    r = p.evaluate(B, [gut, [{'rechner': 'KAI-PC-NEU', 'text': 'GESTOPPT seit 19.12.2026 08:00'}], 0])
    zz = {z['key']: z for z in r['zeilen']}
    ok(r['gesamt'] == 'rot' and zz['win:KAI-PC-NEU']['ampel'] == 'rot' and 'Einrichten.cmd' in zz['win:KAI-PC-NEU']['text'], 'gestoppter Rechner → rot mit Abhilfe, auch wenn sein letztes Lebenszeichen frisch ist')
    r = mit(['windows', 'KAI-PC-NEU', 'abweichungen'], 2)
    ok({z['key']: z['ampel'] for z in r['zeilen']}['windows'] == 'gelb', 'Abweichungen Drive ↔ OneDrive → gelb')
    r = mit(['fehlversuche'], {'stunde': 30, 'erster': '2026-12-19T10:00:00Z', 'letzter': '2026-12-19T10:30:00Z'})
    ok(r['gesamt'] == 'rot', '≥ 25 Fehlversuche in der Stunde → rot')
    r = mit(['lauf', 'sicherung', 'abweichungen'], 1)
    ok(r['gesamt'] == 'rot', 'Manifest-Abweichung → rot')
    ok(not p.errors, 'keine Skriptfehler')
    ctx.close()


def b7(browser, base):
    print('B7. Systemzustand in der App (M-A05, M-A10)')
    ctx, p = neue_seite(browser, base)
    p.evaluate(ONEDRIVE)
    p.evaluate('GsAttrappe.sammelnLauf()')
    p.evaluate('GsAttrappe.taeglich()')
    roh(p, {'key': KEY, 'cmd': 'lebenszeichen', 'rechner': 'KAI-PC-NEU', 'ergebnis': {'ok': True, 'belege': 5, 'skript': '2'}})
    p.evaluate('''async () => { const d = await FS.handle.getDirectoryHandle('Automatik', { create: true }); const f = await d.getFileHandle('GESTOPPT SURFACE8PRO-HUM.txt', { create: true }); const w = await f.createWritable(); await w.write('GESTOPPT seit 19.12.2026 08:00 <img src=x onerror=window.__xss=1>\\r\\nAbhilfe: Einrichten.cmd'); await w.close(); }''')
    p.evaluate('() => { SYS.zeit = 0; location.hash = "#/uebersicht"; }')
    p.wait_for_selector('[data-sysbanner]', timeout=15000)
    b = p.inner_text('[data-sysbanner]')
    ok('gestoppt auf SURFACE8PRO-HUM' in b and 'Einrichten.cmd' in b, f'Übersicht: Hinweis „Windows-Automatik gestoppt“ ({b[:90]})')
    p.evaluate('() => { location.hash = "#/einstellungen"; }')
    p.wait_for_selector('#systembox tr[data-sys]', timeout=15000)
    zeilen = p.evaluate('() => [...document.querySelectorAll("#systembox tr[data-sys]")].map(t => [t.dataset.sys, t.dataset.ampel])')
    am = dict(zeilen)
    ok(am.get('sammeln') == 'gruen' and am.get('taeglich') == 'gruen' and am.get('sicherung') == 'gruen' and am.get('win:KAI-PC-NEU') == 'gruen' and am.get('win:SURFACE8PRO-HUM') == 'rot', f'Einstellungen › Systemzustand: Routinen grün, gestoppter Rechner rot ({am})')
    ok(p.evaluate('() => !!window.__xss') is False and p.evaluate('() => !document.querySelector("#systembox img")'), 'eingeschleuster Text aus der GESTOPPT-Datei wird nicht ausgeführt')
    ok('DATEV-Freitags-Automatik: aus' in p.inner_text('#systembox'), 'DATEV-Freitags-Automatik als „aus“ angezeigt')
    p.click('[data-act="system-sicherung"]')
    p.wait_for_selector('[data-sys-pruefung]', timeout=15000)
    ok('Tagessicherung(en) geprüft' in p.inner_text('[data-sys-pruefung]'), 'Knopf „Tagessicherungen prüfen“ zeigt das Ergebnis')
    # Stopp aufgehoben (Datei weg) → kein Hinweis mehr
    p.evaluate('''async () => { const d = await FS.handle.getDirectoryHandle('Automatik'); await d.removeEntry('GESTOPPT SURFACE8PRO-HUM.txt'); SYS.zeit = 0; location.hash = '#/uebersicht'; }''')
    p.wait_for_timeout(1500)
    ok(not p.query_selector('[data-sysbanner]'), 'nach Aufheben des Stopps kein Hinweis mehr')
    ok(not p.errors, 'keine Skriptfehler ' + ' | '.join(p.errors[:2]))
    ctx.close()


def b8(browser, base):
    print('B8. OneDrive-Tagessicherungen der App aufräumen (M-A07)')
    ctx, p = neue_seite(browser, base, server=False)
    p.evaluate(ONEDRIVE)
    namen = p.evaluate('''async () => { const d = await FS.handle.getDirectoryHandle('Sicherungen', { create: true }), schreib = async (n, t) => { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); };
      for (let i = 0; i < 40; i++) { const x = new Date(2026, 9, 1 + i), t = x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); await schreib('kuhtiq-daten-' + t + '.json', '{"belege":[]}'); }
      await schreib('andere-datei.json', '{}'); await schreib('kuhtiq-daten-kopie.json', '{}');
      await kvSet('lastBackup', ''); await kvSet('sicherungAufgeraeumt', ''); await save();
      const l = []; for await (const [n] of d.entries()) l.push(n); return l.sort(); }''')
    heute = p.evaluate(HEUTE)
    tage = [n[13:23] for n in namen if n.startswith('kuhtiq-daten-2')]
    ok(len(tage) == 31 and heute in tage and '2026-10-01' in tage and '2026-10-11' not in tage and '2026-10-12' in tage, f'30 neueste + erste des Monats bleiben ({len(tage)})')
    ok('andere-datei.json' in namen and 'kuhtiq-daten-kopie.json' in namen, 'fremde Dateien bleiben unberührt')
    # ohne lesbare heutige Sicherung wird nichts gelöscht
    n = p.evaluate('''async (t) => { const d = await FS.handle.getDirectoryHandle('Sicherungen'); await d.removeEntry('kuhtiq-daten-' + t + '.json'); const w = await (await d.getFileHandle('kuhtiq-daten-2026-09-01.json', { create: true })).createWritable(); await w.write('{}'); await w.close();
      for (let i = 0; i < 3; i++) { const w2 = await (await d.getFileHandle('kuhtiq-daten-2026-08-0' + (i + 2) + '.json', { create: true })).createWritable(); await w2.write('{}'); await w2.close(); }
      return await sicherungenAufraeumen(t); }''', heute)
    ok(n == 0, 'heutige Sicherung fehlt → nichts gelöscht')
    ok(not p.errors, 'keine Skriptfehler')
    ctx.close()


def b9(browser, base):
    print('B9. Alter Server v23 – App bleibt bedienbar')
    ctx = browser.new_context(service_workers='block', bypass_csp=True)
    ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")
    p = ctx.new_page(); p.errors = []
    p.on('pageerror', lambda e: p.errors.append(str(e)))
    p.route('https://accounts.google.com/**', lambda r: r.abort())
    p.goto(base + 'index.html')
    p.wait_for_function('typeof DB !== "undefined" && DB.data')
    p.add_script_tag(path=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gs_attrappe.js'))
    p.evaluate('''async (k) => { const c = (await (await fetch('server/server.gs')).text()).replace('const VERSION = 24;', 'const VERSION = 23;'); GsAttrappe.starten(c, k);
      SRV = { url: 'https://script.google.com/macros/s/TEST/exec', key: k }; await kvSet('server', SRV); SV.version = null; location.hash = '#/einstellungen'; }''', KEY)
    p.wait_for_selector('#systembox tr[data-sys]', timeout=15000)
    ok('Server-Update v24' in p.inner_text('#systembox'), 'Einstellungen: „Braucht das Server-Update v24“')
    p.evaluate('() => { SYS.zeit = 0; location.hash = "#/uebersicht"; }')
    p.wait_for_timeout(1200)
    ok(not p.query_selector('[data-sysbanner]') and not p.errors, 'Übersicht ohne Fehlalarm, keine Skriptfehler')
    ctx.close()


def b10(browser, base):
    print('B10. Windows-Automatik 2 – statische Prüfung (M-A04/05/07/08/10)')
    A = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'automatik')
    lies = lambda n: open(os.path.join(A, n), encoding='utf-8-sig').read()
    o, e, w = lies('onedrive-ablage.ps1'), lies('einrichten.ps1'), lies('wieder-starten.ps1')
    ok("$SchluesselFehlerMax = 3" in o and "-match '^Falscher Schl'" in o and "-notlike 'SCHLUESSELFEHLER*') { throw }" in o, 'Stopp nur nach 3 Antworten „Falscher Schlüssel“; andere Fehler zählen nicht')
    ok("if (Test-Path -LiteralPath $FehlDat) { Remove-Item -LiteralPath $FehlDat }" in o, 'erfolgreiche Antwort setzt den Zähler zurück')
    ok('$st = JsonLesen $StoppDat' in o and 'StoppAnzeigen $seit' in o and o.index('$st = JsonLesen $StoppDat') < o.index('$script:V = Verbindung'), 'gestoppt: Server wird nicht mehr gefragt, Stopp-Datei wird bei jedem Lauf wiederhergestellt')
    ok(all(x in o for x in ['GESTOPPT', 'Letzter Lauf', 'Meldung ', 'Log (']), 'Stopp sichtbar: Datei, „Letzter Lauf“, Windows-Meldung, Protokoll')
    for n, t in (('einrichten.ps1', e), ('wieder-starten.ps1', w)):
        ok(t.index('Remove-Item') > t.index("if (-not $r.ok)"), f'{n}: Stopp wird erst nach erfolgreichem Verbindungstest aufgehoben')
    ok('function Sicher' in o and "Add-Content -LiteralPath $Log -Value $z" in o and '(Sicher $t)' in o, 'Protokoll/Meldungen laufen durch „Sicher“ (Links und lange Kennungen geschwärzt)')
    ok('Log ($key' not in o + e + w and 'Write-Host $key' not in e + w and 'Write-Host $link' not in e, 'Schlüssel/Link werden nie ausgegeben')
    ok("'SendToRecycleBin'" in o and 'Remove-Item -LiteralPath $ziel' not in o, 'Aufräumen alter Sicherungen nur in den Papierkorb')
    ok("rechner = $Rechner" in o and "rechner = $Rechner" in e and "rechner = $Rechner" in w, 'Rechnername wird mitgesendet (Server wertet ihn nur als „angegeben“)')
    ok(os.path.exists(os.path.join(A, 'Wieder starten.cmd')) and 'wieder-starten.ps1' in lies('Wieder starten.cmd'), '„Wieder starten.cmd“ vorhanden')


def main():
    srv, base = server_starten()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for t in (b1, b2, b3, b4, b5, b6, b7, b8, b9, b10):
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
