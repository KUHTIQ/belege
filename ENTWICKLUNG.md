# Entwicklung

Kein Framework, kein Build-Schritt. Die App sind einfache Dateien, die GitHub Pages direkt ausliefert.

## Aufbau
| Datei | Inhalt |
|---|---|
| `index.html`, `styles.css`, `manifest.webmanifest` | Oberfläche |
| `js/kern.js` | Hilfen, Datenmodell, Speicher, Rechnen, Kunden, Nummern, Belege, Router, Modal, Combo-Suche |
| `js/abgleich.js` | Abgleich zwischen Geräten über den eigenen Server |
| `js/eingang.js` | Eingangsbelege, Reiter „Belege“, OneDrive-Spiegel |
| `js/kontoabgleich.js` | Kontoabgleich (CSV bleibt im Browser) |
| `js/zahlen.js` | Zu zahlen, SEPA-Datei |
| `js/datev.js` | DATEV Upload Mail, Wochenabschluss (erst sichtbar, wenn der Server v13 meldet) |
| `js/theme.js` | Wahl hell/dunkel vor dem ersten Zeichnen (ausgelagert wegen Content-Security-Policy) |
| `js/ausgang.js` | Ausgangsbelege, Kunden, Artikel, Einstellungen, Zahlungen, E-Mail, Übersicht |
| `js/ereignisse.js` | Eingabe- und Klick-Ereignisse |
| `js/start.js` | Installation und Start (immer zuletzt laden) |
| `pdf.js`, `vendor/jspdf.umd.min.js` | PDF im Briefpapier (jsPDF 2.5.2, MIT, lokal statt CDN) |
| `server/server.gs` | Google-Apps-Script-Server (Platzhalter `__KEY__`, der Schlüssel wird erst beim Einrichten eingesetzt) |
| `sw.js` | Offline-Cache |

Die `js/`-Dateien sind klassische Scripts (keine ES-Module) und teilen sich die globalen Namen. Reihenfolge wie in `index.html`. Neue fachliche Module: eigene Datei, eigene Route, eigener Datenbereich, Server-Befehle mit eigenem Präfix.

## Bei jeder Änderung
1. `APPVERSION` in `js/kern.js` und `CACHE` in `sw.js` hochzählen; neue Dateien in `sw.js` › `FILES` eintragen.
2. `node --check` für geänderte Dateien.
3. `python3 tests/regression.py` (braucht `pip install playwright` und `python3 -m playwright install chromium`). Läuft auch `tests/korrektur.py` mit: echter Server-Code im Browser mit nachgebildeten Google-Diensten (`tests/gs_attrappe.js`), prüft alle Korrektur-Wege im Eingang. Außerdem `tests/sicherheit.py` (CSP, XSS mit eingeschleusten Texten in allen Reitern, Server-Grenzen, DATEV, Wochenabschluss, CSV/SEPA).
4. Server geändert → Server-Version in `ping` hochzählen; `server/server.gs` darf keine Backticks und kein `${` enthalten.

## Design
- Alle Farben sind CSS-Variablen oben in `styles.css` (keine festen Farbwerte in Regeln oder Scripts; Hinweisboxen über Klassen `banner err` / `banner warn`).
- `:root` = helles Design. `html[data-theme="dunkel"]` = dunkles Theme (Standard), Wahl unter Einstellungen › Darstellung.
- Status immer als Text; im dunklen Theme zusätzlich Icon (`--st-*-ic`). PDFs sind vom Theme unabhängig.

## Sicherheit
Öffentliches Repo: keine Schlüssel, Server-Adressen, Kundendaten, Beträge oder Kontodaten einchecken.
- Texte aus fremden Quellen (Mails, PDFs, CSV, Server-Antworten) kommen nur über `esc()` ins HTML – auch in Attributen. Nie `innerHTML` mit ungeprüften Daten.
- Content-Security-Policy in `index.html`: keine Inline-Scripte, keine Event-Attribute (`onclick=` …), Scripte nur von hier (und Google-Anmeldung). Neue externe Ziele müssen dort ausdrücklich eingetragen werden.
- Exporte: CSV-Zellen über `csvZelle()` (gegen Formel-Einschleusung), Vorschauen nur mit `sicherTyp()`, SEPA nur mit `ibanOk()`.
- Server: jeder Befehl erst nach Schlüsselprüfung; Pfade, Empfänger und Dateiarten werden geprüft; Mails haben Tageslimits und ein Protokoll.
