import test from 'node:test';
import assert from 'node:assert/strict';
import { packScore, unpackScore, shareUrl, readShare, shareId } from '../js/share.js';
import { makeKey } from '../js/theory.js';

const score = {
  tempo: 96, beatsPerBar: 3, key: makeKey(9, 'minor'), measures: 4, instrument: 'guitar', clef: 'treble', transpose: 12,
  repeats: [{ start: 0, end: 1, times: 2 }],
  chords: [{ start: 0, dur: 6, root: 9, quality: 'm' }, { start: 6, dur: 6, root: 4, quality: '7' }],
  notes: [{ midi: 64, start: 0, dur: 1 }, { midi: 67, start: 1.5, dur: 0.5 }, { midi: 69, start: 1 / 3, dur: 2 / 3 }],
};

test('a score survives the trip through a link', async () => {
  const url = await shareUrl({ k: 'score', t: 'My riff', s: packScore(score) }, 'https://riffscore.app/');
  assert.ok(url.startsWith('https://riffscore.app/#share=z'));
  const data = await readShare(url.slice(url.indexOf('#')));
  assert.equal(data.t, 'My riff');
  const back = unpackScore(data.s);
  assert.equal(back.tempo, 96); assert.equal(back.beatsPerBar, 3); assert.equal(back.key.name, 'A minor');
  assert.deepEqual(back.chords, score.chords);
  assert.deepEqual(back.notes.map((n) => n.midi), [64, 67, 69]);
  assert.ok(Math.abs(back.notes[2].start - 1 / 3) < 0.001);
  assert.deepEqual(back.repeats, score.repeats);
  assert.equal(back.beatTimes.length, 13);
});

test('damaged or hostile links are cleaned up or refused', async () => {
  const bad = unpackScore({ tp: 'x', b: 99, m: 2, i: 'constructor', x: 7, ch: [[0, 4, 99, 'evil'], [0, 4, 0, 'toString'], 'no'], n: [[200, 0, 1], [60, -1, 1], [60, 0, 1]] });
  assert.equal(bad.beatsPerBar, 4); assert.equal(bad.instrument, 'piano'); assert.equal(bad.transpose, 0);
  assert.equal(bad.notes.length, 1);
  assert.deepEqual(bad.chords, [{ start: 0, dur: 8, root: -1, quality: '' }]);
  await assert.rejects(readShare('#share=zAAAA'));
  assert.equal(await readShare('#other'), null);
});

test('the same link always gets the same id', async () => {
  assert.equal(await shareId('#share=abc'), await shareId('#share=abc'));
  assert.notEqual(await shareId('#share=abc'), await shareId('#share=abd'));
});

test('a backing-track link is short', async () => {
  const spec = { progression: 'blues-12', tonic: 9, tempo: 92, bars: 12, drums: true, bass: true, chords: true, countIn: true, seed: 123456789, edits: { 8: 'D7' } };
  const url = await shareUrl({ k: 'jam', t: '12-bar blues in A', spec }, 'https://riffscore.app/');
  assert.ok(url.length < 300, url.length);
});
