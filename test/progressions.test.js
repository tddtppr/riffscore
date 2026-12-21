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
  assert.deepEqual(parseRoman('bVII'), { offset: 10, quality: '', flat: true });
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

test('flattened degrees are spelled with flats in sharp keys', () => {
  assert.equal(progressionInKey(PROGRESSION_BY_ID['jazz-tritone'], 0), 'Dm7 | Db7 | Cmaj7 | Cmaj7');
  assert.equal(progressionInKey(PROGRESSION_BY_ID['rock-garage'], 7), 'G | Bb | C | G');
  assert.equal(progressionInKey(PROGRESSION_BY_ID['rock-mixo'], 2), 'D | C | G | D');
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

// The chord's notes; jazz grooves also colour chords with the 9th and 13th (rootless voicings).
const chordTones = (c, feel) => [...QUALITY_BY_ID[c.quality].intervals, ...(feel.jazz ? [2, 9] : [])].map((i) => mod12(c.root + i));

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
      const pcs = chordTones(c, FEELS[p.feel]);
      for (const m of h.midis) assert.ok(pcs.includes(mod12(m)), `${p.id} comp note`);
    }
  }
});

test('fuller voicings: only chord tones, two hands on piano, real shapes on guitar', async () => {
  const { fullVoicing, upperVoicing } = await import('../js/sound.js');
  for (let root = 0; root < 12; root++) {
    for (const q of Object.keys(QUALITY_BY_ID)) {
      const pcs = QUALITY_BY_ID[q].intervals.map((i) => mod12(root + i));
      const piano = fullVoicing({ root, quality: q }, 'piano');
      assert.ok(piano.length >= 4, `${root}${q} piano has ${piano.length} notes`);
      for (const m of piano) assert.ok(pcs.includes(mod12(m)), `${root}${q} piano ${m}`);
      assert.ok(piano[0] >= 43 && piano[0] <= 54 && mod12(piano[0]) === root, 'left hand starts on the root');
      assert.ok(Math.max(...piano) <= 81, 'right hand stays in range');
      for (const m of fullVoicing({ root, quality: q }, 'guitar')) assert.ok(pcs.includes(mod12(m)) && m >= 40 && m <= 88, `${root}${q} guitar ${m}`);
      assert.ok(upperVoicing({ root, quality: q }).every((m) => m >= 55));
    }
  }
});

test('stereo WAV header', async () => {
  const { encodeWav } = await import('../js/audio.js');
  const L = new Float32Array([0.5, -0.5]), R = new Float32Array([0.25, 0]);
  const v = new DataView(await encodeWav([L, R], 32000).arrayBuffer());
  assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getUint32(28, true), 32000 * 4);
  assert.equal(v.getUint16(32, true), 4);
  assert.equal(v.getUint32(40, true), 8);
  assert.ok(Math.abs(v.getInt16(46, true) / 0x7fff - 0.25) < 1e-3, 'interleaved L, R');
});

test('mix finishing: louder on average, never clips', async () => {
  const { finish } = await import('../js/backing.js');
  const L = new Float32Array(32000), R = new Float32Array(32000);
  for (let i = 0; i < L.length; i++) { L[i] = 0.05 * Math.sin(i / 7); R[i] = 0.05 * Math.sin(i / 9); }
  L[1000] = 0.9; R[2000] = -0.9; // drum peaks
  finish([L, R]);
  let peak = 0, sum = 0;
  for (const d of [L, R]) for (const v of d) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
  assert.ok(peak < 0.86, `peak ${peak}`);
  assert.ok(Math.abs(20 * Math.log10(Math.sqrt(sum / 64000)) + 15) < 0.6, 'about -15 dB RMS');
});

test('a chord picked on a beat splits the bar and lasts until the next change', () => {
  const sc = jamScore({ progression: 'pop-axis', tonic: 0, tempo: 100, bars: 4, edits: { 2: 'Em' } });
  assert.deepEqual(sc.chords.slice(0, 3).map((c) => [c.start, c.dur, c.root, c.quality]), [[0, 2, 0, ''], [2, 2, 4, 'm'], [4, 4, 7, '']]);
  assert.ok(sc.chords[1].edited);
});

test('blank page: no chords until you add them, in 3/4', () => {
  const blank = jamScore({ progression: null, mode: 'minor', beats: 3, tonic: 9, tempo: 120, bars: 4 });
  assert.equal(blank.beatsPerBar, 3);
  assert.equal(blank.key.name, 'A minor');
  assert.deepEqual(blank.chords, [{ start: 0, dur: 12, root: -1, quality: '' }]);
  const sc = jamScore({ progression: null, mode: 'minor', beats: 3, tonic: 9, tempo: 120, bars: 4, edits: { 3: 'Dm', 6: 'E7' } });
  assert.deepEqual(sc.chords.map((c) => [c.start, c.dur, c.root]), [[0, 3, -1], [3, 3, 2], [6, 6, 4]]);
});

test('no bass or chords where there is no chord; 3/4 grooves stay in the bar', () => {
  const sc = jamScore({ progression: null, mode: 'major', beats: 3, tonic: 0, tempo: 120, bars: 4, feel: 'waltz', edits: { 3: 'F', 6: 'G7', 9: 'C' } });
  const rand = () => 0.5;
  for (const feel of ['waltz', 'jazzwaltz']) {
    const bass = bassLine(sc, FEELS[feel], rand), comp = compPart(sc, FEELS[feel], rand);
    assert.ok(bass.length && comp.length, feel);
    assert.ok(bass.every((n) => n.beat >= 3), `${feel}: bass rests in the empty first bar`);
    assert.ok(comp.every((h) => h.beat >= 3), `${feel}: chords rest in the empty first bar`);
    for (const h of comp) {
      const c = sc.chords.find((x) => h.beat >= x.start && h.beat < x.start + x.dur);
      const pcs = chordTones(c, FEELS[feel]);
      assert.ok(h.midis.every((m) => pcs.includes(mod12(m))), `${feel}: chord tones`);
    }
  }
});

test('key chords for quick picking', async () => {
  const { keyChords } = await import('../js/progressions.js');
  const { makeKey } = await import('../js/theory.js');
  assert.deepEqual(keyChords(makeKey(7, 'major')).slice(0, 4).map((c) => [c.root, c.quality]), [[7, ''], [9, 'm'], [11, 'm'], [0, '']]);
});

test('slash chords and extended chords: names, parsing, bass line, exports', async () => {
  const { parseChord, chordName, makeKey } = await import('../js/theory.js');
  const { toMusicXML } = await import('../js/musicxml.js');
  const { chordVoicing } = await import('../js/midi.js');
  const { fullVoicing } = await import('../js/sound.js');
  assert.deepEqual(parseChord('F/A'), { root: 5, quality: '', bass: 9 });
  assert.deepEqual(parseChord('Bbmaj9'), { root: 10, quality: 'maj9' });
  assert.deepEqual(parseChord('C/C'), { root: 0, quality: '' }, 'a bass equal to the root is no slash chord');
  assert.equal(chordName({ root: 5, quality: '', bass: 9 }), 'F/A');
  assert.equal(chordName({ root: 2, quality: 'm13', bass: 0 }), 'Dm13/C');
  // The backing track's bass plays A under F/A.
  const sc = jamScore({ progression: null, mode: 'major', tonic: 0, tempo: 100, bars: 2, feel: 'pop', edits: { 0: 'C', 4: 'F/A' } });
  assert.deepEqual(sc.chords.map((c) => chordName(c)), ['C', 'F/A']);
  const bass = bassLine(sc, FEELS.pop, () => 0.5);
  assert.equal(mod12(bass.find((n) => n.beat === 4).midi), 9);
  assert.equal(mod12(fullVoicing(sc.chords[1], 'piano')[0]), 9, 'piano left hand on A');
  assert.equal(mod12(chordVoicing(sc.chords[1])[0]), 9, 'MIDI bass note A');
  const xml = toMusicXML({ ...sc, notes: [], key: makeKey(0, 'major') }, 'Slash');
  assert.match(xml, /<bass><bass-step>A<\/bass-step><\/bass>/);
  assert.match(toMusicXML({ ...sc, chords: [{ start: 0, dur: 8, root: 0, quality: '13' }] }, 'x'), /dominant-13th/);
});
