// The shape of the ground (no DOM, so it is testable in Node). The replay has one
// elevation level per tile; the game slopes the ground between tiles of different
// levels instead of leaving steps: the lower one climbs to the higher. Each corner of
// the grid is as high as the highest tile that meets at it, and a tile is two triangles
// between its corners. Checked against the height replays store for each object on a
// slope (12 000 of them): it is the game's, but for which way some tiles are split.

export const ELEVATION_UNITS = 0.5; // height of one elevation level, in tile heights (24 px of 48, in the game's data)

// Where the light comes from on the engine's map: the right of the screen, a bit
// from the back, like the shadows baked in the game's sprites (they fall to the left).
const LIGHT = [0.45, -0.89];

/**
 * How a tile with corners a (0, 0), b (1, 0), c (0, 1) and d (1, 1) folds: along b-c
 * (true) or a-d, whichever is lower.
 */
export function splitsAcross(a, b, c, d) {
  return b + c <= a + d;
}

export class Relief {
  /** `elevation`: a level per tile (y * size + x), or empty for flat ground. */
  constructor(size, elevation) {
    this.size = size;
    const n = size + 1;
    this.corners = new Float32Array(n * n);
    if (!elevation?.length) return;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let top = 0;
        for (const ty of [y - 1, y]) {
          for (const tx of [x - 1, x]) {
            if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
            top = Math.max(top, elevation[ty * size + tx] ?? 0);
          }
        }
        this.corners[y * n + x] = top * ELEVATION_UNITS;
      }
    }
  }

  /** Height of a corner of the grid; past the edge, that of the edge. */
  corner(x, y) {
    const n = this.size;
    const cx = x < 0 ? 0 : x > n ? n : x;
    const cy = y < 0 ? 0 : y > n ? n : y;
    return this.corners[cy * (n + 1) + cx];
  }

  /** Height of the ground at any point. */
  at(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const a = this.corner(xi, yi);
    const b = this.corner(xi + 1, yi);
    const c = this.corner(xi, yi + 1);
    const d = this.corner(xi + 1, yi + 1);
    if (splitsAcross(a, b, c, d)) {
      return fx + fy <= 1 ? a + (b - a) * fx + (c - a) * fy : d + (c - d) * (1 - fx) + (b - d) * (1 - fy);
    }
    return fx >= fy ? a + (b - a) * fx + (d - b) * fy : a + (c - a) * fy + (d - c) * fx;
  }

  /** How much more (above 0) or less light than flat ground a tile gets, in height per tile. */
  light(x, y) {
    const a = this.corner(x, y);
    const b = this.corner(x + 1, y);
    const c = this.corner(x, y + 1);
    const d = this.corner(x + 1, y + 1);
    // Downhill, along each axis, towards the light.
    return -((b + d - a - c) / 2) * LIGHT[0] - ((c + d - a - b) / 2) * LIGHT[1];
  }
}
