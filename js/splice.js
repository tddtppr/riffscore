// Cutting bars out of the middle of a recording. The audio is cut a moment
// before the bar lines (so a strum that lands a little early on the next bar
// stays whole) and joined with a short crossfade. The result is a new take: it
// keeps the recording's beat grid, cut the same way, so its bars, bar 1, chord
// edits and any added melody stay where they were. Pure: no DOM, no audio API.

import { chordName } from './theory.js';

export const CUT_LEAD = 0.03; // s before the bar lines
export const CUT_FADE = 0.012; // s of crossfade across the join

/** The stretch of the recording (s) that bars a..z (0-based, inclusive) cover. */
export function cutTimes(score, a, z) {
  const M = score.beatsPerBar, bt = score.beatTimes;
  return [Math.max(0, bt[a * M] - CUT_LEAD), Math.max(0, bt[(z + 1) * M] - CUT_LEAD)];
}

/** Where a moment of the recording ends up once [t0, t1) is cut out (null: it was cut). */
export const afterCut = (t, t0, t1) => (t < t0 ? t : t >= t1 ? t - (t1 - t0) : null);

/** `channels` (Float32Arrays) with [t0, t1) s cut out and the join crossfaded. */
export function spliceChannels(channels, sampleRate, t0, t1, fade = CUT_FADE) {
  const n = channels[0].length;
  const i0 = Math.max(0, Math.min(n, Math.round(t0 * sampleRate)));
  const i1 = Math.max(i0, Math.min(n, Math.round(t1 * sampleRate)));
  const f = Math.max(0, Math.min(Math.round(fade * sampleRate), i0, i1 - i0));
  return channels.map((ch) => {
    const out = new Float32Array(n - (i1 - i0));
    out.set(ch.subarray(0, i0 - f));
    // The kept sound before the cut fades out while the sound leading into the
    // kept part after it fades in, so the join doesn't click.
    for (let k = 0; k < f; k++) {
      const g = (k + 0.5) / f;
      out[i0 - f + k] = ch[i0 - f + k] * Math.cos((g * Math.PI) / 2) + ch[i1 - f + k] * Math.sin((g * Math.PI) / 2);
    }
    out.set(ch.subarray(i1), i0);
    return out;
  });
}

/** Notes (in beats) with beats s0..e0 removed: later ones move up by e0 − s0. */
function cutNotes(notes, s0, e0) {
  if (!Array.isArray(notes)) return notes;
  const out = [];
  for (const n of notes) {
    if (n.start < s0 - 1e-6) out.push({ ...n, dur: Math.min(n.start + n.dur, s0) - n.start });
    else if (n.start >= e0 - 1e-6) out.push({ ...n, start: n.start - (e0 - s0) });
  }
  return out;
}

/**
 * Settings for the recording with bars a..z cut out of `score` (made from
 * `settings`), and the cut itself. `melodyStart`: where an added melody's
 * audio starts in the recording (s), if there is one.
 * Returns {settings, cut: [t0, t1], melodyCut: [m0, m1] | null}.
 */
export function cutSettings(settings, score, a, z, { melodyStart = null } = {}) {
  const M = score.beatsPerBar, k = z - a + 1, s0 = a * M, e0 = (z + 1) * M;
  const [t0, t1] = cutTimes(score, a, z);
  const grid = score.beatGrid || score.beatTimes;
  const beats = grid.map((t) => afterCut(t, t0, t1)).filter((t) => t != null).map((t) => Math.round(t * 1e4) / 1e4);

  // Chord picks: later ones move up. A chord picked inside the cut that is
  // still sounding where the cut ends carries on from the join, unless
  // another pick starts there.
  const chordEdits = {};
  let lastInside = null;
  for (const [b, name] of Object.entries(settings.chordEdits || {}).sort((x, y) => x[0] - y[0])) {
    const beat = Number(b);
    if (beat < s0) chordEdits[beat] = name;
    else if (beat >= e0) chordEdits[beat - k * M] = name;
    else lastInside = beat;
  }
  const ring = (score.chords || []).find((c) => c.start < e0 - 1e-6 && c.start + c.dur > e0 + 1e-6);
  if (ring && lastInside != null && lastInside >= ring.start - 1e-6 && !(s0 in chordEdits)) {
    chordEdits[s0] = chordName(ring, score.key?.fifths ?? 0);
  }

  const repeats = (settings.repeats || [])
    .filter((r) => r.end < a || r.start > z)
    .map((r) => (r.start > z ? { ...r, start: r.start - k, end: r.end - k } : r));

  const next = {
    ...settings,
    beats,
    beatsPerBar: M,
    // The key stays as it was (detected again on less music, it could change the spelling).
    key: settings.key && settings.key !== 'auto' ? settings.key : score.key?.name || 'auto',
    chordEdits,
    notes: cutNotes(settings.notes, s0, e0),
    repeats,
    endBar: settings.endBar > 0 ? Math.max(1, settings.endBar - k) : 0,
  };
  let melodyCut = null;
  if (settings.overdub && melodyStart != null) {
    // The melody's audio starts at melodyStart in the recording: cut the same moments out of it.
    melodyCut = [Math.max(0, t0 - melodyStart), Math.max(0, t1 - melodyStart)];
    const moved = (melodyStart < t0 ? melodyStart : melodyStart >= t1 ? melodyStart - (t1 - t0) : t0) - melodyStart;
    const od = settings.overdub;
    next.overdub = { ...od, start: od.start + moved };
    for (const key of ['notes', 'detected']) if (Array.isArray(od[key])) next.overdub[key] = cutNotes(od[key], s0, e0);
  }
  return { settings: next, cut: [t0, t1], melodyCut };
}
