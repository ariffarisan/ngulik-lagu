importScripts('detect-core.js');
self.onmessage = (e) => {
  try {
    const x = e.data.samples, sr = e.data.sr;
    const res = self.Detect.analyze(x, sr, (p) => self.postMessage({ progress: 0.5 * p }));
    if (e.data.notes !== false) res.notes = self.Detect.analyzeNotes(x, sr, (p) => self.postMessage({ progress: 0.5 + 0.5 * p }));
    self.postMessage({ done: res });
  } catch (err) {
    self.postMessage({ error: String(err && err.message || err) });
  }
};
