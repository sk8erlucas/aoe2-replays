// Fire, smoke and dust, drawn by us: the game's own are particles, not sprites that
// could be extracted. Everything comes from the game time and a seed, so the same
// moment always looks the same (pausing, seeking and the video export included).

const PUFF_PX = 64;
const puffs = new Map(); // colour -> a soft round blob of it

function puff(color) {
  let canvas = puffs.get(color);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = PUFF_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const r = PUFF_PX / 2;
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, `rgba(${color},1)`);
    g.addColorStop(0.45, `rgba(${color},0.55)`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, PUFF_PX, PUFF_PX);
    puffs.set(color, canvas);
  }
  return canvas;
}

const noise = (seed, i) => {
  const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

function blob(ctx, color, x, y, rx, ry, alpha) {
  const img = alpha > 0.01 && puff(color);
  if (!img) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(img, x - rx, y - ry, rx * 2, ry * 2);
}

/** How badly a building burns for the share of its hit points left: 0 (not at all) to 3, as in the game. */
export function fireLevel(health) {
  return health >= 0.75 ? 0 : health >= 0.5 ? 1 : health >= 0.25 ? 2 : 3;
}

/** A column of smoke rising from (x, y), `size` px wide at its foot. */
export function drawSmoke(ctx, x, y, size, t, seed, strength = 1) {
  const n = 7;
  const life = 3600;
  for (let i = 0; i < n; i++) {
    const p = (t / life + noise(seed, 0) + i / n) % 1;
    const grow = size * (0.75 + p * 1.5);
    const sway = Math.sin((p + noise(seed, i)) * 6) * size * 0.2;
    blob(ctx, i % 2 ? '46,42,40' : '92,88,84', x + p * size * 1.6 + sway, y - p * size * 5, grow, grow, strength * Math.min(1, p * 6) * (1 - p));
  }
}

/** Flames `size` px high at (x, y). */
export function drawFlames(ctx, x, y, size, t, seed) {
  const n = 12;
  const life = 780;
  ctx.save();
  blob(ctx, '255,120,30', x, y - size * 0.3, size * 0.9, size * 0.7, 0.28 + 0.06 * Math.sin(t / 90 + seed));
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const p = (t / life + i / n + noise(seed, i) * 0.4) % 1;
    const side = (noise(seed, i + 20) - 0.5) * size * 0.75 * (1 - p * 0.7);
    const w = size * (0.3 - p * 0.2);
    const color = p < 0.3 ? '255,205,95' : p < 0.65 ? '255,130,30' : '200,55,15';
    blob(ctx, color, x + side + Math.sin(t / 160 + i * 2 + seed) * size * 0.06, y - p * size, w, w * 1.8, 0.95 * (1 - p * 0.8));
  }
  ctx.restore();
}

/** The dust of something coming down, `p` from 0 to 1. */
export function drawDust(ctx, x, y, size, p, seed) {
  for (let i = 0; i < 12; i++) {
    const a = noise(seed, i) * Math.PI * 2;
    const far = size * (0.25 + 0.6 * Math.sqrt(p)) * (0.5 + noise(seed, i + 30) * 0.5);
    const r = size * (0.2 + p * 0.28);
    blob(ctx, '150,136,116', x + Math.cos(a) * far, y + Math.sin(a) * far * 0.5 - p * size * 0.35, r, r * 0.8, 0.5 * (1 - p));
  }
}

/** A stone hitting the ground at (x, y), p 0..1 of the way through: a burst of dust and chips thrown up. */
export function drawImpact(ctx, x, y, size, p, seed) {
  for (let i = 0; i < 9; i++) {
    const a = noise(seed, i) * Math.PI * 2;
    const far = size * 0.7 * Math.sqrt(p) * (0.3 + noise(seed, i + 30) * 0.7);
    const r = size * (0.3 + p * 0.3);
    blob(ctx, '172,152,122', x + Math.cos(a) * far, y + Math.sin(a) * far * 0.5 - p * size * 0.4, r, r * 0.75, 0.75 * (1 - p));
  }
  ctx.fillStyle = '#4a3d2e';
  ctx.globalAlpha = Math.min(1, 2 * (1 - p));
  const chip = Math.max(1.5, size * 0.07);
  for (let i = 0; i < 8; i++) {
    const a = noise(seed, i + 60) * Math.PI * 2;
    const far = size * p * (0.6 + noise(seed, i + 90) * 0.7);
    const up = size * (0.8 + noise(seed, i + 120) * 1.2) * 4 * p * (1 - p) * 0.6;
    ctx.fillRect(x + Math.cos(a) * far, y + Math.sin(a) * far * 0.5 - up, chip, chip);
  }
}
