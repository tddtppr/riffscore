// Transcription: turns extracted features into a simple score
// (tempo, meter, key, chord symbols and a quantized melody).

import { cosine, median, movingAverage, percentile } from './dsp.js';
import { CHORD_QUALITIES, INSTRUMENTS, detectKey, keyFromName, mod12, parseChord } from './theory.js';

/** Onset envelope: high-passed spectral flux, normalised to unit std. */
export function onsetEnvelope(F) {
  const n = F.nFrames;
  const ma = movingAverage(F.onset, Math.max(3, Math.round(0.25 / F.hop)));
  const o = new Float32Array(n);
  let s2 = 0;
  for (let i = 0; i < n; i++) { o[i] = Math.max(0, F.onset[i] - ma[i]); s2 += o[i] * o[i]; }
  const std = Math.sqrt(s2 / Math.max(1, n));
  if (std > 0) for (let i = 0; i < n; i++) o[i] /= std;
  return o;
}

/** Helpers to find where the music really starts and ends in a take. */
function playedSpan(F, o, gate) {
  const hop = F.hop, n = F.nFrames;
  const loud = Math.max(gate, percentile(F.rms, 0.95));
  const fr = (sec) => Math.max(1, Math.round(sec / hop));
  const mean = (a, b) => {
    let s = 0, c = 0;
    for (let f = Math.max(0, a); f < Math.min(n, b); f++) { s += F.rms[f]; c++; }
    return c ? s / c : 0;
  };
  const w = fr(0.25), lo = fr(0.1), hi = fr(0.3);
  /** A clear attack followed by sustained sound (a click or bump dies away almost at once). */
  const isAttack = (f) => {
    if (o[f] < 1.2) return false;
    for (let k = -3; k <= 3; k++) if (k && o[f + k] > o[f]) return false;
    // Soft notes count too (a quiet intro is still music): about 5% of the
    // take's loud level, as long as the note keeps sounding.
    return mean(f, f + w) >= Math.max(0.5 * gate, 0.05 * loud) && mean(f + lo, f + hi) >= Math.max(0.35 * gate, 0.03 * loud);
  };
  return { n, hop, fr, isAttack, mean, loud };
}

/**
 * Time (s) of the first real note or chord, skipping the tap on Record and
 * handling noise before it. Returns -1 if none is found.
 */
export function firstMusicalOnset(F, o, gate, from = 0) {
  const { n, hop, fr, isAttack } = playedSpan(F, o, gate);
  for (let f = Math.min(Math.max(fr(0.15), Math.round(from / hop)), n - 1); f < n - 3; f++) if (isAttack(f)) return f * hop;
  return -1;
}

/** Time (s) where loud, sustained sound first starts (at or after `from`). */
export function firstSustained(F, gate, from = 0) {
  const { n, hop, fr, mean, loud } = playedSpan(F, new Float32Array(F.nFrames), gate);
  const w = fr(0.3);
  for (let f = Math.max(0, Math.round(from / hop)); f < n - w; f++) if (mean(f, f + w) >= 0.25 * loud) return f * hop;
  return F.duration;
}

/**
 * Time (s) of the last real note or chord: a clear attack followed by sustained sound.
 * Skips short clicks (such as tapping Stop) and trailing noise. Returns -1 if none is found.
 */
export function lastMusicalOnset(F, o, gate) {
  const { n, hop, fr, isAttack } = playedSpan(F, o, gate);
  for (let f = n - fr(0.35) - 1; f >= 3; f--) if (isAttack(f)) return f * hop;
  return -1;
}

/** Time (s) where loud, sustained sound last stops (ignoring the final 0.35 s). */
export function lastSustained(F, gate) {
  const hop = F.hop, n = F.nFrames;
  const loud = Math.max(gate, percentile(F.rms, 0.95));
  const w = Math.max(1, Math.round(0.3 / hop)), tail = Math.max(1, Math.round(0.35 / hop));
  for (let f = n - tail - 1; f >= w; f--) {
    let m = 0;
    for (let k = f - w; k < f; k++) m += F.rms[k];
    if (m / w >= 0.25 * loud) return f * hop;
  }
  return 0;
}

/** Global tempo estimate (BPM) by autocorrelating the onset envelope. */
export function estimateTempo(oIn, hop) {
  const n = oIn.length;
  // Gaussian smoothing so peaks that straddle frames still line up at non-integer periods.
  const kern = [0.06, 0.24, 0.4, 0.24, 0.06];
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = -2; k <= 2; k++) s += (oIn[i + k] || 0) * kern[k + 2];
    o[i] = s;
  }
  const minLag = Math.max(1, Math.floor(60 / 220 / hop));
  const maxLag = Math.ceil(60 / 45 / hop);
  if (n < maxLag * 2) return 120;
  const mean = o.reduce((s, v) => s + v, 0) / n;
  const ac = new Float32Array(2 * maxLag + 2);
  for (let lag = minLag; lag < ac.length && lag < n; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += (o[i] - mean) * (o[i + lag] - mean);
    ac[lag] = s / (n - lag);
  }
  const scoreAt = (lag) => {
    const bpm = 60 / (lag * hop);
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 1.0) ** 2);
    return (ac[lag] + 0.5 * (ac[2 * lag] || 0)) * prior;
  };
  let best = minLag, bs = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const s = scoreAt(lag);
    if (s > bs) { bs = s; best = lag; }
  }
  let lag = best;
  if (best > minLag && best < maxLag) {
    const a = scoreAt(best - 1), b = bs, c = scoreAt(best + 1);
    const den = a - 2 * b + c;
    if (den < 0) lag = best + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den));
  }
  return 60 / (lag * hop);
}

/**
 * Beat times in seconds, extrapolated to cover [<=0, >=duration].
 * Dynamic-programming beat tracker (Ellis 2007), or a rigid grid when `rigid`.
 */
export function trackBeats(o, hop, { tempo, rigid = false, duration }) {
  const n = o.length;
  const P = 60 / tempo / hop; // period in frames
  let frames = [];
  const total = o.reduce((s, v) => s + v, 0);

  if (total > 0 && n > P * 2) {
    if (rigid) {
      let bestPhase = 0, bestScore = -Infinity;
      for (let ph = 0; ph < P; ph += 0.25) {
        let s = 0;
        for (let t = ph; t < n; t += P) {
          const i = Math.round(t);
          s += Math.max(o[i] || 0, 0.5 * (o[i - 1] || 0), 0.5 * (o[i + 1] || 0));
        }
        if (s > bestScore) { bestScore = s; bestPhase = ph; }
      }
      for (let t = bestPhase; t < n; t += P) frames.push(t);
    } else {
      const tight = 100;
      const lo = Math.max(1, Math.round(P / 2)), hi = Math.round(2 * P);
      const pen = new Float32Array(hi + 1);
      for (let d = lo; d <= hi; d++) pen[d] = -tight * Math.log(d / P) ** 2;
      const score = new Float32Array(n), back = new Int32Array(n).fill(-1);
      for (let t = 0; t < n; t++) {
        let best = -Infinity, bi = -1;
        for (let d = lo; d <= hi; d++) {
          const p = t - d;
          if (p < 0) break;
          const v = score[p] + pen[d];
          if (v > best) { best = v; bi = p; }
        }
        if (bi >= 0 && best > 0) { score[t] = o[t] + best; back[t] = bi; } else score[t] = o[t];
      }
      let t = n - 1, bs = -Infinity;
      for (let i = Math.max(0, n - Math.round(P)); i < n; i++) if (score[i] > bs) { bs = score[i]; t = i; }
      while (t >= 0) { frames.push(t); t = back[t]; }
      frames.reverse();
    }
  }

  let beats = frames.map((f) => f * hop);
  const Ps = beats.length >= 3 ? median(beats.slice(1).map((b, i) => b - beats[i])) : 60 / tempo;
  if (!beats.length) beats = [0];
  while (beats[0] > 0) beats.unshift(beats[0] - Ps);
  while (beats[beats.length - 1] < duration + Ps) beats.push(beats[beats.length - 1] + Ps);
  return beats;
}

/** Fractional beat index for time t (linear interpolation between beats). */
function makeBeatPos(beats) {
  return (t) => {
    let lo = 0, hi = beats.length - 1;
    if (t <= beats[0]) return (t - beats[0]) / (beats[1] - beats[0]);
    if (t >= beats[hi]) return hi + (t - beats[hi]) / (beats[hi] - beats[hi - 1]);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (beats[mid] <= t) lo = mid; else hi = mid;
    }
    return lo + (t - beats[lo]) / (beats[lo + 1] - beats[lo]);
  };
}

function zscore(a) {
  const n = a.length || 1;
  const m = a.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / n) || 1;
  return a.map((v) => (v - m) / sd);
}

/** Pick beats-per-bar and the phase of the downbeat from per-beat accents. */
export function detectMeter(accent, active, forced) {
  const firstActive = Math.max(0, active.indexOf(true));
  const evalM = (M) => {
    let best = { M, phase: 0, score: -Infinity };
    for (let p = 0; p < M; p++) {
      let s = 0, c = 0, all = 0, ca = 0;
      for (let i = 0; i < accent.length; i++) {
        if (!active[i]) continue;
        all += accent[i]; ca++;
        if (i % M === p) { s += accent[i]; c++; }
      }
      // Mild prior: recordings usually start on a downbeat.
      const v = (c ? s / c - all / ca : -Infinity) + (firstActive % M === p ? 0.3 : 0);
      if (v > best.score) best = { M, phase: p, score: v };
    }
    return best;
  };
  if (forced) return evalM(forced);
  const r4 = evalM(4), r3 = evalM(3); 
  const activeCount = active.filter(Boolean).length;
  if (activeCount < 9) return r4;
  return r3.score > r4.score + 0.25 ? r3 : r4;
}

const TEMPLATES = [];
for (let root = 0; root < 12; root++) {
  for (const q of CHORD_QUALITIES) {
    if (q.detect === false) continue;
    const v = new Float32Array(12);
    for (const iv of q.intervals) v[mod12(root + iv)] = 1;
    TEMPLATES.push({ root, quality: q.id, bias: q.bias, v });
  }
}

/** Viterbi decoding of chord labels over segments. */
export function decodeChords(segs) {
  const states = [...TEMPLATES, { root: -1, quality: '' }];
  const S = states.length;
  const emis = segs.map((seg) => {
    const out = new Float32Array(S);
    if (seg.silent) { out[S - 1] = 1; return out; }
    const c = Array.from(seg.chroma);
    const mn = Math.min(...c);
    const cc = c.map((v) => v - mn);
    const bmax = Math.max(...seg.bass) || 1;
    for (let s = 0; s < S - 1; s++) {
      const t = states[s];
      out[s] = cosine(cc, t.v) + t.bias + 0.15 * (seg.bass[t.root] / bmax);
    }
    out[S - 1] = 0.35;
    return out;
  });
  if (!emis.length) return [];
  const change = 0.08;
  let prev = Float32Array.from(emis[0]);
  const back = [];
  for (let i = 1; i < emis.length; i++) {
    let bestPrev = 0;
    for (let s = 1; s < S; s++) if (prev[s] > prev[bestPrev]) bestPrev = s;
    const cur = new Float32Array(S), bk = new Int32Array(S);
    for (let s = 0; s < S; s++) {
      const stay = prev[s], move = prev[bestPrev] - change;
      if (stay >= move) { cur[s] = stay + emis[i][s]; bk[s] = s; } else { cur[s] = move + emis[i][s]; bk[s] = bestPrev; }
    }
    back.push(bk);
    prev = cur;
  }
  let s = 0;
  for (let k = 1; k < S; k++) if (prev[k] > prev[s]) s = k;
  const path = [s];
  for (let i = back.length - 1; i >= 0; i--) { s = back[i][s]; path.push(s); }
  path.reverse();
  return path.map((k) => ({ root: states[k].root, quality: states[k].quality }));
}

/** Segment the pitch track into notes (times in seconds). */
export function extractNotes(F, o, gate) {
  const n = F.nFrames, hop = F.hop;
  const v = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    v[f] = F.pitch[f] > 0 && F.clarity[f] >= 0.8 && F.rms[f] >= gate ? F.pitch[f] : 0;
  }
  const sm = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    if (!v[f]) continue;
    const w = [];
    for (let k = -2; k <= 2; k++) if (v[f + k]) w.push(v[f + k]);
    sm[f] = w.length >= 3 ? median(w) : 0;
  }
  const isPeak = (f) => o[f] >= 2 && o[f] >= (o[f - 1] || 0) && o[f] >= (o[f + 1] || 0);

  const notes = [];
  let cur = null;
  const close = (endF) => {
    if (cur && (endF - cur.s) * hop >= 0.07) {
      notes.push({ t0: cur.s * hop, t1: endF * hop, midi: Math.round(median(cur.vals)) });
    }
    cur = null;
  };
  for (let f = 0; f < n; f++) {
    const m = sm[f];
    if (!m) { close(f); continue; }
    if (cur) {
      const ref = median(cur.vals.slice(-6));
      if (Math.abs(m - ref) > 0.75 || (isPeak(f) && f - cur.s >= 4)) close(f);
    }
    if (!cur) cur = { s: f, vals: [] };
    cur.vals.push(m);
  }
  close(n);
  return notes;
}

/** Quantise notes to a grid of `g` steps per beat, monophonic, in beats. */
export function quantizeNotes(raw, scorePos, g, maxBeats) {
  const maxU = Math.round(maxBeats * g);
  const q = raw
    .map((n) => {
      const s = Math.round(scorePos(n.t0) * g);
      let e = Math.round(scorePos(n.t1) * g);
      if (e <= s) e = s + 1;
      return { s, e, midi: n.midi, len: n.t1 - n.t0 };
    })
    .filter((n) => n.s >= 0 && n.s < maxU)
    .sort((a, b) => a.s - b.s || b.len - a.len);
  const out = [];
  for (const n of q) if (!out.length || out[out.length - 1].s !== n.s) out.push(n);
  for (let i = 0; i < out.length; i++) {
    const nx = out[i + 1];
    if (nx) {
      if (out[i].e > nx.s || nx.s - out[i].e <= 1) out[i].e = nx.s; // trim overlaps, close tiny gaps
    }
    out[i].e = Math.min(out[i].e, maxU);
  }
  return out.filter((n) => n.e > n.s).map((n) => ({ start: n.s / g, dur: (n.e - n.s) / g, midi: n.midi }));
}

export const DEFAULT_OPTIONS = {
  instrument: 'piano',
  tempo: 0, // 0 = auto
  rigid: false, // true when recorded against the metronome
  beatsPerBar: 0, // 0 = auto (3 or 4)
  barShift: 0, // manual downbeat adjustment, in beats
  grid: 2, // 2 = eighth notes, 4 = sixteenth notes
  chordRes: 'half', // 'beat' | 'half' | 'bar'
  melody: true,
  key: 'auto',
  chordEdits: {}, // { [startBeat]: "Am7" }
  notes: null, // hand-edited melody [{start, dur, midi}] (beats); replaces the detected one
  endBar: 0, // 0 = end automatically after the last note/chord; otherwise the number of bars to keep
  startOffset: 0, // bars added (negative) or skipped (positive) at the start, relative to the first note/chord
  repeats: [], // [{start, end, times}] repeat signs, in bars (0-based, inclusive)
  anchor: true, // bar 1 starts on the first note/chord (false: guess the downbeat from accents)
  skip: 0, // seconds at the start to ignore when looking for the first note (the countdown)
  beats: null, // fixed beat times (s) to use instead of tracking them: a recording cut by bars keeps its grid
};

const sameChord = (a, b) => {
  const bass = (c) => (c.bass != null && c.bass !== c.root ? c.bass : null);
  return a.root === b.root && (a.root < 0 || (a.quality === b.quality && bass(a) === bass(b)));
};

/**
 * Hand-picked chords over the detected ones. `edits` = {[beat]: name}: the
 * picked chord starts on that beat and lasts until the next change. One that
 * falls inside a chord splits it; one where nothing was detected (before the
 * first chord, after the last, in a gap) fills up to the next chord or the end.
 * The name '' removes the chord change on that beat, so the chord before it
 * rings on (that's how a chord is moved: removed here, picked there).
 * Neighbours that end up the same chord are merged into one.
 */
export function applyChordEdits(detected, edits, total) {
  const chords = detected.map((c) => ({ ...c }));
  const at = (beat) => chords.findIndex((c) => beat >= c.start - 1e-6 && beat < c.start + c.dur - 1e-6);
  for (const [k, edit] of Object.entries(edits || {}).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const beat = Number(k);
    if (!Number.isFinite(beat) || beat < 0 || beat >= total - 1e-6) continue;
    const i = at(beat);
    if (edit === '') {
      if (i < 0 || Math.abs(chords[i].start - beat) > 1e-6) continue; // no change starts here
      const prev = chords[i - 1];
      if (prev && Math.abs(prev.start + prev.dur - beat) < 1e-6) prev.dur += chords[i].dur;
      chords.splice(i, 1);
      continue;
    }
    const p = parseChord(edit);
    if (!p) continue;
    const picked = { root: p.root, quality: p.quality, ...(p.bass != null ? { bass: p.bass } : {}), edited: true };
    if (i < 0) {
      const next = chords.find((c) => c.start > beat);
      chords.push({ start: beat, dur: (next ? next.start : total) - beat, ...picked });
      chords.sort((a, b) => a.start - b.start);
      continue;
    }
    const c = chords[i];
    if (Math.abs(c.start - beat) < 1e-6) { delete c.bass; Object.assign(c, picked); }
    else {
      chords.splice(i + 1, 0, { start: beat, dur: c.start + c.dur - beat, ...picked });
      c.dur = beat - c.start;
    }
  }
  const out = [];
  for (const c of chords) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.start + last.dur - c.start) < 1e-6 && sameChord(last, c)) last.dur += c.dur;
    else out.push(c);
  }
  return out;
}

/** Keep repeats inside the score, sorted and non-overlapping. */
export function cleanRepeats(list, measures) {
  const out = [];
  for (const r of [...(list || [])].sort((a, b) => a.start - b.start)) {
    const start = Math.max(0, Math.round(r.start)), end = Math.min(measures - 1, Math.round(r.end));
    const times = Math.max(2, Math.min(16, Math.round(r.times) || 2));
    if (end < start || (out.length && start <= out[out.length - 1].end)) continue;
    out.push({ start, end, times });
  }
  return out;
}

/** Build a score from features. */
export function transcribe(F, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const inst = INSTRUMENTS[opts.instrument] || INSTRUMENTS.piano;
  const hop = F.hop;
  const o = onsetEnvelope(F);
  const gate = Math.max(1e-3, 0.1 * percentile(F.rms, 0.95));

  // --- Beats & tempo
  const fixed = Array.isArray(opts.beats) && opts.beats.length >= 4 ? opts.beats : null;
  const tempoIn = fixed ? 0 : opts.tempo > 0 ? opts.tempo : estimateTempo(o, hop);
  const beats = fixed || trackBeats(o, hop, { tempo: tempoIn, rigid: opts.rigid && opts.tempo > 0, duration: F.duration });
  const ibis = beats.slice(1).map((b, i) => b - beats[i]);
  const medIbi = median(ibis);
  const goodIbis = ibis.filter((d) => d > 0.6 * medIbi && d < 1.4 * medIbi);
  const tempo = opts.tempo > 0 ? opts.tempo : Math.round(60 / (goodIbis.reduce((a, b) => a + b, 0) / goodIbis.length));
  const beatPos = makeBeatPos(beats);

  // --- Per-beat features
  const nb = beats.length - 1;
  const beatChroma = [], beatBass = [], beatOnset = [], beatEnergy = [], beatBassOn = [], beatLoudOn = [];
  const bassE = new Float32Array(F.nFrames);
  for (let f = 0; f < F.nFrames; f++) for (let k = 0; k < 12; k++) bassE[f] += F.bass[f * 12 + k];
  // Log-ratio of level just after vs just before frame fb (accent strength).
  const riseAt = (arr, fb) => {
    let pre = 0, post = 0, np = 0;
    for (let f = fb - 4; f < fb; f++) if (f >= 0 && f < arr.length) { pre += arr[f]; np++; }
    for (let f = fb; f <= fb + 4; f++) if (f >= 0 && f < arr.length) post = Math.max(post, arr[f]);
    pre = np ? pre / np : 0;
    const eps = 1e-3 * (post + pre) + 1e-6;
    return Math.max(0, Math.log((post + eps) / (pre + eps)));
  };
  for (let i = 0; i < nb; i++) {
    const f0 = Math.max(0, Math.round(beats[i] / hop)), f1 = Math.min(F.nFrames, Math.round(beats[i + 1] / hop));
    const ch = new Float32Array(12), bs = new Float32Array(12);
    let en = 0, cnt = 0;
    for (let f = f0; f < f1; f++) {
      for (let k = 0; k < 12; k++) { ch[k] += F.chroma[f * 12 + k]; bs[k] += F.bass[f * 12 + k]; }
      en += F.rms[f]; cnt++;
    }
    const fb = Math.round(beats[i] / hop);
    let on = 0;
    for (let f = fb - 2; f <= fb + 2; f++) if (f >= 0 && f < F.nFrames) on = Math.max(on, o[f]);
    beatChroma.push(ch); beatBass.push(bs); beatOnset.push(on); beatEnergy.push(cnt ? en / cnt : 0);
    beatBassOn.push(riseAt(bassE, fb)); beatLoudOn.push(riseAt(F.rms, fb));
  }
  const active = beatEnergy.map((e) => e >= gate);
  const novelty = (arr) => arr.map((c, i) => {
    if (!i) return 0;
    const sa = c.reduce((a, b) => a + b, 0), sb = arr[i - 1].reduce((a, b) => a + b, 0);
    return sa > 0 && sb > 0 ? 1 - cosine(c, arr[i - 1]) : 0;
  });
  const zo = zscore(beatOnset), zn = zscore(novelty(beatChroma)), zb = zscore(beatBassOn), zl = zscore(beatLoudOn);
  const accent = zo.map((v, i) => 0.5 * v + zn[i] + zb[i] + zl[i]);

  // --- Meter & bar alignment
  const meter = detectMeter(accent, active, opts.beatsPerBar || 0);
  const M = meter.M;

  // Where the music starts: the first real attack after the countdown. A soft
  // first note we didn't catch as an attack still counts once it's sustained.
  const skip = Math.max(0, opts.skip || 0);
  const firstOn = firstMusicalOnset(F, o, gate, skip);
  const startRef0 = Math.min(firstOn >= 0 ? firstOn : F.duration, firstSustained(F, gate, skip));

  // Bar lines: by default bar 1 starts on that first note, which is what people
  // expect from a quick sketch. Guessing the downbeat from accents is unreliable
  // with even strumming. Bar lines ◀ ▶ (barShift) still adjusts it for pickups.
  let basePhase = meter.phase;
  if (opts.anchor && startRef0 < F.duration) {
    basePhase = ((Math.round(beatPos(startRef0)) % M) + M) % M;
  }
  const phase = (((basePhase + (opts.barShift || 0)) % M) + M) % M;

  // Trim leading/trailing silence to whole bars.
  let firstF = 0, lastF = F.nFrames - 1;
  while (firstF < F.nFrames && F.rms[firstF] < gate) firstF++;
  while (lastF > firstF && F.rms[lastF] < gate) lastF--;
  if (firstF >= F.nFrames) { firstF = 0; lastF = F.nFrames - 1; }
  const pos0 = (t) => beatPos(t) - phase;
  // Musical start: the bar holding the first real attack (half-beat tolerance, so
  // a slightly early downbeat still starts its own bar). Earlier sound — the tap
  // on Record, rustling, a count-off — is left out unless the user asks for it.
  const startRef = startRef0 < F.duration ? startRef0 : firstF * hop;
  const barOf = (t) => Math.floor((pos0(t) + 0.5) / M) * M;
  const autoOrigin = barOf(startRef);
  const minOrigin = Math.min(autoOrigin, barOf(0));
  const lastOn0 = lastMusicalOnset(F, o, gate);
  const maxOrigin = Math.max(autoOrigin, Math.floor((pos0(lastOn0 >= 0 ? lastOn0 : lastF * hop) + 0.35) / M) * M);
  const origin = Math.max(minOrigin, Math.min(maxOrigin, autoOrigin + Math.round(opts.startOffset || 0) * M));
  const scorePos = (t) => pos0(t) - origin;
  const rawIndex = (scoreBeat) => scoreBeat + origin + phase;

  // --- Musical end: the bar holding the last real attack. A final chord played on
  // (or just before) a downbeat gets that whole bar to ring. Anything after it
  // (the pause before tapping Stop, the tap itself, room noise) is trimmed.
  const lastOn = lastOn0;
  const endRef = lastOn >= 0 ? lastOn : lastF * hop;
  let autoMeasures = Math.max(1, Math.floor((scorePos(endRef) + 0.35) / M) + 1);
  // Safety net: if loud sound clearly carries on past that bar (a soft attack we
  // missed, or a long sustained note), keep it rather than cut real music.
  autoMeasures = Math.max(autoMeasures, Math.floor((scorePos(lastSustained(F, gate)) - M / 2) / M) + 1);
  const audioMeasures = Math.max(autoMeasures, Math.ceil((scorePos(F.duration) - 0.25) / M));
  const edited = opts.melody && Array.isArray(opts.notes);
  let measures = opts.endBar > 0 ? Math.min(opts.endBar, audioMeasures) : autoMeasures;
  if (edited && !(opts.endBar > 0)) {
    const editedEnd = opts.notes.reduce((m, n) => Math.max(m, n.start + n.dur), 0);
    measures = Math.max(measures, Math.ceil(editedEnd / M - 1e-6));
  }
  const endBeat = measures * M;

  // --- Melody
  let notes = [];
  if (edited) {
    notes = opts.notes.map((n) => ({ start: n.start, dur: n.dur, midi: n.midi }));
  } else if (opts.melody) {
    const raw = extractNotes(F, o, 0.5 * gate); // quieter notes count when their pitch is clear
    notes = quantizeNotes(raw, scorePos, opts.grid, endBeat + M);
  }
  notes = notes.filter((n) => n.start < endBeat - 1e-6).map((n) => ({ ...n, dur: Math.min(n.dur, endBeat - n.start) }));

  // --- Chords
  const L = opts.chordRes === 'beat' ? 1 : opts.chordRes === 'bar' ? M : M % 2 === 0 ? M / 2 : M;
  const nSeg = Math.ceil((measures * M) / L);
  const segs = [];
  for (let s = 0; s < nSeg; s++) {
    const ch = new Float32Array(12), bs = new Float32Array(12);
    let en = 0, cnt = 0;
    for (let b = s * L; b < (s + 1) * L; b++) {
      const i = rawIndex(b);
      if (i < 0 || i >= nb) continue;
      for (let k = 0; k < 12; k++) { ch[k] += beatChroma[i][k]; bs[k] += beatBass[i][k]; }
      en += beatEnergy[i]; cnt++;
    }
    segs.push({ chroma: ch, bass: bs, silent: !cnt || en / cnt < gate });
  }
  const labels = decodeChords(segs);
  const detected = [];
  labels.forEach((lab, s) => {
    const last = detected[detected.length - 1];
    if (last && last.root === lab.root && last.quality === lab.quality) last.dur += L;
    else detected.push({ start: s * L, dur: L, root: lab.root, quality: lab.quality });
  });
  while (detected.length > 1 && detected[detected.length - 1].root < 0) detected.pop();
  while (detected.length > 1 && detected[0].root < 0) detected.shift();
  // Hand-picked chords, by beat (see applyChordEdits).
  const chords = applyChordEdits(detected, opts.chordEdits, measures * M);

  // --- Key
  let key = opts.key !== 'auto' ? keyFromName(opts.key) : null;
  if (!key) {
    const hist = new Array(12).fill(0);
    for (let f = firstF; f <= lastF; f++) {
      let sum = 0;
      for (let k = 0; k < 12; k++) sum += F.chroma[f * 12 + k];
      if (sum > 0) for (let k = 0; k < 12; k++) hist[k] += F.chroma[f * 12 + k] / sum;
    }
    const tot = hist.reduce((a, b) => a + b, 0) || 1;
    for (let k = 0; k < 12; k++) hist[k] /= tot;
    const nTot = notes.reduce((a, n) => a + n.dur, 0) || 1;
    for (const n of notes) hist[mod12(n.midi)] += n.dur / nTot;
    for (const c of chords) if (c.root >= 0) hist[c.root] += (0.3 * c.dur) / (measures * M);
    key = detectKey(hist);
  }

  // --- Clef
  let clef = inst.clef;
  if (clef === 'auto') clef = notes.length && median(notes.map((n) => n.midi)) < 55 ? 'bass' : 'treble';

  // Time (s) of every score beat, so audio playback can be followed on the score.
  const timeAtRaw = (i) => {
    const n = beats.length;
    if (i < 0) return beats[0] + i * (beats[1] - beats[0]);
    if (i >= n) return beats[n - 1] + (i - n + 1) * (beats[n - 1] - beats[n - 2]);
    return beats[i];
  };
  const beatTimes = [];
  for (let j = 0; j <= measures * M; j++) beatTimes.push(Math.round(timeAtRaw(rawIndex(j)) * 1000) / 1000);

  return {
    tempo,
    beatsPerBar: M,
    beatTimes,
    beatGrid: beats, // every beat in the recording (s), the score's and the rest
    key,
    measures,
    autoMeasures,
    audioMeasures,
    startOffset: (origin - autoOrigin) / M, // effective, after clamping
    startExtraBars: (origin - minOrigin) / M, // bars of earlier audio that could be added back
    startTrimmed: Math.max(0, Math.round(timeAtRaw(rawIndex(0)) * 10) / 10), // seconds before the first bar
    repeats: cleanRepeats(opts.repeats, measures),
    // Seconds of recording after the end of the last bar (trimmed off).
    trimmed: Math.max(0, Math.round((F.duration - timeAtRaw(rawIndex(endBeat))) * 10) / 10),
    chords,
    notes,
    clef,
    transpose: inst.transpose,
    instrument: opts.instrument,
    slashes: !opts.melody,
    melodyEdited: opts.melody && Array.isArray(opts.notes),
  };
}

// ---------- A melody recorded over a backing track ----------
// The beat grid is known (it's the backing track's), so only the notes are
// detected. `beatTimes` are the score's beats on the recording's clock.

/** Notes (in beats) of a melody recorded against a known beat grid. */
export function transcribeMelody(F, { beatTimes, grid = 2 }) {
  const o = onsetEnvelope(F);
  const gate = Math.max(1e-3, 0.1 * percentile(F.rms, 0.95));
  const raw = extractNotes(F, o, 0.5 * gate);
  const total = beatTimes.length - 1;
  return quantizeNotes(raw, makeBeatPos(beatTimes), grid, total)
    .filter((n) => n.start < total - 1e-6)
    .map((n) => ({ start: n.start || 0, dur: Math.min(n.dur, total - n.start), midi: n.midi }));
}

/**
 * How far (seconds) the notes in a recording sit after the beat grid: the shift
 * that best lines up note attacks with beats and off-beats. Positive = the
 * recording is late (e.g. output/input latency not fully known), so the grid
 * should move later by that much. Searches ±`range` s, preferring small shifts.
 */
export function alignMelody(F, beatTimes, { range = 0.25, step = 0.005 } = {}) {
  const o0 = onsetEnvelope(F), hop = F.hop;
  // Attack strength, lightly smoothed (attacks are 1–2 frames wide), read between frames.
  const o = new Float32Array(o0.length);
  for (let i = 0; i < o.length; i++) o[i] = 0.25 * (o0[i - 1] || 0) + 0.5 * o0[i] + 0.25 * (o0[i + 1] || 0);
  const at = (t) => {
    const f = t / hop, i = Math.floor(f), w = f - i;
    return (1 - w) * (o[i] || 0) + w * (o[i + 1] || 0);
  };
  const points = [];
  for (let b = 0; b < beatTimes.length - 1; b++) {
    points.push([beatTimes[b], 1]);
    points.push([(beatTimes[b] + beatTimes[b + 1]) / 2, 0.5]);
  }
  let best = 0, bestScore = -Infinity, zero = 0;
  for (let d = -range; d <= range + 1e-9; d += step) {
    let s = 0;
    for (const [t, w] of points) s += w * at(t + d);
    s *= 1 - 0.25 * Math.abs(d) / range; // a mild pull towards no shift
    if (Math.abs(d) < step / 2) zero = s;
    if (s > bestScore) { bestScore = s; best = d; }
  }
  // Too little to go on (very few notes): keep the latency estimate.
  return bestScore > zero * 1.05 ? Math.round(best * 1000) / 1000 : 0;
}
