import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteBars, insertBars, keepBars, setChordAt, withTempo, deleteSpecBars, insertSpecBars, repeatSpec } from '../js/bars.js';
import { jamScore } from '../js/progressions.js';

// 4 bars of 4/4: C | F | G (with a note ringing over into bar 4) | C
const base = () => ({
  tempo: 120, beatsPerBar: 4, measures: 4, repeats: [{ start: 2, end: 3, times: 2 }],
  chords: [{ start: 0, dur: 4, root: 0, quality: '' }, { start: 4, dur: 4, root: 5, quality: '' }, { start: 8, dur: 8, root: 7, quality: '7' }],
  notes: [{ midi: 60, start: 0, dur: 1 }, { midi: 65, start: 4, dur: 2 }, { midi: 67, start: 10, dur: 4 }, { midi: 72, start: 14, dur: 1 }],
});
const ch = (sc) => sc.chords.map((c) => [c.start, c.dur, c.root]);

test('deleting a middle bar closes the gap', () => {
  const sc = deleteBars(base(), 1, 1);
  assert.equal(sc.measures, 3);
  assert.deepEqual(ch(sc), [[0, 4, 0], [4, 8, 7]]);
  assert.deepEqual(sc.notes.map((n) => [n.midi, n.start]), [[60, 0], [67, 6], [72, 10]]);
  assert.deepEqual(sc.repeats, [{ start: 1, end: 2, times: 2 }]);
  assert.equal(sc.beatTimes.length, 13);
});

test('deleting the last bar trims a ringing note and chord', () => {
  const sc = deleteBars(base(), 3, 3);
  assert.equal(sc.measures, 3);
  assert.deepEqual(ch(sc).at(-1), [8, 4, 7]);
  assert.deepEqual(sc.notes.find((n) => n.midi === 67).dur, 2);
  assert.ok(!sc.notes.some((n) => n.midi === 72));
  assert.deepEqual(sc.repeats, [], 'a repeat around a deleted bar goes');
});

test('cannot delete every bar', () => {
  assert.equal(deleteBars(base(), 0, 3).measures, 4);
});

test('keep a range', () => {
  const sc = keepBars(base(), 1, 2);
  assert.equal(sc.measures, 2);
  assert.deepEqual(ch(sc), [[0, 4, 5], [4, 4, 7]]);
  assert.deepEqual(sc.notes.map((n) => [n.midi, n.start]), [[65, 0], [67, 6]]);
});

test('insert a bar: the chord before it rings on, later music moves', () => {
  const sc = insertBars(base(), 2);
  assert.equal(sc.measures, 5);
  assert.deepEqual(ch(sc), [[0, 4, 0], [4, 8, 5], [12, 8, 7]]);
  assert.deepEqual(sc.notes.map((n) => n.start), [0, 4, 14, 18]);
  assert.deepEqual(sc.repeats, [{ start: 3, end: 4, times: 2 }]);
  const atStart = insertBars(base(), 0);
  assert.deepEqual(ch(atStart)[0], [0, 4, -1]);
});

test('a chord on any beat splits what was there', () => {
  let sc = setChordAt(base(), 6, { root: 9, quality: 'm' });
  assert.deepEqual(ch(sc), [[0, 4, 0], [4, 2, 5], [6, 2, 9], [8, 8, 7]]);
  sc = setChordAt(sc, 6, { root: 5, quality: '' });
  assert.deepEqual(ch(sc), [[0, 4, 0], [4, 4, 5], [8, 8, 7]], 'same chord again joins up');
});

test('tempo change keeps the bars', () => {
  const sc = withTempo(base(), 60);
  assert.equal(sc.beatTimes[4], 4);
  assert.equal(sc.notes.length, 4);
});

test('blank-page recipe: bars out and in', () => {
  const spec = { bars: 4, edits: { 0: 'C', 4: 'F', 6: 'Dm', 8: 'G7', 12: 'C' } };
  assert.deepEqual(deleteSpecBars(spec, 4, 1, 1), { bars: 3, edits: { 0: 'C', 4: 'G7', 8: 'C' } });
  assert.deepEqual(deleteSpecBars({ bars: 4, edits: { 0: 'C', 4: 'F' } }, 4, 1, 2), { bars: 2, edits: { 0: 'C', 4: 'F' } }, 'F carries on');
  assert.deepEqual(insertSpecBars(spec, 4, 1), { bars: 5, edits: { 0: 'C', 8: 'F', 10: 'Dm', 12: 'G7', 16: 'C' } });
});

test('a track repeated as one longer track sounds like looping it', () => {
  const chordAt = (sc, beat) => {
    const c = sc.chords.find((x) => beat >= x.start && beat < x.start + x.dur);
    return c ? `${c.root}:${c.quality}:${c.bass ?? ''}` : 'none';
  };
  const specs = [
    { progression: 'pop-axis', tonic: 2, tempo: 100, bars: 8, drums: true, bass: true, chords: true, countIn: false, seed: 1, edits: { 13: 'Em7' } },
    { progression: 'blues-12', tonic: 9, tempo: 90, bars: 6, drums: true, bass: true, chords: true, countIn: true, seed: 2, edits: {} },
    { progression: null, tonic: 0, mode: 'major', beats: 3, feel: 'waltz', tempo: 120, bars: 4, drums: true, bass: true, chords: true, countIn: false, seed: 3, edits: { 3: 'F', 7: 'G/B' } },
  ];
  for (const spec of specs) {
    const one = jamScore(spec), three = jamScore(repeatSpec(spec, 3));
    const T = one.measures * one.beatsPerBar;
    assert.equal(three.measures, one.measures * 3);
    for (let b = 0; b < 3 * T; b++) assert.equal(chordAt(three, b), chordAt(one, b % T), `${spec.progression} beat ${b}`);
  }
  assert.equal(repeatSpec(specs[0], 1), specs[0]);
});
