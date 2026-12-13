import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatToTime, timeline, majMin, chordScores, noteScores, noteF, tempoVerdict, keyScore, summarize } from '../bench/metrics.js';
import { makeCases, reference, KINDS } from '../bench/cases.js';

const C = { root: 0, quality: '' }, Am = { root: 9, quality: 'm' }, G7 = { root: 7, quality: '7' };
const seg = (t0, t1, c) => ({ t0, t1, ...c });

test('beat times interpolate and extrapolate', () => {
  const bt = [0, 0.5, 1, 1.5];
  assert.equal(beatToTime(bt, 1.5), 0.75);
  assert.equal(beatToTime(bt, -1), -0.5);
  assert.equal(beatToTime(bt, 5), 2.5);
  const tl = timeline({ beatTimes: bt, chords: [{ start: 0, dur: 2, ...C }], notes: [{ start: 1, dur: 1, midi: 60 }] });
  assert.deepEqual(tl.chords[0], { t0: 0, t1: 1, root: 0, quality: '' });
  assert.deepEqual(tl.notes[0], { t0: 0.5, t1: 1, midi: 60 });
});

test('major/minor classes', () => {
  assert.equal(majMin(C), 'maj');
  assert.equal(majMin(G7), 'maj');
  assert.equal(majMin(Am), 'min');
  assert.equal(majMin({ root: 2, quality: 'm7b5' }), null);
  assert.equal(majMin({ root: 2, quality: 'sus4' }), null);
  assert.equal(majMin({ root: -1, quality: '' }), 'N');
});

test('chord scores weigh by time', () => {
  const ref = [seg(0, 2, C), seg(2, 4, Am)];
  const perfect = chordScores(ref, ref);
  assert.equal(Math.round(perfect.root * 100), 100);
  assert.equal(perfect.refChanges, 1);
  // Half the time on the wrong root; then a C7 for C (root and maj/min right, not exact).
  const est = [seg(0, 1, C), seg(1, 2, G7), seg(2, 4, Am)];
  const s = chordScores(ref, est);
  assert.ok(Math.abs(s.root - 0.75) < 0.01, `root ${s.root}`);
  const s2 = chordScores(ref, [seg(0, 2, { root: 0, quality: '7' }), seg(2, 4, Am)]);
  assert.ok(s2.root > 0.99 && s2.majmin > 0.99 && Math.abs(s2.exact - 0.5) < 0.01);
  // Nothing detected counts as wrong, except where the reference has no chord either.
  const s3 = chordScores([seg(0, 1, { root: -1, quality: '' }), seg(1, 2, C)], []);
  assert.ok(Math.abs(s3.root - 0.5) < 0.01);
  // Slash chords: exact needs the same bass.
  const s4 = chordScores([seg(0, 1, { ...C, bass: 4 })], [seg(0, 1, C)]);
  assert.ok(s4.root > 0.99 && s4.exact < 0.01);
});

test('note scores match onsets within the tolerance, once each', () => {
  const ref = [{ t0: 0, t1: 0.5, midi: 60 }, { t0: 0.5, t1: 1, midi: 62 }, { t0: 1, t1: 2, midi: 64 }];
  const est = [{ t0: 0.03, t1: 0.5, midi: 60 }, { t0: 0.52, t1: 1, midi: 74 }, { t0: 1.3, t1: 2, midi: 64 }, { t0: 0.04, t1: 0.1, midi: 60 }];
  const s = noteScores(ref, est, { tol: 0.1 });
  assert.equal(s.hits, 1);
  assert.equal(s.octaveHits, 2); // 74 is D an octave up
  const f = noteF(s);
  assert.equal(f.precision, 0.25);
  assert.ok(Math.abs(f.recall - 1 / 3) < 1e-9);
});

test('tempo verdicts', () => {
  assert.equal(tempoVerdict(100, 102), 'ok');
  assert.equal(tempoVerdict(100, 199), 'double');
  assert.equal(tempoVerdict(100, 50), 'half');
  assert.equal(tempoVerdict(100, 133), 'wrong');
});

test('key scores give part marks for related keys', () => {
  const k = (tonic, mode) => ({ tonic, mode });
  assert.equal(keyScore(k(0, 'major'), k(0, 'major')), 1);
  assert.equal(keyScore(k(0, 'major'), k(7, 'major')), 0.5);
  assert.equal(keyScore(k(0, 'major'), k(9, 'minor')), 0.3);
  assert.equal(keyScore(k(9, 'minor'), k(0, 'major')), 0.3);
  assert.equal(keyScore(k(0, 'major'), k(0, 'minor')), 0.2);
  assert.equal(keyScore(k(0, 'major'), k(2, 'major')), 0);
});

test('summaries weigh chords by time and add up notes', () => {
  const rows = [
    { chords: { seconds: 10, root: 1, majmin: 1, majminSeconds: 10, exact: 1, refChanges: 4, estChanges: 4 }, notes: { ref: 10, est: 10, hits: 10, octaveHits: 10 }, tempo: 'ok', meter: true, key: true },
    { chords: { seconds: 30, root: 0.5, majmin: 0.5, majminSeconds: 30, exact: 0, refChanges: 4, estChanges: 8 }, notes: { ref: 10, est: 10, hits: 0, octaveHits: 5 }, tempo: 'double', meter: true, key: false },
  ];
  const s = summarize(rows);
  assert.equal(s.chords.root, 0.625);
  assert.equal(s.chords.changeRatio, 1.5);
  assert.equal(s.notes.f, 0.5);
  assert.equal(s.notes.octaveF, 0.75);
  assert.equal(s.tempo, 0.5);
  assert.equal(s.key, 0.5);
});

test('test songs are the same for the same seed, and their answers line up', () => {
  const a = makeCases({ seed: 7, count: 5 }), b = makeCases({ seed: 7, count: 5 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, makeCases({ seed: 8, count: 5 }));
  assert.equal(a.length, 5 * KINDS.length);
  for (const c of a) {
    const ref = reference(c);
    if (c.kind !== 'melody') {
      assert.ok(ref.chords.length > 0, c.id);
      // Chords cover the song without gaps.
      for (let i = 1; i < ref.chords.length; i++) assert.ok(Math.abs(ref.chords[i].t0 - ref.chords[i - 1].t1) < 1e-9, c.id);
    }
    if (c.melody) {
      assert.ok(ref.notes.length > 3, c.id);
      for (const n of c.melody.notes) assert.ok(n.dur > 0 && n.midi >= 52 && n.midi <= 81, c.id);
    }
  }
});
