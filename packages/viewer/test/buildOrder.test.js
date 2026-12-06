import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { JOBS, buildOrderSteps, stepIndexAt } from '../src/buildOrder.js';
import { Replay } from '../src/engine.js';

function replay(timeline, duration = 120_000) {
  return new Replay({
    game: {
      duration_ms: duration,
      players: [
        { number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 10, y: 10 } },
        { number: 2, name: 'B', color_id: 1, team_id: 2, start: { x: 30, y: 30 } },
      ],
    },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, class_id: 80, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, class_id: 70, x: 12, y: 10 },
      { id: 102, player: 1, type_id: 83, class_id: 70, x: 12, y: 11 },
      { id: 200, player: 2, type_id: 109, class_id: 80, x: 30, y: 30 },
    ],
    timeline,
    chat: [],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' },
        83: { name: 'Villager', category: 'unit' },
        70: { name: 'House', category: 'building' },
        74: { name: 'Militia', category: 'unit' },
      },
      technologies: { 22: 'Loom', 101: 'Feudal Age' },
    },
  });
}

const timeline = [
  { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 1 },
  { t: 2000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 2 },
  { t: 3000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 14, y: 14 },
  { t: 4000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 74, amount: 1 },
  { t: 40_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 22 },
  { t: 50_000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 101 },
  { t: 5000, type: 'DE_QUEUE', player: 2, object_ids: [200], unit_id: 83, amount: 1 },
];

test('steps every interval group the orders given since the previous one', () => {
  const steps = buildOrderSteps(replay(timeline), 1, { every: 30_000 });
  assert.deepEqual(steps.map((s) => s.t), [0, 30_000, 60_000, 90_000, 120_000]);
  const first = steps[1].actions.map((a) => [a.kind, a.name, a.amount]);
  assert.deepEqual(first, [['queue', 'Villager', 3], ['build', 'House', 1], ['queue', 'Militia', 1]]);
  assert.deepEqual(steps[2].actions.map((a) => a.kind), ['research', 'ageClick']);
  // The other player's orders are not here.
  assert.ok(steps.every((s) => s.actions.every((a) => a.name !== '' || a.kind === 'age')));
});

test('military off leaves out army units, not buildings or researches', () => {
  const steps = buildOrderSteps(replay(timeline), 1, { every: 30_000, military: false });
  assert.deepEqual(steps[1].actions.map((a) => a.name), ['Villager', 'House']);
});

test('untilMs cuts the guide', () => {
  const steps = buildOrderSteps(replay(timeline), 1, { every: 30_000, untilMs: 45_000 });
  assert.deepEqual(steps.map((s) => s.t), [0, 30_000, 45_000]);
  // The cut is exact: the Feudal click at 50 s is not in.
  assert.deepEqual(steps[2].actions.map((a) => a.kind), ['research']);
});

test('the last step is the end, so late orders are not lost', () => {
  const steps = buildOrderSteps(replay(timeline, 100_000), 1, { every: 30_000 });
  assert.deepEqual(steps.map((s) => s.t), [0, 30_000, 60_000, 90_000, 100_000]);
  const byVillager = buildOrderSteps(replay(timeline), 1, { every: 'villager' });
  assert.equal(byVillager.at(-1).t, 120_000);
  const all = byVillager.flatMap((s) => s.actions).filter((a) => a.kind !== 'age');
  assert.ok(all.some((a) => a.kind === 'ageClick'));
});

test('villagers add up to the total, and changes follow them', () => {
  const steps = buildOrderSteps(replay(timeline), 1, { every: 15_000 });
  for (const s of steps) {
    const sum = JOBS.reduce((n, k) => n + s.villagers[k], 0) + s.villagers.idle;
    assert.equal(sum, s.villagers.total);
  }
  assert.equal(steps[0].villagers.total, 2);
  for (let i = 1; i < steps.length; i++) {
    for (const k of JOBS) assert.equal(steps[i].changes[k], steps[i].villagers[k] - steps[i - 1].villagers[k]);
  }
});

test("'villager' makes a step each time the count changes", () => {
  const steps = buildOrderSteps(replay(timeline), 1, { every: 'villager' });
  const totals = steps.map((s) => s.villagers.total);
  assert.equal(totals[0], 2);
  assert.equal(steps[0].t, 0);
  // The last step is the end of the match, whatever the count then.
  for (let i = 1; i < totals.length - 1; i++) assert.notEqual(totals[i], totals[i - 1]);
});

test('a job between two steps is remembered, even if the villager is building at the second', () => {
  const trees = [{ id: 302, player: 0, type_id: 349, x: 16, y: 10 }, { id: 303, player: 0, type_id: 66, x: 14, y: 8 }];
  const data = {
    game: { duration_ms: 120_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }, { id: 101, player: 1, type_id: 83, x: 12, y: 10 }, ...trees],
    timeline: [
      { t: 5000, type: 'ORDER', player: 1, object_ids: [101], target_id: 302, x: 16, y: 10 },
      { t: 25_000, type: 'BUILD', player: 1, object_ids: [101], building_id: 70, x: 14, y: 14 },
      { t: 40_000, type: 'ORDER', player: 1, object_ids: [101], target_id: 303, x: 14, y: 8 },
    ],
    chat: [],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' }, 70: { name: 'House', category: 'building' },
        349: { name: 'Tree', category: 'tree' }, 66: { name: 'Gold Mine', category: 'gold' },
      },
      technologies: {},
    },
  };
  const steps = buildOrderSteps(new Replay(data), 1, { every: 30_000 });
  assert.deepEqual(steps[1].moves, [{ from: 'new', to: 'wood', amount: 1 }]);
  assert.deepEqual(steps[2].moves, [{ from: 'wood', to: 'gold', amount: 1 }]);
});

test('moves say what the villagers left and took up, and a boar is lured once', () => {
  const data = {
    game: { duration_ms: 120_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 1, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 109, x: 10, y: 10 },
      { id: 101, player: 1, type_id: 83, x: 12, y: 10 },
      { id: 102, player: 1, type_id: 83, x: 12, y: 11 },
      { id: 300, player: 1, type_id: 594, x: 13, y: 10 },
      { id: 301, player: 0, type_id: 48, x: 18, y: 18 },
      { id: 302, player: 0, type_id: 349, x: 16, y: 10 },
    ],
    timeline: [
      { t: 1000, type: 'ORDER', player: 1, object_ids: [101, 102], target_id: 300, x: 13, y: 10 },
      { t: 35_000, type: 'BUILD', player: 1, object_ids: [101], building_id: 70, x: 14, y: 14 },
      { t: 35_000, type: 'ORDER', player: 1, object_ids: [102], target_id: 302, x: 16, y: 10 },
      { t: 70_000, type: 'ORDER', player: 1, object_ids: [101], target_id: 301, x: 18, y: 18 },
      { t: 75_000, type: 'ORDER', player: 1, object_ids: [102], target_id: 301, x: 18, y: 18 },
    ],
    chat: [],
    legend: {
      objects: {
        109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' }, 70: { name: 'House', category: 'building' },
        594: { name: 'Sheep', category: 'animal' }, 48: { name: 'Wild Boar', category: 'animal' }, 349: { name: 'Tree', category: 'tree' },
      },
      technologies: {},
    },
  };
  const steps = buildOrderSteps(new Replay(data), 1, { every: 30_000 });
  assert.deepEqual(steps[1].moves, [{ from: 'new', to: 'herd', amount: 2 }]);
  assert.deepEqual(steps[2].moves, [{ from: 'herd', to: 'wood', amount: 1 }]);
  // The one that built in between comes from the sheep, not from building.
  assert.deepEqual(steps[3].moves, [{ from: 'herd', to: 'hunt', amount: 1 }, { from: 'wood', to: 'hunt', amount: 1 }]);
  assert.deepEqual(steps[3].actions, [{ t: 70_000, kind: 'lure', name: 'Wild Boar', amount: 1 }]);
});

test('stepIndexAt finds the step showing at a time', () => {
  const steps = [{ t: 0 }, { t: 30 }, { t: 60 }];
  assert.equal(stepIndexAt(steps, -1), -1);
  assert.equal(stepIndexAt(steps, 0), 0);
  assert.equal(stepIndexAt(steps, 59), 1);
  assert.equal(stepIndexAt(steps, 600), 2);
});

// A 1v1 of about 30 minutes (fixtures are not in git: see AGENTS.md).
const MATCH = new URL('../../../fixtures/522846419.json', import.meta.url);

test('real match: every step adds up, villagers grow and ages only go up', { skip: !existsSync(MATCH) && 'missing fixtures/522846419.json' }, () => {
  const r = new Replay(JSON.parse(readFileSync(MATCH, 'utf8')));
  for (const p of r.players) {
    const steps = buildOrderSteps(r, p.number, { every: 30_000 });
    assert.ok(steps.length > 10);
    assert.ok(steps[20].villagers.total > steps[0].villagers.total);
    assert.ok(steps.some((s) => s.actions.some((a) => a.kind === 'age')));
    const byVillager = buildOrderSteps(r, p.number, { every: 'villager', untilMs: 600_000 });
    assert.ok(byVillager.length > 10);
    for (let i = 0; i < steps.length; i++) {
      const v = steps[i].villagers;
      assert.equal(JOBS.reduce((n, k) => n + v[k], 0) + v.idle, v.total);
      if (i) assert.ok(steps[i].age >= steps[i - 1].age);
    }
  }
});
