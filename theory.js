/* Teori chord: parsing, transpose, bentuk gitar. Tanpa dependensi. */
(function (root) {
  'use strict';
  const SH = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const MAJN = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const MINN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  const NAT = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  // interval (semitone dari root) tiap kualitas chord
  const Q = {
    '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
    sus2: [0, 2, 7], sus4: [0, 5, 7], dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10],
    aug: [0, 4, 8], '5': [0, 7], '6': [0, 4, 7, 9], m6: [0, 3, 7, 9], add9: [0, 4, 7, 14],
    '9': [0, 4, 7, 10, 14], m9: [0, 3, 7, 10, 14], maj9: [0, 4, 7, 11, 14],
    '7sus4': [0, 5, 7, 10], madd9: [0, 3, 7, 14]
  };

  function parseRoot(s) {
    const m = /^([A-Ga-g])([#b♯♭]?)/.exec(s);
    if (!m) return null;
    let pc = NAT[m[1].toUpperCase()];
    if (m[2] === '#' || m[2] === '♯') pc++;
    else if (m[2]) pc--;
    return { pc: (pc + 12) % 12, len: m[0].length };
  }

  function normQual(q) {
    q = q.replace(/[()]/g, '').replace(/♯/g, '#').replace(/♭/g, 'b');
    if (q in Q) return q;
    const alias = { M: '', maj: '', min: 'm', '-': 'm', M7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', ma7: 'maj7',
      min7: 'm7', '-7': 'm7', '°': 'dim', o: 'dim', '°7': 'dim7', 'ø': 'm7b5', '+': 'aug', '2': 'sus2',
      '4': 'sus4', add2: 'sus2', 'm7-5': 'm7b5', dom7: '7', M9: 'maj9', '11': '9', '13': '9' };
    if (q in alias) return alias[q];
    if (/^m7b5|^m7-5|ø/.test(q)) return 'm7b5';
    if (/dim/.test(q)) return /7/.test(q) ? 'dim7' : 'dim';
    if (/aug|\+/.test(q)) return 'aug';
    if (/^m(?!aj)/.test(q)) return /9/.test(q) ? 'm9' : /7/.test(q) ? 'm7' : /6/.test(q) ? 'm6' : 'm';
    if (/maj9/i.test(q)) return 'maj9';
    if (/maj|M7/.test(q)) return 'maj7';
    if (/7sus/.test(q)) return '7sus4';
    if (/sus2/.test(q)) return 'sus2';
    if (/sus/.test(q)) return 'sus4';
    if (/9/.test(q)) return /add9/.test(q) ? 'add9' : '9';
    if (/7/.test(q)) return '7';
    if (/6/.test(q)) return '6';
    return '';
  }

  function parse(str) {
    if (!str) return null;
    str = String(str).trim();
    const r = parseRoot(str);
    if (!r) return null;
    let rest = str.slice(r.len), bass = null;
    const si = rest.indexOf('/');
    if (si >= 0) {
      const b = parseRoot(rest.slice(si + 1));
      if (b) bass = b.pc;
      rest = rest.slice(0, si);
    }
    const q = normQual(rest);
    return { root: r.pc, q, bass, iv: Q[q] };
  }

  const isMinor = (q) => /^m(?!aj)/.test(q) || q === 'dim' || q === 'dim7';

  function triadQ(q) {
    if (q === 'dim' || q === 'dim7' || q === 'm7b5') return 'dim';
    if (/^m(?!aj)/.test(q)) return 'm';
    if (q === 'aug') return 'aug';
    if (q === 'sus2' || q === 'sus4') return q;
    if (q === '7sus4') return 'sus4';
    if (q === '5') return '5';
    return '';
  }

  function simplify(c) {
    const q = triadQ(c.q);
    return { root: c.root, q, bass: null, iv: Q[q] };
  }

  function shift(c, s) {
    return { root: ((c.root + s) % 12 + 12) % 12, q: c.q, iv: c.iv,
      bass: c.bass == null ? null : ((c.bass + s) % 12 + 12) % 12 };
  }

  const noteName = (pc, minor) => (minor ? MINN : MAJN)[pc];
  function name(c) {
    const n = noteName(c.root, isMinor(c.q)) + c.q;
    return c.bass != null && c.bass !== c.root ? n + '/' + MAJN[c.bass] : n;
  }
  const pcs = (c) => [...new Set(c.iv.map((i) => (c.root + i) % 12))];

  /* ---- Gitar: senar 6..1 (E A D G B e), -1 = tidak dimainkan ---- */
  const OPEN_RAW = {
    C: 'x32010', D: 'xx0232', E: '022100', G: '320003', A: 'x02220', Am: 'x02210', Dm: 'xx0231',
    Em: '022000', C7: 'x32310', D7: 'xx0212', E7: '020100', G7: '320001', A7: 'x02020', B7: 'x21202',
    Em7: '022030', Am7: 'x02010', Dm7: 'xx0211', Cmaj7: 'x32000', Fmaj7: 'xx3210', Amaj7: 'x02120',
    Dmaj7: 'xx0222', Gmaj7: '320002', Asus2: 'x02200', Asus4: 'x02230', Dsus2: 'xx0230',
    Dsus4: 'xx0233', Esus4: '022200'
  };
  const OPEN = {};
  for (const k in OPEN_RAW) OPEN[k] = OPEN_RAW[k].split('').map((c) => (c === 'x' ? -1 : +c));
  const EFORM = { '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], '7': [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0],
    maj7: [0, 2, 1, 1, 0, 0], sus4: [0, 2, 2, 2, 0, 0], '5': [0, 2, 2, -1, -1, -1] };
  const AFORM = { '': [-1, 0, 2, 2, 2, 0], m: [-1, 0, 2, 2, 1, 0], '7': [-1, 0, 2, 0, 2, 0], m7: [-1, 0, 2, 0, 1, 0],
    maj7: [-1, 0, 2, 1, 2, 0], sus2: [-1, 0, 2, 2, 0, 0], sus4: [-1, 0, 2, 2, 3, 0], dim: [-1, 0, 1, 2, 1, -1],
    '5': [-1, 0, 2, 2, -1, -1] };
  // kualitas yang tidak punya bentuk -> pendekatan terdekat
  const FALL = { add9: '', '9': '7', m9: 'm7', maj9: 'maj7', '6': '', m6: 'm', dim7: 'dim', m7b5: 'dim',
    '7sus4': 'sus4', madd9: 'm', aug: '' };

  function guitar(c) {
    let q = c.q, simplified = false;
    const has = (qq) => OPEN[SH[c.root] + qq] || EFORM[qq] || AFORM[qq];
    while (!has(q)) { q = FALL[q] !== undefined ? FALL[q] : ''; simplified = true; }
    const key = SH[c.root] + q;
    if (OPEN[key]) return { frets: OPEN[key].slice(), barre: 0, simplified, q };
    let best = null;
    if (EFORM[q]) best = { f: (c.root - 4 + 12) % 12, rel: EFORM[q] };
    if (AFORM[q]) {
      const f = (c.root - 9 + 12) % 12;
      if (!best || f < best.f) best = { f, rel: AFORM[q] };
    }
    const frets = best.rel.map((x) => (x < 0 ? -1 : x + best.f));
    let barre = 0;
    if (best.f > 0 && frets.filter((x) => x === best.f).length >= 2) barre = best.f;
    return { frets, barre, simplified, q };
  }

  const api = { SH, MAJN, MINN, Q, parse, simplify, shift, name, pcs, isMinor, noteName, guitar, triadQ };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Theory = api;
})(typeof self !== 'undefined' ? self : this);
