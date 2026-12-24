import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Replay, Unit, wallTiles } from '../src/engine.js';
import { FALLEN_MS, HIT_MS, IMPACT_MS, SETUP_MS, STONES, SWING_LEAD_MS } from '../src/palette.js';
import { formatTime } from '../src/time.js';

function replayData(timeline, extra = {}) {
  return {
    game: {
      duration_ms: 60000,
      players: [{ number: 1, name: 'A', color_id: 1, team_id: 1, start: { x: 10, y: 10 } }],
    },
    map: { size: 20, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, class_id: 80, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, class_id: 70, x: 12, y: 10 },
    ],
    timeline,
    chat: [],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' },
        83: { name: 'Villager', category: 'unit' },
        70: { name: 'House', category: 'building' },
      },
      technologies: { 22: 'Loom' },
    },
    ...extra,
  };
}

const replay = (timeline, extra) => new Replay(replayData(timeline, extra));

test('building it in parts gives the same match, tells how far it got and can be stopped', async () => {
  const timeline = Array.from({ length: 400 }, (_, i) => ({ t: i * 100, type: 'MOVE', player: 1, x: 5 + (i % 9), y: 8, object_ids: [101] }));
  const shares = [];
  const r = await Replay.build(replayData(timeline), { onProgress: (s) => shares.push(s) });
  assert.deepEqual(r.units.map((u) => u.path), replay(timeline).units.map((u) => u.path));
  assert.ok(shares.every((s, i) => s >= (shares[i - 1] ?? 0) && s <= 1));
  await assert.rejects(Replay.build(replayData(timeline), { signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('formatTime', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(51091), '0:51');
  assert.equal(formatTime(125000), '2:05');
});

test('unit walks in a straight line and stops at the target', () => {
  const u = new Unit({ id: 1, player: 1, typeId: 83, x: 0, y: 0 });
  u.speed = 1;
  u.moveTo(0, 10, 0);
  assert.deepEqual(u.positionAt(5000), { x: 5, y: 0, moving: true, target: { x: 10, y: 0 } });
  assert.equal(u.positionAt(20000).x, 10);
  assert.equal(u.positionAt(20000).moving, false);
});

test('a new command starts from where the unit is', () => {
  const u = new Unit({ id: 1, player: 1, typeId: 83, x: 0, y: 0 });
  u.speed = 1;
  u.moveTo(0, 10, 0);
  u.moveTo(4000, 4, 10);
  assert.equal(u.positionAt(4000).x, 4);
  assert.equal(u.positionAt(30000).y, 10);
});

test('empty object_ids reuse the last selection', () => {
  const r = replay([
    { t: 0, type: 'MOVE', player: 1, object_ids: [101], x: 12, y: 15 },
    { t: 1000, type: 'MOVE', player: 1, object_ids: [], x: 2, y: 10 },
  ]);
  const v = r.unitById.get(101);
  assert.equal(v.path.at(-1).x1, 2);
});

test('trained units spawn after the train time and bind to unknown ids in creation order', () => {
  const r = replay([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 2, unit_id: 83 },
    // Commanded in the opposite order: the lower id was still created first.
    { t: 55000, type: 'MOVE', player: 1, object_ids: [556], x: 5, y: 5 },
    { t: 58000, type: 'MOVE', player: 1, object_ids: [555], x: 6, y: 6 },
  ]);
  const trained = r.units.filter((u) => u.approx);
  assert.deepEqual(trained.map((u) => u.spawnT), [26000, 51000]);
  assert.equal(r.unitById.get(555), trained[0]);
  assert.equal(r.unitById.get(556), trained[1]);
  assert.equal(r.stateAt(25999).units.length, 1);
  assert.equal(r.stateAt(26000).units.length, 2);
});

test('buildings appear at their command time and go up once the builder gets there', () => {
  const r = replay([{ t: 2000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 5, y: 5 }]);
  const at = (t) => r.stateAt(t).buildings.find((b) => b.building.typeId === 70);
  const arrival = r.unitById.get(101).arrivalT(); // 8.6 tiles at 0.8 tiles/s
  assert.equal(at(1999), undefined);
  assert.equal(at(2000).planned, true, 'a foundation until then');
  assert.ok(Math.abs(arrival - 12_753) < 5);
  assert.ok(Math.abs(at(arrival + 12_500).progress - 0.5) < 1e-9); // House: 25 s
  assert.equal(at(arrival + 25_000).progress, 1);
});

test('resign is recorded once and logged', () => {
  const r = replay([
    { t: 1000, type: 'RESIGN', player: 1 },
    { t: 2000, type: 'RESIGN', player: 1 },
  ]);
  assert.equal(r.resignedAt.get(1), 1000);
  assert.equal(r.log.filter((e) => e.kind === 'resign').length, 1);
  assert.ok(r.stateAt(1500).resigned.has(1));
});

test('the winners are the only side with someone still in', () => {
  const game = (teams, out) => new Replay({
    game: { duration_ms: 60_000, players: teams.map((team_id, i) => ({ number: i + 1, name: `P${i + 1}`, color_id: i, team_id, start: { x: 10 * i, y: 10 } })) },
    map: { size: 80, terrain: [], elevation: [] },
    initial_objects: [],
    timeline: out.map((player, i) => ({ t: 1000 * (i + 1), type: 'RESIGN', player })),
    chat: [],
    legend: { objects: {} },
  }).winners;
  assert.deepEqual(game([2, 2, 3, 3], [3, 1, 4]), new Set([1, 2]), 'one of them resigned before');
  assert.equal(game([2, 2, 3, 3], [3]), null, 'a player of each side is still in');
  assert.deepEqual(game([1, 1], [2]), new Set([1]), 'team 1 is no team');
  assert.equal(game([1, 1, 1], [2]), null);
  assert.equal(game([2, 2], [1]), null, 'nobody to beat');
  assert.equal(game([2, 3], [1, 2]), null, 'everyone left');
});

test('a mine runs down while it is mined', () => {
  const r = new Replay({
    game: { duration_ms: 600_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, x: 20, y: 20 },
      { id: 300, player: 0, type_id: 66, x: 20, y: 21, amount: 60 },
      { id: 301, player: 0, type_id: 102, x: 30, y: 30, amount: 350 },
    ],
    timeline: [{ t: 1000, type: 'ORDER', player: 1, object_ids: [101], target_id: 300, x: 20, y: 21 }],
    chat: [],
    legend: { objects: {
      109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' },
      66: { name: 'Gold Mine', category: 'gold' }, 102: { name: 'Stone Mine', category: 'stone' },
    } },
  });
  const [gold, stone] = r.mines;
  const left = (t) => r.resourceLeftAt(gold, t);
  assert.equal(left(0), 60);
  assert.ok(left(60_000) < 60 && left(60_000) > left(120_000), `${left(60_000)} ${left(120_000)}`);
  assert.ok(gold.depletedAt < 600_000);
  assert.equal(left(600_000), 0);
  assert.equal(r.resourceLeftAt(stone, 600_000), 350);
});

test('a tree is cut from the first chop, and gone when its wood is', () => {
  const r = new Replay({
    game: { duration_ms: 900_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 101, player: 1, type_id: 83, x: 10, y: 20 },
      { id: 300, player: 0, type_id: 349, x: 20, y: 20 },
      { id: 301, player: 0, type_id: 349, x: 38, y: 38 },
      { id: 302, player: 0, type_id: 1056, x: 30, y: 10 },
    ],
    timeline: [{ t: 1000, type: 'ORDER', player: 1, object_ids: [101], target_id: 300, x: 20, y: 20 }],
    chat: [],
    legend: { objects: {
      83: { name: 'Villager', category: 'unit' }, 349: { name: 'Tree', category: 'tree' }, 1056: { name: 'Falcon', category: 'animal' },
    } },
  });
  const [cut, other] = r.resources;
  assert.ok(cut.cutAt > 5_000 && cut.cutAt < 30_000, `once it got there: ${cut.cutAt}`);
  assert.ok(cut.depletedAt > cut.cutAt + 60_000);
  assert.equal(other.cutAt, Infinity);
  const falcon = (t) => r.stateAt(t).units.find((u) => u.unit.id === 302);
  assert.ok(falcon(5_000).flying && falcon(5_000).x !== falcon(9_000).x, 'birds fly by themselves');
});

const SAMPLE = new URL('../../../fixtures/sample.json', import.meta.url);

test('sample replay loads end to end', { skip: !existsSync(SAMPLE) && 'missing fixtures/sample.json' }, () => {
  const r = new Replay(JSON.parse(readFileSync(SAMPLE, 'utf8')));
  assert.equal(r.players.length, 8);
  assert.deepEqual([...r.resignedAt.keys()], [7, 3, 4, 1, 5]);
  const end = r.stateAt(r.duration);
  assert.ok(end.buildings.length > 8);
  for (const u of end.units) {
    assert.ok(Number.isFinite(u.x) && Number.isFinite(u.y));
  }
  assert.ok(r.log.some((e) => e.kind === 'chat' && e.text === 'gg'));
});

test('focus follows the last positioned order of a player', () => {
  const r = replay([
    { t: 1000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 5 },
    { t: 3000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 22 },
    { t: 5000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 3, y: 4 },
  ]);
  assert.deepEqual(r.focusOf(1, 500), { t: 0, player: 1, x: 10, y: 10 });
  assert.equal(r.focusOf(1, 4000).x, 15);
  assert.equal(r.focusOf(1, 6000).x, 3);
  assert.equal(r.latestFocus(6000).t, 5000);
});

function forest(timeline, extraObjects = [], extraLegend = {}, gameData = null) {
  return new Replay({
    game: {
      duration_ms: 1_000_000,
      players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 10, y: 10 } }],
    },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, class_id: 80, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, class_id: 70, x: 20, y: 20 },
      { id: 200, player: 0, type_id: 349, class_id: 10, x: 20, y: 21 },
      { id: 201, player: 0, type_id: 349, class_id: 10, x: 21, y: 22 },
      { id: 202, player: 0, type_id: 349, class_id: 10, x: 35, y: 35 }, // too far to retarget
      ...extraObjects,
    ],
    timeline,
    chat: [],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' },
        83: { name: 'Villager', category: 'unit' },
        349: { name: 'Tree', category: 'tree' },
        ...extraLegend,
      },
      technologies: {},
    },
  }, { gameData });
}

test('a villager Shift-sent to a tree after a house builds it first, then chops', () => {
  const timeline = (queued) => [
    { t: 1000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 17, y: 17 },
    { t: 2000, type: 'ORDER', player: 1, object_ids: [101], target_id: 200, x: 20, y: 21, ...(queued ? { queued: true } : {}) },
  ];
  const legend = { 70: { name: 'House', category: 'building' } };
  const v = (r) => r.unitById.get(101);
  const queued = forest(timeline(true), [], legend);
  const house = queued.buildings.find((b) => b.typeId === 70);
  const done = house.startT + house.buildTime;
  assert.equal(v(queued).activityAt(10_000), 'build');
  assert.ok(done > 10_000 && done < 60_000, String(done));
  assert.equal(v(queued).activityAt(done + 5000), 'tree');
  // Without Shift (or in replays parsed before the flag) the tree replaces the house.
  assert.equal(v(forest(timeline(false), [], legend)).activityAt(10_000), 'tree');
});

test('one villager Shift-queuing two houses builds them one after the other', () => {
  const r = forest([
    { t: 1000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 17, y: 17, queued: true },
    { t: 2000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 17, y: 25, queued: true },
    { t: 3000, type: 'ORDER', player: 1, object_ids: [101], target_id: 200, x: 20, y: 21, queued: true },
  ], [], { 70: { name: 'House', category: 'building' } });
  const [first, second] = r.buildings.filter((b) => b.typeId === 70);
  const firstDone = first.startT + first.buildTime;
  // The second one waits for its builder: a foundation until the first stands.
  assert.ok(second.startT > firstDone, `${second.startT} vs ${firstDone}`);
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(second.startT + 1000), 'build');
  assert.ok(Math.hypot(v.positionAt(second.startT + 1000).x - 17, v.positionAt(second.startT + 1000).y - 25) < 2);
  // Then the tree queued last.
  assert.equal(v.activityAt(second.startT + second.buildTime + 10_000), 'tree');
});

test('gathered trees disappear and the villager moves to the nearest one', () => {
  const r = forest([{ t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 200, x: 20, y: 21 }]);
  const tree = (id) => r.resources.find((x) => x.id === id);
  // 100 wood at 0.31/s: about 323 s (plus ~2 s walking).
  assert.ok(tree(200).depletedAt > 320_000 && tree(200).depletedAt < 330_000, `${tree(200).depletedAt}`);
  assert.ok(tree(201).depletedAt > tree(200).depletedAt + 300_000);
  assert.equal(tree(202).depletedAt, Infinity);
  const v = r.unitById.get(101);
  assert.equal(v.positionAt(tree(200).depletedAt + 10_000).x, 21);
});

test('a new order stops gathering', () => {
  const r = forest([
    { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 200, x: 20, y: 21 },
    { t: 100_000, type: 'MOVE', player: 1, object_ids: [101], x: 5, y: 5 },
  ]);
  const tree = r.resources.find((x) => x.id === 200);
  assert.equal(tree.depletedAt, Infinity);
  assert.ok(tree.remaining > 60 && tree.remaining < 75, `${tree.remaining}`);
});

test('units trained with a gather point on a resource go gather it', () => {
  const r = forest([
    { t: 0, type: 'GATHER_POINT', player: 1, object_ids: [100], target_id: 200, x: 20, y: 21 },
    { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
  ]);
  const tree = r.resources.find((x) => x.id === 200);
  assert.ok(tree.depletedAt < Infinity);
});

test('age is estimated from age research plus its research time', () => {
  const r = replay([{ t: 10_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 101 }]);
  assert.equal(r.ageAt(1, 139_999), 1);
  assert.equal(r.ageAt(1, 140_000), 2);
  assert.equal(r.ageAt(2, 500_000), 1);
});

test('age marks list arrivals within the match, not after a resign', () => {
  const r = replay([
    { t: 1_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 101 },
    { t: 1_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 101 },
  ], { game: { duration_ms: 600_000, players: [{ number: 1, name: 'A', color_id: 1, team_id: 1, start: { x: 10, y: 10 } }] } });
  assert.deepEqual(r.ageMarks(), [{ player: 1, age: 2, t: 131_000 }]);

  const resigned = replay([
    { t: 1_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 101 },
    { t: 50_000, type: 'RESIGN', player: 1 },
  ]);
  assert.deepEqual(resigned.ageMarks(), []);
});

test('units queued in a building built during the game come out of it (with game data)', () => {
  const gameData = {
    units: { 38: { speed: 1.35, class: 12, train: [[101, 30]] } },
    buildings: { 101: { size: 3, buildTime: 50 } },
  };
  const data = {
    game: { duration_ms: 600_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 101, player: 1, type_id: 83, class_id: 70, x: 12, y: 10 }],
    timeline: [
      { t: 1000, type: 'BUILD', player: 1, building_id: 101, object_ids: [101], x: 30, y: 30 },
      { t: 100_000, type: 'DE_QUEUE', player: 1, object_ids: [900], amount: 1, unit_id: 38 },
      { t: 200_000, type: 'MOVE', player: 1, object_ids: [901], x: 5, y: 5 },
    ],
    chat: [],
    legend: { objects: { 83: { name: 'Villager', category: 'unit' }, 101: { name: 'Stable', category: 'building' }, 38: { name: 'Knight', category: 'unit' } } },
  };
  const r = new Replay(data, { gameData });
  const stable = r.buildingById.get(900);
  assert.equal(stable?.typeId, 101);
  assert.equal(stable.size, 3);
  assert.equal(stable.buildTime, 50_000);
  const knight = r.unitById.get(901);
  assert.equal(knight.typeId, 38);
  assert.equal(knight.speed, 1.35);
  assert.equal(knight.spawnT, 130_000);
});

test('villager activity: chopping until a new order, building until done', () => {
  const r = forest([
    { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 200, x: 20, y: 21 },
    { t: 50_000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 25, y: 25 },
    { t: 200_000, type: 'MOVE', player: 1, object_ids: [101], x: 5, y: 5 },
  ]);
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(10_000), 'tree');
  assert.equal(v.activityAt(60_000), 'build');
  // House: 40 s default build time in this legend-less test, so done at 90 s.
  assert.equal(v.activityAt(100_000), null);
  assert.equal(v.activityAt(250_000), null);
});

test('activity moves to the next tree when one runs out', () => {
  const r = forest([{ t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 200, x: 20, y: 21 }]);
  const v = r.unitById.get(101);
  const firstDone = r.resources.find((x) => x.id === 200).depletedAt;
  assert.equal(v.activityAt(firstDone + 1000), 'tree');
});

test('farm builders keep farming until their next order', () => {
  const r = forest([
    { t: 0, type: 'BUILD', player: 1, building_id: 50, object_ids: [101], x: 22, y: 22 },
    { t: 300_000, type: 'MOVE', player: 1, object_ids: [101], x: 5, y: 5 },
  ], [], { 50: { name: 'Farm', category: 'building' } });
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(10_000), 'build');
  assert.equal(v.activityAt(100_000), 'farm');
  assert.equal(v.activityAt(310_000), null);
});

test('an order before the farm is done cancels the farming that would follow', () => {
  const r = forest([
    { t: 0, type: 'BUILD', player: 1, building_id: 50, object_ids: [101], x: 22, y: 22 },
    { t: 5_000, type: 'MOVE', player: 1, object_ids: [101], x: 5, y: 5 },
  ], [], { 50: { name: 'Farm', category: 'building' } });
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(100_000), null);
});

// Two teams: players 1 and 2 against 3.
function skirmish(timeline) {
  return new Replay({
    game: {
      duration_ms: 120_000,
      players: [
        { number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } },
        { number: 2, name: 'B', color_id: 1, team_id: 2, start: { x: 30, y: 10 } },
        { number: 3, name: 'C', color_id: 2, team_id: 3, start: { x: 10, y: 30 } },
      ],
    },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 101, player: 1, type_id: 83, x: 12, y: 10 },
      { id: 102, player: 1, type_id: 74, x: 12, y: 12 },
      { id: 201, player: 2, type_id: 74, x: 30, y: 12 },
      { id: 301, player: 3, type_id: 74, x: 12, y: 30 },
      { id: 302, player: 3, type_id: 70, x: 20, y: 30 },
      { id: 401, player: 0, type_id: 594, x: 14, y: 14 },
      { id: 402, player: 0, type_id: 1060, x: 16, y: 10 },
    ],
    timeline,
    chat: [],
    legend: {
      objects: {
        83: { name: 'Villager', category: 'unit' },
        74: { name: 'Militia', category: 'unit' },
        70: { name: 'House', category: 'building' },
        594: { name: 'Sheep', category: 'animal' },
        1060: { name: 'Deer', category: 'animal' },
      },
    },
  });
}

test('herdables go to whoever comes near them, or orders them, as in the game', () => {
  const r = new Replay(replayData(
    [
      { t: 0, type: 'MOVE', player: 1, object_ids: [101], x: 17, y: 10 },
      { t: 1000, type: 'ORDER', player: 1, object_ids: [100], target_id: 302, x: 3, y: 17 },
    ],
    {
      initial_objects: [
        { id: 100, player: 1, type_id: 109, class_id: 80, x: 10, y: 10 },
        { id: 101, player: 1, type_id: 83, class_id: 70, x: 12, y: 10 },
        { id: 301, player: 0, type_id: 594, x: 18, y: 10 },
        { id: 302, player: 0, type_id: 594, x: 3, y: 17 },
        { id: 303, player: 0, type_id: 594, x: 3, y: 3 },
      ],
      legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' }, 594: { name: 'Sheep', category: 'animal' } } },
    },
  ));
  const owner = (id, t) => r.stateAt(t).units.find((u) => u.unit.id === id && u.fading == null)?.unit.player;
  assert.equal(owner(301, 0), 0);
  assert.equal(owner(301, 30_000), 1); // the villager walked up to it
  assert.equal(owner(302, 30_000), 1); // ordered: the town center gathers there
  assert.equal(owner(303, 30_000), 0); // nobody near
  assert.equal(r.unitById.get(301).was.player, 0);
});

test('villagers herd sheep and hunt deer until their next order', () => {
  const r = skirmish([
    { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 401, x: 14, y: 14 },
    { t: 30_000, type: 'ORDER', player: 1, object_ids: [101], target_id: 402, x: 16, y: 10 },
    { t: 90_000, type: 'MOVE', player: 1, object_ids: [101], x: 5, y: 5 },
  ]);
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(10_000), 'shepherd');
  assert.equal(v.activityAt(60_000), 'hunt');
  assert.equal(v.activityAt(95_000), null);
  // Next to the deer, not on top of it.
  const at = v.positionAt(89_000);
  const d = Math.hypot(at.x - 16, at.y - 10);
  assert.ok(d > 0.3 && d < 1.5, `distance ${d}`);
});

test('an order on an enemy is an attack of fixed length; allies are not attacked', () => {
  const r = skirmish([
    { t: 0, type: 'ORDER', player: 1, object_ids: [102], target_id: 301, x: 12, y: 30 },
    { t: 0, type: 'ORDER', player: 2, object_ids: [201], target_id: 102, x: 12, y: 12 },
  ]);
  const m = r.unitById.get(102);
  assert.equal(m.activityAt(10_000), 'attack');
  assert.equal(m.activityAt(30_000), null);
  assert.ok(Math.hypot(m.positionAt(60_000).x - 12, m.positionAt(60_000).y - 30) < 1.5);
  assert.equal(r.unitById.get(201).activityAt(10_000), null);
});

test('enemy buildings are attacked from outside their footprint', () => {
  const r = skirmish([{ t: 0, type: 'ORDER', player: 1, object_ids: [102], target_id: 302, x: 20, y: 30 }]);
  const m = r.unitById.get(102);
  assert.equal(m.activityAt(5_000), 'attack');
  const at = m.positionAt(60_000);
  assert.ok(Math.hypot(at.x - 20, at.y - 30) >= 1, 'stops at the wall, not inside');
});

test('villagers sent to an unfinished building of their own help build it', () => {
  const r = skirmish([
    { t: 0, type: 'BUILD', player: 1, building_id: 70, object_ids: [102], x: 20, y: 12 },
    // The new house has no known id: the clicked point binds it.
    { t: 1_000, type: 'ORDER', player: 1, object_ids: [101], target_id: 999, x: 20.3, y: 11.8 },
  ]);
  assert.equal(r.buildingById.get(999)?.typeId, 70);
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(5_000), 'build');
  assert.equal(v.activityAt(50_000), null); // House: 40 s default build time here
});

test('deleted units fade out and deleted buildings become ruins', () => {
  const r = skirmish([{ t: 5_000, type: 'DELETE', player: 3, object_ids: [301, 302] }]);
  const before = r.stateAt(4_000);
  const after = r.stateAt(6_000);
  assert.ok(before.units.some((u) => u.unit.id === 301));
  assert.ok(after.units.find((u) => u.unit.id === 301)?.fading < 1);
  assert.ok(!r.stateAt(5_000 + FALLEN_MS).units.some((u) => u.unit.id === 301));
  assert.equal(r.log.find((l) => l.kind === 'delete')?.amount, 2);
  assert.ok(!after.buildings.some((b) => b.building.id === 302));
  assert.deepEqual(after.ruins.map((b) => b.id), [302]);
});

test('only the owner can delete', () => {
  const r = skirmish([{ t: 5_000, type: 'DELETE', player: 1, object_ids: [301] }]);
  assert.ok(r.stateAt(6_000).units.some((u) => u.unit.id === 301 && !u.fading));
});

test('herded animals follow orders but never attack', () => {
  const r = skirmish([{ t: 0, type: 'ORDER', player: 1, object_ids: [401], target_id: 302, x: 20, y: 30 }]);
  assert.equal(r.unitById.get(401).activityAt(5_000), null);
});

test('a gate replaces the wall segments under it, without rubble', () => {
  const r = new Replay({
    game: { duration_ms: 60_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 5, y: 5 } }] },
    map: { size: 30, terrain: [], elevation: [] },
    initial_objects: [],
    timeline: [
      { t: 0, type: 'WALL', player: 1, building_id: 117, x: 10, y: 10, x_end: 18, y_end: 10, object_ids: [] },
      { t: 10_000, type: 'BUILD', player: 1, building_id: 665, x: 14, y: 10.5, object_ids: [] },
    ],
    chat: [],
    legend: { objects: { 117: { name: 'Stone Wall', category: 'building' }, 665: { name: 'Gate', category: 'building' } } },
  });
  const later = r.stateAt(20_000);
  const walls = later.buildings.filter((b) => b.building.typeId === 117).map((b) => b.building.x);
  assert.deepEqual(walls.filter((x) => x > 13 && x < 15), [], `walls left: ${walls}`);
  assert.ok(walls.includes(10.5) && walls.includes(18.5), `walls left: ${walls}`);
  assert.equal(later.ruins.length, 0);
});

test('an unknown id ordered to attack binds to a trained soldier, not a villager', () => {
  const gameData = {
    units: { 83: { speed: 0.8, class: 4, train: [[109, 25]] }, 74: { speed: 0.9, class: 6, train: [[12, 21]] } },
    buildings: {},
  };
  const r = new Replay({
    game: {
      duration_ms: 200_000,
      players: [
        { number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } },
        { number: 2, name: 'B', color_id: 1, team_id: 3, start: { x: 30, y: 30 } },
      ],
    },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 110, player: 1, type_id: 12, x: 14, y: 10 },
      { id: 200, player: 2, type_id: 74, x: 30, y: 30 },
    ],
    timeline: [
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 1 },
      { t: 1_000, type: 'DE_QUEUE', player: 1, object_ids: [110], unit_id: 74, amount: 1 },
      { t: 60_000, type: 'ORDER', player: 1, object_ids: [5000], target_id: 200, x: 30, y: 30 },
    ],
    chat: [],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' },
        12: { name: 'Barracks', category: 'building' },
        83: { name: 'Villager', category: 'unit' },
        74: { name: 'Militia', category: 'unit' },
      },
    },
  }, { gameData });
  assert.equal(r.unitById.get(5000)?.typeId, 74);
});

test('hotspot is where most recent orders are, not the last one', () => {
  const moves = [
    ...Array.from({ length: 6 }, (_, i) => ({ t: 10_000 + i * 1000, type: 'MOVE', player: 1, object_ids: [101], x: 50 + i * 0.5, y: 50 })),
    { t: 17_000, type: 'MOVE', player: 1, object_ids: [101], x: 5, y: 5 },
  ];
  const r = replay(moves, { map: { size: 80, terrain: [], elevation: [] } });
  const spot = r.hotspot(17_500);
  assert.ok(Math.abs(spot.x - 51) < 2 && Math.abs(spot.y - 50) < 1, JSON.stringify(spot));
  assert.equal(r.hotspot(60_000), null); // nothing in the last 20 s
});

test('a unit last sent to attack and never ordered again falls, and fades out', () => {
  const r = skirmish([
    { t: 0, type: 'ORDER', player: 1, object_ids: [102], target_id: 301, x: 12, y: 30 },
    // Player 1 keeps playing for minutes without ordering the militia again.
    { t: 200_000, type: 'MOVE', player: 1, object_ids: [101], x: 5, y: 5 },
  ]);
  const m = r.unitById.get(102);
  assert.ok(m.fell);
  assert.equal(m.removedAt, 25_000);
  const fading = r.stateAt(26_000).units.find((u) => u.unit === m);
  assert.ok(fading && fading.fading > 0 && fading.fading < 1);
  assert.ok(!r.stateAt(25_000 + FALLEN_MS).units.some((u) => u.unit === m));
});

const DEER = [{ id: 402, player: 0, type_id: 1060, class_id: 58, x: 22, y: 20 }];
const ANIMALS = { 1060: { name: 'Deer', category: 'animal' }, 594: { name: 'Sheep', category: 'animal' }, 48: { name: 'Wild Boar', category: 'animal' } };

test('hunted animals disappear when their food runs out', () => {
  const r = forest([{ t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 402, x: 22, y: 20 }], DEER, ANIMALS);
  const deer = r.unitById.get(402);
  // 140 food at 0.34/s: 412 s, plus a few seconds walking.
  assert.ok(deer.removedAt >= 411_000 && deer.removedAt < 422_000, `deer gone at ${deer.removedAt}`);
  assert.equal(r.unitById.get(101).activityAt(deer.removedAt + 1000), null);
});

test('several villagers share an animal and move on to the next sheep', () => {
  const r = forest(
    [{ t: 0, type: 'ORDER', player: 1, object_ids: [101, 102], target_id: 403, x: 20, y: 22 }],
    [
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 20, y: 21 },
      { id: 403, player: 1, type_id: 594, class_id: 58, x: 20, y: 22 },
      { id: 404, player: 1, type_id: 594, class_id: 58, x: 23, y: 22 },
    ],
    ANIMALS,
  );
  const first = r.unitById.get(403);
  // 100 food eaten by two at 0.3/s: about 167 s.
  assert.ok(first.removedAt > 162_000 && first.removedAt < 177_000, `${first.removedAt}`);
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(first.removedAt + 10_000), 'shepherd');
  const at = v.positionAt(first.removedAt + 10_000);
  assert.ok(Math.hypot(at.x - 23, at.y - 22) < 1.5, `${at.x},${at.y}`);
});

test('a lured boar walks to where the hunters clicked it, and they eat it there', () => {
  const r = forest(
    [
      { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 405, x: 30, y: 30 },
      { t: 30_000, type: 'MOVE', player: 1, object_ids: [101], x: 11, y: 12 },
      { t: 60_000, type: 'ORDER', player: 1, object_ids: [101, 102], target_id: 405, x: 12, y: 13 },
    ],
    [
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 12, y: 12 },
      { id: 405, player: 0, type_id: 48, class_id: 58, x: 30, y: 30 },
      { id: 406, player: 0, type_id: 48, class_id: 58, x: 13, y: 14 }, // another boar: never taken by itself
    ],
    ANIMALS,
  );
  const boar = r.unitById.get(405);
  const at = boar.positionAt(60_000);
  assert.ok(Math.hypot(at.x - 12, at.y - 13) < 0.01, `${at.x},${at.y}`);
  assert.ok(Math.hypot(boar.positionAt(20_000).x - 30, boar.positionAt(20_000).y - 30) < 5); // still out there while hit
  // 340 food: two hunters next to the town center, not out at the boar's start.
  const hunter = r.unitById.get(102);
  assert.equal(hunter.activityAt(100_000), 'hunt');
  assert.ok(Math.hypot(hunter.positionAt(100_000).x - 12, hunter.positionAt(100_000).y - 13) < 1.5);
  assert.ok(boar.removedAt < Infinity);
  assert.equal(hunter.activityAt(boar.removedAt + 5_000), null);
  assert.equal(r.unitById.get(406).removedAt, Infinity);
});

test('hunters done with theirs leave alone a pig its player names later', () => {
  const r = forest(
    [
      { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 403, x: 20, y: 22 },
      // The pig next to it is pushed home and eaten only much later.
      { t: 400_000, type: 'MOVE', player: 1, object_ids: [404], x: 12, y: 12 },
    ],
    [
      { id: 403, player: 1, type_id: 1245, class_id: 58, x: 20, y: 22 },
      { id: 404, player: 1, type_id: 1245, class_id: 58, x: 23, y: 22 },
    ],
    { ...ANIMALS, 1245: { name: 'Pig', category: 'animal' } },
  );
  const first = r.unitById.get(403);
  assert.ok(first.removedAt < 380_000);
  assert.equal(r.unitById.get(101).activityAt(first.removedAt + 10_000), null);
  assert.equal(r.unitById.get(404).removedAt, Infinity);
});

test('a tapir is hunted like a boar, also in replays parsed without its name', () => {
  const r = forest(
    [{ t: 0, type: 'ORDER', player: 1, object_ids: [101, 102], target_id: 405, x: 22, y: 20 }],
    [
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 20, y: 19 },
      { id: 405, player: 0, type_id: 2589, class_id: 10, x: 22, y: 20 },
      { id: 406, player: 0, type_id: 2589, class_id: 10, x: 25, y: 20 },
    ],
    { 2589: { name: null, category: 'animal' } },
  );
  assert.equal(r.objectName(2589), 'Tapir');
  const tapir = r.unitById.get(405);
  // 340 food for two at 0.34/s.
  assert.ok(tapir.removedAt > 495_000 && tapir.removedAt < 520_000, String(tapir.removedAt));
  assert.equal(r.unitById.get(406).removedAt, Infinity); // never walked to by itself
  assert.equal(r.unitById.get(101).activityAt(tapir.removedAt + 5000), null);
  assert.deepEqual(r.lures, [{ t: 0, player: 1, name: 'Tapir' }]);
});

test('what a player who resigns leaves stays where it was, idle', () => {
  const r = skirmish([
    { t: 40_000, type: 'MOVE', player: 3, object_ids: [301], x: 30, y: 30 },
    { t: 50_000, type: 'RESIGN', player: 3, object_ids: [] },
  ]);
  const soldier = r.unitById.get(301);
  const at = soldier.positionAt(50_000);
  assert.ok(at.x > 12 && at.x < 30, 'it was on its way');
  assert.deepEqual(soldier.positionAt(100_000), { ...at, moving: false, target: null });
  const after = r.stateAt(60_000);
  assert.ok(after.units.some((u) => u.unit.id === 301));
  assert.ok(after.buildings.some((b) => b.building.player === 3));
  assert.ok(!after.ruins.some((b) => b.player === 3));
});

test('a map gate is drawn as the built one along its axis, without its posts', () => {
  const r = new Replay({
    game: { duration_ms: 10_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 1, player: 1, type_id: 88, x: 20.5, y: 20 },
      { id: 2, player: 1, type_id: 95, x: 20.5, y: 21.5 },
      { id: 3, player: 1, type_id: 95, x: 20.5, y: 18.5 },
      { id: 4, player: 1, type_id: 64, x: 30, y: 10.5 },
      { id: 5, player: 1, type_id: 81, x: 28.5, y: 10.5 },
      { id: 6, player: 1, type_id: 81, x: 31.5, y: 10.5 },
    ],
    timeline: [],
    chat: [],
    legend: {
      objects: {
        88: { name: 'Gate (down.)', category: 'building' },
        95: { name: 'Gate', category: 'building' },
        64: { name: 'Gate (up.)', category: 'building' },
        81: { name: 'Gate', category: 'building' },
      },
    },
  });
  assert.deepEqual(r.buildings.map((b) => [b.id, b.drawAs]), [[1, 487], [4, 490]]);
});

test('units over the population limit are taken as fallen, army first', () => {
  const data = {
    game: { duration_ms: 400_000, population_limit: 2, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, x: 12, y: 10 },
      { id: 102, player: 1, type_id: 74, x: 12, y: 12 },
    ],
    timeline: [
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 1 },
      { t: 100_000, type: 'MOVE', player: 1, object_ids: [900], x: 15, y: 15 },
    ],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' }, 74: { name: 'Militia', category: 'unit' } } },
  };
  const r = new Replay(data);
  const militia = r.unitById.get(102);
  assert.ok(militia.fell, 'the soldier goes before the villager');
  assert.equal(r.unitById.get(101).fell, false);
  assert.equal(r.stateAt(100_000).units.filter((u) => u.unit.player === 1).length, 2);
});

test('an unknown id binds to the unit trained when that id was created', () => {
  const gameData = { units: { 83: { speed: 0.8, class: 4, train: [[109, 25]] } }, buildings: {} };
  const r = new Replay({
    game: { duration_ms: 300_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }, { id: 101, player: 1, type_id: 83, x: 12, y: 10 }],
    timeline: [
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 3 }, // out at 25, 50 and 75 s
      { t: 60_000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 20, y: 20 },
      // The house gets id 5003 by being clicked: something created at 60 s.
      { t: 70_000, type: 'ORDER', player: 1, object_ids: [101], target_id: 5003, x: 20, y: 20 },
      // 5004 was created after 60 s: the villager out at 75 s, not the older ones.
      { t: 100_000, type: 'MOVE', player: 1, object_ids: [5004], x: 5, y: 5 },
    ],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' }, 70: { name: 'House', category: 'building' } } },
  }, { gameData });
  assert.equal(r.buildingById.get(5003)?.typeId, 70);
  assert.equal(r.unitById.get(5004)?.spawnT, 75_000);
});

test('gather points are kept over time for each building', () => {
  const r = replay([
    { t: 1_000, type: 'GATHER_POINT', player: 1, object_ids: [100], x: 14, y: 12 },
    { t: 9_000, type: 'GATHER_POINT', player: 1, object_ids: [100], x: 6, y: 7 },
  ]);
  const tc = r.buildingById.get(100);
  assert.equal(r.rallyAt(tc, 500), null);
  assert.deepEqual(r.rallyAt(tc, 5_000), { x: 14, y: 12 });
  assert.deepEqual(r.rallyAt(tc, 20_000), { x: 6, y: 7 });
});

test('trained units walk to a gather point on the ground', () => {
  const r = forest([
    { t: 0, type: 'GATHER_POINT', player: 1, object_ids: [100], target_id: -1, x: 15, y: 5 },
    { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
  ]);
  const v = r.units.find((u) => u.id == null);
  const at = v.positionAt(200_000);
  assert.ok(Math.hypot(at.x - 15, at.y - 5) < 0.01, `${at.x},${at.y}`);
});

test('trained villagers with a gather point on their own sheep herd it', () => {
  const r = forest(
    [
      { t: 0, type: 'GATHER_POINT', player: 1, object_ids: [100], target_id: 300, x: 14, y: 14 },
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
    ],
    [{ id: 300, player: 1, type_id: 594, class_id: 58, x: 14, y: 14 }],
    { 594: { name: 'Sheep', category: 'unit' } },
  );
  const v = r.units.find((u) => u.id == null);
  assert.equal(v.activityAt(v.spawnT + 30_000), 'shepherd');
  assert.ok(r.unitById.get(300).removedAt < Infinity); // eaten
});

test('a trained unit already ordered by its player ignores the gather point', () => {
  const r = forest([
    { t: 0, type: 'GATHER_POINT', player: 1, object_ids: [100], target_id: -1, x: 15, y: 5 },
    { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
    { t: 10_000, type: 'MOVE', player: 1, object_ids: [900], x: 30, y: 30 },
  ]);
  const at = r.unitById.get(900).positionAt(500_000);
  assert.ok(Math.hypot(at.x - 30, at.y - 30) < 0.01, `${at.x},${at.y}`);
});

test("age arrival comes from the game's notices; game notices are not chat", () => {
  const r = replay([
    { t: 10_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 101 },
    { t: 30_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 102 },
  ], {
    chat: [
      { t: 150_000, player: 1, channel: 0, message: '<player_id,1,0> ha avanzado a la Edad Feudal.' },
      { t: 160_000, player: 1, channel: 0, message: 'gg' },
    ],
  });
  assert.equal(r.ageAt(1, 149_999), 1);
  assert.equal(r.ageAt(1, 150_000), 2);
  // Castle was clicked but never announced: cancelled, so never reached.
  assert.equal(r.ageAt(1, 59_000), 1);
  assert.deepEqual(r.log.filter((e) => e.kind === 'chat').map((e) => e.text), ['gg']);
});

test('a research holds up the queue of its building', () => {
  const r = replay([
    { t: 0, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 22 }, // Loom, 25 s
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
  ]);
  assert.deepEqual(r.units.filter((u) => u.approx).map((u) => u.spawnT), [50_000]);
});

test('builders of a lumber camp start chopping next to it; a flare does not stop them', () => {
  const r = forest(
    [
      { t: 0, type: 'BUILD', player: 1, building_id: 562, object_ids: [101], x: 22, y: 22 },
      { t: 100_000, type: 'FLARE', player: 1, object_ids: [], x: 5, y: 5 },
    ],
    [],
    { 562: { name: 'Lumber Camp', category: 'building' } },
  );
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(10_000), 'build');
  assert.equal(v.activityAt(200_000), 'tree');
});

test('a trained unit never commanded in the whole match leaves once idle', () => {
  const r = replay([{ t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 }]);
  const [u] = r.units.filter((x) => x.approx);
  assert.equal(u.removedAt, u.spawnT);
});

// One villager (101) at (10, 12) and a palisade that takes 6 s per piece alone.
function palisade(timeline) {
  return new Replay({
    game: { duration_ms: 120_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 5, y: 5 } }] },
    map: { size: 30, terrain: [], elevation: [] },
    initial_objects: [{ id: 101, player: 1, type_id: 83, class_id: 70, x: 10.5, y: 12.5 }],
    timeline,
    chat: [],
    legend: { objects: { 83: { name: 'Villager', category: 'unit' }, 72: { name: 'Palisade Wall', category: 'building' } } },
  }, { gameData: { units: { 83: { speed: 1 } }, buildings: { 72: { size: 1, buildTime: 6 } } } });
}

const pieces = (r, t) => Object.fromEntries(r.stateAt(t).buildings
  .filter((b) => b.building.typeId === 72)
  .map((b) => [Math.floor(b.building.x), b.planned ? 'planned' : Math.round(b.progress * 100) / 100]));

test('wall pieces go up one after another and stay foundations when the builders leave', () => {
  const r = palisade([
    { t: 0, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 10, y: 10, x_end: 14, y_end: 10 },
    { t: 15_000, type: 'MOVE', player: 1, object_ids: [101], x: 2, y: 2 },
  ]);
  // 2 s walking to the near end, then 6 s per piece.
  assert.deepEqual(pieces(r, 1_000), { 10: 'planned', 11: 'planned', 12: 'planned', 13: 'planned', 14: 'planned' });
  assert.deepEqual(pieces(r, 5_000), { 10: 0.5, 11: 'planned', 12: 'planned', 13: 'planned', 14: 'planned' });
  // Sent away at 15 s: the third piece stays half started, the rest foundations.
  assert.deepEqual(pieces(r, 60_000), { 10: 1, 11: 1, 12: 0.17, 13: 'planned', 14: 'planned' });
});

test('a wall queued with Shift goes up after the one its builder is on', () => {
  const r = palisade([
    { t: 0, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 10, y: 10, x_end: 12, y_end: 10 },
    { t: 1_000, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 13, y: 10, x_end: 14, y_end: 10, queued: true },
  ]);
  // The first one (2 s walking, 6 s a piece) is done at 20 s; then the next one, piece by piece.
  assert.deepEqual(pieces(r, 20_000), { 10: 1, 11: 1, 12: 1, 13: 'planned', 14: 'planned' });
  assert.deepEqual(pieces(r, 60_000), { 10: 1, 11: 1, 12: 1, 13: 1, 14: 1 });
  // Without Shift the new wall takes the builder away: the first stays a foundation.
  const now = palisade([
    { t: 0, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 10, y: 10, x_end: 12, y_end: 10 },
    { t: 1_000, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 13, y: 10, x_end: 14, y_end: 10 },
  ]);
  assert.deepEqual(pieces(now, 60_000), { 10: 'planned', 11: 'planned', 12: 'planned', 13: 1, 14: 1 });
});

test('a queued wall left for another order stops with the one before it', () => {
  const r = palisade([
    { t: 0, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 10, y: 10, x_end: 12, y_end: 10 },
    { t: 1_000, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 13, y: 10, x_end: 14, y_end: 10, queued: true },
    { t: 11_000, type: 'MOVE', player: 1, object_ids: [101], x: 2, y: 2 },
  ]);
  assert.deepEqual(pieces(r, 60_000), { 10: 1, 11: 0.5, 12: 'planned', 13: 'planned', 14: 'planned' });
});

test('a wall is a straight run and a 45° one, the longer first', () => {
  const tiles = (x, y, x1, y1) => wallTiles({ x, y, x_end: x1, y_end: y1 }).map((p) => `${p.x},${p.y}`).join(' ');
  // Real walls: the pieces players clicked later were on these tiles.
  assert.equal(tiles(48, 52, 41, 44), '48,52 47,51 46,50 45,49 44,48 43,47 42,46 41,45 41,44');
  assert.equal(tiles(88, 55, 92, 64), '88,55 88,56 88,57 88,58 88,59 88,60 89,61 90,62 91,63 92,64');
  assert.equal(tiles(84, 33, 81, 39), '84,33 83,34 82,35 81,36 81,37 81,38 81,39'); // a tie
  assert.equal(tiles(5, 5, 5, 5), '5,5');
});

test('no wall piece where there is a tree, a building or the same wall; stone goes over a palisade', () => {
  const wall = (t, building_id, x, x_end) => ({ t, type: 'WALL', player: 1, building_id, object_ids: [], x, y: 10, x_end, y_end: 10 });
  const r = new Replay({
    game: { duration_ms: 120_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 5, y: 5 } }] },
    map: { size: 30, terrain: [], elevation: [] },
    initial_objects: [
      { id: 1, player: 0, type_id: 349, class_id: 10, x: 12.5, y: 10.5 },
      { id: 2, player: 1, type_id: 70, class_id: 80, x: 16, y: 10 },
    ],
    timeline: [wall(0, 72, 10, 18), wall(1_000, 72, 17, 19), wall(2_000, 72, 12, 12), wall(3_000, 117, 10, 13)],
    chat: [],
    legend: { objects: {
      349: { name: 'Tree', category: 'tree' }, 70: { name: 'House', category: 'building' },
      72: { name: 'Palisade Wall', category: 'building' }, 117: { name: 'Stone Wall', category: 'building' },
    } },
  }, { gameData: { units: {}, buildings: { 70: { size: 2, buildTime: 25 }, 72: { size: 1, buildTime: 6 }, 117: { size: 1, buildTime: 8 } } } });
  const placed = (t) => r.buildings.filter((b) => b.t === t && b.line).map((b) => b.x);
  assert.deepEqual(placed(0), [10.5, 11.5, 13.5, 14.5, 17.5, 18.5]);
  assert.deepEqual(placed(1_000), [19.5]);
  assert.deepEqual(placed(2_000), []);
  assert.deepEqual(placed(3_000), [10.5, 11.5, 13.5]);
});

// One player, no builders: a palisade piece takes 6 s and a stone one 8 s.
function walls(timeline, initial = []) {
  return new Replay({
    game: { duration_ms: 120_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 5, y: 5 } }] },
    map: { size: 30, terrain: [], elevation: [] },
    initial_objects: initial,
    timeline,
    chat: [],
    legend: { objects: {
      72: { name: 'Palisade Wall', category: 'building' }, 117: { name: 'Stone Wall', category: 'building' },
      598: { name: 'Outpost', category: 'building' }, 665: { name: 'Gate', category: 'building' },
    } },
  }, { gameData: { units: {}, buildings: {
    72: { size: 1, buildTime: 6 }, 117: { size: 1, buildTime: 8 }, 598: { size: 1, buildTime: 15 }, 665: { size: 4, buildTime: 70 },
  } } });
}
const piece = (t, building_id, x, y = 10) => ({ t, type: 'WALL', player: 1, building_id, object_ids: [], x, y, x_end: x, y_end: y });

test('no wall piece on an outpost', () => {
  const r = walls([{ ...piece(0, 72, 10), x_end: 12 }], [{ id: 1, player: 1, type_id: 598, class_id: 80, x: 11.5, y: 10.5 }]);
  assert.deepEqual(r.buildings.filter((b) => b.line).map((b) => b.x), [10.5, 12.5]);
});

test('a palisade can go back where stone replaced it and was deleted', () => {
  const pair = (t, id) => ({ ...piece(t, id, 10), x_end: 11 });
  const r = walls([
    pair(0, 72),
    pair(10_000, 117),
    ...[500, 501].map((id) => ({ t: 40_000, type: 'DELETE', player: 1, object_ids: [id] })),
    pair(50_000, 72),
    { t: 70_000, type: 'ORDER', player: 1, object_ids: [101], target_id: 600, x: 10.5, y: 10.5 },
  ], [{ id: 101, player: 1, type_id: 83, class_id: 70, x: 20.5, y: 20.5 }]);
  const ends = (t) => r.buildings.filter((b) => b.t === t).map((b) => b.removedAt);
  assert.deepEqual(ends(0), [18_000, 26_000]);
  assert.deepEqual(ends(10_000), [40_000, 40_000]);
  assert.deepEqual(ends(50_000), [Infinity, Infinity]);
  assert.equal(r.buildingById.get(600)?.t, 50_000, 'a later click is on the new one');
});

test('stone left unfinished by a resignation does not replace the palisade', () => {
  const ends = (t) => walls([piece(0, 72, 10), piece(10_000, 117, 10), { t, type: 'RESIGN', player: 1 }])
    .buildings.find((b) => b.typeId === 72);
  assert.notEqual(ends(14_000).removedAt, 18_000);
  assert.equal(ends(20_000).removedAt, 18_000);
});

test('a click on the wall next to a gate is not a click on the gate', () => {
  const r = walls([
    piece(0, 72, 12, 11),
    { t: 1_000, type: 'BUILD', player: 1, building_id: 665, x: 12, y: 10.5, object_ids: [] },
    { t: 5_000, type: 'ORDER', player: 1, object_ids: [101], target_id: 500, x: 12.5, y: 11.5 },
  ], [{ id: 101, player: 1, type_id: 83, class_id: 70, x: 20.5, y: 20.5 }]);
  assert.equal(r.buildingById.get(500)?.typeId, 72);
});

test('deleted wall foundations go away without rubble, and the log says it was cancelled', () => {
  const r = palisade([
    { t: 0, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 10, y: 10, x_end: 14, y_end: 10 },
    { t: 1_000, type: 'MOVE', player: 1, object_ids: [101], x: 2, y: 2 },
    // One DELETE per piece, with IDs the engine never saw, split in two batches.
    ...[500, 501, 502].map((id) => ({ t: 5_000, type: 'DELETE', player: 1, object_ids: [id] })),
    ...[503, 504].map((id) => ({ t: 5_200, type: 'DELETE', player: 1, object_ids: [id] })),
  ]);
  const after = r.stateAt(10_000);
  assert.equal(after.buildings.filter((b) => b.building.typeId === 72).length, 0);
  assert.equal(after.ruins.length, 0);
  assert.equal(r.log.find((l) => l.segments === 5).cancelled, true);
});

test('villagers done with their sheep move on to a boar already lured nearby', () => {
  const r = forest(
    [
      { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 403, x: 20, y: 22 },
      // Someone lured the boar next to the sheep: a click on it there.
      // (the sheep, 100 food for one villager, lasts until ~335 s). Turned
      // back long before getting near it: it never shot it.
      { t: 200_000, type: 'ORDER', player: 1, object_ids: [102], target_id: 405, x: 25, y: 22 },
      { t: 201_000, type: 'MOVE', player: 1, object_ids: [102], x: 5, y: 5 },
    ],
    [
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 8, y: 8 },
      { id: 403, player: 1, type_id: 594, class_id: 58, x: 20, y: 22 },
      { id: 405, player: 0, type_id: 48, class_id: 58, x: 26, y: 22 },
    ],
    ANIMALS,
  );
  const sheep = r.unitById.get(403);
  const v = r.unitById.get(101);
  assert.equal(v.activityAt(sheep.removedAt + 10_000), 'hunt');
  const at = v.positionAt(sheep.removedAt + 20_000);
  assert.ok(Math.hypot(at.x - 25, at.y - 22) < 1.5, `${at.x},${at.y}`);
});

test('a carcass left with food rots away', () => {
  const r = forest(
    [
      { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 402, x: 22, y: 20 },
      { t: 60_000, type: 'MOVE', player: 1, object_ids: [101], x: 5, y: 5 },
    ],
    DEER,
    ANIMALS,
  );
  const deer = r.unitById.get(402);
  assert.ok(deer.removedAt > 60_000 && deer.removedAt < 200_000, `${deer.removedAt}`);
});

test('shift-queued farms are shared out, one villager each', () => {
  const farm = { 50: { name: 'Farm', category: 'building' } };
  const r = forest(
    [
      { t: 0, type: 'BUILD', player: 1, building_id: 50, object_ids: [101, 102, 103], x: 22, y: 22 },
      { t: 500, type: 'BUILD', player: 1, building_id: 50, object_ids: [101, 102, 103], x: 26, y: 22 },
      { t: 900, type: 'BUILD', player: 1, building_id: 50, object_ids: [101, 102, 103], x: 26, y: 22 }, // same spot again
      { t: 1_200, type: 'BUILD', player: 1, building_id: 50, object_ids: [101, 102, 103], x: 22, y: 26 },
    ],
    [
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 20, y: 21 },
      { id: 103, player: 1, type_id: 83, class_id: 70, x: 21, y: 20 },
    ],
    farm,
  );
  assert.equal(r.buildings.filter((b) => b.typeId === 50).length, 3);
  const spots = [101, 102, 103].map((id) => {
    const at = r.unitById.get(id).positionAt(300_000);
    assert.equal(r.unitById.get(id).activityAt(300_000), 'farm', `villager ${id}`);
    return `${Math.round(at.x / 4)},${Math.round(at.y / 4)}`;
  });
  assert.equal(new Set(spots).size, 3, spots.join(' '));
});

// Two players on opposite teams, with game data for barracks, castles and town centers.
function battle(timeline, { duration = 900_000, objects = [], combat = null, totals, map } = {}) {
  const gameData = {
    ...(combat ?? {}),
    units: {
      83: { speed: 0.8, class: 4, train: [[109, 25]] },
      41: { speed: 1.05, class: 6, train: [[82, 13]] }, // Huskarl as the castle trains it
      759: { speed: 1.05, class: 6, train: [[82, 13], [12, 16]] }, // ...and its barracks twin
      74: { speed: 0.96, class: 6, train: [[12, 21]] },
      35: { speed: 0.5, class: 13, train: [[49, 36]] },
      ...combat?.units,
    },
    buildings: { 12: { size: 3, buildTime: 50 }, 82: { size: 4, buildTime: 200 }, 621: { size: 4, buildTime: 150 }, 70: { size: 2, buildTime: 25 }, ...combat?.buildings },
  };
  return new Replay({
    game: {
      duration_ms: duration,
      players: [
        { number: 1, name: 'A', color_id: 1, team_id: 2, start: { x: 10, y: 10 } },
        { number: 2, name: 'B', color_id: 2, team_id: 3, start: { x: 90, y: 90 } },
      ],
    },
    map: map ?? { size: 100, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, x: 12, y: 10 },
      { id: 200, player: 2, type_id: 109, x: 90, y: 90 },
      { id: 201, player: 2, type_id: 83, x: 88, y: 90 },
      { id: 202, player: 2, type_id: 70, x: 80, y: 80 },
      ...objects,
    ],
    timeline,
    chat: [],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' }, 621: { name: 'Town Center', category: 'building' },
        12: { name: 'Barracks', category: 'building' }, 82: { name: 'Castle', category: 'building' },
        70: { name: 'House', category: 'building' }, 83: { name: 'Villager', category: 'unit' },
        41: { name: 'Huskarl', category: 'unit' }, 74: { name: 'Militia', category: 'unit' },
        35: { name: 'Battering Ram', category: 'unit' }, 125: { name: 'Monk', category: 'unit' },
        72: { name: 'Palisade Wall', category: 'building' },
        5: { name: 'Hand Cannoneer', category: 'unit' }, 21: { name: 'War Galley', category: 'unit' }, 22: { name: 'Fire Ship', category: 'unit' },
        527: { name: 'Demolition Ship', category: 'unit' }, 280: { name: 'Mangonel', category: 'unit' }, 279: { name: 'Scorpion', category: 'unit' },
        331: { name: 'Trebuchet (Packed)', category: 'unit' }, 42: { name: 'Trebuchet', category: 'unit' },
      },
    },
    object_totals: totals,
  }, { gameData });
}

test('a queue on several buildings spreads the units among them', () => {
  const r = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
    { t: 2000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 30, y: 10 },
    { t: 120_000, type: 'DE_QUEUE', player: 1, object_ids: [500, 501], amount: 4, unit_id: 74 },
  ]);
  const militia = r.units.filter((u) => u.typeId === 74);
  assert.equal(militia.length, 4);
  assert.deepEqual(militia.map((u) => u.spawnT).sort((a, b) => a - b), [141_000, 141_000, 162_000, 162_000]);
  assert.ok(r.buildingById.get(500) && r.buildingById.get(501) && r.buildingById.get(500) !== r.buildingById.get(501));
});

test('a castle unit queued at the barracks comes out of the barracks', () => {
  const r = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
    { t: 120_000, type: 'DE_QUEUE', player: 1, object_ids: [500], amount: 1, unit_id: 41 },
  ]);
  const huskarl = r.units.find((u) => u.typeId === 41);
  assert.equal(r.buildingById.get(500)?.typeId, 12);
  assert.equal(huskarl?.spawnT, 136_000);
});

test('a finished town center takes a new id, queues on it still train', () => {
  const r = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 621, object_ids: [101], x: 40, y: 10 },
    { t: 2000, type: 'ORDER', player: 1, object_ids: [101], target_id: 600, x: 40, y: 10 },
    { t: 200_000, type: 'DE_QUEUE', player: 1, object_ids: [700], amount: 1, unit_id: 83 },
  ]);
  const tc = r.buildingById.get(600);
  assert.equal(tc?.x, 40);
  assert.equal(r.buildingById.get(700), tc);
  assert.equal(r.units.filter((u) => u.typeId === 83 && u.key).length, 1);
});

test('a building under assault that its owner never uses again is razed', () => {
  const villagers = battle([
    { t: 10_000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 3, unit_id: 83 },
    { t: 200_000, type: 'MOVE', player: 1, object_ids: [301, 302, 303], x: 70, y: 70 },
    { t: 300_000, type: 'ORDER', player: 1, object_ids: [301, 302, 303], target_id: 202, x: 80, y: 80 },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ]);
  assert.equal(villagers.buildingById.get(202).removedAt, Infinity, 'villagers alone are not an assault');

  const soldiers = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
    { t: 60_000, type: 'DE_QUEUE', player: 1, object_ids: [500], amount: 3, unit_id: 74 },
    { t: 200_000, type: 'ORDER', player: 1, object_ids: [301, 302, 303], target_id: 202, x: 80, y: 80 },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ]);
  assert.equal(soldiers.buildingById.get(202).removedAt, 225_000);
  assert.ok(soldiers.stateAt(280_000).ruins.some((b) => b.id === 202));
  assert.equal(soldiers.stateAt(286_000).ruins.length, 0, 'rubble is gone after a minute');

  const repaired = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
    { t: 60_000, type: 'DE_QUEUE', player: 1, object_ids: [500], amount: 3, unit_id: 74 },
    { t: 200_000, type: 'ORDER', player: 1, object_ids: [301, 302, 303], target_id: 202, x: 80, y: 80 },
    { t: 230_000, type: 'ORDER', player: 2, object_ids: [201], target_id: 202, x: 80, y: 80 },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ]);
  assert.equal(repaired.buildingById.get(202).removedAt, Infinity);
});

test('a wall drawn over a razed building has no gap there, over a standing one it does', () => {
  const tiles = (attack) => {
    const r = battle([
      { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
      { t: 120_000, type: 'DE_QUEUE', player: 1, object_ids: [500], amount: 3, unit_id: 74 },
      ...(attack ? [{ t: 300_000, type: 'ORDER', player: 1, object_ids: [601, 602, 603], target_id: 202, x: 80, y: 80 }] : []),
      { t: 400_000, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 77, y: 80, x_end: 83, y_end: 80 },
      { t: 800_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
    ]);
    assert.equal(r.buildingById.get(202).removedAt < 400_000, attack);
    return r.buildings.filter((b) => b.line).map((b) => Math.floor(b.x)).sort((a, b) => a - b);
  };
  assert.deepEqual(tiles(true), [77, 78, 79, 80, 81, 82, 83]);
  assert.ok(tiles(false).length < 7 && !tiles(false).includes(80));
});

test('a foundation placed over a building means it was gone', () => {
  const r = battle([
    { t: 300_000, type: 'BUILD', player: 2, building_id: 12, object_ids: [201], x: 80.5, y: 80.5 },
  ]);
  const house = r.buildingById.get(202);
  assert.equal(house.removedAt, 300_000);
  assert.equal(r.stateAt(400_000).buildings.filter((b) => b.building.typeId === 12).length, 1);
});

test('attack-move and patrol send units to the clicked point', () => {
  const r = replay([
    { t: 0, type: 'DE_ATTACK_MOVE', player: 1, object_ids: [101], x: 15, y: 15 },
    { t: 30_000, type: 'PATROL', player: 1, object_ids: [101], x: 5, y: 5 },
  ]);
  const v = r.unitById.get(101);
  assert.deepEqual([v.path[1].x1, v.path[1].y1], [15, 15]);
  assert.deepEqual([v.path.at(-1).x1, v.path.at(-1).y1], [5, 5]);
});

test('more builders build faster, like in the game: n at (n + 2) / 3 the speed', () => {
  const twoBuild = (helperT) => battle([
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
      { t: 30_000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
      { t: helperT, type: 'ORDER', player: 1, object_ids: [102], target_id: 500, x: 20, y: 10 },
    ]);
  // The first builder walks 8 tiles (10 s): the barracks goes up from 40 s and
  // takes 50 s alone. A second builder (4/3 the speed) cuts what is left when it arrives to 3/4.
  const r = twoBuild(40_000);
  const barracks = r.buildingById.get(500);
  assert.equal(barracks.startT, 40_000);
  const helped = r.unitById.get(102).arrivalT();
  const end = helped + ((90_000 - helped) * 3) / 4;
  assert.ok(Math.abs(barracks.startT + barracks.buildTime - end) < 1);
  const first = r.unitById.get(101);
  assert.ok(Math.abs(first.activities.find((a) => a.kind === 'build').t1 - end) < 1);
  // Too late to help: nothing changes.
  const late = twoBuild(95_000).buildingById.get(500);
  assert.equal(late.startT + late.buildTime, 90_000);
});

test('stop halts a walking unit; follow and guard walk up to the target', () => {
  const r = replay([
    { t: 0, type: 'MOVE', player: 1, object_ids: [101], x: 12, y: 30 },
    { t: 5000, type: 'STOP', player: 1, object_ids: [101] },
  ]);
  const v = r.unitById.get(101);
  const at = v.positionAt(5000);
  const later = v.positionAt(60_000);
  assert.ok(at.y > 10 && at.y < 30, 'stopped half way');
  assert.deepEqual([later.x, later.y, later.moving], [at.x, at.y, false]);

  const g = replay([{ t: 0, type: 'GUARD', player: 1, object_ids: [101], target_id: 100 }]);
  const end = g.unitById.get(101).positionAt(60_000);
  assert.ok(Math.hypot(end.x - 10, end.y - 10) < 5, 'next to the town center');
});

test('a unit order without ids is for the units selected before, not a building just used', () => {
  const r = replay([
    { t: 0, type: 'MOVE', player: 1, object_ids: [101], x: 12, y: 15 },
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
    { t: 2000, type: 'GATHER_POINT', player: 1, object_ids: [], x: 14, y: 14 },
    { t: 3000, type: 'MOVE', player: 1, object_ids: [], x: 2, y: 10 },
  ]);
  assert.equal(r.unitById.get(101).path.at(-1).x1, 2);
  assert.deepEqual(r.rallyAt(r.buildingById.get(100), 2500), { x: 14, y: 14 });
});

test('SPECIAL ids stored one byte off are read back', () => {
  const r = replay([
    { t: 0, type: 'SPECIAL', player: 1, object_ids: [101 * 256], order_id: 8, x: -1, y: -1 },
    { t: 1000, type: 'MOVE', player: 1, object_ids: [], x: 2, y: 10 },
  ]);
  // 25856 is below 2^20: a real id, left alone.
  assert.equal(r.unitById.get(101).path.at(-1).x1, 12);
  const shifted = replay([
    { t: 0, type: 'SPECIAL', player: 1, object_ids: [(1 << 20) + 101 * 256], order_id: 8, x: -1, y: -1 },
  ]);
  assert.equal(shifted.data.timeline[0].object_ids[0], 4096 + 101);
});

test('researched upgrades change the units over time, and later ones come out upgraded', () => {
  const gameData = {
    units: { 83: { speed: 0.8, class: 4, train: [[109, 25]] }, 74: { speed: 0.9, class: 6, train: [[12, 21]] }, 75: { speed: 0.9, class: 6, train: [[12, 21]] } },
    buildings: {},
    techs: { 222: { at: [[12, 40]], up: [[74, 75]] }, 22: { at: [[109, 25]] } },
    names: { 75: 'Man-at-Arms' },
  };
  const r = new Replay({
    game: { duration_ms: 300_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }, { id: 200, player: 1, type_id: 12, x: 20, y: 10 }],
    timeline: [
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [200], unit_id: 74, amount: 1 }, // out at 21 s
      { t: 30_000, type: 'RESEARCH', player: 1, object_ids: [200], technology_id: 222 }, // done at 70 s
      { t: 31_000, type: 'RESEARCH', player: 1, object_ids: [200], technology_id: 222 }, // a second click: ignored
      { t: 40_000, type: 'DE_QUEUE', player: 1, object_ids: [200], unit_id: 74, amount: 1 }, // waits: out at 91 s
    ],
    chat: [],
    legend: {
      objects: { 109: { name: 'Town Center', category: 'building' }, 12: { name: 'Barracks', category: 'building' }, 74: { name: 'Militia', category: 'unit' } },
      technologies: { 222: 'Man-at-Arms' },
    },
  }, { gameData });
  const [first, second] = r.units.filter((u) => u.key);
  assert.equal(first.typeAt(60_000), 74);
  assert.equal(first.typeAt(70_000), 75);
  assert.equal(second.spawnT, 91_000);
  assert.equal(second.typeId, 75);
  assert.equal(r.objectName(75), 'Man-at-Arms');
  assert.equal(r.researches.length, 1);
  assert.equal(r.stateAt(80_000).units.find((u) => u.unit === first).typeId, 75);
});

test('builders of a town center start gathering what is next to it', () => {
  const r = replay([{ t: 0, type: 'BUILD', player: 1, building_id: 109, object_ids: [101], x: 14, y: 10 }], {
    initial_objects: [
      { id: 100, player: 1, type_id: 109, class_id: 80, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, class_id: 70, x: 12, y: 10 },
      { id: 900, player: 0, type_id: 66, class_id: 10, x: 18, y: 12 },
    ],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' },
        83: { name: 'Villager', category: 'unit' },
        66: { name: 'Gold Mine', category: 'gold' },
      },
    },
  });
  const v = r.unitById.get(101);
  const done = r.buildings.find((b) => b.id == null).buildTime;
  assert.equal(v.activityAt(done + 5_000), 'gold');
});

test('deleting a villager nobody had commanded takes it off the map', () => {
  const gameData = { units: { 83: { speed: 0.8, class: 4, train: [[109, 25]] } }, buildings: {} };
  const r = new Replay({
    game: { duration_ms: 300_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }, { id: 101, player: 1, type_id: 83, x: 12, y: 10 }],
    timeline: [
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 2 }, // out at 25 and 50 s
      { t: 55_000, type: 'MOVE', player: 1, object_ids: [5001], x: 5, y: 5 }, // the second one
      { t: 60_000, type: 'DELETE', player: 1, object_ids: [5000] }, // the first, never commanded
    ],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' } } },
  }, { gameData });
  const trained = r.units.find((u) => u.key && u.spawnT === 25_000);
  assert.equal(trained.id, 5000);
  assert.equal(trained.removedAt, 60_000);
  assert.ok(r.log.some((l) => l.kind === 'delete' && l.name === 'Villager'));
});

test('a builder who is done goes on to the nearest unfinished building of its player', () => {
  const r = replay([
    { t: 0, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 14, y: 10 },
    // Another house next to it, by a villager far away who then goes elsewhere.
    { t: 15_000, type: 'BUILD', player: 1, building_id: 70, object_ids: [102], x: 17, y: 10 },
    { t: 15_500, type: 'MOVE', player: 1, object_ids: [102], x: 2, y: 2 },
  ], {
    game: { duration_ms: 200_000, players: [{ number: 1, name: 'A', color_id: 1, team_id: 1, start: { x: 10, y: 10 } }] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, class_id: 80, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, class_id: 70, x: 12, y: 10 },
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 2, y: 18 },
    ],
  });
  const v = r.unitById.get(101);
  const [first, second] = r.buildings.filter((b) => b.typeId === 70);
  const done = first.startT + first.buildTime;
  assert.equal(v.activityAt(done + 3000), 'build');
  assert.ok(second.crew?.has(v));
});

test('units walk around water to the ford', () => {
  const size = 30;
  const terrain = new Array(size * size).fill(0);
  for (let y = 0; y < size; y++) if (y !== 25) terrain[y * size + 15] = 1;
  const r = replay([{ t: 0, type: 'MOVE', player: 1, object_ids: [101], x: 20, y: 10 }], {
    map: { size, terrain, elevation: [] },
    legend: {
      objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' } },
      terrain: { 0: { name: 'Grass', category: 'grass' }, 1: { name: 'Water, Shallow', category: 'water' } },
    },
  });
  const v = r.unitById.get(101);
  assert.ok(v.path.length > 2, 'more than one leg');
  for (let t = 0; t < 120_000; t += 250) {
    const at = v.positionAt(t);
    assert.notEqual(Math.floor(at.x) === 15 && Math.floor(at.y) !== 25, true, `in the water at ${t}`);
  }
  const end = v.positionAt(200_000);
  assert.ok(Math.hypot(end.x - 20, end.y - 10) < 0.01);
});

test('researches in progress and villagers by job, for the panels', () => {
  const r = replay([
    { t: 1000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 22 }, // Loom: 25 s by palette
    { t: 2000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 14, y: 10 },
  ]);
  assert.deepEqual(r.researchesAt(1, 500), []);
  const [loom] = r.researchesAt(1, 13_500);
  assert.equal(loom.name, 'Loom');
  assert.equal(loom.progress, 0.5);
  assert.deepEqual(r.researchesAt(1, 30_000), []);
  const jobs = r.villagerJobsAt(10_000).get(1);
  assert.equal(jobs.total, 1);
  assert.equal(jobs.build, 1);
  assert.equal(r.villagerJobsAt(500).get(1).idle, 1);
});

test('resources in stock come from the replay syncs, the last one at or before t', () => {
  const r = skirmish([]);
  assert.equal(r.resourcesAt(10_000), null, 'older replays lack them');
  r.data.resource_totals = [
    { t: 1000, players: { 1: 700, 3: 650 } },
    { t: 18_000, players: { 1: 520, 2: 100, 3: 610 } },
  ];
  assert.deepEqual([...r.resourcesAt(500)], [[1, null], [2, null], [3, null]]);
  assert.deepEqual([...r.resourcesAt(17_999)], [[1, 700], [2, 0], [3, 650]]);
  assert.deepEqual([...r.resourcesAt(60_000)], [[1, 520], [2, 100], [3, 610]]);
});

test('army by kind counts soldiers alive, not villagers or sheep', () => {
  const gameData = { units: { 74: { speed: 0.9, class: 6 }, 83: { speed: 0.8, class: 4 }, 594: { speed: 0.7, class: 58 } }, buildings: {} };
  const data = {
    game: { duration_ms: 60_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 101, player: 1, type_id: 83, x: 12, y: 10 },
      { id: 102, player: 1, type_id: 74, x: 12, y: 12 },
      { id: 103, player: 1, type_id: 74, x: 13, y: 12 },
      { id: 104, player: 1, type_id: 594, x: 14, y: 12 },
      { id: 105, player: 1, type_id: 70, x: 20, y: 20 },
    ],
    timeline: [],
    chat: [],
    legend: { objects: { 83: { name: 'Villager', category: 'unit' }, 74: { name: 'Militia', category: 'unit' }, 594: { name: 'Sheep', category: 'animal' }, 70: { name: 'House', category: 'building' } } },
  };
  const r = new Replay(data, { gameData });
  const army = r.armyAt(1000).get(1);
  assert.equal(army.total, 2);
  assert.equal(army.infantry, 2);
  const ov = r.overviewAt(1000).get(1);
  assert.deepEqual([ov.age, ov.villagers, ov.army, ov.buildings], [1, 1, 2, 1]);
});

function townCenter(timeline) {
  const gameData = { units: { 83: { speed: 0.8, class: 4, train: [[109, 25]], cost: [50, 0, 0, 0] } }, buildings: { 109: { size: 4, buildTime: 0 } }, techs: { 22: { at: [[109, 25]], cost: [0, 0, 50, 0] } } };
  return new Replay({
    game: { duration_ms: 600_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }],
    timeline,
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' } }, technologies: { 22: 'Loom' } },
  }, { gameData });
}

test('taking units out of the queue: they never come out and the queue moves up', () => {
  const r = townCenter([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 4 },
    // The second icon (the three waiting villagers), three clicks: all three go.
    { t: 20_000, type: 'SPECIAL', player: 1, object_ids: [100], order_id: 4, slot_id: 1, target_id: -1 },
    { t: 20_200, type: 'SPECIAL', player: 1, object_ids: [100], order_id: 4, slot_id: 1, target_id: -1 },
    { t: 20_400, type: 'SPECIAL', player: 1, object_ids: [100], order_id: 4, slot_id: 1, target_id: -1 },
    { t: 21_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 22 },
  ]);
  const trained = r.units.filter((u) => u.key);
  assert.equal(trained.length, 1);
  assert.equal(trained[0].spawnT, 26_000);
  const loom = r.researches.find((x) => x.techId === 22);
  assert.deepEqual([loom.t0, loom.t1], [26_000, 51_000], 'Loom waits only for the villager in production');
  assert.equal(r.log.filter((e) => e.kind === 'dequeue').length, 3);
});

test('with Shift, 5 of the same go at once', () => {
  const r = townCenter([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 8 },
    { t: 2000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 22 },
    { t: 10_000, type: 'SPECIAL', player: 1, object_ids: [100], order_id: 260, slot_id: 1, target_id: -1 },
    { t: 11_000, type: 'SPECIAL', player: 1, object_ids: [100], order_id: 260, slot_id: 1, target_id: -1 },
  ]);
  // 7 were waiting: 5, then the other 2, and not the research after them.
  assert.equal(r.units.filter((u) => u.key).length, 1);
  assert.equal(r.researches.length, 1);
});

test('with Shift, units that came out before the queue was emptied stay', () => {
  const r = townCenter([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 4 },
    { t: 80_000, type: 'SPECIAL', player: 1, object_ids: [100], order_id: 260, slot_id: 0, target_id: -1 },
  ]);
  assert.deepEqual(r.units.filter((u) => u.key).map((u) => u.spawnT), [26_000, 51_000, 76_000]);
  assert.equal(r.cancelled.length, 1);
});

test('with Shift on a queue the engine had already emptied, several were still waiting', () => {
  const r = townCenter([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 2 },
    { t: 60_000, type: 'SPECIAL', player: 1, object_ids: [100], order_id: 260, slot_id: 0, target_id: -1 },
  ]);
  assert.equal(r.units.filter((u) => u.key).length, 0);
});

test('taken out of a queue the engine had already emptied: it was still waiting in there', () => {
  const r = townCenter([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 2 },
    { t: 60_000, type: 'SPECIAL', player: 1, object_ids: [100], order_id: 4, slot_id: 0, target_id: -1 },
  ]);
  assert.equal(r.units.filter((u) => u.key).length, 1);
});

test('a production queue holds 15: clicks beyond it are refused', () => {
  const r = townCenter([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 10 },
    { t: 2000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 10 },
  ]);
  assert.equal(r.units.filter((u) => u.key).length, 15);
});

test('housed: a unit waits for population room and comes out when a house is done', () => {
  const gameData = {
    units: { 83: { speed: 0.8, class: 4, train: [[109, 25]] } },
    buildings: { 109: { size: 4, buildTime: 0 }, 70: { size: 2, buildTime: 25, pop: 5 } },
    techs: {},
  };
  const r = new Replay({
    game: { duration_ms: 400_000, population_limit: 200, players: [{ number: 1, name: 'A', civilization: 'Britons', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, x: 13, y: 10 },
      { id: 102, player: 1, type_id: 83, x: 13, y: 11 },
      { id: 103, player: 1, type_id: 83, x: 13, y: 12 },
    ],
    timeline: [
      { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 3 },
      // The house goes up from 100 s (its builder gets there at once) and is done at 125 s.
      { t: 100_000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 13, y: 10 },
      // The three new villagers (IDs the header never had) are sent somewhere later.
      { t: 300_000, type: 'MOVE', player: 1, object_ids: [200, 201, 202], x: 20, y: 20 },
    ],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' }, 70: { name: 'House', category: 'building' } } },
  }, { gameData });
  const trained = r.units.filter((u) => u.key).sort((a, b) => a.spawnT - b.spawnT);
  // The town center gives 5: two come out on time, the third waits for the house.
  assert.deepEqual(trained.map((u) => u.spawnT), [26_000, 51_000, 125_000]);
});

function miner(later = []) {
  const gameData = { units: { 83: { speed: 1, class: 4, train: [[109, 25]] } }, buildings: { 109: { size: 4, buildTime: 0 } }, techs: {} };
  return new Replay({
    game: { duration_ms: 600_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 60, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, x: 20, y: 10 },
      { id: 500, player: 0, type_id: 66, x: 20, y: 10 },
    ],
    timeline: [{ t: 1000, type: 'ORDER', player: 1, object_ids: [101], target_id: 500, x: 20, y: 10 }, ...later],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' }, 66: { name: 'Gold Mine', category: 'gold' } } },
  }, { gameData });
}

test('told to bring in what it carries, a gatherer goes then and comes back', () => {
  const at = (r, t) => r.stateAt(t).units.find((u) => u.unit.id === 101);
  assert.ok(!at(miner(), 6000).trip);
  const r = miner([{ t: 5000, type: 'SPECIAL', player: 1, object_ids: [101], order_id: 8, slot_id: 0, target_id: -1, x: -1, y: -1 }]);
  assert.ok(!at(r, 4900).trip);
  assert.ok(at(r, 6000).trip);
  assert.ok(at(r, 11_000).x < 15);
  assert.equal(at(r, 25_000).x, 20, 'back at the mine');
});

test('a trebuchet is unpacked while it attacks and packed to move', () => {
  const r = new Replay({
    game: { duration_ms: 300_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }, { number: 2, name: 'B', color_id: 1, team_id: 3, start: { x: 50, y: 50 } }] },
    map: { size: 60, terrain: [], elevation: [] },
    initial_objects: [{ id: 101, player: 1, type_id: 331, x: 20, y: 10 }, { id: 200, player: 2, type_id: 82, x: 40, y: 10 }],
    timeline: [
      { t: 10_000, type: 'ORDER', player: 1, object_ids: [101], target_id: 200, x: 40, y: 10 },
      { t: 100_000, type: 'MOVE', player: 1, object_ids: [101], x: 10, y: 10 },
    ],
    chat: [],
    legend: { objects: { 331: { name: 'Trebuchet', category: 'unit' }, 82: { name: 'Castle', category: 'building' } } },
  }, { gameData: { units: { 331: { speed: 0.8, class: 51, range: 16 } }, buildings: { 82: { size: 4, buildTime: 200 } } } });
  const look = (t) => r.stateAt(t).units.find((u) => u.unit.id === 101).typeId;
  assert.deepEqual([5000, 12_000, 90_000, 107_000, 200_000].map(look), [331, 331, 42, 331, 331]);
});

test('a gatherer walks its loads to the nearest drop site and back', () => {
  const r = miner();
  const seen = [];
  for (let t = 2000; t < 120_000; t += 1000) seen.push(r.stateAt(t).units.find((u) => u.unit.id === 101));
  const walking = seen.filter((u) => u.trip);
  assert.ok(walking.length > 10, 'some of the time it is on its way');
  assert.ok(seen.some((u) => !u.trip && u.x === 20), 'and some of the time at the mine');
  assert.ok(Math.min(...walking.map((u) => u.x)) < 13.5, 'it gets to the town center edge');
  // Loaded on the way to the town center (west), empty-handed back.
  assert.ok(walking.some((u) => u.loaded) && walking.some((u) => !u.loaded));
  assert.ok(walking.every((u) => u.loaded === u.dir.dx < 0));
  assert.equal(r.unitById.get(101).positionAt(60_000).x, 20, 'its own position stays at the mine');
});

test('an id only moved at first but later attack-moved binds to a soldier', () => {
  const r = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
    { t: 60_000, type: 'DE_QUEUE', player: 1, object_ids: [500], amount: 1, unit_id: 74 },
    { t: 150_000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
    { t: 200_000, type: 'MOVE', player: 1, object_ids: [301], x: 40, y: 40 },
    { t: 210_000, type: 'DE_ATTACK_MOVE', player: 1, object_ids: [301], x: 60, y: 60 },
  ]);
  assert.equal(r.unitById.get(301)?.typeId, 74);
});

test('a castle told to shoot at a wall brings it down, and arrows fly', () => {
  const objects = [
    { id: 110, player: 1, type_id: 82, x: 70, y: 70 },
    { id: 203, player: 2, type_id: 72, x: 76, y: 70 },
  ];
  const r = battle([
    { t: 300_000, type: 'ORDER', player: 1, object_ids: [110], target_id: 203, x: 76, y: 70 },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ], { objects });
  const wall = r.buildingById.get(203);
  assert.equal(wall.removedAt, 325_000);
  const shots = [];
  for (let t = 301_000; t < 303_000; t += 100) shots.push(...r.shotsAt(r.stateAt(t)));
  assert.ok(shots.length > 0);
  assert.ok(shots.every((s) => s.player === 1 && s.x1 === 76 && s.p >= 0 && s.p < 1));
  assert.equal(r.shotsAt(r.stateAt(400_000)).length, 0, 'the wall is gone');
});

test('a castle shoots at enemies in range on its own, not at friends', () => {
  const objects = [{ id: 110, player: 1, type_id: 82, x: 70, y: 70 }];
  const volley = (r) => {
    const shots = [];
    for (let t = 400_000; t < 402_000; t += 100) shots.push(...r.shotsAt(r.stateAt(t)));
    return shots;
  };
  const enemy = battle([{ t: 300_000, type: 'MOVE', player: 2, object_ids: [201], x: 74, y: 74 }], { objects });
  assert.ok(volley(enemy).length > 0);
  const own = battle([{ t: 300_000, type: 'MOVE', player: 1, object_ids: [101], x: 74, y: 74 }], { objects });
  assert.equal(volley(own).length, 0);
});

test('spruce forests from replays parsed before November 2026 are trees', () => {
  const r = replay([], {
    map: { size: 2, terrain: [-125, 0, 0, 0], elevation: [0, 0, 0, 0] },
    initial_objects: [{ id: 300, player: 0, type_id: 2731, class_id: 10, x: 0.5, y: 0.5 }],
    legend: {
      objects: { 2731: { name: null, category: 'decoration' } },
      terrain: { '-125': { name: null, category: 'grass' }, 0: { name: 'Grass', category: 'grass' } },
    },
  });
  assert.equal(r.data.map.terrain[0], 131);
  assert.deepEqual(r.legend.terrain[131], { name: 'Forest, Spruce', category: 'forest' });
  assert.equal(r.resources.find((x) => x.id === 300)?.category, 'tree');
});

// A militia of player 1 at (50, 50) and B's villager walking up to (53, 50).
function standoff(extra = [], { objects = [] } = {}) {
  return battle([
    { t: 1000, type: 'MOVE', player: 2, object_ids: [201], x: 53, y: 50 },
    ...extra,
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }, ...objects] });
}

test('soldiers take on enemies in sight on their own, and the fight is no death', () => {
  const r = standoff();
  const militia = r.unitById.get(150);
  const at = militia.positionAt(120_000);
  assert.ok(Math.hypot(at.x - 53, at.y - 50) < 1.5, JSON.stringify(at));
  assert.equal(militia.activityAt(120_000), 'attack');
  assert.equal(militia.removedAt, Infinity, 'fighting on its own says nothing about how it ended');
});

test('stances: no attack and stand ground keep the soldier where it is', () => {
  for (const stance of [2, 3]) {
    const r = standoff([{ t: 500, type: 'STANCE', player: 1, stance_id: stance, object_ids: [150] }]);
    const at = r.unitById.get(150).positionAt(120_000);
    assert.deepEqual([at.x, at.y], [50, 50], `stance ${stance}`);
  }
});

test('a soldier on a plain move walks past enemies; on attack-move it fights them', () => {
  // B's villager waits at (60, 50), on the way to (70, 50).
  const walk = (type) => battle([
    { t: 1000, type: 'MOVE', player: 2, object_ids: [201], x: 60, y: 50 },
    { t: 100_000, type, player: 1, object_ids: [150], x: 70, y: 50 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }] });
  assert.equal(walk('MOVE').unitById.get(150).positionAt(200_000).x, 70);
  const swept = walk('DE_ATTACK_MOVE').unitById.get(150).positionAt(200_000);
  assert.ok(Math.abs(swept.x - 60) < 1.5, JSON.stringify(swept));
});

test('a patrol goes back and forth until the next order', () => {
  const r = battle([
    { t: 1000, type: 'PATROL', player: 1, object_ids: [150], x: 60, y: 50 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }] });
  const u = r.unitById.get(150);
  const xs = Array.from({ length: 12 }, (_, i) => u.positionAt(5000 + i * 5000).x);
  assert.ok(Math.max(...xs) > 59 && xs.slice(4).some((x) => x < 52), xs.join(' '));
});

test('a unit only ever given stances and plain moves with soldiers is a soldier; trade carts trade', () => {
  const gameData = {
    units: {
      83: { speed: 0.8, class: 4, train: [[109, 25]] },
      74: { speed: 0.96, class: 6, train: [[12, 21]] },
      128: { speed: 1.25, class: 19, train: [[84, 51]] },
    },
    buildings: {},
  };
  const r = new Replay({
    game: { duration_ms: 300_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 110, player: 1, type_id: 12, x: 14, y: 10 },
      { id: 120, player: 1, type_id: 84, x: 20, y: 20 },
    ],
    timeline: [
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [120], unit_id: 128, amount: 1 },
      { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [110], unit_id: 74, amount: 1 },
      { t: 100_000, type: 'MOVE', player: 1, object_ids: [5001], x: 30, y: 30 },
      { t: 100_000, type: 'STANCE', player: 1, stance_id: 1, object_ids: [5001] },
      { t: 100_000, type: 'ORDER', player: 1, object_ids: [5002], target_id: 120, x: 20, y: 20 },
    ],
    chat: [],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' }, 12: { name: 'Barracks', category: 'building' },
        84: { name: 'Market', category: 'building' }, 128: { name: 'Trade Cart', category: 'unit' },
        74: { name: 'Militia', category: 'unit' },
      },
    },
  }, { gameData });
  assert.equal(r.unitById.get(5001)?.typeId, 74);
  assert.equal(r.unitById.get(5002)?.typeId, 128);
});

// Militia (4 melee, 50 hp) and villagers (25 hp, no melee armour): the game's numbers.
const COMBAT = {
  units: {
    83: { speed: 0.8, class: 4, train: [[109, 25]], hp: 25, arm: [[4, 0], [3, 0]], atk: [[4, 3]], reload: 2 },
    74: { speed: 0.96, class: 6, train: [[12, 21]], hp: 50, arm: [[4, 0], [3, 1]], atk: [[4, 4]], reload: 2 },
  },
  techs: { 67: { at: [[103, 50]], fx: [[4, -1, 6, 9, 1025]] } }, // Forging: infantry +1 melee
};

test('a soldier kills an enemy villager it fights, by hit points', () => {
  const r = battle([
    { t: 1000, type: 'MOVE', player: 2, object_ids: [201], x: 52, y: 50 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }], combat: COMBAT });
  const villager = r.unitById.get(201);
  // 25 hp at 4 a hit every 2 s: dead some 13 s after the militia reaches it.
  assert.ok(villager.removedAt < 150_000 && villager.killed, String(villager.removedAt));
  assert.equal(r.unitById.get(150).removedAt, Infinity);
});

test('a Shift order after an attack on a unit waits until that one falls', () => {
  const r = battle([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 250, x: 53, y: 50 },
    { t: 2000, type: 'MOVE', player: 1, object_ids: [150], x: 30, y: 50, queued: true },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects: [
    { id: 150, player: 1, type_id: 74, x: 50, y: 50 },
    { id: 250, player: 2, type_id: 83, x: 53, y: 50 },
  ], combat: COMBAT });
  const target = r.unitById.get(250);
  const militia = r.unitById.get(150);
  assert.ok(target.removedAt < 60_000, String(target.removedAt));
  // Still at it a moment before it falls, then off to where it was queued.
  const before = militia.positionAt(target.removedAt - 1000);
  assert.ok(before.x > 50, JSON.stringify(before));
  const after = militia.positionAt(300_000);
  assert.ok(Math.hypot(after.x - 30, after.y - 50) < 1.5, JSON.stringify(after));
});

test('a villager\'s Shift move after an attack goes on once the attack runs out', () => {
  const r = battle([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [101], target_id: 250, x: 60, y: 10 },
    { t: 2000, type: 'MOVE', player: 1, object_ids: [101], x: 12, y: 30, queued: true },
  ], { objects: [{ id: 250, player: 2, type_id: 74, x: 60, y: 10 }], combat: COMBAT });
  const at = r.unitById.get(101).positionAt(400_000);
  assert.ok(Math.hypot(at.x - 12, at.y - 30) < 1.5, JSON.stringify(at));
});

test('a soldier whose target falls goes on to the next enemy around', () => {
  const r = battle([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 250, x: 53, y: 50 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects: [
    { id: 150, player: 1, type_id: 74, x: 50, y: 50 },
    { id: 250, player: 2, type_id: 83, x: 53, y: 50 },
    { id: 251, player: 2, type_id: 83, x: 55, y: 52 },
  ], combat: COMBAT });
  const first = r.unitById.get(250);
  const second = r.unitById.get(251);
  assert.ok(first.killed && second.killed);
  // 25 hp take it 14 s; no 25 s wait in between.
  assert.ok(second.removedAt - first.removedAt < 20_000, `${first.removedAt} ${second.removedAt}`);
});

test('an order on an enemy with no known ID is an attack on what is there, not a walk past it', () => {
  const r = battle([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 9999, x: 70, y: 50 },
    { t: 700_000, type: 'MOVE', player: 2, object_ids: [9999], x: 80, y: 85 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
  ], { objects: [
    { id: 150, player: 1, type_id: 74, x: 50, y: 50 },
    { id: 250, player: 2, type_id: 83, x: 60, y: 50 },
  ], combat: COMBAT });
  assert.ok(r.unitById.get(250).killed, 'met on the way');
});

test('units fall when the game counted losses, and no more of them', () => {
  const objects = [
    { id: 150, player: 1, type_id: 74, x: 50, y: 50 },
    { id: 250, player: 2, type_id: 83, x: 52, y: 50 },
    { id: 251, player: 2, type_id: 83, x: 52, y: 51 },
  ];
  // Player 2 loses one unit at 410 s.
  const totals = [];
  for (let s = 20; s <= 920; s += 20) {
    const held = s >= 410 ? Math.max(0, 300 - (s - 410)) : 0;
    totals.push({ t: s * 1000, players: { 1: { held: 0, count: 50 }, 2: { held, count: 50 } } });
  }
  const r = battle([
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects, combat: COMBAT, totals });
  const fallen = [250, 251].map((id) => r.unitById.get(id)).filter((u) => u.removedAt < Infinity);
  assert.equal(fallen.length, 1);
  assert.ok(fallen[0].removedAt >= 400_000 && fallen[0].removedAt <= 422_000, String(fallen[0].removedAt));
});

test('buildings over what the game counted are gone, the nearest to the enemy first', () => {
  const houses = Array.from({ length: 20 }, (_, i) => ({ id: 300 + i, player: 2, type_id: 70, x: 60 + i, y: 60 + (i % 2) * 3 }));
  const totals = [20, 40, 60].map((s) => ({ t: s * 1000, players: { 1: { held: 0, count: 50 }, 2: { held: 0, count: s < 60 ? 50 : 10 } } }));
  const r = battle([], { objects: [{ id: 150, player: 1, type_id: 74, x: 55, y: 60 }, ...houses], combat: COMBAT, totals });
  const gone = houses.filter((h) => r.buildingById.get(h.id).removedAt < Infinity).map((h) => h.id);
  // 21 houses, a villager and a town center (5) against 10, with 8 of slack.
  assert.deepEqual(gone, Array.from({ length: 9 }, (_, i) => 300 + i));
  assert.ok(gone.every((id) => r.buildingById.get(id).removedAt > 40_000 && r.buildingById.get(id).razedBy === 1));
});

test('a finished town center named later by its second ID is not taken as gone', () => {
  const totals = [20, 300, 320].map((s) => ({ t: s * 1000, players: { 1: { held: 0, count: 50 }, 2: { held: 0, count: s < 320 ? 50 : 1 } } }));
  const r = battle([
    { t: 1000, type: 'BUILD', player: 2, building_id: 621, object_ids: [201], x: 60, y: 60 },
    { t: 2000, type: 'ORDER', player: 2, object_ids: [201], target_id: 600, x: 60, y: 60 },
    { t: 500_000, type: 'DE_QUEUE', player: 2, object_ids: [700], amount: 1, unit_id: 83 },
  ], { objects: [
    { id: 150, player: 1, type_id: 74, x: 55, y: 60 },
    ...Array.from({ length: 12 }, (_, i) => ({ id: 300 + i, player: 2, type_id: 70, x: 70 + i, y: 70 })),
  ], combat: COMBAT, totals });
  assert.equal(r.buildingById.get(700), r.buildingById.get(600));
  assert.equal(r.buildingById.get(600).removedAt, Infinity);
});

test('ships are not in the count of losses: one left attacking still falls', () => {
  const totals = [];
  for (let s = 20; s <= 900; s += 20) totals.push({ t: s * 1000, players: { 1: { held: 0, count: 50 }, 2: { held: 0, count: 50 } } });
  const r = battle([
    { t: 100_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 250, x: 54, y: 50 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], {
    objects: [{ id: 150, player: 1, type_id: 21, x: 50, y: 50 }, { id: 250, player: 2, type_id: 21, x: 54, y: 50 }],
    combat: { ...COMBAT, units: { ...COMBAT.units, 21: { speed: 1.4, class: 22, train: [], hp: 120, range: 5 } } },
    totals,
  });
  const ship = r.unitById.get(150);
  assert.ok(ship.fell && ship.removedAt < 200_000, String(ship.removedAt));
});

test('a unit with a long range is seen shooting from there', () => {
  const r = battle([
    { t: 100_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 250, x: 60, y: 50 },
    { t: 300_000, type: 'MOVE', player: 2, object_ids: [250], x: 60, y: 50 },
  ], {
    objects: [{ id: 150, player: 1, type_id: 5, x: 50, y: 50 }, { id: 250, player: 2, type_id: 83, x: 60, y: 50 }],
    combat: { ...COMBAT, units: { ...COMBAT.units, 5: { speed: 1, class: 44, los: 12, train: [], hp: 40, arm: [[4, 0]], atk: [[4, 1]], reload: 3, range: 9 } } },
  });
  let shots = 0;
  for (let t = 105_000; t < 109_000; t += 50) shots += r.shotsAt(r.stateAt(t)).length;
  assert.ok(shots > 0);
});

test('a trebuchet unpacks and packs when told to', () => {
  const r = battle([
    { t: 10_000, type: 'SPECIAL', player: 1, order_id: 2, object_ids: [150], target_id: -1, x: -1, y: -1 },
    { t: 30_000, type: 'SPECIAL', player: 1, order_id: 1, object_ids: [150], target_id: -1, x: -1, y: -1 },
    { t: 50_000, type: 'SPECIAL', player: 1, order_id: 2, object_ids: [150], target_id: -1, x: -1, y: -1 },
    { t: 60_000, type: 'MOVE', player: 1, object_ids: [150], x: 60, y: 50 },
  ], {
    objects: [{ id: 150, player: 1, type_id: 331, x: 50, y: 50 }],
    combat: { ...COMBAT, units: { ...COMBAT.units, 331: { speed: 0.8, class: 51, los: 19, train: [], hp: 150, range: 16 } } },
  });
  const shown = (t) => r.stateAt(t).units.find((s) => s.unit.id === 150)?.typeId;
  assert.equal(shown(5_000), 331, 'packed at first');
  assert.equal(shown(20_000), 42, 'unpacked');
  assert.equal(shown(40_000), 331, 'packed again');
  assert.equal(shown(57_000), 42);
  assert.equal(shown(75_000), 331, 'walking: packed');
});

const TREBUCHETS = {
  331: { speed: 0.8, class: 51, los: 19, train: [[82, 50]], hp: 150, range: 16 },
  42: { speed: 0, class: 54, los: 19, train: [], hp: 150, atk: [[3, 200]], reload: 10, range: 16 },
};

test('a trained trebuchet told to unpack first is seen unpacked', () => {
  const r = battle([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [110], amount: 1, unit_id: 331 },
    { t: 100_000, type: 'SPECIAL', player: 1, order_id: 2, object_ids: [500], target_id: -1, x: -1, y: -1 },
    { t: 200_000, type: 'MOVE', player: 1, object_ids: [500], x: 60, y: 60 },
  ], {
    objects: [{ id: 110, player: 1, type_id: 82, x: 40, y: 40 }],
    combat: { ...COMBAT, units: { ...COMBAT.units, ...TREBUCHETS } },
  });
  const treb = r.unitById.get(500);
  assert.ok(treb, 'bound');
  assert.equal(r.stateAt(150_000).units.find((s) => s.unit === treb)?.typeId, 42);
});

test('a trebuchet boulder flies all the way, and packing stops the shots', () => {
  const shoot = (extra = []) => battle([
    { t: 100_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 202, x: 80, y: 80 },
    ...extra,
  ], {
    objects: [{ id: 150, player: 1, type_id: 331, x: 69, y: 69 }],
    combat: { ...COMBAT, units: { ...COMBAT.units, ...TREBUCHETS } },
  });
  const shots = (r, from, to) => {
    const list = [];
    for (let t = from; t < to; t += 100) list.push(...r.shotsAt(r.stateAt(t)));
    return list;
  };
  const r = shoot();
  const flying = shots(r, 120_000, 130_000);
  assert.ok(flying.length > 0 && flying.every((s) => s.kind === 'boulder'));
  assert.ok(flying.some((s) => s.p > 0.9), 'lands before it vanishes');
  const impacts = [];
  for (let t = 120_000; t < 130_000; t += 100) impacts.push(...r.volleysAt(r.stateAt(t)).impacts);
  assert.ok(impacts.length > 0 && impacts.every((i) => i.big && i.p < 1), 'dust where it lands');
  // Shot from where the renderer shows it, not from where the engine has it.
  const at = Array.from({ length: 100 }, (_, i) => r.stateAt(120_000 + i * 100)).find((s) => r.shotsAt(s).length);
  const [plain] = r.shotsAt(at);
  const [moved] = r.shotsAt({ ...at, apart: new Map([[r.unitById.get(150), { x: 1, y: 0 }]]) });
  assert.equal(moved.x0, plain.x0 + 1);
  const packed = shoot([{ t: 140_000, type: 'SPECIAL', player: 1, order_id: 1, object_ids: [150], target_id: -1, x: -1, y: -1 }]);
  assert.equal(shots(packed, 150_000, 160_000).length, 0, 'packed: no more shots');
  assert.equal(packed.stateAt(150_000).units.find((s) => s.unit.id === 150)?.typeId, 331);
});

test('with the game\'s numbers a shot flies at its speed, leaves when it says and smokes where it lands', () => {
  const shot = { g: 'p_mangonel_x1', v: 2.5, arc: 0.4, z: 2, lead: 900, hit: 'smoke_hit' };
  const mangonel = (extra) => battle([
    { t: 100_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 250, x: 55, y: 50 },
  ], {
    objects: [{ id: 150, player: 1, type_id: 280, x: 50, y: 50 }, { id: 250, player: 2, type_id: 70, x: 55, y: 50 }],
    combat: { ...COMBAT, units: { ...COMBAT.units, 280: { speed: 0.6, class: 13, los: 2, train: [], hp: 50, atk: [[3, 1]], reload: 6, range: 7, ...extra } } },
  });
  const r = mangonel({ shot });
  const unit = r.unitById.get(150);
  const seen = [];
  const hits = [];
  for (let t = 106_000; t < 124_000; t += 50) {
    const { shots, impacts } = r.volleysAt(r.stateAt(t));
    if (shots.length && !seen.at(-1)?.flying) seen.push({ t, flying: true, ms: r.swingAt(unit, t).ms, ...shots[0] });
    else if (!shots.length && seen.at(-1)?.flying) Object.assign(seen.at(-1), { flying: false, until: t });
    hits.push(...impacts);
  }
  assert.ok(seen.length >= 2);
  const [first] = seen.slice(1);
  assert.equal(first.shot, shot);
  assert.ok(first.ms >= 900 && first.ms < 1000, `it leaves at its moment of the blow: ${first.ms}`);
  assert.ok(first.z0 > 0.5, 'from its height');
  const flight = (Math.hypot(first.x1 - first.x0, first.y1 - first.y0) / 2.5) * 1000;
  assert.ok(Math.abs(first.until - first.t - flight) <= 100, `${first.until - first.t} of ${flight}`);
  assert.ok(hits.length > 0 && hits.every((i) => i.hit === 'smoke_hit' && i.ms < HIT_MS));
  assert.ok(hits.some((i) => i.ms > IMPACT_MS), 'the smoke outlasts our own dust');
});

test('what flies depends on who shoots: bullets, stones, and nothing from a ram', () => {
  // At a house, which stands through it all; short sight, so they only fight what they are told to.
  const target = { id: 250, player: 2, type_id: 70, x: 55, y: 50 };
  const shotsOf = (unit, typeId) => {
    const r = battle([
      { t: 100_000, type: 'ORDER', player: 1, object_ids: [150], target_id: target.id, x: target.x, y: target.y },
    ], {
      objects: [{ id: 150, player: 1, type_id: typeId, x: 50, y: 50 }, target],
      combat: { ...COMBAT, units: { ...COMBAT.units, [typeId]: unit } },
    });
    const shots = [];
    for (let t = 105_000; t < 109_000; t += 50) shots.push(...r.shotsAt(r.stateAt(t)));
    return shots;
  };
  const gun = shotsOf({ speed: 1, class: 44, los: 2, train: [], hp: 40, atk: [[3, 1]], reload: 3, range: 7 }, 5);
  assert.ok(gun.length > 0 && gun.every((s) => s.kind === 'bullet'));
  const mangonel = shotsOf({ speed: 0.6, class: 13, los: 2, train: [], hp: 50, atk: [[3, 1]], reload: 6, range: 7 }, 280);
  assert.ok(mangonel.length > 0 && mangonel.every((s) => s.kind === 'stone'));
  const ram = shotsOf({ speed: 0.5, class: 13, los: 2, train: [], hp: 175, atk: [[4, 2]], reload: 5, range: 0 }, 35);
  assert.equal(ram.length, 0, 'a ram hits, it throws nothing');
});

test('a unit an order names later is still alive then, whatever the fight says', () => {
  const r = battle([
    { t: 1000, type: 'MOVE', player: 2, object_ids: [201], x: 52, y: 50 },
    { t: 300_000, type: 'MOVE', player: 2, object_ids: [201], x: 88, y: 90 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }], combat: COMBAT });
  assert.ok(r.unitById.get(201).removedAt > 300_000);
});

test('one that can\'t fall yet is left for another enemy near', () => {
  const r = battle([
    { t: 1000, type: 'MOVE', player: 2, object_ids: [201], x: 52, y: 50 },
    { t: 300_000, type: 'MOVE', player: 2, object_ids: [201], x: 88, y: 90 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }, { id: 203, player: 2, type_id: 83, x: 54, y: 52 }], combat: COMBAT });
  assert.ok(r.unitById.get(201).removedAt > 300_000);
  assert.ok(r.unitById.get(203).removedAt < 300_000, 'the soldier went on to the other villager');
});

test('health bars: what a fight takes, down to a fifth while an order names it later (not an empty bar)', () => {
  const r = battle([
    { t: 1000, type: 'MOVE', player: 2, object_ids: [201], x: 52, y: 50 },
    { t: 300_000, type: 'MOVE', player: 2, object_ids: [201], x: 88, y: 90 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }], combat: COMBAT });
  const villager = r.unitById.get(201);
  assert.equal(r.healthAt(villager, 0), 1);
  const health = r.stateAt(250_000).units.find((u) => u.unit === villager).health;
  assert.ok(Math.abs(health - 0.2) < 1e-9, String(health)); // held at a fifth: it gets away
  assert.ok(villager.spared > 0 && villager.spared <= 300_000);
  // The damage only grows: earlier on it had more.
  const times = villager.damage.filter((_, i) => i % 2 === 0);
  assert.ok(times.length > 1 && r.healthAt(villager, times[0]) > health);
  assert.equal(r.healthAt(r.unitById.get(150), 250_000), 1);
  assert.equal(r.healthAt({ player: 0, typeId: 74 }, 0), null);
});

// A ram hits player 2's house from 12 s until it is sent away at 20 s: 225 of 550.
const SIEGED = {
  units: { ...COMBAT.units, 35: { speed: 0.5, class: 13, train: [], hp: 175, arm: [[4, 0]], atk: [[4, 2], [11, 125]], reload: 5, range: 0 } },
  buildings: { 70: { size: 2, buildTime: 25, class: 3, hp: 550, arm: [[4, 7], [11, 0]] } },
};
const siege = (orders) => battle([
  { t: 10_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 202, x: 80, y: 80 },
  { t: 20_000, type: 'MOVE', player: 1, object_ids: [150], x: 40, y: 40 },
  ...orders,
  { t: 800_000, type: 'MOVE', player: 2, object_ids: [201], x: 88, y: 90 },
], { objects: [{ id: 150, player: 1, type_id: 35, x: 76, y: 80 }], combat: SIEGED });

test('villagers repair a damaged building, and stop when it is whole', () => {
  const left = siege([]);
  const damaged = left.healthAt(left.buildingById.get(202), 700_000);
  assert.ok(damaged > 0.4 && damaged < 0.8, String(damaged));

  for (const order of [
    { t: 200_000, type: 'ORDER', player: 2, object_ids: [201], target_id: 202, x: 80, y: 80 },
    { t: 200_000, type: 'REPAIR', player: 2, object_ids: [201], target_id: 202 },
  ]) {
    const r = siege([order]);
    const house = r.buildingById.get(202);
    const villager = r.unitById.get(201);
    assert.equal(r.healthAt(house, 199_000), damaged, order.type);
    assert.equal(r.healthAt(house, 260_000), 1, order.type);
    assert.equal(villager.activityAt(205_000), 'build', order.type);
    assert.equal(villager.activityAt(260_000), null, order.type);
  }
  // Called away before it gets there: nothing repaired.
  const away = siege([
    { t: 200_000, type: 'REPAIR', player: 2, object_ids: [201], target_id: 202 },
    { t: 202_000, type: 'MOVE', player: 2, object_ids: [201], x: 95, y: 95 },
  ]);
  assert.equal(away.healthAt(away.buildingById.get(202), 700_000), damaged);
  // Stopped at the very same moment, or its player gone: the same.
  for (const end of [
    { t: 200_000, type: 'STOP', player: 2, object_ids: [201] },
    { t: 201_000, type: 'RESIGN', player: 2, object_ids: [] },
  ]) {
    const r = siege([{ t: 200_000, type: 'REPAIR', player: 2, object_ids: [201], target_id: 202 }, end]);
    assert.equal(r.healthAt(r.buildingById.get(202), 700_000), damaged, end.type);
  }
});

test('a repair order says an unknown ID is a villager', () => {
  const trained = (orders) => battle([
    { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 1 },
    { t: 60_000, type: 'DE_QUEUE', player: 1, object_ids: [120], unit_id: 74, amount: 1 },
    { t: 100_000, type: 'MOVE', player: 1, object_ids: [5000], x: 20, y: 20 },
    ...orders,
  ], { objects: [{ id: 120, player: 1, type_id: 12, x: 20, y: 10 }] });
  const r = trained([{ t: 110_000, type: 'REPAIR', player: 1, object_ids: [5000], target_id: 120 }]);
  assert.equal(r.unitById.get(5000).typeId, 83);
});

// Player 2's villager is hit by a militia until the militia is sent away, with some hit points left.
const hurt = (orders, { objects = [], combat = COMBAT } = {}) => battle([
  { t: 2000, type: 'ORDER', player: 1, object_ids: [150], target_id: 201, x: 88, y: 90 },
  { t: 8000, type: 'MOVE', player: 1, object_ids: [150], x: 60, y: 60 },
  ...orders,
  { t: 800_000, type: 'MOVE', player: 2, object_ids: [201], x: 88, y: 90 },
], { objects: [{ id: 150, player: 1, type_id: 74, x: 87, y: 90 }, ...objects], combat });

test('units heal inside a building, next to a monk, or on their own, by the rates of the game data', () => {
  const at = (r, t) => r.healthAt(r.unitById.get(201), t);
  const alone = hurt([]);
  const wounded = at(alone, 100_000);
  assert.ok(wounded < 1, String(wounded));
  assert.equal(at(alone, 700_000), wounded, 'nothing heals it');

  const tc = { 109: { size: 4, buildTime: 150, class: 3, hp: 2400, arm: [[4, 3]], heal: 0.1 } };
  const inside = hurt([{ t: 100_000, type: 'SPECIAL', order_id: 5, player: 2, object_ids: [201], target_id: 200 }], { combat: { ...COMBAT, buildings: tc } });
  // 0.1 a second: about 3 hit points of its 25 in 30 s.
  const gained = (at(inside, 140_000) - at(inside, 110_000)) * 25;
  assert.ok(Math.abs(gained - 3) < 0.35 || at(inside, 140_000) === 1, String(gained));
  assert.equal(at(inside, 700_000), 1);

  const regen = { ...COMBAT, units: { ...COMBAT.units, 83: { ...COMBAT.units[83], regen: 5 } } };
  assert.equal(at(hurt([], { combat: regen }), 700_000), 1);

  const monks = { ...COMBAT, units: { ...COMBAT.units, 125: { speed: 0.7, class: 18, train: [], hp: 30, arm: [[4, 0]], heals: 2.5 } } };
  const monk = (player, x) => hurt([], { combat: monks, objects: [{ id: 160, player, type_id: 125, x, y: 91 }] });
  assert.equal(at(monk(2, 89), 100_000), 1, 'its own monk next to it');
  assert.equal(at(monk(2, 75), 100_000), wounded, 'too far');

  // One that sees it walks up to it, unless told to stand its ground.
  const seeing = { ...monks, units: { ...monks.units, 125: { ...monks.units[125], los: 11 } } };
  const walker = hurt([], { combat: seeing, objects: [{ id: 160, player: 2, type_id: 125, x: 80, y: 91 }] });
  assert.equal(at(walker, 300_000), 1, 'walked up and healed it');
  const standing = battle([
    { t: 1000, type: 'STANCE', player: 2, object_ids: [160], stance_id: 2 },
    { t: 2000, type: 'ORDER', player: 1, object_ids: [150], target_id: 201, x: 88, y: 90 },
    { t: 8000, type: 'MOVE', player: 1, object_ids: [150], x: 60, y: 60 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [201], x: 88, y: 90 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 87, y: 90 }, { id: 160, player: 2, type_id: 125, x: 80, y: 91 }], combat: seeing });
  assert.equal(at(standing, 300_000), wounded, 'stood its ground');
});

test('a soldier left out when its group is ordered again died in between', () => {
  const objects = [151, 152, 153, 154].map((id) => ({ id, player: 1, type_id: 74, x: 40 + id - 150, y: 40 }));
  const r = battle([
    { t: 100_000, type: 'MOVE', player: 1, object_ids: [151, 152, 153, 154], x: 60, y: 60 },
    { t: 120_000, type: 'MOVE', player: 1, object_ids: [151, 152, 153], x: 70, y: 60 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
  ], { objects });
  const gone = r.unitById.get(154);
  assert.ok(gone.removedAt > 100_000 && gone.removedAt <= 120_000, String(gone.removedAt));
  assert.equal(r.unitById.get(151).removedAt, Infinity);

  // Named again later: only left behind, not dead.
  const back = battle([
    { t: 100_000, type: 'MOVE', player: 1, object_ids: [151, 152, 153, 154], x: 60, y: 60 },
    { t: 120_000, type: 'MOVE', player: 1, object_ids: [151, 152, 153], x: 70, y: 60 },
    { t: 400_000, type: 'MOVE', player: 1, object_ids: [154], x: 70, y: 60 },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
  ], { objects });
  assert.ok(back.unitById.get(154).removedAt > 400_000);
});

test('upgrades and civilization bonuses change the numbers fights use', () => {
  const kill = (timeline, extra = {}) => {
    const r = battle([
      { t: 1000, type: 'MOVE', player: 2, object_ids: [201], x: 52, y: 50 },
      ...timeline,
      { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
      { t: 800_000, type: 'MOVE', player: 2, object_ids: [200], x: 90, y: 90 },
    ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }, { id: 160, player: 1, type_id: 103, x: 20, y: 20 }], combat: { ...COMBAT, ...extra } });
    return r.unitById.get(201).removedAt;
  };
  const plain = kill([]);
  const forged = kill([{ t: 500, type: 'RESEARCH', player: 1, object_ids: [160], technology_id: 67 }]);
  assert.ok(forged < plain, `${forged} < ${plain}`);
});

test('Wheelbarrow and Hand Cart make loads bigger and walks faster, from the game effects', () => {
  const gameData = {
    units: { 83: { speed: 1, class: 4, train: [[109, 25]] } },
    buildings: { 109: { size: 4, buildTime: 0, class: 3 } },
    techs: {
      213: { at: [[109, 75]], fx: [[5, -1, 4, 5, 1.1], [5, -1, 4, 14, 1.27]] },
      249: { at: [[109, 55]], fx: [[5, -1, 4, 14, 1.5], [5, -1, 4, 5, 1.1]] },
    },
    carry: { 83: 10, 122: 35 },
  };
  const r = new Replay({
    game: { duration_ms: 600_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 60, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, x: 20, y: 10 },
    ],
    timeline: [
      { t: 1000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 213 },
      { t: 2000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 249 },
    ],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' } } },
  }, { gameData });
  assert.equal(r.attributeAt(1, 83, 'carry', 0, { base: 10 }), 10);
  assert.equal(r.attributeAt(1, 83, 'carry', 80_000, { base: 10 }), 12.7, 'Wheelbarrow done at 76 s');
  assert.equal(r.attributeAt(1, 83, 'carry', 200_000, { base: 10 }).toFixed(2), '19.05', 'and Hand Cart after it in the queue');
  assert.equal(r.attributeAt(1, 83, 'carry', 200_000, { base: 35 }).toFixed(2), '66.68', 'hunters carry more');
  assert.equal(r.attributeAt(1, 83, 'speed', 200_000).toFixed(2), '1.21');
  assert.equal(r.attributeAt(2, 83, 'speed', 200_000), 1, 'only for the player who researched it');
  assert.equal(r.attributeAt(1, 999, 'los', 0), undefined, 'no data, no number');
});

test('units walk faster once their speed upgrade is done', () => {
  const gameData = {
    units: { 83: { speed: 1, class: 4, train: [[109, 25]] } },
    buildings: { 109: { size: 4, buildTime: 0, class: 3 } },
    techs: { 213: { at: [[109, 10]], fx: [[5, -1, 4, 5, 1.25]] } },
  };
  const r = new Replay({
    game: { duration_ms: 600_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 60, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, x: 20, y: 20 },
    ],
    timeline: [
      { t: 1000, type: 'MOVE', player: 1, object_ids: [101], x: 30, y: 20 },
      { t: 2000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 213 },
      { t: 30_000, type: 'MOVE', player: 1, object_ids: [101], x: 50, y: 20 },
    ],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' } } },
  }, { gameData });
  const u = r.unitById.get(101);
  assert.equal(u.positionAt(5000).x, 24, 'before: 1 tile per second');
  assert.equal(u.positionAt(34_000).x, 35, 'after: 1.25');
});

test('scores: military from what was brought down, technology from researches, economy from the totals', () => {
  const r = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
    { t: 60_000, type: 'DE_QUEUE', player: 1, object_ids: [500], amount: 3, unit_id: 74 },
    { t: 70_000, type: 'RESEARCH', player: 2, object_ids: [200], technology_id: 22 },
    { t: 200_000, type: 'ORDER', player: 1, object_ids: [301, 302, 303], target_id: 202, x: 80, y: 80 },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ], {
    combat: { techs: { 22: { at: [[109, 25]], cost: [50, 0, 0, 0] } } },
  });
  r.game.buildings[70].cost = [0, 25, 0, 0]; // read on the first scoresAt
  // The house (25 wood) falls at 225 s to player 1's assault.
  assert.equal(r.scoresAt(224_000).get(1).military, 0);
  assert.equal(r.scoresAt(226_000).get(1).military, 5);
  assert.equal(r.scoresAt(226_000).get(2).technology, 10, 'Loom: 50 / 5');
  assert.equal(r.scoresAt(226_000).get(2).economy, null, 'no totals in this replay');
  const s = r.scoresAt(226_000).get(1);
  assert.equal(s.total, s.military + s.technology + s.society);
});

test('a building told to be attacked falls when its hit points run out, not before an order names it', () => {
  const objects = [{ id: 150, player: 1, type_id: 35, x: 78.2, y: 80 }];
  const combat = {
    units: { 35: { speed: 0.5, class: 13, train: [], hp: 175, atk: [[4, 2], [11, 125]], reload: 5, range: 0 } },
    buildings: { 70: { size: 2, buildTime: 25, class: 3, hp: 550, arm: [[4, 7], [11, 0]] } },
  };
  const house = (timeline) => battle(timeline, { objects, combat });
  // A house: 550 hit points. The ram: 125 a hit every 5 s, 50 a 2 s combat step: 11 steps from 12 s.
  const r = house([
    { t: 10_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 202, x: 80, y: 80 },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ]);
  const b = r.buildingById.get(202);
  assert.ok(b.hp <= 0, 'brought down by its hit points');
  assert.ok(b.razed, 'razed');
  assert.equal(b.removedAt, 32_000);
  assert.equal(b.razedBy, 1);
  const named = house([
    { t: 10_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 202, x: 80, y: 80 },
    { t: 300_000, type: 'DE_QUEUE', player: 2, object_ids: [202], amount: 1, unit_id: 83 },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ]);
  assert.ok(named.buildingById.get(202).removedAt > 300_000, 'its owner used it later: still standing then');
});

test('a ram Shift-sent to a second house goes on to it once the first falls', () => {
  const objects = [
    { id: 150, player: 1, type_id: 35, x: 78.2, y: 80 },
    { id: 203, player: 2, type_id: 70, x: 70, y: 84 },
  ];
  const combat = {
    units: { 35: { speed: 0.5, class: 13, train: [], hp: 175, atk: [[4, 2], [11, 125]], reload: 5, range: 0 } },
    buildings: { 70: { size: 2, buildTime: 25, class: 3, hp: 550, arm: [[4, 7], [11, 0]] } },
  };
  const run = (queued) => battle([
    { t: 10_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 202, x: 80, y: 80 },
    { t: 11_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 203, x: 70, y: 84, ...(queued ? { queued: true } : {}) },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ], { objects, combat });
  const r = run(true);
  const first = r.buildingById.get(202);
  const second = r.buildingById.get(203);
  assert.equal(first.removedAt, 32_000); // as with a single order
  // 550 hit points take the ram 11 combat steps (22 s) once there.
  assert.ok(second.razed && second.removedAt > first.removedAt + 22_000, String(second.removedAt));
  // Without Shift the second order replaces the first: that house goes first.
  const plain = run(false);
  const x = (from) => from.unitById.get(150).positionAt(30_000).x;
  assert.ok(x(plain) < 73 && x(r) > 77, `${x(plain)} ${x(r)}`);
});

test('a Shift move is one more leg after the one ordered before', () => {
  const r = replay([
    { t: 1000, type: 'MOVE', player: 1, object_ids: [101], x: 12, y: 18 },
    { t: 1500, type: 'MOVE', player: 1, object_ids: [101], x: 18, y: 18, queued: true },
  ]);
  const v = r.unitById.get(101);
  const corner = (8 / v.speed) * 1000 + 1000; // 8 tiles to the first point
  const mid = v.positionAt(corner - 2000);
  assert.ok(Math.abs(mid.x - 12) < 0.01 && mid.y > 14, `${mid.x},${mid.y}`);
  const end = v.positionAt(60_000);
  assert.ok(Math.hypot(end.x - 18, end.y - 18) < 0.01, `${end.x},${end.y}`);
});

test('a castle told to shoot at a building takes its hit points until it falls, and a stop ends it', () => {
  const objects = [
    { id: 110, player: 1, type_id: 82, x: 70, y: 70 },
    { id: 203, player: 2, type_id: 70, x: 76, y: 74 },
  ];
  const combat = {
    buildings: {
      70: { size: 2, buildTime: 25, class: 3, hp: 550, arm: [[4, 7], [3, 7], [11, 0]] },
      82: { size: 4, buildTime: 200, class: 3, hp: 4800, arm: [[4, 8], [3, 11]], atk: [[3, 11]], reload: 2 },
    },
  };
  // 4 a hit (11 - 7), 3 arrows every 2 s: 12 a 2 s combat step, so 46 steps from 302 s.
  const r = battle([
    { t: 300_000, type: 'ORDER', player: 1, object_ids: [110], target_id: 203, x: 76, y: 74 },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ], { objects, combat });
  const house = r.buildingById.get(203);
  assert.ok(house.razed, 'razed');
  assert.equal(house.razedBy, 1);
  assert.equal(house.removedAt, 392_000);
  const during = [];
  for (let t = 360_000; t < 362_000; t += 100) during.push(...r.shotsAt(r.stateAt(t)));
  assert.ok(during.some((s) => s.x1 === 76 && s.y1 === 74), 'arrows still fly at it after 25 s');

  const stopped = battle([
    { t: 300_000, type: 'ORDER', player: 1, object_ids: [110], target_id: 203, x: 76, y: 74 },
    { t: 330_000, type: 'STOP', player: 1, object_ids: [110] },
    { t: 800_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ], { objects, combat });
  assert.ok(stopped.buildingById.get(203).removedAt > 800_000, 'told to stop: still standing');
});

test('APM now counts the actions of the last minute', () => {
  const r = battle([
    { t: 10_000, type: 'MOVE', player: 1, object_ids: [101], x: 20, y: 20 },
    { t: 50_000, type: 'MOVE', player: 1, object_ids: [101], x: 22, y: 20 },
    { t: 55_000, type: 'GAME', player: 1 },
    { t: 80_000, type: 'MOVE', player: 1, object_ids: [101], x: 24, y: 20 },
  ]);
  assert.equal(r.overviewAt(60_000).get(1).apm, 2);
  assert.equal(r.overviewAt(100_000).get(1).apm, 2, 'the one at 10 s is out, GAME is no action');
  assert.equal(r.overviewAt(100_000).get(2).apm, 0);
});

test('units garrisoned in a castle add arrows to its volleys', () => {
  const objects = [{ id: 110, player: 1, type_id: 82, x: 70, y: 70 }];
  const arrows = (r) => {
    let n = 0;
    for (let t = 400_000; t < 404_000; t += 50) n += r.shotsAt(r.stateAt(t)).length;
    return n;
  };
  const alone = battle([{ t: 300_000, type: 'MOVE', player: 2, object_ids: [201], x: 74, y: 74 }], { objects });
  const manned = battle([
    { t: 100_000, type: 'SPECIAL', player: 1, order_id: 5, object_ids: [101], target_id: 110 },
    { t: 300_000, type: 'MOVE', player: 2, object_ids: [201], x: 74, y: 74 },
  ], { objects });
  assert.ok(manned.unitById.get(101).hiddenAt(400_000), 'the villager is inside');
  assert.ok(arrows(manned) > arrows(alone), `${arrows(manned)} > ${arrows(alone)}`);
});

// A 40x40 field with a villager of player 1 and a soldier of player 2, both at
// the left, and `objects` in the middle; everyone is sent to the right.
function obstacles(objects, { timeline = [], map = {}, soldier = true } = {}) {
  const r = replay([
    ...timeline,
    { t: 20000, type: 'MOVE', player: 1, object_ids: [101], x: 30.5, y: 20.5 },
    { t: 20000, type: 'MOVE', player: 2, object_ids: [102], x: 30.5, y: 20.5 },
  ], {
    game: {
      duration_ms: 120000,
      players: [1, 2].map((number) => ({ number, name: `P${number}`, color_id: number, team_id: number + 1, start: { x: 5, y: 5 } })),
    },
    map: { size: 40, terrain: new Array(1600).fill(0), elevation: [], ...map },
    initial_objects: [
      { id: 101, player: 1, type_id: 83, class_id: 70, x: 10.5, y: 20.5 },
      ...(soldier ? [{ id: 102, player: 2, type_id: 83, class_id: 70, x: 10.5, y: 20.5 }] : []),
      ...objects,
    ],
    legend: {
      terrain: { 0: { name: 'Grass', category: 'grass' } },
      objects: {
        109: { name: 'Town Center', category: 'building' },
        83: { name: 'Villager', category: 'unit' },
        82: { name: 'Castle', category: 'building' },
        50: { name: 'Farm', category: 'building' },
        117: { name: 'Stone Wall', category: 'building' },
        487: { name: 'Gate', category: 'building' },
      },
      technologies: {},
    },
  });
  const tiles = (id) => {
    const out = new Set();
    for (let t = 20000; t < 120000; t += 50) {
      const p = r.unitById.get(id).positionAt(t);
      out.add(`${Math.floor(p.x)},${Math.floor(p.y)}`);
    }
    return out;
  };
  return { r, tiles };
}

test('units walk around buildings, over farms and under most of a town center', () => {
  const building = (type_id) => [{ id: 200, player: 1, type_id, class_id: 80, x: 20, y: 20 }];
  assert.ok(!obstacles(building(82)).tiles(101).has('20,20'));
  assert.ok(obstacles(building(50)).tiles(101).has('20,20'));
  // Its solid quarter is at +x, -y in the game's coordinates and -x, -y once turned.
  const solid = (map) => obstacles(building(109), { map }).r.nav.land;
  assert.equal(solid({}).isOpen(21, 19), false);
  assert.equal(solid({}).isOpen(19, 19), true);
  assert.equal(solid({ turned: true }).isOpen(19, 19), false);
  assert.equal(solid({ turned: true }).isOpen(21, 19), true);
});

test("a deleted building is no longer in the way, and gates open for their owner's side only", () => {
  const castle = [{ id: 200, player: 1, type_id: 82, class_id: 80, x: 20, y: 20 }];
  const timeline = [{ t: 10000, type: 'DELETE', player: 1, object_ids: [200] }];
  assert.ok(obstacles(castle, { timeline }).tiles(101).has('20,20'));

  // A wall of player 1 along y at x = 20, with a gate in the middle.
  const wall = [];
  for (let y = 12; y < 30; y++) if (y < 19 || y > 22) wall.push({ id: 300 + y, player: 1, type_id: 117, class_id: 80, x: 20.5, y: y + 0.5 });
  const gate = { id: 299, player: 1, type_id: 487, class_id: 80, x: 20.5, y: 21 };
  const { r } = obstacles([...wall, gate]);
  assert.equal(r.unitById.get(101).nav.isOpen(20.5, 12.5), false);
  assert.notEqual(r.unitById.get(101).nav, r.unitById.get(102).nav);
  assert.equal(r.unitById.get(101).nav.isOpen(20.5, 21.5), true);
  assert.equal(r.unitById.get(102).nav.isOpen(20.5, 21.5), false);
});

test('the buildings of the start are in the way from the first order', () => {
  const castle = [{ id: 200, player: 1, type_id: 82, class_id: 80, x: 20, y: 20 }];
  const { r } = obstacles(castle, { timeline: [{ t: 500, type: 'MOVE', player: 1, object_ids: [101], x: 30.5, y: 20.5 }] });
  assert.ok(r.unitById.get(101).path.filter((s) => s.t0 < 20000).length > 2, 'not straight through');
});

test("a side whose first unit comes out later finds its own gate open", () => {
  const objects = [
    { id: 299, player: 2, type_id: 487, class_id: 80, x: 20.5, y: 21 },
    { id: 201, player: 2, type_id: 109, class_id: 80, x: 30, y: 30 },
  ];
  const timeline = [{ t: 5000, type: 'DE_QUEUE', player: 2, object_ids: [201], amount: 1, unit_id: 83 }];
  const { r } = obstacles(objects, { timeline, soldier: false });
  const trained = r.units.find((u) => u.player === 2);
  assert.equal(trained.nav.isOpen(20.5, 21.5), true);
  assert.equal(r.unitById.get(101).nav.isOpen(20.5, 21.5), false);
});

test('garrisoning walks to the side of the building, not to its middle', () => {
  const r = replay([{ t: 0, type: 'SPECIAL', order_id: 5, player: 1, object_ids: [101], target_id: 100 }], {
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, class_id: 80, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, class_id: 70, x: 20, y: 10 },
    ],
  });
  const b = r.buildingById.get(100);
  assert.ok(Math.abs(r.unitById.get(101).path.at(-1).x1 - (10 + b.size / 2)) < 0.01);
});

// 40x40: land up to x = 12, a beach at 12, water up to 30 and another island from there.
function coast(timeline, { objects = [], duration = 300_000, gameData = true, lake = false, rival = false } = {}) {
  const size = 40;
  const terrain = Array.from({ length: size * size }, (_, i) => (i % size < 12 ? 0 : i % size === 12 ? 2 : i % size < 30 ? 1 : 0));
  // Three columns of land that cut the water in two.
  if (lake) for (let i = 0; i < terrain.length; i++) if (i % size >= 22 && i % size < 25) terrain[i] = 0;
  return new Replay({
    game: { duration_ms: duration, players: [{ number: 1, name: 'A', color_id: 1, team_id: 1, start: { x: 5, y: 10 } }, ...(rival ? [{ number: 2, name: 'B', color_id: 2, team_id: 1, start: { x: 35, y: 35 } }] : [])] },
    map: { size, terrain, elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, class_id: 80, x: 5, y: 10 },
      { id: 101, player: 1, type_id: 83, class_id: 70, x: 8.5, y: 20.5 },
      { id: 110, player: 1, type_id: 545, class_id: 70, x: 14.5, y: 20.5 },
      { id: 120, player: 1, type_id: 45, class_id: 80, x: 13.5, y: 10.5 },
      ...objects,
    ],
    timeline,
    chat: [],
    legend: {
      terrain: { 0: { name: 'Grass', category: 'grass' }, 1: { name: 'Water, Shallow', category: 'water' }, 2: { name: 'Beach', category: 'sand' } },
      objects: {
        109: { name: 'Town Center', category: 'building' }, 45: { name: 'Dock', category: 'building' },
        70: { name: 'House', category: 'building' }, 349: { name: 'Tree (Oak)', category: 'tree' },
        83: { name: 'Villager', category: 'unit' }, 545: { name: 'Transport Ship', category: 'unit' },
        17: { name: 'Trade Cog', category: 'unit' }, 13: { name: 'Fishing Ship', category: 'unit' }, 199: { name: 'Fish Trap', category: 'building' }, 53: { name: 'Fish (Perch)', category: 'decoration' },
      },
    },
  }, {
    gameData: gameData && {
      units: {
        83: { speed: 0.8, class: 4, train: [[109, 25]] },
        545: { speed: 1.45, class: 20, train: [[45, 46]] },
        17: { speed: 1.32, class: 2, train: [[45, 36]] },
        13: { speed: 1.26, class: 21, train: [[45, 40]] },
      },
      buildings: {},
    },
  });
}

test('a transport carries who boards it to where it is told to unload', () => {
  const r = coast([
    { t: 1000, type: 'SPECIAL', order_id: 5, player: 1, object_ids: [101], target_id: 110, x: -1, y: -1 },
    { t: 30_000, type: 'UNGARRISON', player: 1, object_ids: [110], target_id: -1, x: 31.5, y: 20.5 },
  ]);
  const villager = r.unitById.get(101);
  assert.equal(villager.hiddenAt(2000), false);
  assert.equal(villager.hiddenAt(35_000), true);
  assert.equal(villager.hiddenAt(60_000), false);
  assert.ok(villager.positionAt(60_000).x >= 30, 'on the other island');
  assert.ok(r.unitById.get(110).positionAt(60_000).x < 30, 'the ship stays on the water');
});

test('ships come out on the water, go no further than the coast and are told apart by their orders', () => {
  const r = coast([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [120], amount: 1, unit_id: 13 },
    // The fishing ship gets the lower ID though it comes out later.
    { t: 60_000, type: 'MOVE', player: 1, object_ids: [300], x: 20.5, y: 10.5 },
    { t: 61_000, type: 'MOVE', player: 1, object_ids: [301], x: 5.5, y: 25.5 },
    { t: 90_000, type: 'MOVE', player: 1, object_ids: [300], x: 2.5, y: 30.5 },
    { t: 120_000, type: 'MOVE', player: 1, object_ids: [300], x: 20.5, y: 12.5 },
    { t: 121_000, type: 'MOVE', player: 1, object_ids: [300], x: 20.5, y: 13.5 },
  ]);
  const ship = r.unitById.get(300);
  assert.equal(ship.typeId, 13);
  assert.equal(r.unitById.get(301).typeId, 83);
  for (let t = ship.spawnT; t < r.duration; t += 1000) {
    const { x } = ship.positionAt(t);
    assert.ok(x >= 12 && x < 30, `on the water at ${t}: ${x}`);
  }
});

test('fishing ships fish, and move on to the next one', () => {
  const r = coast([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [111], target_id: 130, x: 20.5, y: 20.5 },
  ], {
    duration: 1_200_000,
    objects: [
      { id: 111, player: 1, type_id: 13, class_id: 70, x: 16.5, y: 12.5 },
      { id: 130, player: 0, type_id: 53, class_id: 30, x: 20.5, y: 20.5 },
      { id: 131, player: 0, type_id: 53, class_id: 30, x: 22.5, y: 20.5 },
    ],
  });
  const ship = r.unitById.get(111);
  assert.equal(ship.activityAt(60_000), 'fish');
  assert.ok(r.resourceById.get(130).depletedAt < 800_000);
  assert.equal(ship.activityAt(900_000), 'fish');
  const trips = [];
  for (let t = 30_000; t < 200_000; t += 1000) trips.push(r.stateAt(t).units.find((u) => u.unit === ship));
  assert.ok(trips.some((u) => u.trip && u.y < 13), 'takes its load to the dock');
});

test('a stump goes after three minutes, or when something is built on it', () => {
  const tree = (id, x) => ({ id, player: 0, type_id: 349, class_id: 10, x, y: 30.5, amount: 1 });
  const r = coast([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [101], target_id: 140, x: 4.5, y: 30.5 },
    { t: 60_000, type: 'BUILD', player: 1, object_ids: [101], building_id: 70, x: 9, y: 30 },
  ], { objects: [tree(140, 4.5), { ...tree(141, 9.5), amount: 100 }] });
  const [felled, built] = [140, 141].map((id) => r.resourceById.get(id));
  assert.equal(felled.stumpUntil, felled.depletedAt + 180_000);
  assert.equal(built.depletedAt, 60_000);
  assert.equal(built.stumpUntil, 60_000);
});

test('rubble goes when something is built on it', () => {
  const r = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
    { t: 60_000, type: 'DE_QUEUE', player: 1, object_ids: [500], amount: 3, unit_id: 74 },
    { t: 200_000, type: 'ORDER', player: 1, object_ids: [301, 302, 303], target_id: 202, x: 80, y: 80 },
    { t: 240_000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 80, y: 80 },
    { t: 600_000, type: 'MOVE', player: 2, object_ids: [201], x: 85, y: 85 },
  ]);
  assert.equal(r.buildingById.get(202).removedAt, 225_000);
  assert.equal(r.buildingById.get(202).ruinUntil, 240_000);
});

test('ships fight the ones in range on their own, and sink only if the game counted fewer', () => {
  const galley = { speed: 1.4, class: 22, train: [], hp: 120, arm: [[3, 0]], atk: [[3, 6]], reload: 3, range: 5, los: 7 };
  const r = (count) => battle([
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
  ], {
    combat: { ...COMBAT, units: { ...COMBAT.units, 21: galley } },
    objects: [
      { id: 150, player: 1, type_id: 21, x: 50, y: 50 },
      { id: 152, player: 1, type_id: 21, x: 50, y: 52 },
      { id: 151, player: 2, type_id: 21, x: 53, y: 50 },
    ],
    totals: [{ t: 700_000, players: { 2: { count } } }],
  });
  assert.equal(r(0).unitById.get(150).activityAt(20_000), 'attack');
  assert.ok(r(0).unitById.get(151).removedAt < 200_000);
  assert.equal(r(1000).unitById.get(151).removedAt, Infinity);
});

const BOARD = { type: 'SPECIAL', order_id: 5, player: 1, object_ids: [101], target_id: 110, x: -1, y: -1 };

test('a passenger waits in sight until its transport comes for it', () => {
  const far = { t: 1000, type: 'MOVE', player: 1, object_ids: [110], x: 28.5, y: 20.5 };
  const left = coast([far, { ...BOARD, t: 30_000 }]);
  assert.equal(left.unitById.get(101).hiddenAt(200_000), false);

  const met = coast([far, { ...BOARD, t: 30_000 }, { t: 60_000, type: 'MOVE', player: 1, object_ids: [110], x: 14.5, y: 20.5 }]).unitById.get(101);
  assert.equal(met.hiddenAt(61_000), false);
  assert.equal(met.hiddenAt(100_000), true);
});

test('a passenger still on its way when its transport is gone is left on land', () => {
  const r = coast([{ ...BOARD, t: 1000 }, { t: 2000, type: 'DELETE', player: 1, object_ids: [110] }]);
  assert.equal(r.unitById.get(110).removedAt, 2000);
  assert.equal(r.unitById.get(101).hiddenAt(100_000), false);
  assert.equal(r.unitById.get(101).removedAt, Infinity);
});

test('the orders of a passenger that outlived its transport stand', () => {
  const r = coast([
    { ...BOARD, t: 1000 },
    { t: 60_000, type: 'DELETE', player: 1, object_ids: [110] },
    { t: 100_000, type: 'MOVE', player: 1, object_ids: [101], x: 4.5, y: 30.5 },
  ]);
  const villager = r.unitById.get(101);
  assert.equal(villager.hiddenAt(50_000), true);
  assert.equal(villager.hiddenAt(70_000), false);
  const { x, y } = villager.positionAt(200_000);
  assert.deepEqual([x, y], [4.5, 30.5]);
});

test('of two unload orders at the same time, the last one counts', () => {
  const unload = (y) => ({ t: 30_000, type: 'UNGARRISON', player: 1, object_ids: [110], target_id: -1, x: 29.5, y });
  const r = coast([{ ...BOARD, t: 1000 }, { t: 15_000, type: 'MOVE', player: 1, object_ids: [110], x: 14.5, y: 0.5 }, unload(32.5), unload(39.5)]);
  const ship = r.unitById.get(110);
  assert.equal(r.unitById.get(101).hiddenAt(ship.arrivalT() - 1500), true);
  assert.equal(r.unitById.get(101).hiddenAt(ship.arrivalT() + 1500), false);
});

test('without game data, fishing ships still fish and transports take units in', () => {
  const r = coast([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [111], target_id: 130, x: 20.5, y: 20.5 },
    { t: 1000, type: 'ORDER', player: 1, object_ids: [101], target_id: 110, x: 14.5, y: 20.5 },
  ], {
    gameData: null,
    objects: [
      { id: 111, player: 1, type_id: 13, class_id: 70, x: 16.5, y: 12.5 },
      { id: 130, player: 0, type_id: 53, class_id: 30, x: 20.5, y: 20.5 },
    ],
  });
  assert.equal(r.unitById.get(111).activityAt(60_000), 'fish');
  assert.equal(r.unitById.get(101).hiddenAt(60_000), true);
});

test('a fishing ship keeps to the fish and the docks of its own water', () => {
  const r = coast([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [111], target_id: 130, x: 20.5, y: 20.5 },
  ], {
    lake: true,
    duration: 1_200_000,
    objects: [
      { id: 111, player: 1, type_id: 13, class_id: 70, x: 19.5, y: 20.5 },
      { id: 121, player: 1, type_id: 45, class_id: 80, x: 26.5, y: 20.5 },
      { id: 130, player: 0, type_id: 53, class_id: 30, x: 20.5, y: 20.5 },
      { id: 131, player: 0, type_id: 53, class_id: 30, x: 25.5, y: 20.5 },
      { id: 132, player: 0, type_id: 53, class_id: 30, x: 20.5, y: 26.5 },
    ],
  });
  assert.equal(r.resourceById.get(131).depletedAt, Infinity);
  assert.ok(r.resourceById.get(130).depletedAt < 900_000);
  const ship = r.unitById.get(111);
  assert.equal(ship.activityAt(1_000_000), 'fish');
  assert.ok(ship.positionAt(1_000_000).y > 23, 'on to the fish it can get to');
  let near = Infinity;
  for (let t = 30_000; t < 300_000; t += 1000) near = Math.min(near, r.stateAt(t).units.find((u) => u.unit === ship).y);
  assert.ok(near < 13, `to the dock it can get to: ${near}`);
});

test('no fish from a trap that is gone', () => {
  const r = coast([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [111], target_id: 140, x: 20.5, y: 20.5 },
    { t: 100_000, type: 'DELETE', player: 1, object_ids: [140] },
  ], {
    objects: [
      { id: 111, player: 1, type_id: 13, class_id: 70, x: 16.5, y: 20.5 },
      { id: 140, player: 1, type_id: 199, class_id: 80, x: 20.5, y: 20.5 },
    ],
  });
  assert.equal(r.unitById.get(111).activityAt(90_000), 'fish');
  assert.equal(r.unitById.get(111).activityAt(110_000), null);
});

test('a demolition ship blows up with its one hit, on a ship or a building', () => {
  const demo = { speed: 1.5, class: 22, train: [], hp: 50, arm: [[4, 0]], atk: [[4, 95], [11, 220]], reload: 0, range: 0 };
  const run = (target, at) => battle([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: target, ...at },
    { t: 800_000, type: 'MOVE', player: 1, object_ids: [101], x: 15, y: 10 },
  ], {
    combat: {
      ...COMBAT,
      units: { ...COMBAT.units, 527: demo, 21: { speed: 1.4, class: 22, train: [], hp: 300, arm: [[4, 0]] } },
      buildings: { 70: { size: 2, buildTime: 25, class: 3, hp: 550, arm: [[4, 0], [11, 0]] } },
    },
    objects: [{ id: 150, player: 1, type_id: 527, x: 74, y: 80 }, { id: 151, player: 2, type_id: 21, x: 70, y: 80 }],
  });
  const ship = run(151, { x: 70, y: 80 });
  assert.ok(ship.unitById.get(150).removedAt < 60_000);
  assert.equal(ship.unitById.get(151).hp, 205);
  const house = run(202, { x: 80, y: 80 });
  assert.ok(house.unitById.get(150).removedAt < 60_000);
  assert.equal(house.buildingById.get(202).hp, 235);
});

test('a demolition ship damages nearby enemies once, including a building at the edge of the blast', () => {
  const ship = { speed: 0.1, class: 22, train: [], hp: 300, arm: [[4, 0]] };
  const demo = { ...ship, atk: [[4, 95]], reload: 0, range: 0, blast: [3, 66] };
  const objects = [
    { id: 150, player: 1, type_id: 527, x: 70, y: 80 },
    { id: 151, player: 2, type_id: 21, x: 70.5, y: 80 },
    { id: 152, player: 2, type_id: 21, x: 70, y: 82 },
    { id: 153, player: 2, type_id: 21, x: 70, y: 85 },
    { id: 154, player: 1, type_id: 21, x: 70, y: 81 },
    { id: 155, player: 2, type_id: 70, x: 67, y: 80 },
  ];
  const run = (extra) => battle([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 151, x: 70.5, y: 80 },
    ...extra,
  ], {
    duration: 60_000,
    combat: { units: { 527: demo, 21: ship }, buildings: { 70: { size: 2, hp: 550, arm: [[4, 0]] } } },
    objects,
  });
  const replay = run([]);
  assert.ok(replay.unitById.get(150).removedAt < 60_000);
  for (const id of [151, 152]) assert.equal(replay.unitById.get(id).hp, 205);
  assert.equal(replay.unitById.get(153).hp, undefined);
  assert.equal(replay.unitById.get(154).hp, undefined);
  assert.equal(replay.buildingById.get(155).hp, 455);

  const kept = run([{ t: 5_000, type: 'MOVE', player: 1, object_ids: [150], x: 67, y: 80 }]);
  assert.equal(kept.unitById.get(150).removedAt, Infinity);
  assert.equal(kept.unitById.get(152).hp, undefined);
});

test('ordinary fighters can still hit back in the combat step they fall', () => {
  const fighter = { speed: 0.1, class: 22, train: [], hp: 40, arm: [[4, 0]], atk: [[4, 95]], reload: 2, range: 3 };
  const r = battle([], {
    duration: 10_000,
    combat: { units: { 21: fighter } },
    objects: [
      { id: 150, player: 1, type_id: 21, x: 70, y: 80 },
      { id: 151, player: 2, type_id: 21, x: 70.5, y: 80 },
    ],
  });
  assert.ok(r.unitById.get(150).removedAt < Infinity);
  assert.equal(r.unitById.get(150).removedAt, r.unitById.get(151).removedAt);
});

test('a fighter killed by splash cannot attack later in the same combat step', () => {
  const fighter = { speed: 0.1, class: 22, train: [], hp: 40, arm: [[4, 0]], atk: [[4, 95]], reload: 2, range: 3 };
  const demo = { ...fighter, atk: [[4, 95]], reload: 0, range: 0, blast: [3, 66] };
  const friendly = { ...fighter, hp: 300, atk: [] };
  const r = battle([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 151, x: 70.5, y: 80 },
  ], {
    duration: 10_000,
    combat: { units: { 527: demo, 21: fighter, 22: friendly } },
    objects: [
      { id: 150, player: 1, type_id: 527, x: 70, y: 80 },
      { id: 151, player: 2, type_id: 21, x: 70.5, y: 80 },
      { id: 152, player: 2, type_id: 21, x: 70, y: 81 },
      { id: 153, player: 1, type_id: 22, x: 70, y: 82 },
    ],
  });
  assert.ok(r.unitById.get(152).removedAt < Infinity, 'fighter was killed by the blast');
  assert.equal(r.unitById.get(153).hp, undefined, 'friendly unit took no attack from the dead fighter');
});

test('a besieger killed by splash cannot attack a building later in the same combat step', () => {
  const fighter = { speed: 0.1, class: 22, train: [], hp: 40, arm: [[4, 0]], atk: [[4, 95]], reload: 2, range: 3 };
  const demo = { ...fighter, reload: 0, range: 0, blast: [3, 66] };
  const r = battle([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 202, x: 80, y: 80 },
    { t: 1000, type: 'ORDER', player: 2, object_ids: [151], target_id: 155, x: 80, y: 81 },
  ], {
    duration: 10_000,
    combat: { units: { 527: demo, 21: fighter }, buildings: { 70: { size: 2, hp: 550, arm: [[4, 0]] } } },
    objects: [
      { id: 150, player: 1, type_id: 527, x: 79, y: 80 },
      { id: 151, player: 2, type_id: 21, x: 79, y: 81 },
      { id: 155, player: 1, type_id: 70, x: 80, y: 81 },
    ],
  });
  assert.ok(r.unitById.get(151).removedAt < Infinity, 'besieger was killed by the blast');
  assert.equal(r.buildingById.get(155).hp, undefined, 'friendly building took no attack from the dead besieger');
});

test('an attack on land does not make a ship a land unit', () => {
  const r = coast([
    { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [120], amount: 1, unit_id: 13 },
    { t: 2000, type: 'MOVE', player: 2, object_ids: [201], x: 10.5, y: 12.5 },
    { t: 60_000, type: 'ORDER', player: 1, object_ids: [300], target_id: 201, x: 10.5, y: 12.5 },
  ], { objects: [{ id: 201, player: 2, type_id: 83, class_id: 70, x: 10.5, y: 12.5 }], rival: true });
  assert.equal(r.unitById.get(300).typeId, 13);
});

// Four militia standing in a column at x = 10, sent east.
function squad(timeline) {
  return new Replay({
    game: { duration_ms: 1_200_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 30, y: 30 } }] },
    map: { size: 60, terrain: [], elevation: [] },
    initial_objects: [
      ...[0, 1, 2, 3].map((i) => ({ id: 200 + i, player: 1, type_id: 74, x: 10, y: 10 + i })),
      { id: 300, player: 1, type_id: 448, x: 30, y: 32 },
      { id: 400, player: 1, type_id: 487, x: 40, y: 40 },
    ],
    timeline,
    chat: [],
    legend: { objects: { 74: { name: 'Militia', category: 'unit' }, 448: { name: 'Scout Cavalry', category: 'unit' }, 487: { name: 'Gate', category: 'building' } } },
  }, { gameData: { units: { 74: { speed: 1, class: 6 }, 448: { speed: 1.5, class: 12 } }, buildings: { 487: { size: 4 } } } });
}

test('a group in line formation stands across the way it walked', () => {
  const ids = [200, 201, 202]; // one rank
  const ends = (r) => ids.map((id) => r.unitById.get(id).positionAt(100_000));
  const line = ends(squad([
    { t: 0, type: 'FORMATION', player: 1, formation_id: 2, object_ids: ids },
    { t: 1_000, type: 'MOVE', player: 1, object_ids: ids, x: 40, y: 11 },
  ]));
  // Walking east (+x), the line runs north-south: wide in y, shallow in x.
  const spread = (ps, k) => Math.max(...ps.map((p) => p[k])) - Math.min(...ps.map((p) => p[k]));
  assert.ok(spread(line, 'y') > spread(line, 'x'), JSON.stringify(line));
  // Nobody crosses over: the one furthest north stays furthest north.
  assert.equal(line[0].y, Math.min(...line.map((p) => p.y)));
  assert.equal(line[2].y, Math.max(...line.map((p) => p.y)));
  // A staggered one is twice as spread.
  const staggered = ends(squad([
    { t: 0, type: 'FORMATION', player: 1, formation_id: 7, object_ids: ids },
    { t: 1_000, type: 'MOVE', player: 1, object_ids: ids, x: 40, y: 11 },
  ]));
  assert.ok(Math.abs(spread(staggered, 'y') - 2 * spread(line, 'y')) < 0.01);
});

test('a group in formation walks at its slowest one\'s speed', () => {
  const ids = [200, 300]; // militia (1 tile/s) and scout cavalry (1.5)
  const scoutAt = (timeline) => squad(timeline).unitById.get(300).positionAt(11_000);
  const move = { t: 1_000, type: 'MOVE', player: 1, object_ids: ids, x: 50, y: 31 };
  const loose = scoutAt([move]);
  const kept = scoutAt([{ t: 0, type: 'FORMATION', player: 1, formation_id: 2, object_ids: ids }, move]);
  assert.ok(loose.moving && kept.moving);
  // 10 s after the order: 15 tiles alone, 10 in step with the militia.
  assert.ok(Math.abs(Math.hypot(loose.x - 30, loose.y - 32) - 15) < 1, JSON.stringify(loose));
  assert.ok(Math.abs(Math.hypot(kept.x - 30, kept.y - 32) - 10) < 1, JSON.stringify(kept));
});

test('a group in formation gets into shape before it sets off', () => {
  const ids = [200, 201, 202, 203]; // a column at x = 10, sent north (+y): the line runs east-west
  const move = { t: 1_000, type: 'MOVE', player: 1, object_ids: ids, x: 10, y: 50 };
  const r = squad([{ t: 0, type: 'FORMATION', player: 1, formation_id: 2, object_ids: ids }, move]);
  const units = ids.map((id) => r.unitById.get(id));
  // All set off together, after forming up.
  const setOff = units.map((u) => u.path[u.path.length - 1].t0);
  assert.ok(setOff.every((t) => t === setOff[0]) && setOff[0] > 1_000, JSON.stringify(setOff));
  // Then they stand in two ranks across the way, no longer a column.
  const at = units.map((u) => u.positionAt(setOff[0]));
  const spread = (k) => Math.max(...at.map((p) => p[k])) - Math.min(...at.map((p) => p[k]));
  assert.ok(spread('x') >= 1.5 && spread('y') <= 1.01, JSON.stringify(at));
  // The one at the head of the column waited for the others.
  assert.ok(Math.abs(units[3].positionAt(setOff[0]).y - 13) < 2);
  // Without a formation, each one leaves at once.
  const loose = squad([move]);
  assert.ok(ids.every((id) => loose.unitById.get(id).path.at(-1).t0 <= 1_000));
});

test('an auto scout keeps going round its start until its next order', () => {
  const r = squad([
    { t: 1_000, type: 'DE_AUTOSCOUT', player: 1, object_ids: [300] },
    { t: 600_000, type: 'MOVE', player: 1, object_ids: [300], x: 30, y: 30 },
  ]);
  const scout = r.unitById.get(300);
  const far = (t) => Math.hypot(scout.positionAt(t).x - 30, scout.positionAt(t).y - 30);
  assert.ok(scout.positionAt(60_000).moving);
  assert.ok(far(300_000) > far(30_000), 'further out with each lap');
  assert.ok(far(700_000) < 1, 'its next order ends it');
});

test('a gate is locked and unlocked by its player', () => {
  const r = squad([
    { t: 10_000, type: 'GATE', player: 1, object_ids: [400] },
    { t: 20_000, type: 'GATE', player: 1, object_ids: [400] },
  ]);
  const gate = r.buildingById.get(400);
  assert.equal(r.gateLocked(gate, 5_000), false);
  assert.equal(r.gateLocked(gate, 15_000), true);
  assert.equal(r.gateLocked(gate, 25_000), false);
});

test('a Shift move after an auto scout replaces what is left of its round', () => {
  const r = squad([
    { t: 1_000, type: 'DE_AUTOSCOUT', player: 1, object_ids: [300] },
    { t: 60_000, type: 'MOVE', player: 1, object_ids: [300], x: 30, y: 30, queued: true },
  ]);
  const at = r.unitById.get(300).positionAt(200_000);
  assert.ok(Math.hypot(at.x - 30, at.y - 30) < 1, JSON.stringify(at));
});

test('locking a gate nobody clicked guesses which one, without giving it that ID', () => {
  const r = squad([{ t: 10_000, type: 'GATE', player: 1, object_ids: [900] }]);
  const gate = r.buildingById.get(400);
  assert.equal(r.buildingById.has(900), false);
  assert.equal(gate.id, 400);
  // 400 was bound from the header: the unknown 900 finds no other gate.
  assert.equal(r.gateLocked(gate, 20_000), false);
});

test('a Shift wall with no room for a piece leaves its builder on the wall it was on', () => {
  const r = palisade([
    { t: 0, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 10, y: 10, x_end: 12, y_end: 10 },
    // Right over the first one: nothing to place.
    { t: 1_000, type: 'WALL', player: 1, building_id: 72, object_ids: [101], x: 10, y: 10, x_end: 12, y_end: 10, queued: true },
  ]);
  assert.deepEqual(pieces(r, 60_000), { 10: 1, 11: 1, 12: 1 });
});

test('a formation is the first sign of a trained soldier: it binds to the one already out', () => {
  const r = new Replay({
    game: { duration_ms: 200_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 12, x: 10, y: 10 }],
    timeline: [
      { t: 0, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 74, amount: 2 }, // out at 21 and 42 s
      { t: 22_000, type: 'FORMATION', player: 1, formation_id: 2, object_ids: [500] },
      { t: 60_000, type: 'MOVE', player: 1, object_ids: [500], x: 20, y: 20 },
    ],
    chat: [],
    legend: { objects: { 12: { name: 'Barracks', category: 'building' }, 74: { name: 'Militia', category: 'unit' } } },
  }, { gameData: { units: { 74: { speed: 0.9, class: 6, train: [[12, 21]] } }, buildings: {} } });
  assert.equal(r.unitById.get(500)?.spawnT, 21_000);
  assert.equal(r.stateAt(30_000).units.filter((u) => u.unit.player === 1).length, 1);
});

// The game's numbers for a boar and a hunter (tools/sprites game-data.json).
const HUNT_DATA = {
  units: {},
  buildings: {},
  animals: { 48: { hp: 75, arm: [[4, 0], [3, 0]], dead: 356 } },
  hunter: { atk: [[11, 3], [4, 3]], reload: 2, range: 3 },
};

test('hunters bring a boar down with their bows before they eat it, then it is a carcass', () => {
  const r = forest(
    [{ t: 0, type: 'ORDER', player: 1, object_ids: [101, 102], target_id: 405, x: 22, y: 20 }],
    [
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 20, y: 19 },
      { id: 405, player: 0, type_id: 48, class_id: 58, x: 22, y: 20 },
    ],
    ANIMALS,
    HUNT_DATA,
  );
  const boar = r.unitById.get(405);
  const v = r.unitById.get(101);
  // 75 hit points, 3 a hit every 2 s from each of two hunters: about 25 s.
  assert.ok(boar.killedAt >= 20_000 && boar.killedAt <= 30_000, `down at ${boar.killedAt}`);
  assert.equal(r.shootsPreyAt(v, 10_000), true);
  assert.equal(v.activityAt(10_000), 'hunt');
  assert.equal(r.shootsPreyAt(v, boar.killedAt + 5_000), false);
  assert.equal(v.activityAt(boar.killedAt + 5_000), 'hunt'); // eating it now
  assert.equal(r.carcassOf(48), 356);
  // 340 food at 0.34/s each, from when it went down.
  assert.ok(boar.removedAt > boar.killedAt + 490_000 && boar.removedAt < boar.killedAt + 520_000, `eaten by ${boar.removedAt}`);
});

const ONAGER_DATA = {
  units: {
    550: { speed: 0.6, class: 13, train: [], hp: 60, atk: [[4, 50]], reload: 6, range: 8, blast: [1.25, 1] },
    280: { speed: 0.6, class: 13, train: [], hp: 50, atk: [[4, 40]], reload: 6, range: 7, blast: [1, 2] },
  },
  buildings: {},
};
const SIEGE_LEGEND = { 550: { name: 'Onager', category: 'unit' }, 280: { name: 'Mangonel', category: 'unit' } };
const WOOD = [
  { id: 210, player: 0, type_id: 349, class_id: 10, x: 30, y: 20 },
  { id: 211, player: 0, type_id: 349, class_id: 10, x: 30, y: 21 },
  { id: 212, player: 0, type_id: 349, class_id: 10, x: 31, y: 20 },
  { id: 213, player: 0, type_id: 349, class_id: 10, x: 33, y: 23 }, // out of the blast
];

test('an onager told to attack the ground fells the trees in its blast; a mangonel does not', () => {
  for (const [typeId, felled] of [[550, [210, 211, 212]], [280, []]]) {
    const r = forest(
      [{ t: 0, type: 'ATTACK_GROUND', player: 1, object_ids: [300], x: 30.5, y: 20.5 }],
      [{ id: 300, player: 1, type_id: typeId, class_id: 70, x: 25, y: 20 }, ...WOOD],
      SIEGE_LEGEND,
      ONAGER_DATA,
    );
    const down = r.resources.filter((x) => x.depletedAt < Infinity).map((x) => x.id).sort();
    assert.deepEqual(down, felled, r.objectName(typeId));
    // In range already: it stays and shoots (stones fly to the point).
    const onager = r.unitById.get(300);
    assert.equal(onager.activityAt(30_000), 'attack');
    const at = onager.positionAt(30_000);
    assert.ok(Math.hypot(at.x - 25, at.y - 20) < 0.01, `${at.x},${at.y}`);
  }
});

test('an onager sent onto a tree shoots it down and stops; other soldiers only walk there', () => {
  for (const [typeId, falls] of [[550, true], [280, false]]) {
    const r = forest(
      [{ t: 0, type: 'ORDER', player: 1, object_ids: [300], target_id: 200, x: 20, y: 21 }],
      [{ id: 300, player: 1, type_id: typeId, class_id: 70, x: 25, y: 20 }],
      SIEGE_LEGEND,
      ONAGER_DATA,
    );
    const unit = r.unitById.get(300);
    assert.equal(unit.activityAt(30_000), null);
    assert.equal(r.resources.find((x) => x.id === 200).depletedAt < 10_000, falls, r.objectName(typeId));
    if (falls) assert.ok(unit.positionAt(30_000).x > 24, 'it shoots from where it was');
  }
});

// Two players: the second one's soldier or house in the onager's way.
const DUEL = {
  units: { ...ONAGER_DATA.units, 74: { speed: 0.9, class: 6, train: [], hp: 40, atk: [], arm: [[4, 0]], reload: 2, range: 0 } },
  buildings: { 70: { hp: 100, size: 2, buildTime: 1, arm: [[4, 0]] } },
};
const duel = (timeline, objects, extra = {}) => new Replay({
  game: {
    duration_ms: 300_000,
    players: [1, 2].map((n) => ({ number: n, name: `P${n}`, color_id: n, team_id: n + 1, start: { x: 10 * n, y: 10 } })),
  },
  map: { size: 60, terrain: [], elevation: [] },
  initial_objects: [...objects, ...WOOD],
  timeline,
  chat: [],
  legend: {
    objects: { ...SIEGE_LEGEND, 349: { name: 'Tree', category: 'tree' }, 74: { name: 'Militia', category: 'unit' }, 70: { name: 'House', category: 'building' } },
    technologies: {},
  },
  ...extra,
}, { gameData: DUEL });

test('a shot at the ground hurts the enemies there, and only them', () => {
  const r = duel(
    [{ t: 0, type: 'ATTACK_GROUND', player: 1, object_ids: [300], x: 40.5, y: 40.5 }],
    [
      { id: 300, player: 1, type_id: 280, class_id: 70, x: 35, y: 40 },
      { id: 400, player: 2, type_id: 70, class_id: 80, x: 41, y: 41 },
      { id: 401, player: 1, type_id: 70, class_id: 80, x: 40, y: 43 },
    ],
  );
  assert.ok(r.buildingById.get(400).removedAt < 60_000);
  assert.equal(r.buildingById.get(401).removedAt, Infinity);
});

test('an onager fighting next to the woods brings trees down', () => {
  const r = duel(
    [{ t: 0, type: 'ORDER', player: 1, object_ids: [300], target_id: 400, x: 29.5, y: 20.5 }],
    [
      { id: 300, player: 1, type_id: 550, class_id: 70, x: 25, y: 20.5 },
      { id: 400, player: 2, type_id: 74, class_id: 70, x: 29.5, y: 20.5 },
    ],
  );
  assert.ok(r.resources.find((x) => x.id === 210).depletedAt < 30_000);
});

test('walks ordered onto trees mean they were down, once someone has onagers', () => {
  const walks = [
    { t: 10_000, type: 'MOVE', player: 1, object_ids: [301], x: 30.5, y: 20.5 },
    { t: 12_000, type: 'MOVE', player: 1, object_ids: [301], x: 31.5, y: 20.5 },
  ];
  const run = (timeline, typeId) => duel(timeline, [
    { id: 300, player: 1, type_id: typeId, class_id: 70, x: 5, y: 50 },
    { id: 301, player: 1, type_id: 74, class_id: 70, x: 20, y: 20 },
  ]).resources.find((x) => x.id === 210).depletedAt;
  assert.equal(run(walks, 550), 10_000);
  assert.equal(run(walks, 280), Infinity); // nobody can have felled it
  assert.equal(run(walks.slice(0, 1), 550), Infinity); // one alone may be a stray click
});

test('who shoots at the ground is not a villager, though its player clicked trees with it', () => {
  // The second time, the order has no IDs: it is for the units selected before.
  for (const shooters of [[500], []]) {
    const train = (t, unit_id) => ({ t, type: 'DE_QUEUE', player: 1, object_ids: [100], building_id: 100, unit_id, amount: 1 });
    const r = forest(
      [
        train(0, 83), train(0, 550),
        { t: 100_000, type: 'ORDER', player: 1, object_ids: [500], target_id: 202, x: 35, y: 35 },
        { t: 160_000, type: 'ATTACK_GROUND', player: 1, object_ids: shooters, x: 30.5, y: 20.5 },
      ],
      WOOD,
      SIEGE_LEGEND,
      { ...ONAGER_DATA, units: { ...ONAGER_DATA.units, 83: { speed: 0.8, class: 4, train: [[109, 25]] }, 550: { ...ONAGER_DATA.units[550], train: [[109, 30]] } } },
    );
    assert.equal(r.unitById.get(500).typeId, 550);
    assert.ok(r.resources.find((x) => x.id === 202).depletedAt < 160_000);
  }
});

test('builders of a farm already farmed go on to build the next farm queued, and farm that one', () => {
  const FARM = { 50: { name: 'Farm', category: 'building' } };
  const r = forest(
    [
      // Three villagers, two farms queued with Shift: the first takes everyone,
      // the second its second villager; the third is left over once the first stands.
      { t: 0, type: 'BUILD', player: 1, building_id: 50, object_ids: [101, 102, 103], x: 15, y: 15, queued: true },
      { t: 500, type: 'BUILD', player: 1, building_id: 50, object_ids: [101, 102, 103], x: 15, y: 25, queued: true },
    ],
    [
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 20, y: 20 },
      { id: 103, player: 1, type_id: 83, class_id: 70, x: 20, y: 20 },
    ],
    FARM,
    { units: { 83: { speed: 0.8, class: 4, train: [[109, 25]] } }, buildings: { 50: { size: 3, buildTime: 15 } } },
  );
  const at = (id) => r.unitById.get(id).positionAt(200_000);
  const near = (p, x, y) => Math.hypot(p.x - x, p.y - y) < 2.5;
  assert.ok(near(at(101), 15, 15), JSON.stringify(at(101)));
  assert.ok(near(at(102), 15, 25), JSON.stringify(at(102)));
  // Before, it stayed farming the first farm with the first villager.
  assert.ok(near(at(103), 15, 25), JSON.stringify(at(103)));
  assert.equal(r.unitById.get(103).activityAt(200_000), 'farm');
});

test('a shot at the ground only fells the trees around its point, not around who it hits', () => {
  const r = duel(
    [{ t: 0, type: 'ATTACK_GROUND', player: 1, object_ids: [300], x: 30.5, y: 20.5 }],
    [
      { id: 300, player: 1, type_id: 550, class_id: 70, x: 25, y: 20.5 },
      { id: 400, player: 2, type_id: 74, class_id: 70, x: 31.5, y: 20.5 },
      { id: 214, player: 0, type_id: 349, class_id: 10, x: 32, y: 20 },
    ],
  );
  assert.ok(r.unitById.get(400).removedAt < 60_000);
  assert.ok(r.resources.find((x) => x.id === 210).depletedAt < 10_000);
  assert.equal(r.resources.find((x) => x.id === 214).depletedAt, Infinity);
});

test('shooting at the ground ends when its player resigns', () => {
  const r = duel(
    [
      { t: 0, type: 'ATTACK_GROUND', player: 1, object_ids: [300], x: 40.5, y: 40.5 },
      { t: 1_500, type: 'RESIGN', player: 1 },
    ],
    [
      { id: 300, player: 1, type_id: 280, class_id: 70, x: 25, y: 40 }, // not in range by then
      { id: 400, player: 2, type_id: 70, class_id: 80, x: 41, y: 41 },
    ],
  );
  assert.ok(r.resignedAt.get(1) <= 1_500);
  assert.equal(r.buildingById.get(400).removedAt, Infinity);
});

test('an onager left alone after bringing a tree down is not taken as fallen', () => {
  const r = duel(
    [
      { t: 0, type: 'ORDER', player: 1, object_ids: [300], target_id: 210, x: 30.5, y: 20.5 },
      { t: 290_000, type: 'MOVE', player: 1, object_ids: [301], x: 12, y: 12 },
    ],
    [
      { id: 300, player: 1, type_id: 550, class_id: 70, x: 25, y: 20.5 },
      { id: 301, player: 1, type_id: 74, class_id: 70, x: 10, y: 10 },
    ],
  );
  assert.ok(r.resources.find((x) => x.id === 210).depletedAt < 10_000);
  assert.equal(r.unitById.get(300).removedAt, Infinity);
});

// Onager (320) upgrades Mangonels; researched at the siege workshop 500.
const UPGRADE = { ...DUEL, techs: { 320: { at: [[49, 20]], up: [[280, 550]] } }, buildings: { ...DUEL.buildings, 49: { hp: 1000, size: 4, buildTime: 1 } } };
const upgrading = (timeline, objects) => new Replay({
  game: {
    duration_ms: 300_000,
    players: [1, 2].map((n) => ({ number: n, name: `P${n}`, color_id: n, team_id: n + 1, start: { x: 10 * n, y: 10 } })),
  },
  map: { size: 60, terrain: [], elevation: [] },
  initial_objects: [{ id: 500, player: 1, type_id: 49, class_id: 80, x: 10, y: 50 }, ...objects, ...WOOD],
  timeline: [{ t: 0, type: 'RESEARCH', player: 1, object_ids: [500], technology_id: 320 }, ...timeline],
  chat: [],
  legend: {
    objects: { ...SIEGE_LEGEND, 349: { name: 'Tree', category: 'tree' }, 74: { name: 'Militia', category: 'unit' }, 49: { name: 'Siege Workshop', category: 'building' } },
    technologies: { 320: 'Onager' },
  },
}, { gameData: UPGRADE });

test('a hurt unit that is upgraded keeps what it lost, off its new hit points', () => {
  const data = UPGRADE.units[74];
  data.atk = [[4, 10]];
  UPGRADE.units[280].arm = UPGRADE.units[550].arm = [[4, 0]];
  try {
    const r = upgrading(
      [{ t: 0, type: 'ORDER', player: 2, object_ids: [400], target_id: 300, x: 30, y: 50 },
        { t: 5_000, type: 'MOVE', player: 2, object_ids: [400], x: 55, y: 5 },
        { t: 5_000, type: 'STANCE', player: 2, object_ids: [400], stance_id: 3 },
        { t: 5_000, type: 'STANCE', player: 1, object_ids: [300], stance_id: 3 }],
      [
        { id: 300, player: 1, type_id: 280, class_id: 70, x: 30, y: 50 },
        { id: 400, player: 2, type_id: 74, class_id: 70, x: 30.8, y: 50 },
      ],
    );
    const u = r.unitById.get(300);
    assert.equal(u.typeAt(60_000), 550);
    const lost = u.damage.at(-1);
    assert.ok(lost > 0 && u.damage.at(-2) < 20_000, `lost ${lost}`);
    assert.equal(u.hp, 60 - lost);
    assert.ok(Math.abs(r.healthAt(u, 60_000) - u.hp / 60) < 1e-9);
  } finally {
    data.atk = [];
    delete UPGRADE.units[280].arm;
    delete UPGRADE.units[550].arm;
  }
});

test('onagers researched after their player resigned open no woods', () => {
  const walks = [
    { t: 50_000, type: 'MOVE', player: 2, object_ids: [400], x: 30.5, y: 20.5 },
    { t: 52_000, type: 'MOVE', player: 2, object_ids: [400], x: 31.5, y: 20.5 },
  ];
  const soldier = [{ id: 400, player: 2, type_id: 74, class_id: 70, x: 20, y: 20 }];
  const fellAt = (timeline) => upgrading(timeline, soldier).resources.find((x) => x.id === 210).depletedAt;
  assert.equal(fellAt(walks), 50_000);
  assert.equal(fellAt([{ t: 10_000, type: 'RESIGN', player: 1 }, ...walks]), Infinity);
});

test('a boar shot by a villager goes after them, and stays where they get away', () => {
  const r = forest(
    [
      { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 405, x: 23, y: 20 },
      { t: 6000, type: 'MOVE', player: 1, object_ids: [101], x: 12, y: 13 },
    ],
    [{ id: 405, player: 0, type_id: 48, class_id: 58, x: 23, y: 20 }],
    ANIMALS,
    HUNT_DATA,
  );
  const boar = r.unitById.get(405);
  assert.equal(boar.positionAt(0).x, 23);
  const at = boar.positionAt(60_000);
  assert.ok(Math.hypot(at.x - 12, at.y - 13) < 2, `${at.x},${at.y}`);
  assert.equal(boar.removedAt, Infinity);
});

test('a villager turned back far from the boar never shot it', () => {
  const r = forest(
    [
      { t: 0, type: 'ORDER', player: 1, object_ids: [101], target_id: 405, x: 35, y: 20 },
      { t: 2000, type: 'MOVE', player: 1, object_ids: [101], x: 12, y: 13 },
    ],
    [{ id: 405, player: 0, type_id: 48, class_id: 58, x: 35, y: 20 }],
    ANIMALS,
    HUNT_DATA,
  );
  assert.equal(r.unitById.get(405).positionAt(60_000).x, 35);
});

test('a gather point set before the building has a known ID still counts', () => {
  const r = battle([
    { t: 1000, type: 'BUILD', player: 1, building_id: 12, object_ids: [101], x: 20, y: 10 },
    { t: 100_000, type: 'GATHER_POINT', player: 1, object_ids: [500], target_id: -1, x: 40, y: 30 },
    { t: 120_000, type: 'DE_QUEUE', player: 1, object_ids: [500], amount: 1, unit_id: 74 },
  ]);
  const at = r.units.find((u) => u.typeId === 74).positionAt(300_000);
  assert.ok(Math.hypot(at.x - 40, at.y - 30) < 0.5, `${at.x},${at.y}`);
});

// Player 1's cart and market, and another market of player 2 on the far side.
function caravan(timeline) {
  return new Replay({
    game: {
      duration_ms: 600_000,
      players: [1, 2].map((number) => ({ number, name: `P${number}`, color_id: number, team_id: 2, start: { x: 10, y: 10 } })),
    },
    map: { size: 100, terrain: [], elevation: [] },
    initial_objects: [
      { id: 300, player: 1, type_id: 84, x: 10, y: 50 },
      { id: 301, player: 2, type_id: 84, x: 70, y: 50 },
      { id: 302, player: 1, type_id: 128, x: 13, y: 50 },
    ],
    timeline,
    chat: [],
    legend: { objects: { 84: { name: 'Market', category: 'building' }, 128: { name: 'Trade Cart', category: 'unit' } } },
  }, {
    gameData: {
      units: { 128: { speed: 1, class: 19, train: [[84, 50]], cost: [0, 100, 50, 0] } },
      buildings: { 84: { size: 4, buildTime: 60 } },
      techs: {},
    },
  });
}

test('a cart sent to another market goes back and forth, and brings gold home each round', () => {
  const r = caravan([{ t: 1000, type: 'ORDER', player: 1, object_ids: [302], target_id: 301, x: 70, y: 50 }]);
  const cart = r.unitById.get(302);
  const xs = Array.from({ length: 60 }, (_, i) => cart.positionAt(i * 10_000).x);
  assert.ok(Math.max(...xs) > 60 && xs.slice(10).some((x) => x < 20), xs.map(Math.round).join(' '));
  assert.ok(cart.sold.length >= 3 && cart.sold.length <= 6, String(cart.sold.length));
  assert.ok(cart.sold.every(({ gold }) => gold > 20 && gold < 60), JSON.stringify(cart.sold));
});

test('a cart is loaded only on its way home', () => {
  const r = caravan([{ t: 1000, type: 'ORDER', player: 1, object_ids: [302], target_id: 301, x: 70, y: 50 }]);
  const loaded = (t) => !!r.stateAt(t).units.find((s) => s.unit.id === 302).loaded;
  const [first, second] = r.unitById.get(302).sold;
  assert.equal(loaded(20_000), false, 'on its first way there');
  assert.equal(loaded(first.t - 5000), true, 'coming back');
  assert.equal(loaded(first.t + 5000), false, 'sold, on its way there again');
  assert.equal(loaded(second.t - 5000), true);
});

test('who is inside a building counts up to what fits, and only while alive', () => {
  const r = caravan([]);
  const market = r.buildingById.get(300);
  const inside = Array.from({ length: 30 }, () => ({ t0: 1000, t1: 5000, unit: { removedAt: 3000 } }));
  inside[0].unit.removedAt = Infinity;
  const castle = { typeId: market.typeId, inside };
  assert.deepEqual([500, 2000, 4000, 6000].map((t) => r.insideOf(castle, t)), [0, 30, 1, 0]);
  r.legend.objects[84].name = 'Castle';
  assert.equal(r.insideOf(castle, 2000), 20);
});

test('a cart whose market falls on its way back is paid only at another one', () => {
  const r = caravan([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [302], target_id: 301, x: 70, y: 50 },
    { t: 80_000, type: 'DELETE', player: 1, object_ids: [300] }, // on its way back
  ]);
  const cart = r.unitById.get(302);
  assert.ok(r.buildingById.get(300).removedAt < 100_000);
  assert.equal(cart.sold?.length ?? 0, 0);
});

test('a trade cog with its own dock on another lake brings no gold', () => {
  const cog = (lake) => coast([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [170], target_id: 220, x: 28.5, y: 30.5 },
  ], {
    lake,
    rival: true,
    objects: [
      { id: 170, player: 1, type_id: 17, x: 27.5, y: 10.5 },
      { id: 220, player: 2, type_id: 45, x: 28.5, y: 30.5 },
    ],
  }).unitById.get(170);
  assert.ok(cog(false).sold?.length > 0, 'one lake: it trades');
  assert.equal(cog(true).sold?.length ?? 0, 0);
});

test('a cart told something else stops trading', () => {
  const r = caravan([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [302], target_id: 301, x: 70, y: 50 },
    { t: 30_000, type: 'MOVE', player: 1, object_ids: [302], x: 30, y: 80 },
  ]);
  const cart = r.unitById.get(302);
  assert.ok(Math.hypot(cart.positionAt(500_000).x - 30, cart.positionAt(500_000).y - 80) < 0.5);
  assert.equal(cart.sold?.length ?? 0, 0);
});

test('researches and civilization bonuses change what villagers bring and what things cost', () => {
  const r = new Replay({
    game: { duration_ms: 100_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }],
    timeline: [{ t: 1000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 1 }],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' } } },
  }, {
    gameData: {
      units: { 74: { speed: 1, class: 6, train: [], cost: [50, 0, 20, 0] } },
      buildings: { 109: { size: 4, buildTime: 0 } },
      // Woodcutters 20 % faster, and infantry 10 % cheaper.
      techs: { 1: { at: [[109, 20]], fx: [[5, 123, -1, 13, 1.2], [5, -1, 6, 100, 0.9]] } },
      work: { 123: 0.39 },
      carry: { 123: 10 },
    },
  });
  const before = r.gatherRate(1, 'tree', 0);
  const after = r.gatherRate(1, 'tree', 60_000);
  // Faster work, the same walk between loads: less than 20 % more.
  assert.ok(after > before * 1.1 && after < before * 1.2, `${before} -> ${after}`);
  assert.deepEqual(r.costAt(1, 74, 0), [50, 0, 20, 0]);
  assert.deepEqual(r.costAt(1, 74, 60_000), [45, 0, 18, 0]);
  assert.equal(r.costAt(1, 999, 0), null);
});

// --- Fights ---
// An archer of player 2 that shoots from farther than player 1's militia can see.
const SNIPER = {
  ...COMBAT,
  units: {
    ...COMBAT.units,
    74: { ...COMBAT.units[74], los: 4 },
    5: { speed: 0.96, class: 44, train: [], hp: 35, arm: [[4, 0], [3, 0]], atk: [[3, 4]], reload: 4, range: 9, los: 12 },
  },
};
const sniper = ({ timeline = [], map, accuracy = 100 } = {}) => battle([
  { t: 1000, type: 'ORDER', player: 2, object_ids: [250], target_id: 150, x: 50, y: 50 },
  ...timeline,
  { t: 800_000, type: 'MOVE', player: 1, object_ids: [101, 150], x: 15, y: 10 },
  { t: 800_000, type: 'MOVE', player: 2, object_ids: [200, 250], x: 90, y: 90 },
], {
  objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }, { id: 250, player: 2, type_id: 5, x: 58.5, y: 50 }],
  combat: { ...SNIPER, units: { ...SNIPER.units, 5: { ...SNIPER.units[5], acc: accuracy } } },
  map,
});

test('a soldier goes after whoever hits it from out of its sight, unless told to stand', () => {
  const free = sniper().unitById.get(150).positionAt(20_000);
  assert.ok(free.x > 55, JSON.stringify(free));
  const still = sniper({ timeline: [{ t: 500, type: 'STANCE', player: 1, stance_id: 2, object_ids: [150] }] }).unitById.get(150);
  assert.equal(still.positionAt(20_000).x, 50);
});

test('hits from higher ground take more, from lower ground less', () => {
  const lost = (height) => {
    const elevation = new Array(100 * 100).fill(1);
    for (let y = 0; y < 100; y++) for (let x = 56; x < 62; x++) elevation[y * 100 + x] = height;
    const r = sniper({ map: { size: 100, terrain: [], elevation }, timeline: [{ t: 500, type: 'STANCE', player: 1, stance_id: 2, object_ids: [150] }] });
    return r.unitById.get(150).damage[1];
  };
  const same = lost(1);
  assert.deepEqual([lost(0), lost(2)], [same * 0.75, same * 1.25]);
});

test('a death after a conversion is the new owner\'s', () => {
  const group = (t, ids) => ({ t, type: 'MOVE', player: 2, object_ids: ids, x: 70, y: 70 });
  const r = battle([
    { t: 10_000, type: 'ORDER', player: 2, object_ids: [210], target_id: 150, x: 50, y: 50 },
    group(40_000, [150, 251, 252, 253]),
    group(60_000, [251, 252, 253]),
  ], {
    objects: [
      { id: 150, player: 1, type_id: 74, x: 50, y: 50 },
      { id: 210, player: 2, type_id: 125, x: 58, y: 50 },
      ...[251, 252, 253].map((id, i) => ({ id, player: 2, type_id: 74, x: 80, y: 60 + i })),
    ],
  });
  const [was, now] = r.units.filter((u) => u.id === 150);
  assert.equal(was.fell, false);
  assert.equal(was.fellExact, undefined);
  assert.equal(now.fell, true);
  assert.ok(now.removedAt > 40_000 && now.removedAt <= 60_000, String(now.removedAt));
});

test('a converted unit goes on under its new player, and is no death', () => {
  const r = battle([
    { t: 10_000, type: 'ORDER', player: 2, object_ids: [210], target_id: 150, x: 50, y: 50 },
    { t: 40_000, type: 'MOVE', player: 2, object_ids: [150], x: 70, y: 70 },
  ], { objects: [{ id: 150, player: 1, type_id: 74, x: 50, y: 50 }, { id: 210, player: 2, type_id: 125, x: 58, y: 50 }] });
  const [was, now] = r.units.filter((u) => u.id === 150);
  assert.deepEqual([was.player, now.player], [1, 2]);
  assert.equal(was.converted, true);
  assert.equal(was.removedAt, now.spawnT);
  assert.ok(now.spawnT > 10_000 && now.spawnT < 40_000, String(now.spawnT));
  assert.equal(r.unitById.get(150), now);
  const at = now.positionAt(200_000);
  assert.ok(Math.hypot(at.x - 70, at.y - 70) < 0.5, `${at.x},${at.y}`);
  assert.ok(!r.stateAt(100_000).units.some((s) => s.unit === was));
});

test('between blows a unit waits for its reload, looking at its target', () => {
  const target = { id: 250, player: 2, type_id: 70, x: 55, y: 50 };
  const r = battle([
    { t: 100_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 250, x: 55, y: 50 },
  ], {
    objects: [{ id: 150, player: 1, type_id: 280, x: 50, y: 50 }, target],
    combat: { ...COMBAT, units: { ...COMBAT.units, 280: { speed: 0.6, class: 13, los: 2, train: [], hp: 50, atk: [[3, 1]], reload: 6, range: 7 } } },
  });
  const unit = r.unitById.get(150);
  const swing = r.swingAt(unit, 106_000);
  assert.ok(swing.dir.dx > 0 && Math.abs(swing.dir.dy) < 0.1);
  let blows = 0;
  let launches = 0;
  let flying = false;
  let last = swing.ms;
  for (let t = 106_050; t <= 124_000; t += 50) {
    const { ms } = r.swingAt(unit, t);
    if (ms < last) blows++;
    last = ms;
    const now = r.shotsAt(r.stateAt(t)).length > 0;
    if (now && !flying) {
      launches++;
      assert.ok(ms >= SWING_LEAD_MS && ms < SWING_LEAD_MS + 100, `the stone leaves mid swing: ${ms}`);
    }
    flying = now;
  }
  assert.equal(blows, 3, 'one every 6 s');
  assert.equal(launches, 3);
});

test('a gate opens for its side only, and not when locked', () => {
  const r = caravan([]);
  const gate = { player: 1, x: 40, y: 40, size: 4, locks: null };
  const at = (player, x, more = {}) => ({ t: 1000, units: [{ unit: { player }, x, y: 40, ...more }] });
  const ally = !r.players.some((p) => p.number === 2 && p.team_id !== r.players[0].team_id);
  assert.equal(r.gateOpen(gate, at(1, 42.5)), true);
  assert.equal(r.gateOpen(gate, at(2, 42.5)), ally);
  assert.equal(r.gateOpen(gate, at(1, 50)), false, 'far away');
  assert.equal(r.gateOpen(gate, at(0, 40)), false, 'a sheep of nobody');
  assert.equal(r.gateOpen(gate, at(1, 40, { fading: 0.5 })), false, 'a body');
  assert.equal(r.gateOpen({ ...gate, locks: [500] }, at(1, 40)), false);
  r.playerByNumber.get(2).team_id = 3;
  assert.equal(r.gateOpen(gate, at(2, 42.5)), false, 'an enemy');
});

// A lumberjack at a tree `far` tiles from its lumber camp, told so at once.
function lumberjack(far, timeline = []) {
  return new Replay({
    game: { duration_ms: 900_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 60, terrain: new Array(3600).fill(0), elevation: new Array(3600).fill(0) },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 50, y: 50 },
      { id: 101, player: 1, type_id: 562, x: 10, y: 10 },
      { id: 102, player: 1, type_id: 83, x: 10 + far, y: 11 },
      { id: 200, player: 0, type_id: 349, x: 10 + far, y: 10 },
      { id: 201, player: 0, type_id: 349, x: 13 + far, y: 10 },
    ],
    timeline: [{ t: 0, type: 'ORDER', player: 1, object_ids: [102], target_id: 200, x: 10 + far, y: 10 }, ...timeline],
    chat: [],
    legend: {
      terrain: { 0: { name: 'Grass', category: 'land' } },
      objects: {
        109: { name: 'Town Center', category: 'building' }, 562: { name: 'Lumber Camp', category: 'building' },
        83: { name: 'Villager', category: 'unit' }, 349: { name: 'Oak Tree', category: 'tree' },
      },
    },
  }, {
    gameData: {
      units: { 83: { speed: 0.8, class: 4, train: [[109, 25]] } },
      buildings: { 109: { size: 4, buildTime: 0 }, 562: { size: 2, buildTime: 0 } },
      techs: {}, work: { 123: 0.39 }, carry: { 83: 10, 123: 10 },
    },
  });
}

test('the farther the drop site, the longer a tree lasts', () => {
  const near = lumberjack(2).resourceById.get(200).depletedAt;
  const far = lumberjack(10).resourceById.get(200).depletedAt;
  // Ten loads, eight tiles more each way at 0.8 a second: 200 s more.
  assert.ok(Math.abs(far - near - 200_000) < 30_000, `${near} ${far}`);
});

test('a villager trained with the gather point on a tree already gone takes the next one', () => {
  const r = lumberjack(2, [
    { t: 1000, type: 'GATHER_POINT', player: 1, object_ids: [100], target_id: 200, x: 12, y: 10 },
    { t: 500_000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 1 },
  ]);
  assert.ok(r.resourceById.get(200).depletedAt < 500_000);
  const trained = r.units.find((u) => u.key);
  assert.equal(trained.activities[0]?.kind, 'tree');
  const at = trained.path.at(-1);
  assert.ok(Math.hypot(at.x1 - 15, at.y1 - 10) < 1.5, `${at.x1},${at.y1}`);
});

// Player 1's siege weapon (150) at (50, 50) and what player 2 has in front of it.
const SIEGE_UNITS = {
  280: { speed: 0.6, class: 13, los: 9, r: 0.5, train: [], hp: 50, atk: [[4, 40]], arm: [[4, 0]], reload: 6, range: 7, min: 3, blast: [1, 2] },
  279: { speed: 0.65, class: 55, los: 9, r: 0.5, train: [], hp: 40, atk: [[3, 12]], arm: [[4, 0]], reload: 3.6, range: 7, min: 2 },
  331: { speed: 0.8, class: 51, los: 19, r: 0.5, train: [], hp: 150, atk: [[11, 250]], arm: [[3, 8]], reload: 10, range: 16, min: 4, acc: 92 },
  42: { speed: 0, class: 54, los: 19, r: 0.5, train: [], hp: 150, atk: [[11, 250]], arm: [[3, 150]], reload: 10, range: 16, min: 4, acc: 15 },
  35: { speed: 0.5, class: 13, los: 5, r: 0.45, train: [], hp: 175, atk: [[11, 125]], arm: [[4, 0]], reload: 5, range: 0 },
  // They only take hits.
  83: { speed: 1, class: 4, los: 4, r: 0.2, train: [], hp: 1000, atk: [], arm: [[3, 0], [4, 0]] },
  74: { speed: 1, class: 6, los: 4, r: 0.2, train: [], hp: 1000, atk: [], arm: [[3, 0], [4, 0]] },
};
const siegeOn = (typeId, timeline, others) => battle(timeline, {
  objects: [{ id: 150, player: 1, type_id: typeId, x: 50, y: 50 }, ...others],
  combat: { units: SIEGE_UNITS, buildings: { 70: { size: 2, buildTime: 25, class: 3, hp: 5000, arm: [[11, 0]] } } },
});
const lostBy = (r, id, t) => {
  const log = r.unitById.get(id).damage ?? [];
  let lost = 0;
  for (let i = 0; i < log.length; i += 2) if (log[i] <= t) lost = log[i + 1];
  return lost;
};
const ON = { t: 10_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 401, x: 56, y: 50 };

test('a mangonel stone hurts everyone where it lands, its own side too, when it lands', () => {
  const r = siegeOn(280, [ON], [
    { id: 401, player: 2, type_id: 83, x: 56, y: 50 },
    { id: 402, player: 2, type_id: 83, x: 56, y: 51 },
    { id: 403, player: 1, type_id: 74, x: 56.8, y: 50 },
    { id: 404, player: 2, type_id: 83, x: 56, y: 53 }, // out of the blast
  ]);
  const [shot] = r.unitById.get(150).volleys;
  const lands = shot.t + (6 / 6) * 1000; // 6 tiles at 6 a second
  assert.equal(lostBy(r, 401, lands - 1), 0, 'nothing while it flies');
  for (const id of [401, 402, 403]) assert.equal(lostBy(r, id, lands + 1000), 40, `${id}: the whole hit at once`);
  assert.equal(lostBy(r, 404, lands + 1000), 0);
  // Drawn as a handful of stones, all inside the blast.
  const drawn = r.volleysAt(r.stateAt(shot.t + 400)).shots.filter((x) => x.kind === 'stone');
  assert.equal(drawn.length, STONES);
  for (const x of drawn) assert.ok(Math.hypot(x.x1 - shot.x1, x.y1 - shot.y1) <= 1 + 1e-9);
});

test('whoever walks away from where a stone was aimed is safe', () => {
  const others = [{ id: 401, player: 2, type_id: 83, x: 56, y: 50 }];
  const { t } = siegeOn(280, [ON], others).unitById.get(150).volleys[0];
  const slow = siegeOn(280, [ON, { t: t - 200, type: 'MOVE', player: 2, object_ids: [401], x: 90, y: 50 }], others);
  const [shot] = slow.unitById.get(150).volleys;
  assert.equal(lostBy(slow, 401, shot.t + 1500), 0, 'it lands behind');
});

test('a mangonel on its own holds its fire with its side in the way, and backs off to shoot at what is too near', () => {
  const near = [{ id: 401, player: 2, type_id: 83, x: 56, y: 50 }, { id: 403, player: 1, type_id: 74, x: 56.5, y: 50 }];
  assert.equal(siegeOn(280, [], near).unitById.get(150).volleys, undefined);
  assert.ok(siegeOn(280, [], near.slice(0, 1)).unitById.get(150).volleys.length > 0);
  const r = siegeOn(280, [{ ...ON, x: 51 }], [{ id: 401, player: 2, type_id: 83, x: 51, y: 50 }]);
  for (const v of r.unitById.get(150).volleys) assert.ok(Math.hypot(v.x0 - v.x1, v.y0 - v.y1) >= 3, `${v.x0} -> ${v.x1}`);
});

test('a scorpion bolt goes through several, at half its damage past its target', () => {
  const r = siegeOn(279, [ON], [
    { id: 401, player: 2, type_id: 83, x: 54, y: 50 },
    { id: 402, player: 2, type_id: 83, x: 56, y: 50 },
    { id: 403, player: 1, type_id: 74, x: 55, y: 50 },
    { id: 404, player: 2, type_id: 83, x: 55, y: 51.5 },
  ]);
  const { t } = r.unitById.get(150).volleys[0];
  assert.deepEqual([401, 402, 403, 404].map((id) => lostBy(r, id, t + 2000)), [12, 6, 0, 0]);
});

test('a trebuchet shoots from its whole range once unpacked, and packs before it leaves', () => {
  const r = siegeOn(331, [
    { t: 10_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 410, x: 80, y: 50 },
    { t: 100_000, type: 'MOVE', player: 1, object_ids: [150], x: 50, y: 50 },
  ], [{ id: 410, player: 2, type_id: 70, x: 80, y: 50 }]);
  const treb = r.unitById.get(150);
  const [first] = treb.volleys;
  assert.ok(Math.abs(80 - first.x0 - 17) < 0.1, `16 tiles from its side: ${first.x0}`);
  const arrived = 10_000 + ((first.x0 - 50) / 0.8) * 1000;
  assert.ok(first.t >= arrived + SETUP_MS && first.t < arrived + SETUP_MS + 1000, `${first.t}`);
  assert.equal(treb.volleys[1].t - first.t, 10_000);
  assert.equal(r.buildingById.get(410).damage[1], 250, 'nothing misses a building');
  assert.equal(treb.positionAt(100_000 + SETUP_MS - 100).moving, false, 'still packing');
  assert.equal(treb.positionAt(100_000 + SETUP_MS + 1000).moving, true);
  const setup = r.stateAt(arrived + SETUP_MS / 4).units.find((s) => s.unit === treb).setup;
  assert.ok(Math.abs(setup.p - 0.25) < 0.05 && setup.from === 331 && setup.to === 42);
});

test('a ram gets to the wall of what it batters, faster and harder with infantry in it', () => {
  const run = (crew) => siegeOn(35, [
    ...(crew ? [{ t: 1000, type: 'SPECIAL', player: 1, order_id: 5, object_ids: [401, 402], target_id: 150, x: 50, y: 50 }] : []),
    { t: 20_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 410, x: 60, y: 50 },
  ], [
    { id: 401, player: 1, type_id: 74, x: 50, y: 51 }, { id: 402, player: 1, type_id: 74, x: 50, y: 49 },
    { id: 410, player: 2, type_id: 70, x: 60, y: 50 },
  ]);
  const [empty, full] = [run(false), run(true)];
  assert.ok(Math.abs(empty.unitById.get(150).positionAt(60_000).x - 58.2) < 0.3);
  assert.ok(Math.abs(empty.unitById.get(150).segmentAt(25_000).speed - 0.5) < 1e-9);
  assert.ok(Math.abs(full.unitById.get(150).segmentAt(25_000).speed - 0.6) < 1e-9);
  assert.ok(full.buildingById.get(410).removedAt < empty.buildingById.get(410).removedAt - 20_000);
});

test('populationAt counts the units a player has at t; without game data the room is the limit', () => {
  const r = replay([{ t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 }], {});
  assert.deepEqual(r.populationAt(1, 0), { used: 1, room: 200 });
  const trained = r.units.find((u) => u.key !== undefined);
  assert.equal(r.populationAt(1, trained.spawnT + 1).used, trained.removedAt > trained.spawnT + 1 ? 2 : 1);
  assert.equal(r.populationAt(9, 0), null);
});

test('statsAt gives what the selection panel shows; Gaia and types without data have none', () => {
  const gameData = {
    units: { 83: { speed: 0.8, class: 4, train: [[109, 25]], hp: 25, arm: [[4, 0], [3, 1]], atk: [[4, 3], [3, 0]], range: 0 } },
    buildings: {},
  };
  const r = new Replay(replayData([]), { gameData });
  const villager = r.units.find((u) => u.player === 1 && u.typeId === 83);
  assert.deepEqual(r.statsAt(villager, 0), { hp: 25, attack: 3, pierce: false, meleeArmor: 0, pierceArmor: 1, range: 0, speed: 0.8 });
  assert.equal(new Replay(replayData([])).statsAt(villager, 0), null);
  assert.equal(r.statsAt({ ...villager, player: 0 }, 0), null);
});
