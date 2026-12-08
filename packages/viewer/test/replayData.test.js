// What the parser reads since December 2026 (tasks/done/32-datos-sin-leer.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exactBirths } from '../src/births.js';
import { Replay } from '../src/engine.js';
import { toGameOrientation } from '../src/orientation.js';

const LEGEND = {
  objects: {
    109: { name: 'Town Center', category: 'building' },
    79: { name: 'Watch Tower', category: 'building' },
    83: { name: 'Villager', category: 'unit' },
    70: { name: 'House', category: 'building' },
    66: { name: 'Gold Mine', category: 'gold' },
    1358: { name: 'Grass, Green', category: 'decoration' },
  },
  technologies: {},
};
const villager = (id, x, y) => ({ id, player: 1, type_id: 83, class_id: 70, x, y });

function data(timeline, objects = [], extra = {}) {
  return {
    game: { duration_ms: 120_000, players: [{ number: 1, name: 'A', color_id: 1, team_id: 1, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, class_id: 80, x: 10, y: 10 }, ...objects],
    timeline,
    chat: [],
    legend: LEGEND,
    ...extra,
  };
}
const inside = (r, id, t) => r.unitById.get(id).hiddenAt(t);
const GARRISON = { type: 'SPECIAL', player: 1, order_id: 5, target_id: 100 };

test('letting one unit out leaves the others inside', () => {
  const r = new Replay(data([
    { t: 0, ...GARRISON, object_ids: [101, 102] },
    { t: 30_000, type: 'UNGARRISON', player: 1, target_id: 101, x: -1, y: -1, object_ids: [100] },
    { t: 60_000, type: 'UNGARRISON', player: 1, target_id: -1, x: -1, y: -1, object_ids: [100] },
  ], [villager(101, 13, 10), villager(102, 13, 11)]));
  assert.deepEqual([101, 102].map((id) => inside(r, id, 29_000)), [true, true]);
  assert.deepEqual([101, 102].map((id) => inside(r, id, 31_000)), [false, true]);
  assert.deepEqual([101, 102].map((id) => inside(r, id, 61_000)), [false, false]);
});

test('let out to go back to work, it gathers what it was gathering', () => {
  const mine = { id: 50, player: 0, type_id: 66, class_id: 10, x: 16, y: 10, amount: 800 };
  const run = (back) => new Replay(data([
    { t: 0, type: 'ORDER', player: 1, target_id: 50, x: 16, y: 10, object_ids: [101] },
    { t: 20_000, ...GARRISON, object_ids: [101] },
    { t: 50_000, type: 'UNGARRISON', player: 1, target_id: 101, x: -1, y: -1, object_ids: [100], ...back },
  ], [mine, villager(101, 13, 10)])).unitById.get(101).activityAt(80_000);
  assert.equal(run({ back_to_work: true }), 'gold');
  assert.notEqual(run({}), 'gold');
});

test('a unit given an order is no longer inside', () => {
  const r = new Replay(data([
    { t: 0, ...GARRISON, object_ids: [101] },
    { t: 30_000, type: 'MOVE', player: 1, x: 20, y: 20, object_ids: [101] },
  ], [villager(101, 13, 10)]));
  assert.equal(inside(r, 101, 29_000), true);
  assert.equal(inside(r, 101, 31_000), false);
});

test('a gather point on the building itself keeps what it trains inside', () => {
  const r = new Replay(data([
    { t: 0, type: 'GATHER_POINT', player: 1, target_id: 100, x: 10, y: 10, object_ids: [100] },
    { t: 1000, type: 'DE_QUEUE', player: 1, unit_id: 83, amount: 1, object_ids: [100] },
    { t: 90_000, type: 'UNGARRISON', player: 1, target_id: -1, x: -1, y: -1, object_ids: [100] },
  ]));
  const trained = r.units.find((u) => u.key);
  assert.ok(trained.hiddenAt(trained.spawnT + 5000));
  assert.ok(!trained.hiddenAt(91_000));
  assert.ok(trained.removedAt >= 90_000, 'nobody orders it, but it is not idle inside');
});

test('the town bell also calls those whose building fell', () => {
  const r = new Replay(data([
    { t: 0, ...GARRISON, target_id: 200, object_ids: [101] },
    { t: 30_000, type: 'DELETE', player: 1, object_ids: [200] },
    { t: 40_000, type: 'TOWN_BELL', player: 1, building_id: 100, mode: 1, object_ids: [] },
  ], [{ id: 200, player: 1, type_id: 79, class_id: 80, x: 16, y: 10 }, villager(101, 13, 10)]));
  assert.ok(inside(r, 101, 29_000));
  assert.ok(!inside(r, 101, 35_000));
  assert.ok(inside(r, 101, 100_000));
});

test('letting out a unit never named before picks one that is inside', () => {
  const r = new Replay(data([
    { t: 0, type: 'DE_QUEUE', player: 1, unit_id: 83, amount: 1, object_ids: [200] },
    { t: 0, type: 'GATHER_POINT', player: 1, target_id: 100, x: 10, y: 10, object_ids: [100] },
    { t: 1000, type: 'DE_QUEUE', player: 1, unit_id: 83, amount: 1, object_ids: [100] },
    { t: 90_000, type: 'UNGARRISON', player: 1, target_id: 500, x: -1, y: -1, object_ids: [100] },
  ], [{ id: 200, player: 1, type_id: 109, class_id: 80, x: 25, y: 10 }]));
  const out = r.unitById.get(500);
  assert.ok(out.hiddenAt(89_000));
  assert.ok(!out.hiddenAt(91_000));
});

test('after its building falls, a villager can take shelter in another', () => {
  const r = new Replay(data([
    { t: 0, ...GARRISON, object_ids: [101] },
    { t: 30_000, type: 'DELETE', player: 1, object_ids: [100] },
    { t: 40_000, type: 'DE_107_A', player: 1, object_ids: [101] },
  ], [{ id: 200, player: 1, type_id: 79, class_id: 80, x: 16, y: 10 }, villager(101, 13, 10)]));
  assert.ok(inside(r, 101, 29_000));
  assert.ok(!inside(r, 101, 35_000));
  assert.ok(inside(r, 101, 100_000));
});

test('a gather point set for several buildings counts for each', () => {
  const r = new Replay(data([
    { t: 0, type: 'DE_MULTI_GATHERPOINT', player: 1, target_id: -1, x: 30, y: 30, object_ids: [100, 200] },
  ], [{ id: 200, player: 1, type_id: 109, class_id: 80, x: 25, y: 10 }]));
  for (const id of [100, 200]) assert.deepEqual(r.rallyAt(r.buildingById.get(id), 1000), { x: 30, y: 30 });
});

test('villagers told to take shelter go into the nearest building that takes them', () => {
  const r = new Replay(data([{ t: 0, type: 'DE_107_A', player: 1, object_ids: [101, 102] }], [
    { id: 200, player: 1, type_id: 79, class_id: 80, x: 30, y: 30 }, villager(101, 13, 10), villager(102, 28, 30),
  ]));
  assert.ok(r.buildingById.get(100).garrisoned.has(r.unitById.get(101)));
  assert.ok(r.buildingById.get(200).garrisoned.has(r.unitById.get(102)));
});

test('resources hold what the map gave them, plants are only drawn', () => {
  const r = new Replay(data([], [
    { id: 50, player: 0, type_id: 66, class_id: 10, x: 16, y: 10, variant: 3, amount: 450 },
    { id: 51, player: 0, type_id: 1358, class_id: 10, x: 5, y: 5, variant: 2 },
  ]));
  assert.equal(r.resourceById.get(50).remaining, 450);
  assert.equal(r.resourceById.get(50).variant, 3);
  assert.deepEqual(r.decorations.map((d) => d.id), [51]);
});

test('houses keep their look', () => {
  const r = new Replay(data([{ t: 0, type: 'BUILD', player: 1, building_id: 70, x: 20, y: 20, variant: 2, object_ids: [101] }], [villager(101, 13, 10)]));
  assert.equal(r.buildings.find((b) => b.typeId === 70).variant, 2);
});

test("the recorder's camera glides between close points and jumps otherwise", () => {
  const r = new Replay(data([], [], { camera: [{ t: 0, x: 10, y: 10 }, { t: 400, x: 14, y: 10 }, { t: 5000, x: 16, y: 10 }, { t: 5300, x: 39, y: 39 }] }));
  assert.deepEqual(r.cameraAt(200), { x: 12, y: 10 });
  assert.deepEqual(r.cameraAt(3000), { x: 14, y: 10 });
  assert.deepEqual(r.cameraAt(5200), { x: 16, y: 10 });
  assert.deepEqual(r.cameraAt(99_000), { x: 39, y: 39 });
  assert.equal(new Replay(data([])).cameraAt(0), null);
  assert.deepEqual(toGameOrientation(r.data).camera[0], { t: 0, x: 10, y: 30 });
});

test('flares show for a while, to whom they were sent', () => {
  const r = new Replay(data([{ t: 1000, type: 'FLARE', player: 1, x: 5, y: 6, targets: [0, 1, 0, 1] }]));
  assert.equal(r.flaresAt(500).length, 0);
  assert.deepEqual(r.flaresAt(1000), [{ player: 1, x: 5, y: 6, p: 0 }]);
  assert.equal(r.flaresAt(2000, 3).length, 1);
  assert.equal(r.flaresAt(2000, 2).length, 0);
  assert.equal(r.flaresAt(60_000).length, 0);
});

// Counts with one object more each time: [t, id].
function totals(list, player = 1) {
  let [count, idSum, typeSum] = [5, 4_294_967_000, 1000];
  const row = (t) => ({ t, players: { [player]: { count, shown: 0, held: 0, id_sum: idSum, type_sum: typeSum, position_sum: 0 } } });
  return [row(0), ...list.map(([t, id]) => {
    count++;
    idSum = (idSum + id) % 2 ** 32; // the game's sum is 32 bits
    typeSum += 83;
    return row(t);
  })];
}
const move = (t, id, player = 1) => ({ t, type: 'MOVE', player, x: 20, y: 20, object_ids: [id] });

test('one object more: the sum of IDs says which and when', () => {
  const d = data([move(50_000, 900)], [], { object_totals: totals([[10_000, 500], [20_000, 520]]) });
  assert.deepEqual(exactBirths(d), [
    { id: 500, player: 1, from: 0, to: 10_000, type: 83 },
    { id: 520, player: 1, from: 10_000, to: 20_000, type: 83 },
  ]);
});

test('births that cannot be are left out', () => {
  // 600 was ordered before; 700 is somebody else's; 510 came after 520; 5000 is past every ID seen.
  const d = data([move(5000, 600), move(90_000, 700, 2), move(95_000, 900)], [], {
    object_totals: totals([[10_000, 500], [20_000, 520], [30_000, 530], [40_000, 510], [50_000, 590], [60_000, 700], [70_000, 5000]]),
  });
  const ids = exactBirths(d).map((b) => b.id);
  assert.ok(!ids.includes(700) && !ids.includes(5000) && !ids.includes(590));
  assert.equal(exactBirths(data([])).length, 0);
});

test('a trained unit comes out when its ID was created', () => {
  const timeline = [{ t: 0, type: 'DE_QUEUE', player: 1, unit_id: 83, amount: 1, object_ids: [100] }, move(80_000, 500), move(100_000, 900)];
  const when = (extra) => new Replay(data(timeline, [], extra)).unitById.get(500).spawnT;
  const late = when({ object_totals: totals([[60_000, 450], [70_000, 500]]) });
  assert.ok(late >= 60_000 && late <= 70_000, `${late}`);
  assert.ok(when({}) < 60_000);
});

test('it still does when the one before it in the queue is cancelled', () => {
  const r = new Replay(data([
    { t: 0, type: 'DE_QUEUE', player: 1, unit_id: 83, amount: 2, object_ids: [100] },
    { t: 10_000, type: 'SPECIAL', player: 1, order_id: 4, slot_id: 0, target_id: -1, object_ids: [100] },
    move(80_000, 500), move(100_000, 900),
  ], [], { object_totals: totals([[30_000, 450], [40_000, 500]]) }));
  const { spawnT } = r.unitById.get(500);
  assert.ok(spawnT >= 30_000 && spawnT <= 40_000, `${spawnT}`);
});
