// Tablature: picks a string and fret for every melody note so the hand moves
// as little as possible (a shortest-path search over all playable positions).

export const TAB_TUNINGS = {
  guitar: { strings: [40, 45, 50, 55, 59, 64], names: ['E', 'A', 'D', 'G', 'B', 'e'] },
  bass: { strings: [28, 33, 38, 43], names: ['E', 'A', 'D', 'G'] },
};

const MAX_FRET = 19;

/**
 * Every {string, fret} that sounds `midi`; out-of-range notes are moved by octaves until they fit.
 * Strings may be in any order (a ukulele's high G); `short` is a string that is only played open
 * (a banjo's fifth string).
 */
export function positions(midi, strings, maxFret = MAX_FRET, short = null) {
  const lo = Math.min(...strings);
  const hi = Math.max(...strings.map((o, s) => o + (s === short ? 0 : maxFret)));
  let m = midi;
  while (m < lo) m += 12;
  while (m > hi) m -= 12;
  const out = [];
  strings.forEach((open, s) => {
    const f = m - open;
    if (f >= 0 && f <= (s === short ? 0 : maxFret)) out.push({ string: s, fret: f });
  });
  return out;
}

// Cost of a position on its own: low positions are easier, very high ones awkward.
const placeCost = (p) => (p.fret === 0 ? 0 : 0.15 * p.fret + (p.fret > 12 ? 1 : 0));

// Cost of moving between two positions (open strings leave the hand where it is).
function moveCost(a, b, hand) {
  const cross = Math.abs(a.string - b.string) > 2 ? 0.5 : 0;
  if (b.fret === 0) return cross;
  const from = a.fret === 0 ? hand : a.fret;
  if (from == null) return cross;
  const d = Math.abs(b.fret - from);
  return cross + (d <= 3 ? d * 0.3 : d * 1.2);
}

/**
 * Choose positions for a sequence of MIDI pitches (in playing order).
 * Returns [{string, fret}] of the same length.
 */
export function tabulate(midis, strings, short = null) {
  if (!midis.length) return [];
  const cands = midis.map((m) => positions(m, strings, MAX_FRET, short));
  // Viterbi: best[i][k] = cheapest way to reach candidate k of note i.
  let prev = cands[0].map((p) => ({ cost: placeCost(p), hand: p.fret || null, back: -1 }));
  const backs = [prev];
  for (let i = 1; i < cands.length; i++) {
    const cur = cands[i].map((p) => {
      let best = null;
      cands[i - 1].forEach((q, j) => {
        const c = prev[j].cost + moveCost(q, p, prev[j].hand) + placeCost(p);
        if (!best || c < best.cost) best = { cost: c, hand: p.fret || prev[j].hand, back: j };
      });
      return best;
    });
    backs.push(cur);
    prev = cur;
  }
  let k = prev.reduce((bi, v, i, a) => (v.cost < a[bi].cost ? i : bi), 0);
  const out = new Array(cands.length);
  for (let i = cands.length - 1; i >= 0; i--) {
    out[i] = cands[i][k];
    k = backs[i][k].back;
  }
  return out;
}

/** Map of score note index → {string, fret} for a score's melody. */
export function scoreTab(score, strings, short = null) {
  const order = score.notes.map((n, i) => ({ n, i })).sort((a, b) => a.n.start - b.n.start || b.n.midi - a.n.midi);
  const pos = tabulate(order.map((o) => o.n.midi), strings, short);
  const map = new Map();
  order.forEach((o, k) => map.set(o.i, pos[k]));
  return map;
}
