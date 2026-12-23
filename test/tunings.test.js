// Tunings (tunings.js), chord shapes for any tuning (guitar.js findShape) and
// tabs on re-entrant and short-string instruments (tab.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNINGS, tuningOf, pitchRange } from '../js/tunings.js';
import { findShape, chordShape, guitarShape, diagramSvg } from '../js/guitar.js';
import { positions, tabulate } from '../js/tab.js';
import { INSTRUMENTS, QUALITY_BY_ID, CHORD_QUALITIES, mod12 } from '../js/theory.js';

const uke = tuningOf('ukulele', 'standard'), mando = tuningOf('mandolin'), banjo = tuningOf('banjo', 'openG');
const shape = (tun, root, q = '') => findShape(root, q, tun).frets.join('');

test('every tuned instrument is an instrument, and its first tuning is the default', () => {
  for (const [inst, list] of Object.entries(TUNINGS)) {
    assert.ok(INSTRUMENTS[inst], inst);
    assert.equal(tuningOf(inst, 'nonsense'), list[0]);
    assert.equal(new Set(list.map((x) => x.id)).size, list.length, `${inst}: two tunings share an id`);
  }
  assert.equal(tuningOf('piano'), null);
});

test('ukulele, mandolin and banjo get the shapes players know', () => {
  assert.equal(shape(uke, 0), '0003'); // C
  assert.equal(shape(uke, 5), '2010'); // F
  assert.equal(shape(uke, 7), '0232'); // G
  assert.equal(shape(uke, 9, 'm'), '2000'); // Am
  assert.equal(shape(uke, 7, '7'), '0212'); // G7
  assert.equal(shape(mando, 7), '0023'); // G
  assert.equal(shape(mando, 2), '2002'); // D
  assert.equal(shape(banjo, 7), '00000'); // G: all open
  assert.equal(shape(banjo, 0), '02012'); // C
});

test('every shape sounds the chord, with at most four fingers', () => {
  for (const tun of [uke, mando, banjo, tuningOf('guitar', 'dropD'), tuningOf('ukulele', 'baritone')]) {
    for (const q of CHORD_QUALITIES) {
      for (let root = 0; root < 12; root++) {
        const s = findShape(root, q.id, tun);
        if (!s) continue;
        const pcs = new Set(q.intervals.map((i) => mod12(root + i)));
        s.frets.forEach((f, i) => {
          if (f < 0) return;
          assert.ok(pcs.has(mod12(tun.strings[i] + f)), `${tun.id} ${root}${q.id}: string ${i} fret ${f}`);
          if (i === tun.short) assert.equal(f, 0, 'the short string is only played open');
        });
        const fretted = s.frets.filter((f) => f > 0);
        const fingers = s.barre ? 1 + fretted.filter((f) => f !== s.barre).length : fretted.length;
        assert.ok(fingers <= 4, `${tun.id} ${root}${q.id}: ${s.frets}`);
      }
    }
  }
  // Every plain triad and seventh has a shape on a four-string instrument.
  for (const q of ['', 'm', '7', 'maj7', 'm7']) for (let r = 0; r < 12; r++) assert.ok(findShape(r, q, uke), `${r}${q}`);
});

test('standard guitar keeps its hand-picked shapes', () => {
  assert.deepEqual(chordShape(0, '', { strings: [40, 45, 50, 55, 59, 64] }), guitarShape(0, ''));
  assert.deepEqual(chordShape(0, ''), guitarShape(0, ''));
});

test('diagrams are drawn for any number of strings', () => {
  const four = diagramSvg(findShape(0, '', uke), 0, 0);
  assert.equal((four.match(/class="dg-l"/g) || []).length, 4 + 5); // 4 strings, 5 fret lines
  const five = diagramSvg(findShape(0, '', banjo), 0, 0);
  assert.equal((five.match(/class="dg-l"/g) || []).length, 5 + 5);
});

test('tabs on a ukulele use the high G string', () => {
  const s = uke.strings;
  for (const m of [60, 62, 67, 69, 72]) for (const p of positions(m, s)) assert.equal(s[p.string] + p.fret, m);
  assert.ok(positions(67, s).some((p) => p.string === 0 && p.fret === 0), 'G4 on the open G string');
  const pos = tabulate([60, 62, 64, 65, 67, 69, 71, 72], s);
  assert.ok(pos.every((p) => p.fret <= 7), JSON.stringify(pos));
});

test('the banjo short string is only played open', () => {
  const s = banjo.strings;
  for (const m of [62, 67, 68, 69, 74]) {
    for (const p of positions(m, s, 19, banjo.short)) {
      assert.equal(s[p.string] + p.fret, m);
      if (p.string === banjo.short) assert.equal(p.fret, 0);
    }
  }
});

test('low tunings widen the pitch range; standard ones leave it alone', () => {
  assert.equal(pitchRange(INSTRUMENTS.guitar, tuningOf('guitar')).minF, INSTRUMENTS.guitar.minF);
  assert.equal(pitchRange(INSTRUMENTS.bass, tuningOf('bass')).minF, INSTRUMENTS.bass.minF);
  assert.ok(pitchRange(INSTRUMENTS.guitar, tuningOf('guitar', 'dropD')).minF < 73.4);
  assert.ok(pitchRange(INSTRUMENTS.bass, tuningOf('bass', 'five')).minF < 30.9);
  assert.equal(pitchRange(INSTRUMENTS.piano, null, 432).a4, 432);
  assert.ok(QUALITY_BY_ID['']);
});
