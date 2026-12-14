// Experimental: a melody recorded over one of your recordings, written on a
// staff of its own (an "added part", score.parts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFeatures } from '../js/analysis.js';
import { transcribe, transcribeMelody, alignMelody } from '../js/transcribe.js';
import { renderScore } from '../js/render.js';
import { toMusicXML } from '../js/musicxml.js';
import { toMidi } from '../js/midi.js';
import { makeKey } from '../js/theory.js';

const SR = 44100;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

function pluck(buf, t0, dur, midi, amp = 0.3) {
  const f = mtof(midi), s0 = Math.round(t0 * SR), n = Math.round(dur * SR);
  for (let i = 0; i < n && s0 + i < buf.length; i++) {
    if (s0 + i < 0) continue;
    const t = i / SR;
    const env = Math.min(1, t / 0.005) * Math.exp(-t * 3) * (i > n - 400 ? (n - i) / 400 : 1);
    let v = 0;
    for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * f * h * t) / h;
    buf[s0 + i] += amp * env * v;
  }
}

const score = (extra = {}) => ({
  tempo: 100, beatsPerBar: 4, measures: 2, key: makeKey(7, 'major'), clef: 'treble', transpose: 12, instrument: 'guitar',
  slashes: true, repeats: [], notes: [],
  chords: [{ start: 0, dur: 4, root: 7, quality: '' }, { start: 4, dur: 4, root: 0, quality: '' }],
  ...extra,
});
const part = { instrument: 'voice', label: 'Voice', clef: 'treble', transpose: 0, notes: [{ start: 0, dur: 2, midi: 67 }, { start: 3, dur: 2, midi: 71 }] };

test('an added part gets a staff of its own, highlighted in playback but not editable', () => {
  const plain = renderScore(score(), { width: 800 });
  const svg = renderScore(score({ parts: [part] }), { width: 800 });
  const staffLines = (s) => (s.match(/class="staff"/g) || []).length;
  assert.equal(staffLines(svg), 2 * staffLines(plain));
  // Two notes, the second tied over the bar line: three note heads, none with data-i.
  const pn = svg.match(/<g class="n pn"[^>]*>/g) || [];
  assert.equal(pn.length, 3);
  assert.ok(pn.every((g) => !g.includes('data-i') && g.includes('data-s')));
  assert.match(svg, /class="tie"/);
  assert.match(svg, /class="part-name"[^>]*>Voice</);
  // The playhead spans both staves.
  const bottom = (s) => Number(s.match(/data-bottom="([\d.]+)"/)[1]);
  assert.ok(bottom(svg) > bottom(plain) + 30);
});

test('exports carry the added part', () => {
  const sc = score({ parts: [part] });
  const xml = toMusicXML(sc, 'Two staves');
  assert.match(xml, /<score-part id="P2"><part-name>Voice<\/part-name>/);
  assert.equal((xml.match(/<part id="/g) || []).length, 2);
  assert.equal((xml.match(/<measure number="1">/g) || []).length, 2);
  const p2 = xml.slice(xml.indexOf('<part id="P2">'));
  assert.match(p2, /<step>G<\/step><octave>4<\/octave>/);
  assert.match(p2, /<tie type="start"\/>/);

  const mid = toMidi(sc, 'Two staves');
  assert.equal((mid[10] << 8) | mid[11], 4, 'tempo, melody, chords and the part');
  const hasOn = (ch, note) => mid.some((b, i) => b === (0x90 | ch) && mid[i + 1] === note && mid[i + 2] === 90);
  assert.ok(hasOn(2, 67) && hasOn(2, 71), 'part on channel 3');
  assert.equal((toMidi(score(), 'x')[10] << 8) | toMidi(score(), 'x')[11], 3);
});

test('a melody played over a strummed recording is fitted to its detected beats', () => {
  // The recording: G C D G strummed on every beat at 100 BPM, after 1.3 s of silence.
  const beat = 0.6, lead = 1.3;
  const prog = [[43, 55, 59, 62], [48, 55, 60, 64], [50, 57, 62, 66], [43, 55, 59, 62]];
  const rec = new Float32Array(Math.round((lead + 16 * beat + 1) * SR));
  prog.forEach((ch, bar) => {
    for (let k = 0; k < 4; k++) for (const m of ch) pluck(rec, lead + (bar * 4 + k) * beat, beat, m, (k ? 0.2 : 0.35) / 2);
  });
  for (let i = 0; i < rec.length; i++) rec[i] += (Math.random() - 0.5) * 0.002;
  const sc = transcribe(extractFeatures(rec, SR, { minF: 70, maxF: 1400 }), { instrument: 'guitar', melody: false, chordRes: 'bar' });
  assert.equal(sc.measures, 4);
  assert.ok(Math.abs(sc.beatTimes[0] - lead) < 0.05, `bar 1 at ${sc.beatTimes[0]}`);

  // The melody, recorded separately: its first sample is at 0.9 s of the recording
  // (latency included, as recordOver reports it), and it comes in 40 ms late.
  const melody = [[0, 2, 67], [2, 1, 71], [3, 1, 74], [4, 2, 72], [6, 2, 76], [8, 1, 74], [9, 1, 72], [10, 2, 71], [12, 4, 67]];
  const start = 0.9, late = 0.04;
  const mel = new Float32Array(Math.round((lead - start + 17 * beat) * SR));
  for (const [b, d, m] of melody) pluck(mel, lead - start + late + b * beat, d * beat * 0.95, m, 0.4);
  const F = extractFeatures(mel, SR, { minF: 80, maxF: 1100 });
  const grid0 = sc.beatTimes.map((t) => t - start);
  const shift = alignMelody(F, grid0);
  assert.ok(Math.abs(shift - late) <= 0.025, `latency found: ${shift}`);
  const notes = transcribeMelody(F, { beatTimes: grid0.map((t) => t + shift), grid: 2 });
  assert.deepEqual(notes.map((n) => [n.start, n.midi]), melody.map(([b, , m]) => [b, m]));
});

test('share links carry an added part; bar edits move it with the melody', async () => {
  const { packScore, unpackScore } = await import('../js/share.js');
  const { deleteBars, insertBars, withTempo } = await import('../js/bars.js');
  const sc = score({ measures: 3, parts: [{ ...part, instrument: 'bass', label: 'Bass', clef: 'bass', transpose: 12, notes: [{ start: 1, dur: 1, midi: 40 }, { start: 9, dur: 2, midi: 43 }] }] });
  const back = unpackScore(JSON.parse(JSON.stringify(packScore(sc))));
  assert.equal(back.parts.length, 1);
  assert.deepEqual(back.parts[0], { instrument: 'bass', label: 'Bass', clef: 'bass', transpose: 12, notes: [{ midi: 40, start: 1, dur: 1 }, { midi: 43, start: 9, dur: 2 }] });
  assert.ok(!('parts' in unpackScore(packScore(score()))), 'no parts, no key');
  // Hostile input: unknown instruments and bad notes are dropped.
  assert.ok(!('parts' in unpackScore({ ...packScore(sc), p: [{ i: '__proto__', n: [[40, 0, 1]] }, { i: 'voice', n: [[999, 0, 1]] }, 'x'] })));
  // Deleting bar 1 moves the part's later note up a bar; inserting a bar moves it back.
  const del = deleteBars(back, 0, 0);
  assert.deepEqual(del.parts[0].notes, [{ midi: 43, start: 5, dur: 2 }]);
  assert.deepEqual(insertBars(del, 0).parts[0].notes, [{ midi: 43, start: 9, dur: 2 }]);
  assert.equal(withTempo(back, 90).parts[0].notes.length, 2);
});
