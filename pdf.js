/* PDF-Erzeugung im KUHTIQ-Briefpapier. Der Einkaufspreis wird hier nie verwendet. */
(function () {
  let LOGO = null;
  async function loadLogo() {
    if (LOGO) return LOGO;
    const b = await (await fetch('logo.jpg')).blob();
    LOGO = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    return LOGO;
  }
  const clean = t => String(t ?? '').replace(/−/g, '–').replace(/[‐‑]/g, '-').replace(/[^\x00-\xFF€–—„“”‚‘’•…™]/g, '');
  const money = n => (n < 0 ? '–' : '') + Math.abs(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const price = n => (n < 0 ? '–' : '') + Math.abs(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) + ' €';
  const qty = n => n.toLocaleString('de-DE', { maximumFractionDigits: 3 });
  const dde = iso => iso ? iso.split('-').reverse().join('.') : '';

  const TITEL = { angebot: 'Angebot', auftrag: 'Auftragsbestätigung', rechnung: 'Rechnung', storno: 'Stornorechnung', spende: 'Sachspende' };
  const NRLAB = { angebot: 'AN.-Nr.', auftrag: 'AB-Nr.', rechnung: 'Rg.-Nr.', storno: 'Rg.-Nr.', spende: 'SP-Nr.' };

  // Maße abgeleitet aus dem vorhandenen Briefpapier (A4, mm)
  const X_TXT = 25.5, X_TAB_L = 22.5, X_TAB_R = 192, X_POS = 24, X_ART = 34.6, X_MENGE = 111, X_EP = 151.5, X_GES = 190;
  const Y_MAX = 262;

  async function build(b, ctx) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const F = ctx.settings.firma, S = ctx.settings;
    const c = ctx.calc(b);
    const logo = await loadLogo();
    const nr = b.nummer || 'ENTWURF';
    const t = (s, x, y, o) => doc.text(clean(s), x, y, o);
    const font = (style, size, color) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(color ?? 0); };
    const uline = (x1, x2, y, w) => { doc.setLineWidth(w || 0.25); doc.setDrawColor(0); doc.line(x1, y, x2, y); };

    doc.setProperties({ title: `${TITEL[b.art]} ${nr}`, author: F.name, creator: 'KUHTIQ Operator' });

    // Pflichtangabe § 14 Abs. 4 Nr. 2 UStG: USt-IdNr. und/oder Steuernummer mit Wert, nie nur „Ust.“
    function steuerAngabe(F) {
      const id = String(F.ustid || '').trim(), st = String(F.steuernr || '').trim();
      return (id ? ' • USt-IdNr. ' + id : '') + (st ? ' • Steuernummer ' + st : '');
    }

    function letterhead() {
      doc.addImage(logo, 'JPEG', 41.5, 12, 127, 20);
      font('normal', 7.6, 70);
      const fl = [
        `${F.name}, ${F.strasse}, ${F.plzOrt} • Geschäftsführer: ${F.gf}`,
        `Registergericht: ${F.registergericht} • Handelsregister: ${F.hrb}`,
        `${F.bank}: IBAN ${F.iban}${F.bic ? ' • BIC ' + F.bic : ''}${steuerAngabe(F)}`
      ];
      fl.forEach((l, i) => t(l, 105, 281 + i * 3.9, { align: 'center' }));
      if (!b.nummer) {
        font('bold', 70, 225);
        t('ENTWURF', 40, 200, { angle: 35 });
      }
      font('normal', 10, 0);
    }

    function tableHead(y) {
      doc.setFillColor(232, 235, 238);
      doc.rect(X_TAB_L, y, X_TAB_R - X_TAB_L, 9, 'F');
      font('bold', 9.5);
      t('Pos.', X_POS, y + 5.8); t('Artikel / Leistung', X_ART, y + 5.8);
      t('Menge', X_MENGE, y + 5.8, { align: 'right' });
      t(b.art === 'spende' ? 'Einzelwert netto' : 'Einzelpreis netto', X_EP, y + 5.8, { align: 'right' });
      t(b.art === 'spende' ? 'Wert netto' : 'Gesamt netto', X_GES, y + 5.8, { align: 'right' });
      font('normal', 9.5);
      return y + 14;
    }

    function newPage() { doc.addPage(); letterhead(); return 45; }

    // ---------- Seite 1 ----------
    letterhead();
    // Absenderzeile
    font('normal', 7, 0);
    const abs = `${F.name}, ${F.strasse}, ${F.plzOrt}`;
    t(abs, X_TXT, 44.3); uline(X_TXT, X_TXT + doc.getTextWidth(clean(abs)), 45, 0.15);
    // Empfänger
    font('normal', 10);
    const addr = ctx.addressLines(b);
    addr.forEach((l, i) => t(l, X_TXT, 51.5 + i * 4.4));
    // Infobox
    const info = [['Datum', dde(b.datum)], [NRLAB[b.art], b.nummer ? ctx.shortNr(b) : 'Entwurf']];
    if (b.art === 'rechnung') info.push(['Leistungsdatum', b.leistungsdatumText || dde(b.leistungsdatum || b.datum)]);
    if (b.art === 'angebot' && b.gueltigBis) info.push(['Gültig bis', dde(b.gueltigBis)]);
    const kd = ctx.kunde(b); if (kd && kd.kundennr) info.push(['Kunden-Nr.', kd.kundennr]);
    const bh = 4 + info.length * 6.4;
    doc.setDrawColor(0); doc.setLineWidth(0.3); doc.rect(139, 47.6, 48.5, bh);
    font('normal', 9.2);
    info.forEach((r, i) => t(`${r[0]}: ${r[1]}`, 141.8, 53.2 + i * 6.4));

    // Titel
    let y = Math.max(81, 47.6 + bh + 14, 51.5 + addr.length * 4.4 + 18);
    font('bold', 14);
    const titel = `${TITEL[b.art]} Nr. ${nr}`;
    t(titel, X_TXT, y); uline(X_TXT, X_TXT + doc.getTextWidth(clean(titel)), y + 1.2, 0.45);
    y += 6;
    if (b.einleitung) {
      font('normal', 9.5);
      const ls = doc.splitTextToSize(clean(b.einleitung), X_TAB_R - X_TXT);
      y += 3; ls.forEach(l => { t(l, X_TXT, y); y += 4.4; });
    }
    y = tableHead(y + 3);

    // Positionen
    b.positionen.forEach((p, i) => {
      const L = c.lines[i];
      font('normal', 9.5);
      const name = doc.splitTextToSize(clean(p.name || ''), X_MENGE - 22 - X_ART);
      doc.setFontSize(8.5);
      const desc = p.beschreibung ? doc.splitTextToSize(clean(p.beschreibung), X_MENGE - 22 - X_ART) : [];
      const need = name.length * 4.3 + desc.length * 3.8 + (L.rab ? 6 : 0) + 3;
      if (y + need > Y_MAX) { y = tableHead(newPage()); }
      font('normal', 9.5);
      t(String(i + 1).padStart(2, '0'), X_POS, y);
      name.forEach((l, k) => t(l, X_ART, y + k * 4.3));
      const m = ctx.num(p.menge);
      t(qty(m) + (p.einheit && !/^(stk\.?|stück|pauschal|psch\.?)$/i.test(p.einheit) ? ' ' + p.einheit : ''), X_MENGE, y, { align: 'right' });
      t(price(ctx.num(p.preis)), X_EP, y, { align: 'right' });
      t(money(L.brutto), X_GES, y, { align: 'right' });
      let yy = y + name.length * 4.3;
      if (desc.length) { font('normal', 8.5, 90); desc.forEach(l => { t(l, X_ART, yy - 0.5); yy += 3.8; }); font('normal', 9.5); }
      if (L.rab) {
        yy += 1.5;
        t(`${S.texte.rabattBezeichnung || 'Rabatt'} ${qty(ctx.num(p.rabatt))} %`, X_ART, yy);
        t(money(-L.rab), X_GES, yy, { align: 'right' });
        yy += 4.5;
      }
      if (ctx.num(p.steuer) !== 19 && c.groups.length > 1 && b.art !== 'spende') {
        font('normal', 7.5, 110); t(`USt. ${qty(ctx.num(p.steuer))} %`, X_EP - 22, y, { align: 'right' }); font('normal', 9.5);
      }
      y = yy + 3;
    });

    // Summen
    const rows = [];
    if (c.gesamtrabattBetrag) {
      rows.push(['Zwischensumme netto', money(c.zwischensumme)]);
      rows.push([`abzgl. ${S.texte.rabattBezeichnung || 'Rabatt'} ${qty(ctx.num(b.gesamtrabatt))} %`, money(-c.gesamtrabattBetrag)]);
    }
    rows.push(['Gesamtbetrag netto', money(c.netto), 'u']);
    c.groups.forEach(g => rows.push([`Umsatzsteuer ${qty(g.rate)} %` + (c.groups.length > 1 ? ` auf ${money(g.net)}` : ''), money(g.tax)]));
    rows.push(['Gesamtbetrag brutto', money(c.brutto), 'b']);
    if (b.art === 'spende') rows.splice(0, rows.length, ['Gesamtwert der Sachzuwendung', money(c.netto), 'b']);
    if (y + rows.length * 5 + 6 > Y_MAX) y = newPage();
    y += 2;
    rows.forEach(r => {
      font(r[2] === 'b' ? 'bold' : 'normal', 9.5);
      t(r[0], X_POS, y); t(r[1], X_GES, y, { align: 'right' });
      if (r[2]) { const w = doc.getTextWidth(clean(r[1])); uline(X_GES - w, X_GES, y + 0.9, r[2] === 'b' ? 0.4 : 0.25); }
      y += 5;
    });

    // Texte
    const txt = [];
    if (b.art === 'angebot') txt.push(`Angebotsdatum: ${dde(b.datum)}${b.gueltigBis ? '      Gültig bis: ' + dde(b.gueltigBis) : ''}`);
    if (b.bezug) txt.push(...String(b.bezug).split('\n'));
    const zt = ctx.zahlungText ? ctx.zahlungText(b, c) : ''; if (zt) txt.push(zt);
    if (c.groups.some(g => g.rate === 0) && b.steuerhinweis) txt.push(...String(b.steuerhinweis).split('\n'));
    if (b.hinweise) txt.push(...String(b.hinweise).split('\n'));
    if (b.art === 'rechnung' || b.art === 'storno') {
      if (b.art === 'rechnung' && c.brutto > 0 && (!ctx.zeigeBank || ctx.zeigeBank(b))) {
        txt.push('', 'Bankverbindung', `Kontoinhaber: ${F.kontoinhaber}`, F.bank, `IBAN: ${F.iban}`);
        if (F.bic) txt.push(`BIC: ${F.bic}`);
        txt.push(`Verwendungszweck: ${nr}`);
      }
    }
    font('normal', 9.5);
    y += 6;
    txt.forEach(line => {
      const parts = line === '' ? [''] : doc.splitTextToSize(clean(line), X_TAB_R - X_TXT);
      parts.forEach(p => { if (y > Y_MAX + 8) y = newPage(); t(p, X_TXT, y); y += 4.3; });
    });
    if (b.art === 'spende') {
      if (y + 30 > Y_MAX + 8) y = newPage();
      y += 22; doc.setLineWidth(0.25); doc.setDrawColor(0);
      doc.line(X_TXT, y, 95, y); doc.line(115, y, X_GES, y);
      font('normal', 8, 80);
      t(`Ort, Datum, Unterschrift ${F.name}`, X_TXT, y + 4); t('Ort, Datum, Unterschrift und Stempel Empfänger', 115, y + 4);
    }

    // Seitenzahlen
    const n = doc.getNumberOfPages();
    if (n > 1) for (let i = 1; i <= n; i++) { doc.setPage(i); font('normal', 8, 90); t(`Seite ${i} von ${n} – ${TITEL[b.art]} ${nr}`, X_GES, 274, { align: 'right' }); }
    return doc;
  }

  window.KPDF = { build, money, dde };
})();
