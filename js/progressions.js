// Standard chord progressions to solo over, and the score for a backing track.
// Progressions are written in Roman numerals relative to the key, one bar per
// "|"; several chords in a bar share it equally (or "ii7:2 V7:1 bII7:1" gives
// each its beats).

import { makeKey, mod12, parseChord, pcName, chordName, LETTERS, PC_SHARP } from './theory.js';
import { spiceChords } from './spice.js';
import { N_ } from './i18n.js';

export const STYLES = {
  pop: { label: N_('Pop') },
  rock: { label: N_('Rock') },
  blues: { label: N_('Blues') },
  jazz: { label: N_('Jazz') },
  funk: { label: N_('Funk & soul') },
  latin: { label: N_('Latin') },
  folk: { label: N_('Folk & country') },
};

// feel: groove of the backing track (see backing.js). scales: what to solo with.
export const PROGRESSIONS = [
  { id: 'pop-axis', style: 'pop', name: 'I–V–vi–IV', mode: 'major', feel: 'pop', tempo: 100, bars: 'I | V | vi | IV', scales: ['majpent', 'major'] },
  { id: 'pop-sensitive', style: 'pop', name: 'vi–IV–I–V', mode: 'major', feel: 'pop', tempo: 92, bars: 'vi | IV | I | V', scales: ['majpent', 'major'] },
  { id: 'pop-50s', style: 'pop', name: "'50s doo-wop (I–vi–IV–V)", mode: 'major', feel: 'ballad', tempo: 76, bars: 'I | vi | IV | V', scales: ['majpent', 'major'] },
  { id: 'pop-canon', style: 'pop', name: N_('Canon (I–V–vi–iii–IV–I–IV–V)'), mode: 'major', feel: 'ballad', tempo: 80, bars: 'I V | vi iii | IV I | IV V', scales: ['major', 'majpent'] },
  { id: 'pop-royal', style: 'pop', name: N_('Royal road (IVmaj7–V7–iii7–vi)'), mode: 'major', feel: 'pop', tempo: 96, bars: 'IVmaj7 | V7 | iii7 | vi', scales: ['major', 'majpent'] },
  { id: 'pop-plagal', style: 'pop', name: 'I–IV–vi–V', mode: 'major', feel: 'pop', tempo: 104, bars: 'I | IV | vi | V', scales: ['majpent', 'major'] },
  { id: 'pop-iii', style: 'pop', name: 'I–iii–vi–IV', mode: 'major', feel: 'pop', tempo: 96, bars: 'I | iii | vi | IV', scales: ['major', 'majpent'] },
  { id: 'pop-minor-iv', style: 'pop', name: N_('Minor four (I–IV–iv–I)'), mode: 'major', feel: 'ballad', tempo: 74, bars: 'I | IV | iv | I', scales: ['majpent', 'major'] },

  { id: 'rock-mixo', style: 'rock', name: 'I–♭VII–IV–I', mode: 'major', feel: 'rock', tempo: 120, bars: 'I | bVII | IV | I', scales: ['mixolydian', 'majpent'] },
  { id: 'rock-aeolian', style: 'rock', name: 'i–♭VI–♭VII–i', mode: 'minor', feel: 'rock', tempo: 112, bars: 'i | bVI | bVII | i', scales: ['minpent', 'minor'] },
  { id: 'rock-classic', style: 'rock', name: 'I–IV–V–IV', mode: 'major', feel: 'rock', tempo: 126, bars: 'I | IV | V | IV', scales: ['majpent', 'minpent'] },
  { id: 'rock-ballad', style: 'rock', name: N_('Power ballad (i–♭VI–♭III–♭VII)'), mode: 'minor', feel: 'ballad', tempo: 72, bars: 'i | bVI | bIII | bVII', scales: ['minpent', 'minor'] },
  { id: 'rock-double-plagal', style: 'rock', name: N_('Double plagal (♭VII–IV–I)'), mode: 'major', feel: 'rock', tempo: 118, bars: 'bVII | IV | I | I', scales: ['mixolydian', 'majpent'] },
  { id: 'rock-minor-riff', style: 'rock', name: 'i–♭VII–♭VI–♭VII', mode: 'minor', feel: 'rock', tempo: 100, bars: 'i | bVII | bVI | bVII', scales: ['minpent', 'minor'] },
  { id: 'rock-garage', style: 'rock', name: 'I–♭III–IV–I', mode: 'major', feel: 'rock', tempo: 132, bars: 'I | bIII | IV | I', scales: ['minpent', 'blues'] },

  { id: 'blues-12', style: 'blues', name: N_('12-bar blues'), mode: 'major', feel: 'shuffle', tempo: 92, bars: 'I7 | I7 | I7 | I7 | IV7 | IV7 | I7 | I7 | V7 | IV7 | I7 | V7', scales: ['blues', 'minpent', 'majpent'] },
  { id: 'blues-quick', style: 'blues', name: N_('12-bar blues, quick change'), mode: 'major', feel: 'shuffle', tempo: 100, bars: 'I7 | IV7 | I7 | I7 | IV7 | IV7 | I7 | I7 | V7 | IV7 | I7 | V7', scales: ['blues', 'minpent', 'majpent'] },
  { id: 'blues-minor', style: 'blues', name: N_('Minor blues'), mode: 'minor', feel: 'slowblues', tempo: 66, bars: 'i7 | i7 | i7 | i7 | iv7 | iv7 | i7 | i7 | bVI7 | V7 | i7 | V7', scales: ['blues', 'minpent', 'dorian'] },
  { id: 'blues-8', style: 'blues', name: N_('8-bar blues'), mode: 'major', feel: 'shuffle', tempo: 88, bars: 'I7 | V7 | IV7 | IV7 | I7 | V7 | I7 | V7', scales: ['blues', 'minpent', 'majpent'] },
  { id: 'blues-16', style: 'blues', name: N_('16-bar blues'), mode: 'major', feel: 'shuffle', tempo: 96, bars: 'I7 | I7 | I7 | I7 | I7 | I7 | I7 | I7 | IV7 | IV7 | I7 | I7 | V7 | IV7 | I7 | V7', scales: ['blues', 'minpent', 'majpent'] },
  { id: 'blues-slow', style: 'blues', name: N_('Slow blues with turnaround'), mode: 'major', feel: 'slowblues', tempo: 60, bars: 'I7 | IV7 | I7 | I7 | IV7 | IV7 | I7 | I7 | V7 | IV7 | I7 IV7 | I7 V7', scales: ['blues', 'minpent', 'majpent'] },
  { id: 'blues-ninth', style: 'blues', name: N_('Funky blues (ninth chords)'), mode: 'major', feel: 'funk', tempo: 98, bars: 'I9 | IV9 | I9 | I9 | IV9 | IV9 | I9 | I9 | V9 | IV9 | I9 | V9', scales: ['blues', 'mixolydian', 'minpent'] },

  { id: 'jazz-251', style: 'jazz', name: 'ii–V–I', mode: 'major', feel: 'swing', tempo: 130, bars: 'ii7 | V7 | Imaj7 | Imaj7', scales: ['major', 'chords'] },
  { id: 'jazz-251-minor', style: 'jazz', name: N_('Minor ii–V–i'), mode: 'minor', feel: 'swing', tempo: 120, bars: 'iiø7 | V7 | i7 | i7', scales: ['harmminor', 'dorian', 'chords'] },
  { id: 'jazz-turnaround', style: 'jazz', name: N_('Turnaround (I–vi–ii–V)'), mode: 'major', feel: 'swing', tempo: 140, bars: 'Imaj7 vi7 | ii7 V7', scales: ['major', 'chords'] },
  { id: 'jazz-rhythm', style: 'jazz', name: N_('Rhythm changes, A section'), mode: 'major', feel: 'swing', tempo: 160, bars: 'Imaj7 vi7 | ii7 V7 | Imaj7 vi7 | ii7 V7 | Imaj7 I7 | IVmaj7 iv7 | Imaj7 vi7 | ii7 V7', scales: ['majpent', 'major', 'chords'] },
  { id: 'jazz-blues', style: 'jazz', name: N_('Jazz blues'), mode: 'major', feel: 'swing', tempo: 132, bars: 'I7 | IV7 | I7 | v7 I7 | IV7 | #iv° | I7 | VI7 | ii7 | V7 | I7 VI7 | ii7 V7', scales: ['blues', 'mixolydian', 'chords'] },
  { id: 'jazz-cycle', style: 'jazz', name: N_('Circle of fifths (ii–V–I–IV–viiø–III–vi)'), mode: 'major', feel: 'swing', tempo: 124, bars: 'ii7 | V7 | Imaj7 | IVmaj7 | viiø7 | III7 | vi7 | vi7', scales: ['major', 'harmminor', 'chords'] },
  { id: 'jazz-backdoor', style: 'jazz', name: N_('Backdoor ii–V (iv7–♭VII7–I)'), mode: 'major', feel: 'swing', tempo: 126, bars: 'iv7 | bVII7 | Imaj7 | Imaj7', scales: ['major', 'chords'] },
  { id: 'jazz-tritone', style: 'jazz', name: N_('Tritone substitution (ii–♭II7–I)'), mode: 'major', feel: 'swing', tempo: 136, bars: 'ii7 | bII7 | Imaj7 | Imaj7', scales: ['major', 'chords'] },
  { id: 'jazz-modal', style: 'jazz', name: N_('Modal vamp (i7, then up a half step)'), mode: 'minor', feel: 'swing', tempo: 138, bars: 'i7 | i7 | i7 | i7 | bii7 | bii7 | i7 | i7', scales: ['dorian', 'minpent'] },

  { id: 'funk-vamp', style: 'funk', name: N_('One-chord vamp (i7)'), mode: 'minor', feel: 'funk', tempo: 100, bars: 'i7 | i7 | i7 | i7', scales: ['dorian', 'minpent'] },
  { id: 'funk-dorian', style: 'funk', name: N_('Dorian vamp (i7–IV7)'), mode: 'minor', feel: 'funk', tempo: 96, bars: 'i7 | IV7', scales: ['dorian', 'minpent'] },
  { id: 'funk-soul', style: 'funk', name: N_('Soul (Imaj7–iii7–vi7–ii7–V7)'), mode: 'major', feel: 'funk', tempo: 92, bars: 'Imaj7 | iii7 vi7 | ii7 | V7', scales: ['major', 'majpent'] },
  { id: 'funk-ninth', style: 'funk', name: N_('Ninth-chord vamp (I9–IV9)'), mode: 'major', feel: 'funk', tempo: 104, bars: 'I9 | I9 | IV9 | IV9', scales: ['mixolydian', 'minpent'] },
  { id: 'funk-two', style: 'funk', name: N_('Two-chord groove (i7–♭VII)'), mode: 'minor', feel: 'funk', tempo: 100, bars: 'i7 | bVII', scales: ['dorian', 'minpent'] },
  { id: 'funk-neosoul', style: 'funk', name: N_('Neo-soul (Imaj7–iii7–IVmaj7–iv6)'), mode: 'major', feel: 'funk', tempo: 84, bars: 'Imaj7 | iii7 | IVmaj7 | ivm6', scales: ['major', 'majpent'] },

  { id: 'latin-andalusian', style: 'latin', name: N_('Andalusian cadence (i–♭VII–♭VI–V)'), mode: 'minor', feel: 'son', tempo: 104, bars: 'i | bVII | bVI | V7', scales: ['phrygdom', 'harmminor'] },
  { id: 'latin-bossa', style: 'latin', name: N_('Bossa nova (Imaj7–ii7–V7)'), mode: 'major', feel: 'bossa', tempo: 132, bars: 'Imaj7 | Imaj7 | ii7 | V7', scales: ['major', 'chords'] },
  { id: 'latin-montuno', style: 'latin', name: N_('Son montuno (I–IV–V–IV)'), mode: 'major', feel: 'son', tempo: 108, bars: 'I IV | V7 IV', scales: ['major', 'majpent'] },
  { id: 'latin-minor-bossa', style: 'latin', name: N_('Minor bossa (i7–iv7–iiø7–V7)'), mode: 'minor', feel: 'bossa', tempo: 128, bars: 'i7 | iv7 | iiø7 | V7', scales: ['harmminor', 'dorian', 'chords'] },
  { id: 'latin-cha', style: 'latin', name: N_('Cha-cha (i–iv–V7–i)'), mode: 'minor', feel: 'son', tempo: 112, bars: 'i | iv | V7 | i', scales: ['harmminor', 'minpent'] },
  { id: 'latin-samba', style: 'latin', name: N_('Samba (Imaj7–VI7–ii7–V7)'), mode: 'major', feel: 'bossa', tempo: 140, bars: 'Imaj7 | VI7 | ii7 | V7', scales: ['major', 'chords'] },

  { id: 'folk-country', style: 'folk', name: N_('Country (I–IV–V–I)'), mode: 'major', feel: 'country', tempo: 112, bars: 'I | IV | V | I', scales: ['majpent', 'major'] },
  { id: 'folk-bluegrass', style: 'folk', name: N_('Bluegrass (I–I–IV–I–I–V–I–I)'), mode: 'major', feel: 'country', tempo: 130, bars: 'I | I | IV | I | I | V | I | I', scales: ['majpent', 'major'] },
  { id: 'folk-ballad', style: 'folk', name: N_('Folk ballad (I–iii–IV–V)'), mode: 'major', feel: 'ballad', tempo: 84, bars: 'I | iii | IV | V', scales: ['major', 'majpent'] },
  { id: 'folk-celtic', style: 'folk', name: N_('Celtic (i–♭VII–i–♭VII)'), mode: 'minor', feel: 'country', tempo: 120, bars: 'i | bVII | i | bVII', scales: ['dorian', 'minpent'] },
  { id: 'folk-two-step', style: 'folk', name: N_('Two-step (I–V7–I)'), mode: 'major', feel: 'country', tempo: 120, bars: 'I | I | V7 | V7 | V7 | V7 | I | I', scales: ['majpent', 'major'] },
  { id: 'folk-gospel', style: 'folk', name: N_('Gospel (I–I7–IV–iv)'), mode: 'major', feel: 'ballad', tempo: 72, bars: 'I | I7 | IV | iv | I | V7 | I | I', scales: ['majpent', 'major'] },
];
export const PROGRESSION_BY_ID = Object.fromEntries(PROGRESSIONS.map((p) => [p.id, p]));

export const SCALES = {
  majpent: { name: N_('major pentatonic'), steps: [0, 2, 4, 7, 9], degrees: [1, 2, 3, 5, 6] },
  minpent: { name: N_('minor pentatonic'), steps: [0, 3, 5, 7, 10], degrees: [1, 3, 4, 5, 7] },
  blues: { name: N_('blues scale'), steps: [0, 3, 5, 6, 7, 10], degrees: [1, 3, 4, 5, 5, 7] },
  major: { name: N_('major scale'), steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { name: N_('natural minor'), steps: [0, 2, 3, 5, 7, 8, 10] },
  dorian: { name: N_('Dorian'), steps: [0, 2, 3, 5, 7, 9, 10] },
  mixolydian: { name: N_('Mixolydian'), steps: [0, 2, 4, 5, 7, 9, 10] },
  harmminor: { name: N_('harmonic minor'), steps: [0, 2, 3, 5, 7, 8, 11] },
  phrygdom: { name: N_('Phrygian dominant'), steps: [0, 1, 4, 5, 7, 8, 10], fromV: true }, // played from the V chord's root
};

const DEGREES = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };

/**
 * "bVII", "ii7", "iiø7", "#iv°", "IVmaj7" → {offset, quality} (offset in
 * semitones above the tonic). A flattened degree also gets `flat: true`, so it
 * is spelled with a flat in any key (D♭7 in C, B♭ in G, not C♯7 or A♯).
 */
export function parseRoman(token) {
  const m = String(token).match(/^([b#♭♯]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(.*)$/);
  if (!m) throw new Error(`Bad chord numeral: ${token}`);
  const acc = /[b♭]/.test(m[1]) ? -1 : /[#♯]/.test(m[1]) ? 1 : 0;
  const minor = m[2] === m[2].toLowerCase();
  const offset = mod12(DEGREES[m[2].toUpperCase()] + acc);
  const suffix = m[3];
  const quality = suffix === '' ? (minor ? 'm' : '')
    : suffix === '7' ? (minor ? 'm7' : '7')
      : suffix === 'maj7' ? 'maj7'
        : /^ø7?$/.test(suffix) ? 'm7b5'
          : /^°7?$/.test(suffix) ? 'dim'
            : suffix;
  return acc < 0 ? { offset, quality, flat: true } : { offset, quality };
}

/** The bars of a progression as [[{offset, quality[, beats]}, …], …]. */
export function progressionBars(prog) {
  return prog.bars.split('|').map((bar) => bar.trim().split(/\s+/).map((tok) => {
    const [num, beats] = tok.split(':');
    const c = parseRoman(num);
    return beats ? { ...c, beats: Number(beats) } : c;
  }));
}

/**
 * Beats for each chord of a bar: as written, or shared out in whole beats, the
 * first chords taking any extra (two chords in 3/4: 2 + 1; in 5/4: 3 + 2).
 */
export function barLengths(bar, beats) {
  if (bar.every((c) => c.beats > 0) && bar.reduce((a, c) => a + c.beats, 0) === beats) return bar.map((c) => c.beats);
  const n = Math.min(bar.length, beats), base = Math.floor(beats / n), extra = beats % n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

export const COUNT_IN_BARS = 1;

// Grooves for each time signature (see backing.js): the first is the default.
export const METER_FEELS = {
  4: ['pop', 'rock', 'ballad', 'shuffle', 'slowblues', 'swing', 'funk', 'bossa', 'son', 'country'],
  3: ['waltz', 'jazzwaltz'],
  5: ['five', 'jazzfive'],
};
export const METERS = [4, 3, 5];
// A blank page has no progression: just a key, a meter and a groove.
export const COMPOSE_FEELS = METER_FEELS;
const SWUNG = new Set(['shuffle', 'slowblues', 'swing', 'jazzwaltz', 'jazzfive']);

/** A 4/4 groove in another meter: its own if it has one, else the swung or straight one. */
export function feelForMeter(feel, beats) {
  const list = METER_FEELS[beats] || METER_FEELS[4];
  if (list.includes(feel)) return feel;
  return SWUNG.has(feel) ? list[list.length - 1] : list[0];
}
const BLANK_SCALES = { major: ['majpent', 'major'], minor: ['minpent', 'minor'] };

/** The progression (or a stand-in for a blank page) a backing-track spec is built on. */
export function specProgression(spec) {
  const p = spec.progression && PROGRESSION_BY_ID[spec.progression];
  if (p) return p;
  const mode = spec.mode === 'minor' ? 'minor' : 'major';
  return { id: null, name: N_('Blank page'), mode, feel: spec.feel || 'pop', tempo: spec.tempo || 100, bars: '', scales: BLANK_SCALES[mode] };
}

/** Is this spec a blank page (composed chord by chord) rather than a standard progression? */
export const isCompose = (spec) => !spec.progression;

/** Beats in a bar for a spec: 4, 3 or 5. */
export const specBeats = (spec) => ([3, 5].includes(Number(spec.beats)) ? Number(spec.beats) : 4);

/** The groove a spec is played in: chosen (blank page) or the progression's own, fitted to the meter. */
export function specFeel(spec) {
  const beats = specBeats(spec);
  if (isCompose(spec)) return (METER_FEELS[beats] || []).includes(spec.feel) ? spec.feel : METER_FEELS[beats][0];
  return feelForMeter(specProgression(spec).feel, beats);
}

/** Can this spec be spiced up? (Jazz progressions.) */
export const canSpice = (spec) => !isCompose(spec) && specProgression(spec).style === 'jazz';

const sameChord = (a, b) => a.root === b.root && a.quality === b.quality && (a.bass ?? -1) === (b.bass ?? -1);

/**
 * Lay a progression out over `bars` bars in a key (cycling the pattern), as a
 * score the renderer, player and exporters understand. `edits` maps a beat to
 * a chord name picked by hand: that chord starts on that beat and lasts until
 * the next chord change, so a bar can be split into several chords.
 */
export function jamScore(spec) {
  const prog = specProgression(spec);
  const beats = specBeats(spec);
  const key = makeKey(spec.tonic, prog.mode);
  const pattern = prog.bars ? progressionBars(prog) : [];
  const total = spec.bars * beats;
  // The progression's own chords, by the beat they start on.
  let list = [];
  for (let b = 0; b < spec.bars; b++) {
    const bar = pattern.length ? pattern[b % pattern.length] : null;
    if (!bar) continue;
    let at = b * beats;
    barLengths(bar, beats).forEach((len, i) => {
      list.push({ start: at, dur: len, root: mod12(key.tonic + bar[i].offset), quality: bar[i].quality, ...(bar[i].flat ? { flat: true } : {}) });
      at += len;
    });
  }
  if (spec.spice && canSpice(spec)) list = spiceChords(list, { level: Number(spec.spice), seed: spec.seed, beatsPerBar: beats });
  const base = new Map(list.map((c) => [c.start, { root: c.root, quality: c.quality, ...(c.flat ? { flat: true } : {}) }]));
  if (!list.length) base.set(0, { root: -1, quality: '' });
  const chords = [];
  for (let beat = 0; beat < total; beat++) {
    const edit = spec.edits && spec.edits[beat];
    const picked = edit != null && parseChord(edit);
    const next = picked || base.get(beat);
    const last = chords[chords.length - 1];
    if (!next) { if (last) last.dur += 1; continue; }
    // The same chord again is no change: it runs on as one (marked hand-picked if either was).
    if (last && sameChord(last, next)) { last.dur += 1; if (picked) last.edited = true; continue; }
    chords.push({ start: beat, dur: 1, root: next.root, quality: next.quality, ...(next.bass != null ? { bass: next.bass } : {}), ...(next.flat ? { flat: true } : {}), ...(picked ? { edited: true } : {}) });
  }
  const spb = 60 / spec.tempo, lead = spec.countIn ? COUNT_IN_BARS * beats * spb : 0;
  return {
    tempo: spec.tempo,
    beatsPerBar: beats,
    beatTimes: Array.from({ length: total + 1 }, (_, i) => lead + i * spb),
    key,
    measures: spec.bars,
    autoMeasures: spec.bars,
    audioMeasures: spec.bars,
    startOffset: 0,
    startExtraBars: 0,
    startTrimmed: 0,
    repeats: [],
    trimmed: 0,
    chords,
    notes: [],
    clef: 'treble',
    transpose: 0,
    instrument: 'piano',
    slashes: true,
    melodyEdited: false,
    jam: { progression: prog, feel: specFeel(spec), lead, patternBars: pattern.length || 4, voice: spec.voice || 'auto', bassStyle: spec.bassStyle === 'steady' ? 'steady' : 'varied' },
  };
}

/** Chords that belong to a key, for quick picking: [{root, quality, numeral}]. */
export function keyChords(key) {
  const minor = key.mode === 'minor';
  const list = minor
    ? ['i', 'iiø7', 'bIII', 'iv', 'v', 'V7', 'bVI', 'bVII']
    : ['I', 'ii', 'iii', 'IV', 'V', 'V7', 'vi', 'viiø7'];
  return list.map((n) => {
    const c = parseRoman(n);
    return { root: mod12(key.tonic + c.offset), quality: c.quality, numeral: n.replace('b', '♭') };
  });
}

/** Spell a scale by letter names, e.g. A harmonic minor → A B C D E F G#. */
export function spellScale(rootName, sc) {
  const ri = LETTERS.indexOf(rootName[0]);
  const rootPc = mod12(PC_SHARP.indexOf(rootName[0]) + (rootName[1] === '#' ? 1 : rootName[1] === 'b' ? -1 : 0));
  const degrees = sc.degrees || sc.steps.map((_, i) => i + 1);
  const name = (step, degree) => {
    const letter = LETTERS[(ri + degree - 1) % 7];
    let alter = mod12(rootPc + step - PC_SHARP.indexOf(letter));
    if (alter > 6) alter -= 12;
    return letter + (alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter));
  };
  return sc.steps.map((step, i) => {
    const n = name(step, degrees[i]);
    // The blues "flat five": write it as a sharp four rather than Cb or Fb.
    return n === 'Cb' || n === 'Fb' || n.endsWith('bb') ? name(step, degrees[i] - 1) : n;
  }).join(' ');
}

/** What to solo with: [{name: "A minor pentatonic", notes: "A C D E G"}]. */
export function soloScales(prog, tonic) {
  const key = makeKey(tonic, prog.mode);
  const out = [];
  for (const id of prog.scales) {
    if (id === 'chords') { out.push({ name: N_('or follow each chord'), notes: N_('Dorian on m7, Mixolydian on 7, major on maj7, Locrian on m7♭5') }); continue; }
    const sc = SCALES[id];
    // The V of a minor key is spelled from the key's leading note (E in A minor, not Fb).
    const root = sc.fromV ? pcName(tonic + 7, key.fifths >= 0 ? 1 : -1) : pcName(tonic, key.fifths);
    out.push({ name: `${root} ${sc.name}${sc.fromV ? ' (over the V chord)' : ''}`, notes: spellScale(root, sc), root, scale: sc.name, fromV: !!sc.fromV });
  }
  return out;
}

/** Chord names of one pass through the pattern, e.g. "A7 | D7 | …". */
export function progressionInKey(prog, tonic) {
  const key = makeKey(tonic, prog.mode);
  return progressionBars(prog)
    .map((bar) => bar.map((c) => chordName({ root: mod12(tonic + c.offset), quality: c.quality, flat: c.flat }, key.fifths)).join(' '))
    .join(' | ');
}

/** A sensible default length: the pattern repeated to about 16 bars (blues: one chorus). */
export function defaultBars(prog) {
  if (!prog.bars) return 8;
  const n = progressionBars(prog).length;
  return n >= 12 ? n : n * Math.max(1, Math.round(16 / n));
}
