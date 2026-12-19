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
| `js/system.js` | Systemzustand (Lebenszeichen als Ampel, gestoppte Windows-Rechner, Manifest-Prüfung; ab 1.34.0, braucht Server v24; ab 1.34.1 Sicherung nur grün mit Nachweis „vollständig + geprüft“, ohne Schreibsperre gelb) |
| `automatik/` | Windows-Automatik (OneDrive-Ablage, Wächter, Sicherungskopie, Stopp bei falschem Schlüssel). Wird beim Veröffentlichen in den Projektordner `KUHTIQ Belege Projekt\Automatik` kopiert – nicht von der App geladen |
| `js/theme.js` | Wahl hell/dunkel vor dem ersten Zeichnen (ausgelagert wegen Content-Security-Policy) |
| `js/ausgang.js` | Ausgangsbelege, Kunden, Artikel, Einstellungen, Zahlungen, E-Mail, Übersicht |
| `js/ereignisse.js` | Eingabe- und Klick-Ereignisse |
| `js/start.js` | Installation und Start (immer zuletzt laden) |
| `pdf.js`, `vendor/jspdf.umd.min.js` | PDF im Briefpapier (jsPDF 2.5.2, MIT, lokal statt CDN) |
| `server/server.gs` | Google-Apps-Script-Server (Platzhalter `__KEY__`, der Schlüssel wird erst beim Einrichten eingesetzt) |
| `sw.js` | Offline-Cache |

Die `js/`-Dateien sind klassische Scripts (keine ES-Module) und teilen sich die globalen Namen. Reihenfolge wie in `index.html`. Neue fachliche Module: eigene Datei, eigene Route, eigener Datenbereich, Server-Befehle mit eigenem Präfix.

## Modulübersicht (Einstieg für gezielte Änderungen)
Erst hier den Funktionsbereich bestimmen, dann nur diese Dateien/Funktionen und ihre Tests laden.

| Bereich | Dateien · zentrale Funktionen | Schnittstellen / Abhängigkeiten | Tests | Spur |
|---|---|---|---|---|
| Datenmodell, Speicher, Nummern | `js/kern.js`: `defaultData`, `migrate`, `save`, `assignNumber`, `previewNumber`, `calc` | IndexedDB, OneDrive-Ordner (`writePath`/`readPath`), Abgleich | regression 3, abgleich30 | 2 |
| Ausgangsbelege (Angebot → Auftrag → Rechnung, Storno, Spende) | `js/ausgang.js` (Formulare, Listen, Einstellungen, `mailForm`), `js/ereignisse.js`: `finalize`, `storno`, `preview` | `pdf.js`, Nummern, Kunden | regression 3–4, paket_a A2 | 2 (reine Texte/Optik: 1) |
| PDF ausgestellter Belege | `pdf.js` (`KPDF.build`, Brieffuß `steuerAngabe`), `js/kern.js`: `ctx`, `einfrieren`, `pdfBlob`, `ausgestelltesPdf`, `storePdf`, `pdfAlle`, `pdfBestandPruefen` | eingefrorener Stand `b.ausgestellt`, Server `pdf`/`gibts`; Original wird nie überschrieben | regression 4, paket_a A2 | 2 |
| Versand per Mail | `js/ausgang.js`: `mailForm` (Server-Weg, Gmail-API, „In Gmail öffnen“) | Server `mail` (Tageslimit, Protokoll), `ausgestelltesPdf` | sicherheit, paket_a A2 | 2 |
| Abgleich Geräte | `js/abgleich.js`: `syncNow`, Verbindungslink/QR | Server `get`/`put`, Epoche, Testmodus-Sperre | regression 5, abgleich30, speicher | 2 |
| Eingangsbelege | `js/eingang.js`: `einLaden`, `einSpeichernHintergrund`, `srvGeduldig`, `oneDriveSpiegeln` | Server `eingang*`, `nachtrag`, Gmail-Ablage | korrektur (K1–K9), schnell, onedrive | 2 |
| Zu zahlen, SEPA | `js/zahlen.js` | `ibanOk`, Server `zahlungSetzen` | schnell, sicherheit | 2 |
| Kontoabgleich (CSV) | `js/kontoabgleich.js` | nur im Browser, `csvZelle` | sicherheit | 2 |
| DATEV, Wochenabschluss | `js/datev.js` | Server `datevSenden`, `datevEinstellungen`, `wochenabschluss` | sicherheit, paket_a A6 | 2 |
| Vorschau eingehender PDFs | `js/ansicht.js` (pdf.js lokal) | `sicherTyp` | regression 6 | 1 (Bedienung) / 2 (Bibliothek) |
| App-Sperre | `js/sperre.js` | IndexedDB „sperre“, WebAuthn | sperre | 2 |
| Start, Update | `js/start.js`, `sw.js` (`CACHE`, `FILES`) | Service Worker, `controllerchange` | regression 1–2 | 2 (Cache hochzählen allein: 1) |
| Darstellung | `styles.css` (Variablen oben), `js/theme.js`, `index.html` | CSP in `index.html` | regression 6 | 1 |
| Server | `server/server.gs`: `doPost` (Befehle), `sammeln`, `taeglich`, `mail`, `datevSenden` | Google Drive/Gmail; Einspielen nur durch Kai-Freigabe | korrektur, sicherheit, paket_a (über `gs_attrappe.js`) | 2 |
| Sicherung, Systemzustand, Aufräumen, Fehlversuche (ab v24) | `server/server.gs`: `tagesSicherungVoll`, `sicherungenPruefen`, `sicherungHolen`, `tagSicherungenAufraeumen`, `sperrenAufraeumen`, `laufMerken`, `systemzustand`, `winLebenszeichen`, `fehlversuch`; `js/system.js`; `js/kern.js`: `sicherungenAufraeumen`; `automatik/onedrive-ablage.ps1` | Eigenschaften `lauf:*`, `manifest:*`, `fehlwarn:*`; Drive „Sicherungen Server/Tag JJJJ-MM-TT“; OneDrive `Sicherungen\Server\…`, `Automatik\GESTOPPT <RECHNER>.txt` | paket_a2 (B1–B10) | 2 |

## Arbeitsregeln (verbindlich seit 15.12.2026)
- **Spur 1 – Schnellkorrektur:** nur Rechtschreibung, Beschriftung, Darstellung, Layout, kleine Bedienung ohne Wirkung auf Daten oder Geschäftslogik. Auftrag von Kai → gezielte Änderung → volle Regression → Version dokumentieren → nach Veröffentlichung live prüfen. Keine vorherige Gegenprüfung.
- **Spur 2 – Pakete:** alles mit Spalte „2“ oben, außerdem Pflichtangaben, Steuer, Abschluss/Storno, Löschen/Archiv, Sicherung, Automatik, Bibliotheken/CSP, Sicherheitstests. Eigener Zweig (z. B. `paket-a`), Tests, Gegenprüfung, Freigabe Kai. **Im Zweifel Spur 2.**
- GitHub Pages veröffentlicht nur `main`. Entwicklungszweige werden nie automatisch zusammengeführt.
- Sparsam arbeiten: nur betroffene Bereiche laden (Tabelle oben), Änderungen klein und lokal, während der Arbeit nur die passenden Einzeltests, volle Regression vor Veröffentlichung, 10 Läufe je Paket; Ergebnisse kompakt (bei Fehlern gezielt). Keine Gesamtanalysen ohne Anlass, unveränderte Teile nicht erneut prüfen.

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
