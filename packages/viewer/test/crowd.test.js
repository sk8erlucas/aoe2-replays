import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Crowd } from '../src/crowd.js';
import { Replay } from '../src/engine.js';

test('the nearest free spot, not one already taken', () => {
  const crowd = new Crowd(40);
  const [a, b] = [{}, {}];
  crowd.add(a, 10, 10, 0.2);
  assert.equal(crowd.free(a, 10, 10, 0.2), true, 'its own spot');
  assert.equal(crowd.free(b, 10.3, 10, 0.2), false);
  const spot = crowd.spot(b, 10, 10, 0.2, () => true);
  const d = Math.hypot(spot.x - 10, spot.y - 10);
  assert.ok(d >= 0.38 && d <= 0.6, `${d} tiles away`);
  assert.equal(crowd.spot(b, 10, 10, 0.2, () => false), null);
  crowd.move(a, 20, 20, 0.2);
  assert.deepEqual(crowd.spot(b, 10, 10, 0.2, () => true), { x: 10, y: 10 });
});

// Twelve militia coming from the same side at one enemy, or at a house.
function assault(target) {
  const ids = Array.from({ length: 12 }, (_, i) => 101 + i);
  return new Replay({
    game: { duration_ms: 60_000, players: [1, 2].map((n) => ({ number: n, name: `P${n}`, color_id: n, team_id: n + 1, start: { x: 5, y: 5 } })) },
    map: { size: 40, terrain: [], elevation: [] },
    initial_objects: [
      ...ids.map((id) => ({ id, player: 1, type_id: 74, class_id: 70, x: 10, y: 20 })),
      { id: 201, player: 2, class_id: 70, x: 20, y: 20, ...target },
    ],
    timeline: [{ t: 0, type: 'ORDER', player: 1, object_ids: ids, target_id: 201, x: 20, y: 20 }],
    chat: [],
    legend: { objects: { 74: { name: 'Militia', category: 'unit' }, 75: { name: 'Champion', category: 'unit' }, 70: { name: 'House', category: 'building' } } },
  }, { gameData: {
    units: {
      74: { speed: 1, class: 6, los: 4, r: 0.2, train: [], hp: 40, arm: [[4, 0]], atk: [[4, 4]], reload: 2, range: 0 },
      75: { speed: 1, class: 6, los: 4, r: 0.2, train: [], hp: 90_000, arm: [[4, 0]], reload: 2, range: 0 },
    },
    buildings: { 70: { size: 2, buildTime: 25, hp: 90_000, arm: [[4, 0]] } },
  } });
}

for (const [name, target, reach] of [['a unit', { type_id: 75 }, 1.8], ['a building', { type_id: 70, class_id: 80 }, 2.8]]) {
  test(`attackers of ${name} each take a spot around it`, () => {
    const at = assault(target).stateAt(40_000).units.filter((u) => u.unit.player === 1);
    assert.equal(at.length, 12);
    for (const [i, a] of at.entries()) {
      assert.ok(Math.hypot(a.x - 20, a.y - 20) <= reach, 'within reach');
      for (const b of at.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 0.37, 'not on top of each other');
    }
  });
}
