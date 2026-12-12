// Small DSP toolkit: FFT, resampling, window functions, statistics.

/** In-place iterative radix-2 complex FFT. `re`/`im` length must be a power of two. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

/** Band-limited (windowed-sinc) resampling. */
export function resample(x, srIn, srOut) {
  if (srIn === srOut) return Float32Array.from(x);
  const ratio = srIn / srOut;
  const n = Math.floor(x.length / ratio);
  const y = new Float32Array(n);
  const fc = 0.45 * Math.min(1, 1 / ratio); // cutoff, cycles per input sample
  const half = 16;
  for (let i = 0; i < n; i++) {
    const pos = i * ratio;
    const c = Math.floor(pos);
    let acc = 0;
    const k0 = Math.max(0, c - half + 1), k1 = Math.min(x.length - 1, c + half);
    for (let k = k0; k <= k1; k++) {
      const t = pos - k;
      const u = 2 * fc * t;
      const sinc = u === 0 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u);
      const w = 0.5 + 0.5 * Math.cos((Math.PI * t) / half);
      acc += x[k] * 2 * fc * sinc * w;
    }
    y[i] = acc;
  }
  return y;
}

export function median(arr) {
  if (!arr.length) return 0;
  const s = Array.from(arr).sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

export function percentile(arr, q) {
  if (!arr.length) return 0;
  const s = Array.from(arr).sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

export function movingAverage(a, w) {
  const n = a.length, out = new Float32Array(n);
  const h = Math.floor(w / 2);
  let sum = 0, cnt = 0;
  // sliding window [i-h, i+h]
  for (let i = 0; i < Math.min(n, h); i++) { sum += a[i]; cnt++; }
  for (let i = 0; i < n; i++) {
    const add = i + h, rem = i - h - 1;
    if (add < n) { sum += a[add]; cnt++; }
    if (rem >= 0) { sum -= a[rem]; cnt--; }
    out[i] = sum / cnt;
  }
  return out;
}

export function cosine(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na > 0 && nb > 0 ? d / Math.sqrt(na * nb) : 0;
}
