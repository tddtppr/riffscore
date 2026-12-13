import test from 'node:test';
import assert from 'node:assert/strict';
import { PROGRESSIONS, PROGRESSION_BY_ID, parseRoman, jamScore, soloScales, progressionInKey, defaultBars } from '../js/progressions.js';
import { FEELS, bassLine, compPart } from '../js/backing.js';
import { QUALITY_BY_ID, mod12 } from '../js/theory.js';

test('roman numerals', () => {
  assert.deepEqual(parseRoman('I'), { offset: 0, quality: '' });
  assert.deepEqual(parseRoman('vi'), { offset: 9, quality: 'm' });
  assert.deepEqual(parseRoman('V7'), { offset: 7, quality: '7' });
  assert.deepEqual(parseRoman('ii7'), { offset: 2, quality: 'm7' });
  assert.deepEqual(parseRoman('iiø7'), { offset: 2, quality: 'm7b5' });
  assert.deepEqual(parseRoman('bVII'), { offset: 10, quality: '' });
  assert.deepEqual(parseRoman('#iv°'), { offset: 6, quality: 'dim' });
  assert.deepEqual(parseRoman('IVmaj7'), { offset: 5, quality: 'maj7' });
});

test('every progression builds, in every key, with a groove that exists', () => {
  for (const p of PROGRESSIONS) {
    assert.ok(FEELS[p.feel], `${p.id}: feel ${p.feel}`);
    for (let tonic = 0; tonic < 12; tonic++) {
      const sc = jamScore({ progression: p.id, tonic, tempo: p.tempo, bars: defaultBars(p), countIn: true });
      assert.equal(sc.measures, defaultBars(p));
      assert.equal(sc.beatTimes.length, sc.measures * 4 + 1);
      // Chords tile the whole piece without gaps.
      let at = 0;
      for (const c of sc.chords) { assert.equal(c.start, at); assert.ok(QUALITY_BY_ID[c.quality], c.quality); at += c.dur; }
      assert.equal(at, sc.measures * 4);
      assert.ok(soloScales(p, tonic).length >= 1);
    }
  }
});

test('12-bar blues in A: chords, length, count-in and scales', () => {
  const p = PROGRESSION_BY_ID['blues-12'];
  assert.equal(progressionInKey(p, 9), 'A7 | A7 | A7 | A7 | D7 | D7 | A7 | A7 | E7 | D7 | A7 | E7');
  const sc = jamScore({ progression: 'blues-12', tonic: 9, tempo: 120, bars: 24, countIn: true });
  // Repeated chords are merged: A7 for 4 bars, D7 for 2, …, twice.
  assert.deepEqual(sc.chords.slice(0, 6).map((c) => [c.root, c.quality, c.start, c.dur]),
    [[9, '7', 0, 16], [2, '7', 16, 8], [9, '7', 24, 8], [4, '7', 32, 4], [2, '7', 36, 4], [9, '7', 40, 4]]);
  assert.equal(sc.beatTimes[0], 2); // one bar of count-in at 120 BPM
  assert.equal(sc.key.name, 'A major');
  assert.deepEqual(soloScales(p, 9).map((s) => s.notes), ['A C D Eb E G', 'A C D E G', 'A B C# E F#']);
  // Hand-picked chord replaces the pattern's.
  const ed = jamScore({ progression: 'blues-12', tonic: 9, tempo: 120, bars: 12, edits: { 36: 'F#m7' } });
  const c = ed.chords.find((x) => x.start === 36);
  assert.deepEqual([c.root, c.quality, c.edited], [6, 'm7', true]);
});

test('scale spelling uses letter names', () => {
  const s = (id, t) => soloScales(PROGRESSION_BY_ID[id], t).map((x) => `${x.name}: ${x.notes}`);
  assert.equal(s('latin-andalusian', 9)[1], 'A harmonic minor: A B C D E F G#');
  assert.equal(s('latin-andalusian', 9)[0], 'E Phrygian dominant (over the V chord): E F G# A B C D');
  assert.equal(s('funk-vamp', 6)[0], 'F# Dorian: F# G# A B C# D# E');
  assert.equal(s('pop-axis', 3)[1], 'Eb major scale: Eb F G Ab Bb C D');
});

test('backing parts: bass in range on chord tones at chord changes, comping uses the chord', () => {
  for (const p of PROGRESSIONS) {
    const sc = jamScore({ progression: p.id, tonic: 4, tempo: p.tempo, bars: defaultBars(p) });
    let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const bass = bassLine(sc, FEELS[p.feel], rand);
    assert.ok(bass.length >= sc.measures, p.id);
    for (const n of bass) assert.ok(n.midi >= 28 && n.midi <= 64, `${p.id} bass ${n.midi}`);
    // On the first beat of every chord the bass plays its root.
    for (const c of sc.chords) {
      const n = bass.find((b) => b.beat === c.start);
      if (n && FEELS[p.feel].bass !== 'tumbao') assert.equal(mod12(n.midi), c.root, `${p.id} root at ${c.start}`);
    }
    for (const h of compPart(sc, FEELS[p.feel], rand)) {
      const c = sc.chords.find((x) => h.beat >= x.start && h.beat < x.start + x.dur);
      const pcs = QUALITY_BY_ID[c.quality].intervals.map((i) => mod12(c.root + i));
      for (const m of h.midis) assert.ok(pcs.includes(mod12(m)), `${p.id} comp note`);
    }
  }
});
