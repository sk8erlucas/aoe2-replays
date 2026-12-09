import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FOREST_COST, NavGrid, terrainKind } from '../src/pathing.js';

// 20x20 map with a river at x = 10 and a ford at y = 15.
function riverMap() {
  const size = 20;
  const terrain = new Array(size * size).fill(0);
  for (let y = 0; y < size; y++) terrain[y * size + 10] = y === 15 ? 4 : 1;
  const legend = {
    0: { name: 'Grass', category: 'grass' },
    1: { name: 'Water, Shallow', category: 'shallows' }, // as stored before November 2026
    4: { name: 'Shallows', category: 'shallows' },
    10: { name: 'Forest', category: 'forest' },
  };
  return { map: { size, terrain }, legend };
}

test('terrain kinds: "Water, Shallow" is water, Shallows and bridges can be walked', () => {
  assert.equal(terrainKind({ name: 'Water, Shallow', category: 'shallows' }), 'water');
  assert.equal(terrainKind({ name: 'Shallows', category: 'shallows' }), 'shallows');
  assert.equal(terrainKind({ name: 'Water, Bridge', category: 'water' }), 'shallows');
  assert.equal(terrainKind({ name: 'Forest', category: 'forest' }), 'forest');
});

test('ships go over shallows and beaches, and never leave their water', () => {
  const size = 40;
  // Two lakes, the first with a beach (2) along it; the rest is land.
  const terrain = Array.from({ length: size * size }, (_, i) => (i % size < 5 ? 1 : i % size === 5 ? 2 : i % size >= 35 ? 1 : 0));
  const { land, water } = NavGrid.fromMap({ size, terrain }, { 0: { name: 'Grass' }, 1: { name: 'Water, Shallow' }, 2: { name: 'Beach' } });
  assert.equal(water.isOpen(5.5, 10.5), true);
  assert.equal(land.isOpen(5.5, 10.5), true);
  assert.equal(Math.floor(water.path(2.5, 10.5, 25.5, 10.5).at(-1).x), 5, 'far inland: the nearest shore');
  assert.equal(Math.floor(water.path(2.5, 10.5, 37.5, 10.5).at(-1).x), 5, 'nor across to another lake');
  // A place off the map, from a group's spread: the edge, not beyond it.
  const end = water.path(2.5, 10.5, -1.5, 20.5).at(-1);
  assert.ok(end.x >= 0 && end.x < 5, JSON.stringify(end));
  assert.deepEqual(land.closest(10.5, 10.5, 20.2, 10.5), { x: 20.2, y: 10.5 });
});

test('the closest place to another island is the near shore, however narrow the channel', () => {
  const size = 40;
  const terrain = Array.from({ length: size * size }, (_, i) => (i % size >= 20 && i % size < 23 ? 1 : 0));
  const { land } = NavGrid.fromMap({ size, terrain }, { 0: { name: 'Grass' }, 1: { name: 'Water, Shallow' } });
  assert.deepEqual(land.closest(10.5, 10.5, 25.5, 10.5), { x: 19.5, y: 10.5 });
});

test('land units cross a river at its ford, ships stay on the water', () => {
  const { map, legend } = riverMap();
  const { land, water } = NavGrid.fromMap(map, legend);
  const points = land.path(5.5, 5.5, 15.5, 5.5);
  assert.deepEqual(points.at(-1), { x: 15.5, y: 5.5 });
  assert.ok(points.length > 1, 'not straight across');
  assert.ok(points.some((p) => Math.floor(p.x) === 10 && Math.floor(p.y) === 15) || points.some((p) => p.y > 13), 'goes by the ford');
  // Every leg stays off the water.
  let at = { x: 5.5, y: 5.5 };
  for (const p of points) {
    for (let k = 0; k <= 1; k += 0.02) assert.notEqual(land.costAt(at.x + (p.x - at.x) * k, at.y + (p.y - at.y) * k), 0);
    at = p;
  }
  // A ship told to go up the river does; one told onto land stops at the shore.
  assert.deepEqual(water.path(10.5, 2.5, 10.5, 12.5), [{ x: 10.5, y: 12.5 }]);
  const shore = water.path(10.5, 2.5, 14.5, 2.5).at(-1);
  assert.equal(Math.floor(shore.x), 10);
});

test('nothing in the way: a straight line', () => {
  const { map, legend } = riverMap();
  const { land } = NavGrid.fromMap(map, legend);
  assert.deepEqual(land.path(2.5, 2.5, 8.5, 18.5), [{ x: 8.5, y: 18.5 }]);
});

test('woods are walked around when the way round is not much longer', () => {
  const size = 20;
  const terrain = new Array(size * size).fill(0);
  for (let y = 5; y < 15; y++) for (let x = 8; x < 12; x++) terrain[y * size + x] = 10;
  const { land } = NavGrid.fromMap({ size, terrain }, { 0: { name: 'Grass', category: 'grass' }, 10: { name: 'Forest', category: 'forest' } });
  assert.equal(land.costAt(9, 9), FOREST_COST);
  const points = land.path(4.5, 10.5, 15.5, 10.5);
  assert.ok(points.length > 1);
  assert.ok(points.every((p) => land.costAt(p.x, p.y) === 1));
});

// Every tile a walk crosses, sampled finely.
function tilesOf(points, x, y, size) {
  const out = new Set();
  let at = { x, y };
  for (const p of points) {
    for (let k = 0; k <= 1; k += 0.005) out.add(Math.floor(at.y + (p.y - at.y) * k) * size + Math.floor(at.x + (p.x - at.x) * k));
    at = p;
  }
  return out;
}

function openField(size = 20) {
  return NavGrid.fromMap({ size, terrain: new Array(size * size).fill(0) }, { 0: { name: 'Grass', category: 'grass' } }).land;
}

test('buildings are walked around while they stand', () => {
  const land = openField();
  const castle = land.tiles(10, 10, 2, 2);
  assert.equal(castle.length, 16);
  land.path(4.5, 10.5, 16.5, 10.5); // known before it goes up
  land.put(castle, 1);
  const points = land.path(4.5, 10.5, 16.5, 10.5);
  const crossed = tilesOf(points, 4.5, 10.5, 20);
  assert.ok(castle.every((i) => !crossed.has(i)));
  assert.deepEqual(points.at(-1), { x: 16.5, y: 10.5 });
  // Sent onto it: next to it, on the side it comes from.
  const beside = land.path(4.5, 10.5, 10.2, 10.3).at(-1);
  assert.ok(land.isOpen(beside.x, beside.y));
  assert.ok(beside.x < 8);
  land.put(castle, -1);
  assert.deepEqual(land.path(4.5, 10.5, 16.5, 10.5), [{ x: 16.5, y: 10.5 }]);
});

test('a diagonal wall has no gaps, its way round is taken, and an endless one is crossed', () => {
  const land = openField();
  const wall = [];
  for (let i = 4; i < 16; i++) wall.push(i * 20 + i);
  land.put(wall, 1);
  const crossed = tilesOf(land.path(12.5, 7.5, 7.5, 12.5), 12.5, 7.5, 20);
  assert.ok(wall.every((i) => !crossed.has(i)));
  assert.ok([...crossed].some((i) => (i % 20 < 4 && i / 20 < 5) || (i % 20 >= 16 && i / 20 >= 15)), 'by one of its ends');
  const closed = openField();
  closed.put(closed.tiles(10.5, 10, 0.5, 10), 1);
  assert.deepEqual(closed.path(5.5, 10.5, 15.5, 10.5).at(-1), { x: 15.5, y: 10.5 });
});

test('each side has its own grid, and felled woods open', () => {
  const size = 20;
  const terrain = new Array(size * size).fill(10);
  const { land } = NavGrid.fromMap({ size, terrain }, { 10: { name: 'Forest', category: 'forest' } }, (i) => i !== 5);
  assert.equal(land.costAt(5.5, 0.5), 1, 'forest floor with nothing growing');
  const other = land.fork();
  other.put([7], 1);
  assert.equal(other.isOpen(7.5, 0.5), false);
  assert.equal(land.isOpen(7.5, 0.5), true);
  land.clearWood(8);
  assert.equal(land.costAt(8.5, 0.5), 1);
});

test('the way out of a building does not cut across water', () => {
  // S~G / B~B / BBB: only round through the buildings.
  const land = new NavGrid(3, Uint8Array.from([1, 0, 1, 1, 0, 1, 1, 1, 1]));
  land.put([3, 5, 6, 7, 8], 1);
  const crossed = tilesOf(land.path(0.5, 0.5, 2.5, 0.5), 0.5, 0.5, 3);
  assert.ok(!crossed.has(1) && !crossed.has(4));
});
