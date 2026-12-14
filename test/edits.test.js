// Chord edits on recordings (add where nothing was detected, move, remove a
// change) and setting where bar 1 starts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFeatures } from '../js/analysis.js';
import { transcribe, applyChordEdits } from '../js/transcribe.js';
import { beatToTime, timeToBeat } from '../js/score.js';
import { chordName } from '../js/theory.js';

const names = (chords) => chords.map((c) => `${chordName(c, 0)}@${c.start}+${c.dur}`).join(' ');
const C = { root: 0, quality: '' }, G = { root: 7, quality: '' }, Am = { root: 9, quality: 'm' };

test('a chord picked where nothing was detected fills the gap', () => {
  const detected = [{ start: 4, dur: 4, ...C }, { start: 8, dur: 4, ...G }];
  // Before the first chord, after the last (the score is 16 beats), and out of range.
  assert.equal(names(applyChordEdits(detected, { 0: 'Am', 12: 'F', 20: 'D' }, 16)), 'Am@0+4 C@4+4 G@8+4 F@12+4');
  // In a gap between chords: up to the next one.
  assert.equal(names(applyChordEdits([{ start: 0, dur: 2, ...C }, { start: 6, dur: 2, ...G }], { 3: 'Am' }, 8)), 'C@0+2 Am@3+3 G@6+2');
});

test('removing a chord change lets the chord before ring on; moving is remove + pick', () => {
  const detected = [{ start: 0, dur: 4, ...C }, { start: 4, dur: 2, ...Am }, { start: 6, dur: 2, ...G }];
  assert.equal(names(applyChordEdits(detected, { 4: '' }, 8)), 'C@0+6 G@6+2');
  // Am moved from beat 4 to beat 2, and to beat 5.
  assert.equal(names(applyChordEdits(detected, { 4: '', 2: 'Am' }, 8)), 'C@0+2 Am@2+4 G@6+2');
  assert.equal(names(applyChordEdits(detected, { 4: '', 5: 'Am' }, 8)), 'C@0+5 Am@5+1 G@6+2');
  // Nothing starts on beat 5: nothing to remove.
  assert.equal(names(applyChordEdits(detected, { 5: '' }, 8)), 'C@0+4 Am@4+2 G@6+2');
});

test('neighbours that end up the same chord are merged', () => {
  const detected = [{ start: 0, dur: 4, ...C }, { start: 4, dur: 4, ...Am }];
  const out = applyChordEdits(detected, { 4: 'C' }, 8);
  assert.equal(names(out), 'C@0+8');
  assert.ok(!out[0].edited, 'it keeps the first chord’s marks');
  // A slash chord isn't the same chord.
  assert.equal(names(applyChordEdits(detected, { 4: 'C/E' }, 8)), 'C@0+4 C/E@4+4');
});

test('beat ⇄ time on a score’s beat grid, extrapolated outside it', () => {
  const bt = [1, 1.5, 2, 2.5];
  assert.equal(beatToTime(bt, 1.5), 1.75);
  assert.equal(beatToTime(bt, -2), 0);
  assert.equal(beatToTime(bt, 5), 3.5);
  for (const b of [-2, 0, 1.25, 3, 5]) assert.ok(Math.abs(timeToBeat(bt, beatToTime(bt, b)) - b) < 1e-9);
});

test('set bar 1: a pickup puts the bar lines half a bar out; tapping the real downbeat fixes them', () => {
  const SR = 44100, beat = 0.5, lead = 0.6;
  const pluck = (buf, t0, dur, midi, amp) => {
    const f = 440 * 2 ** ((midi - 69) / 12), s0 = Math.round(t0 * SR), n = Math.round(dur * SR);
    for (let i = 0; i < n && s0 + i < buf.length; i++) {
      const t = i / SR, env = Math.min(1, t / 0.005) * Math.exp(-t * 3) * (i > n - 400 ? (n - i) / 400 : 1);
      let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * f * h * t) / h;
      buf[s0 + i] += amp * env * v;
    }
  };
  // Two pickup strums of D, then G C D G, a bar each.
  const D = [50, 57, 62, 66], prog = [[43, 55, 59, 62], [48, 55, 60, 64], D, [43, 55, 59, 62]];
  const buf = new Float32Array(Math.round((lead + 18 * beat + 1.5) * SR));
  for (let k = 0; k < 2; k++) for (const m of D) pluck(buf, lead + k * beat, beat, m, 0.15);
  prog.forEach((ch, bar) => { for (let k = 0; k < 4; k++) for (const m of ch) pluck(buf, lead + (2 + bar * 4 + k) * beat, beat, m, (k ? 0.2 : 0.35) / 2); });
  const F = extractFeatures(buf, SR, { minF: 70, maxF: 1400 });
  const opts = { instrument: 'guitar', melody: false, chordRes: 'bar', tempo: 120, beatsPerBar: 4, rigid: true };
  const before = transcribe(F, { ...opts, chordRes: 'beat' });
  // Bar 1 starts on the pickup, so the G (the real bar 1) sits on beat 3.
  const g = before.chords.find((c) => c.root === 7);
  assert.ok(Math.abs(before.beatTimes[0] - lead) < 0.05);
  assert.equal(g.start % 4, 2, `chords before: ${names(before.chords)}`);

  // What Set bar 1 does with a tap on that beat (app.js setBarOneAt).
  const M = 4, t = beatToTime(before.beatTimes, g.start);
  const next = { ...opts, barShift: g.start % M, startOffset: 0, endBar: 0 };
  next.startOffset = Math.round(timeToBeat(transcribe(F, next).beatTimes, t) / M);
  const after = transcribe(F, next);
  assert.ok(Math.abs(timeToBeat(after.beatTimes, t)) < 0.05, 'the tapped beat is bar 1, beat 1');
  const bars = [0, 1, 2, 3].map((b) => after.chords.find((c) => c.start <= b * 4 && c.start + c.dur > b * 4));
  assert.deepEqual(bars.map((c) => c && chordName(c, 0)), ['G', 'C', 'D', 'G'], names(after.chords));
});
