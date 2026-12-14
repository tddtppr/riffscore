// Cutting bars out of the middle of a recording (splice.js), and moving chords
// on compositions and backing tracks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFeatures } from '../js/analysis.js';
import { transcribe } from '../js/transcribe.js';
import { beatToTime, timeToBeat } from '../js/score.js';
import { chordName } from '../js/theory.js';
import { cutSettings, cutTimes, spliceChannels, afterCut, CUT_LEAD } from '../js/splice.js';
import { moveChord } from '../js/bars.js';
import { jamScore } from '../js/progressions.js';

const names = (chords) => chords.map((c) => `${chordName(c, 0)}@${c.start}+${c.dur}`).join(' ');
const barChords = (sc) => Array.from({ length: sc.measures }, (_, b) => {
  const c = sc.chords.find((x) => x.start <= b * sc.beatsPerBar && x.start + x.dur > b * sc.beatsPerBar);
  return c ? chordName(c, 0) : '-';
});

test('splicing cuts the stretch out and crossfades the join', () => {
  const SR = 1000, n = 5000;
  const ch = Float32Array.from({ length: n }, (_, i) => (i < 2000 ? 1 : i < 3000 ? 5 : 2));
  const [out] = spliceChannels([ch], SR, 2, 3, 0.01);
  assert.equal(out.length, 4000);
  assert.equal(out[0], 1);
  assert.equal(out[1989], 1, 'untouched up to the fade');
  // Across the fade: from the kept sound before (1) to the sound leading into the kept part after (5).
  assert.ok(out[1990] > 0.99 && out[1990] < 1.5 && out[1999] > 4.5 && out[1999] < 5.2, `${out[1990]} … ${out[1999]}`);
  assert.equal(out[2000], 2, 'the kept part after the cut, from its first sample');
  assert.equal(out[3999], 2);
  // Stereo stays stereo; a cut past the end is clamped.
  const two = spliceChannels([ch, ch], SR, 4, 9);
  assert.equal(two.length, 2);
  assert.equal(two[1].length, 4000);
});

test('cut settings: grid, chord picks, notes, repeats, last bar and an added melody move with the music', () => {
  const M = 4, spb = 0.5, t0 = 1;
  const grid = Array.from({ length: 40 }, (_, i) => t0 - 2 * spb + i * spb); // two beats before bar 1, then on
  const score = {
    beatsPerBar: M, measures: 8, beatTimes: grid.slice(2, 2 + 33), beatGrid: grid, key: { fifths: 0 },
    // What those picks give: Am, then F picked on beat 9, ringing over the end of the cut (beat 12).
    chords: [{ start: 0, dur: 2, root: 0, quality: '' }, { start: 2, dur: 7, root: 9, quality: 'm' }, { start: 9, dur: 7, root: 5, quality: '' }, { start: 16, dur: 4, root: 7, quality: '' }, { start: 20, dur: 12, root: 0, quality: '' }],
  };
  const settings = {
    tempo: 120, endBar: 8, barShift: 2, startOffset: 0,
    chordEdits: { 2: 'Am', 9: 'F', 14: '', 16: 'G', 20: 'C' },
    notes: [{ start: 3, dur: 3, midi: 60 }, { start: 8, dur: 1, midi: 62 }, { start: 17, dur: 1, midi: 64 }],
    repeats: [{ start: 0, end: 0, times: 2 }, { start: 1, end: 3, times: 2 }, { start: 5, end: 6, times: 2 }],
    overdub: { instrument: 'voice', audio: true, start: 0.4, shift: 0, nudge: 0, detected: [{ start: 18, dur: 2, midi: 67 }] },
  };
  // Cut bars 2–3 (0-based 1..2): beats 4..11. Bar 1 starts at 1 s, so that's 3 s to 7 s.
  const { settings: s, cut, melodyCut } = cutSettings(settings, score, 1, 2, { melodyStart: 0.4 });
  assert.deepEqual(cut, [3 - CUT_LEAD, 7 - CUT_LEAD]);
  assert.equal(s.beats.length, grid.length - 8, 'eight beats fewer');
  assert.equal(s.beats[2 + 4], 3, 'bar 4’s downbeat (7 s) is now bar 2’s, at 3 s');
  assert.deepEqual(s.beats.slice(0, 6), grid.slice(0, 6), 'everything before the cut stays');
  assert.equal(s.beatsPerBar, 4);
  assert.equal(s.endBar, 6);
  assert.equal(s.barShift, 2, 'bar 1 isn’t touched');
  // Picks after the cut move up 8 beats; F (inside it) carries on from the join.
  assert.deepEqual(s.chordEdits, { 2: 'Am', 4: 'F', 6: '', 8: 'G', 12: 'C' });
  assert.deepEqual(s.notes, [{ start: 3, dur: 1, midi: 60 }, { start: 9, dur: 1, midi: 64 }]);
  assert.deepEqual(s.repeats, [{ start: 0, end: 0, times: 2 }, { start: 3, end: 4, times: 2 }], 'a repeat that overlaps the cut goes');
  // The melody's audio starts at 0.4 s: the same moments come out of it, and its start doesn't move.
  assert.deepEqual(melodyCut.map((x) => +x.toFixed(3)), [2.57, 6.57]);
  assert.equal(s.overdub.start, 0.4);
  assert.deepEqual(s.overdub.detected, [{ start: 10, dur: 2, midi: 67 }]);
  assert.equal(settings.chordEdits[9], 'F', 'the original settings are left alone');

  // A pick inside the cut that stopped before its end (a detected chord took over) doesn't carry.
  const stopped = { ...score, chords: [{ start: 0, dur: 6, root: 0, quality: '' }, { start: 6, dur: 2, root: 5, quality: '' }, { start: 8, dur: 24, root: 7, quality: '' }] };
  assert.deepEqual(cutSettings({ chordEdits: { 6: 'F' } }, stopped, 1, 2).settings.chordEdits, {});
  // A pick at the join wins over one carried from inside the cut.
  assert.deepEqual(cutSettings({ chordEdits: { 6: 'F', 12: 'G' } }, score, 1, 2).settings.chordEdits, { 4: 'G' });
  // A melody that starts inside the cut starts at the join.
  const late = cutSettings({ ...settings, overdub: { ...settings.overdub, start: 5 } }, score, 1, 2, { melodyStart: 5 });
  assert.equal(+late.settings.overdub.start.toFixed(3), 3 - CUT_LEAD);
  assert.deepEqual(late.melodyCut.map((x) => +x.toFixed(3)), [0, 2 - CUT_LEAD]);
  assert.equal(afterCut(2, 3, 7), 2);
  assert.equal(afterCut(5, 3, 7), null);
  assert.equal(afterCut(8, 3, 7), 4);
});

test('cutting a recording: the new take has the same bar lines, bar 1 and chords, minus the bars cut', () => {
  const SR = 44100, beat = 0.5, lead = 0.6;
  const pluck = (buf, t0, dur, midi, amp) => {
    const f = 440 * 2 ** ((midi - 69) / 12), s0 = Math.round(t0 * SR), n = Math.round(dur * SR);
    for (let i = 0; i < n && s0 + i < buf.length; i++) {
      const t = i / SR, env = Math.min(1, t / 0.005) * Math.exp(-t * 3) * (i > n - 400 ? (n - i) / 400 : 1);
      let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * f * h * t) / h;
      buf[s0 + i] += amp * env * v;
    }
  };
  // Two pickup strums of D, then G C D Em C G, a bar each.
  const G = [43, 55, 59, 62], Cc = [48, 55, 60, 64], D = [50, 57, 62, 66], Em = [40, 52, 55, 59];
  const prog = [G, Cc, D, Em, Cc, G];
  const buf = new Float32Array(Math.round((lead + (2 + 4 * prog.length) * beat + 1.5) * SR));
  for (let k = 0; k < 2; k++) for (const m of D) pluck(buf, lead + k * beat, beat, m, 0.15);
  prog.forEach((ch, bar) => { for (let k = 0; k < 4; k++) for (const m of ch) pluck(buf, lead + (2 + bar * 4 + k) * beat, beat, m, (k ? 0.2 : 0.35) / 2); });
  const opts = { instrument: 'guitar', melody: false, chordRes: 'bar', tempo: 120, beatsPerBar: 4, rigid: true };
  const F = extractFeatures(buf, SR, { minF: 70, maxF: 1400 });

  // Set bar 1 on the G (as in edits.test.js), and pick Am over the Em.
  const pre = transcribe(F, { ...opts, chordRes: 'beat' });
  const g = pre.chords.find((c) => c.root === 7), M = 4, t = beatToTime(pre.beatTimes, g.start);
  const set = { ...opts, barShift: g.start % M, startOffset: 0, endBar: 0, chordEdits: {} };
  set.startOffset = Math.round(timeToBeat(transcribe(F, set).beatTimes, t) / M);
  set.chordEdits = { 12: 'Am' };
  const before = transcribe(F, set);
  assert.deepEqual(barChords(before), ['G', 'C', 'D', 'Am', 'C', 'G'], names(before.chords));

  // Cut bars 2–3 (C D): what cutRecording does in app.js.
  const { settings, cut } = cutSettings(set, before, 1, 2);
  const [audio] = spliceChannels([buf], SR, ...cut);
  const after = transcribe(extractFeatures(audio, SR, { minF: 70, maxF: 1400 }), settings);
  assert.deepEqual(barChords(after), ['G', 'Am', 'C', 'G'], names(after.chords));
  assert.equal(after.measures, 4);
  assert.equal(after.key.name, before.key.name, 'the key stays as it was');
  assert.equal(settings.key, before.key.name);
  assert.ok(Math.abs(after.beatTimes[0] - before.beatTimes[0]) < 0.01, 'bar 1 starts where it did');
  // Bar 2 of the new take is old bar 4, beat for beat, moved up by the length cut.
  const gap = before.beatTimes[12] - before.beatTimes[4];
  for (let i = 0; i <= 8; i++) assert.ok(Math.abs(after.beatTimes[4 + i] - (before.beatTimes[12 + i] - gap)) < 0.002);

  // Cut again from the cut take: its grid carries on.
  const again = cutSettings(settings, after, 1, 1);
  const [audio2] = spliceChannels([audio], SR, ...again.cut);
  const twice = transcribe(extractFeatures(audio2, SR, { minF: 70, maxF: 1400 }), again.settings);
  assert.deepEqual(barChords(twice), ['G', 'C', 'G'], names(twice.chords));
});

test('moving a chord on a composition: the chord before rings on where it was', () => {
  const sc = {
    beatsPerBar: 4, measures: 3,
    chords: [{ start: 0, dur: 4, root: 0, quality: '' }, { start: 4, dur: 4, root: 7, quality: '' }, { start: 8, dur: 4, root: 9, quality: 'm' }],
  };
  assert.equal(names(moveChord(sc, 4, 6).chords), 'C@0+6 G@6+2 Am@8+4');
  assert.equal(names(moveChord(sc, 8, 5).chords), 'C@0+4 G@4+1 Am@5+7');
  // Over another chord's start: it takes that beat.
  assert.equal(names(moveChord(sc, 4, 8).chords), 'C@0+8 G@8+4');
  // The first chord moved later: nothing plays until it.
  assert.equal(names(moveChord(sc, 0, 2).chords), 'N.C.@0+2 C@2+2 G@4+4 Am@8+4');
  // Off the score, or nothing starting there: no change.
  assert.equal(moveChord(sc, 4, 12), sc);
  assert.equal(moveChord(sc, 5, 6), sc);
});

test('backing tracks: a picked chord that matches the one before is no change', () => {
  // Blank page in C: C on beat 0, then C picked again on beat 4, G on 8.
  const sc = jamScore({ progression: null, tonic: 0, mode: 'major', beats: 4, tempo: 100, bars: 3, edits: { 0: 'C', 4: 'C', 8: 'G' } });
  assert.equal(names(sc.chords), 'C@0+8 G@8+4');
  assert.ok(sc.chords[0].edited);
});
