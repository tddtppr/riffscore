// Choosing a section of an opened audio file (slice.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtTime, parseTime, clampSection, defaultSection, peaks, sectionChannels, SLICE_MIN } from '../js/slice.js';

test('times print as m:ss.s and parse back', () => {
  assert.equal(fmtTime(0), '0:00');
  assert.equal(fmtTime(65), '1:05');
  assert.equal(fmtTime(65.34), '1:05.3');
  assert.equal(fmtTime(59.96), '1:00');
  assert.equal(fmtTime(605.5), '10:05.5');
  for (const t of [0, 5, 65.3, 119.9, 605.5]) assert.equal(parseTime(fmtTime(t)), t);
  assert.equal(parseTime('1:05'), 65);
  assert.equal(parseTime(' 2:00 '), 120);
  assert.equal(parseTime('90'), 90);
  assert.equal(parseTime('90,5'), 90.5);
  assert.ok(Number.isNaN(parseTime('1:75')));
  assert.ok(Number.isNaN(parseTime('abc')));
  assert.ok(Number.isNaN(parseTime('')));
});

test('a section stays inside the file and keeps a minimum length', () => {
  assert.deepEqual(clampSection(-5, 400, 300), { start: 0, end: 300 });
  assert.deepEqual(clampSection(50, 50.5, 300, 'end'), { start: 50.5 - SLICE_MIN, end: 50.5 });
  assert.deepEqual(clampSection(50, 50.5, 300, 'start'), { start: 50, end: 50 + SLICE_MIN });
  assert.deepEqual(clampSection(299.5, 300, 300, 'start'), { start: 300 - SLICE_MIN, end: 300 });
  assert.deepEqual(clampSection(0, 0.5, 300, 'end'), { start: 0, end: SLICE_MIN });
  assert.deepEqual(clampSection(0, 1, 1), { start: 0, end: 1 }); // a file shorter than the minimum
  assert.deepEqual(defaultSection(300), { start: 0, end: 120 });
  assert.deepEqual(defaultSection(80), { start: 0, end: 80 });
});

test('waveform peaks follow the loudness', () => {
  const ch = new Float32Array(1000);
  for (let i = 500; i < 1000; i++) ch[i] = i % 2 ? 0.8 : -0.8;
  const p = peaks([ch, new Float32Array(1000)], 10);
  assert.equal(p.length, 10);
  assert.ok(p.slice(0, 5).every((v) => v === 0));
  assert.ok(p.slice(5).every((v) => Math.abs(v - 0.8) < 1e-6));
});

test('a section is cut from every channel, faded at both ends', () => {
  const rate = 1000, ones = () => new Float32Array(10 * rate).fill(1);
  const [l, r] = sectionChannels([ones(), ones()], rate, 2, 5);
  assert.equal(l.length, 3000);
  assert.equal(r.length, 3000);
  assert.equal(l[0], 0);
  assert.ok(l[l.length - 1] < 0.2);
  assert.equal(l[1500], 1);
});
