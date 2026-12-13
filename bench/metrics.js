// Accuracy measures for the transcription benchmark. Pure functions: no DOM.
//
// Everything is compared in seconds of audio, not in beats, so a transcription
// with a different tempo, downbeat or number of bars can still be scored
// against the reference. The measures follow the usual MIREX / mir_eval
// conventions: chords are scored by time overlap; notes by onset and pitch.

import { QUALITY_BY_ID, bassPc, mod12 } from '../js/theory.js';

/** Time (s) of a fractional beat, from a score's beatTimes (extrapolated past the ends). */
export function beatToTime(beatTimes, b) {
  const n = beatTimes.length;
  if (n === 1) return beatTimes[0];
  if (b <= 0) return beatTimes[0] + b * (beatTimes[1] - beatTimes[0]);
  if (b >= n - 1) return beatTimes[n - 1] + (b - (n - 1)) * (beatTimes[n - 1] - beatTimes[n - 2]);
  const i = Math.floor(b);
  return beatTimes[i] + (b - i) * (beatTimes[i + 1] - beatTimes[i]);
}

/**
 * A score's chords and notes on the audio's clock:
 * {chords: [{t0, t1, root, quality, bass?}], notes: [{t0, t1, midi}]}.
 */
export function timeline(score) {
  const bt = score.beatTimes;
  const at = (b) => beatToTime(bt, b);
  return {
    chords: score.chords.map((c) => ({ t0: at(c.start), t1: at(c.start + c.dur), root: c.root, quality: c.quality || '', ...(c.bass != null ? { bass: c.bass } : {}) })),
    notes: score.notes.map((n) => ({ t0: at(n.start), t1: at(n.start + n.dur), midi: n.midi })),
  };
}

/** 'N' (no chord), 'maj', 'min', or null for chords the maj/min measure leaves out (sus, dim, power…). */
export function majMin(c) {
  if (!c || c.root < 0) return 'N';
  const iv = (QUALITY_BY_ID[c.quality || ''] || QUALITY_BY_ID['']).intervals.map(mod12);
  if (!iv.includes(7)) return null;
  if (iv.includes(4)) return 'maj';
  if (iv.includes(3)) return 'min';
  return null;
}

function chordAt(list, t) {
  // Lists are short (tens of chords): a linear scan is fine.
  for (const c of list) if (t >= c.t0 && t < c.t1) return c;
  return null;
}

/**
 * Chord accuracy over [from, to] seconds (default: the reference's span), sampled every `step` s.
 * root:   same root (or both no chord)
 * majmin: same root and same major/minor/no-chord class (time with other reference chords is left out)
 * exact:  same root, quality and bass note
 * Returns fractions 0–1, the seconds each was measured over, and the number of chord changes.
 */
export function chordScores(ref, est, { from, to, step = 0.01 } = {}) {
  const t0 = from ?? (ref.length ? ref[0].t0 : 0), t1 = to ?? (ref.length ? ref[ref.length - 1].t1 : 0);
  let n = 0, root = 0, exact = 0, mmN = 0, mm = 0;
  for (let t = t0 + step / 2; t < t1; t += step) {
    const r = chordAt(ref, t), e = chordAt(est, t);
    const rN = !r || r.root < 0, eN = !e || e.root < 0;
    n++;
    if (rN || eN) {
      if (rN && eN) { root++; exact++; }
    } else if (r.root === e.root) {
      root++;
      if ((r.quality || '') === (e.quality || '') && bassPc(r) === bassPc(e)) exact++;
    }
    const rc = majMin(r);
    if (rc) {
      mmN++;
      if (rc === majMin(e) && (rc === 'N' || r.root === e.root)) mm++;
    }
  }
  const changes = (list) => {
    let k = 0;
    const inside = list.filter((c) => c.t1 > t0 && c.t0 < t1);
    for (let i = 1; i < inside.length; i++) {
      const a = inside[i - 1], b = inside[i];
      if (a.root !== b.root || a.quality !== b.quality || bassPc(a) !== bassPc(b)) k++;
    }
    return k;
  };
  return {
    seconds: n * step,
    root: n ? root / n : 0,
    exact: n ? exact / n : 0,
    majmin: mmN ? mm / mmN : 0,
    majminSeconds: mmN * step,
    refChanges: changes(ref),
    estChanges: changes(est),
  };
}

/**
 * Note accuracy (mir_eval style, onsets only): a detected note matches a
 * reference note when their onsets are within `tol` seconds and the pitch is
 * the same. Each note matches at most once. `octave` also accepts the right
 * note name in the wrong octave, which shows how many misses are octave errors.
 * Returns {ref, est, hits, octaveHits}; use noteF() for precision/recall/F.
 */
export function noteScores(ref, est, { tol = 0.1 } = {}) {
  const match = (same) => {
    const pairs = [];
    ref.forEach((r, i) => est.forEach((e, j) => {
      const d = Math.abs(r.t0 - e.t0);
      if (d <= tol && same(r.midi, e.midi)) pairs.push([d, i, j]);
    }));
    pairs.sort((a, b) => a[0] - b[0]);
    const ur = new Set(), ue = new Set();
    let hits = 0;
    for (const [, i, j] of pairs) {
      if (ur.has(i) || ue.has(j)) continue;
      ur.add(i); ue.add(j); hits++;
    }
    return hits;
  };
  return {
    ref: ref.length,
    est: est.length,
    hits: match((a, b) => a === b),
    octaveHits: match((a, b) => mod12(a) === mod12(b)),
  };
}

/** Precision, recall and F-measure from (summed) noteScores counts. */
export function noteF({ ref, est, hits }) {
  const p = est ? hits / est : 0, r = ref ? hits / ref : 0;
  return { precision: p, recall: r, f: p + r ? (2 * p * r) / (p + r) : 0 };
}

/** 'ok' within 4 %, 'double' / 'half' for the classic octave errors, else 'wrong'. */
export function tempoVerdict(ref, est) {
  const near = (a, b) => Math.abs(a - b) <= 0.04 * b;
  if (near(est, ref)) return 'ok';
  if (near(est, ref * 2)) return 'double';
  if (near(est, ref / 2)) return 'half';
  return 'wrong';
}

/**
 * How close a detected key is (MIREX weights): same key 1, a fifth away 0.5,
 * relative major/minor 0.3, parallel major/minor 0.2, anything else 0.
 * Keys are {tonic, mode}.
 */
export function keyScore(ref, est) {
  if (ref.tonic === est.tonic && ref.mode === est.mode) return 1;
  if (ref.mode === est.mode && (mod12(est.tonic - ref.tonic) === 7 || mod12(est.tonic - ref.tonic) === 5)) return 0.5;
  if (ref.mode !== est.mode && mod12(est.tonic - ref.tonic) === (ref.mode === 'major' ? 9 : 3)) return 0.3;
  if (ref.mode !== est.mode && ref.tonic === est.tonic) return 0.2;
  return 0;
}

/**
 * Sum per-case results into one line. Chord measures are weighted by
 * duration; note counts are added up before computing F (micro average).
 */
export function summarize(rows) {
  const out = { cases: rows.length };
  const ch = rows.filter((r) => r.chords);
  if (ch.length) {
    const w = (k, wk = 'seconds') => {
      const tot = ch.reduce((s, r) => s + r.chords[wk], 0);
      return tot ? ch.reduce((s, r) => s + r.chords[k] * r.chords[wk], 0) / tot : 0;
    };
    const refC = ch.reduce((s, r) => s + r.chords.refChanges, 0), estC = ch.reduce((s, r) => s + r.chords.estChanges, 0);
    out.chords = { root: w('root'), majmin: w('majmin', 'majminSeconds'), exact: w('exact'), changeRatio: refC ? estC / refC : 0 };
  }
  const no = rows.filter((r) => r.notes && r.notes.ref);
  if (no.length) {
    const sum = (k) => no.reduce((s, r) => s + r.notes[k], 0);
    const c = { ref: sum('ref'), est: sum('est'), hits: sum('hits') };
    out.notes = { ...noteF(c), octaveF: noteF({ ...c, hits: sum('octaveHits') }).f };
  }
  const frac = (k, v) => {
    const xs = rows.filter((r) => r[k] != null);
    return xs.length ? xs.filter((r) => r[k] === v).length / xs.length : null;
  };
  out.tempo = frac('tempo', 'ok');
  out.meter = frac('meter', true);
  out.key = frac('key', true);
  out.align = frac('alignOk', true);
  const ks = rows.filter((r) => r.keyScore != null);
  out.keyScore = ks.length ? ks.reduce((t, r) => t + r.keyScore, 0) / ks.length : null;
  return out;
}
