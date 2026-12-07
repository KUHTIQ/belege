// Prüft betragRaten() aus server/server.gs mit typischen Rechnungstexten (wie Google-Texterkennung sie liefert).
const fs = require('fs'), path = require('path');
const code = fs.readFileSync(path.join(__dirname, '..', 'server', 'server.gs'), 'utf8');
const stueck = n => { const a = code.indexOf('function ' + n + '('); let i = code.indexOf('{', a), t = 0; for (; i < code.length; i++) { if (code[i] === '{') t++; else if (code[i] === '}' && --t === 0) break; } return code.slice(a, i + 1); };
const betragRaten = new Function(stueck('zahlLesen') + '\n' + stueck('betragRaten') + '\nreturn betragRaten;')();
const F = [
  ['Summe netto 100,00 €\nMwSt 19% 19,00 €\nGesamtbetrag inkl. MwSt 119,00 €', 119],
  ['Rechnungsbetrag\n\n1.234,56 EUR', 1234.56],
  ['Pos 1 Betrag 10,00\nPos 2 Betrag 20,00\nSumme 30,00', 30],
  ['Nettobetrag 50,00\nUSt 19 % 9,50\nBruttobetrag 59,50', 59.5],
  ['Total: $1,299.00', 1299],
  ['Subtotal 10.00 USD\nTax 1.00 USD\nTotal 11.00 USD', 11],
  ['Gesamt (brutto) 23,80 €', 23.8],
  ['Zwischensumme 20,00\nVersandkosten 3,80\nGesamtsumme 23,80', 23.8],
  ['Gesamtbetrag zzgl. MwSt 100,00\nGesamtbetrag 119,00', 119],
  ['Zu zahlender Betrag: 49,90 €', 49.9],
  ['Summe 19% MwSt 3,80\nGesamt 23,80', 23.8],
  ['Gutschrift Gesamtbetrag -12,50 €', -12.5],
  ['Amount due €13.60', 13.6],
  ['Total\nEUR 13,60', 13.6],
  ['Rechnungsbetrag 415,31 €  IBAN DE12', 415.31],
  ['Betrag 1 Stk 5,00\nGesamtbetrag 5,95', 5.95],
  ['Gesamtbetrag brutto   2.380,00 EUR\nDer Rechnungsbetrag ist bis zum 01.12.2026 fällig.', 2380],
  ['Total gross   36,000.00 EUR\nDer Rechnungsbetrag ist bis zum 23.11.2026 fällig.', 36000],
  ['Zahlungsbetrag\n181,28 €\n34,44 €\n215,72 €', 215.72],
  ['Zahlungsbetrag\n16,30 €\n3,10 €\n19,40 €\nVielen Dank', 19.4],
  ['Rechnungsbetrag\n100,00 €\n5,00 €\n50,00 €', 100],
  ['Keine Beträge hier', null],
];
let f = 0;
for (const [t, w] of F) { const r = betragRaten(t).betrag; if (r !== w) { f++; console.log('falsch:', JSON.stringify(t), '→', r, 'statt', w); } }
console.log(`${F.length - f} von ${F.length} richtig`);
process.exit(f ? 1 : 0);
