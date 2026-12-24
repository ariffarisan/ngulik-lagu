/* Pengenal chord dari nada hasil transkripsi (Basic Pitch).
   Karena nada sungguhan terlihat, chord 7th/sus/dim/aug bisa dikenali, dan batas chord
   dipasang pada onset nada, bukan pada jendela spektrum yang kabur.
   notes: [{t, d, m, a}] (detik, detik, MIDI, amplitudo 0..1) */
(function (root) {
  'use strict';
  const NAME = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const NAMEM = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  // tipe: interval, bobot per nada (root, ...), biaya prior (makin jarang makin besar)
  const TYPES = [
    { q: '', iv: [0, 4, 7], w: [1, 1, 0.6], prior: 0 },
    { q: 'm', iv: [0, 3, 7], w: [1, 1, 0.6], prior: 0 },
    { q: '7', iv: [0, 4, 7, 10], w: [1, 1, 0.6, 0.8], prior: 0.03 },
    { q: 'm7', iv: [0, 3, 7, 10], w: [1, 1, 0.6, 0.8], prior: 0.03 },
    { q: 'maj7', iv: [0, 4, 7, 11], w: [1, 1, 0.6, 0.8], prior: 0.05 },
    { q: 'sus4', iv: [0, 5, 7], w: [1, 1, 0.6], prior: 0.05 },
    { q: 'sus2', iv: [0, 2, 7], w: [1, 1, 0.6], prior: 0.05 },
    { q: 'dim', iv: [0, 3, 6], w: [1, 1, 1], prior: 0.07 },
    { q: 'aug', iv: [0, 4, 8], w: [1, 1, 1], prior: 0.08 }
  ];
  const NS = 12 * TYPES.length;
  const stName = (s) => { const t = TYPES[(s / 12) | 0], r = s % 12; return (/^m(?!aj)/.test(t.q) || t.q === 'dim' ? NAMEM : NAME)[r] + t.q; };
  const MAJSC = [0, 2, 4, 5, 7, 9, 11];

  function analyze(notes, duration, opts) {
    opts = opts || {};
    const HOP = 0.1, W0 = 0.15, W1 = 0.35;
    const sw = opts.switchPenalty != null ? opts.switchPenalty : 6;
    const dia = opts.diatonic != null ? opts.diatonic : 0.06;
    const nG = Math.max(2, Math.ceil(duration / HOP));
    const pc = Array.from({ length: nG }, () => new Float64Array(12));
    const bs = Array.from({ length: nG }, () => new Float64Array(12));
    const tot = new Float64Array(nG);
    const keep = notes.filter((n) => n.m >= 36 && n.m <= 100 && n.a >= 0.1);
    for (const n of keep) {
      const n0 = n.t, n1 = n.t + Math.max(0.06, n.d);
      const g0 = Math.max(0, Math.floor((n0 - W1) / HOP)), g1 = Math.min(nG - 1, Math.ceil((n1 + W0) / HOP));
      for (let g = g0; g <= g1; g++) {
        const ws = g * HOP - W0, we = g * HOP + W1;
        const ov = Math.min(we, n1) - Math.max(ws, n0);
        if (ov <= 0) continue;
        const w = ov * (0.3 + n.a) * (n.m < 48 ? 0.7 : 1);
        pc[g][n.m % 12] += w; tot[g] += w;
        if (n.m <= 55) bs[g][n.m % 12] += w * (n.m <= 48 ? 1.4 : 1);
      }
    }
    // emisi per frame
    const em = new Array(nG), silent = new Uint8Array(nG);
    for (let g = 0; g < nG; g++) {
      const e = new Float64Array(NS);
      if (tot[g] < 0.02) { silent[g] = 1; em[g] = e; continue; }
      const p = pc[g], T = tot[g]; let bt = 0; for (let i = 0; i < 12; i++) bt += bs[g][i];
      for (let s = 0; s < NS; s++) {
        const t = TYPES[(s / 12) | 0], r = s % 12;
        let inE = 0, miss = 0;
        for (let k = 0; k < t.iv.length; k++) {
          const f = p[(r + t.iv[k]) % 12] / T; inE += f;
          if (f < 0.07) miss += (k === 0 || k === 1 ? 0.35 : k === 2 ? 0.12 : 0.3) * t.w[k];
        }
        let sc = inE - 0.85 * (1 - inE) - miss - t.prior;
        if (bt > 0) sc += 0.35 * (bs[g][r] / bt);
        e[s] = sc;
      }
      em[g] = e;
    }
    const K = 9;
    const viterbi = (bonus) => {
      let prev = new Float64Array(NS), cur = new Float64Array(NS);
      const back = new Uint16Array(nG * NS);
      for (let g = 0; g < nG; g++) {
        let bp = 0; for (let s = 1; s < NS; s++) if (prev[s] > prev[bp]) bp = s;
        const e = em[g];
        for (let s = 0; s < NS; s++) {
          const sc = silent[g] ? 0 : e[s] + (bonus ? bonus[s] : 0);
          const stay = prev[s], swv = prev[bp] - sw;
          if (g === 0 || stay >= swv) { cur[s] = stay + K * sc; back[g * NS + s] = s; }
          else { cur[s] = swv + K * sc; back[g * NS + s] = bp; }
        }
        const t = prev; prev = cur; cur = t;
      }
      let s = 0; for (let i = 1; i < NS; i++) if (prev[i] > prev[s]) s = i;
      const path = new Uint16Array(nG);
      for (let g = nG - 1; g >= 0; g--) { path[g] = s; s = back[g * NS + s]; }
      return path;
    };
    // pass 1 tanpa prior -> tangga nada -> pass 2
    const p1 = viterbi(null);
    const cnt = new Float64Array(12 * 2);
    for (let g = 0; g < nG; g++) if (!silent[g]) { const s = p1[g], q = TYPES[(s / 12) | 0].q, r = s % 12; if (q === '') cnt[r]++; else if (q === 'm' || q === 'm7') cnt[12 + r]++; else if (q === '7' || q === 'maj7') cnt[r] += 0.8; }
    let bestT = 0, bestS = -1;
    for (let tn = 0; tn < 12; tn++) {
      let sc = 0;
      MAJSC.forEach((d, deg) => { if (deg === 6) return; const r = (tn + d) % 12; sc += (deg === 1 || deg === 2 || deg === 5) ? cnt[12 + r] : cnt[r]; });
      if (sc > bestS) { bestS = sc; bestT = tn; }
    }
    const minorRoot = (bestT + 9) % 12;
    const minor = cnt[12 + minorRoot] > cnt[bestT];
    const key = minor ? { name: NAMEM[minorRoot] + 'm', pc: minorRoot, minor: true } : { name: NAME[bestT], pc: bestT, minor: false };
    const bonus = new Float64Array(NS);
    MAJSC.forEach((d, deg) => {
      if (deg === 6) return; const r = (bestT + d) % 12, mn = deg === 1 || deg === 2 || deg === 5;
      TYPES.forEach((t, ti) => { const isM = t.q === 'm' || t.q === 'm7'; const isMaj = t.q === '' || t.q === '7' || t.q === 'maj7' || t.q === 'sus4' || t.q === 'sus2'; if ((mn && isM) || (!mn && isMaj)) bonus[ti * 12 + r] = dia; });
    });
    const path = viterbi(bonus);

    // segmentasi
    let segs = []; let last = -1;
    for (let g = 0; g < nG; g++) {
      if (silent[g] && last >= 0) continue;
      if (path[g] !== last) { segs.push({ g0: g, st: path[g] }); last = path[g]; }
    }
    segs.forEach((s, i) => { s.g1 = i + 1 < segs.length ? segs[i + 1].g0 : nG; });
    // buang segmen yang terlalu pendek (< 0.3 dtk), kecuali tipe dim/aug (transisi) yang didukung kuat
    const dur = (s) => (s.g1 - s.g0) * HOP;
    const merged = [];
    for (const s of segs) {
      if (dur(s) < (opts.minSeg || 0.3) && merged.length) { merged[merged.length - 1].g1 = s.g1; continue; }
      if (merged.length && merged[merged.length - 1].st === s.st) { merged[merged.length - 1].g1 = s.g1; continue; }
      merged.push(s);
    }
    // onset kuat untuk merapikan batas: bass/nada serentak
    const on = []; // [t, kekuatan]
    const byT = new Map();
    for (const n of keep) { const k = Math.round(n.t / 0.04); byT.set(k, (byT.get(k) || 0) + n.a * (n.m <= 52 ? 2 : 1)); }
    for (const [k, v] of byT) on.push([k * 0.04, v]);
    on.sort((a, b) => a[0] - b[0]);
    const out = [];
    merged.forEach((s, i) => {
      let t0 = s.g0 === 0 ? 0 : s.g0 * HOP + 0.1; // jendela berpusat +0.1 dtk dari titik grid
      if (i > 0) { // geser ke onset terkuat dalam ±0.25 dtk
        let best = null;
        for (const [t, v] of on) { if (t < t0 - 0.25) continue; if (t > t0 + 0.25) break; if (!best || v - Math.abs(t - t0) * 0.8 > best.sc) best = { t, sc: v - Math.abs(t - t0) * 0.8 }; }
        if (best && best.sc > 0.9) t0 = best.t;
      }
      // keyakinan + alternatif dari rata-rata emisi segmen
      const avg = new Float64Array(NS); let n = 0;
      for (let g = s.g0; g < s.g1; g++) if (!silent[g]) { n++; for (let q = 0; q < NS; q++) avg[q] += em[g][q] + (bonus[q] || 0); }
      if (n) for (let q = 0; q < NS; q++) avg[q] /= n;
      const order = Array.from({ length: NS }, (_, q) => q).sort((a, b) => avg[b] - avg[a]);
      const margin = avg[s.st] - avg[order.find((q) => q !== s.st)];
      out.push({ t: +Math.max(0, t0).toFixed(2), name: stName(s.st), c: +Math.max(0, Math.min(1, margin / 0.15)).toFixed(2), alt: order.filter((q) => q !== s.st).slice(0, 3).map(stName) });
    });
    if (out.length) out[0].t = 0;
    // pastikan urut & unik
    const res = []; for (const c of out) { if (res.length && c.t <= res[res.length - 1].t + 0.05) { res[res.length - 1] = c; continue; } res.push(c); }
    return { chords: res, key };
  }

  const api = { analyze, TYPES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NoteChords = api;
})(typeof self !== 'undefined' ? self : this);
