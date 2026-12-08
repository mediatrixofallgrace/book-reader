/*
 * TRANSLATION MODULE  (the only file that talks to a translation service)
 *
 *   Translator.translate(texts[], sourceLang, targetLang, {onProgress}) -> Promise<string[]>
 *
 * Providers (chosen in config.js -> translation.providers, tried in order):
 *   "google-ext"  keyless Google endpoint (the one the Chrome translate extension uses). PROTOTYPE ONLY:
 *                 unofficial, no guarantee, may be rate-limited or switched off.
 *   "mymemory"    keyless MyMemory API, ~5,000 characters/day without an account. Fallback only.
 *   "proxy"       YOUR OWN small web service (e.g. Cloudflare Worker) that holds the official
 *                 Google Cloud Translation / DeepL key. Contract:
 *                   POST <proxyUrl>   JSON {"q":["para1","para2"],"source":"en","target":"es"}
 *                   200 JSON          {"translations":["para1 translated","para2 translated"]}
 *                 (an example Worker is in README / proxy/worker.js)
 *
 * To switch to a paid/official service later, set translation.providers = ["proxy"] and proxyUrl in config.js.
 */
(function () {
  'use strict';
  var CFG = (window.READER_CONFIG && window.READER_CONFIG.translation) || {};
  var cache = {};

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function fetchWithRetry(url, init, tries) {
    var lastErr;
    for (var a = 0; a < (tries || 2); a++) {
      try {
        var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        var timer = ctl ? setTimeout(function () { ctl.abort(); }, 20000) : null;
        var res = await fetch(url, Object.assign({}, init, ctl ? { signal: ctl.signal } : {}));
        if (timer) clearTimeout(timer);
        if (res.ok) return res;
        lastErr = new Error('HTTP ' + res.status);
        if (res.status !== 429 && res.status < 500) throw lastErr;
      } catch (e) { lastErr = e; }
      await sleep(700 * (a + 1));
    }
    throw lastErr;
  }

  // split long text into pieces <= max chars, on sentence boundaries where possible
  function splitLong(text, max) {
    if (text.length <= max) return [text];
    var sentences = text.match(/[^.!?\u2026]+[.!?\u2026]+["\u201D\u2019')\]]*\s*|[^.!?\u2026]+$/g) || [text];
    var out = [], cur = '';
    sentences.forEach(function (s) {
      while (s.length > max) { // pathological: no punctuation
        var cut = s.lastIndexOf(' ', max); if (cut < max * 0.5) cut = max;
        if (cur) { out.push(cur); cur = ''; }
        out.push(s.slice(0, cut)); s = s.slice(cut);
      }
      if ((cur + s).length > max) { out.push(cur); cur = s; } else cur += s;
    });
    if (cur) out.push(cur);
    return out.map(function (x) { return x.trim(); }).filter(Boolean);
  }

  // ---- provider: keyless Google ----
  var providers = {};
  providers['google-ext'] = async function (texts, src, tgt) {
    var body = new URLSearchParams();
    texts.forEach(function (t) { body.append('q', t); });
    var url = 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=' + encodeURIComponent(src) + '&tl=' + encodeURIComponent(tgt);
    var res = await fetchWithRetry(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: body.toString() });
    var data = await res.json();
    if (!Array.isArray(data) || data.length !== texts.length) throw new Error('Unexpected reply from translation service');
    return data.map(function (d) { return Array.isArray(d) ? d[0] : d; });
  };
  providers['google-ext'].maxChars = 1800;

  // ---- provider: MyMemory ----
  providers['mymemory'] = async function (texts, src, tgt) {
    if (tgt === 'gom') throw new Error('MyMemory does not support Konkani');
    var out = [];
    for (var i = 0; i < texts.length; i++) {
      var url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(texts[i]) + '&langpair=' + encodeURIComponent(src + '|' + tgt);
      var res = await fetchWithRetry(url, {});
      var d = await res.json();
      if (!d || d.responseStatus !== 200 || !d.responseData) throw new Error((d && d.responseDetails) || 'MyMemory error');
      out.push(d.responseData.translatedText);
    }
    return out;
  };
  providers['mymemory'].maxChars = 450; providers['mymemory'].batchOne = true;

  // ---- provider: your own proxy ----
  providers['proxy'] = async function (texts, src, tgt) {
    if (!CFG.proxyUrl) throw new Error('No proxyUrl set in config.js');
    var res = await fetchWithRetry(CFG.proxyUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: texts, source: src, target: tgt }) });
    var d = await res.json();
    if (!d || !Array.isArray(d.translations) || d.translations.length !== texts.length) throw new Error('Unexpected reply from the translation proxy');
    return d.translations;
  };
  providers['proxy'].maxChars = 4500;

  // translate with ONE provider: split long paragraphs, batch, run a few batches at once
  async function runProvider(name, texts, src, tgt, onProgress) {
    var p = providers[name]; if (!p) throw new Error('Unknown provider ' + name);
    var pieces = [];                       // {para, idx, text}
    texts.forEach(function (t, pi) { splitLong(t, p.maxChars).forEach(function (s, k) { pieces.push({ para: pi, k: k, text: s }); }); });
    var batches = [], cur = [], len = 0;
    pieces.forEach(function (pc) {
      if (cur.length && (len + pc.text.length > p.maxChars || p.batchOne || cur.length >= 20)) { batches.push(cur); cur = []; len = 0; }
      cur.push(pc); len += pc.text.length;
    });
    if (cur.length) batches.push(cur);
    var done = 0, next = 0, failure = null;
    async function worker() {
      while (!failure) {
        var bi = next++; if (bi >= batches.length) return;
        try {
          var res = await p(batches[bi].map(function (x) { return x.text; }), src, tgt);
          batches[bi].forEach(function (x, i) { x.out = res[i]; });
          done++; if (onProgress) onProgress(done, batches.length);
        } catch (e) { failure = e; }
      }
    }
    var n = Math.min(name === 'mymemory' ? 1 : 3, batches.length), ws = [];
    for (var w = 0; w < n; w++) ws.push(worker());
    await Promise.all(ws);
    if (failure) throw failure;
    var result = texts.map(function () { return []; });
    pieces.forEach(function (pc) { result[pc.para][pc.k] = pc.out; });
    return result.map(function (a) { return a.join(' ').trim(); });
  }

  async function translate(texts, src, tgt, opts) {
    opts = opts || {};
    if (!texts.length) return [];
    var ck = src + '>' + tgt + ':' + texts.join('\u0001');
    if (cache[ck]) return cache[ck];
    var names = (CFG.providers && CFG.providers.length) ? CFG.providers : ['google-ext'];
    var errors = [];
    for (var i = 0; i < names.length; i++) {
      try {
        var out = await runProvider(names[i], texts, src, tgt, opts.onProgress);
        cache[ck] = out; out.provider = names[i];
        return out;
      } catch (e) { errors.push(names[i] + ': ' + (e && e.message || e)); }
    }
    var err = new Error('Translation is unavailable right now (' + errors.join('; ') + ')');
    err.details = errors; throw err;
  }

  window.Translator = { translate: translate, splitLong: splitLong };
})();
