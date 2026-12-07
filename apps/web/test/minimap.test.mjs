import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { PLAYER_COLORS, TERRAIN_COLORS } from "@aoe2-replays/viewer";
import { MINIMAP_SIZE, minimapPng } from "../src/lib/minimap.ts";

const { width, height } = MINIMAP_SIZE;

function pixelsOf(png) {
  const at = png.indexOf("IDAT");
  const raw = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
  return (x, y) => {
    const i = y * (width * 4 + 1) + 1 + x * 4;
    return raw[i + 3] ? `#${raw.subarray(i, i + 3).toString("hex")}` : null;
  };
}

test("the minimap is turned like in the game, with each player's start", () => {
  const n = 40;
  // Water in the tiles near (0, 0), the left corner; snow near (n, 0), the top one.
  const terrain = Array.from({ length: n * n }, (_, i) => {
    const [x, y] = [i % n, Math.floor(i / n)];
    return x < 10 && y < 10 ? 1 : x >= 30 && y < 10 ? 2 : 0;
  });
  const png = minimapPng({
    map: { size: n, terrain },
    game: { players: [{ color_id: 1, start: { x: 20, y: 20 } }, { color_id: 2, start: null }] },
    legend: { terrain: { 0: { category: "grass" }, 1: { category: "water" }, 2: { category: "snow" } } },
  });
  const pixel = pixelsOf(png);
  assert.equal(pixel(0, 0), null, "outside the map is transparent");
  assert.equal(pixel(10, height / 2), TERRAIN_COLORS.water);
  assert.equal(pixel(width / 2, 10), TERRAIN_COLORS.snow);
  assert.equal(pixel(width - 10, height / 2), TERRAIN_COLORS.grass);
  assert.equal(pixel(width / 2, height / 2), PLAYER_COLORS[1]);
});

test("without terrain there is no minimap", () => {
  assert.equal(minimapPng({ map: { size: 120 }, game: { players: [] }, legend: {} }), null);
});
