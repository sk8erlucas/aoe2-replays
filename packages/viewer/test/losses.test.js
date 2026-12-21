import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LossLedger, lossIntervals, placeDeaths } from '../src/losses.js';

// Counts every 20 s: `deaths` as [second, how many], over `base` carried by the living.
function counts(deaths, { base = 500, until = 600 } = {}) {
  const out = [];
  for (let s = 20; s <= until; s += 20) {
    const bodies = deaths.reduce((sum, [at, n]) => sum + (at <= s ? n * Math.max(0, 300 - (s - at)) : 0), 0);
    out.push({ t: s * 1000, players: { 1: { held: base + bodies, count: 100 } } });
  }
  return out;
}

test('losses come out of the bodies, as they fade', () => {
  const found = lossIntervals(counts([[110, 3], [130, 10], [350, 1]]), 1).filter((x) => x.n);
  assert.deepEqual(found, [
    { from: 100_000, to: 120_000, n: 3 },
    { from: 120_000, to: 140_000, n: 10 },
    { from: 340_000, to: 360_000, n: 1 },
  ]);
  assert.deepEqual(lossIntervals(counts([]), 1).filter((x) => x.n), []);
  assert.deepEqual(lossIntervals(undefined, 1), []);
  assert.deepEqual(lossIntervals(counts([], { base: 4000 }), 1).filter((x) => x.n), [], 'a lot held is not a loss');
});

test('part of a body is a death only when others fell lately', () => {
  const at = (rows) => lossIntervals(rows.map(([s, held]) => ({ t: s * 1000, players: { 1: { held } } })), 1).filter((x) => x.n).map((x) => x.to / 1000);
  assert.deepEqual(at([[20, 500], [40, 690]]), [], 'villagers loaded: 190 more is not a body');
  assert.deepEqual(at([[20, 500], [40, 780]]), [40]);
  assert.deepEqual(at([[20, 500], [40, 790], [60, 960]]), [40, 60], 'in a fight, over half is');
});

test('the ledger says how many deaths are due and whether one more fits', () => {
  const ledger = new LossLedger([{ from: 0, to: 10_000, n: 2 }, { from: 10_000, to: 20_000, n: 0 }]);
  ledger.advance(5_000);
  assert.equal(ledger.due(5_000), 1);
  ledger.scheduled.push(8_000); // the orders already have one falling then
  ledger.dead = 1;
  assert.equal(ledger.open, false);
  ledger.advance(12_000);
  assert.equal(ledger.dead, 2);
  assert.equal(ledger.due(12_000), 0);
  ledger.advance(20_000);
  assert.equal(ledger.open, true, 'nothing to go by after the last count');
});

test('deaths the orders set later in the interval are not made up for before', () => {
  const ledger = new LossLedger([{ from: 0, to: 10_000, n: 2 }]);
  ledger.scheduled.push(7_000, 8_000);
  ledger.advance(5_000);
  assert.equal(ledger.due(5_000), 0);
  const more = new LossLedger([{ from: 0, to: 10_000, n: 4 }]);
  more.scheduled.push(8_000);
  more.advance(5_000);
  assert.equal(more.due(5_000), 2);
});

test('a death the orders show goes where its player had losses, inside its window', () => {
  const fell = new Map([[7, { from: 0, to: 60_000, t: 45_000 }], [8, { from: 0, to: 15_000, t: 7_500 }]]);
  const intervals = [{ from: 0, to: 20_000, n: 1 }, { from: 20_000, to: 40_000, n: 2 }, { from: 40_000, to: 60_000, n: 0 }];
  placeDeaths(fell, () => 1, () => intervals);
  assert.ok(fell.get(8).t > 0 && fell.get(8).t < 15_000);
  assert.ok(fell.get(7).t > 20_000 && fell.get(7).t < 40_000, String(fell.get(7).t));
});
