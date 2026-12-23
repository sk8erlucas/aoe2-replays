import assert from 'node:assert/strict';
import { test } from 'node:test';

import { birdAt } from '../src/birds.js';
import { fireLevel } from '../src/effects.js';
import { ELEVATION_UNITS, ragged, Relief } from '../src/relief.js';

// 6x6, with a hill of level 2 on the 2x2 tiles at (2, 2).
const HILL = Array.from({ length: 36 }, (_, i) => (i % 6 >= 2 && i % 6 <= 3 && i >= 12 && i < 24 ? 2 : 0));

test('ground slopes between tiles of different levels, without steps', () => {
  const r = new Relief(6, HILL);
  assert.equal(r.at(0.5, 0.5), 0);
  assert.equal(r.at(3, 3), 2 * ELEVATION_UNITS, 'flat at the top');
  let last = r.at(0, 3);
  for (let x = 0; x <= 6; x += 0.05) {
    const z = r.at(x, 3);
    assert.ok(Math.abs(z - last) < 0.05, `no jump at ${x.toFixed(2)}`);
    last = z;
  }
});

test('ground off the map, or without elevation, does not break', () => {
  assert.equal(new Relief(6, []).at(3, 3), 0);
  const r = new Relief(6, HILL.map(() => 1));
  for (const [x, y] of [[-3, -3], [9, 2], [6, 6]]) assert.equal(r.at(x, y), ELEVATION_UNITS);
});

test('slopes to the right of the screen get the light, those to the left the shadow', () => {
  const r = new Relief(6, HILL);
  // Screen right is +x -y.
  assert.ok(r.light(3, 1) > 0);
  assert.ok(r.light(2, 4) < 0);
  assert.equal(r.light(0, 0), 0, 'flat ground stays as it is');
});

test('terrain borders stray, always the same way and never too far', () => {
  for (let gx = 0; gx < 40; gx++) {
    const [x, y] = ragged(gx, 7, 0.3);
    assert.deepEqual([x, y], ragged(gx, 7, 0.3));
    assert.ok(Math.abs(x - gx / 2) <= 0.3 && Math.abs(y - 3.5) <= 0.3);
  }
});

test('birds glide near where they started, facing where they go, inside the map', () => {
  const bird = { x: 30, y: 30, id: 4543 };
  for (let t = 0; t < 120_000; t += 700) {
    const a = birdAt(bird, t, 120);
    const b = birdAt(bird, t + 50, 120);
    assert.ok(Math.hypot(a.x - 30, a.y - 30) < 10);
    assert.ok((b.x - a.x) * a.dir.dx + (b.y - a.y) * a.dir.dy > 0);
    const edge = birdAt({ x: 0.5, y: 119, id: 7 }, t, 120);
    assert.ok(edge.x >= 0 && edge.x <= 120 && edge.y >= 0 && edge.y <= 120);
  }
});

test('buildings burn from three quarters of their hit points down', () => {
  assert.deepEqual([1, 0.75, 0.74, 0.5, 0.49, 0.25, 0.2, 0].map(fireLevel), [0, 0, 1, 1, 2, 2, 3, 3]);
});
