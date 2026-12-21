// How far the viewer's engine is from what the game counted (object_totals).
//   node tools/measure/objects.mjs <parser output .json>...
// Run it before and after touching the engine. See tasks/done/28-datos-exactos-del-juego.md.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { exactBirths } from '../../packages/viewer/src/births.js';
import { Replay } from '../../packages/viewer/src/index.js';

const LAST_MS = 25 * 60_000; // later, the projectiles of the fights fill the count
const BIN_MS = 5 * 60_000;
const TC_PARTS = 4; // a town center is 5 objects for the game, 1 for the engine
const BODY_MS = 300_000; // what the dead leave behind is counted this long (the game's data; ships leave nothing)
const HERD_REACH = 9; // a herdable this close to a player's building counts as theirs (estimated)
const HERDABLE = /Sheep|Goat|Cow|Pig|Turkey|Goose|Llama|Buffalo|Alpaca|Capybara/i;

const gameData = JSON.parse(readFileSync(new URL('../../apps/web/public/sprites/game-data.json', import.meta.url), 'utf8'));
const at = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
const alive = (o, t) => (o.spawnT ?? o.t) <= t && o.removedAt > t;

// What a building keeps others out of, as [x0, y0, x1, y1]: farms can be walked
// on, gates opened, and a finished town center only fills a quarter of its place
// (the game's data; these replays are in the game's own coordinates).
const WALKED = /Farm|Fish Trap|Pasture|Mule Cart|Gate/;
function solidPart(r, b, t) {
  if (WALKED.test(r.objectName(b.typeId)) || b.startT > t || b.removedAt <= t) return null;
  if (b.typeId === 109 || (b.typeId === 621 && b.startT + b.buildTime <= t)) return [b.x, b.y - 2, b.x + 2, b.y];
  return [b.x - b.size / 2, b.y - b.size / 2, b.x + b.size / 2, b.y + b.size / 2];
}

const bins = new Map();
const deaths = { shown: 0, inside: 0, late: 0, never: 0 };
const stacked = { standing: 0, on: 0 };
const through = { standing: 0, stuck: 0, walking: 0, crossing: 0, carrying: 0, carried: 0 };
const projectiles = new Map(); // 10-minute bin -> [before, after, rendered shots]
const spots = new Map(); // 10-minute bin -> tiles between the mean x + y of a player's objects and the game's
const born = []; // ms between when an ID was created and when the engine has its unit come out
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
  // Births the game counted, every other one kept from the engine: does the unit
  // it gives that ID come out when it was created?
  const births = exactBirths(data);
  const half = new Replay(data, { gameData, births: () => births.filter((_, i) => i % 2 === 0) });
  for (const b of births.filter((_, i) => i % 2)) {
    const u = half.unitById.get(b.id);
    if (u?.key && half.ownerOfId.get(b.id) === b.player) born.push(Math.max(0, b.from - u.spawnT, u.spawnT - b.to));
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
  // Land units drawn inside a building they can't be in: standing, walking, and
  // villagers taking their load to a drop site (drawn in a straight line).
  for (let t = 5 * 60_000 + 700; t < r.duration; t += 15_000) {
    const taken = new Set();
    for (const b of r.buildings) {
      const part = solidPart(r, b, t);
      if (part) for (let x = Math.floor(part[0]); x < part[2]; x++) for (let y = Math.floor(part[1]); y < part[3]; y++) taken.add(x * 1000 + y);
    }
    for (const p of r.stateAt(t).units) {
      if (p.unit.player <= 0 || p.fading || (p.unit.nav && p.unit.nav === r.nav?.water)) continue;
      const inside = taken.has(Math.floor(p.x) * 1000 + Math.floor(p.y));
      through[p.trip ? 'carrying' : p.moving ? 'walking' : 'standing']++;
      if (inside) through[p.trip ? 'carried' : p.moving ? 'crossing' : 'stuck']++;
    }
  }
  const animal = (u) => r.objectCategory(u.typeId) === 'animal';
  const herd = r.units.filter((u) => animal(u) && HERDABLE.test(r.objectName(u.typeId)));

  let nextOrder = 0;
  for (const [i, { t, players }] of totals.entries()) {
    // Totals and orders both follow the game clock. Scan each order once.
    const from = totals[i - 1]?.t ?? t;
    while (nextOrder < data.timeline.length && data.timeline[nextOrder].t < from) nextOrder++;
    const ordersByPlayer = new Map();
    for (; nextOrder < data.timeline.length && data.timeline[nextOrder].t < t; nextOrder++) {
      const e = data.timeline[nextOrder];
      const orders = ordersByPlayer.get(e.player) ?? [];
      if (!ordersByPlayer.has(e.player)) ordersByPlayer.set(e.player, orders);
      orders.push(e);
    }
    const shots = new Map();
    for (const { player } of r.shotsAt(r.stateAt(t))) shots.set(player, (shots.get(player) ?? 0) + 1);
    const sums = new Map(); // player -> [sum of x + y, objects]
    const add = (player, x, y, n) => {
      const a = sums.get(player) ?? [0, 0];
      sums.set(player, [a[0] + n * (x + y), a[1] + n]);
    };
    for (const b of r.buildings) {
      if (b.player <= 0 || !alive(b, t)) continue;
      add(b.player, b.x, b.y, b.typeId === 109 || (b.typeId === 621 && b.startT + b.buildTime <= t) ? 1 + TC_PARTS : 1);
    }
    for (const u of r.units) {
      if (u.player <= 0 || !alive(u, t)) continue;
      const at = u.positionAt(t);
      add(u.player, at.x, at.y, 1);
    }
    // Bodies and rubble are objects of their player too, until they are gone.
    const remains = new Map(); // player -> how many
    const leave = (player, x, y) => {
      add(player, x, y, 1);
      remains.set(player, (remains.get(player) ?? 0) + 1);
    };
    for (const b of r.buildings) if (b.player > 0 && b.removedAt <= t && t < b.ruinUntil) leave(b.player, b.x, b.y);
    for (const u of r.units) {
      if (u.player <= 0 || !(u.fell || u.deleted) || u.dropped || u.removedAt <= u.spawnT) continue;
      if (u.removedAt > t || t >= u.removedAt + BODY_MS || r.isShip(u.typeId)) continue;
      const at = u.positionAt(u.removedAt);
      leave(u.player, at.x, at.y);
    }
    for (const [key, real] of Object.entries(players)) {
      const player = Number(key);
      if ((r.resignedAt.get(player) ?? Infinity) <= t) continue;

      const mine = sums.get(player);
      if (mine && real.count) {
        const bin = Math.min(4, Math.floor(t / 600_000));
        (spots.get(bin) ?? spots.set(bin, []).get(bin)).push(Math.abs(mine[0] / mine[1] - real.position_sum / 100 / real.count));
        const rendered = shots.get(player) ?? 0;
        const diff = mine[1] - real.count;
        (projectiles.get(bin) ?? projectiles.set(bin, []).get(bin)).push([diff, diff + rendered, rendered]);
      }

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
        bins.get(bin).push(units.length + buildings.length + TC_PARTS * centers.length + herded.length + (remains.get(player) ?? 0) - real.count);
      }

      // Walls: intervals where all that appeared is wall pieces (the type sum says so).
      const before = totals[i - 1]?.players[key];
      if (!before) continue;
      // A command carries the time of the last sync before it: `from` is in, `t` is not.
      const orders = ordersByPlayer.get(player) ?? [];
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
const part = (n, of) => `${((100 * n) / Math.max(1, of)).toFixed(2)}%`;
console.log(`Inside a building: ${part(through.stuck, through.standing)} of those standing (${through.standing}), ${part(through.crossing, through.walking)} of those walking (${through.walking}), ${part(through.carried, through.carrying)} of those taking a load (${through.carrying})`);
console.log(`Walls: ${walls.exact} of ${walls.intervals} intervals exact, ${walls.off} pieces off`);
console.log('Mean position (x + y) of the objects of a player, engine against game:');
for (const [bin, off] of [...spots].sort((a, b) => a[0] - b[0])) {
  off.sort((a, b) => a - b);
  console.log(`  min ${bin * 10}${bin === 4 ? ' on' : `-${bin * 10 + 10}`}: typical ${at(off, 0.5).toFixed(2)} tiles, p90 ${at(off, 0.9).toFixed(2)}`);
}
console.log('Objects, median engine minus game (without / with rendered projectiles; projectiles are an estimate):');
for (const [bin, rows] of [...projectiles].sort((a, b) => a[0] - b[0])) {
  const med = (i) => at(rows.map((row) => row[i]).sort((a, b) => a - b), 0.5);
  const visible = rows.filter(([, , shots]) => shots > 0).length;
  console.log(`  min ${bin * 10}${bin === 4 ? ' on' : `-${bin * 10 + 10}`}: ${med(0)} / ${med(1)}, ${visible} of ${rows.length} samples with rendered projectiles`);
}
born.sort((a, b) => a - b);
if (born.length) {
  const within = born.filter((ms) => ms <= 10_000).length;
  console.log(`IDs on the unit trained when they were created (${born.length}, kept from the engine): ${part(within, born.length)} within 10 s, p90 ${Math.round(at(born, 0.9) / 1000)} s`);
}
