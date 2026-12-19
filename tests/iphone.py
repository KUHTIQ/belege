"""iPhone verbinden (ab 1.33.0): Verbindungslink im Browser statt in der App auf dem Home-Bildschirm.

Aufruf im Repo-Ordner:  python3 tests/iphone.py
I1  PC: Link verbindet wie bisher direkt.
I2  iPhone im Browser: Link verbindet NICHT still, Hinweis erscheint, Link nicht gespeichert und aus der Adresszeile entfernt.
I3  „Link kopieren“ legt den vollständigen Link in die Zwischenablage; „Trotzdem hier verbinden“ verbindet; „Verwerfen“ verwirft.
I4  iPhone als App vom Home-Bildschirm: Link verbindet direkt wie bisher.
I5  „Link aus Zwischenablage einfügen“: gültiger Link verbindet, anderer Text nicht.
I6  Verbunden: Hinweis „iPhone nicht scannen“ beim QR-Code; wartender Browser-Link wird nach dem Entsperren nicht still verbunden.
Kein echter Server: script.google.com wird im Browser nachgebildet (ping → ok, Konto @kuhtiq.de).
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from regression import server_starten, warten
from playwright.sync_api import sync_playwright

FEHLER = []
ZAHL = [0]
ID = 'C' * 40
KEY = 'k' * 24
IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'


def ok(bed, text):
    ZAHL[0] += 1
    print(('  ok   ' if bed else '  FEHLER ') + text)
    if not bed:
        FEHLER.append('iPhone: ' + text)


def server_nachbilden(route):
    try:
        cmd = json.loads(route.request.post_data or '{}').get('cmd')
    except Exception:
        cmd = None
    body = {'ok': True, 'version': 23, 'konto': 'admin@kuhtiq.de'} if cmd == 'ping' else {'ok': True}
    route.fulfill(status=200, content_type='application/json', body=json.dumps(body))


def seite(browser, base, iphone=False, app=False, hash_=''):
    opts = dict(service_workers='block', bypass_csp=True, permissions=['clipboard-read', 'clipboard-write'])
    if iphone:
        opts.update(user_agent=IPHONE_UA, viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    ctx = browser.new_context(**opts)
    ctx.add_init_script("try { sessionStorage.setItem('kuhtiq-offen', '9000000000000000'); } catch (e) {}")
    if app:
        ctx.add_init_script("Object.defineProperty(navigator, 'standalone', { get: () => true });")
    ctx.route('https://script.google.com/**', server_nachbilden)
    ctx.route('https://accounts.google.com/**', lambda r: r.abort())
    p = ctx.new_page()
    p.errors = []
    p.on('pageerror', lambda e: p.errors.append(str(e)))
    p.on('dialog', lambda d: d.accept())
    p.goto(base + 'index.html' + hash_)
    warten(p, 'typeof DB !== "undefined" && !!DB.data && !!KV_DIAG.start')
    p.wait_for_timeout(600)
    return ctx, p


def verbunden(p):
    return p.evaluate('''async () => { const s = await kvGet('server'); return !!(SRV && SRV.url && SRV.url.includes(%r) && s && s.key === %r); }''' % (ID, KEY))


def gespeichert_irgendwo(p):
    return p.evaluate('''async () => { const s = await kvGet('server'); let ls = ''; try { for (let i = 0; i < localStorage.length; i++) ls += localStorage.getItem(localStorage.key(i)) || ''; } catch (e) {} return !!s || ls.includes(%r); }''' % KEY)


def warte_verbunden(p, n=30):
    for _ in range(n):
        if verbunden(p):
            return True
        p.wait_for_timeout(100)
    return False


def main():
    srv, base = server_starten()
    link = '#verbinden=' + ID + '.' + KEY
    with sync_playwright() as pw:
        browser = pw.chromium.launch()

        print('I1. PC: Link verbindet direkt wie bisher')
        ctx, p = seite(browser, base, hash_=link)
        ok(warte_verbunden(p), 'PC verbunden')
        ok(p.locator('#vb-hinweis').count() == 0, 'kein Browser-Hinweis am PC')
        ctx.close()

        print('I2. iPhone im Browser: kein stilles Verbinden')
        ctx, p = seite(browser, base, iphone=True, hash_=link)
        ok(not verbunden(p) and not gespeichert_irgendwo(p), 'nicht verbunden, Link nirgends gespeichert')
        ok(p.locator('#vb-hinweis').is_visible(), 'Hinweis „im Browser geöffnet“ sichtbar')
        ok('verbinden' not in p.evaluate('location.hash'), 'Link aus der Adresszeile entfernt')
        p.evaluate('verbindenWeiter()'); p.wait_for_timeout(400)
        ok(not verbunden(p), 'verbindenWeiter (z. B. nach Entsperren) verbindet nicht still')

        print('I3. Knöpfe im Hinweis')
        p.click('[data-act="vb-kopieren"]'); p.wait_for_timeout(300)
        clip = p.evaluate('navigator.clipboard.readText()')
        ok(clip.endswith(link) and clip.startswith(base), 'Link kopieren: vollständiger Link in der Zwischenablage')
        ok(not verbunden(p), 'Kopieren verbindet nicht')
        p.click('[data-act="vb-hier"]')
        ok(warte_verbunden(p), 'Trotzdem hier verbinden → verbunden')
        ctx.close()
        ctx, p = seite(browser, base, iphone=True, hash_=link)
        p.click('[data-act="vb-verwerfen"]'); p.wait_for_timeout(400)
        ok(not verbunden(p) and p.locator('#vb-hinweis').count() == 0 and p.evaluate('VERBINDEN_WARTET') is None, 'Verwerfen: nicht verbunden, Hinweis weg, Link vergessen')
        ctx.close()

        print('I4. iPhone als App vom Home-Bildschirm')
        ctx, p = seite(browser, base, iphone=True, app=True, hash_=link)
        ok(warte_verbunden(p), 'App verbindet direkt')
        ok(p.locator('#vb-hinweis').count() == 0, 'kein Browser-Hinweis in der App')
        ctx.close()

        print('I5. Link aus Zwischenablage einfügen')
        ctx, p = seite(browser, base, iphone=True, app=True, hash_='#/einstellungen')
        p.evaluate("navigator.clipboard.writeText('irgendein Text')")
        p.click('[data-act="srv-einfuegen"]'); p.wait_for_timeout(500)
        ok(not verbunden(p), 'anderer Text in der Zwischenablage verbindet nicht')
        p.evaluate('(t) => navigator.clipboard.writeText(t)', base + 'index.html' + link)
        p.click('[data-act="srv-einfuegen"]')
        ok(warte_verbunden(p), 'gültiger Link aus der Zwischenablage → verbunden')

        print('I6. Verbunden: Hinweis beim QR-Code')
        p.evaluate("location.hash = '#/einstellungen'"); p.wait_for_timeout(400)
        ok(p.locator('.hinweis-ios').is_visible(), 'Hinweis „iPhone nicht scannen“ sichtbar')
        ok(not p.errors, 'keine Skriptfehler ' + '; '.join(p.errors[:2]))
        ctx.close()
        browser.close()
    srv.shutdown()
    print(f'{ZAHL[0]} Prüfungen, {len(FEHLER)} Fehler.')
    return FEHLER


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
