'use strict';
/* Ngulik Lagu — aplikasi belajar lagu. Tanpa build step, data disimpan di perangkat. */
const T = window.Theory;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
const fmtT = (t, dec) => {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (dec ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0'));
};
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3200);
}

/* ---------- Penyimpanan ---------- */
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('Penyimpanan penuh / diblokir'); } }
};
let songs = LS.get('ngulik.songs', []);
let settings = Object.assign({ views: { piano: true, guitar: true, bass: false, lyrics: true }, beginner: true, liveNotes: true, lead: 0.3 }, LS.get('ngulik.settings', {}));
const saveSongs = () => LS.set('ngulik.songs', songs);
const saveSettings = () => LS.set('ngulik.settings', settings);

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('ngulik', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('audio');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbPut(k, v) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('audio', 'readwrite'); t.objectStore('audio').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function idbGet(k) { const d = await idb(); return new Promise((res, rej) => { const q = d.transaction('audio').objectStore('audio').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function idbDel(k) { try { const d = await idb(); d.transaction('audio', 'readwrite').objectStore('audio').delete(k); } catch {} }

/* ---------- Parsing teks ---------- */
function parseChordText(txt) {
  const out = [], bad = [];
  for (const line of txt.split('\n')) {
    const s = line.trim(); if (!s) continue;
    const m = /^(\d+):(\d{1,2}(?:[.,]\d+)?)\s+(\S+)$/.exec(s);
    if (m && T.parse(m[3])) out.push({ t: +m[1] * 60 + parseFloat(m[2].replace(',', '.')), name: m[3] });
    else bad.push(s);
  }
  out.sort((a, b) => a.t - b.t);
  return { out, bad };
}
const chordsToText = (ch) => ch.map((c) => fmtT(c.t, 1) + ' ' + c.name).join('\n');
function parseLyrics(raw) {
  if (!raw) return { synced: false, lines: [] };
  const lines = [];
  for (const l of raw.split('\n')) {
    const tags = [...l.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!tags.length) continue;
    const text = l.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of tags) lines.push({ t: +m[1] * 60 + parseFloat(m[2].replace(':', '.')), text });
  }
  if (lines.length >= 3) { lines.sort((a, b) => a.t - b.t); return { synced: true, lines }; }
  return { synced: false, lines: raw.split('\n').map((text) => ({ t: null, text })) };
}
const cleanTitle = (s) => s.replace(/\(.*?\)|\[.*?\]|official.*|lyrics?|video|audio|ft\..*|feat\..*/gi, '').replace(/\s+/g, ' ').trim();
function ytId(input) {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.hostname === 'youtu.be') return u.pathname.slice(1, 12);
    const v = u.searchParams.get('v'); if (v) return v.slice(0, 11);
    const m = /\/(embed|shorts|live)\/([\w-]{11})/.exec(u.pathname); if (m) return m[2];
  } catch {}
  return null;
}

/* ---------- Layanan luar ---------- */
async function searchLyrics(q) {
  const r = await fetch('https://lrclib.net/api/search?q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error('LRCLIB ' + r.status);
  return (await r.json()).filter((x) => x.syncedLyrics || x.plainLyrics);
}
async function ytInfo(id) {
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
    if (!r.ok) return null;
    const j = await r.json();
    return { title: j.title, artist: (j.author_name || '').replace(/\s*-\s*Topic$/i, '') };
  } catch { return null; }
}

/* ---------- Deteksi chord ---------- */
async function decode22k(blob) {
  const buf = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  const audio = await new Promise((res, rej) => ctx.decodeAudioData(buf, res, rej));
  if (ctx.close) ctx.close();
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const oc = new OAC(1, Math.ceil(audio.duration * 22050), 22050);
  const src = oc.createBufferSource(); src.buffer = audio; src.connect(oc.destination); src.start();
  return Float32Array.from((await oc.startRendering()).getChannelData(0));
}
function down2(d) { const out = new Float32Array(d.length >> 1); for (let i = 0; i < out.length; i++) out[i] = (d[2 * i] + d[2 * i + 1]) / 2; return out; }
function runWorker(samples, onProgress) {
  return new Promise((res, rej) => {
    const w = new Worker('detect-worker.js');
    w.onmessage = (e) => {
      if (e.data.progress != null) onProgress(e.data.progress);
      else if (e.data.done) { w.terminate(); res(e.data.done); }
      else if (e.data.error) { w.terminate(); rej(new Error(e.data.error)); }
    };
    w.onerror = (e) => { w.terminate(); rej(new Error(e.message || 'worker gagal')); };
    w.postMessage({ samples, sr: 11025 }, [samples.buffer]);
  });
}
/* Analisis utama: model Pro (nada -> chord, termasuk 7th/sus/dim/aug). Jika model gagal dimuat, pakai mode cepat. */
async function analyzeAudio(x22, onProgress, label) {
  try {
    const r = await ProAnalyzer.analyze(x22, onProgress);
    if (!r.chords.length) throw new Error('tidak ada chord terdeteksi');
    return Object.assign(r, { engine: 'pro' });
  } catch (e) {
    console.warn('Pro gagal:', e);
    if (label) label('Model Pro gagal (' + e.message + '). Memakai mode cepat…');
    const r = await runWorker(down2(x22), onProgress);
    return Object.assign(r, { engine: 'fast', noteList: null });
  }
}
async function storeAnalysis(song, r, mic) {
  song.chords = r.chords; song.key = r.key ? r.key.name : song.key;
  song.detect = { conf: +r.confidence.toFixed(2), engine: r.engine, mic: !!mic };
  if (r.noteList) { try { await idbPut('n:' + song.id, r.noteList); song.hasNotes = true; song.notes = null; } catch { song.hasNotes = false; } }
  else { song.hasNotes = false; song.notes = r.notes || null; }
  saveSongs();
}
function detectChords(blob, onProgress) { return decode22k(blob).then((x) => analyzeAudio(x, onProgress)); }

/* ---------- Dengarkan lewat mikrofon (untuk lagu streaming) ---------- */
async function listenAndDetect() {
  const S = cur; if (!S) return;
  const song = S.song, p = S.player;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return toast('Mikrofon tidak tersedia (perlu HTTPS / Safari terbaru)');
  const msg = h('div', { class: 'mut' }, 'Meminta izin mikrofon…');
  const bar = h('i'), lvl = h('i', { style: 'background:var(--tone)' });
  const go = h('button', { class: 'pill pri', style: 'width:100%;margin:6px 0', hidden: true }, '▶ Putar lagu dari awal & rekam');
  const fin = h('button', { class: 'pill', style: 'width:100%;margin:6px 0', hidden: true }, 'Selesai & analisis sekarang');
  const cancel = h('button', { class: 'pill danger', style: 'width:100%;margin:6px 0' }, 'Batal');
  openSheet([h('h2', {}, 'Dengarkan lagu'),
    h('div', { class: 'note' }, 'App merekam suara lagu dari speaker lewat mikrofon, sambil lagu diputar di sini. Naikkan volume, usahakan ruangan sepi, jangan pakai headphone, dan jangan dijeda atau digeser sampai selesai. Butuh satu kali putar penuh.'),
    msg, h('div', { class: 'bar' }, bar), h('div', { class: 'lab' }, 'Level suara'), h('div', { class: 'bar' }, lvl), go, fin, cancel]);
  $('#sheet').onclick = null;

  let stream, ctx, proc, src, mute, done = false, started = false, peak = 0, notPlaying = 0, poll;
  const chunks = [], map = []; // map: [detik rekaman, detik video]
  const cleanup = () => {
    clearInterval(poll);
    try { proc && (proc.onaudioprocess = null, proc.disconnect()); src && src.disconnect(); } catch {}
    try { stream && stream.getTracks().forEach((t) => t.stop()); } catch {}
    try { ctx && ctx.close(); } catch {}
  };
  cancel.onclick = () => { done = true; cleanup(); try { p.pause(); } catch {} closeSheet(); };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch { closeSheet(); return toast('Izin mikrofon ditolak. Aktifkan di Pengaturan Safari untuk situs ini.'); }
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC(); if (ctx.resume) await ctx.resume();
  src = ctx.createMediaStreamSource(stream);
  proc = ctx.createScriptProcessor(4096, 1, 1);
  mute = ctx.createGain(); mute.gain.value = 0;
  const ratio = ctx.sampleRate / 22050;
  let acc = 0, cnt = 0, pos = 0, next = ratio, total = 0;
  proc.onaudioprocess = (e) => {
    const d = e.inputBuffer.getChannelData(0);
    const out = new Float32Array(Math.ceil(d.length / ratio) + 1); let n = 0, pk = 0;
    for (let i = 0; i < d.length; i++) {
      const v = d[i]; if (v > pk) pk = v; else if (-v > pk) pk = -v;
      acc += v; cnt++; pos++;
      if (pos >= next) { out[n++] = acc / cnt; acc = 0; cnt = 0; next += ratio; }
    }
    chunks.push(out.subarray(0, n)); total += n; peak = Math.max(peak * 0.9, pk);
    if (started) map.push([total / 22050, p.time()]);
    lvl.dataset.v = Math.min(1, pk * 4);
  };
  src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
  msg.textContent = 'Mikrofon siap. Tekan tombol di bawah, lagu akan diputar dari awal.';
  go.hidden = false;
  go.onclick = () => {
    go.hidden = true; fin.hidden = false; started = true;
    setRate(1); p.seek(0); p.play();
    msg.textContent = 'Merekam… biarkan lagu berjalan sampai selesai.';
  };
  const finish = async () => {
    if (done) return; done = true; cleanup(); try { p.pause(); } catch {}
    go.hidden = true; fin.hidden = true; cancel.hidden = true;
    // offset rekaman -> waktu video (median)
    const diffs = map.filter((m) => m[1] > 1).map((m) => m[1] - m[0]).sort((a, b) => a - b);
    if (!diffs.length) { closeSheet(); return toast('Lagu belum sempat berjalan, tidak ada yang direkam'); }
    const offset = diffs[diffs.length >> 1];
    const all = new Float32Array(total); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
    const skip = Math.max(0, Math.round(-offset * 22050));
    const samples = all.subarray(Math.min(skip, all.length));
    if (peak < 0.002 && samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0) < 0.01) { closeSheet(); return toast('Suara lagu tidak terdengar di mikrofon. Naikkan volume lalu coba lagi.'); }
    msg.textContent = 'Menganalisis…'; bar.style.width = '0%';
    try {
      const r = await analyzeAudio(Float32Array.from(samples), (q) => { bar.style.width = Math.round(q * 100) + '%'; }, (m) => (msg.textContent = m));
      await storeAnalysis(song, r, true); closeSheet();
      if (cur && cur.song.id === song.id) openSong(song.id);
      toast('Terdeteksi ' + r.chords.length + ' chord, kunci ' + (song.key || '?') + '. Karena lewat mikrofon, cek & koreksi bila perlu.');
    } catch (e) { closeSheet(); toast('Analisis gagal: ' + e.message); }
  };
  fin.onclick = finish;
  poll = setInterval(() => {
    if (done) return;
    const dur = p.duration(), t = p.time();
    lvl.style.width = Math.round((+lvl.dataset.v || 0) * 100) + '%';
    if (started && dur) bar.style.width = Math.min(100, Math.round(t / dur * 100)) + '%';
    if (!started) return;
    if (p.playing()) notPlaying = 0; else if (t > 1 || notPlaying > 0) notPlaying++;
    if ((dur && t >= dur - 0.5) || notPlaying >= 12) finish();
  }, 250);
}

/* ---------- Diagram SVG ---------- */
const ROOT = '#ffb020', TONE = '#2ed3b7', INK = '#e8eaf0', DIM = '#3a4150';

/* Bentuk gitar dari @tombatossals/chords-db (banyak posisi, nomor jari, barre). Cadangan: bentuk buatan sendiri. */
let GDB = null;
fetch('data/guitar.json').then((r) => r.json()).then((j) => { GDB = j; if (cur) renderNow(true); }).catch(() => {});
const DBKEY = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const DBSUF = { '': 'major', m: 'minor', '7': '7', m7: 'm7', maj7: 'maj7', sus4: 'sus4', sus2: 'sus2', dim: 'dim', dim7: 'dim7', aug: 'aug', '5': null,
  '6': '6', m6: 'm6', add9: 'add9', '9': '9', m9: 'm9', maj9: 'maj9', '7sus4': '7sus4', m7b5: 'm7b5', madd9: 'madd9' };
function dbPositions(c) {
  if (!GDB) return null;
  const ent = GDB.chords[DBKEY[c.root]]; if (!ent) return null;
  let simplified = false, q = c.q, suf = DBSUF[q];
  if (c.bass != null && c.bass !== c.root && (q === '' || q === 'm')) {
    for (const n of [T.SH[c.bass], T.MAJN[c.bass]]) { const e = ent.find((x) => x.suffix === (q === 'm' ? 'm/' : '/') + n); if (e) return { pos: e.positions, simplified: false }; }
  }
  if (suf === undefined || suf === null || !ent.find((x) => x.suffix === suf)) { q = T.triadQ(q); suf = DBSUF[q]; simplified = true; }
  const e = ent.find((x) => x.suffix === suf);
  return e ? { pos: e.positions, simplified } : null;
}

function guitarSVG(c, posIdx) {
  const db = dbPositions(c);
  if (!db) return guitarSVGfallback(c);
  const n = db.pos.length, idx = ((posIdx || 0) % n + n) % n, p = db.pos[idx];
  const base = p.baseFret || 1, X = (i) => 24 + i * 22, Y = (r) => 38 + (r - 1) * 26;
  const openMidi = [40, 45, 50, 55, 59, 64];
  let s = `<svg viewBox="0 0 170 190" role="img" aria-label="Chord gitar ${esc(T.name(c))}">`;
  for (let f = 0; f <= 5; f++) s += `<line x1="${X(0)}" x2="${X(5)}" y1="${38 + f * 26}" y2="${38 + f * 26}" stroke="${DIM}" stroke-width="${f === 0 && base === 1 ? 5 : 1.5}"/>`;
  for (let i = 0; i < 6; i++) s += `<line x1="${X(i)}" x2="${X(i)}" y1="38" y2="168" stroke="${DIM}" stroke-width="1.5"/>`;
  if (base > 1) s += `<text x="${X(5) + 12}" y="${38 + 18}" fill="${INK}" font-size="14">${base}fr</text>`;
  (p.barres || []).forEach((b) => {
    const idxs = p.frets.map((f, i) => (f === b ? i : -1)).filter((i) => i >= 0); if (idxs.length < 2) return;
    const a = Math.min(...idxs), z = Math.max(...idxs), y = Y(b) + 13;
    s += `<rect x="${X(a) - 8}" y="${y - 9}" width="${X(z) - X(a) + 16}" height="18" rx="9" fill="${INK}"/>`;
  });
  p.frets.forEach((f, i) => {
    if (f < 0) { s += `<text x="${X(i)}" y="28" fill="${INK}" font-size="16" text-anchor="middle">×</text>`; return; }
    const isRoot = (openMidi[i] + f + (f > 0 ? base - 1 : 0)) % 12 === c.root;
    if (f === 0) { s += `<circle cx="${X(i)}" cy="22" r="6" fill="none" stroke="${isRoot ? ROOT : INK}" stroke-width="2"/>`; return; }
    s += `<circle cx="${X(i)}" cy="${Y(f) + 13}" r="9.5" fill="${isRoot ? ROOT : INK}"/>`;
    const fg = p.fingers && p.fingers[i]; if (fg) s += `<text x="${X(i)}" y="${Y(f) + 18}" font-size="12" font-weight="800" text-anchor="middle" fill="#10141c">${fg}</text>`;
  });
  return { svg: s + '</svg>', simplified: db.simplified, n, idx };
}

function guitarSVGfallback(c) {
  const g = T.guitar(c);
  const pos = g.frets.filter((f) => f > 0);
  const maxF = pos.length ? Math.max(...pos) : 0;
  const start = maxF <= 5 ? 1 : Math.min(...pos);
  const X = (i) => 24 + i * 22, Y = (f) => 38 + (f - start) * 26;
  let s = `<svg viewBox="0 0 170 190" role="img" aria-label="Chord gitar ${esc(T.name(c))}">`;
  for (let f = 0; f <= 5; f++) s += `<line x1="${X(0)}" x2="${X(5)}" y1="${38 + f * 26}" y2="${38 + f * 26}" stroke="${DIM}" stroke-width="${f === 0 && start === 1 ? 5 : 1.5}"/>`;
  for (let i = 0; i < 6; i++) s += `<line x1="${X(i)}" x2="${X(i)}" y1="38" y2="168" stroke="${DIM}" stroke-width="1.5"/>`;
  if (start > 1) s += `<text x="${X(5) + 12}" y="${38 + 18}" fill="${INK}" font-size="14">${start}fr</text>`;
  const rootStr = c.bass != null ? -1 : -1;
  if (g.barre) {
    const idx = g.frets.map((f, i) => (f === g.barre ? i : -1)).filter((i) => i >= 0);
    const a = Math.min(...idx), b = Math.max(...idx), y = Y(g.barre) + 13;
    s += `<rect x="${X(a) - 8}" y="${y - 9}" width="${X(b) - X(a) + 16}" height="18" rx="9" fill="${INK}"/>`;
  }
  const rootPc = c.root, openMidi = [40, 45, 50, 55, 59, 64];
  g.frets.forEach((f, i) => {
    if (f < 0) { s += `<text x="${X(i)}" y="28" fill="${INK}" font-size="16" text-anchor="middle">×</text>`; return; }
    const isRoot = (openMidi[i] + f) % 12 === rootPc;
    if (f === 0) { s += `<circle cx="${X(i)}" cy="22" r="6" fill="none" stroke="${isRoot ? ROOT : INK}" stroke-width="2"/>`; return; }
    s += `<circle cx="${X(i)}" cy="${Y(f) + 13}" r="9.5" fill="${isRoot ? ROOT : INK}"/>`;
  });
  s += '</svg>';
  return { svg: s, simplified: g.simplified, n: 1, idx: 0 };
}

function pianoSVG(c) {
  const W = 14, H = 96, BH = 58, lo = 36, hi = 71;
  const white = [0, 2, 4, 5, 7, 9, 11];
  const ws = []; for (let m = lo; m <= hi; m++) if (white.includes(m % 12)) ws.push(m);
  const idx = new Map(ws.map((m, i) => [m, i]));
  const rh = new Set(c.iv.map((i) => { let m = 48 + c.root + i; while (m > hi) m -= 12; return m; }));
  const lhPc = c.bass != null ? c.bass : c.root, lh = 36 + lhPc;
  const col = (m) => (m === lh ? ROOT : rh.has(m) ? (m % 12 === c.root ? ROOT : TONE) : null);
  const lab = (m) => T.MAJN[m % 12];
  let s = `<svg viewBox="0 0 ${ws.length * W} ${H + 4}" role="img" aria-label="Piano ${esc(T.name(c))}">`;
  ws.forEach((m, i) => {
    const k = col(m);
    s += `<rect x="${i * W + .5}" y="1" width="${W - 1}" height="${H}" rx="2" fill="${k || '#f2f3f7'}" stroke="#1b1e26"/>`;
    if (k) s += `<text x="${i * W + W / 2}" y="${H - 5}" font-size="7.5" font-weight="700" text-anchor="middle" fill="#10141c">${lab(m)}</text>`;
  });
  for (let m = lo; m <= hi; m++) {
    if (white.includes(m % 12)) continue;
    const x = (idx.get(m - 1) + 1) * W - 4.5, k = col(m);
    s += `<rect x="${x}" y="1" width="9" height="${BH}" rx="2" fill="${k || '#16181f'}" stroke="#000"/>`;
    if (k) s += `<text x="${x + 4.5}" y="${BH - 5}" font-size="6" font-weight="700" text-anchor="middle" fill="#10141c">${lab(m)}</text>`;
  }
  return s + '</svg>';
}


function pianoLiveSVG() {
  const W = 14, H = 96, BH = 58, lo = 36, hi = 83, white = [0, 2, 4, 5, 7, 9, 11];
  const ws = []; for (let m = lo; m <= hi; m++) if (white.includes(m % 12)) ws.push(m);
  const idx = new Map(ws.map((m, i) => [m, i]));
  let s = `<svg viewBox="0 0 ${ws.length * W} ${H + 4}" role="img" aria-label="Piano real time">`;
  ws.forEach((m, i) => (s += `<rect data-m="${m}" data-d="#f2f3f7" x="${i * W + .5}" y="1" width="${W - 1}" height="${H}" rx="2" fill="#f2f3f7" stroke="#1b1e26"/>`));
  for (let m = lo; m <= hi; m++) if (!white.includes(m % 12)) { const x = (idx.get(m - 1) + 1) * W - 4.5; s += `<rect data-m="${m}" data-d="#16181f" x="${x}" y="1" width="9" height="${BH}" rx="2" fill="#16181f" stroke="#000"/>`; }
  [36, 48, 60, 72].forEach((m) => { const i = idx.get(m); if (i != null) s += `<text x="${i * W + W / 2}" y="${H - 3}" font-size="6" text-anchor="middle" fill="#888">C${m / 12 - 1}</text>`; });
  return s + '</svg>';
}
function bassLiveSVG() {
  const open = [28, 33, 38, 43], FW = 27, X0 = 30, ys = [86, 62, 38, 14];
  let s = `<svg viewBox="0 0 370 118" role="img" aria-label="Bass real time">`;
  for (let f = 0; f <= 12; f++) s += `<line x1="${X0 + f * FW}" x2="${X0 + f * FW}" y1="8" y2="92" stroke="${DIM}" stroke-width="${f === 0 ? 4 : 1.2}"/>`;
  for (let i = 0; i < 4; i++) s += `<line x1="${X0}" x2="${X0 + 12 * FW}" y1="${ys[i]}" y2="${ys[i]}" stroke="#667" stroke-width="${[3, 2.5, 2, 1.6][i]}"/>`;
  [3, 5, 7, 9, 12].forEach((f) => (s += `<text x="${X0 + (f - 0.5) * FW}" y="110" font-size="10" fill="#8b93a5" text-anchor="middle">${f}</text>`));
  for (let i = 0; i < 4; i++) for (let f = 0; f <= 12; f++) s += `<circle data-m="${open[i] + f}" data-f="${f}" cx="${f === 0 ? 14 : X0 + (f - 0.5) * FW}" cy="${ys[i]}" r="10" fill="${ROOT}" opacity="0"/>`;
  return s + '</svg>';
}

function bassPlan(c) {
  const rootPc = c.bass != null ? c.bass : c.root;
  const fifth = c.q === 'dim' || c.q === 'dim7' || c.q === 'm7b5' ? 6 : c.q === 'aug' ? 8 : 7;
  const E = (rootPc - 4 + 12) % 12;
  const si = E <= 7 ? 0 : 1, f = si === 0 ? E : (rootPc - 9 + 12) % 12;
  const pts = [{ s: si, f, k: 'R' }];
  if (c.bass == null || c.bass === c.root) { const ff = f + fifth - 5; if (ff <= 12) pts.push({ s: si + 1, f: ff, k: '5' }); }
  if (f + 2 <= 12) pts.push({ s: si + 2, f: f + 2, k: '8' });
  return { rootPc, pts, si, f };
}
function bassSVG(c) {
  const open = [28, 33, 38, 43], FW = 27, X0 = 30;
  const ys = [86, 62, 38, 14]; // senar E A D G dari bawah
  const { rootPc, pts } = bassPlan(c);
  let s = `<svg viewBox="0 0 370 118" role="img" aria-label="Bass ${esc(T.name(c))}">`;
  for (let f = 0; f <= 12; f++) s += `<line x1="${X0 + f * FW}" x2="${X0 + f * FW}" y1="8" y2="92" stroke="${DIM}" stroke-width="${f === 0 ? 4 : 1.2}"/>`;
  for (let i = 0; i < 4; i++) s += `<line x1="${X0}" x2="${X0 + 12 * FW}" y1="${ys[i]}" y2="${ys[i]}" stroke="#667" stroke-width="${1 + (3 - i) * 0.0 + (i === 0 ? 2 : i === 1 ? 1.5 : i === 2 ? 1 : 0.6)}"/>`;
  [3, 5, 7, 9, 12].forEach((f) => (s += `<text x="${X0 + (f - 0.5) * FW}" y="110" font-size="10" fill="#8b93a5" text-anchor="middle">${f}</text>`));
  const cx = (f) => (f === 0 ? 14 : X0 + (f - 0.5) * FW);
  for (let i = 0; i < 4; i++) for (let f = 0; f <= 12; f++) if ((open[i] + f) % 12 === rootPc) s += `<circle cx="${cx(f)}" cy="${ys[i]}" r="8" fill="none" stroke="${ROOT}" stroke-opacity=".35" stroke-width="1.5"/>`;
  for (const p of pts) {
    const fill = p.k === 'R' ? ROOT : p.k === '5' ? TONE : '#0f1115';
    const stroke = p.k === '8' ? ROOT : 'none';
    s += `<circle cx="${cx(p.f)}" cy="${ys[p.s]}" r="10" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/><text x="${cx(p.f)}" y="${ys[p.s] + 4}" font-size="11" font-weight="800" text-anchor="middle" fill="${p.k === '8' ? ROOT : '#10141c'}">${p.k}</text>`;
  }
  return s + '</svg>';
}

/* ---------- State pemutar ---------- */
let cur = null; // sesi pemutar aktif
const screen = $('#screen');

function stopPlayer() {
  if (!cur) return;
  cancelAnimationFrame(cur.raf); cancelAnimationFrame(cur.frameRaf);
  try { cur.player && cur.player.destroy(); } catch {}
  document.removeEventListener('keydown', cur.onKey);
  cur = null;
}

/* ---------- Perpustakaan ---------- */
function showLibrary() {
  stopPlayer();
  $('#ttl').textContent = 'Ngulik Lagu';
  if (!songs.length) {
    screen.replaceChildren(h('div', { class: 'card empty' },
      h('h2', {}, 'Belum ada lagu'),
      h('p', { class: 'mut' }, 'Tambah lagu dari link YouTube / YouTube Music, atau upload file audio milik Anda.'),
      h('button', { class: 'pill pri', onclick: openAdd }, '＋ Tambah lagu pertama'),
      h('p', { class: 'mut small', style: 'margin-top:22px' }, 'Di iPhone/iPad: Safari → tombol Bagikan → "Add to Home Screen" agar tampil seperti aplikasi.')));
    return;
  }
  screen.replaceChildren(h('div', { class: 'songs' }, songs.map((s) =>
    h('button', { class: 'song', onclick: () => openSong(s.id) },
      h('div', { class: 'badge' }, s.src.type === 'yt' ? '▶' : '♫'),
      h('div', { class: 'grow' }, h('b', {}, s.title || 'Tanpa judul'), h('span', { class: 'mut small' }, [s.artist, s.chords.length ? s.chords.length + ' chord' : 'belum ada chord', s.key && 'kunci ' + s.key].filter(Boolean).join(' · '))),
      h('span', { class: 'mut' }, '›')))));
}

/* ---------- Tambah lagu ---------- */
function openSheet(content) {
  const sh = $('#sheet'); sh.hidden = false;
  sh.replaceChildren(h('div', { class: 'sheet', onclick: (e) => e.stopPropagation() }, content));
  sh.onclick = closeSheet;
}
function closeSheet() { const sh = $('#sheet'); sh.hidden = true; sh.replaceChildren(); }

function openAdd() {
  let mode = 'yt';
  const body = h('div');
  const draw = () => {
    const url = h('input', { type: 'text', id: 'f-url', placeholder: 'https://music.youtube.com/watch?v=…', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off' });
    const title = h('input', { type: 'text', id: 'f-title', placeholder: 'Judul (otomatis jika kosong)' });
    const artist = h('input', { type: 'text', id: 'f-artist', placeholder: 'Artis (opsional)' });
    const file = h('input', { type: 'file', id: 'f-file', accept: 'audio/*,.mp3,.m4a,.wav,.flac,.ogg' });
    const det = h('input', { type: 'checkbox', id: 'f-det', checked: true });
    const go = h('button', { class: 'pill pri', style: 'width:100%;margin-top:8px', onclick: async () => {
      if (mode === 'yt') {
        const id = ytId(url.value);
        if (!id) return toast('Link YouTube tidak dikenali');
        go.disabled = true; go.textContent = 'Mengambil info…';
        const info = (await ytInfo(id)) || {};
        const s = newSong({ title: title.value.trim() || info.title || 'Lagu YouTube', artist: artist.value.trim() || info.artist || '', src: { type: 'yt', vid: id } });
        closeSheet(); openSong(s.id); autoLyrics(s);
      } else {
        const f = file.files[0];
        if (!f) return toast('Pilih file audio dulu');
        const name = f.name.replace(/\.[^.]+$/, '');
        const s = newSong({ title: title.value.trim() || name, artist: artist.value.trim(), src: { type: 'file', name: f.name } });
        try { await idbPut(s.id, f); } catch { toast('Gagal menyimpan audio di perangkat'); }
        closeSheet(); await openSong(s.id, f);
        autoLyrics(s);
        if (det.checked) runDetect(s, f);
      }
    } }, 'Tambah');
    body.replaceChildren(h('div', {},
      h('div', { class: 'tabs' },
        h('button', { class: 'pill ' + (mode === 'yt' ? 'on' : ''), onclick: () => { mode = 'yt'; draw(); } }, 'Link YouTube'),
        h('button', { class: 'pill ' + (mode === 'file' ? 'on' : ''), onclick: () => { mode = 'file'; draw(); } }, 'Upload audio')),
      mode === 'yt'
        ? [h('label', { class: 'field' }, h('span', {}, 'Link YouTube / YouTube Music'), url),
           h('div', { class: 'note' }, 'Video diputar lewat pemutar resmi YouTube (slowdown & loop bisa dipakai). Untuk chord, tekan 🎧 Dengarkan: app merekam lagunya lewat mikrofon selama satu kali putar, lalu mendeteksi chord. Tidak ada yang diunduh.')]
        : [h('label', { class: 'field' }, h('span', {}, 'File audio (MP3, M4A, WAV…)'), file),
           h('label', { class: 'row nowrap', style: 'gap:10px' }, det, h('span', {}, 'Deteksi chord otomatis setelah upload')),
           h('div', { class: 'note' }, 'Deteksi hanya mengenali chord mayor/minor dan paling akurat pada lagu dengan gitar/piano jelas. Anggap hasilnya draf, lalu koreksi.')],
      h('label', { class: 'field' }, h('span', {}, 'Judul'), title),
      h('label', { class: 'field' }, h('span', {}, 'Artis'), artist),
      go));
  };
  draw();
  openSheet([h('h2', {}, 'Tambah lagu'), body]);
}

function newSong(p) {
  const s = Object.assign({ id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), chords: [], lyricsRaw: '', lyricsSrc: '', lyricOffset: 0, key: '', transpose: 0 }, p);
  songs.unshift(s); saveSongs(); return s;
}

async function autoLyrics(s) {
  if (s.lyricsRaw || !s.title) return;
  try {
    const q = cleanTitle(s.title) + ' ' + (s.artist || '');
    const res = await searchLyrics(q.trim());
    const best = res.find((x) => x.syncedLyrics) || res[0];
    if (best) {
      s.lyricsRaw = best.syncedLyrics || best.plainLyrics;
      s.lyricsSrc = best.artistName + ' – ' + best.trackName + ' (LRCLIB)';
      saveSongs();
      if (cur && cur.song.id === s.id) { buildLyrics(); toast('Lirik ditemukan: ' + s.lyricsSrc); }
    }
  } catch {}
}

async function runDetect(s, blob) {
  const bar = h('i'), msg = h('div', { class: 'mut small' }, 'Membaca audio…');
  openSheet([h('h2', {}, 'Mendeteksi chord'), msg, h('div', { class: 'bar' }, bar)]);
  $('#sheet').onclick = null;
  try {
    const x = await decode22k(blob);
    msg.textContent = 'Menganalisis dengan model nada… ini bisa beberapa menit untuk lagu penuh. Biarkan layar menyala.';
    const r = await analyzeAudio(x, (p) => { bar.style.width = Math.round(p * 100) + '%'; }, (m) => (msg.textContent = m));
    await storeAnalysis(s, r, false); closeSheet();
    if (cur && cur.song.id === s.id) openSong(s.id, blob);
    toast('Terdeteksi ' + r.chords.length + ' chord, kunci ' + (s.key || '?') + (r.engine === 'fast' ? ' (mode cepat, kurang akurat)' : '') + '. Cek & koreksi bila perlu.');
  } catch (e) {
    closeSheet(); toast('Deteksi gagal: ' + e.message);
  }
}

/* ---------- Pemutar ---------- */
function loadYT() {
  if (window.YT && YT.Player) return Promise.resolve();
  return new Promise((res, rej) => {
    window.onYouTubeIframeAPIReady = res;
    const sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api';
    sc.onerror = () => rej(new Error('YouTube tidak bisa dimuat (offline?)'));
    document.head.appendChild(sc);
  });
}
function ytAdapter(box, vid, onReady, onErr) {
  box.replaceChildren(h('div', { id: 'ytp' }));
  let p, playing = false;
  loadYT().then(() => {
    p = new YT.Player('ytp', { videoId: vid, playerVars: { playsinline: 1, rel: 0, modestbranding: 1 }, events: {
      onReady: () => onReady(), onStateChange: (e) => (playing = e.data === 1),
      onError: (e) => onErr(e.data === 101 || e.data === 150 ? 'Video ini tidak boleh diputar di luar YouTube. Coba versi lain (mis. video lirik / audio resmi).' : 'Gagal memutar (kode ' + e.data + ')') } });
  }).catch((e) => onErr(e.message));
  return {
    ready: () => !!(p && p.getCurrentTime),
    play: () => p.playVideo(), pause: () => p.pauseVideo(),
    seek: (t) => p.seekTo(Math.max(0, t), true),
    time: () => (p && p.getCurrentTime ? p.getCurrentTime() : 0),
    duration: () => (p && p.getDuration ? p.getDuration() : 0),
    rate: (r) => p.setPlaybackRate(r), playing: () => playing,
    destroy: () => { try { p && p.destroy(); } catch {} }
  };
}
function audioAdapter(box, blob, name) {
  const a = new Audio(); a.src = URL.createObjectURL(blob); a.preload = 'auto';
  a.preservesPitch = true; a.webkitPreservesPitch = true;
  box.classList.add('audio');
  box.replaceChildren(h('div', { class: 'big' }, '♫'), h('div', {}, name), h('div', { class: 'mut small' }, 'Slowdown menjaga nada tetap sama'));
  return {
    ready: () => true, play: () => a.play().catch(() => toast('Ketuk tombol putar')), pause: () => a.pause(),
    seek: (t) => { a.currentTime = Math.max(0, t); }, time: () => a.currentTime, duration: () => a.duration || 0,
    rate: (r) => { a.playbackRate = r; a.preservesPitch = true; a.webkitPreservesPitch = true; }, playing: () => !a.paused,
    destroy: () => { a.pause(); URL.revokeObjectURL(a.src); }
  };
}

async function openSong(id, blob) {
  stopPlayer();
  const song = songs.find((s) => s.id === id); if (!song) return showLibrary();
  $('#ttl').textContent = song.title;
  const media = h('div', { class: 'media' });
  const S = cur = { song, items: [], idx: -1, rate: 1, loop: { a: null, b: null, on: false }, dragging: false, lyr: [], lyrIdx: -1, player: null };
  const err = h('div', { class: 'note', hidden: true });

  if (song.src.type === 'yt') {
    S.player = ytAdapter(media, song.src.vid, () => {}, (m) => { err.hidden = false; err.textContent = m; });
  } else {
    blob = blob || (await idbGet(song.id).catch(() => null));
    if (!blob) {
      media.classList.add('audio');
      media.replaceChildren(h('div', {}, 'File audio tidak ada di perangkat ini (data browser terhapus). Upload ulang lewat ＋ Lagu.'));
      S.player = { ready: () => false, time: () => 0, duration: () => 0, play() {}, pause() {}, seek() {}, rate() {}, playing: () => false, destroy() {} };
    } else S.player = audioAdapter(media, blob, song.src.name || song.title);
  }

  const playBtn = h('button', { class: 'play', 'aria-label': 'Putar/jeda', onclick: () => togglePlay() }, '▶');
  const seek = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Posisi' });
  const timeL = h('div', { class: 'time' }, '0:00 / 0:00');
  seek.addEventListener('input', () => { S.dragging = true; const d = S.player.duration(); timeL.textContent = fmtT(seek.value / 1000 * d) + ' / ' + fmtT(d); });
  seek.addEventListener('change', () => { S.player.seek(seek.value / 1000 * S.player.duration()); S.dragging = false; });

  const speedSeg = h('div', { class: 'seg' }, [0.25, 0.5, 0.75, 1].map((r) => h('button', { 'data-r': r, class: r === 1 ? 'on' : '', onclick: () => setRate(r) }, r + '×')));
  const loopInfo = h('span', { class: 'mut small' });
  const trLabel = h('span', { style: 'min-width:48px;text-align:center;font-weight:700' });
  const viewSeg = h('div', { class: 'row' }, [['piano', 'Piano'], ['guitar', 'Gitar'], ['bass', 'Bass'], ['lyrics', 'Lirik']].map(([k, l]) =>
    h('button', { class: 'pill sm ' + (settings.views[k] ? 'on' : ''), onclick: (e) => { settings.views[k] = !settings.views[k]; saveSettings(); e.currentTarget.classList.toggle('on', settings.views[k]); renderNow(true); applyViews(); } }, l)));
  const liveBtn = (song.notes || song.hasNotes) ? h('button', { class: 'pill sm ' + (settings.liveNotes ? 'on' : ''), onclick: (e) => { settings.liveNotes = !settings.liveNotes; saveSettings(); e.currentTarget.classList.toggle('on', settings.liveNotes); renderNow(true); } }, 'Nada real time') : null;
  const offLab = h('span', { style: 'min-width:54px;text-align:center;font-weight:700' });
  const showOff = () => { const o = song.chordOffset || 0; offLab.textContent = (o > 0 ? '+' : '') + o.toFixed(1) + 's'; };
  const setOff = (d) => { song.chordOffset = d === 0 ? 0 : Math.round(((song.chordOffset || 0) + d) * 10) / 10; saveSongs(); showOff(); S.idx = -2; renderNow(true); };
  showOff();
  const leadSeg = h('div', { class: 'seg' }, [0, 0.3, 0.6].map((v) => h('button', { 'data-l': v, class: (settings.lead || 0) === v ? 'on' : '', onclick: (e) => { settings.lead = v; saveSettings(); leadSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.l === v)); S.idx = -2; renderNow(true); } }, v === 0 ? 'Pas' : v + 's')));
  const syncRow = h('div', { class: 'row' }, h('span', { class: 'lab' }, 'Chord telat/cepat?'),
    h('div', { class: 'seg' }, h('button', { onclick: () => setOff(-0.2) }, '−0.2'), h('button', { onclick: () => setOff(0) }, offLab), h('button', { onclick: () => setOff(0.2) }, '+0.2')),
    h('span', { class: 'lab', style: 'margin-left:6px' }, 'Tampil lebih awal'), leadSeg);
  const begin = h('button', { class: 'pill sm ' + (settings.beginner ? 'on' : ''), onclick: (e) => { settings.beginner = !settings.beginner; saveSettings(); e.currentTarget.classList.toggle('on', settings.beginner); buildItems(); buildLyrics(); renderNow(true); } }, 'Mode pemula');

  S.el = {
    now: h('div', { class: 'card now' }), strip: h('div', { class: 'strip' }), panels: h('div', { class: 'panels' }),
    lyr: h('div', { class: 'lyrics' }), playBtn, seek, timeL, loopInfo, trLabel, speedSeg
  };
  screen.replaceChildren(h('section', {},
    media, err,
    h('div', { class: 'transport' }, playBtn, seek, timeL),
    h('div', { class: 'row' }, h('span', { class: 'lab' }, 'Kecepatan'), speedSeg,
      h('span', { class: 'lab', style: 'margin-left:6px' }, 'Nada'),
      h('div', { class: 'seg' }, h('button', { onclick: () => transpose(-1) }, '−'), h('button', { onclick: () => transpose(0) }, trLabel), h('button', { onclick: () => transpose(1) }, '+'))),
    h('div', { class: 'row' }, h('span', { class: 'lab' }, 'Loop'),
      h('button', { class: 'pill sm', onclick: () => { S.loop.a = S.player.time(); if (S.loop.b != null && S.loop.b <= S.loop.a) S.loop.b = null; S.loop.on = S.loop.b != null; renderLoop(); } }, 'A'),
      h('button', { class: 'pill sm', onclick: () => { S.loop.b = S.player.time(); if (S.loop.a == null) S.loop.a = 0; S.loop.on = S.loop.b > S.loop.a; renderLoop(); } }, 'B'),
      h('button', { class: 'pill sm', onclick: loopChord }, '🔁 chord ini'),
      h('button', { class: 'pill sm', onclick: () => { S.loop = { a: null, b: null, on: false }; renderLoop(); } }, '✕'), loopInfo),
    syncRow,
    h('div', { class: 'row' }, viewSeg, begin, liveBtn, h('span', { class: 'grow' }), h('button', { class: 'pill sm', onclick: () => openEditor(song) }, '✎ Edit chord & lirik')),
    S.el.now, S.el.strip, S.el.panels, S.el.lyr));

  S.onKey = (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); togglePlay(); } };
  document.addEventListener('keydown', S.onKey);
  const frame = () => { if (cur !== S) return; S.frameRaf = requestAnimationFrame(frame); tick(); };
  S.frameRaf = requestAnimationFrame(frame);
  if (song.hasNotes) {
    idbGet('n:' + song.id).then((list) => { if (cur !== S || !list) return; S.act = buildAct(list); S.notes = true; startLive(); renderNow(true); }).catch(() => {});
  } else if (song.notes) { S.notes = song.notes; S.pf = song.notes.pf.split(';').map((x) => (x ? x.split(',').map(Number) : [])); S.bassEv = song.notes.bass; startLive(); }
  buildItems(); buildLyrics(); renderNow(true); applyViews(); renderLoop(); updateTr();
  if (!song.chords.length) S.el.now.replaceChildren(h('div', { class: 'meta' }, h('b', {}, 'Belum ada chord. '), h('span', { class: 'mut' }, 'Tempel chart dari situs chord (otomatis disinkron ke lirik), atau biarkan app mendengarkan lagunya.'), h('div', { class: 'row' }, h('button', { class: 'pill pri', onclick: () => openEditor(song, 'chart') }, '📋 Tempel chord chart'), h('button', { class: 'pill', onclick: listenAndDetect }, '🎧 Dengarkan (mic)'))));
}

function togglePlay() { const p = cur.player; if (!p.ready()) return; p.playing() ? p.pause() : p.play(); }
function setRate(r) {
  cur.rate = r; try { cur.player.rate(r); } catch {}
  cur.el.speedSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.r === r));
}
function transpose(d) { const s = cur.song; s.transpose = d === 0 ? 0 : Math.max(-11, Math.min(11, s.transpose + d)); saveSongs(); updateTr(); buildItems(); buildLyrics(); renderNow(true); }
function updateTr() {
  const t = cur.song.transpose; cur.el.trLabel.textContent = (t > 0 ? '+' : '') + t;
}
function renderLoop() {
  const l = cur.loop;
  cur.el.loopInfo.textContent = l.a == null ? '' : (l.on ? '🔁 ' : '') + 'A ' + fmtT(l.a) + (l.b != null ? ' → B ' + fmtT(l.b) : ' → (pilih B)');
}
function loopChord() {
  const S = cur, i = Math.max(0, S.idx); if (!S.items.length) return toast('Belum ada chord');
  const a = S.items[i].t, b = i + 1 < S.items.length ? S.items[i + 1].t : S.player.duration();
  S.loop = { a, b, on: true }; S.player.seek(a); S.player.play(); renderLoop();
}
function applyViews() { cur.el.lyr.hidden = !settings.views.lyrics; }

function buildItems() {
  const S = cur, s = S.song;
  S.items = s.chords.map((c, ix) => {
    const p = T.parse(c.name); if (!p) return null;
    let d = T.shift(p, s.transpose); if (settings.beginner) d = T.simplify(d);
    return { t: c.t, c: d, name: T.name(d), orig: c.name, ix, conf: c.c, alt: c.alt };
  }).filter(Boolean);
  S.idx = -2; // paksa render ulang
  const strip = S.el.strip;
  strip.replaceChildren(...S.items.map((it, i) => h('button', { class: 'chip' + (it.conf != null && it.conf < 0.3 ? ' unsure' : ''), onclick: () => { S.player.seek(it.t); } }, it.name + (it.conf != null && it.conf < 0.3 ? '?' : ''), h('small', {}, fmtT(it.t)))));
  strip.hidden = !S.items.length;
}

/* Jam mulus: pemutar (terutama YouTube di iOS) hanya memberi waktu secara kasar,
   jadi waktu diinterpolasi dengan jam lokal dan dikoreksi pelan-pelan. */
function clock(S) {
  const p = S.player, raw = p.time(), pn = performance.now();
  let c = S.clk; if (!c) c = S.clk = { t: raw, at: pn, raw };
  if (!p.playing()) { c.t = raw; c.at = pn; c.raw = raw; return raw; }
  const est = c.t + (pn - c.at) / 1000 * (S.rate || 1);
  if (raw !== c.raw) {
    const err = raw - est; c.raw = raw;
    c.t = Math.abs(err) > 0.35 ? raw : est + err * 0.3; c.at = pn;
    return c.t;
  }
  return est;
}
// waktu yang dipakai untuk memilih chord: maju sedikit (lead) supaya chord tampil SEBELUM dimainkan
const effT = (S, t) => t + (settings.lead || 0) - (S.song.chordOffset || 0);

function idxAt(t) {
  const it = cur.items; let lo = 0, hi = it.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (it[m].t <= t + 0.05) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}

function renderNow(force) {
  const S = cur; if (!S.items.length) { S.el.panels.replaceChildren(); return; }
  const i = Math.max(0, idxAt(effT(S, clock(S))));
  const it = S.items[i], nx = S.items[i + 1];
  const notes = T.pcs(it.c).map((p) => T.MAJN[p]).join(' – ');
  S.el.now.replaceChildren(
    h('div', { class: 'cur', style: 'color:' + ROOT }, it.name),
    h('div', { class: 'meta' },
      h('div', { class: 'notes' }, 'Nada: ' + notes + (it.c.bass != null && it.c.bass !== it.c.root ? ' · bass ' + T.MAJN[it.c.bass] : '')),
      h('div', { class: 'next' }, nx ? [h('span', {}, 'Berikutnya: '), h('b', { style: 'color:var(--tx);font-size:1.2em' }, nx.name), h('span', { class: 'cdt' }, '')] : 'Chord terakhir'),
      h('div', { class: 'cd' }, h('i')),
      h('div', { class: 'row', style: 'margin:8px 0 0' }, it.conf != null && it.conf < 0.3 ? h('span', { class: 'tag' }, 'kurang yakin') : null, h('button', { class: 'pill sm', onclick: () => fixChord(it.ix) }, '✎ Ubah chord ini')),
      settings.beginner && it.orig && T.name(T.shift(T.parse(it.orig), S.song.transpose)) !== it.name ? h('div', { class: 'mut small' }, 'Asli: ' + T.name(T.shift(T.parse(it.orig), S.song.transpose))) : null));
  S.cd = { bar: S.el.now.querySelector('.cd i'), txt: S.el.now.querySelector('.cdt'), a: it.t, b: nx ? nx.t : null, last: '' };
  const P = S.el.panels, v = settings.views, parts = [];
  const live = !!(S.notes && settings.liveNotes);
  if (live && S.live && !force && S.liveBuilt === [v.piano, v.bass].join()) { [...S.el.strip.children].forEach((c, k) => c.classList.toggle('on', k === i)); scrollStrip(S, i, false); S.idx = i; return; }
  S.liveBuilt = [v.piano, v.bass].join();
  S.live = null; let pTxt = null, bTxt = null;
  if (v.piano && live) { pTxt = h('div', { class: 'hint' }, 'Menunggu lagu diputar…'); parts.push(h('div', { class: 'panel' }, h('h3', {}, 'Piano / Keyboard', h('span', { class: 'tag' }, 'real time · perkiraan')), h('div', { html: pianoLiveSVG() }), pTxt)); }
  else if (v.piano) parts.push(h('div', { class: 'panel' }, h('h3', {}, 'Piano / Keyboard', h('span', { class: 'mut', style: 'text-transform:none;letter-spacing:0' }, 'kuning = root')), h('div', { html: pianoSVG(it.c) }), h('div', { class: 'hint' }, 'Tangan kanan: ' + notes + ' · kiri: ' + T.MAJN[it.c.bass != null ? it.c.bass : it.c.root])));
  if (v.guitar) { S.gpos = S.gpos || {}; const gk = T.name(it.c), g = guitarSVG(it.c, S.gpos[gk] || 0); const go = (d) => { S.gpos[gk] = (g.idx + d + g.n) % g.n; S.live ? (S.liveBuilt = '') : 0; renderNow(true); };
    parts.push(h('div', { class: 'panel' }, h('h3', {}, 'Gitar', g.simplified ? h('span', { class: 'tag' }, 'disederhanakan') : null), h('div', { html: g.svg, style: 'max-width:230px;margin:0 auto' }), g.n > 1 ? h('div', { class: 'row', style: 'justify-content:center;margin:2px 0' }, h('button', { class: 'pill sm', onclick: () => go(-1) }, '‹'), h('span', { class: 'mut small' }, 'Posisi ' + (g.idx + 1) + '/' + g.n), h('button', { class: 'pill sm', onclick: () => go(1) }, '›')) : null, h('div', { class: 'hint' }, 'Senar kiri→kanan: E A D G B e · angka = jari · kuning = root'))); }
  if (v.bass && live) { bTxt = h('div', { class: 'hint' }, 'Menunggu lagu diputar…'); parts.push(h('div', { class: 'panel' }, h('h3', {}, 'Bass', h('span', { class: 'tag' }, 'real time')), h('div', { html: bassLiveSVG() }), bTxt)); }
  else if (v.bass) { const b = bassPlan(it.c); const sn = ['E', 'A', 'D', 'G'][b.si]; parts.push(h('div', { class: 'panel' }, h('h3', {}, 'Bass'), h('div', { html: bassSVG(it.c) }), h('div', { class: 'hint' }, 'Root ' + T.MAJN[b.rootPc] + ' (senar ' + sn + ' fret ' + b.f + ') · pola dasar R – 5 – 8 – 5'))); }
  P.replaceChildren(...parts);
  if (live) S.live = { keys: new Map([...P.querySelectorAll('svg[aria-label="Piano real time"] rect[data-m]')].map((e) => [+e.dataset.m, e])), dots: [...P.querySelectorAll('svg[aria-label="Bass real time"] circle')], pTxt, bTxt, last: '' };
  [...S.el.strip.children].forEach((c, k) => c.classList.toggle('on', k === i));
  scrollStrip(S, i, force);
  S.idx = i;
}

function fixChord(ix) {
  const S = cur, song = S.song, c = song.chords[ix]; if (!c) return;
  const apply = (name) => { c.name = name; c.c = 1; delete c.alt; saveSongs(); closeSheet(); buildItems(); buildLyrics(); renderNow(true); toast('Diubah ke ' + name); };
  const root = h('select', {}, T.MAJN.map((n) => h('option', { value: n }, n)));
  const qual = h('select', {}, [['', 'mayor'], ['m', 'minor'], ['7', '7'], ['m7', 'm7'], ['maj7', 'maj7'], ['sus4', 'sus4'], ['sus2', 'sus2'], ['dim', 'dim']].map(([v, l]) => h('option', { value: v }, l)));
  const p0 = T.parse(c.name); if (p0) { root.value = T.MAJN[p0.root]; qual.value = ['', 'm', '7', 'm7', 'maj7', 'sus4', 'sus2', 'dim'].includes(p0.q) ? p0.q : ''; }
  const sameAll = h('input', { type: 'checkbox', id: 'fx-all' });
  const doApply = (name) => {
    if (sameAll.checked) { const old = c.name; song.chords.forEach((x) => { if (x.name === old) { x.name = name; x.c = 1; delete x.alt; } }); }
    apply(name);
  };
  openSheet([h('div', { class: 'row nowrap' }, h('h2', { class: 'grow' }, 'Ubah chord ' + c.name + ' di ' + fmtT(c.t)), h('button', { class: 'pill sm', onclick: closeSheet }, 'Batal')),
    c.alt && c.alt.length ? [h('div', { class: 'lab' }, 'Kemungkinan lain dari analisis'), h('div', { class: 'row' }, c.alt.map((a) => h('button', { class: 'chip', onclick: () => doApply(a) }, a)))] : null,
    h('div', { class: 'lab' }, 'Atau pilih sendiri'),
    h('div', { class: 'row' }, root, qual, h('button', { class: 'pill sm pri', onclick: () => doApply(root.value + qual.value) }, 'Terapkan')),
    h('label', { class: 'row nowrap', style: 'gap:10px' }, sameAll, h('span', { class: 'small' }, 'Ganti juga semua chord ' + c.name + ' lain di lagu ini')),
    h('div', { class: 'row' }, h('button', { class: 'pill sm danger', onclick: () => { song.chords.splice(ix, 1); saveSongs(); closeSheet(); buildItems(); buildLyrics(); renderNow(true); } }, 'Hapus chord ini'))]);
  $('#sheet').onclick = closeSheet;
}

function scrollStrip(S, i, force) {
  const ch = S.el.strip.children[i];
  if (ch) S.el.strip.scrollTo({ left: ch.offsetLeft - S.el.strip.clientWidth / 2 + ch.clientWidth / 2, behavior: force ? 'auto' : 'smooth' });
}

function buildLyrics() {
  const S = cur, s = S.song, box = S.el.lyr;
  const L = parseLyrics(s.lyricsRaw); S.lyrMode = L;
  const off = s.lyricOffset || 0;
  const head = h('div', { class: 'lyhead' },
    h('b', {}, 'Lirik'), h('span', { class: 'mut small grow' }, s.lyricsSrc || (L.lines.length ? 'manual' : '')),
    L.synced ? [h('span', { class: 'mut small' }, 'Geser'), h('div', { class: 'seg' },
      h('button', { onclick: () => { s.lyricOffset = +((s.lyricOffset || 0) - 0.5).toFixed(1); saveSongs(); buildLyrics(); } }, '−0.5'),
      h('button', { onclick: () => { s.lyricOffset = 0; saveSongs(); buildLyrics(); } }, (off > 0 ? '+' : '') + off + 's'),
      h('button', { onclick: () => { s.lyricOffset = +((s.lyricOffset || 0) + 0.5).toFixed(1); saveSongs(); buildLyrics(); } }, '+0.5'))] : null);
  if (!L.lines.length) {
    box.replaceChildren(head, h('div', { class: 'lybody' }, h('p', { class: 'mut' }, 'Belum ada lirik. Buka ✎ Edit → Lirik untuk mencari otomatis atau menempel manual.')));
    S.lyr = []; return;
  }
  if (!L.synced) { box.replaceChildren(head, h('div', { class: 'lybody' }, h('div', { class: 'plain' }, s.lyricsRaw))); S.lyr = []; return; }
  const lines = L.lines.map((l) => ({ t: l.t + off, text: l.text }));
  const lyrics = [], first = lines[0].t;
  const intro = S.items.filter((it) => it.t < first);
  if (intro.length) lyrics.push(h('div', { class: 'ln intro nochord' }, 'Intro: ' + intro.map((i) => i.name).join('  ')));
  lines.forEach((l, i) => {
    const end = i + 1 < lines.length ? lines[i + 1].t : l.t + 6, span = Math.max(0.5, end - l.t);
    const here = S.items.filter((it) => it.t >= l.t - 0.05 && it.t < end - 0.05);
    const el = h('div', { class: 'ln' + (here.length ? '' : ' nochord'), onclick: () => S.player.seek(l.t) },
      here.map((it) => h('span', { class: 'ch', 'data-t': it.t, style: `left:${Math.min(92, Math.max(0, (it.t - l.t) / span * 100))}%` }, it.name)),
      l.text || '♪');
    lyrics.push(el);
  });
  const body = h('div', { class: 'lybody' }, lyrics);
  box.replaceChildren(head, body);
  S.lyr = lines.map((l, i) => ({ t: l.t, el: lyrics[lyrics.length - lines.length + i] }));
  S.lyrIdx = -1; S.lyrBody = body;
}


/* Daftar nada [t, durasi, midi, amp] -> tabel nada aktif per 50 ms */
function buildAct(list) {
  const G = 0.05; let end = 0; for (const n of list) end = Math.max(end, n[0] + n[1]);
  const act = Array.from({ length: Math.ceil(end / G) + 2 }, () => []);
  for (const [t, d, m, a] of list) {
    const g0 = Math.max(0, Math.floor(t / G)), g1 = Math.min(act.length - 1, Math.floor((t + Math.max(0.06, d)) / G));
    for (let g = g0; g <= g1; g++) act[g].push([m, a]);
  }
  return { act, G };
}

function startLive() {
  const S = cur, NS = S.notes;
  const fold = (m) => { while (m > 83) m -= 12; while (m < 36) m += 12; return m; };
  const nm = (m) => T.MAJN[m % 12];
  const loop = () => {
    if (cur !== S) return;
    S.raf = requestAnimationFrame(loop);
    const L = S.live; if (!L) return;
    const t = clock(S);
    let pn, bm = -1;
    if (S.act) {
      const slot = S.act.act[Math.min(S.act.act.length - 1, Math.max(0, Math.floor(t / S.act.G)))] || [];
      let low = null; for (const x of slot) if (x[0] <= 55 && (!low || x[0] < low[0])) low = x;
      if (low) bm = low[0];
      pn = slot.filter((x) => x !== low && x[0] >= 40).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]);
    } else {
      const f = Math.max(0, Math.round((t - NS.win) / NS.hop));
      pn = S.pf[f] || [];
      const ev = S.bassEv; let lo = 0, hi = ev.length - 1, k = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (ev[mid][0] <= t + 0.02) { k = mid; lo = mid + 1; } else hi = mid - 1; }
      bm = k >= 0 && t <= ev[k][0] + ev[k][1] + 0.06 ? ev[k][2] : -1;
    }
    const key = pn.join(',') + '|' + bm;
    if (key === L.last) return;
    L.last = key;
    const on = new Set(pn.map(fold)), bk = bm >= 0 ? fold(bm) : -1;
    L.keys.forEach((el, m) => el.setAttribute('fill', m === bk ? ROOT : on.has(m) ? TONE : el.dataset.d));
    if (L.pTxt) L.pTxt.textContent = (bm >= 0 ? 'Bass ' + nm(bm) + ' · ' : '') + (pn.length ? 'Atas: ' + [...new Set(pn.map(nm))].join(' ') : 'tidak ada nada terdeteksi');
    let best = null;
    for (const d of L.dots) { if (bm >= 0 && +d.dataset.m === bm) { if (!best || +d.dataset.f < +best.dataset.f) best = d; d.setAttribute('opacity', '.22'); } else d.setAttribute('opacity', '0'); }
    if (best) best.setAttribute('opacity', '1');
    if (L.bTxt) L.bTxt.textContent = bm >= 0 ? 'Nada bass: ' + nm(bm) + (best ? ' (fret ' + best.dataset.f + ')' : '') : '—';
  };
  S.raf = requestAnimationFrame(loop);
}

function tick() {
  const S = cur; if (!S) return;
  const p = S.player; if (!p.ready()) return;
  const t = clock(S), now = performance.now();
  if (!S._ui || now - S._ui > 180) { // elemen yang tak perlu 60 fps
    S._ui = now;
    const d = p.duration();
    S.el.playBtn.textContent = p.playing() ? '⏸' : '▶';
    if (!S.dragging && d) { S.el.seek.value = Math.round(t / d * 1000); S.el.timeL.textContent = fmtT(t) + ' / ' + fmtT(d); }
    if (S.rate !== 1 && p.rate && p.playing() && !S._rated) { try { p.rate(S.rate); } catch {} S._rated = true; }
  }
  if (S.loop.on && S.loop.b != null && t >= S.loop.b) { p.seek(S.loop.a); S.clk = null; return; }
  const te = effT(S, t), i = idxAt(te);
  if (S.items.length && i !== S.idx && !(i < 0 && S.idx === 0)) renderNow(false);
  const cd = S.cd;
  if (cd && cd.bar) {
    if (cd.b != null) {
      const fr = Math.max(0, Math.min(1, (te - cd.a) / Math.max(0.05, cd.b - cd.a)));
      cd.bar.style.width = (fr * 100).toFixed(1) + '%';
      const left = Math.max(0, cd.b - te), txt = left < 10 ? ' · ' + left.toFixed(1) + 's' : '';
      if (txt !== cd.last && cd.txt) { cd.last = txt; cd.txt.textContent = txt; }
    } else cd.bar.style.width = '100%';
  }
  if (S.lyr.length) {
    let li = -1; for (let k = 0; k < S.lyr.length; k++) { if (S.lyr[k].t <= t + 0.1) li = k; else break; }
    if (li !== S.lyrIdx) {
      S.lyr.forEach((l, k) => l.el.classList.toggle('on', k === li));
      S.lyrIdx = li;
      const e = li >= 0 && S.lyr[li].el;
      if (e && S.lyrBody) S.lyrBody.scrollTo({ top: e.offsetTop - S.lyrBody.clientHeight / 3, behavior: 'smooth' });
    }
    if (S.hotIdx !== S.idx) {
      S.hotIdx = S.idx;
      const cur0 = S.items[S.idx];
      S.lyr.forEach((l) => l.el.querySelectorAll('.ch').forEach((c) => c.classList.toggle('hot', !!cur0 && +c.dataset.t === cur0.t)));
    }
  }
}

/* ---------- Editor chord & lirik ---------- */
function openEditor(song, tab) {
  tab = tab || 'chords';
  const body = h('div');
  const commit = () => { saveSongs(); if (cur && cur.song.id === song.id) { buildItems(); buildLyrics(); renderNow(true); } };
  const draw = () => {
    const tabs = h('div', { class: 'tabs' }, [['chords', 'Chord'], ['chart', 'Chart'], ['lyrics', 'Lirik'], ['info', 'Info']].map(([k, l]) =>
      h('button', { class: 'pill sm ' + (tab === k ? 'on' : ''), onclick: () => { tab = k; draw(); } }, l)));
    let pane;
    if (tab === 'chords') {
      const ta = h('textarea', { id: 'e-chords', placeholder: '0:00 Am\n0:04 F\n0:08 C\n0:12 G', spellcheck: 'false', autocapitalize: 'off' });
      ta.value = chordsToText(song.chords);
      const info = h('div', { class: 'mut small' });
      const sync = () => { const { out, bad } = parseChordText(ta.value); out.forEach((o) => { const old = song.chords.find((x) => Math.abs(x.t - o.t) < 0.06 && x.name === o.name); if (old && old.c != null) { o.c = old.c; o.alt = old.alt; } }); song.chords = out; commit(); info.textContent = out.length + ' chord' + (bad.length ? ' · ' + bad.length + ' baris diabaikan: ' + bad.slice(0, 2).join(' | ') : ''); };
      ta.addEventListener('input', sync); sync();
      const add = (name) => { const t = cur ? cur.player.time() : 0; ta.value = (ta.value.trim() ? ta.value.trimEnd() + '\n' : '') + fmtT(t, 1) + ' ' + name; sync(); ta.scrollTop = ta.scrollHeight; };
      const keyPc = (() => { const m = /^([A-G][b#]?)(m?)$/.exec(song.key || ''); const p = m && T.parse(m[1]); return p ? { root: p.root, minor: !!m[2] } : null; })();
      const dia = keyPc ? (keyPc.minor ? [[0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [8, ''], [10, ''], [7, '']] : [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [9, 'm'], [11, 'dim']]).map(([i, q]) => T.noteName((keyPc.root + i) % 12, q === 'm') + q) : [];
      const root = h('select', {}, T.MAJN.map((n) => h('option', { value: n }, n)));
      const qual = h('select', {}, [['', 'mayor'], ['m', 'minor'], ['7', '7'], ['m7', 'm7'], ['maj7', 'maj7'], ['sus4', 'sus4'], ['sus2', 'sus2'], ['dim', 'dim'], ['5', 'power (5)']].map(([v, l]) => h('option', { value: v }, l)));
      pane = h('div', {},
        h('p', { class: 'mut small' }, 'Format: menit:detik lalu chord. Contoh ', h('code', {}, '1:05.5 Am7/G'), '. Hasil langsung dipakai.'),
        cur && cur.song.id === song.id ? h('div', { class: 'note' }, 'Putar lagunya (sheet ini bisa ditutup kapan saja), lalu ketuk chord tepat saat berganti: waktu terisi otomatis dari posisi lagu sekarang.') : null,
        dia.length ? [h('div', { class: 'lab' }, 'Tandai cepat · kunci ' + song.key), h('div', { class: 'row' }, dia.map((n) => h('button', { class: 'chip', onclick: () => add(n) }, n)))] : h('div', { class: 'mut small' }, 'Isi kunci di tab Info agar tombol tandai cepat muncul.'),
        h('div', { class: 'row' }, root, qual, h('button', { class: 'pill sm pri', onclick: () => add(root.value + qual.value) }, 'Tandai')),
        ta, info,
        h('div', { class: 'row' }, h('button', { class: 'pill sm pri', onclick: () => { closeSheet(); listenAndDetect(); } }, '🎧 Dengarkan lewat mikrofon')),
        song.src.type === 'file' ? h('div', { class: 'row' }, h('button', { class: 'pill sm', onclick: async () => { const b = await idbGet(song.id); if (!b) return toast('File audio tidak ditemukan'); closeSheet(); runDetect(song, b); } }, 'Deteksi ulang otomatis')) : null,
        h('div', { class: 'row' }, h('button', { class: 'pill sm danger', onclick: () => { if (confirm('Hapus semua chord lagu ini?')) { song.chords = []; commit(); draw(); } } }, 'Kosongkan chord')));
    } else if (tab === 'chart') {
      const ta = h('textarea', { id: 'e-chart', style: 'min-height:220px', placeholder: '[Verse]\nAm        F\nLangit malam menyapa pelan\nC         G\nKita berjalan tanpa arah', spellcheck: 'false', autocapitalize: 'off' });
      ta.value = song.chartRaw || '';
      ta.addEventListener('input', () => { song.chartRaw = ta.value; saveSongs(); });
      const out = h('div', { class: 'mut small' });
      const L = parseLyrics(song.lyricsRaw);
      const run = () => {
        if (!L.synced) { out.textContent = 'Butuh lirik tersinkron (LRC). Cari dulu di tab Lirik.'; return; }
        if (!ta.value.trim()) { out.textContent = 'Tempel chart dulu.'; return; }
        const off = song.lyricOffset || 0;
        const r = ChartSync.align(ta.value, L.lines.map((l) => ({ t: l.t + off, text: l.text })));
        if (!r.chords.length) { out.textContent = 'Tidak ada baris yang cocok dengan lirik. Pastikan chart dan lirik untuk lagu/versi yang sama.'; return; }
        if (song.chords.length && !confirm('Ganti ' + song.chords.length + ' chord yang ada dengan hasil chart?')) return;
        song.chords = r.chords; commit();
        out.textContent = 'Terpasang ' + r.chords.length + ' chord. ' + r.matched + ' dari ' + r.total + ' baris lirik cocok dengan chart.' + (r.matched < r.total * 0.6 ? ' Banyak baris tidak cocok: cek versi lirik/chart, atau koreksi di tab Chord.' : '');
        toast('Chart tersinkron: ' + r.chords.length + ' chord');
      };
      pane = h('div', {},
        h('p', { class: 'mut small' }, 'Salin chart dari situs chord mana pun (format chord di atas lirik) lalu tempel. App mencocokkan tiap baris ke lirik tersinkron. Chorus yang hanya ditulis sekali dipakai untuk semua pengulangannya. Bagian instrumental tanpa lirik tidak bisa diberi waktu dan akan mengikuti baris berikutnya.'),
        !L.synced ? h('div', { class: 'note' }, 'Lirik tersinkron belum ada. Buka tab Lirik dan cari dulu.') : null,
        ta, h('div', { class: 'row' }, h('button', { class: 'pill pri', onclick: run }, 'Sinkronkan ke lirik')), out);
    } else if (tab === 'lyrics') {
      const ta = h('textarea', { id: 'e-lyr', placeholder: '[00:12.30] Baris pertama\n[00:16.80] Baris kedua', style: 'min-height:180px' });
      ta.value = song.lyricsRaw || '';
      ta.addEventListener('input', () => { song.lyricsRaw = ta.value; song.lyricsSrc = song.lyricsSrc && ta.dataset.edited ? song.lyricsSrc : song.lyricsSrc; commit(); });
      const q = h('input', { type: 'text', id: 'e-q', value: (cleanTitle(song.title) + ' ' + (song.artist || '')).trim() });
      const results = h('div');
      const find = async (btn) => {
        btn.disabled = true; btn.textContent = 'Mencari…'; results.replaceChildren();
        try {
          const res = await searchLyrics(q.value);
          if (!res.length) results.append(h('p', { class: 'mut' }, 'Tidak ketemu di LRCLIB. Coba ubah kata kunci, atau tempel manual di bawah.'));
          res.slice(0, 8).forEach((r) => results.append(h('button', { class: 'res', onclick: () => { song.lyricsRaw = r.syncedLyrics || r.plainLyrics; song.lyricsSrc = r.artistName + ' – ' + r.trackName + ' (LRCLIB)'; ta.value = song.lyricsRaw; commit(); toast('Lirik dipasang'); } },
            h('b', {}, r.trackName), h('div', { class: 'mut small' }, r.artistName + ' · ' + fmtT(r.duration) + (r.syncedLyrics ? ' · ✓ tersinkron' : ' · tanpa waktu')))));
        } catch (e) { results.append(h('p', { class: 'mut' }, 'Gagal mencari: ' + e.message + '. Periksa koneksi.')); }
        btn.disabled = false; btn.textContent = 'Cari lirik';
      };
      const btn = h('button', { class: 'pill sm pri', onclick: () => find(btn) }, 'Cari lirik');
      pane = h('div', {}, h('p', { class: 'mut small' }, 'Sumber: LRCLIB (komunitas, gratis). Cakupan lagu Indonesia & lagu baru belum lengkap. Durasi di hasil sebaiknya mirip durasi lagu Anda, karena waktu lirik mengikuti rekaman studio.'),
        h('div', { class: 'row nowrap' }, q, btn), results,
        h('label', { class: 'field' }, h('span', {}, 'Teks lirik (format LRC bertimestamp, atau teks biasa)'), ta));
    } else {
      const t = h('input', { type: 'text', id: 'e-title', value: song.title });
      const a = h('input', { type: 'text', id: 'e-artist', value: song.artist || '' });
      const k = h('select', { id: 'e-key' }, h('option', { value: '' }, '— belum diketahui —'), T.MAJN.flatMap((n, i) => [h('option', { value: n }, n + ' mayor'), h('option', { value: T.MINN[i] + 'm' }, T.MINN[i] + ' minor')]).filter((o, i, arr) => arr.findIndex((x) => x.value === o.value) === i));
      k.value = song.key || '';
      [t, a, k].forEach((el) => el.addEventListener('input', () => { song.title = t.value; song.artist = a.value; song.key = k.value; saveSongs(); if ($('#ttl') && cur) $('#ttl').textContent = song.title; }));
      pane = h('div', {}, h('label', { class: 'field' }, h('span', {}, 'Judul'), t), h('label', { class: 'field' }, h('span', {}, 'Artis'), a), h('label', { class: 'field' }, h('span', {}, 'Kunci lagu'), k),
        song.detect ? h('div', { class: 'mut small' }, 'Chord bertanda ? kurang diyakini analisis (' + song.chords.filter((c) => c.c != null && c.c < 0.3).length + ' dari ' + song.chords.length + '). Periksa yang itu dulu.') : null,
        h('div', { class: 'row' }, h('button', { class: 'pill sm danger', onclick: async () => { if (!confirm('Hapus lagu "' + song.title + '"?')) return; songs = songs.filter((s) => s.id !== song.id); saveSongs(); await idbDel(song.id); await idbDel('n:' + song.id); closeSheet(); showLibrary(); } }, 'Hapus lagu')));
    }
    body.replaceChildren(tabs, pane);
  };
  draw();
  openSheet([h('div', { class: 'row nowrap' }, h('h2', { class: 'grow' }, 'Edit lagu'), h('button', { class: 'pill sm', onclick: closeSheet }, 'Selesai')), body]);
  $('#sheet').onclick = null; // cegah tutup tak sengaja saat mengetik
}

/* ---------- Mulai ---------- */
$('#btnAdd').addEventListener('click', openAdd);
$('#btnLib').addEventListener('click', showLibrary);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
showLibrary();
