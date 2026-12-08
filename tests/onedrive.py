"""Ab 1.30.1: OneDrive-Ablage der Eingangsbelege ist robust.
Nachgebildeter OneDrive-Ordner im Browser: ein Beleg scheitert absichtlich – die anderen werden trotzdem abgelegt,
umbenannte Belege werden unter dem neuen Namen abgelegt (alter Name gelöscht), der Hinweis im Eingang zeigt den Rest,
„Jetzt in OneDrive ablegen“ holt ihn nach, und nach „Ordner verbinden“ läuft die Ablage sofort."""
import os
import sys
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from regression import server_starten  # noqa: E402
from sicherheit import attrappe, KEY  # noqa: E402

FEHLER = []


def ok(bed, text):
    print(('  ok   ' if bed else '  FEHLER ') + text)
    if not bed:
        FEHLER.append(text)


# Nachgebildeter Ordner (File System Access API): Dateien in window.__od (Pfad → Text)
ORDNER = r'''
window.__od = {}; window.__odKaputt = new Set();
function fakeDir(pfad) {
  return {
    name: pfad || 'KUHTIQ Belege Projekt', kind: 'directory',
    async getDirectoryHandle(n) { return fakeDir((pfad ? pfad + '/' : '') + n); },
    async getFileHandle(n, o) {
      const p = (pfad ? pfad + '/' : '') + n;
      if (!(p in window.__od) && !(o && o.create)) throw new DOMException('nicht da', 'NotFoundError');
      return { kind: 'file', name: n, async createWritable() {
        if (window.__odKaputt.has(n)) throw new DOMException('gesperrt', 'NoModificationAllowedError');
        let buf = ''; return { async write(b) { buf = typeof b === 'string' ? b : await b.text(); }, async close() { window.__od[p] = buf; } }; } };
    },
    async removeEntry(n) { delete window.__od[(pfad ? pfad + '/' : '') + n]; },
    async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; },
  };
}
'''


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
        page.goto(base + 'index.html#/eingang')
        page.wait_for_function('typeof DB !== "undefined" && DB.data && typeof oneDriveSpiegeln === "function"')
        page.wait_for_function('EIN.liste && !EIN.laden')
        page.wait_for_timeout(500)
        page.evaluate(ORDNER)

        print('O1. Ein Beleg scheitert – die anderen werden trotzdem abgelegt')
        r = page.evaluate('''async () => {
          FS.supported = true; FS.handle = fakeDir(''); FS.ok = true; await kvSet('odSpiegel', {});
          const e = (id, status, typ, dn, datum) => ({ id, status, typ, dateiname: dn, datum, art: 'rechnung', lieferant: 'Test' });
          EIN.liste = [
            e('a1', 'hochgeladen', 'Betriebsausgaben', 'Betriebsausgaben 001 A 10,00 EUR.pdf', '2026-12-01'),
            e('a2', 'hochgeladen', 'Betriebsausgaben', 'Betriebsausgaben 002 KAPUTT 5,00 EUR.pdf', '2026-12-02'),
            e('a3', 'hochgeladen', 'Betriebsausgaben', 'Betriebsausgaben 016 Openai 20,00 USD.pdf', '2026-12-07'),
            e('a4', 'neu', '', 'x.pdf', '2026-12-07'),
          ];
          EIN_DATEIEN.clear();
          for (const x of EIN.liste) EIN_DATEIEN.set(x.id, Promise.resolve({ b64: btoa('PDF ' + x.id), typ: 'application/pdf' }));
          window.__odKaputt.add('Betriebsausgaben 002 KAPUTT 5,00 EUR.pdf');
          await oneDriveSpiegeln();
          return { dateien: Object.keys(window.__od).sort(), stand: { offen: OD_STAND.offen, fehler: OD_STAND.fehler.map(f => f.name) }, lauf: ODLAUF };
        }''')
        q = 'Eingangsbelege/3 Hochgeladen/2026/Q4/Betriebsausgaben/'
        ok(q + 'Betriebsausgaben 001 A 10,00 EUR.pdf' in r['dateien'], 'Beleg vor dem kaputten abgelegt')
        ok(q + 'Betriebsausgaben 016 Openai 20,00 USD.pdf' in r['dateien'], 'Beleg NACH dem kaputten trotzdem abgelegt')
        ok(not any('KAPUTT' in d for d in r['dateien']), 'kaputter Beleg nicht abgelegt')
        ok(r['stand']['offen'] == 1 and r['stand']['fehler'] == ['Betriebsausgaben 002 KAPUTT 5,00 EUR.pdf'], 'Stand: 1 offen, Fehler benannt')
        ok(r['lauf'] == 0, 'Lauf-Sperre wieder frei')

        print('O2. Hinweis im Eingang + „Jetzt in OneDrive ablegen“')
        page.evaluate("() => { EINF = 'hochgeladen'; route(); }")
        page.wait_for_timeout(200)
        txt = page.evaluate("() => document.querySelector('main, #app').textContent")
        ok('noch nicht im OneDrive-Ordner' in txt and 'KAPUTT' in txt, 'Hinweis mit Anzahl und Dateiname sichtbar')
        page.evaluate("() => window.__odKaputt.clear()")
        page.evaluate("() => document.querySelector('[data-act=\"od-spiegeln\"]').click()")
        page.wait_for_function("() => OD_STAND.offen === 0 && !ODLAUF", timeout=10000)
        r = page.evaluate("() => ({ d: Object.keys(window.__od), t: document.querySelector('main, #app').textContent })")
        ok(any('KAPUTT' in d for d in r['d']), 'nach dem Knopf abgelegt')
        ok('noch nicht im OneDrive-Ordner' not in r['t'], 'Hinweis wieder weg')

        print('O3. Umbenannter Beleg (neuer Betrag): neuer Name abgelegt, alter gelöscht')
        r = page.evaluate('''async () => {
          EIN.liste[0] = { ...EIN.liste[0], dateiname: 'Betriebsausgaben 001 A 12,50 EUR.pdf' };
          await oneDriveSpiegeln();
          return Object.keys(window.__od).filter(d => d.includes('001 A'));
        }''')
        ok(r == ['Eingangsbelege/3 Hochgeladen/2026/Q4/Betriebsausgaben/Betriebsausgaben 001 A 12,50 EUR.pdf'], 'nur noch neuer Name')

        print('O4. Hängengebliebener Lauf blockiert nicht dauerhaft')
        r = page.evaluate('''async () => {
          EIN.liste.push({ id: 'a5', status: 'hochgeladen', typ: 'Kasse', dateiname: 'Kasse 009 B 1,00 EUR.pdf', datum: '2026-12-08', art: 'rechnung' });
          EIN_DATEIEN.set('a5', Promise.resolve({ b64: btoa('PDF a5'), typ: 'application/pdf' }));
          ODLAUF = Date.now() - 10 * 60000; await oneDriveSpiegeln();
          return Object.keys(window.__od).some(d => d.endsWith('Kasse 009 B 1,00 EUR.pdf'));
        }''')
        ok(r, 'alte Sperre (10 Min.) übergangen, Beleg abgelegt')

        print('O5. Nach „Ordner verbinden“ läuft die Ablage sofort')
        r = page.evaluate('''async () => {
          EIN.liste.push({ id: 'a6', status: 'hochgeladen', typ: 'Kasse', dateiname: 'Kasse 010 C 2,00 EUR.pdf', datum: '2026-12-08', art: 'rechnung' });
          EIN_DATEIEN.set('a6', Promise.resolve({ b64: btoa('PDF a6'), typ: 'application/pdf' }));
          FS.ok = false; await folderConnect(false);
          for (let i = 0; i < 40 && !Object.keys(window.__od).some(d => d.endsWith('Kasse 010 C 2,00 EUR.pdf')); i++) await new Promise(r => setTimeout(r, 100));
          return Object.keys(window.__od).some(d => d.endsWith('Kasse 010 C 2,00 EUR.pdf'));
        }''')
        ok(r, 'Beleg nach dem Verbinden abgelegt')
        ok(not fehler, 'keine Skriptfehler ' + '; '.join(fehler[:3]))
        browser.close()
    srv.shutdown()
    print('\n  Alle OneDrive-Prüfungen bestanden' if not FEHLER else f'\n  {len(FEHLER)} FEHLER')
    return FEHLER


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
