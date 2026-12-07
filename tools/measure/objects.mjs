// How far the viewer's engine is from what the game counted (object_totals).
//   node tools/measure/objects.mjs <parser output .json>...
// Run it before and after touching the engine. See tasks/done/28-datos-exactos-del-juego.md.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { Replay } from '../../packages/viewer/src/index.js';

const LAST_MS = 25 * 60_000; // later, bodies and projectiles of the fights fill the count
const BIN_MS = 5 * 60_000;
const TC_PARTS = 4; // a town center is 5 objects for the game, 1 for the engine
const HERD_REACH = 9; // a herdable this close to a player's building counts as theirs (estimated)
const HERDABLE = /Sheep|Goat|Cow|Pig|Turkey|Goose|Llama|Buffalo|Alpaca|Capybara/i;

const gameData = JSON.parse(readFileSync(new URL('../../apps/web/public/sprites/game-data.json', import.meta.url), 'utf8'));
const at = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
const alive = (o, t) => (o.spawnT ?? o.t) <= t && o.removedAt > t;

const bins = new Map();
const deaths = { shown: 0, inside: 0, late: 0, never: 0 };
const stacked = { standing: 0, on: 0 };
const walls = { intervals: 0, exact: 0, off: 0 };

for (const file of process.argv.slice(2)) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const totals = data.object_totals;
  if (!totals?.length) {
    console.log(`${basename(file)}: no object_totals, parse it again`);
    continue;
  }
  const started = performance.now();
  const r = new Replay(data, { gameData });
  console.log(`${basename(file)}: engine ${Math.round(performance.now() - started)} ms`);
  // Deaths the orders show (a soldier left out of its group), against an engine
  // that doesn't look at them: does it have them fall then, give or take 15 s?
  const blind = new Replay(data, { gameData, deathEvidence: false });
  for (const [id, window] of r.evidence.fell) {
    const u = blind.unitById.get(id);
    if (!u || u.player <= 0 || u.typeId == null || blind.isVillager(u)) continue;
    deaths.shown++;
    if (u.removedAt === Infinity) deaths.never++;
    else if (u.removedAt > window.to + 15_000) deaths.late++;
    else if (u.removedAt >= window.from - 15_000) deaths.inside++;
  }
  // Units attacking where they stand, and those on top of another one.
  for (let t = 15 * 60_000 + 700; t < r.duration; t += 15_000) {
    const still = r.stateAt(t).units.filter((s) => s.unit.player > 0 && !s.fading && !s.unit.positionAt(t).moving);
    const cells = new Map();
    const cell = (x, y) => Math.floor(x) * 1000 + Math.floor(y);
    for (const s of still) cells.set(cell(s.x, s.y), [...(cells.get(cell(s.x, s.y)) ?? []), s]);
    for (const s of still) {
      if (s.unit.activityAt(t) !== 'attack') continue;
      stacked.standing++;
      stacked.on += [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => cells.get(cell(s.x + i, s.y + j))
        ?.some((o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y) < 0.1)));
    }
  }
  const animal = (u) => r.objectCategory(u.typeId) === 'animal';
  const herd = r.units.filter((u) => animal(u) && HERDABLE.test(r.objectName(u.typeId)));

  for (const [i, { t, players }] of totals.entries()) {
    for (const [key, real] of Object.entries(players)) {
      const player = Number(key);
      if ((r.resignedAt.get(player) ?? Infinity) <= t) continue;

      if (t <= LAST_MS) {
        const buildings = r.buildings.filter((b) => b.player === player && alive(b, t));
        const centers = buildings.filter((b) => b.typeId === 109 || (b.typeId === 621 && b.startT + b.buildTime <= t));
        const units = r.units.filter((u) => u.player === player && !animal(u) && alive(u, t));
        const herded = herd.filter((u) => {
          if (!alive(u, t)) return false;
          const p = u.positionAt(t);
          return buildings.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < HERD_REACH);
        });
        const bin = Math.floor(t / BIN_MS);
        if (!bins.has(bin)) bins.set(bin, []);
        bins.get(bin).push(units.length + buildings.length + TC_PARTS * centers.length + herded.length - real.count);
      }

      // Walls: intervals where all that appeared is wall pieces (the type sum says so).
      const before = totals[i - 1]?.players[key];
      if (!before) continue;
      const from = totals[i - 1].t;
      // A command carries the time of the last sync before it: `from` is in, `t` is not.
      const orders = data.timeline.filter((e) => e.player === player && e.t >= from && e.t < t);
      const types = new Set(orders.filter((e) => e.type === 'WALL').map((e) => e.building_id));
      if (types.size !== 1 || orders.some((e) => e.type === 'BUILD' || e.type === 'DELETE')) continue;
      const pieces = real.count - before.count;
      if (real.type_sum - before.type_sum !== pieces * [...types][0]) continue;
      // A piece lost meanwhile (as far as the engine knows) hides a new one in the count.
      if (r.buildings.some((b) => b.typeId === [...types][0] && b.player === player && b.removedAt > from && b.removedAt <= t)) continue;
      const placed = r.buildings.filter((b) => b.line && b.player === player && b.t >= from && b.t < t).length;
      walls.intervals++;
      walls.exact += placed === pieces;
      walls.off += Math.abs(placed - pieces);
    }
  }
}

console.log('\nObjects, engine minus game:');
for (const [bin, diffs] of [...bins].sort((a, b) => a[0] - b[0])) {
  const signed = diffs.sort((a, b) => a - b);
  const abs = diffs.map(Math.abs).sort((a, b) => a - b);
  console.log(`  min ${bin * 5}-${bin * 5 + 5}: median ${at(signed, 0.5)}, p10 ${at(signed, 0.1)}, p90 ${at(signed, 0.9)}, typical error ${at(abs, 0.5)}`);
}
const share = (n) => `${((100 * n) / Math.max(1, deaths.shown)).toFixed(1)}%`;
console.log(`Deaths shown by the orders (${deaths.shown}): on time ${share(deaths.inside)}, late ${share(deaths.late)}, never ${share(deaths.never)}`);
console.log(`Attacking where they stand (${stacked.standing}): ${((100 * stacked.on) / Math.max(1, stacked.standing)).toFixed(1)}% on top of another unit`);
console.log(`Walls: ${walls.exact} of ${walls.intervals} intervals exact, ${walls.off} pieces off`);
