// Belegvorschau (ab 1.30.0): Seiten in voller Breite untereinander, Mausrad = Zoom (an der Mausposition),
// Ziehen mit der Maus = verschieben, Scrollleiste = blättern, Doppelklick = 200 % / ganze Breite.
// PDFs zeichnet pdf.js (vendor/pdfjs, Mozilla, Apache-2.0) – kein Chrome-PDF-Fenster mehr mit Mini-Ausschnitt.
// pdfTextLesen() liest den Text eingebetteter PDFs, damit der Server die langsame Texterkennung sparen kann.
let PDFJS = null;
function pdfjsLaden() {
  if (!PDFJS) PDFJS = import(new URL('vendor/pdfjs/pdf.min.mjs', document.baseURI).href).then(m => {
    m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', document.baseURI).href; return m;
  }).catch(err => { PDFJS = null; throw err; });
  return PDFJS;
}
async function pdfOeffnen(blob) {
  const pj = await pdfjsLaden();
  return pj.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, enableXfa: false, verbosity: 0 }).promise;
}

// Text zeilenweise wie bei der Google-Texterkennung (Teile mit gleicher Höhe = eine Zeile). '' wenn kein Text drin (Scan/Foto).
async function pdfTextLesen(file, maxSeiten = 5) {
  if (!(/pdf/.test(file.type) || /\.pdf$/i.test(file.name || ''))) return '';
  let doc = null;
  try {
    const lesen = (async () => {
      doc = await pdfOeffnen(file);
      const out = [];
      for (let s = 1; s <= Math.min(doc.numPages, maxSeiten); s++) {
        const tc = await (await doc.getPage(s)).getTextContent();
        const it = tc.items.filter(i => i.str && i.str.trim()).map(i => ({ t: i.str, x: i.transform[4], y: i.transform[5], h: Math.abs(i.transform[3]) || i.height || 8, w: i.width || 0 }));
        it.sort((a, b) => b.y - a.y || a.x - b.x);
        const L = [];
        for (const i of it) { const l = L.find(l => Math.abs(l.y - i.y) <= Math.max(2, Math.min(l.h, i.h) * 0.45)); if (l) l.i.push(i); else L.push({ y: i.y, h: i.h, i: [i] }); }
        L.sort((a, b) => b.y - a.y);
        for (const l of L) {
          l.i.sort((a, b) => a.x - b.x);
          let z = '', ende = null;
          for (const i of l.i) { if (ende !== null) { const gap = i.x - ende; z += gap > i.h * 1.5 ? '   ' : (gap > i.h * 0.15 || (!/\s$/.test(z) && !/^\s/.test(i.t) && gap > -1)) ? ' ' : ''; } z += i.t; ende = i.x + i.w; }
          out.push(z.replace(/[ \t]+$/, ''));
        }
        out.push('');
      }
      return out.join('\n').slice(0, 30000);
    })();
    return await Promise.race([lesen, new Promise(r => setTimeout(() => r(''), 8000))]);
  } catch { return ''; }
  finally { setTimeout(() => { try { doc && doc.destroy(); } catch { } }, 9000); }
}

// Vorschau in el zeichnen. Liefert false, wenn der Dateityp keine Vorschau hat (XML).
async function belegAnsicht(el, blob, name) {
  const istPdf = /pdf/.test(blob.type) || /\.pdf$/i.test(name || ''), istBild = /^image\//.test(blob.type);
  if (!el || (!istPdf && !istBild)) return false;
  const url = URL.createObjectURL(blob);
  el.innerHTML = `<div class="bview"><div class="bview-leiste"><button type="button" class="btn sm" data-z="aus" title="Verkleinern">−</button><span class="bview-proz">100 %</span><button type="button" class="btn sm" data-z="ein" title="Vergrößern">+</button><button type="button" class="btn sm" data-z="fit">Ganze Breite</button><span class="grow"></span><span class="small muted bview-tipp">Mausrad = Zoom · Ziehen = verschieben</span><a class="btn sm" href="${url}" target="_blank" rel="noopener">Neues Fenster</a></div><div class="bview-flaeche" tabindex="0"><div class="bview-seiten"><div class="empty">Wird geladen …</div></div></div></div>`;
  const fl = el.querySelector('.bview-flaeche'), seitenBox = el.querySelector('.bview-seiten'), proz = el.querySelector('.bview-proz');
  let zoom = 1, seiten = [], doc = null, renderT = null, aus = false;
  const breite = () => Math.max(200, fl.clientWidth - 24);
  const groessen = () => { const w = breite() * zoom; for (const s of seiten) { s.el.style.width = Math.round(w) + 'px'; s.el.style.height = Math.round(w * s.v) + 'px'; } proz.textContent = Math.round(zoom * 100) + ' %'; };
  async function zeichnen() {
    if (!doc || aus) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const s of seiten) {
      const w = breite() * zoom, sk = Math.min(w * dpr / s.b, 8000 / Math.max(s.b, s.b * s.v));
      if (s.sk && Math.abs(s.sk - sk) / sk < 0.05) continue;
      if (s.task) { try { s.task.cancel(); } catch { } }
      const vp = s.page.getViewport({ scale: sk }), c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      s.task = s.page.render({ canvasContext: c.getContext('2d'), viewport: vp });
      try { await s.task.promise; } catch { continue; } finally { s.task = null; }
      if (aus) return;
      s.sk = sk; c.className = 'bview-seite'; c.style.width = s.el.style.width; c.style.height = s.el.style.height; s.el.replaceWith(c); s.el = c;
    }
  }
  const spaeterZeichnen = () => { clearTimeout(renderT); renderT = setTimeout(zeichnen, 220); };
  function zoomAuf(z, cx, cy) {
    z = Math.min(6, Math.max(0.25, z)); if (!seiten.length || Math.abs(z - zoom) < 1e-3) return;
    const r = fl.getBoundingClientRect(); if (cx === undefined) { cx = r.left + fl.clientWidth / 2; cy = r.top + fl.clientHeight / 2; }
    const ox = cx - r.left, oy = cy - r.top, px = fl.scrollLeft + ox, py = fl.scrollTop + oy, f = z / zoom;
    zoom = z; groessen(); fl.scrollLeft = px * f - ox; fl.scrollTop = py * f - oy; spaeterZeichnen();
  }
  el.querySelector('.bview-leiste').addEventListener('click', ev => {
    const b = ev.target.closest('[data-z]'); if (!b) return;
    if (b.dataset.z === 'ein') zoomAuf(zoom * 1.25); else if (b.dataset.z === 'aus') zoomAuf(zoom / 1.25); else { zoomAuf(1); fl.scrollLeft = 0; }
  });
  fl.addEventListener('wheel', ev => { ev.preventDefault(); const d = ev.deltaY * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 400 : 1); zoomAuf(zoom * Math.exp(-Math.max(-300, Math.min(300, d)) * 0.0015), ev.clientX, ev.clientY); }, { passive: false });
  fl.addEventListener('dblclick', ev => zoomAuf(zoom > 1.5 ? 1 : 2, ev.clientX, ev.clientY));
  let zug = null;
  fl.addEventListener('pointerdown', ev => { if (ev.pointerType !== 'mouse' || ev.button !== 0) return; zug = { x: ev.clientX, y: ev.clientY, l: fl.scrollLeft, t: fl.scrollTop }; fl.setPointerCapture(ev.pointerId); fl.classList.add('zieht'); });
  fl.addEventListener('pointermove', ev => { if (!zug) return; fl.scrollLeft = zug.l - (ev.clientX - zug.x); fl.scrollTop = zug.t - (ev.clientY - zug.y); });
  const loslassen = () => { zug = null; fl.classList.remove('zieht'); };
  fl.addEventListener('pointerup', loslassen); fl.addEventListener('pointercancel', loslassen);
  fl.addEventListener('keydown', ev => { if (ev.key === '+' || ev.key === '=') zoomAuf(zoom * 1.25); else if (ev.key === '-') zoomAuf(zoom / 1.25); else if (ev.key === '0') zoomAuf(1); });
  let altBreite = 0;
  const ro = new ResizeObserver(() => { const b = breite(); if (Math.abs(b - altBreite) < 2) return; altBreite = b; groessen(); spaeterZeichnen(); });
  // Aufräumen, sobald die Vorschau nicht mehr angezeigt wird (Dialog zu).
  const wache = setInterval(() => { if (el.isConnected && el.contains(fl)) return; aus = true; clearInterval(wache); ro.disconnect(); clearTimeout(renderT); try { doc && doc.destroy(); } catch { } setTimeout(() => URL.revokeObjectURL(url), 1000); }, 5000);
  try {
    if (istBild) {
      const img = new Image(); img.src = url; img.alt = 'Beleg'; img.className = 'bview-seite'; img.draggable = false;
      await img.decode().catch(() => { });
      seiten = [{ el: img, v: (img.naturalHeight || 1) / (img.naturalWidth || 1) }];
      seitenBox.replaceChildren(img);
    } else {
      doc = await pdfOeffnen(blob);
      const n = Math.min(doc.numPages, 30), frag = [];
      for (let i = 1; i <= n; i++) { const page = await doc.getPage(i), v1 = page.getViewport({ scale: 1 }); const ph = document.createElement('div'); ph.className = 'bview-seite bview-platz'; seiten.push({ page, b: v1.width, v: v1.height / v1.width, el: ph }); frag.push(ph); }
      seitenBox.replaceChildren(...frag);
      if (doc.numPages > n) seitenBox.insertAdjacentHTML('beforeend', `<div class="small muted">… weitere ${doc.numPages - n} Seiten über „Neues Fenster“</div>`);
    }
    altBreite = breite(); groessen(); ro.observe(fl); zeichnen();
  } catch (err) {
    // Rückfall: Browser-eigene Anzeige wie bisher
    seiten = []; el.querySelector('.bview-leiste [data-z="fit"]').hidden = true;
    seitenBox.innerHTML = istPdf ? `<iframe src="${url}#view=FitH" title="Beleg"></iframe>` : `<img src="${url}" alt="Beleg" style="max-width:100%">`;
    fl.classList.add('rueckfall');
  }
  return true;
}
