import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcile, stockTimeline } from '../src/economy.js';
import { Replay, relicAt } from '../src/engine.js';

test('reconcile adds what is missing where the income was', () => {
  const stock = [100, 200, 100, 200];
  reconcile(stock, 700, [0, 50, 0, 0]);
  assert.deepEqual(stock, [100, 300, 100, 200]);
});

test('reconcile takes what is too much off the income first, never below zero', () => {
  const stock = [-30, 300, 100, 200];
  reconcile(stock, 500, [0, 80, 20, 0]);
  assert.equal(stock.reduce((a, b) => a + b, 0), 500);
  assert.equal(stock[0], 0);
  assert.equal(stock[3], 200, 'stone nobody touched stays');
  assert.ok(stock[1] < 300 && stock[2] < 100);
});

test('the split follows costs and always adds up to the game total', () => {
  const gameData = {
    units: { 83: { speed: 0.8, class: 4, train: [[109, 25]], cost: [50, 0, 0, 0] } },
    buildings: { 109: { size: 4, buildTime: 0 }, 70: { size: 2, buildTime: 25, cost: [0, 25, 0, 0] } },
    techs: {},
  };
  const data = {
    game: { duration_ms: 60_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }],
    timeline: [
      { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 2 },
      { t: 2000, type: 'BUILD', player: 1, building_id: 70, object_ids: [], x: 15, y: 15 },
    ],
    chat: [],
    resource_totals: [{ t: 5000, players: { 1: 575 } }],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' }, 70: { name: 'House', category: 'building' } } },
  };
  const r = new Replay(data, { gameData });
  assert.equal(r.stockAt(4000).get(1), null, 'before the first sync');
  assert.deepEqual(r.stockAt(6000).get(1), { total: 575, food: 100, wood: 175, gold: 100, stone: 200 });
});

test('units the player could not pay for never come out', () => {
  const gameData = {
    units: { 83: { speed: 0.8, class: 4, train: [[109, 25]], cost: [50, 0, 0, 0] } },
    buildings: { 109: { size: 4, buildTime: 0, pop: 0 } },
    techs: {},
  };
  const r = new Replay({
    game: { duration_ms: 400_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }],
    // 200 food pays for 4 villagers: the other 2 clicks are refused.
    timeline: [{ t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], unit_id: 83, amount: 6 }],
    chat: [],
    resource_totals: [{ t: 300_000, players: { 1: 500 } }],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' } } },
  }, { gameData });
  const trained = r.units.filter((u) => u.key);
  assert.equal(trained.filter((u) => !u.stalled).length, 4);
  assert.equal(trained.filter((u) => u.unaffordable).length, 2);
});

test('what was gathered comes from the game totals and what the estimate says went out', () => {
  const r = new Replay({
    game: { duration_ms: 120_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 10, y: 10 } }] },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [{ id: 100, player: 1, type_id: 109, x: 10, y: 10 }],
    timeline: [{ t: 5000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 2, unit_id: 83 }],
    chat: [],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' } } },
    resource_totals: [{ t: 17_000, players: { 1: 800 } }],
  }, { gameData: { units: { 83: { speed: 1, class: 4, train: [[109, 25]], cost: [50, 0, 0, 0] } }, buildings: { 109: { size: 4, buildTime: 0 } }, techs: {} } });
  // Started with 700, paid 100 for two villagers and has 800: gathered 200.
  assert.equal(r.scoresAt(20_000).get(1).economy, 20);
});

test('a tribute costs 30 % more, 20 % with Coinage and nothing with Banking', () => {
  const sent = (researches) => {
    const replay = new Replay({
      game: {
        duration_ms: 60_000,
        players: [1, 2].map((n) => ({ number: n, name: `P${n}`, color_id: n, team_id: 1, start: { x: 10 * n, y: 10 } })),
      },
      map: { size: 50, terrain: [], elevation: [] },
      initial_objects: [],
      timeline: [{ t: 20_000, type: 'DE_TRIBUTE', player: 1, target_player_id: 2, food: 0, wood: 100, gold: 0, stone: 0 }],
      resource_totals: [10_000, 30_000].map((t) => ({ t, players: { 1: 1000, 2: 1000 } })),
      chat: [],
      legend: { terrain: {}, objects: {} },
    });
    replay.researches = researches.map((techId) => ({ player: 1, techId, t0: 0, t1: 5000 }));
    const points = stockTimeline(replay).players.get(1);
    return points.at(-1).drift; // what the estimate took off
  };
  assert.deepEqual([[], [23], [23, 17]].map((r) => Math.round(sent(r))), [130, 120, 100]);
});

// A monk, a relic 10 tiles east and a monastery 10 tiles west.
function relicMatch(timeline, { monasteryFalls = null, objects = [] } = {}) {
  return new Replay({
    game: { duration_ms: 400_000, players: [{ number: 1, name: 'A', color_id: 0, team_id: 2, start: { x: 20, y: 20 } }] },
    map: { size: 60, terrain: [], elevation: [] },
    initial_objects: [
      { id: 100, player: 1, type_id: 104, x: 10, y: 20 },
      { id: 150, player: 1, type_id: 125, x: 20, y: 20 },
      { id: 300, player: 0, type_id: 285, x: 30, y: 20 },
      ...objects,
    ],
    timeline: [
      ...timeline,
      ...(monasteryFalls ? [{ t: monasteryFalls, type: 'DELETE', player: 1, object_ids: [100] }] : []),
    ],
    chat: [],
    // A relic's gold: 50 every 100 s.
    resource_totals: [{ t: 100_000, players: { 1: 730 } }, { t: 200_000, players: { 1: 780 } }, { t: 300_000, players: { 1: 830 } }],
    legend: {
      objects: {
        104: { name: 'Monastery', category: 'building' }, 125: { name: 'Monk', category: 'unit' },
        285: { name: 'Relic', category: 'relic' },
      },
    },
  }, { gameData: { units: { 125: { speed: 1, class: 18 } }, buildings: { 104: { size: 3, buildTime: 0 } }, techs: {} } });
}

test('a monk takes a relic to its monastery, and it gives gold from then', () => {
  const r = relicMatch([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 300, x: 30, y: 20 },
    { t: 20_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 100, x: 10, y: 20 },
  ]);
  assert.equal(r.relics.length, 1);
  const [held] = r.relics;
  assert.equal(held.player, 1);
  // About 10 s there and 18 back, to the monastery's edge.
  assert.ok(held.t0 > 30_000 && held.t0 < 45_000, String(held.t0));
  assert.equal(r.relicsAt(1, held.t0 - 1), 0);
  assert.equal(r.relicsAt(1, held.t0 + 1), 1);
  const relic = r.resourceById.get(300);
  assert.equal(relicAt(relic, 5_000).hidden, false);
  assert.equal(relicAt(relic, 15_000).hidden, true);
  // The estimate already has that gold: nothing left to correct, and it is gold.
  const last = stockTimeline(r).players.get(1).at(-1);
  assert.ok(Math.abs(last.drift) < 1, String(last.drift));
  assert.equal(r.stockAt(300_000).get(1).gold - r.stockAt(200_000).get(1).gold, 50);
});

test('a relic nobody takes to a monastery gives nothing', () => {
  const r = relicMatch([{ t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 300, x: 30, y: 20 }]);
  assert.equal(r.relics.length, 0);
  assert.ok(Math.abs(stockTimeline(r).players.get(1).at(-1).drift - 50) < 1, 'the totals grow, the estimate does not');
  assert.equal(relicAt(r.resourceById.get(300), 100_000).hidden, true, 'the monk still has it');
});

test('a relic kept to the end still counts at the end', () => {
  const r = relicMatch([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 300, x: 30, y: 20 },
    { t: 20_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 100, x: 10, y: 20, queued: true },
  ]);
  assert.equal(r.relics[0].t1, Infinity);
  assert.equal(r.relicsAt(1, r.duration), 1);
});

test('an order with no IDs is for the monk selected before', () => {
  const r = relicMatch([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 300, x: 30, y: 20 },
    { t: 20_000, type: 'ORDER', player: 1, object_ids: [], target_id: 100, x: 10, y: 20 },
  ]);
  assert.equal(r.relics.length, 1);
});

test('no relic goes into a monastery that fell before the monk got there', () => {
  const r = relicMatch([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 300, x: 30, y: 20 },
    { t: 20_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 100, x: 10, y: 20 },
  ], { monasteryFalls: 25_000 });
  assert.equal(r.relics.length, 0);
  assert.equal(relicAt(r.resourceById.get(300), 100_000).hidden, true, 'the monk keeps it');
});

test('two monks after one relic: only one takes it', () => {
  // 151 is sent later but stands right by it.
  const r = relicMatch([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 300, x: 30, y: 20 },
    { t: 2000, type: 'ORDER', player: 1, object_ids: [151], target_id: 300, x: 30, y: 20 },
    { t: 40_000, type: 'ORDER', player: 1, object_ids: [150, 151], target_id: 100, x: 10, y: 20 },
  ], { objects: [{ id: 151, player: 1, type_id: 125, x: 31, y: 21 }] });
  assert.equal(r.relics.length, 1);
  assert.equal(r.relicsAt(1, 200_000), 1);
});

test('a relic a monk left in a monastery still counts after the monk is converted', () => {
  const r = relicMatch([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 300, x: 30, y: 20 },
    { t: 20_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 100, x: 10, y: 20 },
    { t: 100_000, type: 'MOVE', player: 2, object_ids: [150], x: 40, y: 40 },
  ]);
  assert.equal(r.unitById.get(150).player, 2);
  assert.equal(r.relics.length, 1);
  assert.equal(r.relics[0].player, 1);
  assert.equal(r.relicsAt(1, 200_000), 1);
});

// Two players, with or without town centers, and their first exact totals.
function firstStock(totals, { centers = true, civilization = null } = {}) {
  return new Replay({
    game: {
      duration_ms: 60_000,
      players: Object.keys(totals).map((n) => ({ number: +n, name: `P${n}`, color_id: +n, team_id: +n, civilization, start: { x: 10 * n, y: 10 } })),
    },
    map: { size: 50, terrain: [], elevation: [] },
    initial_objects: Object.keys(totals).flatMap((n) => [
      { id: 100 + +n, player: +n, type_id: 83, x: 10 * n, y: 20 },
      ...(centers ? [{ id: 200 + +n, player: +n, type_id: 109, x: 10 * n, y: 10 }] : []),
    ]),
    timeline: [],
    chat: [],
    resource_totals: [{ t: 5000, players: totals }],
    legend: { objects: { 109: { name: 'Town Center', category: 'building' }, 83: { name: 'Villager', category: 'unit' } } },
  }).stockAt(6000);
}

test('without a starting town center, everyone has what one costs on top', () => {
  assert.deepEqual(firstStock({ 1: 1075, 2: 1075 }, { centers: false }).get(2), { total: 1075, food: 200, wood: 475, gold: 100, stone: 300 });
  assert.deepEqual(firstStock({ 1: 700 }).get(1), { total: 700, food: 200, wood: 200, gold: 100, stone: 200 });
});

test('a civilization starts with its bonus only if the first total agrees', () => {
  assert.deepEqual(firstStock({ 1: 800 }, { civilization: 'Persians' }).get(1), { total: 800, food: 250, wood: 250, gold: 100, stone: 200 });
  assert.deepEqual(firstStock({ 1: 700 }, { civilization: 'Persians' }).get(1), { total: 700, food: 200, wood: 200, gold: 100, stone: 200 });
});

test('a monk shows the relic while it carries it, and the monastery has it after', () => {
  const r = relicMatch([
    { t: 1000, type: 'ORDER', player: 1, object_ids: [150], target_id: 300, x: 30, y: 20 },
    { t: 20_000, type: 'ORDER', player: 1, object_ids: [150], target_id: 100, x: 10, y: 20 },
  ]);
  const carrying = (t) => !!r.stateAt(t).units.find((s) => s.unit.id === 150).relic;
  const monastery = r.buildings.find((b) => b.id === 100);
  assert.deepEqual([2000, 25_000, 60_000].map(carrying), [false, true, false]);
  assert.deepEqual([25_000, 60_000].map((t) => r.relicsIn(monastery, t)), [0, 1]);
});
