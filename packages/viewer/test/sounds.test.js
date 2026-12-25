import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Replay } from '../src/engine.js';
import { ambienceAround, ambienceOf, blowsBetween, endingSounds, hears, soundTimeline, soundsAfter, workBetween } from '../src/sounds.js';

function replayData(timeline) {
  return {
    game: {
      duration_ms: 120000,
      players: [
        { number: 1, name: 'A', color_id: 1, team_id: 1, start: { x: 10, y: 10 } },
        { number: 2, name: 'B', color_id: 2, team_id: 2, start: { x: 30, y: 30 } },
      ],
    },
    map: { size: 40, terrain: [], elevation: [] },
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
      technologies: { 22: 'Loom', 101: 'Feudal Age' },
    },
  };
}

const match = () =>
  soundTimeline(
    new Replay(
      replayData([
        { t: 1000, type: 'DE_QUEUE', player: 1, object_ids: [100], amount: 1, unit_id: 83 },
        { t: 2000, type: 'BUILD', player: 1, building_id: 70, object_ids: [101], x: 14, y: 14 },
        { t: 3000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 22 },
        { t: 4000, type: 'FLARE', player: 1, x: 5, y: 5, targets: [false, false, true] },
        { t: 90000, type: 'RESIGN', player: 2 },
      ]),
    ),
  );

test('a match gives its sounds in order, each with who hears it', () => {
  const sounds = match();
  assert.deepEqual(
    sounds.map((s) => [s.kind, s.scope, s.player]),
    [
      ['flare', 'player', 1],
      ['train', 'player', 1],
      ['built', 'player', 1],
      ['tech', 'player', 1],
      ['eliminated', 'all', 2],
    ],
  );
  assert.ok(sounds.every((s, i) => i === 0 || sounds[i - 1].t <= s.t));
  const built = sounds.find((s) => s.kind === 'built');
  assert.deepEqual([built.typeId, built.x, built.y], [70, 14, 14]);
  // The trained villager is never named again: the engine drops it, but nobody heard it fall.
  assert.equal(sounds.filter((s) => s.kind === 'die').length, 0);
});

test("a player's sounds are heard only with that player's view; flares by those they were sent to", () => {
  const sounds = match();
  const flare = sounds.find((s) => s.kind === 'flare');
  const train = sounds.find((s) => s.kind === 'train');
  const out = sounds.find((s) => s.kind === 'eliminated');
  assert.deepEqual(flare.to, [2]);
  assert.equal(hears(train, 1), true);
  assert.equal(hears(train, 2), false);
  assert.equal(hears(train, null), false);
  assert.equal(hears(flare, 2), true);
  assert.equal(hears(flare, 1), true);
  assert.equal(hears(out, null), true);
  assert.equal(hears(out, 1), true);
  assert.equal(hears({ scope: 'map', player: 2 }, 1), true);
  assert.equal(hears({ scope: 'player', player: 1, to: 'all' }, 2), true);
});

test('reaching an age is heard by everyone; the age research is not a technology sound', () => {
  const r = new Replay(replayData([{ t: 1000, type: 'RESEARCH', player: 1, object_ids: [100], technology_id: 101 }]));
  r.ageUps.set(1, [{ t: 50000, age: 2 }]);
  const sounds = soundTimeline(r);
  assert.deepEqual(sounds.filter((s) => s.kind === 'age_up').map((s) => [s.t, s.scope, s.player]), [[50000, 'all', 1]]);
  assert.equal(sounds.filter((s) => s.kind === 'tech').length, 0);
});

test('the first blow after a quiet while warns its player; villagers and buildings, the town', () => {
  const r = new Replay(replayData([]));
  const villager = r.units.find((u) => u.typeId === 83);
  villager.damage = [5000, 3, 6000, 6, 40000, 9];
  const sounds = soundTimeline(r).filter((s) => s.kind.endsWith('under_attack'));
  assert.deepEqual(sounds.map((s) => [s.t, s.kind, s.player]), [
    [5000, 'town_under_attack', 1],
    [40000, 'town_under_attack', 1],
  ]);
});

test('soundsAfter finds the first sound after a time', () => {
  const list = [{ t: 0 }, { t: 10 }, { t: 10 }, { t: 20 }];
  assert.equal(soundsAfter(list, -1), 0);
  assert.equal(soundsAfter(list, 0), 1);
  assert.equal(soundsAfter(list, 10), 3);
  assert.equal(soundsAfter(list, 25), 4);
});

test('blows: units standing and attacking whose blow began since the last frame, on screen', () => {
  const unit = (ms, activity = 'attack') => ({ ms, activityAt: () => activity });
  const replay = { swingAt: (u) => ({ ms: u.ms, dir: null }) };
  const s = (u, extra = {}) => ({ unit: u, typeId: 4, x: 1, y: 1, moving: false, ...extra });
  const state = {
    t: 1000,
    units: [s(unit(30)), s(unit(500)), s(unit(10, 'tree')), s(unit(5), { moving: true }), s(unit(5), { fading: 0.5 }), s(unit(5), { x: 99 })],
  };
  assert.equal(blowsBetween(replay, state, 900, (x) => x < 50).length, 1);
  assert.deepEqual(blowsBetween(replay, state, 1000), []);
});

test('the background of each ground: grass, woods, jungle, water, sand, snow', () => {
  const kind = (name, category) => ambienceOf({ name, category });
  assert.equal(kind('Grass', 'grass'), 'plains');
  assert.equal(kind('Forest', 'forest'), 'forest');
  assert.equal(kind('Bamboo', 'forest'), 'jungle');
  assert.equal(kind('Snow Forest', 'forest'), 'snow');
  assert.equal(kind('Water, Deep', 'deep_water'), 'ocean');
  assert.equal(kind('Water', 'water'), 'ocean');
  assert.equal(kind('Beach', 'sand'), 'ocean');
  assert.equal(kind('Shallows', 'shallows'), 'lake');
  assert.equal(kind('Desert, Sand', 'sand'), 'desert');
  assert.equal(ambienceOf(undefined), 'plains');
});

test('what most of the view shows decides the background; off the map does not count', () => {
  const replay = {
    data: { map: { size: 2, terrain: [10, 10, 10, 0] } },
    legend: { terrain: { 0: { name: 'Grass', category: 'grass' }, 10: { name: 'Forest', category: 'forest' } } },
  };
  assert.equal(ambienceAround(replay, [[0, 0], [1, 0], [1, 1], [9, 9], [-1, 0]]), 'forest');
  assert.equal(ambienceAround(replay, [[1.5, 1.5]]), 'plains');
  assert.equal(ambienceAround(replay, [[5, 5]]), null);
});

test('villagers working strike once per loop, each on its own beat; walking or idle ones do not', () => {
  const unit = (id, activity) => ({ id, player: 1, activityAt: () => activity });
  const s = (u, extra = {}) => ({ unit: u, x: 1, y: 1, moving: false, ...extra });
  const units = [s(unit(1, 'tree')), s(unit(2, 'gold')), s(unit(3, 'berries')), s(unit(4, 'tree'), { moving: true }), s(unit(5, 'build'))];
  const blows = new Map();
  for (let t = 100; t <= 15000; t += 100) {
    for (const w of workBetween({}, { t, units }, t - 100)) blows.set(w.kind, (blows.get(w.kind) ?? 0) + 1);
  }
  assert.deepEqual([...blows.keys()].sort(), ['build', 'gold', 'tree']);
  for (const n of blows.values()) assert.ok(n >= 9 && n <= 10, `${n} blows in 15 s`);
  assert.deepEqual(workBetween({}, { t: 5000, units }, 1000), []); // a jump: nothing
});

test('victory and defeat: when the losers resign, from the known result or the resignations', () => {
  const r = new Replay(replayData([{ t: 90000, type: 'RESIGN', player: 2 }]));
  assert.deepEqual(endingSounds(r).map((s) => [s.t, s.kind, s.player, s.scope]), [
    [90000, 'victory', 1, 'player'],
    [90000, 'defeat', 2, 'player'],
  ]);
  // Nobody resigned, but the online result is known: at the end of the recording.
  const open = new Replay(replayData([]));
  assert.equal(open.winners, null);
  assert.deepEqual(endingSounds(open).length, 0);
  assert.deepEqual(endingSounds(open, new Map([[1, false], [2, true]])).map((s) => [s.t, s.kind, s.player]), [
    [120000, 'defeat', 1],
    [120000, 'victory', 2],
  ]);
});

test('a unit cries out when its player deletes it, not when it falls in a fight', () => {
  const r = new Replay(replayData([]));
  const u = r.units.find((v) => v.typeId === 83);
  u.removedAt = 5000;
  u.fell = true;
  assert.equal(soundTimeline(r).filter((s) => s.kind === 'die').length, 0);
  u.fell = false;
  u.deleted = true;
  assert.deepEqual(soundTimeline(r).filter((s) => s.kind === 'die').map((s) => [s.t, s.scope, s.player]), [[5000, 'map', 1]]);
});

test("finding a herdable is its finder's own sound, not a monk's conversion", () => {
  const data = replayData([{ t: 60_000, type: 'MOVE', player: 1, object_ids: [101], x: 13, y: 10 }]);
  data.initial_objects.push({ id: 403, player: 0, type_id: 594, class_id: 70, x: 13, y: 10 });
  data.legend.objects[594] = { name: 'Sheep', category: 'animal' };
  const sounds = soundTimeline(new Replay(data));
  assert.equal(sounds.filter((s) => s.kind === 'convert').length, 0);
  assert.deepEqual(sounds.filter((s) => s.kind === 'herd').map((s) => [s.scope, s.player]), [['player', 1]]);
});
