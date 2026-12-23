// Shared sound helpers for playback and backing tracks: fuller chord voicings,
// a small room reverb and stereo placement.

import { QUALITY_BY_ID, mod12, hasBass } from './theory.js';
import { guitarShape, findShape, TUNING } from './guitar.js';
import { TUNINGS } from './tunings.js';

// Instruments whose chords are played as their own shapes (standard tuning).
const STRUMMED = { ukulele: TUNINGS.ukulele[0], mandolin: TUNINGS.mandolin[0], banjo: TUNINGS.banjo[0] };

/**
 * Notes for a chord as a player would voice it.
 * guitar: a real six-string shape; ukulele, mandolin and banjo: their own shapes
 * (the bass under them plays the root). piano: left hand root + 5th or 7th around
 * G2–F#3, right hand the chord in close position above middle C, top doubled.
 * @returns {number[]} MIDI notes, low to high
 */
export function fullVoicing(chord, voice = 'piano') {
  const iv = (QUALITY_BY_ID[chord.quality] || QUALITY_BY_ID['']).intervals;
  if (STRUMMED[voice]) {
    const tun = STRUMMED[voice], shape = findShape(chord.root, chord.quality, tun);
    if (shape) return shape.frets.map((f, i) => (f < 0 ? -1 : tun.strings[i] + f)).filter((m) => m >= 0).sort((a, b) => a - b);
  }
  if (voice === 'guitar') {
    const shape = guitarShape(chord.root, chord.quality);
    if (shape) {
      const notes = shape.frets.map((f, i) => (f < 0 ? -1 : TUNING[i] + f)).filter((m) => m >= 0);
      if (!hasBass(chord)) return notes;
      // Slash chord on guitar: the given bass note under the shape's upper strings.
      let b = 40 + mod12(chord.bass - 40);
      return [b, ...notes.filter((m) => m > b + 4)];
    }
  }
  const r = 43 + mod12(chord.root - 7); // G2..F#3
  // Slash chord: the left hand plays the given bass note (F/A: A), the right hand the chord.
  const lh = hasBass(chord) ? [43 + mod12(chord.bass - 7)] : [r, r + (iv.length > 3 ? iv[3] : iv.includes(7) ? 7 : iv[iv.length - 1])];
  // Right hand: 3rd, 5th, 7th (or root for triads) from F#3 up, closest to middle C.
  // Ninth and 13th chords leave out the 5th, as players do, so the hand isn't crowded.
  const hand = iv.length > 4 ? iv.filter((x) => x !== 0 && x !== 7) : iv.length > 3 ? iv.slice(1) : iv;
  const upper = hand.map((x) => 54 + mod12(chord.root + x - 54));
  upper.sort((a, b) => a - b);
  const rh = upper.map((m) => (m < 57 ? m + 12 : m)).sort((a, b) => a - b);
  if (rh.length < 4) rh.push(rh[0] + 12); // double the lowest note an octave up
  return [...new Set([...lh, ...rh])].sort((a, b) => a - b);
}

// Rootless voicings, as a jazz pianist plays them over a walking bass: the 3rd and
// 7th with colour tones (9th, 13th, alterations), the root left to the bass.
const ROOTLESS = {
  '': [4, 7, 9, 14], m: [3, 7, 9, 14], '7': [4, 9, 10, 14], maj7: [4, 7, 11, 14], m7: [3, 7, 10, 14],
  dim: [0, 3, 6, 9], sus4: [5, 7, 10, 14], m7b5: [0, 3, 6, 10],
  '9': [4, 7, 10, 14], maj9: [4, 7, 11, 14], m9: [3, 7, 10, 14], '13': [4, 9, 10, 14], maj13: [4, 9, 11, 14], m13: [3, 9, 10, 14],
  '6': [4, 7, 9, 14], '6/9': [4, 7, 9, 14], m6: [3, 7, 9, 14], m11: [3, 10, 14, 17], 'maj7#11': [4, 11, 14, 18], dim7: [0, 3, 6, 9],
  '7b9': [4, 7, 10, 13], '7#9': [4, 7, 10, 15], '7#11': [4, 6, 10, 14], '7b5': [4, 6, 10, 16], '7#5': [4, 8, 10, 14],
  '13b9': [4, 9, 10, 13], '7alt': [4, 8, 10, 15],
};

/**
 * A rootless voicing around middle C, moving as little as possible from `prev`
 * (the last voicing, or null): the chord tones are stacked from each of them in
 * turn, and the stack closest to the last one is played.
 * @returns {number[]} MIDI notes, low to high
 */
export function jazzVoicing(chord, prev = null) {
  const iv = ROOTLESS[chord.quality];
  if (!iv) return fullVoicing(chord, 'piano').filter((m) => m >= 52);
  const pcs = [...new Set(iv.map((x) => mod12(chord.root + x)))];
  const cands = [];
  for (let k = 0; k < pcs.length; k++) {
    for (const lo of [50, 62]) { // bottom note from D3 or D4 up
      let m = lo + mod12(pcs[k] - lo);
      const notes = [m];
      for (let j = 1; j < pcs.length; j++) { m += mod12(pcs[(k + j) % pcs.length] - m) || 12; notes.push(m); }
      if (notes[0] >= 50 && notes[notes.length - 1] <= 77) cands.push(notes);
    }
  }
  const centre = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const cost = (v) => (prev && prev.length
    ? v.reduce((sum, m) => sum + Math.min(...prev.map((p) => Math.abs(p - m))), 0) + Math.abs(centre(v) - 62) * 0.3
    : Math.abs(centre(v) - 61));
  cands.sort((a, b) => cost(a) - cost(b));
  return cands[0] || fullVoicing(chord, 'piano').filter((m) => m >= 52);
}

/** Right-hand part only (for arpeggios). */
export function upperVoicing(chord) {
  return fullVoicing(chord, 'piano').filter((m) => m >= 55);
}

const reverbs = new WeakMap();
/** A shared room reverb for a context: send audio to the returned node. */
export function reverb(ac, seconds = 1.8) {
  if (reverbs.has(ac)) return reverbs.get(ac);
  let node = null;
  if (typeof ac.createConvolver === 'function') {
    node = ac.createConvolver();
    const len = Math.floor(seconds * ac.sampleRate);
    const ir = ac.createBuffer(2, len, ac.sampleRate);
    let s = 987654321;
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        const t = i / len;
        d[i] = ((s / 2 ** 31) - 1) * Math.pow(1 - t, 3) * (i < ac.sampleRate * 0.01 ? i / (ac.sampleRate * 0.01) : 1);
      }
    }
    // Normalise so the reverb is about as loud as what goes in.
    let energy = 0;
    for (let c = 0; c < 2; c++) for (const v of ir.getChannelData(c)) energy += v * v;
    const k = 1 / Math.sqrt(energy / 2 || 1);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] *= k; }
    node.normalize = false;
    node.buffer = ir;
    node.connect(ac.destination);
  }
  reverbs.set(ac, node);
  return node;
}

/** A stereo panner, or a plain gain where panning isn't available. */
export function pan(ac, value, dest) {
  const n = typeof ac.createStereoPanner === 'function' ? ac.createStereoPanner() : ac.createGain();
  if (n.pan) n.pan.value = value;
  if (dest) n.connect(dest);
  return n;
}

/** Send `node` to the reverb at `amount`. Returns the send (disconnect it to stop). */
export function sendToReverb(ac, node, amount) {
  const rv = reverb(ac);
  if (!rv || amount <= 0) return null;
  const g = ac.createGain();
  g.gain.value = amount;
  node.connect(g).connect(rv);
  return g;
}
