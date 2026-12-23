// Feature extraction: turns raw audio into per-frame onset strength, chroma,
// bass chroma, RMS and a monophonic pitch estimate (McLeod Pitch Method).

import { fft, hann, resample } from './dsp.js';

export const SR = 22050;
export const HOP = 512; // ~23 ms
const N_CHROMA = 4096; // ~186 ms, good frequency resolution for chords
const N_ONSET = 1024; // ~46 ms, good time resolution for attacks
const N_PITCH = 2048; // ~93 ms, enough for ~40 Hz fundamentals

/**
 * @param {Float32Array} input mono samples
 * @param {number} sr sample rate of input
 * @param {{minF:number,maxF:number,a4?:number}} range pitch range to search, and the
 *   reference pitch the instrument is tuned to (A4 in Hz, 440 when left out)
 */
export function extractFeatures(input, sr, range = { minF: 50, maxF: 2000 }) {
  const a4 = range.a4 || 440;
  const x = resample(input, sr, SR);
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  if (peak > 0) for (let i = 0; i < x.length; i++) x[i] /= peak;

  const nFrames = Math.ceil(x.length / HOP);
  const get = (i) => (i >= 0 && i < x.length ? x[i] : 0);

  const rms = new Float32Array(nFrames);
  const onset = new Float32Array(nFrames);
  const pitch = new Float32Array(nFrames);
  const clarity = new Float32Array(nFrames);
  const chroma = new Float32Array(nFrames * 12);
  const bass = new Float32Array(nFrames * 12);

  const wO = hann(N_ONSET), wC = hann(N_CHROMA);
  const reO = new Float64Array(N_ONSET), imO = new Float64Array(N_ONSET);
  const reC = new Float64Array(N_CHROMA), imC = new Float64Array(N_CHROMA);
  const mag = new Float32Array(N_CHROMA / 2 + 1);
  const prevO = new Float32Array(N_ONSET / 2 + 1);
  const pitchBuf = {
    frame: new Float32Array(N_PITCH),
    re: new Float64Array(N_PITCH * 2),
    im: new Float64Array(N_PITCH * 2),
    nsdf: new Float32Array(N_PITCH),
  };
  const tauMin = Math.max(2, Math.floor(SR / range.maxF));
  const tauMax = Math.min(N_PITCH / 2, Math.ceil(SR / range.minF));

  for (let f = 0; f < nFrames; f++) {
    const c = f * HOP;

    let e = 0;
    for (let i = 0; i < N_PITCH; i++) {
      const v = get(c - N_PITCH / 2 + i);
      pitchBuf.frame[i] = v;
      e += v * v;
    }
    rms[f] = Math.sqrt(e / N_PITCH);

    // Onset: log-magnitude spectral flux
    for (let i = 0; i < N_ONSET; i++) { reO[i] = get(c - N_ONSET / 2 + i) * wO[i]; imO[i] = 0; }
    fft(reO, imO);
    let flux = 0;
    for (let k = 1; k <= N_ONSET / 2; k++) {
      const m = Math.log1p(100 * Math.hypot(reO[k], imO[k]));
      const d = m - prevO[k];
      if (d > 0) flux += d;
      prevO[k] = m;
    }
    onset[f] = flux;

    if (rms[f] < 1e-4) continue;

    // Chroma from spectral peaks
    for (let i = 0; i < N_CHROMA; i++) { reC[i] = get(c - N_CHROMA / 2 + i) * wC[i]; imC[i] = 0; }
    fft(reC, imC);
    let maxMag = 0;
    for (let k = 0; k <= N_CHROMA / 2; k++) {
      mag[k] = Math.hypot(reC[k], imC[k]);
      if (mag[k] > maxMag) maxMag = mag[k];
    }
    const floor = maxMag * 0.01;
    for (let k = 2; k < N_CHROMA / 2; k++) {
      const b = mag[k];
      if (b < floor || b <= mag[k - 1] || b < mag[k + 1]) continue;
      const a = mag[k - 1], cc = mag[k + 1];
      const den = a - 2 * b + cc;
      const delta = den !== 0 ? (0.5 * (a - cc)) / den : 0;
      const freq = ((k + delta) * SR) / N_CHROMA;
      if (freq < 50 || freq > 2000) continue;
      const midi = 69 + 12 * Math.log2(freq / a4);
      const pc = ((Math.round(midi) % 12) + 12) % 12;
      const w = Math.sqrt(b);
      chroma[f * 12 + pc] += w;
      if (freq < 260) bass[f * 12 + pc] += w;
    }

    // Pitch
    const p = mpm(pitchBuf, tauMin, tauMax);
    if (p.tau > 0) {
      pitch[f] = 69 + 12 * Math.log2(SR / p.tau / a4);
      clarity[f] = p.clarity;
    }
  }

  return { hop: HOP / SR, nFrames, duration: x.length / SR, rms, onset, pitch, clarity, chroma, bass };
}

/** McLeod Pitch Method on one frame; returns fractional period in samples. */
function mpm(buf, tauMin, tauMax) {
  const { frame, re, im, nsdf } = buf;
  const W = frame.length, n = re.length;
  re.fill(0); im.fill(0);
  for (let i = 0; i < W; i++) re[i] = frame[i];
  fft(re, im);
  for (let i = 0; i < n; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
  fft(re, im); // power spectrum is real & symmetric, so forward FFT == inverse (up to 1/n)

  let m = 0;
  for (let i = 0; i < W; i++) m += 2 * frame[i] * frame[i];
  for (let tau = 0; tau < tauMax + 2 && tau < W; tau++) {
    if (tau > 0) m -= frame[tau - 1] * frame[tau - 1] + frame[W - tau] * frame[W - tau];
    nsdf[tau] = m > 1e-9 ? (2 * re[tau]) / n / m : 0;
  }

  const limit = Math.min(tauMax + 1, W - 1);
  let tau = 1;
  while (tau < limit && nsdf[tau] > 0) tau++;
  const peaks = [];
  while (tau < limit) {
    while (tau < limit && nsdf[tau] <= 0) tau++;
    let best = -1, bi = -1;
    while (tau < limit && nsdf[tau] > 0) {
      if (nsdf[tau] > best) { best = nsdf[tau]; bi = tau; }
      tau++;
    }
    if (bi >= tauMin) peaks.push(bi);
  }
  if (!peaks.length) return { tau: 0, clarity: 0 };
  let max = 0;
  for (const p of peaks) max = Math.max(max, nsdf[p]);
  const pick = peaks.find((p) => nsdf[p] >= 0.9 * max);
  const a = nsdf[pick - 1], b = nsdf[pick], c = nsdf[pick + 1];
  const den = a - 2 * b + c;
  const delta = den !== 0 ? (0.5 * (a - c)) / den : 0;
  return { tau: pick + Math.max(-0.5, Math.min(0.5, delta)), clarity: b };
}
