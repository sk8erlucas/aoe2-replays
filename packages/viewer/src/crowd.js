// Room units take up in a fight (no DOM): where each one stands, or is about to,
// so that the next one takes a free spot around the target instead of the same
// one. How wide a unit is comes from the game (r in game-data.json); which spot
// it takes is an estimate.

export const DEFAULT_ROOM = 0.2; // tiles from the centre: infantry, archers and villagers
const CELL = 2; // tiles: wider than any two units together
const SLACK = 0.95; // shoulders may touch
const FARTHEST = 4; // tiles around the wanted spot to look in

export class Crowd {
  constructor(size) {
    this.n = Math.ceil(size / CELL) + 1;
    this.cells = Array.from({ length: this.n * this.n }, () => []);
    this.used = [];
  }

  clear() {
    for (const i of this.used) this.cells[i].length = 0;
    this.used.length = 0;
  }

  #axis(v) {
    return Math.min(this.n - 1, Math.max(0, Math.floor(v / CELL)));
  }

  /** `unit`, not in yet, is at (x, y) and takes `r` tiles around. */
  add(unit, x, y, r) {
    const i = this.#axis(x) * this.n + this.#axis(y);
    if (!this.cells[i].length) this.used.push(i);
    this.cells[i].push({ unit, x, y, r });
    unit.crowdCell = i;
  }

  /** `unit` leaves its spot for (x, y). */
  move(unit, x, y, r) {
    const cell = this.cells[unit.crowdCell];
    const k = cell ? cell.findIndex((o) => o.unit === unit) : -1;
    if (k >= 0) cell.splice(k, 1);
    this.add(unit, x, y, r);
  }

  /** Nobody but `unit` in the way at (x, y). */
  free(unit, x, y, r) {
    const cx = this.#axis(x);
    const cy = this.#axis(y);
    for (let gx = Math.max(0, cx - 1); gx <= Math.min(this.n - 1, cx + 1); gx++) {
      for (let gy = Math.max(0, cy - 1); gy <= Math.min(this.n - 1, cy + 1); gy++) {
        for (const o of this.cells[gx * this.n + gy]) {
          const room = (o.r + r) * SLACK;
          if (o.unit !== unit && (o.x - x) ** 2 + (o.y - y) ** 2 < room * room) return false;
        }
      }
    }
    return true;
  }

  /** The free spot nearest to (x, y) that `fits`, or null if there is none around. */
  spot(unit, x, y, r, fits) {
    if (fits(x, y) && this.free(unit, x, y, r)) return { x, y };
    for (let d = r; d <= FARTHEST; d += r) {
      const around = Math.ceil((2 * Math.PI * d) / (1.5 * r));
      for (let k = 0; k < around; k++) {
        const angle = (2 * Math.PI * k) / around;
        const px = x + Math.cos(angle) * d;
        const py = y + Math.sin(angle) * d;
        if (fits(px, py) && this.free(unit, px, py, r)) return { x: px, y: py };
      }
    }
    return null;
  }
}
