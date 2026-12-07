// The minimap of a match as a PNG, for link previews: terrain and where each
// player starts, turned like in the game ((0, 0) is the left corner, x grows
// toward the top one). On the server there is no canvas, so it writes the pixels.
// No `@/` imports, so the tests can load it directly.
import { crc32, deflateSync } from "node:zlib";
import type { ReplayData } from "@aoe2-replays/shared";
import { PLAYER_COLORS, TERRAIN_COLORS } from "@aoe2-replays/viewer";

export const MINIMAP_SIZE = { width: 360, height: 180 };

const INK = [47, 38, 32];
const START_RADIUS = 6;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function chunk(type: string, body: Buffer): Buffer {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, "latin1");
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
  return out;
}

/** Null if the replay has no usable terrain. */
export function minimapPng(data: Pick<ReplayData, "game" | "map" | "legend">): Buffer | null {
  const { size: n, terrain } = data.map;
  if (!n || !Array.isArray(terrain) || terrain.length !== n * n) return null;
  const { width, height } = MINIMAP_SIZE;
  const stride = width * 4 + 1; // each row starts with its filter (0: none)
  const pixels = Buffer.alloc(stride * height);
  const paint = (px: number, py: number, color: number[]) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    const at = py * stride + 1 + px * 4;
    pixels.set(color, at);
    pixels[at + 3] = 255;
  };

  const colors = new Map<number, number[]>();
  const colorOf = (id: number) => {
    let color = colors.get(id);
    if (!color) {
      color = rgb(TERRAIN_COLORS[data.legend?.terrain?.[id]?.category ?? "grass"] ?? TERRAIN_COLORS.grass);
      colors.set(id, color);
    }
    return color;
  };
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const sum = ((px + 0.5) / width) * 2 * n; // x + y
      const diff = ((py + 0.5) / height - 0.5) * 2 * n; // y - x
      const x = Math.floor((sum - diff) / 2);
      const y = Math.floor((sum + diff) / 2);
      if (x >= 0 && y >= 0 && x < n && y < n) paint(px, py, colorOf(terrain[y * n + x]));
    }
  }

  for (const p of data.game.players) {
    if (!p.start) continue;
    const cx = Math.round(((p.start.x + p.start.y) / (2 * n)) * width);
    const cy = Math.round(((p.start.y - p.start.x) / (2 * n) + 0.5) * height);
    const color = rgb(PLAYER_COLORS[p.color_id] ?? "#999999");
    for (let dy = -START_RADIUS; dy <= START_RADIUS; dy++) {
      for (let dx = -START_RADIUS; dx <= START_RADIUS; dx++) {
        const distance = Math.hypot(dx, dy);
        if (distance <= START_RADIUS) paint(cx + dx, cy + dy, distance > START_RADIUS - 2 ? INK : color);
      }
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8); // 8 bits per channel, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
