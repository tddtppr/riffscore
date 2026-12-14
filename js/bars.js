// Editing a score's bars and chords directly: delete, insert, keep a range,
// and put a chord on any beat. Used by compositions (scores without a
// recording behind them) and by blank-page backing tracks.

import { chordName } from './theory.js';
import { jamScore, specBeats, specProgression, progressionBars } from './progressions.js';

const EPS = 1e-6;
const same = (a, b) => a.root === b.root && a.quality === b.quality && (a.bass ?? -1) === (b.bass ?? -1);

/** Join neighbouring chords that are the same, and drop empty ones. */
function tidy(chords) {
  const out = [];
  for (const c of chords.filter((x) => x.dur > EPS).sort((x, y) => x.start - y.start)) {
    const last = out[out.length - 1];
    if (last && same(last, c) && Math.abs(last.start + last.dur - c.start) < EPS) last.dur += c.dur;
    else out.push({ ...c });
  }
  return out;
}

/** The same change to the melody and to every added part's notes. */
const eachLine = (score, fn) => ({
  notes: fn(score.notes),
  ...(score.parts ? { parts: score.parts.map((p) => ({ ...p, notes: fn(p.notes || []) })) } : {}),
});

/** Remove bars a..z (inclusive, 0-based). Later music moves up to close the gap. */
export function deleteBars(score, a, z) {
  const M = score.beatsPerBar, k = z - a + 1;
  if (a < 0 || z >= score.measures || k < 1 || k >= score.measures) return score;
  const s0 = a * M, e0 = (z + 1) * M, n = k * M;
  const lines = eachLine(score, (list) => {
    const notes = [];
    for (const nt of list) {
      const end = nt.start + nt.dur;
      if (nt.start < s0 - EPS) notes.push({ ...nt, dur: Math.min(end, s0) - nt.start });
      else if (nt.start >= e0 - EPS) notes.push({ ...nt, start: nt.start - n });
    }
    return notes;
  });
  const chords = [];
  for (const c of score.chords) {
    const end = c.start + c.dur;
    const before = Math.max(0, Math.min(end, s0) - c.start); // length kept before the cut
    const after = Math.max(0, end - Math.max(c.start, e0)); // length kept after it
    if (before + after <= EPS) continue;
    chords.push({ ...c, start: c.start < s0 ? c.start : Math.max(c.start, e0) - n, dur: before + after });
  }
  const repeats = (score.repeats || [])
    .filter((r) => r.end < a || r.start > z)
    .map((r) => (r.start > z ? { ...r, start: r.start - k, end: r.end - k } : r));
  return withBars({ ...score, ...lines, chords: tidy(chords), repeats }, score.measures - k);
}

/** Insert `count` empty bars before bar `at` (at = measures appends at the end). */
export function insertBars(score, at, count = 1) {
  const M = score.beatsPerBar, s0 = at * M, n = count * M;
  const lines = eachLine(score, (list) => list.map((nt) => (nt.start >= s0 - EPS ? { ...nt, start: nt.start + n } : { ...nt })));
  let chords = score.chords.map((c) => ({ ...c }));
  // The chord sounding just before the new bars rings on through them.
  const ringing = chords.find((c) => c.start < s0 - EPS && c.start + c.dur >= s0 - EPS);
  for (const c of chords) if (c !== ringing && c.start >= s0 - EPS) c.start += n;
  if (ringing) ringing.dur += n;
  else chords.push({ start: s0, dur: n, root: -1, quality: '' });
  chords = tidy(chords);
  const repeats = (score.repeats || []).map((r) => (r.start >= at ? { ...r, start: r.start + count, end: r.end + count }
    : r.end >= at ? { ...r, end: r.end + count } : r));
  return withBars({ ...score, ...lines, chords, repeats }, score.measures + count);
}

/** Keep only bars a..z. */
export function keepBars(score, a, z) {
  let sc = score;
  if (z < sc.measures - 1) sc = deleteBars(sc, z + 1, sc.measures - 1);
  if (a > 0) sc = deleteBars(sc, 0, a - 1);
  return sc;
}

/**
 * Move the chord that starts on beat `from` to beat `to`. The chord before it
 * rings on in its place (at the very start, there is no chord until `to`).
 */
export function moveChord(score, from, to) {
  const chords = score.chords.map((c) => ({ ...c })).sort((x, y) => x.start - y.start);
  const i = chords.findIndex((c) => Math.abs(c.start - from) < EPS);
  if (i < 0 || Math.abs(from - to) < EPS || to < 0 || to >= score.measures * score.beatsPerBar) return score;
  const c = chords[i], prev = chords[i - 1];
  if (prev && Math.abs(prev.start + prev.dur - c.start) < EPS) { prev.dur += c.dur; chords.splice(i, 1); }
  else chords[i] = { start: c.start, dur: c.dur, root: -1, quality: '' };
  const { start, dur, ...chord } = c;
  return setChordAt({ ...score, chords: tidy(chords) }, to, chord);
}

/** Put `chord` ({root, quality}; root -1 = no chord) on `beat`; it lasts until the next change. */
export function setChordAt(score, beat, chord) {
  const chords = score.chords.map((c) => ({ ...c }));
  const cur = chords.find((c) => beat >= c.start - EPS && beat < c.start + c.dur - EPS);
  const put = { root: chord.root, quality: chord.quality, bass: chord.bass != null && chord.bass !== chord.root ? chord.bass : undefined, edited: true };
  if (put.bass === undefined) delete put.bass;
  if (cur && Math.abs(cur.start - beat) < EPS) { delete cur.bass; Object.assign(cur, put); }
  else if (cur) {
    const end = cur.start + cur.dur;
    cur.dur = beat - cur.start;
    chords.push({ start: beat, dur: end - beat, ...put });
  } else {
    const total = score.measures * score.beatsPerBar;
    const next = chords.filter((c) => c.start > beat).sort((x, y) => x.start - y.start)[0];
    chords.push({ start: beat, dur: (next ? next.start : total) - beat, ...put });
  }
  return { ...score, chords: tidy(chords) };
}

function withBars(score, measures) {
  const M = score.beatsPerBar, total = measures * M;
  const spb = 60 / score.tempo;
  return {
    ...score,
    measures, autoMeasures: measures, audioMeasures: measures,
    beatTimes: Array.from({ length: total + 1 }, (_, i) => i * spb),
    ...eachLine(score, (list) => list.filter((n) => n.start < total - EPS).map((n) => ({ ...n, dur: Math.min(n.dur, total - n.start) }))),
    chords: score.chords.filter((c) => c.start < total - EPS).map((c) => ({ ...c, dur: Math.min(c.dur, total - c.start) })),
  };
}

/** A score with a new tempo (bars and beats unchanged). */
export function withTempo(score, tempo) {
  return withBars({ ...score, tempo }, score.measures);
}

// ---------- the same for blank-page recipes (chords stored as per-beat edits) ----------

/** Remove bars a..z from a blank-page spec. A chord picked inside the cut carries on after it. */
export function deleteSpecBars(spec, M, a, z) {
  const k = z - a + 1, s0 = a * M, e0 = (z + 1) * M;
  if (k < 1 || k >= spec.bars) return spec;
  const edits = {};
  let carried = null;
  for (const [b, name] of Object.entries(spec.edits || {}).sort((x, y) => x[0] - y[0])) {
    const beat = Number(b);
    if (beat < s0) edits[beat] = name;
    else if (beat < e0) carried = name;
    else edits[beat - k * M] = name;
  }
  if (carried && !(s0 in edits)) edits[s0] = carried;
  return { ...spec, bars: spec.bars - k, edits };
}

/** Insert `count` empty bars before bar `at` in a blank-page spec. */
export function insertSpecBars(spec, M, at, count = 1) {
  const edits = {};
  for (const [b, name] of Object.entries(spec.edits || {})) {
    const beat = Number(b);
    edits[beat >= at * M ? beat + count * M : beat] = name;
  }
  return { ...spec, bars: Math.min(128, spec.bars + count), edits };
}

/**
 * A backing-track spec played `times` times over, as one longer track that
 * sounds the same as looping it (used when a melody is recorded while the track
 * goes round). Standard progressions that fill whole passes of their pattern
 * cycle on by themselves; otherwise every chord of the later passes is written
 * out, so nothing shifts.
 */
export function repeatSpec(spec, times) {
  times = Math.max(1, Math.floor(times));
  if (times === 1) return spec;
  const M = specBeats(spec), T = spec.bars * M;
  const prog = specProgression(spec), patternBars = prog.bars ? progressionBars(prog).length : 0;
  const edits = {};
  const cycles = patternBars && spec.bars % patternBars === 0;
  if (cycles) {
    for (const [b, name] of Object.entries(spec.edits || {})) for (let k = 0; k < times; k++) edits[Number(b) + k * T] = name;
  } else {
    const sc = jamScore(spec);
    const at = (beat) => sc.chords.find((c) => beat >= c.start && beat < c.start + c.dur);
    for (const [b, name] of Object.entries(spec.edits || {})) edits[b] = name;
    // Write out every chord change of the first pass, and every place the
    // longer track's own pattern would start a chord, so the pattern can't
    // carry on differently from what was heard.
    const pattern = patternBars ? progressionBars(prog) : [];
    for (let k = 1; k < times; k++) {
      const beats = new Set(sc.chords.map((c) => c.start));
      for (let bar = 0; bar < spec.bars && pattern.length; bar++) {
        const p = pattern[(bar + k * spec.bars) % pattern.length];
        p.forEach((_, i) => beats.add(bar * M + (i * M) / p.length));
      }
      for (const b of beats) { const c = at(b); if (c) edits[b + k * T] = chordName(c, sc.key.fifths); }
    }
  }
  return { ...spec, bars: spec.bars * times, edits };
}
