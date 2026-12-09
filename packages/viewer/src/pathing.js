// Paths around obstacles on the map's tile grid, for the engine (no DOM).
//
// Land units can't walk on water and avoid forests (they can go into one, at a
// cost: lumberjacks walk up to their tree) until the trees are cut down; ships
// stay on what they can sail: water, shallows and most beaches. Buildings and cliffs are walked around too, but at a cost rather
// than never crossed: when a building falls is an estimate, and an army that the
// replay shows inside a base must not be left outside a wall that had fallen.
// Each side has its own grid, since gates open only for their owner's. The game's
// own pathing is more elaborate.

// What a terrain is for walking, from its legend entry. "Water, Shallow" (the
// river of Highland) is water a unit can't cross; "Shallows" can be walked.
export function terrainKind(entry) {
  const name = entry?.name ?? '';
  const category = entry?.category ?? '';
  if (/Shallows|Bridge/i.test(name)) return 'shallows'; // "Water, Bridge" can be walked too
  if (category === 'water' || category === 'deep_water' || /^Water|Deep Water/i.test(name)) return 'water';
  if (category === 'shallows') return 'shallows';
  if (category === 'forest') return 'forest';
  return 'land';
}

// Terrains both ships and units go over, by ID (the game's data: shallows, rice
// farms, navigable ice, swamps and every beach not called "Non-Navigable").
const SHORES = new Set([
  2, 4, 26, 37, 51, 52, 53, 54, 55, 59, 63, 64, 65, 66, 67, 90, 91, 93, 94, 107, 108, 109, 111, 115,
]);

/** Whether only ships can be on each tile of a map (1), only land units (-1) or both (0). */
export function tileSides(map, legend) {
  const known = new Map();
  return Int8Array.from(map.terrain, (id) => {
    if (!known.has(id)) known.set(id, SHORES.has(id) ? 0 : terrainKind(legend?.[id]) === 'water' ? 1 : -1);
    return known.get(id);
  });
}

// Cost of a step into a forest tile, against 1 for open ground. Estimated: high
// enough that units go around a wood when the way round isn't much longer.
export const FOREST_COST = 6;
// The same for a tile with a building or a cliff: the way round is taken unless it
// is about this much longer. Estimated.
export const SOLID_COST = 30;
// Paths that would explore more tiles than this give up (straight line).
const MAX_EXPANDED = 60_000;
// How far from a click on something that can't be walked a unit ends up (tiles).
const NEAR = 12;
const SQRT2 = Math.SQRT2;
// Weighted A*: paths up to this much longer than the best, found far faster
// around woods (several times fewer tiles explored).
const HEURISTIC_WEIGHT = 2;
const CACHE_SIZE = 4000;

/** Costs per tile (0: blocked) for one kind of mover over a square map. */
export class NavGrid {
  constructor(size, cost, scratch = new Scratch(size * size)) {
    this.size = size;
    this.cost = cost; // Uint8Array, size * size
    this.ground = cost.slice(); // the same without what stands on it (see put)
    this.standing = new Uint8Array(size * size); // solid things per tile
    this.cache = new Map();
    this.scratch = scratch;
    this.bound = false; // ships: never off this grid, not even when there is no way
    this.parts = null; // see #partOf
  }

  /** Another side's grid: the same map as it is now, then its own. */
  fork() {
    const grid = new NavGrid(this.size, this.cost.slice(), this.scratch);
    grid.ground.set(this.ground);
    grid.standing.set(this.standing);
    grid.parts = this.parts ??= this.#split();
    return grid;
  }

  // Tiles with a way between them (an island, a lake) share a number; 0 for what
  // can't be crossed. What stands on them only makes them costlier.
  #split() {
    const n = this.size;
    const parts = new Uint16Array(n * n);
    const open = [];
    let last = 0;
    for (let first = 0; first < parts.length; first++) {
      if (parts[first] || !this.ground[first]) continue;
      parts[first] = ++last;
      open.push(first);
      while (open.length) {
        const i = open.pop();
        const x = i % n;
        // Corners aren't cut past a blocked tile (#search), so the four sides are enough.
        for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, i - n, i + n]) {
          if (j < 0 || j >= parts.length || parts[j] || !this.ground[j]) continue;
          parts[j] = last;
          open.push(j);
        }
      }
    }
    return parts;
  }

  #partOf(i) {
    this.parts ??= this.#split();
    return this.parts[i];
  }

  /** Whether a unit at (x0, y0) can get to (x1, y1), or next to it. */
  reaches(x0, y0, x1, y1) {
    const part = this.#partOf(this.#tile(x0, y0));
    return part > 0 && this.#nearestOpen(Math.floor(x1), Math.floor(y1), x0, y0, part) >= 0;
  }

  /** (x1, y1), or the nearest place to it a unit at (x0, y0) can walk to. */
  closest(x0, y0, x1, y1) {
    if (this.reaches(x0, y0, x1, y1)) return { x: x1, y: y1 };
    const part = this.#partOf(this.#tile(x0, y0));
    const i = part ? this.#nearestOpen(Math.floor(x1), Math.floor(y1), x0, y0, part, this.size) : -1;
    return i < 0 ? { x: x0, y: y0 } : center(i, this.size);
  }

  #tile(x, y) {
    const last = this.size - 1;
    return Math.min(last, Math.max(0, Math.floor(y))) * this.size + Math.min(last, Math.max(0, Math.floor(x)));
  }

  #refresh(i) {
    const cost = this.standing[i] && this.ground[i] ? SOLID_COST : this.ground[i];
    // A known way that gets worse is noticed when it is reused (path); a new one
    // isn't. Felled trees open ways all the time and little by little: those wait.
    if (this.cost[i] === SOLID_COST && cost < SOLID_COST) this.cache.clear();
    this.cost[i] = cost;
  }

  /** Something solid goes up on these tiles (`delta` 1) or is gone from them (-1). */
  put(tiles, delta) {
    for (const i of tiles) {
      this.standing[i] += delta;
      this.#refresh(i);
    }
  }

  /** The wood on this tile was cut down. */
  clearWood(i) {
    if (this.ground[i] !== FOREST_COST) return;
    this.ground[i] = 1;
    this.#refresh(i);
  }

  /** Indexes of the tiles whose middle is within (rx, ry) of (x, y). */
  tiles(x, y, rx, ry) {
    const out = [];
    const last = this.size - 1;
    for (let cy = Math.max(0, Math.ceil(y - ry - 0.5)); cy <= Math.min(last, Math.floor(y + ry - 0.5)); cy++) {
      for (let cx = Math.max(0, Math.ceil(x - rx - 0.5)); cx <= Math.min(last, Math.floor(x + rx - 0.5)); cx++) out.push(cy * this.size + cx);
    }
    return out;
  }

  /**
   * Grids for land units and ships from a replay's map, or null without terrain.
   * `wooded` (tile index -> boolean) says which forest tiles do have something
   * growing: the floor of some jungles is "forest" too, and open. All by default.
   */
  static fromMap(map, legend, wooded = () => true) {
    const size = map?.size;
    const terrain = map?.terrain;
    if (!size || !terrain || terrain.length !== size * size) return null;
    const kinds = new Map();
    const sides = tileSides(map, legend);
    const land = new Uint8Array(size * size);
    const water = new Uint8Array(size * size);
    for (let i = 0; i < terrain.length; i++) {
      let kind = kinds.get(terrain[i]);
      if (!kind) kinds.set(terrain[i], (kind = terrainKind(legend?.[terrain[i]])));
      land[i] = sides[i] > 0 ? 0 : kind === 'forest' && wooded(i) ? FOREST_COST : 1;
      water[i] = sides[i] >= 0 ? 1 : 0;
    }
    const grids = { land: new NavGrid(size, land), water: new NavGrid(size, water) };
    grids.water.bound = true;
    return grids;
  }

  costAt(x, y) {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= this.size || cy >= this.size) return 0;
    return this.cost[cy * this.size + cx];
  }

  /** Whether a unit can stand there: not water (land, for ships), a building or a cliff. */
  isOpen(x, y) {
    const c = this.costAt(x, y);
    return c > 0 && c < SOLID_COST;
  }

  /** Where a unit at (x, y) ends up when something solid goes up there. */
  stepOut(x, y) {
    const goal = this.#nearestOpen(Math.floor(x), Math.floor(y), x, y);
    return goal < 0 ? { x, y } : inTile(goal, this.size, x, y);
  }

  // True when the segment only crosses tiles at most `limit` costly (and none
  // blocked). The tiles it starts and ends in don't count: a lumberjack walks up
  // to a tree at the edge of the wood.
  #clear(x0, y0, x1, y1, limit) {
    const { size, cost } = this;
    const ok = (cx, cy) => {
      if (cx < 0 || cy < 0 || cx >= size || cy >= size) return false;
      const c = cost[cy * size + cx];
      return c !== 0 && c <= limit;
    };
    let cx = Math.floor(x0);
    let cy = Math.floor(y0);
    const ex = Math.floor(x1);
    const ey = Math.floor(y1);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    // How far along (0 to 1) the next tile edge is, each way.
    const stepX = sx ? 1 / Math.abs(dx) : Infinity;
    const stepY = sy ? 1 / Math.abs(dy) : Infinity;
    let nextX = sx ? (sx > 0 ? cx + 1 - x0 : x0 - cx) * stepX : Infinity;
    let nextY = sy ? (sy > 0 ? cy + 1 - y0 : y0 - cy) * stepY : Infinity;
    for (let left = Math.abs(ex - cx) + Math.abs(ey - cy); left > 0; left--) {
      if (Math.abs(nextX - nextY) < 1e-9) {
        // Right through a corner: both tiles beside it have to be clear.
        if (!ok(cx + sx, cy) || !ok(cx, cy + sy)) return false;
        cx += sx;
        cy += sy;
        nextX += stepX;
        nextY += stepY;
        left--;
      } else if (nextX < nextY) {
        cx += sx;
        nextX += stepX;
      } else {
        cy += sy;
        nextY += stepY;
      }
      if (cx === ex && cy === ey) return true;
      if (!ok(cx, cy)) return false;
    }
    return true;
  }

  /**
   * Waypoints from (x0, y0) to (x1, y1), the last one the target (or the nearest
   * reachable tile when the target can't be reached, like a unit sent into the
   * water stopping on the shore, or onto a building, next to it). A straight line
   * when nothing is in the way, or when there is no way at all (a unit on
   * another island got there somehow); a ship goes as near as its water gets.
   */
  path(x0, y0, x1, y1) {
    const startCost = this.costAt(x0, y0);
    const endCost = this.isOpen(x1, y1) ? this.costAt(x1, y1) : 0;
    // Nothing worse than where it starts or ends: straight there.
    if (endCost > 0 && this.#clear(x0, y0, x1, y1, Math.max(1, Math.min(startCost || 1, endCost)))) return [{ x: x1, y: y1 }];
    const n = this.size;
    let start = this.#tile(x0, y0);
    if (this.bound && !this.cost[start]) start = this.#nearestOpen(Math.floor(x0), Math.floor(y0), x0, y0, 0, n);
    if (start < 0) return [{ x: x0, y: y0 }];
    const part = this.#partOf(start);
    // Sent to another island: if its player can, it is there already (or will be).
    if (!this.bound && endCost > 0 && this.#partOf(this.#tile(x1, y1)) !== part) return [{ x: x1, y: y1 }];
    const goal = this.#nearestOpen(Math.floor(x1), Math.floor(y1), x0, y0, part, this.bound ? n : NEAR);
    if (goal < 0) {
      if (this.bound) return [center(start, n)];
      const shore = this.#nearestOpen(Math.floor(x1), Math.floor(y1), x0, y0); // another island's
      return [shore < 0 ? { x: x1, y: y1 } : center(shore, n)];
    }
    // The target itself if it can be stood on; next to a building, a group keeps its
    // places within the tile; at the shore, the middle of the last tile.
    const end = goal === this.#tile(x1, y1) ? { x: x1, y: y1 } : this.costAt(x1, y1) ? inTile(goal, n, x1, y1) : center(goal, n);
    if (goal === start) return [end];
    const key = start * n * n + goal;
    let known = this.cache.get(key);
    if (known === undefined || (known.cells && this.#costOf(known.cells) > known.cost)) {
      const cells = this.#search(start, goal);
      known = { cells, cost: cells ? this.#costOf(cells) : 0 };
      if (this.cache.size >= CACHE_SIZE) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(key, known);
    }
    if (!known.cells) return [{ x: x1, y: y1 }];
    const points = this.#smooth(x0, y0, known.cells);
    points[points.length - 1] = end;
    return points;
  }

  #costOf(cells) {
    let sum = 0;
    for (const i of cells) sum += this.cost[i];
    return sum;
  }

  // The tile itself if it can be stood on, else the closest one nearby that can
  // (or -1); around a building, on the side of (x0, y0). With `part`, only tiles of
  // that one (#partOf).
  #nearestOpen(cx, cy, x0, y0, part = 0, within = NEAR) {
    const n = this.size;
    cx = Math.min(n - 1, Math.max(0, cx));
    cy = Math.min(n - 1, Math.max(0, cy));
    const open = (i) => this.cost[i] > 0 && this.cost[i] < SOLID_COST && (!part || this.#partOf(i) === part);
    if (open(cy * n + cx)) return cy * n + cx;
    const solid = this.cost[cy * n + cx] > 0;
    let best = -1;
    let bestD = Infinity;
    let last = within;
    for (let r = 1; r <= last; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= n || y >= n || !open(y * n + x)) continue;
          const d = solid ? Math.hypot(x + 0.5 - x0, y + 0.5 - y0) + 1.5 * Math.hypot(dx, dy) : dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = y * n + x;
          }
        }
      }
      // The near side of a building can be a little farther from the click than another.
      if (best >= 0) last = Math.min(last, solid ? r + 2 : r);
    }
    return best;
  }

  // A* over 8 neighbours (no corner cutting past a blocked or solid tile). Tile indexes
  // from start to goal, or null if there is no way (or it is too far to look).
  #search(start, goal) {
    const n = this.size;
    const { cost } = this;
    const { g, from, seen, closed, heap } = this.scratch;
    const stamp = ++this.scratch.stamp;
    const gx = goal % n;
    const gy = (goal / n) | 0;
    const h = (x, y) => {
      const dx = Math.abs(x - gx);
      const dy = Math.abs(y - gy);
      return HEURISTIC_WEIGHT * (Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy));
    };
    heap.clear();
    seen[start] = stamp;
    g[start] = 0;
    from[start] = -1;
    heap.push(start, h(start % n, (start / n) | 0));
    let expanded = 0;
    while (heap.size) {
      const i = heap.pop();
      if (closed[i] === stamp) continue;
      closed[i] = stamp;
      if (i === goal) break;
      if (++expanded > MAX_EXPANDED && !this.bound) return null;
      const x = i % n;
      const y = (i / n) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= n) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= n) continue;
          const j = ny * n + nx;
          let c = cost[j];
          if (c === 0 || closed[j] === stamp) continue;
          if (dx && dy) {
            const beside = cost[y * n + nx];
            const other = cost[ny * n + x];
            if (beside === 0 || other === 0) continue;
            // Nor between the pieces of a diagonal wall.
            if (beside === SOLID_COST || other === SOLID_COST) c = SOLID_COST;
          }
          const ng = g[i] + c * (dx && dy ? SQRT2 : 1);
          if (seen[j] === stamp && ng >= g[j]) continue;
          seen[j] = stamp;
          g[j] = ng;
          from[j] = i;
          heap.push(j, ng + h(nx, ny));
        }
      }
    }
    if (closed[goal] !== stamp) return null;
    const cells = [];
    for (let i = goal; i !== -1; i = from[i]) cells.push(i);
    return cells.reverse();
  }

  // Keeps only the turns: skips ahead to the farthest tile in a straight line
  // that crosses nothing costlier than the path itself does there.
  #smooth(x0, y0, cells) {
    const n = this.size;
    const points = [];
    let at = { x: x0, y: y0 };
    let i = 0;
    while (i < cells.length - 1) {
      let limit = 1;
      let next = i + 1;
      for (let j = i + 1; j < cells.length; j++) {
        const c = this.cost[cells[j]];
        // Out of a building (or through a wall): what comes next is another leg, or
        // the straight line could cross any other building on the way.
        if (limit === SOLID_COST && c < SOLID_COST) {
          const p = center(cells[j], n);
          if (this.#clear(at.x, at.y, p.x, p.y, limit)) next = j;
          break;
        }
        limit = Math.max(limit, c);
        const p = center(cells[j], n);
        if (this.#clear(at.x, at.y, p.x, p.y, limit)) next = j;
        else if (j - next > 8) break;
      }
      at = center(cells[next], n);
      points.push(at);
      i = next;
    }
    if (!points.length) points.push(center(cells[cells.length - 1], n));
    return points;
  }
}

// Working arrays of a search, shared by the grids of one map.
class Scratch {
  constructor(n) {
    this.g = new Float32Array(n);
    this.from = new Int32Array(n);
    this.seen = new Uint32Array(n); // search stamp: tiles touched in the current search
    this.closed = new Uint32Array(n);
    this.stamp = 0;
    this.heap = new MinHeap();
  }
}

// The point of tile i that (x, y) is of its own tile.
function inTile(i, n, x, y) {
  return { x: (i % n) + (x - Math.floor(x)), y: Math.floor(i / n) + (y - Math.floor(y)) };
}

function center(i, n) {
  return { x: (i % n) + 0.5, y: Math.floor(i / n) + 0.5 };
}

class MinHeap {
  constructor() {
    this.items = new Int32Array(1024);
    this.keys = new Float64Array(1024);
    this.size = 0;
  }

  clear() {
    this.size = 0;
  }

  push(item, key) {
    if (this.size === this.items.length) {
      const items = new Int32Array(this.size * 2);
      const keys = new Float64Array(this.size * 2);
      items.set(this.items);
      keys.set(this.keys);
      this.items = items;
      this.keys = keys;
    }
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= key) break;
      this.items[i] = this.items[p];
      this.keys[i] = this.keys[p];
      i = p;
    }
    this.items[i] = item;
    this.keys[i] = key;
  }

  pop() {
    const { items, keys } = this;
    const size = --this.size;
    const top = items[0];
    const item = items[size];
    const key = keys[size];
    let i = 0;
    for (let c = 1; c < size; c = 2 * i + 1) {
      if (c + 1 < size && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= key) break;
      items[i] = items[c];
      keys[i] = keys[c];
      i = c;
    }
    items[i] = item;
    keys[i] = key;
    return top;
  }
}
