// What the game would let you hear, worked out from a replay: no DOM, the page
// plays it (apps/web, with the game's own sounds from tools/music/sounds.py).
//
// Each sound has a scope, as in the game:
// - 'all': every player hears it, wherever they look (someone reaching an age,
//   a wonder started, finished or destroyed, a player out of the game).
// - 'map': it happens somewhere on the map and is heard where you look (a unit
//   its player deletes, an animal brought down, a building collapsing, a
//   conversion, a blow). Units that fall in a fight have no sound of their own.
// - 'player': only its player hears it (a unit trained, a building finished, a
//   technology researched, a herdable found, under attack) or those it was sent
//   to (flares, tribute). The page plays them only for the player whose view is selected.
//
// Like everything the engine infers, the times are estimated: trained units come
// out when the engine thinks they do, and "under attack" follows its fights.

export const UNDER_ATTACK_COOLDOWN_MS = 25_000; // between two warnings to the same player (estimated)
const AGE_TECHS = new Set([101, 102, 103]);
const WONDER = /\bWonder\b/;
const NO_RUBBLE = /Farm|Pasture|Fish Trap/;

const at = (o, t) => (o.positionAt ? o.positionAt(t) : { x: o.x, y: o.y });

/**
 * Every sound of a replay, sorted by time: { t, kind, scope, player, typeId?, x?, y?, to? }.
 * `to`: who else hears a 'player' sound (flares, tribute). Kinds: train, built, destroyed,
 * die, convert, herd, tech, age_up, wonder_started, wonder_completed, wonder_destroyed,
 * eliminated, under_attack, town_under_attack, flare, relic, tribute, market_buy, market_sell.
 */
export function soundTimeline(replay) {
  const end = replay.duration;
  const out = [];
  const add = (e) => {
    if (e.t >= 0 && e.t <= end) out.push(e);
  };
  const hits = [];

  for (const u of replay.units) {
    if (u.player > 0 && u.key !== undefined && u.spawnT > 0 && !u.was) {
      add({ t: u.spawnT, kind: 'train', scope: 'player', player: u.player, typeId: u.typeId, ...at(u, u.spawnT) });
    }
    const herdable = replay.herdables.has(u);
    // A herdable found (or taken from another player): a sound of its own, not the monk's.
    if (herdable && u.was && u.player > 0) add({ t: u.spawnT, kind: 'herd', scope: 'player', player: u.player, typeId: u.typeId, ...at(u, u.spawnT) });
    if (u.converted && !herdable) {
      add({ t: u.removedAt, kind: 'convert', scope: 'map', player: u.player, typeId: u.typeAt(u.removedAt - 1), ...at(u, u.removedAt) });
    } else if (!u.converted) {
      // As in the game: a unit cries out when its player deletes it, not when it falls in a fight.
      const died = u.killedAt < Infinity ? u.killedAt : u.deleted ? u.removedAt : Infinity;
      if (died < Infinity && died > u.spawnT) add({ t: died, kind: 'die', scope: 'map', player: u.player, typeId: u.typeAt(died - 1), ...at(u, died) });
    }
    for (const trip of u.relicTrips ?? []) add({ t: trip.t0, kind: 'relic', scope: 'player', player: u.player, ...at(u, trip.t0) });
    if (u.player > 0 && u.damage) collectHits(u, replay.isVillager(u), hits);
  }

  for (const b of replay.buildings) {
    const name = replay.objectName(b.typeId) ?? '';
    const wonder = WONDER.test(name);
    const done = b.startT + b.buildTime;
    const finished = b.t > 0 && done < b.removedAt && (b.pausedAt == null || b.pausedAt >= done);
    if (b.player > 0 && finished) {
      add({ t: done, kind: 'built', scope: 'player', player: b.player, typeId: b.typeId, x: b.x, y: b.y });
      if (wonder) add({ t: done, kind: 'wonder_completed', scope: 'all', player: b.player, x: b.x, y: b.y });
    }
    if (b.player > 0 && wonder && b.t > 0 && b.startT < b.removedAt) add({ t: b.startT, kind: 'wonder_started', scope: 'all', player: b.player, x: b.x, y: b.y });
    // Rubble only from what was standing (a foundation nobody began leaves nothing).
    if (b.removedAt < Infinity && !b.replaced && b.removedAt > b.startT && !NO_RUBBLE.test(name)) {
      add({ t: b.removedAt, kind: wonder ? 'wonder_destroyed' : 'destroyed', scope: wonder ? 'all' : 'map', player: b.player, typeId: b.typeId, x: b.x, y: b.y });
    }
    if (b.player > 0 && b.damage) collectHits(b, true, hits);
  }

  const resigned = replay.resignedAt ?? new Map();
  for (const r of replay.researches ?? []) {
    const out = Math.min(end, resigned.get(r.player) ?? Infinity);
    if (!AGE_TECHS.has(r.techId) && r.t1 > r.t0 && r.t1 <= out) add({ t: r.t1, kind: 'tech', scope: 'player', player: r.player });
  }
  for (const a of replay.ageMarks()) add({ t: a.t, kind: 'age_up', scope: 'all', player: a.player });
  for (const [player, t] of resigned) add({ t, kind: 'eliminated', scope: 'all', player });

  for (const e of replay.data.timeline) {
    if (e.type === 'FLARE' && e.x != null) {
      add({ t: e.t, kind: 'flare', scope: 'player', player: e.player, x: e.x, y: e.y, to: e.targets ? listeners(e.targets) : 'all' });
    } else if (e.type === 'DE_TRIBUTE') {
      const target = Number(e.target_player_id);
      add({ t: e.t, kind: 'tribute', scope: 'player', player: e.player, to: Number.isFinite(target) ? [target] : [] });
    } else if (e.type === 'BUY' || e.type === 'SELL') {
      add({ t: e.t, kind: e.type === 'BUY' ? 'market_buy' : 'market_sell', scope: 'player', player: e.player });
    }
  }

  // "Under attack": the first blow a player takes after a quiet while. The game
  // says "your town" when it is a villager or a building.
  hits.sort((a, b) => a.t - b.t);
  const last = new Map();
  for (const h of hits) {
    if (h.t - (last.get(h.player) ?? -Infinity) < UNDER_ATTACK_COOLDOWN_MS) continue;
    last.set(h.player, h.t);
    add({ t: h.t, kind: h.town ? 'town_under_attack' : 'under_attack', scope: 'player', player: h.player, x: h.x, y: h.y });
  }

  return out.sort((a, b) => a.t - b.t);
}

// damage is [t, total, t, total, ...] (engine #logDamage): a blow is a step up.
function collectHits(obj, town, hits) {
  const log = obj.damage;
  for (let i = 0; i < log.length; i += 2) {
    if (log[i + 1] > (i ? log[i - 1] : 0)) hits.push({ t: log[i], player: obj.player, town, ...at(obj, log[i]) });
  }
}

function listeners(targets) {
  if (Array.isArray(targets)) return targets.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  return Object.keys(targets)
    .filter((k) => targets[k])
    .map(Number);
}

/** Whether the player whose view is selected (`listener`, or null for nobody's) hears this sound. */
export function hears(sound, listener) {
  if (sound.scope !== 'player') return true;
  if (listener == null) return false;
  if (sound.player === listener) return true;
  return sound.to === 'all' || (Array.isArray(sound.to) && sound.to.includes(listener));
}

/** Index of the first sound after t (binary search on a soundTimeline). */
export function soundsAfter(timeline, t) {
  let lo = 0;
  let hi = timeline.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timeline[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Blows struck between t0 (exclusive) and state.t by the units in `state` (from
 * stateAt) that `keep(x, y)` accepts (on screen): { typeId, x, y }. The same rule
 * the renderer uses to draw the attack: standing, not fading, attacking.
 */
export function blowsBetween(replay, state, t0, keep = () => true) {
  const t = state.t;
  const span = t - t0;
  const out = [];
  if (!(span > 0)) return out;
  for (const s of state.units) {
    if (s.moving || s.fading != null || !keep(s.x, s.y)) continue;
    const unit = s.unit;
    if (unit.activityAt(t) !== 'attack') continue;
    const swing = replay.swingAt(unit, t);
    if (swing && swing.ms >= 0 && swing.ms < span) out.push({ typeId: s.typeId, x: s.x, y: s.y });
  }
  return out;
}

/**
 * Background of a terrain (its legend entry: { name, category }): plains, forest,
 * jungle, ocean, lake, desert or snow, the game's sets of birds, wind and waves.
 */
export function ambienceOf(entry) {
  const name = entry?.name ?? '';
  const category = entry?.category ?? '';
  if (/Snow|Ice/i.test(name) || category === 'snow') return 'snow';
  if (category === 'deep_water' || /Deep|Medium/i.test(name)) return 'ocean';
  if (category === 'shallows' || /Shallow/i.test(name)) return 'lake';
  if (category === 'water' || /^Beach/i.test(name)) return 'ocean';
  if (category === 'forest') return /Jungle|Bamboo|Rainforest|Palm|Mangrove|Baobab/i.test(name) ? 'jungle' : 'forest';
  if (/Desert|Sand|Dune|Cracked/i.test(name) || category === 'sand') return 'desert';
  return 'plains';
}

/** The background most of these tiles call for ([x, y] in tile coordinates), or null if none is on the map. */
export function ambienceAround(replay, tiles) {
  const map = replay.data.map;
  const n = map?.size ?? 0;
  const legend = replay.legend?.terrain ?? {};
  const votes = new Map();
  for (const [x, y] of tiles) {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= n || ty >= n) continue;
    const id = map.terrain?.[ty * n + tx];
    if (id == null) continue;
    const kind = ambienceOf(legend[id]);
    votes.set(kind, (votes.get(kind) ?? 0) + 1);
  }
  let best = null;
  for (const [kind, count] of votes) if (!best || count > best[1]) best = [kind, count];
  return best?.[0] ?? null;
}

// Work the game gives a sound to: chopping, mining, building or repairing, and
// cutting up an animal. One blow per loop of the work graphic (WORK_MS, the game's
// 1.5 s for all of them), each villager on its own beat.
export const WORK_MS = 1500;
const WORK_KINDS = new Set(['tree', 'gold', 'stone', 'build', 'animal']);

/**
 * Villagers in `state` that `keep(x, y)` accepts whose work blow fell after t0:
 * { kind, x, y }, kind as in WORK_KINDS. When each blow falls is our own guess.
 */
export function workBetween(replay, state, t0, keep = () => true, periodMs = WORK_MS) {
  const t = state.t;
  const out = [];
  if (!(t > t0) || t - t0 > periodMs) return out;
  for (const s of state.units) {
    if (s.moving || s.fading != null || !(s.unit.player > 0)) continue;
    const kind = s.unit.activityAt(t);
    if (!WORK_KINDS.has(kind) || !keep(s.x, s.y)) continue;
    const phase = ((s.unit.id ?? s.unit.spawnT) * 7919) % periodMs;
    if (Math.floor((t + phase) / periodMs) > Math.floor((t0 + phase) / periodMs)) out.push({ kind, x: s.x, y: s.y });
  }
  return out;
}

/**
 * Victory or defeat, for each player whose result is known: `won` (the online
 * result, by player number) or else what the resignations tell (replay.winners).
 * A loser hears it when they resign (or at the end); a winner when the last of the
 * other side resigns (or at the end). Only that player hears it.
 */
export function endingSounds(replay, won = new Map()) {
  const winners = replay.winners;
  const result = (n) => won.get(n) ?? (winners ? winners.has(n) : null);
  const end = replay.duration;
  const out = [];
  const losersOut = [];
  for (const p of replay.players) if (result(p.number) === false) losersOut.push(replay.resignedAt.get(p.number) ?? Infinity);
  const lastLoser = losersOut.length ? Math.max(...losersOut) : Infinity;
  for (const p of replay.players) {
    const r = result(p.number);
    if (r == null) continue;
    const t = r ? Math.min(end, lastLoser) : Math.min(end, replay.resignedAt.get(p.number) ?? Infinity);
    out.push({ t, kind: r ? 'victory' : 'defeat', scope: 'player', player: p.number });
  }
  return out.sort((a, b) => a.t - b.t || a.player - b.player);
}
