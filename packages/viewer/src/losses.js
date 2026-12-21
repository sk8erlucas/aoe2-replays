// How many units each player lost, and when, from what the game counted
// (object_totals, every few seconds). No DOM.
//
// A dead unit leaves a body that holds 300 of a "decay" resource, going down
// 1 a second (the game's data, the same for every land unit; ships leave none), and `held` adds up
// what a player's objects hold: each death shows as a jump of 300 that then
// fades. The rest of it (animals, what villagers carry) changes slowly: the
// base. See tasks/done/29-peleas-y-bajas.md for how well it agrees with the orders.

const BODY = 300; // and the seconds it lasts
const BASE_MAX = 3000;
// With nobody lost lately, a jump has to be this much of a body to be a death: what
// villagers carry also goes up and down, and was taken for deaths in the first minutes.
const QUIET_NEED = 0.8;

/** One player's losses: [{ from, to, n }], one per pair of consecutive counts (ms). */
export function lossIntervals(totals, player) {
  const out = [];
  let bodies = [];
  let base = 0;
  let last = null;
  for (const { t, players } of totals ?? []) {
    const held = players[player]?.held;
    if (held == null) continue;
    if (last == null) {
      base = held;
      last = t;
      continue;
    }
    bodies = bodies.filter((b) => t - b.t < BODY * 1000);
    const left = bodies.reduce((sum, b) => sum + b.n * (BODY - (t - b.t) / 1000), 0);
    const extra = held - left - base;
    const mid = (last + t) / 2;
    const fallen = extra / Math.max(1, BODY - (t - mid) / 1000);
    const n = !bodies.length && fallen < QUIET_NEED ? 0 : Math.max(0, Math.round(fallen));
    if (n) bodies.push({ t: mid, n });
    else base = Math.max(0, Math.min(Math.max(BASE_MAX, base), base + extra / 2));
    out.push({ from: last, to: t, n });
    last = t;
  }
  return out;
}

/**
 * Keeps one player's deaths in the simulation in step with the game's: at any
 * time, how many more are due and whether another one fits. Deaths the engine
 * couldn't place in their interval stay due.
 */
export class LossLedger {
  constructor(intervals) {
    this.intervals = intervals;
    this.i = 0;
    this.before = 0; // losses in the intervals already over
    this.dead = 0;
    this.scheduled = []; // times of deaths already set (from the orders), ahead of now
  }

  advance(now) {
    while (this.i < this.intervals.length && this.intervals[this.i].to <= now) this.before += this.intervals[this.i++].n;
    if (this.scheduled.some((t) => t <= now)) {
      const ahead = this.scheduled.filter((t) => t > now);
      this.dead += this.scheduled.length - ahead.length;
      this.scheduled = ahead;
    }
  }

  // Deaths left for the current interval, besides those already set in it.
  #left(x) {
    return this.before + x.n - this.dead - this.scheduled.filter((t) => t <= x.to).length;
  }

  /** Deaths due by now that the simulation hasn't had, nor has coming in this interval. */
  due(now) {
    const x = this.intervals[this.i];
    const part = x && now > x.from ? x.n * (now - x.from) / (x.to - x.from) : 0;
    const due = Math.floor(this.before + part) - this.dead;
    return x ? Math.min(due, this.#left(x)) : due;
  }

  /** Whether one more death fits by the end of the current interval. */
  get open() {
    const x = this.intervals[this.i];
    if (!x) return true; // past the last count: nothing to go by
    return this.#left(x) > 0;
  }
}

/**
 * Sets when each death the orders show happened (`fell`: id -> { from, to, t })
 * inside its window: where its player had losses, the tightest windows first.
 */
export function placeDeaths(fell, ownerOf, intervalsOf) {
  const used = new Map(); // interval -> deaths already placed in it
  for (const [id, f] of [...fell].sort((a, b) => (a[1].to - a[1].from) - (b[1].to - b[1].from))) {
    let best = null;
    let room = 0;
    for (const x of intervalsOf(ownerOf(id)) ?? []) {
      if (x.to <= f.from) continue;
      if (x.from >= f.to) break;
      const free = x.n - (used.get(x) ?? 0);
      if (free > room) {
        best = x;
        room = free;
      }
    }
    if (!best) continue;
    const k = (used.get(best) ?? 0) + 1;
    used.set(best, k);
    const from = Math.max(best.from, f.from);
    const to = Math.min(best.to, f.to);
    f.t = Math.round(from + (to - from) * (k / (best.n + 1)));
  }
}
