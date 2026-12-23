// Music theory helpers: note spelling, chords, keys, instruments.

import { N_ } from './i18n.js';

export const PC_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const PC_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const PC_NEUTRAL = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const mod12 = (n) => ((n % 12) + 12) % 12;

export function pcName(pc, fifths = 0) {
  const table = fifths > 0 ? PC_SHARP : fifths < 0 ? PC_FLAT : PC_NEUTRAL;
  return table[mod12(pc)];
}

/** Spell a MIDI note as {step, alter, octave} using the key's accidental preference. */
export function spell(midi, fifths = 0) {
  const name = pcName(midi, fifths);
  const step = name[0];
  const alter = name.length > 1 ? (name[1] === '#' ? 1 : -1) : 0;
  return { step, alter, octave: Math.floor(midi / 12) - 1 };
}

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

/** Alteration the key signature applies to a letter. */
export function keyAlter(letter, fifths) {
  if (fifths > 0) return 'FCGDAEB'.slice(0, fifths).includes(letter) ? 1 : 0;
  if (fifths < 0) return 'BEADGCF'.slice(0, -fifths).includes(letter) ? -1 : 0;
  return 0;
}

export const CHORD_QUALITIES = [
  { id: '', intervals: [0, 4, 7], xml: 'major', bias: 0 },
  { id: 'm', intervals: [0, 3, 7], xml: 'minor', bias: 0 },
  { id: '7', intervals: [0, 4, 7, 10], xml: 'dominant', bias: -0.03 },
  { id: 'maj7', intervals: [0, 4, 7, 11], xml: 'major-seventh', bias: -0.04 },
  { id: 'm7', intervals: [0, 3, 7, 10], xml: 'minor-seventh', bias: -0.03 },
  { id: 'dim', intervals: [0, 3, 6], xml: 'diminished', bias: -0.05 },
  { id: 'sus4', intervals: [0, 5, 7], xml: 'suspended-fourth', bias: -0.05 },
  { id: '5', intervals: [0, 7], xml: 'power', bias: -0.07 },
  // Not guessed from recordings (too easily confused with m and dim); for picking by hand and backing tracks.
  { id: 'm7b5', intervals: [0, 3, 6, 10], xml: 'half-diminished', bias: -0.06, detect: false },
  // Extended chords, also for picking by hand only.
  { id: '9', intervals: [0, 4, 7, 10, 14], xml: 'dominant-ninth', bias: -0.06, detect: false },
  { id: 'maj9', intervals: [0, 4, 7, 11, 14], xml: 'major-ninth', bias: -0.06, detect: false },
  { id: 'm9', intervals: [0, 3, 7, 10, 14], xml: 'minor-ninth', bias: -0.06, detect: false },
  { id: '13', intervals: [0, 4, 7, 10, 14, 21], xml: 'dominant-13th', bias: -0.06, detect: false },
  { id: 'maj13', intervals: [0, 4, 7, 11, 14, 21], xml: 'major-13th', bias: -0.06, detect: false },
  { id: 'm13', intervals: [0, 3, 7, 10, 14, 21], xml: 'minor-13th', bias: -0.06, detect: false },
  // Jazz colours: sixths, 11ths, diminished 7th and altered dominants. Picked by hand,
  // and used by the "spicy" backing tracks. degrees: MusicXML <degree> [value, alter, type].
  { id: '6', intervals: [0, 4, 7, 9], xml: 'major-sixth', bias: -0.06, detect: false, jazz: true },
  { id: '6/9', intervals: [0, 4, 7, 9, 14], xml: 'major-sixth', degrees: [[9, 0, 'add']], bias: -0.06, detect: false, jazz: true },
  { id: 'm6', intervals: [0, 3, 7, 9], xml: 'minor-sixth', bias: -0.06, detect: false, jazz: true },
  { id: 'm11', intervals: [0, 3, 7, 10, 14, 17], xml: 'minor-11th', bias: -0.06, detect: false, jazz: true },
  { id: 'maj7#11', name: 'maj7♯11', intervals: [0, 4, 7, 11, 18], xml: 'major-seventh', degrees: [[11, 1, 'add']], bias: -0.06, detect: false, jazz: true },
  { id: 'dim7', name: '°7', intervals: [0, 3, 6, 9], xml: 'diminished-seventh', bias: -0.06, detect: false, jazz: true },
  { id: '7b9', name: '7♭9', intervals: [0, 4, 7, 10, 13], xml: 'dominant', degrees: [[9, -1, 'add']], bias: -0.06, detect: false, jazz: true },
  { id: '7#9', name: '7♯9', intervals: [0, 4, 7, 10, 15], xml: 'dominant', degrees: [[9, 1, 'add']], bias: -0.06, detect: false, jazz: true },
  { id: '7#11', name: '7♯11', intervals: [0, 4, 7, 10, 14, 18], xml: 'dominant', degrees: [[9, 0, 'add'], [11, 1, 'add']], bias: -0.06, detect: false, jazz: true },
  { id: '7b5', name: '7♭5', intervals: [0, 4, 6, 10], xml: 'dominant', degrees: [[5, -1, 'alter']], bias: -0.06, detect: false, jazz: true },
  { id: '7#5', name: '7♯5', intervals: [0, 4, 8, 10], xml: 'augmented-seventh', bias: -0.06, detect: false, jazz: true },
  { id: '13b9', name: '13♭9', intervals: [0, 4, 7, 10, 13, 21], xml: 'dominant', degrees: [[9, -1, 'add'], [13, 0, 'add']], bias: -0.06, detect: false, jazz: true },
  { id: '7alt', intervals: [0, 4, 10, 15, 20], xml: 'dominant', degrees: [[9, 1, 'add'], [13, -1, 'add'], [5, 0, 'subtract']], bias: -0.06, detect: false, jazz: true },
];
export const QUALITY_BY_ID = Object.fromEntries(CHORD_QUALITIES.map((q) => [q.id, q]));

/** Does a chord have a bass note other than its root (a slash chord such as F/A)? */
export const hasBass = (chord) => chord && chord.bass != null && chord.bass >= 0 && mod12(chord.bass) !== mod12(chord.root);

/** The pitch class to put in the bass: the slash note, or the root. */
export const bassPc = (chord) => (hasBass(chord) ? chord.bass : chord.root);

/** How a chord type is written after the root: "m7♭5", "7♯11", "°7". */
export const qualityName = (q) => (q === 'm7b5' ? 'm7♭5' : QUALITY_BY_ID[q]?.name ?? q);

export function chordName(chord, fifths = 0) {
  if (!chord || chord.root < 0) return 'N.C.';
  const name = pcName(chord.root, chord.flat ? -1 : fifths) + qualityName(chord.quality); // flat: a D♭7 resolving to C
  return hasBass(chord) ? `${name}/${pcName(chord.bass, fifths)}` : name;
}

const QUALITY_ALIASES = {
  '': '', maj: '', M: '', major: '',
  m: 'm', min: 'm', '-': 'm', minor: 'm',
  '7': '7', dom7: '7',
  maj7: 'maj7', M7: 'maj7', Δ: 'maj7', 'Δ7': 'maj7',
  m7: 'm7', min7: 'm7', '-7': 'm7',
  dim: 'dim', '°': 'dim', o: 'dim',
  sus4: 'sus4', sus: 'sus4',
  '5': '5',
  m7b5: 'm7b5', 'm7♭5': 'm7b5', ø: 'm7b5', ø7: 'm7b5', '-7b5': 'm7b5',
  '9': '9', dom9: '9', maj9: 'maj9', M9: 'maj9', 'Δ9': 'maj9', m9: 'm9', min9: 'm9', '-9': 'm9',
  '13': '13', dom13: '13', maj13: 'maj13', M13: 'maj13', 'Δ13': 'maj13', m13: 'm13', min13: 'm13', '-13': 'm13',
  '6': '6', maj6: '6', '6/9': '6/9', '69': '6/9', m6: 'm6', min6: 'm6', '-6': 'm6', m11: 'm11', min11: 'm11', '-11': 'm11',
  'maj7#11': 'maj7#11', 'Δ#11': 'maj7#11', dim7: 'dim7', '°7': 'dim7', o7: 'dim7',
  '7b9': '7b9', '7#9': '7#9', '7#11': '7#11', '7b5': '7b5', '7#5': '7#5', '7+5': '7#5', aug7: '7#5', '+7': '7#5',
  '13b9': '13b9', '7alt': '7alt', alt: '7alt',
};
// The same types written with ♭ and ♯ ("C7♯9"), as chordName writes them.
for (const [k, v] of Object.entries(QUALITY_ALIASES)) {
  const pretty = k.replace(/b(?=\d)/g, '♭').replace(/#/g, '♯');
  if (pretty !== k) QUALITY_ALIASES[pretty] = v;
}

/** Parse "F#m7", "Bb", "F/A", "N.C." → {root, quality[, bass]} or null if unrecognised. */
export function parseChord(str) {
  const whole = String(str).trim();
  const slash = whole.match(/^(.+)\/([A-Ga-g])([#b♯♭]?)$/);
  if (slash) {
    const c = parseChord(slash[1]);
    if (!c || c.root < 0) return null;
    const pc = mod12(PC_SHARP.indexOf(slash[2].toUpperCase()) + (/[#♯]/.test(slash[3]) ? 1 : /[b♭]/.test(slash[3]) ? -1 : 0));
    return pc === c.root ? c : { ...c, bass: pc };
  }
  const s = whole;
  if (/^(n\.?c\.?|n|-|none)?$/i.test(s)) return { root: -1, quality: '' };
  const m = s.match(/^([A-Ga-g])([#b♯♭]?)(.*)$/);
  if (!m) return null;
  const base = PC_SHARP.indexOf(m[1].toUpperCase());
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
  const suffix = m[3].trim();
  if (!Object.hasOwn(QUALITY_ALIASES, suffix)) return null;
  const q = QUALITY_ALIASES[suffix];
  return { root: mod12(base + acc), quality: q };
}

// Krumhansl–Kessler key profiles.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MAJOR_FIFTHS = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 };

export function makeKey(tonic, mode) {
  const fifths = mode === 'major' ? MAJOR_FIFTHS[mod12(tonic)] : MAJOR_FIFTHS[mod12(tonic + 3)];
  return { tonic: mod12(tonic), mode, fifths, name: `${pcName(tonic, fifths)} ${mode}` };
}

function pearson(a, b) {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Estimate key from a 12-bin pitch-class histogram. */
export function detectKey(hist) {
  let best = { r: -Infinity, tonic: 0, mode: 'major' };
  for (let t = 0; t < 12; t++) {
    for (const [mode, prof] of [['major', MAJOR_PROFILE], ['minor', MINOR_PROFILE]]) {
      const rot = prof.map((_, i) => prof[mod12(i - t)]);
      const r = pearson(hist, rot);
      if (r > best.r) best = { r, tonic: t, mode };
    }
  }
  return makeKey(best.tonic, best.mode);
}

export const ALL_KEYS = [];
for (const mode of ['major', 'minor']) for (let t = 0; t < 12; t++) ALL_KEYS.push(makeKey(t, mode));

export function keyFromName(name) {
  return ALL_KEYS.find((k) => k.name === name) || null;
}

// Instrument settings: pitch-tracking range, notation clef, written transposition (semitones).
export const INSTRUMENTS = {
  piano: { label: N_('Piano / keys'), minF: 50, maxF: 2000, clef: 'auto', transpose: 0, program: 0 },
  guitar: { label: N_('Guitar'), minF: 75, maxF: 1400, clef: 'treble', transpose: 12, program: 25 },
  bass: { label: N_('Bass'), minF: 38, maxF: 450, clef: 'bass', transpose: 12, program: 33 },
  ukulele: { label: N_('Ukulele'), minF: 135, maxF: 1400, clef: 'treble', transpose: 0, program: 24 },
  mandolin: { label: N_('Mandolin'), minF: 180, maxF: 2700, clef: 'treble', transpose: 0, program: 25 },
  banjo: { label: N_('Banjo'), minF: 120, maxF: 1400, clef: 'treble', transpose: 12, program: 105 },
  violin: { label: N_('Violin'), minF: 180, maxF: 3200, clef: 'treble', transpose: 0, program: 40 },
  voice: { label: N_('Voice / whistle'), minF: 70, maxF: 1500, clef: 'auto', transpose: 0, program: 52 },
  other: { label: N_('Other'), minF: 50, maxF: 2000, clef: 'auto', transpose: 0, program: 0 },
};
