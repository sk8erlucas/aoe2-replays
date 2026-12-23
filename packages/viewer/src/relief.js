// The shape of the ground (no DOM, so it is testable in Node). The replay has one
// elevation level per tile; the game slopes the ground between tiles of different
// levels instead of leaving steps. Here each corner of the grid takes the mean of
// the tiles that meet at it, and the ground in between is interpolated.

export const ELEVATION_UNITS = 0.25; // height of one elevation level, in tile heights

// Where the light comes from on the engine's map: the right of the screen, a bit
// from the back, like the shadows baked in the game's sprites (they fall to the left).
const LIGHT = [0.45, -0.89];

// The same every time for a grid point, in [0, 1).
function noise(x, y, salt) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(salt + 1, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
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
        let sum = 0;
        let count = 0;
        for (const ty of [y - 1, y]) {
          for (const tx of [x - 1, x]) {
            if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
            sum += elevation[ty * size + tx] ?? 0;
            count++;
          }
        }
        this.corners[y * n + x] = (sum / count) * ELEVATION_UNITS;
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
    const top = this.corner(xi, yi) * (1 - fx) + this.corner(xi + 1, yi) * fx;
    const bottom = this.corner(xi, yi + 1) * (1 - fx) + this.corner(xi + 1, yi + 1) * fx;
    return top * (1 - fy) + bottom * fy;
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

/**
 * Where a point of the terrain borders goes so they look irregular, as the game's
 * blend masks do, instead of following the tiles: always the same for the same
 * point, so neighbouring tiles (and neighbouring pieces of ground) still meet.
 * (gx, gy) in half tiles; returns tiles.
 */
export function ragged(gx, gy, amount) {
  return [gx / 2 + (noise(gx, gy, 0) - 0.5) * 2 * amount, gy / 2 + (noise(gx, gy, 1) - 0.5) * 2 * amount];
}
