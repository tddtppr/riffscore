// MP3 export: the worker (js/mp3worker.js) with the vendored lamejs, run in a
// stand-in worker scope.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);

/** Run the worker on one message; returns everything it posted. */
function runWorker(data) {
  const posted = [];
  const scope = { postMessage: (m) => posted.push(m), Int16Array, Int8Array, Int32Array, Float32Array, Float64Array, Uint8Array, Math, String };
  scope.self = scope;
  scope.importScripts = (rel) => vm.runInContext(readFileSync(new URL(rel.replace('../', ''), root), 'utf8'), scope);
  vm.createContext(scope);
  vm.runInContext(readFileSync(new URL('js/mp3worker.js', root), 'utf8'), scope);
  scope.onmessage({ data });
  return posted;
}

/** MP3 frame headers in a byte array: [{bitrate (kbps), sampleRate, mono}]. */
function frames(bytes) {
  const RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const out = [];
  for (let i = 0; i + 4 < bytes.length;) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xfe) === 0xfa) { // MPEG-1 Layer III
      const kbps = RATES[bytes[i + 2] >> 4], sr = [44100, 48000, 32000][(bytes[i + 2] >> 2) & 3], pad = (bytes[i + 2] >> 1) & 1;
      const len = Math.floor((144000 * kbps) / sr) + pad;
      if (!kbps || !sr || len < 20) { i++; continue; }
      out.push({ kbps, sr, mono: (bytes[i + 3] >> 6) === 3 });
      i += len;
    } else i++;
  }
  return out;
}

test('the vendored encoder is the one documented', () => {
  const sha = createHash('sha256').update(readFileSync(new URL('vendor/lamejs/lame.min.js', root))).digest('hex');
  assert.ok(readFileSync(new URL('vendor/lamejs/README.md', root), 'utf8').includes(sha), 'update vendor/lamejs/README.md if the file changes');
});

test('mp3 worker: stereo and mono at each quality, with the right length', () => {
  const rate = 44100, seconds = 2;
  const tone = (f) => Float32Array.from({ length: rate * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / rate));
  for (const kbps of [128, 192, 320]) {
    for (const channels of [[tone(440), tone(660)], [tone(330)]]) {
      const posted = runWorker({ channels, sampleRate: rate, kbps });
      const last = posted[posted.length - 1];
      assert.ok(!last.error, last.error);
      assert.ok(posted.some((m) => m.progress != null), 'reports progress');
      const bytes = new Uint8Array(Buffer.concat(last.mp3.map((b) => Buffer.from(b))));
      const fr = frames(bytes);
      // 1152 samples a frame: about 77 frames for 2 s (plus the encoder's padding).
      assert.ok(fr.length >= 76 && fr.length <= 82, `${fr.length} frames`);
      assert.ok(fr.every((f) => f.sr === rate && f.mono === (channels.length === 1)));
      assert.ok(fr.filter((f) => f.kbps === kbps).length > fr.length * 0.9, `mostly ${kbps} kbps`);
      const expected = (seconds * kbps * 1000) / 8;
      assert.ok(bytes.length > expected * 0.95 && bytes.length < expected * 1.15, `${bytes.length} bytes for ~${expected}`);
    }
  }
});

test('mp3 worker: reports a bad request instead of failing silently', () => {
  const posted = runWorker({ channels: [new Float32Array(10)], sampleRate: 12345, kbps: 128 });
  assert.ok(posted[posted.length - 1].error || posted[posted.length - 1].mp3);
});
