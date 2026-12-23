// Birds (no DOM, so it is testable in Node). The map says where each one starts;
// the game has them wander over the map on their own, which no replay records. So
// this makes them glide in slow loops around that place: only how it looks.

// Object types of the map's birds (hawk, macaw, vultures, stork, falcon, crane, owl,
// raven, condor, flamingos).
export const BIRD_TYPES = new Set([96, 816, 917, 1028, 1056, 1305, 2026, 2490, 2578, 2593, 2596, 2742]);

export const BIRD_HEIGHT = 2.6; // how high they fly, in tile heights
const LOOP_MS = 26_000; // game time a loop takes

const at = (n) => {
  const v = Math.sin(n * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

/** Where a bird is at t: { x, y, dir: { dx, dy } }, within a few tiles of its start. */
export function birdAt({ x, y, id }, t, size) {
  const seed = id ?? x * 131 + y;
  const wide = 3 + at(seed) * 3;
  const long = 3 + at(seed + 1) * 3;
  const way = at(seed + 2) < 0.5 ? 1 : -1;
  const w = (Math.PI * 2) / LOOP_MS;
  const a = t * w * way + at(seed + 3) * Math.PI * 2;
  // Two turns that don't match, so the loop drifts instead of tracing one ellipse.
  const keep = (v) => Math.min(size - 0.5, Math.max(0.5, v));
  return {
    x: keep(x + Math.cos(a) * wide + Math.cos(a * 0.37) * 2),
    y: keep(y + Math.sin(a) * long + Math.sin(a * 0.37) * 2),
    dir: { dx: way * (-Math.sin(a) * wide - Math.sin(a * 0.37) * 0.74), dy: way * (Math.cos(a) * long + Math.cos(a * 0.37) * 0.74) },
  };
}
