// Units don't stand on each other in the game: they push past one another. The
// replay only has where they were sent, so the engine leaves whole groups on one
// spot, and an army looks like a single soldier. This moves them apart, only for
// drawing (no DOM, so it is testable in Node): the engine's positions, and what is
// measured against the game, stay the same. Where each one ends up is an estimate.

import { DEFAULT_ROOM } from './crowd.js';

const SLACK = 0.95; // shoulders may touch
const ROUNDS = 10; // passes over the overlapping pairs
const FARTHEST = 2.5; // tiles a unit may end up from where the engine has it
const DRIFT = 1.5; // tiles per game second it slides at, so nobody jumps when a neighbour falls
const JUMP_MS = 2000; // a longer step than this is a seek: straight to their places
const CELL = 1.05; // tiles: as wide as the two widest units together
const TIE = 0.04; // tiles: tells apart units on the very same spot

export class Spread {
  /**
   * `roomOf(typeId)`: tiles a type takes from its centre.
   * `blocked(x, y, unit, t)`: whether it can't stand there.
   */
  constructor({ roomOf = () => DEFAULT_ROOM, blocked = () => false } = {}) {
    this.roomOf = roomOf;
    this.blocked = blocked;
    this.off = new Map(); // unit -> { x, y } from where the engine has it
    this.t = null;
  }

  /** The same state (Replay.stateAt) with its units apart; `apart`: how far each one was moved. */
  apply(state) {
    const { t } = state;
    const seek = this.t == null || t < this.t || t - this.t > JUMP_MS;
    const step = seek ? Infinity : (DRIFT * (t - this.t)) / 1000;
    this.t = t;
    const goals = this.#goals(state);
    const next = new Map();
    const units = state.units.map((s) => {
      // The fallen stay where they were seen falling.
      const was = seek ? null : this.off.get(s.unit);
      const goal = s.fading != null && was ? was : goals.get(s.unit) ?? { x: 0, y: 0 };
      let { x, y } = goal;
      // One that just showed up goes straight to its place.
      if (was) {
        const d = Math.hypot(goal.x - was.x, goal.y - was.y);
        if (d > step) {
          x = was.x + ((goal.x - was.x) * step) / d;
          y = was.y + ((goal.y - was.y) * step) / d;
        }
      }
      next.set(s.unit, { x, y });
      return x || y ? { ...s, x: s.x + x, y: s.y + y } : s;
    });
    this.off = next;
    return { ...state, units, apart: next };
  }

  // Only who walks, waits or fights: gatherers and builders have their spot at work.
  #loose({ unit, typeId, fading, flying, trip }, t) {
    if (unit.player <= 0 || typeId == null || fading != null || flying || trip) return false;
    const doing = unit.activityAt(t);
    return doing == null || doing === 'attack';
  }

  #goals(state) {
    const { t } = state;
    const bodies = [];
    for (const s of state.units) {
      if (!this.#loose(s, t)) continue;
      const angle = (((s.unit.id ?? s.unit.spawnT) * 2.399963) % (Math.PI * 2)); // golden angle: neighbours in ID go different ways
      bodies.push({ s, r: this.roomOf(s.typeId), x: s.x + Math.cos(angle) * TIE, y: s.y + Math.sin(angle) * TIE, pushed: false });
    }
    const cells = new Map();
    for (let round = 0; round < ROUNDS; round++) {
      cells.clear();
      let any = false;
      for (const b of bodies) {
        const cx = Math.floor(b.x / CELL);
        const cy = Math.floor(b.y / CELL);
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          for (let gy = cy - 1; gy <= cy + 1; gy++) {
            for (const o of cells.get(gx * 4096 + gy) ?? []) any = push(b, o) || any;
          }
        }
        const key = Math.floor(b.x / CELL) * 4096 + Math.floor(b.y / CELL);
        const cell = cells.get(key);
        if (cell) cell.push(b);
        else cells.set(key, [b]);
      }
      if (!any) break;
    }
    const goals = new Map();
    for (const b of bodies) if (b.pushed) goals.set(b.s.unit, this.#reach(b, t));
    return goals;
  }

  // As far that way as there is room to stand.
  #reach({ s, x, y }, t) {
    let dx = x - s.x;
    let dy = y - s.y;
    const d = Math.hypot(dx, dy);
    if (d > FARTHEST) {
      dx *= FARTHEST / d;
      dy *= FARTHEST / d;
    }
    const bad = (k) => this.blocked(s.x + dx * k, s.y + dy * k, s.unit, t);
    if (bad(0)) return { x: dx, y: dy }; // already somewhere odd: nothing to respect
    const steps = Math.ceil(Math.min(d, FARTHEST) / 0.25);
    for (let i = 1; i <= steps; i++) {
      if (!bad(i / steps)) continue;
      let free = (i - 1) / steps;
      let not = i / steps;
      for (let n = 0; n < 4; n++) {
        const mid = (free + not) / 2;
        if (bad(mid)) not = mid;
        else free = mid;
      }
      return { x: dx * free, y: dy * free };
    }
    return { x: dx, y: dy };
  }
}

// Two bodies too close move half of what is missing each, the lighter one more.
function push(a, b) {
  const room = (a.r + b.r) * SLACK;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const d2 = dx * dx + dy * dy;
  if (d2 >= room * room) return false;
  const d = Math.sqrt(d2);
  const ux = d > 1e-6 ? dx / d : 1;
  const uy = d > 1e-6 ? dy / d : 0;
  const share = b.r / (a.r + b.r);
  const gap = room - d;
  a.x += ux * gap * share;
  a.y += uy * gap * share;
  b.x -= ux * gap * (1 - share);
  b.y -= uy * gap * (1 - share);
  a.pushed = true;
  b.pushed = true;
  return gap > 0.01;
}
