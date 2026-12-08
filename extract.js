/*
 * Page text extraction: turns PDF.js text items into clean paragraphs.
 * Window.PageText.paragraphs(pdfPage) -> Promise<string[]>
 */
(function () {
  'use strict';
  function median(a) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }

  async function paragraphs(page) {
    var vp = page.getViewport({ scale: 1 });
    var tc = await page.getTextContent();
    var items = [];
    for (var i = 0; i < tc.items.length; i++) {
      var it = tc.items[i];
      if (typeof it.str !== 'string' || it.str === '') continue;
      items.push({ s: it.str, x: it.transform[4], y: it.transform[5], h: Math.abs(it.height) || Math.abs(it.transform[3]) || 0, w: it.width || 0 });
    }
    if (!items.length) return [];

    // dominant font height (weighted by characters)
    var tally = {}, best = 0, mainH = 10;
    items.forEach(function (it) { if (!it.s.trim()) return; var k = Math.round(it.h * 2) / 2; tally[k] = (tally[k] || 0) + it.s.length; if (tally[k] > best) { best = tally[k]; mainH = k; } });
    if (!mainH) mainH = 10;

    // group into lines (superscripts / small offsets stay on their line)
    var lines = [], cur = null;
    items.forEach(function (it) {
      if (cur && Math.abs(it.y - cur.y) <= mainH * 0.45) {
        cur.parts.push(it.s); cur.x0 = Math.min(cur.x0, it.x); cur.x1 = Math.max(cur.x1, it.x + it.w);
        if (it.s.trim()) cur.h = Math.max(cur.h, it.h);
      } else {
        cur = { y: it.y, x0: it.x, x1: it.x + it.w, h: it.h, parts: [it.s] };
        lines.push(cur);
      }
    });
    lines.forEach(function (l) { l.text = l.parts.join('').replace(/\s+/g, ' ').trim(); });
    lines = lines.filter(function (l) {
      if (!l.text) return false;
      // drop bare page numbers near the top/bottom edge
      var edge = l.y < 48 || l.y > vp.height - 40;
      return !(edge && l.text.length <= 6 && /^[\divxlcdm.\- ]+$/i.test(l.text));
    });
    if (!lines.length) return [];

    var gaps = [];
    for (var j = 1; j < lines.length; j++) { var g = lines[j - 1].y - lines[j].y; if (g > 0) gaps.push(g); }
    var pitch = median(gaps) || mainH * 1.3;
    var left = Math.min.apply(null, lines.map(function (l) { return l.x0; }));
    var xs = lines.map(function (l) { return l.x1; }).sort(function (a, b) { return a - b; });
    var right = xs[Math.floor(xs.length * 0.9)] || xs[xs.length - 1];

    var paras = [], buf = [];
    function flush() {
      if (!buf.length) return;
      var t = '';
      buf.forEach(function (ln, idx) {
        if (idx === 0) { t = ln; return; }
        if (/[A-Za-z\u00C0-\u024F]-$/.test(t) && /^[a-z\u00DF-\u00FF]/.test(ln)) t = t.slice(0, -1) + ln;   // re-join hyphenated words
        else t += ' ' + ln;
      });
      paras.push(t.replace(/\s+/g, ' ').trim());
      buf = [];
    }
    lines.forEach(function (l, idx) {
      if (idx > 0) {
        var p = lines[idx - 1];
        var gap = p.y - l.y;
        var indent = l.x0 > left + mainH * 0.9;
        var prevShort = p.x1 < right - mainH * 3;
        var prevEnds = /[.!?:\u201D\u2019"')\]]$/.test(p.text);
        var sizeChange = Math.abs(l.h - p.h) > mainH * 0.2 && (l.h > mainH * 1.15 || p.h > mainH * 1.15);
        var caps = function (t) { return /[A-Z]/.test(t) && t === t.toUpperCase(); };
        if (caps(p.text) && caps(l.text) && gap <= pitch * 1.45 && !sizeChange) { buf.push(l.text); return; }   // multi-line capitals heading
        if (gap > pitch * 1.45 || indent || (prevShort && prevEnds) || (p.x1 < right - mainH * 6 && gap > pitch * 1.1) || sizeChange) flush();
      }
      buf.push(l.text);
    });
    flush();
    return paras;
  }
  window.PageText = { paragraphs: paragraphs };
})();
