// A player's opening as a step-by-step build order guide. No DOM.
//
// Each step is a moment in the match: what the villagers were doing then (the
// engine's estimate, see Replay#villagerJobsAt) and what the player ordered since
// the previous step, grouped (four villagers queued in a row are one line).
// Clicks are exact; the villagers' jobs (and so who moved from what to what) and
// the age arrivals without the game's notices are estimated.

import { ECONOMY_UNITS } from './analysis.js';

export const JOBS = ['food', 'wood', 'gold', 'stone', 'build'];
// What a villager gathers, by the engine's activity: finer than JOBS, as guides say it ("sheep to wood").
const SOURCES = { shepherd: 'herd', hunt: 'hunt', berries: 'berries', fish: 'fish', farm: 'farm', tree: 'wood', gold: 'gold', stone: 'stone' };
const AGE_TECHS = { 'Feudal Age': 2, 'Castle Age': 3, 'Imperial Age': 4 };
// What the guide lists: builds, queues and researches (not chat, deletions or what was taken out of a queue).
const KINDS = new Set(['build', 'queue', 'research']);

/**
 * Steps of one player's build order, chronological.
 *
 * - `every`: milliseconds between steps, or 'villager' for a step each time
 *   the player's villager count changes.
 * - `untilMs`: last moment covered (default: the end of the match or the
 *   player's resignation). The last step is always at that moment.
 * - `military`: false leaves out the military units queued.
 *
 * Each step: { t, age, villagers: { total, food, wood, gold, stone, build, idle },
 * changes: { food, wood, ... } (against the previous step), moves: [{ from, to,
 * amount }], actions: [{ t, kind, name, amount, age? }] }. kind is 'build',
 * 'queue', 'research', 'ageClick' (an age research clicked), 'age' (the age
 * reached; age: 2..4) or 'lure' (villagers sent to a boar or the like for the
 * first time). moves: what villagers gathered last by this step against by the
 * previous one, most first (only the net change: wood and then gold within a
 * step is one move to gold); from 'new' had gathered nothing by the previous
 * step. Building or standing in between doesn't count as a move.
 */
export function buildOrderSteps(replay, player, { every = 30_000, untilMs, military = true } = {}) {
  const end = Math.min(untilMs ?? Infinity, replay.duration, replay.resignedAt.get(player) ?? Infinity);
  const times = stepTimes(replay, player, every, end);

  const events = replay.log
    .filter((e) => e.player === player && KINDS.has(e.kind) && e.t <= end)
    .filter((e) => military || e.kind !== 'queue' || ECONOMY_UNITS.test(e.name ?? ''))
    .map((e) => ({ t: e.t, kind: e.kind === 'research' && AGE_TECHS[e.name] ? 'ageClick' : e.kind, name: e.name ?? '', amount: e.amount ?? e.segments ?? 1 }));
  for (const a of replay.ageUps.get(player) ?? []) {
    if (a.t <= end) events.push({ t: a.t, kind: 'age', name: '', amount: 1, age: a.age });
  }
  for (const l of replay.lures) {
    if (l.player === player && l.t <= end) events.push({ t: l.t, kind: 'lure', name: l.name, amount: 1 });
  }
  events.sort((a, b) => a.t - b.t);
  const villagers = replay.units.filter((u) => u.player === player && replay.isVillager(u));
  const lastSource = new Map();

  const steps = [];
  let previous = null;
  let e = 0;
  for (const t of times) {
    const actions = [];
    while (e < events.length && events[e].t <= t) addAction(actions, events[e++]);
    const jobs = replay.villagerJobsAt(t).get(player);
    const row = {
      total: jobs?.total ?? 0,
      food: jobs?.food ?? 0,
      wood: jobs?.wood ?? 0,
      gold: jobs?.gold ?? 0,
      stone: jobs?.stone ?? 0,
      build: jobs?.build ?? 0,
      // Standing, walking somewhere, fighting or garrisoned: not on a job.
      idle: (jobs?.idle ?? 0) + (jobs?.other ?? 0) + (jobs?.garrisoned ?? 0),
    };
    const changes = Object.fromEntries(JOBS.map((k) => [k, previous ? row[k] - previous[k] : 0]));
    steps.push({ t, age: replay.ageAt(player, t), villagers: row, changes, moves: movesAt(villagers, lastSource, t), actions });
    previous = row;
  }
  return steps;
}

// Updates `lastSource` (villager -> what it gathered last) to time t and says what changed.
function movesAt(villagers, lastSource, t) {
  const moves = new Map();
  for (const u of villagers) {
    if (u.spawnT > t || u.removedAt <= t || u.hiddenAt(t)) continue;
    const to = SOURCES[u.activities.findLast((a) => a.t0 <= t && a.t1 > a.t0 && SOURCES[a.kind])?.kind];
    const from = lastSource.get(u) ?? 'new';
    if (!to || to === from) continue;
    lastSource.set(u, to);
    const key = `${from}>${to}`;
    const same = moves.get(key);
    if (same) same.amount++;
    else moves.set(key, { from, to, amount: 1 });
  }
  return [...moves.values()].sort((a, b) => b.amount - a.amount);
}

/** The step showing at time t (the last one at or before it), or -1. */
export function stepIndexAt(steps, t) {
  let lo = 0;
  let hi = steps.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (steps[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// The last step is always `end` itself, so the orders after the last
// interval (or the last villager change) and an exact cutoff are not lost.
function stepTimes(replay, player, every, end) {
  const times = everyTimes(replay, player, every, end);
  if (times.at(-1) !== end) times.push(end);
  return times;
}

function everyTimes(replay, player, every, end) {
  if (every === 'villager') {
    // Births and losses of villagers: each moment the count changes, once.
    const moments = new Set([0]);
    for (const u of replay.units) {
      if (u.player !== player || !replay.isVillager(u) || u.removedAt <= u.spawnT) continue;
      if (u.spawnT > 0 && u.spawnT <= end) moments.add(u.spawnT);
      if (Number.isFinite(u.removedAt) && u.removedAt <= end) moments.add(u.removedAt);
    }
    return [...moments].sort((a, b) => a - b);
  }
  const step = Math.max(1000, every);
  const times = [];
  for (let t = 0; t <= end; t += step) times.push(t);
  return times;
}

// Repeats of the same order since the previous step are one line with their amounts added.
function addAction(actions, event) {
  const same = event.kind !== 'age' && actions.find((a) => a.kind === event.kind && a.name === event.name);
  if (same) same.amount += event.amount;
  else actions.push({ ...event });
}
