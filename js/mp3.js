// MP3 export: audio → channels at 44.1 kHz → MP3, encoded in a worker
// (mp3worker.js, which loads the vendored lamejs only when it's needed).

import { audioContext } from './audio.js';
import { N_ } from './i18n.js';

export const MP3_RATE = 44100;

/** Bitrates offered, kbps → label. */
export const MP3_QUALITIES = [
  { kbps: 128, label: N_('Standard'), hint: N_('smaller file, fine for sharing') },
  { kbps: 192, label: N_('High'), hint: N_('a good all-round choice') },
  { kbps: 320, label: N_('Best'), hint: N_('largest file') },
];

/** Rough size of an MP3 (bytes) of `seconds` at `kbps`. */
export const mp3Size = (seconds, kbps) => Math.round((seconds * kbps * 1000) / 8);

/** An audio Blob as at most two channels at 44.1 kHz: {channels, sampleRate}. */
export async function audioChannels(blob) {
  const buf = await audioContext().decodeAudioData(await blob.arrayBuffer());
  const n = Math.min(2, buf.numberOfChannels);
  if (buf.sampleRate === MP3_RATE) {
    return { channels: Array.from({ length: n }, (_, c) => buf.getChannelData(c).slice()), sampleRate: MP3_RATE };
  }
  const oc = new OfflineAudioContext(n, Math.ceil(buf.duration * MP3_RATE), MP3_RATE);
  const src = oc.createBufferSource();
  src.buffer = buf;
  src.connect(oc.destination);
  src.start(0);
  const out = await oc.startRendering();
  return { channels: Array.from({ length: n }, (_, c) => out.getChannelData(c)), sampleRate: MP3_RATE };
}

/** Encode channels (Float32Array, 1 or 2) as an MP3 Blob. onProgress(0..1). */
export function encodeMp3(channels, sampleRate, kbps, onProgress) {
  return new Promise((resolve, reject) => {
    let worker;
    try { worker = new Worker(new URL('./mp3worker.js', import.meta.url)); } catch (err) { reject(err); return; }
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.progress != null) { if (onProgress) onProgress(d.progress); return; }
      worker.terminate();
      if (d.error) reject(new Error(d.error));
      else resolve(new Blob(d.mp3, { type: 'audio/mpeg' }));
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'the MP3 encoder could not start')); e.preventDefault(); };
    worker.postMessage({ channels, sampleRate, kbps });
  });
}
