// How the ground of one tile spills over its neighbours, with the game's own masks
// (tools/sprites/terrain.py). No DOM, so it is testable in Node.
//
// Between two terrains, the one with the higher priority covers part of the other's
// tile. How much comes from a sheet of 8 x 8 tiles that draws a patch of terrain and
// its surroundings: the outer ring are the tiles next to it, one side or corner each.
// The terrain's own mask then breaks that edge up (blades of grass, clods, foam).

export const CELL = 32; // texels per tile side in the sheets and masks
const SHEET = 8; // tiles per side of a sheet
const MASK = 4; // tiles until a mask repeats

// The eight neighbours, one bit each, and where the sheet shows a tile with the patch on
// that side: a straight run of three tiles of that edge (the rest have notches), or a corner.
export const AROUND = [
  { dx: 1, dy: 0, cell: (x, y) => [0, 1 + (y % 3)] },
  { dx: -1, dy: 0, cell: (x, y) => [7, 3 + (y % 3)] },
  { dx: 0, dy: 1, cell: (x) => [1 + (x % 3), 0] },
  { dx: 0, dy: -1, cell: (x) => [3 + (x % 3), 7] },
  { dx: 1, dy: 1, cell: () => [0, 0] },
  { dx: -1, dy: 1, cell: () => [7, 0] },
  { dx: 1, dy: -1, cell: () => [0, 7] },
  { dx: -1, dy: -1, cell: () => [7, 7] },
];

/**
 * Opacity (0..255, CELL x CELL) of a terrain over tile (x, y), which has it on the sides
 * in `sides` (bits of AROUND). `sheet` and `mask` (or null) are grey levels, row by row.
 */
export function spill(sheet, mask, sides, x, y) {
  const out = new Uint8ClampedArray(CELL * CELL);
  AROUND.forEach(({ cell }, bit) => {
    if (!(sides & (1 << bit))) return;
    const [cx, cy] = cell(x, y);
    for (let j = 0; j < CELL; j++) {
      const row = (cy * CELL + j) * SHEET * CELL + cx * CELL;
      for (let i = 0; i < CELL; i++) out[j * CELL + i] = Math.max(out[j * CELL + i], sheet[row + i]);
    }
  });
  if (mask) {
    const mx = (x % MASK) * CELL;
    const my = (y % MASK) * CELL;
    for (let j = 0; j < CELL; j++) {
      for (let i = 0; i < CELL; i++) {
        const at = j * CELL + i;
        out[at] = out[at] * 2 - 255 + mask[(my + j) * MASK * CELL + mx + i];
      }
    }
  }
  return out;
}

/** What spills over tile (x, y), lowest priority first: [[terrain id, sides], ...]. */
export function spillsOver(terrain, size, x, y, priority) {
  const own = priority(terrain[y * size + x]);
  let found = null;
  for (let bit = 0; bit < AROUND.length; bit++) {
    const nx = x + AROUND[bit].dx;
    const ny = y + AROUND[bit].dy;
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
    const id = terrain[ny * size + nx];
    if (!(priority(id) > own)) continue;
    found ??= new Map();
    found.set(id, (found.get(id) ?? 0) | (1 << bit));
  }
  return found ? [...found].sort((a, b) => priority(a[0]) - priority(b[0])) : [];
}
