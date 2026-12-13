import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFeatures } from '../js/analysis.js';
import { transcribe, transcribeMelody, alignMelody } from '../js/transcribe.js';
import { chordName, parseChord, detectKey } from '../js/theory.js';
import { toMusicXML } from '../js/musicxml.js';
import { toMidi } from '../js/midi.js';
import { layoutMeasures, splitDuration } from '../js/score.js';

const SR = 44100;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

/** Add a plucked harmonic tone to buffer. */
function pluck(buf, t0, dur, midi, amp = 0.3, harmonics = 6) {
  const f = mtof(midi);
  const s0 = Math.round(t0 * SR), n = Math.round(dur * SR);
  for (let i = 0; i < n && s0 + i < buf.length; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.005) * Math.exp(-t * 3) * (i > n - 400 ? (n - i) / 400 : 1);
    let v = 0;
    for (let h = 1; h <= harmonics; h++) v += Math.sin(2 * Math.PI * f * h * t) / h;
    buf[s0 + i] += amp * env * v;
  }
}

function render(seconds, fn) {
  const buf = new Float32Array(Math.round(seconds * SR));
  fn(buf);
  // a little noise
  for (let i = 0; i < buf.length; i++) buf[i] += (Math.random() - 0.5) * 0.002;
  return buf;
}

test('melody, tempo and key from a C major scale at 120 BPM', () => {
  const beat = 0.5;
  const scale = [60, 62, 64, 65, 67, 69, 71, 72, 72, 71, 69, 67, 65, 64, 62, 60];
  const buf = render(scale.length * beat + 1, (b) => scale.forEach((m, i) => pluck(b, 0.5 + i * beat, beat * 0.95, m)));
  const F = extractFeatures(buf, SR, { minF: 50, maxF: 2000 });
  const score = transcribe(F, { instrument: 'piano', melody: true });
  assert.ok(Math.abs(score.tempo - 120) <= 3 || Math.abs(score.tempo - 60) <= 2, `tempo ${score.tempo}`);
  const pitches = score.notes.map((n) => n.midi);
  assert.deepEqual(pitches, scale, `got ${pitches}`);
  assert.equal(score.key.name, 'C major');
  if (Math.abs(score.tempo - 120) <= 3) {
    for (const n of score.notes) assert.equal(n.dur, 1, 'each note one beat');
  }
});

test('chord progression C - Am - F - G strummed in 4/4', () => {
  const prog = [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62]];
  const beat = 0.5;
  const buf = render(prog.length * 2 * 4 * beat + 1, (b) => {
    let t = 0.25;
    for (let rep = 0; rep < 2; rep++) {
      for (const ch of prog) {
        for (let k = 0; k < 4; k++) {
          const acc = k === 0 ? 0.35 : 0.2;
          for (const m of ch) pluck(b, t, beat, m, acc / 2);
          t += beat;
        }
      }
    }
  });
  const F = extractFeatures(buf, SR, { minF: 50, maxF: 2000 });
  const score = transcribe(F, { instrument: 'piano', melody: false, chordRes: 'bar' });
  const names = score.chords.filter((c) => c.root >= 0).map((c) => chordName(c, score.key.fifths));
  assert.equal(score.beatsPerBar, 4);
  assert.deepEqual(names, ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G'], `got ${names}`);
});

test('a chord picked on any beat splits the detected chord there', () => {
  // Two bars of C: detected as one chord spanning both bars.
  const buf = render(4.5, (b) => { for (let k = 0; k < 8; k++) for (const m of [48, 60, 64, 67]) pluck(b, 0.25 + k * 0.5, 0.5, m, 0.15); });
  const F = extractFeatures(buf, SR, { minF: 50, maxF: 2000 });
  const opts = { instrument: 'piano', melody: false, chordRes: 'bar', tempo: 120, beatsPerBar: 4 };
  const plain = transcribe(F, opts);
  const c0 = plain.chords.find((c) => c.root === 0);
  assert.ok(c0 && c0.dur >= 8, 'C carries over into bar 2');
  const sc = transcribe(F, { ...opts, chordEdits: { [c0.start + 4]: 'F/A', [c0.start + 6]: 'G7' } });
  const got = sc.chords.filter((c) => c.root >= 0).map((c) => [c.start - c0.start, c.dur, chordName(c, 0)]);
  assert.deepEqual(got.slice(0, 3), [[0, 4, 'C'], [4, 2, 'F/A'], [6, 2, 'G7']]);
});

test('waltz feel is detected as 3/4', () => {
  const beat = 0.5;
  const bars = 8;
  const buf = render(bars * 3 * beat + 1, (b) => {
    for (let bar = 0; bar < bars; bar++) {
      const t = 0.25 + bar * 3 * beat;
      const root = bar % 2 ? 43 : 48;
      pluck(b, t, beat, root, 0.5);
      for (const k of [1, 2]) for (const m of bar % 2 ? [59, 62, 67] : [60, 64, 67]) pluck(b, t + k * beat, beat, m, 0.06);
    }
  });
  const F = extractFeatures(buf, SR, { minF: 50, maxF: 2000 });
  const score = transcribe(F, { instrument: 'piano', melody: false });
  assert.equal(score.beatsPerBar, 3);
});

test('theory helpers', () => {
  assert.deepEqual(parseChord('F#m7'), { root: 6, quality: 'm7' });
  assert.deepEqual(parseChord('Bb'), { root: 10, quality: '' });
  assert.equal(parseChord('Xyz'), null);
  assert.equal(chordName({ root: 10, quality: '7' }, -1), 'Bb7');
  const aMinor = [1, 0, 0.1, 0, 0.8, 0, 0, 0.1, 0, 1.2, 0, 0.2].map((v, i) => v);
  assert.equal(detectKey(aMinor).mode, 'minor');
});

test('notation splitting and exports', () => {
  assert.deepEqual(splitDuration(2, 6).map((p) => p.dur), [2, 4]);
  const score = {
    tempo: 100, beatsPerBar: 4, key: { tonic: 7, mode: 'major', fifths: 1, name: 'G major' }, measures: 2,
    chords: [{ start: 0, dur: 4, root: 7, quality: '' }, { start: 4, dur: 4, root: 2, quality: '7' }],
    notes: [{ start: 0.5, dur: 1, midi: 67 }, { start: 3, dur: 2, midi: 66 }],
    clef: 'treble', transpose: 0, instrument: 'piano',
  };
  const ms = layoutMeasures(score);
  const total = ms.map((m) => m.events.reduce((s, e) => s + e.dur, 0));
  assert.deepEqual(total, [16, 16]);
  const xml = toMusicXML(score, 'Test & "quotes"');
  assert.match(xml, /<fifths>1<\/fifths>/);
  assert.match(xml, /<tie type="start"\/>/);
  assert.match(xml, /Test &amp; &quot;quotes&quot;/);
  const midi = toMidi(score, 'Test');
  assert.equal(String.fromCharCode(...midi.slice(0, 4)), 'MThd');
});

test('guitar shapes contain exactly the chord tones, root in the bass', async () => {
  const { guitarShape, TUNING, diagramSvg } = await import('../js/guitar.js');
  const { CHORD_QUALITIES } = await import('../js/theory.js');
  for (let root = 0; root < 12; root++) {
    for (const q of CHORD_QUALITIES) {
      const sh = guitarShape(root, q.id);
      assert.ok(sh, `shape for ${root}${q.id}`);
      const pitches = sh.frets.map((f, i) => (f < 0 ? null : TUNING[i] + f)).filter((p) => p !== null);
      const pcs = new Set(pitches.map((p) => p % 12));
      const want = new Set(q.intervals.map((iv) => (root + iv) % 12));
      // Every sounding note is a chord tone; all tones present except an optional 5th in 4-note chords.
      for (const pc of pcs) assert.ok(want.has(pc), `${root}${q.id}: stray note in ${sh.frets}`);
      for (const iv of q.intervals) {
        if (iv === 7 && q.intervals.length >= 4) continue;
        if (iv === 14 && q.intervals.includes(21)) continue; // 13th chords on guitar usually leave out the 9th
        assert.ok(pcs.has((root + iv) % 12), `${root}${q.id}: missing ${iv} in ${sh.frets}`);
      }
      assert.equal(Math.min(...pitches) % 12, root, `root in bass for ${root}${q.id}: ${sh.frets}`);
      assert.ok(Math.max(...sh.frets) <= 15);
      assert.match(diagramSvg(sh, 0, 0), /^<g class="dg">/);
    }
  }
});

test('note editor: monophonic edits and staff positions', async () => {
  const { applyEdit, midiAt, diatonicOf } = await import('../js/editor.js');
  const notes = [{ start: 0, dur: 2, midi: 60 }, { start: 2, dur: 1, midi: 62 }, { start: 3, dur: 1, midi: 64 }];
  // Add a note at beat 1: trims the C, keeps the rest.
  let r = applyEdit(notes, { start: 1, dur: 1, midi: 67 }, -1, 8);
  assert.deepEqual(r.notes.map((n) => [n.start, n.dur, n.midi]), [[0, 1, 60], [1, 1, 67], [2, 1, 62], [3, 1, 64]]);
  assert.equal(r.index, 1);
  // Move the D onto beat 3 with a half note: it overwrites the E.
  r = applyEdit(notes, { ...notes[1], start: 3, dur: 2 }, 1, 8);
  assert.deepEqual(r.notes.map((n) => [n.start, n.dur, n.midi]), [[0, 2, 60], [3, 2, 62]]);
  // Clipped to the end of the score.
  r = applyEdit([], { start: 7, dur: 4, midi: 60 }, -1, 8);
  assert.deepEqual(r.notes[0], { start: 7, dur: 1, midi: 60 });
  // Staff positions follow the key signature (G major: F is sharp) and transposition.
  assert.equal(midiAt(28, 0), 60); // C4
  assert.equal(midiAt(31, 1), 66); // F4 in G major → F#4
  assert.equal(midiAt(35, 0, 12), 60); // guitar: written C5 sounds C4
  assert.equal(diatonicOf(66, 1), 31);
  assert.equal(diatonicOf(60, 0, 12), 35);
});

test('recording ends at the bar of the last chord, not when Stop was tapped', () => {
  const prog = [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62]];
  const beat = 0.5, t0 = 0.3;
  const endOfMusic = t0 + 16 * beat + 2; // final C rings for a bar
  const buf = render(endOfMusic + 3, (b) => {
    let t = t0;
    for (const ch of prog) {
      for (let k = 0; k < 4; k++) { for (const m of ch) pluck(b, t, beat, m, (k ? 0.2 : 0.35) / 2); t += beat; }
    }
    for (const m of [48, 60, 64, 67]) pluck(b, t, 2, m, 0.2); // final chord on the downbeat of bar 5
    // After the music: a bump from moving the phone, then the click of tapping Stop.
    const bump = Math.round((endOfMusic + 1.2) * SR), click = Math.round((b.length / SR - 0.15) * SR);
    for (let i = 0; i < 0.03 * SR; i++) b[bump + i] += 0.3 * Math.sin(i / 9) * Math.exp(-i / 300);
    for (let i = 0; i < 0.01 * SR; i++) b[click + i] += (Math.random() - 0.5) * 0.6 * Math.exp(-i / 60);
  });
  const F = extractFeatures(buf, SR, { minF: 50, maxF: 2000 });
  const score = transcribe(F, { instrument: 'piano', melody: false, chordRes: 'bar', tempo: 120, beatsPerBar: 4 });
  assert.equal(score.measures, 5, `measures ${score.measures}`);
  assert.equal(score.autoMeasures, 5);
  assert.ok(score.audioMeasures > 5, `audio bars ${score.audioMeasures}`);
  assert.ok(score.trimmed >= 2, `trimmed ${score.trimmed}s`);
  const names = score.chords.filter((c) => c.root >= 0).map((c) => chordName(c, score.key.fifths));
  assert.deepEqual(names, ['C', 'Am', 'F', 'G', 'C'], `got ${names}`);
  // Keeping everything brings the extra bars back.
  const all = transcribe(F, { instrument: 'piano', melody: false, chordRes: 'bar', tempo: 120, beatsPerBar: 4, endBar: score.audioMeasures });
  assert.equal(all.measures, score.audioMeasures);
  assert.equal(all.trimmed, 0);
});

test('recording starts at the bar of the first chord, not when Record was tapped', () => {
  const prog = [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62]];
  const beat = 0.5, t0 = 2.6;
  const buf = render(t0 + 16 * beat + 1, (b) => {
    // The tap on Record, then a bump while getting ready.
    for (let i = 0; i < 0.01 * SR; i++) b[Math.round(0.05 * SR) + i] += (Math.random() - 0.5) * 0.6 * Math.exp(-i / 60);
    const bump = Math.round(1.1 * SR);
    for (let i = 0; i < 0.03 * SR; i++) b[bump + i] += 0.3 * Math.sin(i / 9) * Math.exp(-i / 300);
    let t = t0;
    for (const ch of prog) {
      for (let k = 0; k < 4; k++) { for (const m of ch) pluck(b, t, beat, m, (k ? 0.2 : 0.35) / 2); t += beat; }
    }
  });
  const F = extractFeatures(buf, SR, { minF: 50, maxF: 2000 });
  const opts = { instrument: 'piano', melody: false, chordRes: 'bar', tempo: 120, beatsPerBar: 4 };
  const score = transcribe(F, opts);
  const names = (s) => s.chords.filter((c) => c.root >= 0).map((c) => chordName(c, s.key.fifths));
  assert.deepEqual(names(score), ['C', 'Am', 'F', 'G'], `got ${names(score)}`);
  assert.equal(score.chords.find((c) => c.root >= 0).start, 0, 'first chord on beat 1 of bar 1');
  assert.ok(score.startTrimmed >= 2, `start trimmed ${score.startTrimmed}s`);
  assert.ok(score.startExtraBars >= 1, `extra start bars ${score.startExtraBars}`);
  // Adding the earlier bars back pushes the music later in the score.
  const all = transcribe(F, { ...opts, startOffset: -score.startExtraBars });
  assert.equal(all.measures, score.measures + score.startExtraBars);
  assert.equal(all.startExtraBars, 0);
  assert.ok(all.startTrimmed < 0.6, `start trimmed ${all.startTrimmed}s`);
});

test('repeat signs: layout order, MusicXML barlines and unrolled MIDI', async () => {
  const { playSegments } = await import('../js/score.js');
  const { cleanRepeats } = await import('../js/transcribe.js');
  const score = {
    tempo: 120, beatsPerBar: 4, measures: 4, key: { fifths: 0, mode: 'major', name: 'C major' }, clef: 'treble', transpose: 0,
    instrument: 'piano', slashes: false,
    notes: [0, 4, 8, 12].map((start, i) => ({ start, dur: 4, midi: 60 + i * 2 })),
    chords: [0, 4, 8, 12].map((start) => ({ start, dur: 4, root: 0, quality: '' })),
    repeats: cleanRepeats([{ start: 1, end: 2, times: 3 }, { start: 2, end: 3, times: 2 }], 4),
  };
  assert.deepEqual(score.repeats, [{ start: 1, end: 2, times: 3 }], 'overlapping repeat dropped');
  // Bar 1, bars 2–3 three times, bar 4 (the last pass runs straight on into it).
  assert.deepEqual(playSegments(score), [
    { from: 0, to: 4, at: 0 }, { from: 4, to: 12, at: 4 }, { from: 4, to: 12, at: 12 }, { from: 4, to: 16, at: 20 },
  ]);
  const xml = toMusicXML(score, 'Rep');
  assert.match(xml, /<measure number="2">\s*<barline location="left"><bar-style>heavy-light<\/bar-style><repeat direction="forward"\/>/);
  assert.match(xml, /<repeat direction="backward" times="3"\/>/);
  const mid = toMidi(score, 'Rep');
  // Count melody note-ons (0x90): 1 + 2×3 + 1 = 8.
  let ons = 0;
  for (let i = 0; i < mid.length - 2; i++) if (mid[i] === 0x90 && mid[i + 2] === 90) ons++;
  assert.equal(ons, 8);
});

test('tuner pitch detection', async () => {
  const { detectPitch, noteName } = await import('../js/tuner.js');
  const sr = 22050;
  const tone = (f, harmonics = 5) => {
    const x = new Float32Array(2048);
    for (let i = 0; i < x.length; i++) for (let h = 1; h <= harmonics; h++) x[i] += (0.3 / h) * Math.sin((2 * Math.PI * f * h * i) / sr);
    return x;
  };
  for (const [f, name] of [[41.2, 'E1'], [82.41, 'E2'], [110, 'A2'], [196, 'G3'], [329.63, 'E4'], [440 * 2 ** (13 / 1200), 'A4']]) {
    const { freq, clarity } = detectPitch(tone(f), sr, 30, 1400);
    const cents = 1200 * Math.log2(freq / f);
    assert.ok(Math.abs(cents) < 2, `${f} Hz read as ${freq.toFixed(2)} (${cents.toFixed(1)}¢)`);
    assert.ok(clarity > 0.9);
    assert.equal(noteName(Math.round(69 + 12 * Math.log2(freq / 440))), name);
  }
  assert.equal(detectPitch(new Float32Array(2048), sr).freq, 0, 'silence');
});

test('bar 1 starts on the first chord, even with backbeat accents and a countdown before it', () => {
  const prog = [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62]];
  const beat = 0.5, t0 = 3.4;
  const buf = render(t0 + 16 * beat + 1, (b) => {
    // Countdown beeps (3, 2, 1) picked up by the mic before "go".
    for (const tb of [0.4, 1.4, 2.4]) pluck(b, tb, 0.12, 81, 0.3, 1);
    let t = t0;
    for (const ch of prog) {
      // Beats 2 and 4 strummed harder than 1 and 3: accents point to the wrong downbeat.
      for (let k = 0; k < 4; k++) { for (const m of ch) pluck(b, t, beat, m, k % 2 ? 0.22 : 0.12); t += beat; }
    }
  });
  const F = extractFeatures(buf, SR, { minF: 50, maxF: 2000 });
  const opts = { instrument: 'piano', melody: false, chordRes: 'bar', beatsPerBar: 4, skip: 3.0 };
  const score = transcribe(F, opts);
  const names = score.chords.filter((c) => c.root >= 0).map((c) => `${chordName(c, score.key.fifths)}@${c.start}`);
  assert.deepEqual(names, ['C@0', 'Am@4', 'F@8', 'G@12'], `got ${names}`);
  assert.equal(score.measures, 4);
});

test('a soft intro is kept, not trimmed away', () => {
  const beat = 0.5, t0 = 1.0;
  const buf = render(t0 + 20 * beat + 1, (b) => {
    [60, 64, 67, 72].forEach((m, k) => pluck(b, t0 + k * beat, beat, m, 0.04)); // quiet single notes
    let t = t0 + 4 * beat;
    for (const ch of [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62]]) {
      for (let k = 0; k < 4; k++) { for (const m of ch) pluck(b, t, beat, m, 0.18); t += beat; }
    }
  });
  const F = extractFeatures(buf, SR, { minF: 50, maxF: 2000 });
  const s = transcribe(F, { instrument: 'piano', melody: true, beatsPerBar: 4, tempo: 120 });
  assert.equal(s.measures, 5, `bars ${s.measures}`);
  assert.ok(s.startTrimmed <= 1.05, `score starts ${s.startTrimmed}s in`);
  assert.deepEqual(s.notes.slice(0, 4).map((n) => n.midi), [60, 64, 67, 72], `got ${s.notes.slice(0, 4).map((n) => n.midi)}`);
});

test('library backup zip round-trips', async () => {
  const { zip, unzip } = await import('../js/backup.js');
  const enc = new TextEncoder();
  const audio = new Uint8Array(5000).map((_, i) => (i * 7) % 256);
  const blob = zip([{ name: 'library.json', data: enc.encode('{"a":1}') }, { name: 'audio/ü.webm', data: audio }]);
  const files = unzip(await blob.arrayBuffer());
  assert.equal(new TextDecoder().decode(files['library.json']), '{"a":1}');
  assert.deepEqual([...files['audio/ü.webm']], [...audio]);
});

test('WAV fallback: header and samples round-trip', async () => {
  const { encodeWav } = await import('../js/audio.js');
  const n = 2205, x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 22050);
  const buf = new DataView(await encodeWav(x, 22050).arrayBuffer());
  const tag = (o) => String.fromCharCode(...[0, 1, 2, 3].map((i) => buf.getUint8(o + i)));
  assert.equal(tag(0), 'RIFF'); assert.equal(tag(8), 'WAVE'); assert.equal(tag(36), 'data');
  assert.equal(buf.getUint32(24, true), 22050);
  assert.equal(buf.getUint32(40, true), n * 2);
  for (const i of [0, 100, 1000, 2204]) assert.ok(Math.abs(buf.getInt16(44 + i * 2, true) / 0x7fff - x[i]) < 1e-3);
});

test('a melody recorded over a backing track: late notes are lined up with the grid', () => {
  const spb = 0.5, lag = 0.08; // 120 BPM; the recording is 80 ms late (latency)
  const line = [[0, 1, 67], [1, 0.5, 69], [1.5, 0.5, 71], [2, 2, 72], [4, 1, 71], [5, 1, 69], [6, 1, 67], [7, 1, 64], [8, 2, 67], [10, 1, 65], [11, 1, 64], [12, 4, 60]];
  const buf = render(16 * spb + 1, (b) => line.forEach(([s, d, m]) => pluck(b, s * spb + lag, d * spb * 0.95, m)));
  const F = extractFeatures(buf, SR, { minF: 70, maxF: 1500 });
  const grid = Array.from({ length: 17 }, (_, i) => i * spb);
  const shift = alignMelody(F, grid);
  assert.ok(Math.abs(shift - lag) <= 0.02, `shift ${shift}`);
  const notes = transcribeMelody(F, { beatTimes: grid.map((t) => t + shift), grid: 2 });
  assert.deepEqual(notes.map((n) => [n.start, n.midi]), line.map(([s, , m]) => [s, m]));
  // Without any notes to go on, no shift is guessed.
  const quiet = extractFeatures(render(4, () => {}), SR, { minF: 70, maxF: 1500 });
  assert.equal(alignMelody(quiet, grid.slice(0, 8)), 0);
});
