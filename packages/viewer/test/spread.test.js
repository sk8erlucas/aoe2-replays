import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Spread } from '../src/spread.js';

const soldier = (id, x, y, more = {}) => ({
  unit: { id, player: 1, spawnT: 0, activityAt: () => more.doing ?? null }, typeId: 74, x, y, ...more,
});
const closest = (units) => Math.min(...units.flatMap((a, i) => units.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));

test('a group on one spot stands apart, around it', () => {
  const state = { t: 0, units: Array.from({ length: 30 }, (_, i) => soldier(i, 20, 20)) };
  const { units } = new Spread().apply(state);
  assert.ok(closest(units) > 0.25, String(closest(units)));
  assert.ok(units.every((u) => Math.hypot(u.x - 20, u.y - 20) <= 2.5));
  const middle = units.reduce((sum, u) => sum + u.x, 0) / 30;
  assert.ok(Math.abs(middle - 20) < 0.3, String(middle));
  assert.ok(state.units.every((u) => u.x === 20), 'the engine keeps its positions');
});

test('those with room, at work or of the map stay where they are', () => {
  const alone = soldier(1, 5, 5);
  const workers = [soldier(2, 9, 9, { doing: 'gold' }), soldier(3, 9, 9, { doing: 'gold' })];
  const { units } = new Spread().apply({ t: 0, units: [alone, ...workers] });
  assert.deepEqual(units.map((u) => [u.x, u.y]), [[5, 5], [9, 9], [9, 9]]);
});

test('nobody is pushed into a wall', () => {
  const spread = new Spread({ blocked: (x) => x >= 20.1 });
  const { units } = spread.apply({ t: 0, units: Array.from({ length: 12 }, (_, i) => soldier(i, 20, 20)) });
  assert.ok(units.every((u) => u.x < 20.1));
});

test('they slide to their place while it plays, and are there at once after a seek', () => {
  const pair = (t) => ({ t, units: a.map((u) => ({ ...u, x: t < 1000 ? u.x : 20 })) });
  const a = [soldier(1, 18, 20), soldier(2, 22, 20)];
  const spread = new Spread();
  spread.apply(pair(960));
  const first = closest(spread.apply(pair(1000)).units);
  assert.ok(first <= 2 * 0.06 + 1e-9, `40 ms later: ${first}`);
  let last;
  for (let t = 1040; t <= 2000; t += 40) last = closest(spread.apply(pair(t)).units);
  assert.ok(last > 0.35, String(last));
  assert.ok(closest(spread.apply(pair(60_000)).units) > 0.35);
});
