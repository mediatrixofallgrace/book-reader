/* Book reader: rendering, navigation, zoom, languages, translation panel. */
(function () {
  'use strict';
  var CFG = window.READER_CONFIG;
  var pdfjsLib = window['pdfjs-dist/build/pdf'] || window.pdfjsLib;
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    app: $('app'), title: $('bookTitle'), sub: $('bookSub'), langs: $('langs'), buy: $('buyBtn'),
    prev: $('prevBtn'), next: $('nextBtn'), pageInput: $('pageInput'), pageTotal: $('pageTotal'),
    zoomIn: $('zoomIn'), zoomOut: $('zoomOut'), zoomLbl: $('zoomLbl'), fitW: $('fitWidth'), fitP: $('fitPage'),
    spreadBtn: $('spreadBtn'), darkBtn: $('darkBtn'), fsBtn: $('fsBtn'),
    transBtn: $('transBtn'), transMenu: $('transMenu'), disclaimer: $('disclaimer'),
    viewer: $('viewer'), spread: $('spread'), edgePrev: $('edgePrev'), edgeNext: $('edgeNext'),
    loading: $('loading'), loadingMsg: $('loadingMsg'),
    tpanel: $('tpanel'), tTitle: $('tTitle'), tLangSel: $('tLangSel'), tBody: $('tBody'),
    tSmaller: $('tSmaller'), tBigger: $('tBigger'), tCopy: $('tCopy'), tClose: $('tClose')
  };

  /* ---------- storage (never fatal: Safari private mode / file:// may refuse) ---------- */
  var store = {
    get: function (k, d) { try { var v = window.localStorage.getItem('bookreader:v1:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { window.localStorage.setItem('bookreader:v1:' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };
  var qs = new URLSearchParams(window.location.search);
  var prefs = store.get('prefs', {});
  var DARK_LABEL = ['Print: Normal', 'Print: Darker', 'Print: Darkest'];
  var DARK_GAMMA = [1, 1.9, 2.8];

  var state = {
    lang: qs.get('lang') || prefs.lang || CFG.defaultLanguage,
    doc: null, numPages: 0, page: 1,
    zoomMode: prefs.zoomMode || null, zoomCustom: prefs.zoomCustom || 1.4,
    dark: prefs.dark == null ? 1 : prefs.dark,
    spread: prefs.spread !== false,
    tLang: prefs.tLang || null, panelOpen: false, tFont: prefs.tFont || 17,
    token: 0, tToken: 0, pageCache: {}, tasks: [], lastScale: 1
  };
  function savePrefs() { store.set('prefs', { lang: state.lang, zoomMode: state.zoomMode, zoomCustom: state.zoomCustom, dark: state.dark, spread: state.spread, tLang: state.tLang, tFont: state.tFont }); }
  function isPhone() { return window.matchMedia('(max-width: 760px)').matches; }

  /* ---------- PDF.js setup ---------- */
  function setupWorker() {
    if (window.PDF_WORKER_B64) {                       // single-file trial: worker is embedded
      var bin = atob(window.PDF_WORKER_B64), u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([u8], { type: 'text/javascript' }));
      window.PDF_WORKER_B64 = null;
    } else {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
    }
  }
  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, u8 = new Uint8Array(n);
    for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  /* ---------- UI helpers ---------- */
  function showLoading(msg, isErr) { el.loading.hidden = false; el.loading.classList.toggle('err', !!isErr); el.loadingMsg.textContent = msg; }
  function hideLoading() { el.loading.hidden = true; }
  function langCfg(code) { for (var i = 0; i < CFG.languages.length; i++) if (CFG.languages[i].code === code) return CFG.languages[i]; return null; }
  function hasBook(l) { return !!(l.pdf || (window.EMBEDDED_BOOKS && window.EMBEDDED_BOOKS[l.code])); }

  function buildLangButtons() {
    el.langs.innerHTML = '';
    CFG.languages.forEach(function (l) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = l.label; b.dataset.code = l.code;
      var ok = hasBook(l);
      if (!ok) { b.disabled = true; b.title = l.label + ' edition \u2014 coming soon'; var s = document.createElement('small'); s.textContent = 'soon'; b.appendChild(s); }
      b.setAttribute('aria-pressed', l.code === state.lang ? 'true' : 'false');
      b.addEventListener('click', function () { if (l.code !== state.lang) openLanguage(l.code, 1); });
      el.langs.appendChild(b);
    });
  }
  function markLang() {
    Array.prototype.forEach.call(el.langs.children, function (b) { b.setAttribute('aria-pressed', b.dataset.code === state.lang ? 'true' : 'false'); });
  }

  /* ---------- opening a book ---------- */
  async function openLanguage(code, startPage) {
    var l = langCfg(code);
    if (!l || !hasBook(l)) { code = CFG.defaultLanguage; l = langCfg(code); }
    state.lang = code; markLang(); savePrefs();
    document.documentElement.lang = code;
    showLoading('Opening the book\u2026');
    state.token++;
    try {
      if (state.doc) { try { state.doc.destroy(); } catch (e) {} }
      state.pageCache = {}; state.doc = null;
      var src;
      if (window.EMBEDDED_BOOKS && window.EMBEDDED_BOOKS[code]) src = { data: b64ToBytes(window.EMBEDDED_BOOKS[code]) };
      else src = { url: l.pdf };
      state.doc = await pdfjsLib.getDocument(src).promise;
      await loadCovers(code, l);
      state.pdfPages = state.doc.numPages;
      state.numPages = state.pdfPages + (state.covers.front ? 1 : 0) + (state.covers.back ? 1 : 0);
      el.pageInput.max = state.numPages; el.pageTotal.textContent = '/ ' + state.numPages;
      var last = store.get('page:' + code, 1);
      if (store.get('pagenum:' + code, 1) < 2) {   // saved before the covers were added: numbers were PDF pages
        if (store.get('page:' + code, null) != null) { last = last + frontOffset(); store.set('page:' + code, last); }
        store.set('pagenum:' + code, 2);
      }
      var want = startPage && startPage > 1 ? startPage : (qs.get('page') ? parseInt(qs.get('page'), 10) : last);
      state.page = clamp(want || 1, 1, state.numPages);
      await goTo(state.page, true);
      hideLoading();
    } catch (e) {
      console.error(e);
      showLoading('Sorry \u2014 the book could not be opened. ' + (e && e.message ? '(' + e.message + ')' : ''), true);
    }
  }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  /* ---------- covers ---------- */
  function loadImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }
  async function loadCovers(code, l) {
    state.covers = { front: null, back: null };
    var emb = (window.EMBEDDED_COVERS && window.EMBEDDED_COVERS[code]) || {};
    var f = emb.front || l.frontCover, b = emb.back || l.backCover;
    var res = await Promise.all([f ? loadImage(f) : null, b ? loadImage(b) : null]);
    state.covers.front = res[0]; state.covers.back = res[1];
  }
  function frontOffset() { return state.covers && state.covers.front ? 1 : 0; }
  // what is reader-page n: {kind:'front'|'back'|'pdf', pdf: pdf page number}
  function pageInfo(n) {
    if (state.covers.front && n === 1) return { kind: 'front' };
    if (state.covers.back && n === state.numPages) return { kind: 'back' };
    return { kind: 'pdf', pdf: n - frontOffset() };
  }
  function isCoverPage(n) { return pageInfo(n).kind !== 'pdf'; }

  /* ---------- page layout ---------- */
  function useSpread() { return state.spread && !state.panelOpen && el.viewer.clientWidth >= 900 && state.numPages > 1; }
  function spreadStart(p) {
    var F = 1 + frontOffset();                 // first content page (reader numbering)
    if (p < F) return p;                       // front cover
    if (state.covers.back && p === state.numPages) return p;   // back cover
    if (p === F) return F;
    return ((p - F) % 2 === 1) ? p : p - 1;   // content spreads: (F, F+1) is never paired -> pairs (F+1,F+2), (F+3,F+4)...
  }
  function visiblePages() {
    if (!useSpread()) return [state.page];
    var s = spreadStart(state.page);
    if (isCoverPage(s)) return [s];
    var F = 1 + frontOffset();
    if (s === F) return [s];                   // first content page alone (right-hand page)
    if (s + 1 <= state.numPages && !isCoverPage(s + 1)) return [s, s + 1];
    return [s];
  }
  function stepSize(dir) {
    if (!useSpread()) return dir;
    var vis = visiblePages();
    if (dir > 0) { var last = vis[vis.length - 1]; return last < state.numPages ? (last + 1) - state.page : 0; }
    var first = vis[0];
    if (first <= 1) return 0;
    var prevStart = spreadStart(first - 1);
    return prevStart - state.page;
  }
  function getPage(n) {
    if (!state.pageCache[n]) state.pageCache[n] = state.doc.getPage(n);
    return state.pageCache[n];
  }

  function effectiveMode() { return state.zoomMode || (isPhone() ? 'width' : 'page'); }
  function computeScale(infos) {
    var padX = (isPhone() ? 6 : 14) * 2 + 2, padY = (isPhone() ? 6 : 14) * 2 + 2;
    var availW = Math.max(120, el.viewer.clientWidth - padX), availH = Math.max(120, el.viewer.clientHeight - padY);
    var totalW = 0, maxH = 0;
    infos.forEach(function (v) { totalW += v.width; maxH = Math.max(maxH, v.height); });
    var sW = availW / totalW, sP = Math.min(sW, availH / maxH), mode = effectiveMode();
    var scale = mode === 'width' ? sW : mode === 'page' ? sP : sW * state.zoomCustom;
    return { scale: scale, sW: sW, sP: sP };
  }

  function cancelTasks() { state.tasks.forEach(function (t) { try { t.cancel(); } catch (e) {} }); state.tasks = []; }

  function applyDarkness(ctx, canvas) {
    var g = DARK_GAMMA[state.dark] || 1; if (g === 1) return;
    var w = canvas.width, h = canvas.height;
    if (w * h > 14e6) return;                                // keep memory sane on phones
    var lut = new Uint8ClampedArray(256);
    for (var i = 0; i < 256; i++) lut[i] = Math.round(255 * Math.pow(i / 255, g));
    var img = ctx.getImageData(0, 0, w, h), d = img.data;
    for (var p = 0; p < d.length; p += 4) { d[p] = lut[d[p]]; d[p + 1] = lut[d[p + 1]]; d[p + 2] = lut[d[p + 2]]; }
    ctx.putImageData(img, 0, 0);
  }

  async function render() {
    if (!state.doc) return;
    var token = ++state.token;
    cancelTasks();
    var nums = visiblePages();
    var infos0 = await Promise.all(nums.map(function (n) { return pageInfo(n).kind === 'pdf' ? getPage(pageInfo(n).pdf) : null; }));
    if (token !== state.token) return;
    var base = state.baseSize || (state.baseSize = await (async function () { var p = await getPage(1); var v = p.getViewport({ scale: 1 }); return { width: v.width, height: v.height }; })());
    var pages = infos0;
    var infos = pages.map(function (p) { return p ? p.getViewport({ scale: 1 }) : { width: base.width, height: base.height }; });
    var sc = computeScale(infos), scale = sc.scale;
    state.lastScale = scale; state.lastSW = sc.sW;
    var dpr = Math.min(window.devicePixelRatio || 1, 3), MAXPX = 16e6;
    var boxes = [];
    for (var i = 0; i < pages.length; i++) {
      if (!pages[i]) {   // cover image
        var info = pageInfo(nums[i]);
        var img = info.kind === 'front' ? state.covers.front : state.covers.back;
        var cw = base.width * scale, ch = base.height * scale;
        var r2 = dpr; if (cw * ch * r2 * r2 > MAXPX) r2 = Math.sqrt(MAXPX / (cw * ch));
        var cc = document.createElement('canvas');
        cc.width = Math.max(1, Math.floor(cw * r2)); cc.height = Math.max(1, Math.floor(ch * r2));
        cc.style.width = Math.floor(cw) + 'px'; cc.style.height = Math.floor(ch) + 'px';
        cc.setAttribute('role', 'img'); cc.setAttribute('aria-label', (info.kind === 'front' ? 'Front cover' : 'Back cover'));
        var cctx = cc.getContext('2d', { alpha: false });
        cctx.fillStyle = '#ffffff'; cctx.fillRect(0, 0, cc.width, cc.height);
        cctx.imageSmoothingEnabled = true; cctx.imageSmoothingQuality = 'high';
        // fit the cover inside the page box, keeping its proportions
        var k = Math.min(cc.width / img.naturalWidth, cc.height / img.naturalHeight);
        var dw = img.naturalWidth * k, dh = img.naturalHeight * k;
        cctx.drawImage(img, (cc.width - dw) / 2, (cc.height - dh) / 2, dw, dh);
        var cbox = document.createElement('div'); cbox.className = 'pagebox'; cbox.appendChild(cc); boxes.push(cbox);
        continue;
      }
      var vp = pages[i].getViewport({ scale: scale });
      var ratio = dpr;
      if (vp.width * vp.height * ratio * ratio > MAXPX) ratio = Math.sqrt(MAXPX / (vp.width * vp.height));
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.floor(vp.width * ratio)); cv.height = Math.max(1, Math.floor(vp.height * ratio));
      cv.style.width = Math.floor(vp.width) + 'px'; cv.style.height = Math.floor(vp.height) + 'px';
      cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Page ' + pageInfo(nums[i]).pdf + ' of the book');
      var ctx = cv.getContext('2d', { alpha: false });
      var task = pages[i].render({ canvasContext: ctx, viewport: pages[i].getViewport({ scale: scale * ratio }), background: '#ffffff' });
      state.tasks.push(task);
      try { await task.promise; } catch (e) { if (e && e.name === 'RenderingCancelledException') return; throw e; }
      if (token !== state.token) return;
      applyDarkness(ctx, cv);
      var box = document.createElement('div'); box.className = 'pagebox'; box.appendChild(cv); boxes.push(box);
    }
    if (token !== state.token) return;
    el.spread.className = 'spread' + (boxes.length > 1 ? ' two' : '');
    el.spread.innerHTML = '';
    boxes.forEach(function (b) { el.spread.appendChild(b); });
    updateUi();
    // warm the next page
    var nx = nums[nums.length - 1] + 1;
    if (nx <= state.numPages && pageInfo(nx).kind === 'pdf') getPage(pageInfo(nx).pdf);
  }

  function updateUi() {
    var nums = visiblePages();
    var onCover = nums.some(isCoverPage);
    el.transBtn.disabled = onCover;
    el.transBtn.title = onCover ? 'The cover cannot be translated' : '';
    if (onCover) closeMenu();
    el.pageInput.value = nums[0];
    el.pageTotal.textContent = (nums.length > 1 ? '\u2013' + nums[1] + ' ' : '') + '/ ' + state.numPages;
    el.prev.disabled = nums[0] <= 1; el.next.disabled = nums[nums.length - 1] >= state.numPages;
    el.edgePrev.disabled = el.prev.disabled; el.edgeNext.disabled = el.next.disabled;
    var mode = effectiveMode();
    el.zoomLbl.textContent = mode === 'page' ? 'Fit page' : mode === 'width' ? 'Fit width' : Math.round(state.zoomCustom * 100) + '%';
    el.darkBtn.textContent = isPhone() ? ['Ink: Normal','Ink: Darker','Ink: Darkest'][state.dark] : DARK_LABEL[state.dark];
    el.spreadBtn.textContent = state.spread ? 'One page' : 'Two pages';
    el.spreadBtn.title = state.spread ? 'Show one page at a time' : 'Show two pages side by side (wide screens)';
    el.spreadBtn.hidden = state.panelOpen;
  }

  async function goTo(n, force) {
    if (!state.doc) return;
    n = clamp(Math.round(n) || 1, 1, state.numPages);
    var changed = n !== state.page;
    state.page = n;
    if (useSpread()) state.page = spreadStart(n);
    store.set('page:' + state.lang, state.page);
    store.set('pagenum:' + state.lang, 2);
    await render();
    if (changed || force) { el.viewer.scrollTop = 0; }
    if (state.panelOpen) scheduleTranslate();
  }
  function turn(dir) { if (!state.doc) return; goTo(state.page + stepSize(dir)); }

  /* ---------- zoom ---------- */
  function currentMult() { var m = effectiveMode(); if (m === 'custom') return state.zoomCustom; if (m === 'width') return 1; return state.lastSW ? (state.lastScale / state.lastSW) : 1; }
  function setZoom(mode, custom) {
    state.zoomMode = mode; if (custom) state.zoomCustom = clamp(custom, 0.4, 4);
    savePrefs(); render();
  }

  /* ---------- translation panel ---------- */
  var tTimer = null;
  function buildMenu() {
    el.transMenu.innerHTML = ''; el.tLangSel.innerHTML = '';
    CFG.translation.languages.forEach(function (l) {
      var li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = l.label;
      if (l.note) { var s = document.createElement('small'); s.textContent = l.note; b.appendChild(s); }
      b.addEventListener('click', function () { closeMenu(); openPanel(l.code); });
      li.appendChild(b); el.transMenu.appendChild(li);
      var o = document.createElement('option'); o.value = l.code; o.textContent = l.note ? l.label + ' \u2014 ' + l.note : l.label; el.tLangSel.appendChild(o);
    });
  }
  function closeMenu() { el.transMenu.hidden = true; el.transBtn.setAttribute('aria-expanded', 'false'); }
  /* Place the language menu (position:fixed) under the Translate button, right-aligned with it,
     always fully inside the window/iframe; on narrow screens (<= 600px) a full-width sheet. */
  function positionMenu() {
    var m = el.transMenu; if (m.hidden) return;
    var vw = document.documentElement.clientWidth || window.innerWidth, vh = window.innerHeight;
    var pad = 8, b = el.transBtn.getBoundingClientRect();
    m.style.right = 'auto'; m.style.transform = 'none';
    var w = vw <= 600 ? vw - 2 * pad : Math.min(240, vw - 2 * pad);
    m.style.width = w + 'px';
    var left = vw <= 600 ? pad : b.right - w;
    left = Math.max(pad, Math.min(left, vw - pad - w));
    var below = vh - b.bottom - 6 - pad, above = b.top - 6 - pad;
    m.style.maxHeight = '';
    var h = m.scrollHeight + 2, top;
    if (h <= below || below >= above) { top = b.bottom + 6; m.style.maxHeight = Math.max(80, below) + 'px'; }
    else { h = Math.min(h, above); top = b.top - 6 - h; m.style.maxHeight = Math.max(80, above) + 'px'; }
    m.style.left = Math.round(left) + 'px'; m.style.top = Math.round(Math.max(pad, top)) + 'px';
  }
  function toggleMenu() { var open = el.transMenu.hidden; el.transMenu.hidden = !open; el.transBtn.setAttribute('aria-expanded', open ? 'true' : 'false'); if (open) { positionMenu(); var f = el.transMenu.querySelector('button'); if (f) f.focus({ preventScroll: true }); } }
  function tEntry(code) { return CFG.translation.languages.filter(function (x) { return x.code === code; })[0]; }
  function tLabel(code) { var l = tEntry(code); return l ? (l.note || l.label) : code; }

  function openPanel(code) {
    state.tLang = code; el.tLangSel.value = code; savePrefs();
    var was = state.panelOpen; state.panelOpen = true; el.tpanel.hidden = false; el.app.classList.add('app-panel');
    el.tTitle.textContent = 'Translation';
    el.tBody.style.setProperty('--tfs', state.tFont + 'px'); el.tBody.parentNode.style.setProperty('--tfs', state.tFont + 'px');
    updateDisclaimer();
    if (!was) { state.page = state.page; render().then(translatePage); } else translatePage();
    updateUi();
  }
  function closePanel() { state.panelOpen = false; el.tpanel.hidden = true; el.app.classList.remove('app-panel'); state.tToken++; render(); }
  function scheduleTranslate() { clearTimeout(tTimer); tTimer = setTimeout(translatePage, 350); }

  function status(html) { el.tBody.innerHTML = '<p class="status">' + html + '</p>'; }
  function showParas(paras, lang) {
    el.tBody.innerHTML = ''; var ent = tEntry(lang);
    el.tBody.lang = ent && ent.script === 'romi' ? 'gom-Latn' : ((ent && ent.api) || lang); el.tBody.scrollTop = 0;
    paras.forEach(function (t) {
      var p = document.createElement('p'); p.textContent = t;
      if (t.length < 60 && t === t.toUpperCase() && /[A-Za-z]/.test(t)) p.className = 'h';
      el.tBody.appendChild(p);
    });
  }
  var tCache = {};

  /* ---------- disclaimer (English + selected language, translated once and cached) ---------- */
  var DISCLAIMER_EN = (CFG.translation && CFG.translation.disclaimer) || 'Machine translation \u2014 this automatic translation may contain errors, and religious terms and expressions can be translated in different ways. Please refer to the original English text for the authoritative wording.';
  var dCache = store.get('disclaimers', {}) || {};
  var dPending = {};
  function renderDisclaimer(translated, lang) {
    el.disclaimer.innerHTML = '';
    var p1 = document.createElement('p'); p1.className = 'd-en'; p1.lang = 'en'; p1.textContent = DISCLAIMER_EN;
    el.disclaimer.appendChild(p1);
    if (translated) {
      var p2 = document.createElement('p'); p2.className = 'd-tr'; p2.lang = lang || ''; p2.textContent = translated;
      el.disclaimer.appendChild(p2);
    }
  }
  async function updateDisclaimer() {
    var tgt = state.tLang;
    renderDisclaimer(null);
    if (!tgt) return;
    var ent = tEntry(tgt) || {};
    if (dCache[tgt]) { renderDisclaimer(dCache[tgt], ent.script === 'romi' ? 'gom-Latn' : (ent.api || tgt)); return; }
    if (!dPending[tgt]) {
      dPending[tgt] = window.Translator.translate([DISCLAIMER_EN], 'en', ent.api || tgt).then(function (out) {
        var t = out[0];
        if (ent.script === 'romi' && window.Romi) t = window.Romi.fromDevanagari(t);
        if (t && t.trim() && t.trim() !== DISCLAIMER_EN) { dCache[tgt] = t.trim(); store.set('disclaimers', dCache); }
        return dCache[tgt] || null;
      }).catch(function () { return null; }).then(function (v) { delete dPending[tgt]; return v; });
    }
    var res = await dPending[tgt];
    if (state.tLang === tgt && state.panelOpen) renderDisclaimer(res, ent.script === 'romi' ? 'gom-Latn' : (ent.api || tgt));
  }

  async function translatePage() {
    if (!state.panelOpen || !state.tLang || !state.doc) return;
    var my = ++state.tToken, n = state.page, tgt = state.tLang, src = state.lang;
    if (isCoverPage(n)) { state.tToken++; status(pageInfo(n).kind === 'front' ? 'This is the front cover. Turn the page to read and translate the book.' : 'This is the back cover.'); return; }
    var key = src + ':' + n + ':' + tgt;
    if (tCache[key]) { showParas(tCache[key], tgt); return; }
    status('Reading page ' + n + '\u2026');
    try {
      var page = await getPage(pageInfo(n).pdf);
      var paras = await window.PageText.paragraphs(page);
      if (my !== state.tToken) return;
      if (!paras.length) { status('This page has no text to translate (it may be blank or a picture).'); return; }
      status('Translating page ' + n + ' into ' + tLabel(tgt) + '\u2026');
      var tEnt = tEntry(tgt) || {};
      var out = await window.Translator.translate(paras, src, tEnt.api || tgt, { onProgress: function (d, t) { if (my === state.tToken && t > 1) status('Translating page ' + n + ' into ' + tLabel(tgt) + '\u2026 (' + d + '/' + t + ')'); } });
      if (my !== state.tToken) return;
      if (tEnt.script === 'romi' && window.Romi) out = out.map(function (t) { return window.Romi.fromDevanagari(t); });
      tCache[key] = out; showParas(out, tgt);
    } catch (e) {
      if (my !== state.tToken) return;
      console.error(e);
      el.tBody.innerHTML = '';
      var d = document.createElement('div'); d.className = 'error';
      d.textContent = 'Sorry \u2014 this page could not be translated just now. Please check your internet connection and try again. If it keeps happening, the free translation service may be busy; wait a minute or choose another language.';
      var b = document.createElement('button'); b.className = 'btn'; b.type = 'button'; b.textContent = 'Try again';
      b.addEventListener('click', translatePage); d.appendChild(document.createElement('br')); d.appendChild(b);
      el.tBody.appendChild(d);
    }
  }

  /* ---------- events ---------- */
  el.prev.addEventListener('click', function () { turn(-1); });
  el.next.addEventListener('click', function () { turn(1); });
  el.edgePrev.addEventListener('click', function () { turn(-1); });
  el.edgeNext.addEventListener('click', function () { turn(1); });
  el.pageInput.addEventListener('change', function () { goTo(parseInt(el.pageInput.value, 10)); });
  el.pageInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { goTo(parseInt(el.pageInput.value, 10)); el.pageInput.blur(); } });
  el.pageInput.addEventListener('focus', function () { el.pageInput.select(); });
  el.zoomIn.addEventListener('click', function () { setZoom('custom', currentMult() * 1.2); });
  el.zoomOut.addEventListener('click', function () { setZoom('custom', currentMult() / 1.2); });
  el.fitW.addEventListener('click', function () { setZoom('width'); });
  el.fitP.addEventListener('click', function () { setZoom('page'); });
  el.spreadBtn.addEventListener('click', function () { state.spread = !state.spread; savePrefs(); goTo(state.page, true); });
  el.darkBtn.addEventListener('click', function () { state.dark = (state.dark + 1) % 3; savePrefs(); render(); });
  el.transBtn.addEventListener('click', function (e) { e.stopPropagation(); if (state.panelOpen && el.transMenu.hidden) { toggleMenu(); } else toggleMenu(); });
  document.addEventListener('click', function (e) { if (!el.transMenu.hidden && !el.transMenu.contains(e.target)) closeMenu(); });
  el.tLangSel.addEventListener('change', function () { state.tLang = el.tLangSel.value; savePrefs(); updateDisclaimer(); translatePage(); });
  el.tClose.addEventListener('click', closePanel);
  el.tCopy.addEventListener('click', function () {
    var txt = el.tBody.innerText || '';
    function done(ok) { el.tCopy.textContent = ok ? 'Copied' : 'Select & copy'; setTimeout(function () { el.tCopy.textContent = 'Copy'; }, 1500); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function () { done(true); }, function () { done(false); }); else done(false);
  });
  function tfont(d) { state.tFont = clamp(state.tFont + d, 13, 30); el.tpanel.style.setProperty('--tfs', state.tFont + 'px'); savePrefs(); }
  el.tSmaller.addEventListener('click', function () { tfont(-1); });
  el.tBigger.addEventListener('click', function () { tfont(1); });

  var fsEl = document.documentElement;
  var canFs = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen);
  if (!canFs) el.fsBtn.style.display = 'none';
  el.fsBtn.addEventListener('click', function () {
    var inFs = document.fullscreenElement || document.webkitFullscreenElement;
    if (inFs) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (fsEl.requestFullscreen || fsEl.webkitRequestFullscreen).call(fsEl);
  });

  document.addEventListener('keydown', function (e) {
    var t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var k = e.key, handled = true;
    if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.shiftKey && el.viewer.scrollTop + el.viewer.clientHeight >= el.viewer.scrollHeight - 4)) turn(1);
    else if (k === 'ArrowLeft' || k === 'PageUp' || (k === ' ' && e.shiftKey && el.viewer.scrollTop <= 0)) turn(-1);
    else if (k === 'Home') goTo(1);
    else if (k === 'End') goTo(state.numPages);
    else if (k === '+' || k === '=') setZoom('custom', currentMult() * 1.2);
    else if (k === '-' || k === '_') setZoom('custom', currentMult() / 1.2);
    else if (k === '0') setZoom('page');
    else if (k === 'Escape') { if (!el.transMenu.hidden) closeMenu(); else handled = false; }
    else handled = false;
    if (handled) e.preventDefault();
  });

  // swipe to turn pages (only when the page isn't zoomed past the screen width)
  (function () {
    var sx = 0, sy = 0, st = 0, active = false, multi = false;
    el.viewer.addEventListener('touchstart', function (e) {
      multi = e.touches.length > 1; if (multi) { active = false; return; }
      var t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); active = true;
    }, { passive: true });
    el.viewer.addEventListener('touchend', function (e) {
      if (!active || multi) { active = false; return; }
      active = false;
      var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (Date.now() - st > 800) return;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      var canScrollX = el.viewer.scrollWidth > el.viewer.clientWidth + 4;
      if (canScrollX) { var atL = el.viewer.scrollLeft <= 2, atR = el.viewer.scrollLeft + el.viewer.clientWidth >= el.viewer.scrollWidth - 2; if ((dx > 0 && !atL) || (dx < 0 && !atR)) return; }
      turn(dx < 0 ? 1 : -1);
    }, { passive: true });
  })();

  var rzTimer = null, lastW = 0, lastH = 0;
  function onResize() {
    var w = el.viewer.clientWidth, h = el.viewer.clientHeight;
    if (w === lastW && h === lastH) return; lastW = w; lastH = h;
    clearTimeout(rzTimer); rzTimer = setTimeout(function () { if (state.doc) { if (useSpread()) state.page = spreadStart(state.page); render(); } }, 150);
  }
  if (window.ResizeObserver) new ResizeObserver(onResize).observe(el.viewer); else window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', function () { setTimeout(onResize, 250); });
  window.addEventListener('resize', positionMenu);
  window.addEventListener('scroll', positionMenu, true);

  /* ---------- start ---------- */
  document.title = CFG.title;
  el.title.textContent = CFG.title; el.sub.textContent = CFG.subtitle || '';
  el.buy.href = CFG.buyUrl; el.buy.textContent = CFG.buyLabel || 'Buy the paperback';
  if (!CFG.buyUrl) el.buy.hidden = true;
  setupWorker(); buildLangButtons(); buildMenu();
  el.tpanel.style.setProperty('--tfs', state.tFont + 'px');
  if (state.tLang) el.tLangSel.value = state.tLang;
  openLanguage(state.lang);
  window.__reader = { state: state, goTo: goTo, turn: turn, openPanel: openPanel };   // handy for testing
})();
