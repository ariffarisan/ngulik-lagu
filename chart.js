/* Sinkronisasi chord chart ("chord di atas lirik") ke lirik bertimestamp (LRC).
   Tidak butuh audio: cukup chart teks + lirik tersinkron. */
(function (root) {
  'use strict';
  const CHORD = /^[A-G][#b♯♭]?(?:maj|min|dim|aug|add|sus|m|M|\+|°|ø|-)?(?:(?:sus|add|maj|M|b|#|no|\+|-)?\d{1,2})*(?:\/[A-G][#b♯♭]?)?$/;
  const IGNORE = /^(x\d+|\d+x|-|–|—|\/|n\.?c\.?|\.+)$/i;
  const LABEL = /^\s*(?:\[[^\]]*\]|(?:intro|verse|ayat|chorus|reff?|refrain|bridge|outro|interlude|pre[- ]?chorus|instrumental|int|solo|coda|v\d|c\d)\s*\d*\s*:?)\s*/i;

  function tokens(line) {
    const out = [], re = /\S+/g; let m;
    const clean = line.replace(/[|()]/g, ' ');
    while ((m = re.exec(clean))) out.push({ s: m[0], col: m.index });
    return out;
  }
  function chordLine(line) {
    const ts = tokens(line), ch = [];
    for (const t of ts) {
      if (IGNORE.test(t.s)) continue;
      if (CHORD.test(t.s)) ch.push({ name: t.s, col: t.col }); else return null;
    }
    return ch.length ? ch : null;
  }
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f ]+/g, '').replace(/\s+/g, ' ').trim();

  function parseChart(text) {
    const items = []; let pend = null;
    const flush = () => { if (pend) { items.push({ type: 'chords', chords: pend.ch, len: pend.len }); pend = null; } };
    for (let raw of text.replace(/\r/g, '').split('\n')) {
      let line = raw.replace(/\t/g, '    ');
      if (!line.trim()) { flush(); continue; }
      const stripped = line.replace(LABEL, (m) => ' '.repeat(m.length));
      if (!stripped.trim()) { flush(); continue; } // hanya label seksi
      const ch = chordLine(stripped);
      if (ch) { flush(); pend = { ch, len: stripped.length }; }
      else {
        const t = stripped.trim();
        if (pend) { items.push({ type: 'lyric', text: t, chords: pend.ch.map((c) => ({ name: c.name, col: Math.max(0, c.col - (stripped.length - stripped.trimStart().length)) })), len: Math.max(1, t.length) }); pend = null; }
        else items.push({ type: 'lyric', text: t, chords: [], len: Math.max(1, t.length) });
      }
    }
    flush();
    return items;
  }

  function bigrams(s) { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.substr(i, 2); m.set(g, (m.get(g) || 0) + 1); } return m; }
  function dice(a, b, na, nb) {
    if (!na || !nb) return 0; let ov = 0;
    for (const [g, c] of a) { const d = b.get(g); if (d) ov += Math.min(c, d); }
    return 2 * ov / (na + nb);
  }

  /* lrc: [{t, text}] (waktu sudah termasuk offset). Hasil: {chords:[{t,name}], matched, total} */
  function align(chartText, lrc) {
    const items = parseChart(chartText);
    let stream = '', first = false; const lead = [], at = []; let pendOnly = [];
    for (const it of items) {
      if (it.type === 'chords') { (first ? pendOnly : lead).push(...it.chords.map((c) => c.name)); continue; }
      const n = norm(it.text);
      if (!n) continue;
      first = true;
      const start = stream.length; stream += n + ' ';
      for (const nm of pendOnly) at.push({ off: start, name: nm });
      pendOnly = [];
      for (const c of it.chords) at.push({ off: start + Math.min(n.length - 1, Math.round(c.col / it.len * n.length)), name: c.name });
    }
    const out = []; let matched = 0, total = 0, firstT = null;
    for (let i = 0; i < lrc.length; i++) {
      const q = norm(lrc[i].text || '');
      if (q.length < 5) continue;
      total++;
      const qb = bigrams(q), nq = Math.max(0, q.length - 1);
      let best = { d: 0, s: 0, L: 0 };
      for (const L of [q.length, Math.round(q.length * 1.3), Math.round(q.length * 0.8)]) {
        if (L < 4 || L > stream.length) continue;
        for (let s = 0; s + L <= stream.length; s++) {
          if (s > 0 && stream[s - 1] !== ' ') continue;
          const w = stream.substr(s, L), wb = bigrams(w);
          const d = dice(qb, wb, nq, Math.max(0, L - 1));
          if (d > best.d) best = { d, s, L };
        }
      }
      if (best.d < 0.55) continue;
      matched++;
      const t0 = lrc[i].t;
      const nextT = i + 1 < lrc.length ? lrc[i + 1].t : t0 + 6;
      const span = Math.min(10, Math.max(1, nextT - t0));
      if (firstT == null) firstT = t0;
      for (const c of at) if (c.off >= best.s && c.off < best.s + best.L) {
        out.push({ t: +(t0 + Math.max(0, (c.off - best.s) / best.L) * span).toFixed(2), name: c.name });
      }
    }
    if (lead.length && firstT != null && firstT > 1.5) lead.forEach((n, k) => out.push({ t: +(k * firstT / lead.length).toFixed(2), name: n }));
    out.sort((a, b) => a.t - b.t);
    const res = [];
    for (const c of out) { if (res.length && res[res.length - 1].name === c.name) continue; if (res.length && c.t - res[res.length - 1].t < 0.25) { res[res.length - 1] = c; continue; } res.push(c); }
    return { chords: res, matched, total };
  }

  const api = { align, parseChart, chordLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChartSync = api;
})(typeof self !== 'undefined' ? self : this);
