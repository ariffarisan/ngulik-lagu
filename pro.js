/* Analisis "Pro": model Basic Pitch (TensorFlow.js, jalan di perangkat) -> nada -> chord.
   Dimuat hanya saat dibutuhkan. Tidak ada audio yang dikirim ke mana pun. */
(function (root) {
  'use strict';
  let loading = null;
  function loadBundle() {
    if (root.BP) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'vendor/bp.bundle.js';
      s.onload = () => res();
      s.onerror = () => { loading = null; rej(new Error('model tidak bisa dimuat (offline?)')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  /* x22: Float32Array mono 22050 Hz. Hasil: {chords, key, noteList:[[t,d,midi,amp]], confidence} */
  async function analyze(x22, onProgress) {
    await loadBundle();
    const { tf, BasicPitch, outputToNotesPoly } = root.BP;
    try { await tf.setBackend('webgl'); await tf.ready(); } catch { await tf.setBackend('cpu'); await tf.ready(); }
    const bp = new BasicPitch('vendor/model/model.json');
    const fr = [], on = [];
    await bp.evaluateModel(x22, (f, o) => { for (const a of f) fr.push(a); for (const a of o) on.push(a); }, (p) => onProgress && onProgress(0.92 * p));
    const raw = outputToNotesPoly(fr, on, 0.3, 0.3, 5);
    const noteList = raw.map((n) => [+(n.startFrame * 256 / 22050).toFixed(3), +(n.durationFrames * 256 / 22050).toFixed(3), n.pitchMidi, +n.amplitude.toFixed(2)]);
    if (onProgress) onProgress(0.95);
    const dur = x22.length / 22050;
    const res = root.NoteChords.analyze(noteList.map(([t, d, m, a]) => ({ t, d, m, a })), dur);
    if (onProgress) onProgress(1);
    const conf = res.chords.length ? res.chords.reduce((s, c) => s + c.c, 0) / res.chords.length : 0;
    return { chords: res.chords, key: res.key, noteList, confidence: conf, duration: dur };
  }
  root.ProAnalyzer = { analyze };
})(window);
