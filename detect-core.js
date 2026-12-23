/* Deteksi chord dari audio: chroma + template mayor/minor + Viterbi.
   Jalan di Web Worker (detect-worker.js) atau Node (untuk tes). */
(function (root) {
  'use strict';
  const N = 8192, HOP = 2048;
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
  }

  // template: 0..11 = mayor (root r), 12..23 = minor
  const TPL = [];
  for (let t = 0; t < 2; t++) for (let r = 0; r < 12; r++) {
    const v = new Float64Array(12);
    v[r] = 1; v[(r + (t ? 3 : 4)) % 12] = 0.85; v[(r + 7) % 12] = 0.9;
    let s = 0; for (let i = 0; i < 12; i++) s += v[i] * v[i];
    s = Math.sqrt(s); for (let i = 0; i < 12; i++) v[i] /= s;
    TPL.push(v);
  }
  const stateName = (s) => NAMES[s % 12] + (s >= 12 ? 'm' : '');

  const KMAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const KMIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function corr(a, b) {
    let ma = 0, mb = 0; for (let i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; } ma /= 12; mb /= 12;
    let n = 0, da = 0, db = 0;
    for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
    return n / (Math.sqrt(da * db) || 1);
  }
  function estimateKey(sum) {
    let best = { s: -2 };
    for (let r = 0; r < 12; r++) for (let m = 0; m < 2; m++) {
      const prof = m ? KMIN : KMAJ, rot = new Array(12);
      for (let i = 0; i < 12; i++) rot[(i + r) % 12] = prof[i];
      const s = corr(sum, rot);
      if (s > best.s) best = { s, pc: r, minor: !!m };
    }
    return { name: NAMES[best.pc] + (best.minor ? 'm' : ''), pc: best.pc, minor: best.minor };
  }

  /* samples: Float32Array mono, sr: ~11025. Hasil: {chords:[{t,name}], key, confidence, duration} */
  function analyze(x, sr, onProgress, opts) {
    opts = opts || {};
    const switchPenalty = opts.switchPenalty != null ? opts.switchPenalty : 2.2;
    const frames = Math.max(0, Math.floor((x.length - N) / HOP) + 1);
    const duration = x.length / sr;
    if (frames < 3) return { chords: [], key: null, confidence: 0, duration };
    const win = new Float64Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(N / 2);
    const kLo = Math.ceil(65 * N / sr), kHi = Math.min(N / 2 - 1, Math.floor(2000 * N / sr));
    const bLo = Math.ceil(50 * N / sr), bHi = Math.floor(220 * N / sr);
    const pcOf = (k) => { const m = Math.round(69 + 12 * Math.log2((k * sr / N) / 440)); return ((m % 12) + 12) % 12; };
    const pcTab = new Int8Array(N / 2); for (let k = 1; k < N / 2; k++) pcTab[k] = pcOf(k);

    const chroma = [], bass = [], energy = new Float64Array(frames);
    const sum = new Float64Array(12);
    for (let f = 0; f < frames; f++) {
      const off = f * HOP; let e = 0;
      for (let i = 0; i < N; i++) { const v = x[off + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
      energy[f] = Math.sqrt(e / N);
      fft(re, im);
      let mx = 1e-12;
      for (let k = 1; k < N / 2; k++) { mag[k] = Math.hypot(re[k], im[k]); if (mag[k] > mx && k >= bLo && k <= kHi) mx = mag[k]; }
      const c = new Float64Array(12), b = new Float64Array(12);
      for (let k = kLo; k <= kHi; k++) c[pcTab[k]] += Math.log1p(20 * mag[k] / mx);
      for (let k = bLo; k <= bHi; k++) b[pcTab[k]] += mag[k] / mx;
      let n2 = 0, bm = 1e-12;
      for (let i = 0; i < 12; i++) { n2 += c[i] * c[i]; if (b[i] > bm) bm = b[i]; }
      n2 = Math.sqrt(n2) || 1;
      for (let i = 0; i < 12; i++) { c[i] /= n2; b[i] /= bm; sum[i] += c[i]; }
      chroma.push(c); bass.push(b);
      if (onProgress && f % 40 === 0) onProgress(0.9 * f / frames);
    }
    // smoothing chroma (±1 frame)
    const sm = chroma.map((c, f) => {
      const o = new Float64Array(12), p = chroma[Math.max(0, f - 1)], n = chroma[Math.min(frames - 1, f + 1)];
      for (let i = 0; i < 12; i++) o[i] = 0.25 * p[i] + 0.5 * c[i] + 0.25 * n[i];
      return o;
    });
    const sorted = Array.from(energy).sort((a, b) => a - b);
    const silence = sorted[Math.floor(frames * 0.5)] * 0.08;

    // emisi + Viterbi
    const K = 8;
    let prev = new Float64Array(24), cur = new Float64Array(24);
    const back = new Uint8Array(frames * 24);
    let confSum = 0;
    for (let f = 0; f < frames; f++) {
      const c = sm[f], b = bass[f];
      let bestPrev = 0; for (let s = 1; s < 24; s++) if (prev[s] > prev[bestPrev]) bestPrev = s;
      for (let s = 0; s < 24; s++) {
        let sc = 0; const t = TPL[s];
        for (let i = 0; i < 12; i++) sc += c[i] * t[i];
        sc += 0.3 * b[s % 12];
        const stay = prev[s], sw = prev[bestPrev] - switchPenalty;
        if (f === 0 || stay >= sw) { cur[s] = stay + K * sc; back[f * 24 + s] = s; }
        else { cur[s] = sw + K * sc; back[f * 24 + s] = bestPrev; }
      }
      const t = prev; prev = cur; cur = t;
    }
    let s = 0; for (let i = 1; i < 24; i++) if (prev[i] > prev[s]) s = i;
    const path = new Uint8Array(frames);
    for (let f = frames - 1; f >= 0; f--) { path[f] = s; s = back[f * 24 + s]; }
    for (let f = 0; f < frames; f++) {
      let sc = 0; const t = TPL[path[f]];
      for (let i = 0; i < 12; i++) sc += sm[f][i] * t[i];
      confSum += sc;
    }
    // segmentasi
    const chords = [];
    const tAt = (f) => Math.max(0, (f * HOP + N / 2 - HOP / 2) / sr);
    let last = -1;
    for (let f = 0; f < frames; f++) {
      if (energy[f] < silence && last >= 0) continue;
      if (path[f] !== last) { chords.push({ t: f === 0 ? 0 : +tAt(f).toFixed(2), name: stateName(path[f]) }); last = path[f]; }
    }
    // buang segmen pendek (<0.5 dtk) dengan menggabungkan ke sebelumnya
    const out = [];
    for (let i = 0; i < chords.length; i++) {
      const nextT = i + 1 < chords.length ? chords[i + 1].t : duration;
      if (out.length && nextT - chords[i].t < 0.5) continue;
      if (out.length && out[out.length - 1].name === chords[i].name) continue;
      out.push(chords[i]);
    }
    if (out.length) out[0].t = 0;
    if (onProgress) onProgress(1);
    return { chords: out, key: estimateKey(sum), confidence: confSum / frames, duration };
  }


  /* ---------- Nada per nada (perkiraan) ----------
     Bass: YIN pada sinyal yang di-lowpass (satu nada per waktu).
     Piano/harmoni: puncak spektrum per semitone + penekanan harmonik (kasar). */
  function lowpass(x, sr, fc, stages) {
    const a = Math.exp(-2 * Math.PI * fc / sr), y = Float32Array.from(x);
    for (let s = 0; s < stages; s++) { let p = 0; for (let i = 0; i < y.length; i++) { p = a * p + (1 - a) * y[i]; y[i] = p; } }
    return y;
  }
  function analyzeNotes(x, sr, onProgress) {
    const prog = (p) => onProgress && onProgress(p);
    // ---- bass ----
    const lp = lowpass(x, sr, 220, 3);
    const W = 768, H = 512, TMIN = Math.floor(sr / 270), TMAX = Math.floor(sr / 38);
    const nF = Math.max(0, Math.floor((lp.length - W - TMAX) / H) + 1);
    const rms = new Float32Array(nF);
    for (let f = 0; f < nF; f++) { let e = 0; const o = f * H; for (let j = 0; j < W; j++) e += lp[o + j] * lp[o + j]; rms[f] = Math.sqrt(e / W); }
    const sr2 = Array.from(rms).sort((a, b) => a - b);
    const gate = (sr2[Math.floor(nF * 0.95)] || 0) * 0.18;
    const midi = new Int16Array(nF).fill(-1), d = new Float32Array(TMAX + 2), d2 = new Float32Array(TMAX + 2);
    for (let f = 0; f < nF; f++) {
      if (f % 100 === 0) prog(0.5 * f / Math.max(1, nF));
      if (rms[f] < gate) continue;
      const o = f * H;
      for (let tau = 1; tau <= TMAX; tau++) { let sum = 0; for (let j = 0; j < W; j++) { const df = lp[o + j] - lp[o + j + tau]; sum += df * df; } d[tau] = sum; }
      let run = 0; d2[0] = 1;
      for (let tau = 1; tau <= TMAX; tau++) { run += d[tau]; d2[tau] = d[tau] * tau / (run || 1e-12); }
      let tau = -1;
      for (let t = TMIN; t < TMAX; t++) { if (d2[t] < 0.18) { while (t + 1 < TMAX && d2[t + 1] < d2[t]) t++; tau = t; break; } }
      if (tau < 0) continue;
      const a = d2[tau - 1], b = d2[tau], c = d2[tau + 1], den = a - 2 * b + c;
      const tr = den ? tau + 0.5 * (a - c) / den : tau;
      const m = Math.round(69 + 12 * Math.log2((sr / tr) / 440));
      if (m >= 28 && m <= 60) midi[f] = m;
    }
    // median-3, lalu jadikan event nada
    const sm = midi.slice();
    for (let f = 1; f < nF - 1; f++) { const a = midi[f - 1], b = midi[f], c = midi[f + 1]; if (a === c && a !== b) sm[f] = a; }
    const bass = []; let f = 0;
    while (f < nF) {
      if (sm[f] < 0) { f++; continue; }
      let e = f; while (e + 1 < nF && (sm[e + 1] === sm[f] || (sm[e + 1] < 0 && e + 2 < nF && sm[e + 2] === sm[f]))) e++;
      const n = e - f + 1;
      if (n >= 2) bass.push([+((f * H + W / 2) / sr).toFixed(3), +(n * H / sr).toFixed(3), sm[f]]);
      f = e + 1;
    }
    // ---- harmoni / piano ----
    const N = 4096, HP = 1024, lo = 52, hi = 88;
    const nP = Math.max(0, Math.floor((x.length - N) / HP) + 1);
    const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(N / 2);
    const fr = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const bLo = [], bHi = []; for (let m = lo - 1; m <= hi + 1; m++) { bLo[m] = Math.max(1, Math.floor(fr(m - 0.45) * N / sr)); bHi[m] = Math.min(N / 2 - 1, Math.ceil(fr(m + 0.45) * N / sr)); }
    const frames = [], en = new Float64Array(nP);
    const E = new Float64Array(hi + 2);
    for (let p = 0; p < nP; p++) {
      if (p % 60 === 0) prog(0.5 + 0.5 * p / Math.max(1, nP));
      const o = p * HP; let e = 0;
      for (let i = 0; i < N; i++) { const v = x[o + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
      en[p] = Math.sqrt(e / N);
      fft(re, im);
      for (let k = 1; k < N / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
      let mx = 1e-12;
      for (let m = lo; m <= hi; m++) { let v = 0; for (let k = bLo[m]; k <= bHi[m]; k++) if (mag[k] > v) v = mag[k]; E[m] = v; if (v > mx) mx = v; }
      E[lo - 1] = 0; E[hi + 1] = 0;
      const peaks = [];
      for (let m = lo; m <= hi; m++) if (E[m] >= 0.28 * mx && E[m] >= E[m - 1] && E[m] >= E[m + 1]) peaks.push(m);
      const keep = peaks.filter((m) => !peaks.some((q) => (q === m - 12 && E[q] >= 0.5 * E[m]) || (q === m - 19 && E[q] >= 0.6 * E[m]) || (q === m - 24 && E[q] >= 0.6 * E[m])));
      keep.sort((a, b) => E[b] - E[a]);
      frames.push(keep.slice(0, 5));
    }
    const sorted = Array.from(en).sort((a, b) => a - b), pg = (sorted[Math.floor(nP * 0.5)] || 0) * 0.1;
    const pf = frames.map((cur, p) => {
      if (en[p] < pg) return '';
      const pv = frames[p - 1] || [], nx = frames[p + 1] || [];
      return cur.filter((m) => pv.includes(m) || nx.includes(m)).sort((a, b) => a - b).join(',');
    });
    prog(1);
    return { sr, hop: HP / sr, win: N / 2 / sr, pf: pf.join(';'), bass };
  }

  const api = { analyze, analyzeNotes, estimateKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Detect = api;
})(typeof self !== 'undefined' ? self : this);
