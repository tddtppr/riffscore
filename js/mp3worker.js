// MP3 encoding off the main thread, with the vendored lamejs encoder (LGPL-3.0,
// see vendor/lamejs/README.md). A classic worker, so it can load that file.
//
// In:  {channels: [Float32Array] (1 or 2), sampleRate, kbps}
// Out: {progress: 0..1} now and then, then {mp3: [ArrayBuffer]} or {error}.

/* global lamejs */
importScripts('../vendor/lamejs/lame.min.js');

const BLOCK = 1152 * 32; // whole MP3 frames per call

function toInt16(f) {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const x = Math.max(-1, Math.min(1, f[i]));
    out[i] = x < 0 ? x * 0x8000 : x * 0x7fff;
  }
  return out;
}

onmessage = (e) => {
  try {
    const { channels, sampleRate, kbps } = e.data;
    const stereo = channels.length > 1;
    const enc = new lamejs.Mp3Encoder(stereo ? 2 : 1, sampleRate, kbps);
    const L = toInt16(channels[0]), R = stereo ? toInt16(channels[1]) : null;
    const out = [];
    let told = 0;
    for (let i = 0; i < L.length; i += BLOCK) {
      const chunk = stereo ? enc.encodeBuffer(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK)) : enc.encodeBuffer(L.subarray(i, i + BLOCK));
      if (chunk.length) out.push(chunk);
      const p = (i + BLOCK) / L.length;
      if (p - told >= 0.05) { told = p; postMessage({ progress: Math.min(1, p) }); }
    }
    const end = enc.flush();
    if (end.length) out.push(end);
    const buffers = out.map((a) => a.buffer.slice(a.byteOffset, a.byteOffset + a.byteLength));
    postMessage({ mp3: buffers }, buffers);
  } catch (err) {
    postMessage({ error: String((err && err.message) || err) });
  }
};
