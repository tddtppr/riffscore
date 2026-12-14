// Lays a score out into measures of notated events (shared by the SVG
// renderer and the MusicXML exporter). Units: DIV per beat (16th notes).

export const DIV = 4;

const DUR_TYPES = [
  [16, 'whole', 0], [12, 'half', 1], [8, 'half', 0], [6, 'quarter', 1],
  [4, 'quarter', 0], [3, 'eighth', 1], [2, 'eighth', 0], [1, '16th', 0],
];

/** Split a duration (starting at `start` within the bar) into notatable pieces. */
export function splitDuration(start, dur) {
  const out = [];
  let s = start, rem = dur;
  while (rem > 0) {
    let maxLen = rem;
    if (s % DIV !== 0) maxLen = Math.min(maxLen, DIV - (s % DIV)); // don't hide the beat
    else if (s % (2 * DIV) !== 0) maxLen = Math.min(maxLen, 6); // no half notes on weak beats
    const [d, type, dots] = DUR_TYPES.find(([len]) => len <= maxLen);
    out.push({ start: s, dur: d, type, dots });
    s += d; rem -= d;
  }
  return out;
}

export function layoutMeasures(score) {
  const mu = score.beatsPerBar * DIV;
  const notes = score.notes
    .map((n, i) => ({ s: Math.round(n.start * DIV), e: Math.round((n.start + n.dur) * DIV), midi: n.midi, i }))
    .filter((n) => n.e > n.s)
    .sort((a, b) => a.s - b.s);

  const measures = [];
  for (let m = 0; m < score.measures; m++) {
    const ms = m * mu, me = ms + mu;
    const events = [];
    let cursor = ms;
    const pushRest = (from, to) => {
      for (const p of splitDuration(from - ms, to - from)) events.push({ kind: 'rest', ...p });
    };
    for (const n of notes) {
      if (n.e <= ms || n.s >= me) continue;
      const s = Math.max(n.s, ms, cursor), e = Math.min(n.e, me);
      if (e <= s) continue;
      if (s > cursor) pushRest(cursor, s);
      const pieces = splitDuration(s - ms, e - s);
      pieces.forEach((p, i) => {
        events.push({
          kind: 'note',
          midi: n.midi,
          i: n.i, // index into score.notes
          ...p,
          tieStop: i > 0 || (i === 0 && n.s < ms),
          tieStart: i < pieces.length - 1 || (i === pieces.length - 1 && n.e > me),
        });
      });
      cursor = e;
    }
    const empty = cursor === ms;
    if (empty) events.push({ kind: 'rest', start: 0, dur: mu, type: 'whole', dots: 0, measureRest: true });
    else if (cursor < me) pushRest(cursor, me);

    const chords = score.chords
      .filter((c) => c.start * DIV >= ms && c.start * DIV < me)
      .map((c) => ({ ...c, pos: c.start * DIV - ms }));
    measures.push({ index: m, events, chords, empty });
  }
  return measures;
}

/**
 * Playing order with repeats unrolled: [{from, to, at}] in beats, where `at` is
 * when (in played beats) the stretch of score from `from` to `to` starts.
 */
export function playSegments(score) {
  const M = score.beatsPerBar, total = score.measures * M;
  const segs = [];
  let pos = 0, at = 0;
  const push = (from, to) => {
    if (to <= from) return;
    const last = segs[segs.length - 1];
    if (last && last.to === from) last.to = to; else segs.push({ from, to, at });
    at += to - from;
  };
  for (const r of score.repeats || []) {
    push(pos, r.start * M);
    for (let k = 0; k < r.times; k++) {
      // Each pass is its own segment, so the jump back isn't merged away.
      segs.push({ from: r.start * M, to: (r.end + 1) * M, at });
      at += (r.end + 1 - r.start) * M;
    }
    pos = (r.end + 1) * M;
  }
  push(pos, total);
  return segs;
}

/** Time (s in the audio) of beat `b`, from a score's beatTimes; extrapolated outside them. */
export function beatToTime(bt, b, tempo = 120) {
  if (!bt || bt.length < 2) return b * (60 / tempo);
  const i = Math.max(0, Math.min(bt.length - 2, Math.floor(b)));
  return bt[i] + (b - i) * (bt[i + 1] - bt[i]);
}

/** Beat at time `t` (s in the audio): the inverse of beatToTime. */
export function timeToBeat(bt, t, tempo = 120) {
  if (!bt || bt.length < 2) return t / (60 / tempo);
  if (t < bt[0]) return (t - bt[0]) / (bt[1] - bt[0]);
  let lo = 0, hi = bt.length - 1;
  if (t >= bt[hi]) return hi + (t - bt[hi]) / (bt[hi] - bt[hi - 1]);
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bt[mid] <= t) lo = mid; else hi = mid; }
  return lo + (t - bt[lo]) / (bt[lo + 1] - bt[lo]);
}
