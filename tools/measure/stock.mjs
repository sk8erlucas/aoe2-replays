// How far the viewer's estimate of each player's resources is from the game's
// totals (resource_totals), before it is corrected to them every sync.
//   node tools/measure/stock.mjs [-v] <parser output .json>...
// -v also prints each player. Run it before and after touching gather rates,
// costs or trade. See tasks/done/42-economia-y-peleas.md.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { Replay } from '../../packages/viewer/src/index.js';

const BIN_MS = 10 * 60_000;
const LAST_BIN = 4; // 40 minutes on
const gameData = JSON.parse(readFileSync(new URL('../../apps/web/public/sprites/game-data.json', import.meta.url), 'utf8'));

const files = process.argv.slice(2).filter((a) => a !== '-v');
const verbose = files.length < process.argv.length - 2;
const bins = new Map();
let refused = 0;
for (const file of files) {
  const replay = new Replay(JSON.parse(readFileSync(file, 'utf8')), { gameData });
  refused += replay.units.filter((u) => u.unaffordable).length;
  for (const player of replay.players) {
    let last = 0;
    let net = 0;
    for (const s of replay.stock?.get(player.number) ?? []) {
      if ((replay.resignedAt.get(player.number) ?? Infinity) <= s.t) break;
      const i = Math.min(LAST_BIN, Math.floor(s.t / BIN_MS));
      if (!bins.has(i)) bins.set(i, { off: [], sum: 0, minutes: 0 });
      const bin = bins.get(i);
      bin.off.push(Math.abs(s.drift));
      bin.sum += s.drift;
      bin.minutes += (s.t - last) / 60_000;
      net += s.drift;
      last = s.t;
    }
    if (verbose && last) console.log(`${basename(file)} player ${player.number}, civ ${player.civilization_id}: ${(net / (last / 60_000)).toFixed(0)} per minute`);
  }
}

console.log('Resources, game minus estimate, at each sync:');
for (const [i, { off, sum, minutes }] of [...bins].sort((a, b) => a[0] - b[0])) {
  off.sort((a, b) => a - b);
  const mean = off.reduce((a, b) => a + b, 0) / off.length;
  console.log(`  min ${i * 10}${i === LAST_BIN ? ' on' : `-${i * 10 + 10}`}: typical ${off[off.length >> 1].toFixed(0)}, mean ${mean.toFixed(0)}, net per player and minute ${(sum / minutes).toFixed(0)}`);
}
console.log(`Units taken as refused (not enough resources): ${refused}`);
