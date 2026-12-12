// Runs feature extraction off the main thread.
import { extractFeatures } from './analysis.js';

self.onmessage = (e) => {
  const { samples, sampleRate, range } = e.data;
  try {
    const F = extractFeatures(samples, sampleRate, range);
    self.postMessage({ ok: true, F }, [F.rms.buffer, F.onset.buffer, F.pitch.buffer, F.clarity.buffer, F.chroma.buffer, F.bass.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) });
  }
};
