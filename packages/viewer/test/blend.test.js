import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AROUND, CELL, spill, spillsOver } from '../src/blend.js';

const SIDE = 8 * CELL;
// A sheet like the game's: the patch on the inner 6 x 6 tiles, fading over the ring around it.
const SHEET = Uint8Array.from({ length: SIDE * SIDE }, (_, i) => {
  const far = (v) => Math.max(0, CELL - v, v - (7 * CELL - 1));
  const d = Math.max(far(i % SIDE), far(Math.floor(i / SIDE)));
  return Math.round(255 * Math.max(0, 1 - d / CELL));
});
const bit = (dx, dy) => 1 << AROUND.findIndex((a) => a.dx === dx && a.dy === dy);
const at = (alpha, i, j) => alpha[j * CELL + i];

test('a terrain covers its neighbour from the side they share', () => {
  const east = spill(SHEET, null, bit(1, 0), 5, 9);
  assert.ok(at(east, CELL - 1, 16) > 240 && at(east, 0, 16) < 20);
  const north = spill(SHEET, null, bit(0, -1), 5, 9);
  assert.ok(at(north, 16, 0) > 240 && at(north, 16, CELL - 1) < 20);
  const both = spill(SHEET, null, bit(1, 0) | bit(0, -1), 5, 9);
  assert.ok(at(both, CELL - 1, 16) > 240 && at(both, 16, 0) > 240 && at(both, 0, CELL - 1) < 20);
});

test('the mask only breaks up the edge: what is fully covered or bare stays so', () => {
  const noise = Uint8Array.from({ length: (4 * CELL) ** 2 }, (_, i) => (i % 2 ? 255 : 0));
  const alpha = spill(SHEET, noise, bit(1, 0), 0, 0);
  const middle = Array.from({ length: 8 }, (_, i) => at(alpha, 12 + i, 16));
  assert.ok(Math.max(...middle) - Math.min(...middle) > 150);
  assert.equal(at(alpha, 0, 16), 0);
  assert.ok(at(alpha, CELL - 1, 16) > 240);
});

test('only higher priorities spill over, the highest last', () => {
  const terrain = [1, 1, 2, 1, 0, 2, 1, 1, 1]; // 3 x 3
  const priority = (id) => [10, 20, 30][id] ?? -1;
  const over = spillsOver(terrain, 3, 1, 1, priority);
  assert.deepEqual(over.map(([id]) => id), [1, 2]);
  assert.equal(over[1][1], bit(1, 0) | bit(1, -1));
  assert.deepEqual(spillsOver(terrain, 3, 2, 0, priority), []);
  assert.equal(spillsOver(terrain, 3, 0, 0, priority).length, 0, 'the lower one stays under, and off the map there is nothing');
});
