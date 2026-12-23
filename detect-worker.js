importScripts('detect-core.js');
self.onmessage = (e) => {
  try {
    const res = self.Detect.analyze(e.data.samples, e.data.sr, (p) => self.postMessage({ progress: p }));
    self.postMessage({ done: res });
  } catch (err) {
    self.postMessage({ error: String(err && err.message || err) });
  }
};
