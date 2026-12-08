/*
 * ROMI KONKANI TRANSLITERATION (Devanagari -> Roman script)
 *
 * Google Translate returns Konkani only in Devanagari. This module rewrites it in Romi Konkani, the Roman
 * script used by Goan Catholics, following the rules published by the World Konkani Centre's Konkanverter
 * (konkanverter.com/toolkit/romi-konkani-rules and /toolkit/understanding-schwa), based on the Goa Konkani
 * Akademi "Romi Orthography Rules":
 *   x = श/ष, ch = च, tt = ट, dd = ड, nn = ण, ll = ळ, o = अ, z/j = ज (z before a/o/u, j before e/i),
 *   nasalised vowels written with a following m/n, diphthongs ai, oi, ou, au, eu, ea (= या), eo (= यो), ie (= ये),
 *   and the published schwa-deletion rules.
 * Known limits: Devanagari does not show whether ए/ओ is open or closed, and Google's Konkani spelling does not
 * always follow Goan usage, so some spellings will differ from native Romi writing.
 *
 *   Romi.fromDevanagari(text) -> string
 */
(function () {
  'use strict';

  var VOWEL = { '\u0905': 'o', '\u0906': 'a', '\u0907': 'i', '\u0908': 'i', '\u0909': 'u', '\u090A': 'u', '\u090B': 'ru',
    '\u090F': 'e', '\u0910': 'oi', '\u0913': 'o', '\u0914': 'ou', '\u090D': 'e', '\u0911': 'o', '\u0972': 'o' };
  var MATRA = { '\u093E': 'a', '\u093F': 'i', '\u0940': 'i', '\u0941': 'u', '\u0942': 'u', '\u0943': 'ru',
    '\u0947': 'e', '\u0948': 'oi', '\u094B': 'o', '\u094C': 'ou', '\u0945': 'e', '\u0949': 'o', '\u0946': 'e' };
  var CONS = {
    '\u0915': 'k', '\u0916': 'kh', '\u0917': 'g', '\u0918': 'gh', '\u0919': 'ng',
    '\u091A': 'ch', '\u091B': 'chh', '\u091C': 'J', '\u091D': 'JH', '\u091E': 'nh',
    '\u091F': 'tt', '\u0920': 'tth', '\u0921': 'dd', '\u0922': 'ddh', '\u0923': 'nn',
    '\u0924': 't', '\u0925': 'th', '\u0926': 'd', '\u0927': 'dh', '\u0928': 'n',
    '\u092A': 'p', '\u092B': 'f', '\u092C': 'b', '\u092D': 'bh', '\u092E': 'm',
    '\u092F': 'y', '\u0930': 'r', '\u0932': 'l', '\u0935': 'v',
    '\u0936': 'x', '\u0937': 'x', '\u0938': 's', '\u0939': 'h', '\u0933': 'll',
    '\u0958': 'k', '\u0959': 'kh', '\u095A': 'g', '\u095B': 'J', '\u095C': 'dd', '\u095D': 'ddh', '\u095E': 'f', '\u095F': 'y'
  };
  var VIRAMA = '\u094D', ANUSVARA = '\u0902', CHANDRA = '\u0901', NUKTASIGN = '\u093C';
  function isCons(c) { return CONS[c] !== undefined; }
  function isSign(c) { return MATRA[c] !== undefined; }
  function isIndep(c) { return VOWEL[c] !== undefined; }
  function isNasal(c) { return c === ANUSVARA || c === CHANDRA; }
  function isSkip(c) { return c === NUKTASIGN || c === '\u200C' || c === '\u200D'; }
  function isDev(c) { return isCons(c) || isSign(c) || isIndep(c) || isNasal(c) || c === VIRAMA || isSkip(c); }
  function isLetter(a) { return a && a.lit === undefined; }

  /* akshara = { cons:[roman], v: vowel, inh: inherent, dead: consonant(s) without vowel (explicit virama), nasal } */
  function parseWord(w) {
    var ak = [], pending = [], i = 0, n = w.length;
    function dead() { if (pending.length) { ak.push({ cons: pending, v: '', dead: true }); pending = []; } }
    while (i < n) {
      var c = w[i];
      if (isSkip(c)) { i++; continue; }
      if (isCons(c)) {
        pending.push(CONS[c]); i++;
        if (w[i] === VIRAMA) { i++; if (i >= n || !(isCons(w[i]) || isSign(w[i]))) dead(); continue; }
        var v = 'o', inh = true;
        if (isSign(w[i])) { v = MATRA[w[i]]; inh = false; i++; }
        var nas = false; if (isNasal(w[i])) { nas = true; i++; }
        ak.push({ cons: pending, v: v, inh: inh, dead: false, nasal: nas }); pending = [];
        continue;
      }
      if (isSign(c)) {  // stray vowel sign right after a virama (Google sometimes writes e.g. ग् + ा): attach it to the consonant before the virama
        if (pending.length) { var v_ = MATRA[c]; i++; var nas_ = false; if (isNasal(w[i])) { nas_ = true; i++; } ak.push({ cons: pending, v: v_, inh: false, dead: false, nasal: nas_ }); pending = []; continue; }
        i++; continue;
      }
      if (isIndep(c)) {
        dead();
        var vv = VOWEL[c]; i++;
        var nas2 = false; if (isNasal(w[i])) { nas2 = true; i++; }
        ak.push({ cons: [], v: vv, inh: false, dead: false, nasal: nas2 });
        continue;
      }
      if (isNasal(c)) { if (ak.length) ak[ak.length - 1].nasal = true; i++; continue; }
      dead(); ak.push({ lit: c }); i++;
    }
    dead();
    return ak;
  }

  function schwaRules(syll) {
    var N = syll.length;
    if (N < 2) return;
    var last = syll[N - 1];
    var finalIsSchwa = last.inh;
    if (last.inh && !last.nasal) last.v = '';                       // rule 1: word-final schwa deleted
    var s2 = syll[1];
    if (N === 3 && s2.inh && !s2.nasal) {
      if (!finalIsSchwa) s2.v = '';                                                   // rule 3
      else if (s2.cons.length === 1 && (s2.cons[0] === 'y' || s2.cons[0] === 'v')) s2.v = ''; // rule 4 exception
    }
    var s3 = syll[2];
    var s3glide = s3 && s3.cons.length === 1 && (s3.cons[0] === 'y' || s3.cons[0] === 'v');
    if (N >= 4 && s2.inh && !s2.nasal && !s3glide) s2.v = '';        // rule 6 (not when the 3rd syllable is a य/व glide: उलयतां -> uloitam)
  }

  function prevLetter(ak, k) { for (var p = k - 1; p >= 0; p--) if (!ak[p].skip) return ak[p]; return null; }
  function nextLetter(ak, k) { for (var q = k + 1; q < ak.length; q++) if (!ak[q].skip) return ak[q]; return null; }

  function glides(ak) {
    // a य/व that carries only an inherent vowel (and maybe a nasal sign) behaves as a glide without a vowel
    for (var g0 = 1; g0 < ak.length; g0++) {
      var y = ak[g0];
      if (isLetter(y) && y.cons.length === 1 && (y.cons[0] === 'y' || y.cons[0] === 'v') && y.inh) y.v = '';
    }
    // व + य : आवय -> avoi, संवयांक -> sonvoyank (the व stays a consonant, य becomes the diphthong)
    for (var q0 = 1; q0 < ak.length; q0++) {
      var a1 = ak[q0], a0 = prevLetter(ak, q0);
      if (!isLetter(a1) || !a0 || !isLetter(a0) || a1.cons.length !== 1 || a0.cons.length !== 1) continue;
      if (a0.cons[0] === 'v' && a1.cons[0] === 'y' && a1.v === '' && a0.v === '') {
        a1.cons = ['oi']; a1.v = ''; a0.keep = true;
      }
    }
    for (var k = 0; k < ak.length; k++) {
      var x = ak[k];
      if (!isLetter(x) || x.skip || x.cons.length === 0) continue;
      var prev = prevLetter(ak, k), next = nextLetter(ak, k);
      var prevV = (prev && isLetter(prev) && prev.v !== '') ? prev.v : null;
      var last = x.cons[x.cons.length - 1];

      // conjunct C + य + vowel sign: या -> ea, यो -> eo, ये -> ie
      if (x.cons.length >= 2 && last === 'y' && !x.dead && !x.inh) {
        if (x.v === 'a') { x.cons.pop(); x.v = 'ea'; continue; }
        if (x.v === 'o') { x.cons.pop(); x.v = 'eo'; continue; }
        if (x.v === 'e') { x.cons.pop(); x.v = 'ie'; continue; }
      }
      if (x.cons.length !== 1 || !prevV || x.keep) continue;
      var g = x.cons[0];

      // vowel + या / यो  (य begins this syllable and carries a/o)
      if (g === 'y' && !x.dead && !x.inh && (x.v === 'a' || x.v === 'o')) {
        x.cons = []; x.v = (x.v === 'a') ? ((prevV === 'i') ? 'ia' : 'ea') : ((prevV === 'i') ? 'io' : 'eo'); continue;
      }

      if ((g === 'y' || g === 'v') && x.v === '') {
        if (g === 'y') {
          if (x.nasal) {                                             // खयंच्या -> khoinchea
            if (prevV === 'o') prev.v = 'oi'; else if (prevV === 'a') prev.v = 'ai'; else continue;
            x.cons = []; continue;                                   // nasal stays on this (now empty) akshara -> n
          }
          var d = null;
          if (prevV === 'a') d = 'ai'; else if (prevV === 'o') d = 'oi'; else if (prevV === 'u') d = 'ui';
          if (!d) continue;
          prev.v = d; x.skip = true; continue;
        }
        // व
        if (x.nasal) {
          if (!next) { x.cons = ['n', 'v']; x.nasal = false; continue; }          // हावं -> hanv
          if (prevV === 'a') prev.v = 'au'; else if (prevV === 'o') prev.v = 'ou'; else if (prevV === 'e') prev.v = 'eu'; else continue;
          x.cons = [];                                                              // जावंक -> zaunk (nasal stays)
          continue;
        }
        if (prev && prev.nasal && !next) continue;                                   // हांव -> hanv
        if (next && isLetter(next)) {                                               // घेवन -> gheun, बरवन -> boroun
          var d2 = null;
          if (prevV === 'a') d2 = 'au'; else if (prevV === 'o') d2 = 'ou'; else if (prevV === 'e') d2 = 'eu';
          if (!d2) continue;
          prev.v = d2; x.skip = true; continue;
        }
      }
    }
  }

  function emit(ak) {
    var out = '';
    for (var m = 0; m < ak.length; m++) {
      var a = ak[m];
      if (a.skip) continue;
      if (!isLetter(a)) { out += (a.lit === '\u0964' || a.lit === '\u0965') ? '.' : a.lit; continue; }
      var piece = a.cons.join('') + a.v;
      if (a.nasal) {
        var nx = nextLetter(ak, m);
        if (!nx || !isLetter(nx)) piece += 'm';
        else if (nx.cons.length === 0) piece += 'm';
        else piece += /^(p|b|bh|f|m)$/.test(nx.cons[0]) ? 'm' : 'n';
      }
      out += piece;
    }
    return out;
  }

  function convertWord(w) {
    var ak = parseWord(w);
    schwaRules(ak.filter(isLetter));
    glides(ak);
    var out = emit(ak);
    out = out.replace(/JH(?=(e|i))/g, 'jh').replace(/JH/g, 'zh').replace(/J(?=(e|i))/g, 'j').replace(/J/g, 'z');
    var lastA = null;
    for (var z = ak.length - 1; z >= 0; z--) { if (!ak[z].skip) { lastA = ak[z]; break; } }
    if (lastA && isLetter(lastA) && lastA.dead && !lastA.nasal && lastA.cons.length === 1 && /^(m|n)$/.test(lastA.cons[0])) out += "'";
    out = out.replace(/([aeiou])n(?=x)/g, "$1n'");
    return out;
  }

  var DEV_DIGITS = { '\u0966': '0', '\u0967': '1', '\u0968': '2', '\u0969': '3', '\u096A': '4', '\u096B': '5', '\u096C': '6', '\u096D': '7', '\u096E': '8', '\u096F': '9' };

  function fromDevanagari(text) {
    if (!text) return text;
    var res = '', i = 0;
    while (i < text.length) {
      var c = text[i];
      if (DEV_DIGITS[c]) { res += DEV_DIGITS[c]; i++; continue; }
      if (c === '\u0964' || c === '\u0965') { res += '.'; i++; continue; }
      if (isDev(c)) {
        var j = i;
        while (j < text.length && isDev(text[j])) j++;
        res += convertWord(text.slice(i, j));
        i = j; continue;
      }
      res += c; i++;
    }
    return res;
  }

  window.Romi = { fromDevanagari: fromDevanagari, parseWord: parseWord };
})();
