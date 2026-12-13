import test from 'node:test';
import assert from 'node:assert/strict';
import { positions, tabulate, TAB_TUNINGS } from '../js/tab.js';

const G = TAB_TUNINGS.guitar.strings;

test('every position sounds the note', () => {
  for (const m of [40, 52, 64, 76, 83]) {
    for (const p of positions(m, G)) assert.equal(G[p.string] + p.fret, m);
  }
});

test('notes outside the range are moved by octaves', () => {
  assert.ok(positions(30, G).length > 0);
  assert.ok(positions(100, G).length > 0);
});

test('a scale stays in one hand position', () => {
  // G major scale from G3 to G4.
  const scale = [55, 57, 59, 60, 62, 64, 66, 67];
  const pos = tabulate(scale, G);
  pos.forEach((p, i) => assert.equal(G[p.string] + p.fret, scale[i]));
  const fretted = pos.filter((p) => p.fret > 0).map((p) => p.fret);
  assert.ok(Math.max(...fretted) - Math.min(...fretted) <= 4, JSON.stringify(pos));
});

test('a high melody moves up the neck rather than jumping', () => {
  const riff = [76, 79, 81, 79, 76, 74, 76];
  const pos = tabulate(riff, G);
  for (let i = 1; i < pos.length; i++) {
    if (pos[i].fret && pos[i - 1].fret) assert.ok(Math.abs(pos[i].fret - pos[i - 1].fret) <= 5);
  }
});

test('bass tab uses four strings', () => {
  const pos = tabulate([28, 33, 36, 38, 43], TAB_TUNINGS.bass.strings);
  assert.ok(pos.every((p) => p.string >= 0 && p.string < 4));
});
