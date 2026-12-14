// How bars are spread over the lines of the score.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineSizes } from '../js/render.js';

test('lines are even, in four-bar phrases where they fit', () => {
  assert.deepEqual(lineSizes(8, 5), [4, 4]); // not 5 + 3
  assert.deepEqual(lineSizes(8, 6), [4, 4]);
  assert.deepEqual(lineSizes(16, 6), [4, 4, 4, 4]);
  assert.deepEqual(lineSizes(12, 6), [4, 4, 4]);
  assert.deepEqual(lineSizes(10, 5), [5, 5]);
  assert.deepEqual(lineSizes(9, 5), [5, 4]);
  assert.deepEqual(lineSizes(7, 5), [4, 3]);
  assert.deepEqual(lineSizes(9, 4), [3, 3, 3]);
  assert.deepEqual(lineSizes(8, 3), [3, 3, 2]);
  assert.deepEqual(lineSizes(5, 2), [2, 2, 1]);
  assert.deepEqual(lineSizes(3, 5), [3]);
  assert.deepEqual(lineSizes(1, 1), [1]);
  assert.deepEqual(lineSizes(0, 4), []);
  for (let n = 1; n <= 40; n++) for (let m = 1; m <= 6; m++) {
    const s = lineSizes(n, m);
    assert.equal(s.reduce((a, b) => a + b, 0), n);
    assert.ok(Math.max(...s) <= m && Math.max(...s) - Math.min(...s) <= 1, `${n} bars at ${m}: ${s}`);
  }
});
