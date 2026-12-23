// Chord shapes and SVG chord diagrams for fretted instruments.
// Shapes are arrays of frets, one per string in the order the strings sit on the
// instrument (low E → high e on a guitar); -1 = muted, 0 = open.
// Standard-tuned guitar uses the hand-picked shapes below; every other tuning
// (ukulele, mandolin, banjo, alternate guitar tunings) gets shapes from a search.

import { mod12, QUALITY_BY_ID } from './theory.js';

export const TUNING = [40, 45, 50, 55, 59, 64];

// Common open shapes that aren't simply the E- or A-shape at fret 0.
const OPEN = {
  'C:': [-1, 3, 2, 0, 1, 0], 'C:7': [-1, 3, 2, 3, 1, 0], 'C:maj7': [-1, 3, 2, 0, 0, 0], 'C:5': [-1, 3, 5, 5, -1, -1],
  'D:': [-1, -1, 0, 2, 3, 2], 'D:m': [-1, -1, 0, 2, 3, 1], 'D:7': [-1, -1, 0, 2, 1, 2], 'D:maj7': [-1, -1, 0, 2, 2, 2],
  'D:m7': [-1, -1, 0, 2, 1, 1], 'D:sus4': [-1, -1, 0, 2, 3, 3], 'D:5': [-1, -1, 0, 2, 3, -1], 'D:dim': [-1, -1, 0, 1, 3, 1],
  'G:': [3, 2, 0, 0, 0, 3], 'G:7': [3, 2, 0, 0, 0, 1], 'G:maj7': [3, 2, 0, 0, 0, 2],
  'F:maj7': [-1, -1, 3, 2, 1, 0], 'B:7': [-1, 2, 1, 2, 0, 2],
};

// Movable shapes relative to the barre fret.
const E_SHAPE = {
  '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], '7': [0, 2, 0, 1, 0, 0], maj7: [0, 2, 1, 1, 0, 0],
  m7: [0, 2, 0, 0, 0, 0], sus4: [0, 2, 2, 2, 0, 0], '5': [0, 2, 2, -1, -1, -1], dim: [0, 1, 2, 0, -1, -1],
};
const A_SHAPE = {
  '': [-1, 0, 2, 2, 2, 0], m: [-1, 0, 2, 2, 1, 0], '7': [-1, 0, 2, 0, 2, 0], maj7: [-1, 0, 2, 1, 2, 0],
  m7: [-1, 0, 2, 0, 1, 0], sus4: [-1, 0, 2, 2, 3, 0], '5': [-1, 0, 2, 2, -1, -1], dim: [-1, 0, 1, 2, 1, -1],
  m7b5: [-1, 0, 1, 0, 1, -1],
};

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Extended chords: frets relative to the root's fret on the low E (root 6) or A (root 5)
// string; null = muted. Offsets may be negative (a finger below the root).
const EXTENDED = {
  '9': [{ string: 5, rel: [null, 0, -1, 0, 0, 0] }, { string: 6, rel: [0, -1, 0, -1, 0, 0] }], // x32333, 323233
  maj9: [{ string: 5, rel: [null, 0, -1, 1, 0, 0] }, { string: 6, rel: [0, -1, 1, -1, 0, null] }], // x32433
  m9: [{ string: 5, rel: [null, 0, -2, 0, 0, 0] }, { string: 6, rel: [0, null, 0, 0, 0, 2] }], // x31333
  '13': [{ string: 5, rel: [null, 0, -1, 0, 0, 2] }, { string: 6, rel: [0, null, 0, 1, 2, null] }], // x32335, 3x345x
  maj13: [{ string: 5, rel: [null, 0, -1, 1, 0, 2] }, { string: 6, rel: [0, null, 1, 1, 2, null] }], // x32435
  m13: [{ string: 5, rel: [null, 0, -2, 0, 0, 2] }, { string: 6, rel: [0, null, 0, 0, 2, null] }], // x31335
  // Jazz chords (C shapes in the comments).
  '6': [{ string: 5, rel: [null, 0, 2, 2, 2, 2] }, { string: 6, rel: [0, null, -1, 1, 0, null] }], // x35555
  '6/9': [{ string: 5, rel: [null, 0, -1, -1, 0, 0] }], // x32233
  m6: [{ string: 5, rel: [null, 0, -2, -1, -2, 0] }, { string: 6, rel: [0, null, -1, 0, 0, null] }], // x31213
  m11: [{ string: 5, rel: [null, 0, -2, 0, 0, -2] }], // x31331
  'maj7#11': [{ string: 5, rel: [null, 0, 1, 1, 2, null] }], // x3445x
  dim7: [{ string: 5, rel: [null, 0, 1, -1, 1, null] }, { string: 6, rel: [0, null, -1, 0, -1, null] }], // x3424x
  '7b9': [{ string: 5, rel: [null, 0, -1, 0, -1, null] }, { string: 6, rel: [0, null, 0, 1, null, 1] }], // x3232x
  '7#9': [{ string: 5, rel: [null, 0, -1, 0, 1, null] }], // x3234x
  '7#11': [{ string: 5, rel: [null, 0, -1, 0, 0, -1] }], // x32332
  '7b5': [{ string: 5, rel: [null, 0, 1, 0, 2, null] }], // x3435x
  '7#5': [{ string: 5, rel: [null, 0, null, 0, 2, 1] }], // x3x354
  '13b9': [{ string: 5, rel: [null, 0, -1, 0, -1, 2] }], // x32325
  '7alt': [{ string: 5, rel: [null, 0, -1, 0, 1, 1] }], // x32344
};

function extendedShape(root, quality) {
  const cands = [];
  for (const { string, rel } of EXTENDED[quality]) {
    const open = string === 6 ? 40 : 45;
    for (const f of [mod12(root - open), mod12(root - open) + 12]) {
      if (rel.some((v) => v != null && v + f < 0)) continue; // a finger below the nut: try an octave up
      const frets = rel.map((v) => (v == null ? -1 : v + f));
      if (Math.max(...frets) <= 15) { cands.push({ frets, barre: 0, at: f }); break; }
    }
  }
  cands.sort((a, b) => a.at - b.at);
  return cands.length ? { frets: cands[0].frets, barre: 0 } : null;
}

/** A playable shape for a chord: {frets, barre} where barre is a fret number or 0. */
export function guitarShape(root, quality) {
  if (root < 0) return null;
  if (EXTENDED[quality]) return extendedShape(root, quality);
  const open = OPEN[`${NAMES[mod12(root)]}:${quality}`];
  if (open) return { frets: open, barre: 0 };
  const cands = [];
  for (const [shapes, open0] of [[E_SHAPE, 4], [A_SHAPE, 9]]) {
    const rel = shapes[quality];
    if (!rel) continue;
    const f = mod12(root - open0);
    cands.push({ frets: rel.map((v) => (v < 0 ? -1 : v + f)), barre: f });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => a.barre - b.barre);
  return cands[0];
}

// ---------- Any tuning ----------

const STD_GUITAR = TUNING.join();
let current = null; // the tuning diagrams are drawn for; null = standard guitar

/** Choose the instrument tuning ({strings, short}) that chord diagrams are drawn for; null = standard guitar. */
export function setDiagramTuning(tuning) {
  current = tuning && tuning.strings.join() !== STD_GUITAR ? tuning : null;
}

/** Changes whenever the diagram tuning does (for caches of drawn diagrams). */
export const diagramTuningKey = () => (current ? `${current.strings.join()}|${current.short ?? ''}` : '');

/** A shape for a chord in a tuning (default: the one set with setDiagramTuning), or null. */
export function chordShape(root, quality, tuning = current) {
  if (!tuning || (tuning.strings.join() === STD_GUITAR && tuning.short == null)) return guitarShape(root, quality);
  return findShape(root, quality, tuning);
}

const found = new Map();
/** A playable shape for any tuning, by searching the neck: {frets, barre}, or null. */
export function findShape(root, quality, tuning) {
  if (root < 0) return null;
  const key = `${tuning.strings.join()}|${tuning.short ?? ''}|${mod12(root)}|${quality}`;
  if (!found.has(key)) found.set(key, searchShape(mod12(root), quality, tuning));
  return found.get(key);
}

function searchShape(root, quality, { strings, short }) {
  const iv = (QUALITY_BY_ID[quality] || QUALITY_BY_ID['']).intervals;
  const pcs = new Set(iv.map((i) => mod12(root + i)));
  const n = strings.length;
  const usable = n - (short == null ? 0 : 1);
  // The notes that must sound. Players leave out the fifth first, then the root
  // (the bass has it), then the ninth under a higher tension.
  let need = iv.length > 2 ? iv.filter((i) => i !== 7) : [...iv];
  for (const drop of [0, 14]) if (need.length > usable) need = need.filter((i) => i !== drop);
  if (need.length > usable) return null;
  const needPcs = [...new Set(need.map((i) => mod12(root + i)))];
  const ordered = strings.every((m, i) => !i || m > strings[i - 1]);
  const bassWeight = !ordered ? 0.3 : n >= 6 ? 3 : 1.2;
  const minSounding = n >= 6 ? 4 : usable;

  let best = null;
  const frets = new Array(n);
  const consider = () => {
    const sounding = [];
    for (let i = 0; i < n; i++) if (frets[i] >= 0) sounding.push(i);
    if (sounding.length - (short != null && frets[short] >= 0 ? 1 : 0) < minSounding) return;
    const heard = new Set(sounding.map((i) => mod12(strings[i] + frets[i])));
    if (!needPcs.every((p) => heard.has(p))) return;
    const fretted = sounding.filter((i) => frets[i] > 0);
    const lo = fretted.length ? Math.min(...fretted.map((i) => frets[i])) : 0;
    const hi = fretted.length ? Math.max(...fretted.map((i) => frets[i])) : 0;
    // Fingers: one finger can bar the lowest fret if nothing between is open or muted.
    // A barre is drawn when the shape needs one (five fretted notes) or bars three strings.
    const atLo = fretted.filter((i) => frets[i] === lo);
    let canBarre = atLo.length >= 2;
    for (let i = atLo[0]; canBarre && i <= atLo[atLo.length - 1]; i++) if (frets[i] < lo) canBarre = false;
    if (fretted.length > 4 && !(canBarre && 1 + fretted.length - atLo.length <= 4)) return;
    const barre = canBarre && (fretted.length > 4 || atLo.length >= 3) ? lo : 0;
    let cost = 0.35 * lo + 0.35 * (hi - lo) + (fretted.length > 4 ? 0.6 : 0);
    for (let i = 0; i < n; i++) {
      if (i === short) continue;
      if (frets[i] < 0) {
        const inside = sounding.some((j) => j < i) && sounding.some((j) => j > i);
        cost += inside ? 3 : n >= 6 ? 0.4 : 3;
      } else if (frets[i] === 0) cost += lo > 4 ? 0.1 : -0.3; // open strings help only near the nut
    }
    cost -= 0.2 * sounding.length;
    const low = sounding.reduce((a, i) => Math.min(a, strings[i] + frets[i]), Infinity);
    if (mod12(low) !== root) cost += bassWeight;
    if (!best || cost < best.cost) best = { cost, frets: [...frets], barre };
  };
  for (let base = 1; base <= 10; base++) {
    const options = strings.map((open, i) => {
      const o = [-1];
      if (pcs.has(mod12(open))) o.push(0);
      if (i !== short) for (let f = base; f <= base + 3; f++) if (pcs.has(mod12(open + f))) o.push(f);
      return o;
    });
    const walk = (i) => {
      if (i === n) { consider(); return; }
      for (const f of options[i]) { frets[i] = f; walk(i + 1); }
    };
    walk(0);
  }
  return best && { frets: best.frets, barre: best.barre };
}

// ---------- Drawing ----------

/** SVG markup (a <g>) for a chord diagram with its top-left corner at (x, y). Width 34, height 46. */
export function diagramSvg(shape, x, y) {
  const { frets, barre } = shape;
  const ns = frets.length;
  const sx = 27 / (ns - 1), fy = 8; // string and fret spacing
  const played = frets.filter((f) => f > 0);
  const maxF = played.length ? Math.max(...played) : 0;
  const base = maxF <= 4 ? 1 : Math.min(...played);
  const gx = x + 6, gy = y + 9; // grid origin
  const W = sx * (ns - 1), H = fy * 4;
  let s = `<g class="dg">`;
  for (let i = 0; i < ns; i++) s += `<line class="dg-l" x1="${gx + i * sx}" y1="${gy}" x2="${gx + i * sx}" y2="${gy + H}"/>`;
  for (let j = 0; j <= 4; j++) s += `<line class="dg-l" x1="${gx}" y1="${gy + j * fy}" x2="${gx + W}" y2="${gy + j * fy}"/>`;
  if (base === 1) s += `<rect class="dg-nut" x="${gx - 0.5}" y="${gy - 2}" width="${W + 1}" height="2.5"/>`;
  else s += `<text class="dg-fr" x="${gx - 2}" y="${gy + fy * 0.8}" text-anchor="end">${base}</text>`;
  let barreDrawn = false;
  if (barre && barre >= base) {
    const strings = frets.map((f, i) => (f === barre ? i : -1)).filter((i) => i >= 0);
    if (strings.length >= 2) {
      const first = strings[0], last = strings[strings.length - 1];
      const by = gy + (barre - base + 0.5) * fy;
      s += `<rect class="dg-dot" x="${gx + first * sx - 2.2}" y="${by - 2.2}" width="${(last - first) * sx + 4.4}" height="4.4" rx="2.2"/>`;
      barreDrawn = true;
    }
  }
  frets.forEach((f, i) => {
    const cx = gx + i * sx;
    if (f < 0) s += `<text class="dg-x" x="${cx}" y="${gy - 3.5}" text-anchor="middle">×</text>`;
    else if (f === 0) s += `<circle class="dg-o" cx="${cx}" cy="${gy - 5}" r="1.8"/>`;
    else if (!(barreDrawn && f === barre)) s += `<circle class="dg-dot" cx="${cx}" cy="${gy + (f - base + 0.5) * fy}" r="2.3"/>`;
  });
  return s + '</g>';
}

export const DIAGRAM_W = 34;
export const DIAGRAM_H = 46;
