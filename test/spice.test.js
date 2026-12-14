// Spicy jazz, jazz chord types, the organ/piano/guitar choice and 3/4 and 5/4 backing tracks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jamScore, PROGRESSIONS, barLengths, specFeel, feelForMeter, defaultBars } from '../js/progressions.js';
import { spiceChords } from '../js/spice.js';
import { FEELS, compPart, bassLine, compVoice } from '../js/backing.js';
import { jazzVoicing } from '../js/sound.js';
import { QUALITY_BY_ID, CHORD_QUALITIES, chordName, parseChord, mod12, makeKey } from '../js/theory.js';
import { toMusicXML } from '../js/musicxml.js';

const jazz = PROGRESSIONS.filter((p) => p.style === 'jazz');
const perBar = (sc) => {
  const M = sc.beatsPerBar, n = Array(sc.measures).fill(0);
  for (const c of sc.chords) n[Math.floor(c.start / M)]++;
  return n;
};

test('spice: richer chords and walking changes, never more than three chords in a bar', () => {
  for (const p of jazz) {
    for (const beats of [4, 3, 5]) {
      for (const spice of [1, 2]) {
        for (const seed of [1, 42, 999]) {
          const spec = { progression: p.id, tonic: 3, tempo: 120, bars: defaultBars(p), beats, spice, seed };
          const sc = jamScore(spec);
          const total = sc.measures * sc.beatsPerBar;
          // The chords cover the track end to end, in whole beats.
          let at = 0;
          for (const c of sc.chords) {
            assert.equal(c.start, at, `${p.id} ${beats}/4 contiguous`);
            assert.ok(Number.isInteger(c.dur) && c.dur >= 1);
            assert.ok(Object.hasOwn(QUALITY_BY_ID, c.quality), c.quality);
            at += c.dur;
          }
          assert.equal(at, total);
          assert.ok(Math.max(...perBar(sc)) <= 3, `${p.id} ${beats}/4 spice ${spice}: ${perBar(sc)}`);
          // The same seed gives the same chords.
          assert.deepEqual(jamScore(spec).chords, sc.chords);
        }
      }
    }
  }
  // Spicier means more changes and more colour than plain.
  const plain = jamScore({ progression: 'jazz-251', tonic: 0, tempo: 120, bars: 16, seed: 5 });
  const hot = jamScore({ progression: 'jazz-251', tonic: 0, tempo: 120, bars: 16, seed: 5, spice: 2 });
  assert.ok(hot.chords.length > plain.chords.length);
  assert.ok(hot.chords.some((c) => QUALITY_BY_ID[c.quality].jazz || ['9', '13', 'maj9', 'm9', 'maj13', 'm13'].includes(c.quality)));
  const busy = [1, 2, 3, 4, 5, 6, 7, 8].filter((seed) => Math.max(...perBar(jamScore({ progression: 'jazz-251', tonic: 0, tempo: 120, bars: 16, seed, spice: 2 }))) >= 3);
  assert.ok(busy.length >= 4, 'bars often walk with three chords');
});

test('spice only touches jazz progressions, and level 0 changes nothing', () => {
  const a = jamScore({ progression: 'pop-axis', tonic: 0, tempo: 100, bars: 8, spice: 2, seed: 3 });
  const b = jamScore({ progression: 'pop-axis', tonic: 0, tempo: 100, bars: 8 });
  assert.deepEqual(a.chords, b.chords);
  const list = [{ start: 0, dur: 4, root: 2, quality: 'm7' }, { start: 4, dur: 4, root: 7, quality: '7' }, { start: 8, dur: 8, root: 0, quality: 'maj7' }];
  assert.deepEqual(spiceChords(list, { level: 0 }), list);
});

test('spice: a tritone substitute is spelled with a flat and resolves down a half step', () => {
  let found = false;
  for (let seed = 1; seed < 60 && !found; seed++) {
    const sc = jamScore({ progression: 'jazz-251', tonic: 0, tempo: 120, bars: 8, spice: 2, seed });
    sc.chords.forEach((c, i) => {
      const next = sc.chords[(i + 1) % sc.chords.length];
      if (c.flat) {
        found = true;
        assert.equal(mod12(next.root - c.root), 11, 'resolves down a half step');
        assert.ok(!chordName(c, 0).slice(0, 2).includes('#'), 'no sharp root');
      }
    });
  }
  assert.ok(found);
});

test('jazz chord types: names, parsing, MusicXML degrees', () => {
  for (const q of CHORD_QUALITIES) {
    const c = { root: 10, quality: q.id };
    assert.deepEqual(parseChord(chordName(c, -2)), c, `round trip ${chordName(c, -2)}`);
  }
  assert.equal(chordName({ root: 7, quality: '7b9' }), 'G7♭9');
  assert.equal(chordName({ root: 1, quality: '7#11', flat: true }), 'Db7♯11');
  assert.equal(chordName({ root: 0, quality: 'dim7' }), 'C°7');
  assert.deepEqual(parseChord('C6/9'), { root: 0, quality: '6/9' });
  assert.deepEqual(parseChord('G7alt'), { root: 7, quality: '7alt' });
  const sc = jamScore({ progression: 'jazz-251', tonic: 0, tempo: 120, bars: 4, edits: { 4: 'G7b9' } });
  const xml = toMusicXML(sc, 'Spice');
  assert.match(xml, /<kind text="7♭9">dominant<\/kind><degree><degree-value>9<\/degree-value><degree-alter>-1<\/degree-alter><degree-type>add<\/degree-type><\/degree>/);
});

test('rootless jazz voicings: 3rd and 7th, around middle C, moving smoothly', () => {
  let prev = null, moves = 0, n = 0;
  for (const [root, quality] of [[2, 'm9'], [7, '13'], [0, 'maj9'], [9, '7alt'], [2, 'm11'], [7, '7b9'], [0, '6/9']]) {
    const v = jazzVoicing({ root, quality }, prev);
    const pcs = v.map(mod12), iv = QUALITY_BY_ID[quality].intervals;
    const third = iv.includes(4) ? 4 : 3;
    assert.ok(pcs.includes(mod12(root + third)), `${quality} has its 3rd`);
    if (iv.includes(10) || iv.includes(11)) assert.ok(pcs.includes(mod12(root + (iv.includes(10) ? 10 : 11))), `${quality} has its 7th`);
    assert.ok(v[0] >= 50 && v[v.length - 1] <= 77, `${quality} range ${v}`);
    if (prev) { moves += Math.abs(v[0] - prev[0]); n++; }
    prev = v;
  }
  assert.ok(moves / n <= 5, 'the bottom voice moves by small steps');
});

test('comping plays every chord, even quick changes, and lets go before the next', () => {
  const sc = jamScore({ progression: 'jazz-rhythm', tonic: 0, tempo: 160, bars: 8, spice: 2, seed: 42 });
  const rand = () => 0.5;
  for (const voice of ['piano', 'organ', 'guitar']) {
    const hits = compPart(sc, FEELS.swing, rand, voice);
    for (const c of sc.chords) assert.ok(hits.some((h) => h.beat >= c.start && h.beat < c.start + c.dur), `${voice}: chord at ${c.start}`);
    for (const h of hits) {
      const c = sc.chords.find((x) => h.beat >= x.start && h.beat < x.start + x.dur);
      assert.ok(h.beat + h.dur <= c.start + c.dur + 1e-6, `${voice}: hit at ${h.beat} rings into the next chord`);
    }
  }
  // An organ holds a ballad's chords instead of arpeggiating them.
  const ballad = jamScore({ progression: 'pop-50s', tonic: 0, tempo: 76, bars: 4, voice: 'organ' });
  assert.equal(compVoice(ballad, FEELS.ballad), 'organ');
  const held = compPart(ballad, FEELS.ballad, rand, 'organ');
  assert.equal(held.length, 4);
  assert.ok(held.every((h) => h.midis.length >= 3 && h.dur > 3.5));
  assert.equal(compVoice(jamScore({ progression: 'pop-50s', tonic: 0, tempo: 76, bars: 4 }), FEELS.ballad), 'piano');
});

test('3/4 and 5/4: chords in whole beats, grooves that fit the meter', () => {
  assert.deepEqual(barLengths([{}, {}], 4), [2, 2]);
  assert.deepEqual(barLengths([{}, {}], 3), [2, 1]);
  assert.deepEqual(barLengths([{}, {}], 5), [3, 2]);
  assert.deepEqual(barLengths([{ beats: 2 }, { beats: 1 }, { beats: 1 }], 4), [2, 1, 1]);
  assert.equal(feelForMeter('swing', 3), 'jazzwaltz');
  assert.equal(feelForMeter('pop', 3), 'waltz');
  assert.equal(feelForMeter('shuffle', 5), 'jazzfive');
  assert.equal(feelForMeter('rock', 5), 'five');
  for (const p of PROGRESSIONS) {
    for (const beats of [3, 5]) {
      const spec = { progression: p.id, tonic: 9, tempo: p.tempo, bars: defaultBars(p), beats };
      const sc = jamScore(spec);
      assert.equal(sc.beatsPerBar, beats);
      assert.equal(sc.jam.feel, specFeel(spec));
      assert.ok(sc.chords.every((c) => Number.isInteger(c.start) && Number.isInteger(c.dur)), `${p.id} ${beats}/4`);
      const feel = FEELS[sc.jam.feel], rand = () => 0.3;
      const bass = bassLine(sc, feel, rand);
      assert.ok(bass.length >= sc.measures);
      for (const n of bass) assert.ok(n.beat < sc.measures * beats);
      for (const c of sc.chords) {
        const n = bass.find((b) => b.beat === c.start);
        if (n) assert.equal(mod12(n.midi), c.root, `${p.id} ${beats}/4 root at ${c.start}`);
      }
      for (const h of compPart(sc, feel, rand)) assert.ok(h.beat < sc.measures * beats);
    }
  }
  // A blank page in 5/4.
  const blank = jamScore({ progression: null, mode: 'minor', beats: 5, feel: 'jazzfive', tonic: 2, tempo: 140, bars: 4, edits: { 0: 'Dm9', 10: 'A7alt' } });
  assert.equal(blank.beatsPerBar, 5);
  assert.equal(blank.jam.feel, 'jazzfive');
  assert.equal(makeKey(2, 'minor').name, blank.key.name);
});

test('varied bass: syncopation, anticipations and a two-feel start, in range, on the chord', async () => {
  const { varyBass } = await import('../js/backing.js');
  let seed = 3; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Swing: the first pass in two, then walking with pushes and skips.
  const sc = jamScore({ progression: 'jazz-rhythm', tonic: 0, tempo: 160, bars: 32, seed: 1 });
  const v = bassLine(sc, FEELS.swing, rand, 'varied');
  const firstPass = v.filter((n) => n.beat < 32);
  assert.ok(firstPass.every((n) => n.beat % 2 === 0 && n.dur > 1.5), 'two-feel: half notes in the first pass');
  const offbeats = v.filter((n) => !Number.isInteger(n.beat));
  assert.ok(offbeats.length >= 5, `syncopated notes: ${offbeats.length}`);
  for (const n of v) assert.ok(n.midi >= 28 && n.midi <= 64);
  // An anticipated change: the note on the "and" before the bar line is the new chord's root.
  const anticip = offbeats.filter((n) => n.dur > 1);
  assert.ok(anticip.length >= 1);
  for (const n of anticip) {
    const c = sc.chords.find((x) => x.start === n.beat + 0.5);
    assert.ok(c && mod12(n.midi) === c.root, 'anticipates the next root');
    assert.ok(!v.some((m) => m.beat === n.beat + 0.5), 'tied over: no new note on the bar line');
  }
  // Notes never overlap.
  for (let i = 1; i < v.length; i++) assert.ok(v[i - 1].beat + v[i - 1].dur <= v[i].beat + 0.05, `overlap at ${v[i].beat}`);
  // Steady is the plain walk; varied on a straight groove pushes changes an eighth early.
  assert.ok(bassLine(sc, FEELS.swing, rand, 'steady').every((n) => Number.isInteger(n.beat)));
  const rock = jamScore({ progression: 'rock-classic', tonic: 4, tempo: 120, bars: 16 });
  const pushed = varyBass(rock, FEELS.rock, bassLine(rock, FEELS.rock, rand), () => 0.1);
  for (const c of rock.chords.filter((x) => x.start > 0)) {
    const n = pushed.find((m) => m.beat === c.start - 0.5);
    assert.ok(n && mod12(n.midi) === c.root, `pushed root before ${c.start}`);
  }
  assert.equal(jamScore({ progression: 'rock-classic', tonic: 4, tempo: 120, bars: 4 }).jam.bassStyle, 'varied');
});
