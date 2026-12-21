// Test songs for the benchmark, made from a seed so every run uses the same
// set. Pure: this only describes the songs (backing-track specs and melodies);
// bench.js renders them to audio. The right answers come with them.
//
// Kinds:
//   band    backing track with drums and bass (what Jam along makes)
//   chords  chords alone (like strumming a guitar or comping on a piano)
//   melody  a single line alone (like recording a riff or humming a tune)
//   lead    a melody over soft chords
//   overdub a melody recorded over a backing track (Add melody): the beat grid
//           is known, but the recording comes in late by an unknown latency
//   overlay a melody recorded over one of your recordings (experimental Add
//           melody): chords alone, then a melody fitted to the beats detected
//           in them, late by an unknown latency

import { PROGRESSIONS, progressionBars, keyChords, jamScore, COMPOSE_FEELS } from '../js/progressions.js';
import { FEELS } from '../js/backing.js';
import { makeKey, chordName, mod12 } from '../js/theory.js';

export const KINDS = ['band', 'chords', 'melody', 'lead', 'overdub', 'overlay'];

/** Small seeded generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const int = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

// Where each sampled voice sounds natural for a melody (MIDI, sounding pitch).
const MELODY_RANGE = { piano: [60, 81], guitar: [52, 76], voice: [55, 74] };
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];

// The progressions the test songs are drawn from: the set the baseline was
// made with, so adding progressions to the app doesn't change the songs (and
// make comparisons with baseline.json meaningless).
const BENCH_IDS = new Set(['pop-axis', 'pop-sensitive', 'pop-50s', 'pop-canon', 'pop-royal', 'rock-mixo', 'rock-aeolian', 'rock-classic', 'rock-ballad',
  'blues-12', 'blues-quick', 'blues-minor', 'blues-8', 'jazz-251', 'jazz-251-minor', 'jazz-turnaround', 'jazz-rhythm', 'jazz-blues', 'jazz-cycle',
  'funk-vamp', 'funk-dorian', 'funk-soul', 'latin-andalusian', 'latin-bossa', 'latin-montuno', 'folk-country', 'folk-bluegrass', 'folk-ballad']);
const BENCH_PROGRESSIONS = PROGRESSIONS.filter((p) => BENCH_IDS.has(p.id));

/** A chord-progression spec: a standard progression, or (sometimes) a blank page with chords picked per bar. */
function progressionSpec(rand, { drums, bass }) {
  const tonic = int(rand, 0, 11);
  const seed = int(rand, 1, 1e9);
  if (rand() < 0.2) {
    // Blank page, often in 3/4, with a chord picked on every bar (sometimes two).
    const mode = rand() < 0.6 ? 'major' : 'minor';
    const beats = rand() < 0.5 ? 3 : 4;
    const key = makeKey(tonic, mode), chips = keyChords(key);
    const bars = 8, edits = {};
    for (let b = 0; b < bars; b++) {
      edits[b * beats] = chordName(pick(rand, chips), key.fifths);
      if (beats === 4 && rand() < 0.25) edits[b * beats + 2] = chordName(pick(rand, chips), key.fifths);
    }
    return { progression: null, tonic, mode, beats, feel: pick(rand, COMPOSE_FEELS[beats]), tempo: int(rand, 70, 140), bars, drums, bass, chords: true, countIn: false, seed, edits };
  }
  const prog = pick(rand, BENCH_PROGRESSIONS);
  const n = progressionBars(prog).length;
  const bars = n >= 8 ? n : n * Math.ceil(8 / n);
  const edits = {};
  if (rand() < 0.3) {
    // A couple of hand-picked chords, as people do.
    const key = makeKey(tonic, prog.mode), chips = keyChords(key);
    for (let k = 0; k < 2; k++) edits[int(rand, 1, bars - 1) * 4 + (rand() < 0.3 ? 2 : 0)] = chordName(pick(rand, chips), key.fifths);
  }
  const tempo = Math.round(prog.tempo * (0.85 + rand() * 0.3));
  return { progression: prog.id, tonic, tempo, bars, drums, bass, chords: true, countIn: false, seed, edits };
}

/** A singable line in a key: mostly steps, some leaps, a few rests. Notes in beats. */
function melodyLine(rand, { tonic, mode, beats, bars, voice }) {
  const [lo, hi] = MELODY_RANGE[voice];
  const steps = mode === 'minor' ? MINOR : MAJOR;
  const pitches = [];
  for (let m = lo; m <= hi; m++) if (steps.includes(mod12(m - tonic))) pitches.push(m);
  let i = Math.floor(pitches.length / 2);
  const notes = [], total = bars * beats;
  let t = 0;
  while (t < total) {
    const dur = Math.min(total - t, pick(rand, [0.5, 0.5, 1, 1, 1, 1.5, 2]));
    if (rand() < 0.12 && t > 0) { t += dur; continue; } // a rest
    const r = rand();
    i += r < 0.35 ? 1 : r < 0.7 ? -1 : r < 0.85 ? int(rand, 2, 4) : -int(rand, 2, 4);
    i = Math.max(0, Math.min(pitches.length - 1, i));
    notes.push({ start: t, dur, midi: pitches[i] });
    t += dur;
  }
  return notes;
}

/** Recording instrument that matches a groove's chord voice. */
const instrumentFor = (spec) => (FEELS[jamScore(spec).jam.feel] || FEELS.pop).voice === 'guitar' ? 'guitar' : 'piano';

/** `count` songs of each kind from `seed`: [{id, kind, instrument, spec?, melody?, tempo, beats, key}]. */
export function makeCases({ seed = 1, count = 10 } = {}) {
  const rand = rng(seed);
  const out = [];
  for (const kind of KINDS) {
    for (let k = 0; k < count; k++) {
      const id = `${kind}-${k + 1}`;
      if (kind === 'band' || kind === 'chords') {
        const spec = progressionSpec(rand, kind === 'band' ? { drums: true, bass: true } : { drums: false, bass: rand() < 0.3 });
        const sc = jamScore(spec);
        out.push({ id, kind, instrument: instrumentFor(spec), spec, tempo: spec.tempo, beats: sc.beatsPerBar, key: sc.key.name });
      } else if (kind === 'melody') {
        const voice = pick(rand, ['piano', 'guitar', 'voice']);
        const tonic = int(rand, 0, 11), mode = rand() < 0.65 ? 'major' : 'minor', beats = rand() < 0.25 ? 3 : 4;
        const bars = int(rand, 4, 8), tempo = int(rand, 70, 140);
        const notes = melodyLine(rand, { tonic, mode, beats, bars, voice });
        out.push({ id, kind, instrument: voice, melody: { voice, notes }, tempo, beats, bars, key: makeKey(tonic, mode).name });
      } else if (kind === 'overdub') {
        const voice = pick(rand, ['piano', 'guitar', 'voice']);
        const tonic = int(rand, 0, 11), mode = rand() < 0.65 ? 'major' : 'minor', beats = rand() < 0.25 ? 3 : 4;
        const bars = int(rand, 4, 8), tempo = int(rand, 70, 140);
        const notes = melodyLine(rand, { tonic, mode, beats, bars, voice });
        const lag = Math.round(rand() * 150) / 1000; // unknown latency left after the browser's estimate
        out.push({ id, kind, instrument: voice, melody: { voice, notes }, lag, tempo, beats, bars, key: makeKey(tonic, mode).name });
      } else if (kind === 'overlay') {
        // A recording of chords (no drums or bass), then a melody played over it in the same key and meter.
        const spec = progressionSpec(rand, { drums: false, bass: false });
        const sc = jamScore(spec);
        const voice = pick(rand, ['piano', 'voice', 'guitar']);
        const notes = melodyLine(rand, { tonic: sc.key.tonic, mode: sc.key.mode, beats: sc.beatsPerBar, bars: spec.bars, voice });
        const lag = Math.round(rand() * 150) / 1000;
        out.push({ id, kind, instrument: voice, recInstrument: instrumentFor(spec), spec, melody: { voice, notes }, lag, tempo: spec.tempo, beats: sc.beatsPerBar, key: sc.key.name });
      } else {
        // lead: chords alone (no drums or bass), with a melody on top in the same key and meter
        const spec = progressionSpec(rand, { drums: false, bass: false });
        const sc = jamScore(spec);
        const voice = pick(rand, ['piano', 'voice', 'guitar']);
        const notes = melodyLine(rand, { tonic: sc.key.tonic, mode: sc.key.mode, beats: sc.beatsPerBar, bars: spec.bars, voice });
        out.push({ id, kind, instrument: voice, spec, melody: { voice, notes }, tempo: spec.tempo, beats: sc.beatsPerBar, key: sc.key.name });
      }
    }
  }
  return out;
}

/** The right answers for a case, on the audio's clock: {chords, notes} like metrics.timeline(). */
export function reference(c) {
  const spb = 60 / c.tempo;
  const chords = c.spec
    ? jamScore(c.spec).chords.map((ch) => ({ t0: ch.start * spb, t1: (ch.start + ch.dur) * spb, root: ch.root, quality: ch.quality, ...(ch.bass != null ? { bass: ch.bass } : {}) }))
    : null;
  const notes = c.melody ? c.melody.notes.map((n) => ({ t0: n.start * spb, t1: (n.start + n.dur) * spb, midi: n.midi })) : null;
  return { chords, notes };
}
