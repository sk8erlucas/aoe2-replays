import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalog } from "../src/lib/matchCatalog.ts";

const row = (id, mapName, minutes, civs) => ({
  id,
  mapName,
  durationMs: minutes * 60_000,
  players: civs.map((civilization, i) => ({ name: `Secret ${i}`, civilization, team_id: i % 2 })),
});

test("matches are grouped by map and by civilization, most played first", () => {
  const { maps, civs } = buildCatalog([
    row("4", "Arena", 20, ["Franks", "Turks"]),
    row("3", "Black Forest", 60, ["Franks", "Franks", "Goths", "Turks"]),
    row("2", "Black Forest", 40, ["Goths", "Britons"]),
    row("1", "Black Forest", 30, ["Goths", null]),
  ]);
  assert.deepEqual(maps.map((g) => [g.slug, g.games, g.medianMs / 60_000]), [["black-forest", 3, 40], ["arena", 1, 20]]);
  assert.deepEqual(maps[0].played.map((c) => [c.name, c.games]), [["Goths", 3], ["Britons", 1], ["Franks", 1], ["Turks", 1]]);
  assert.deepEqual(maps[0].latest.map((m) => m.path), ["/m/3-black-forest-2v2", "/m/2-black-forest-1v1", "/m/1-black-forest-1v1"]);
  const franks = civs.find((g) => g.slug === "franks");
  assert.equal(franks.games, 2, "a mirror match counts once");
  assert.equal(franks.medianMs / 60_000, 40);
  assert.deepEqual(franks.played.map((c) => c.name), ["Arena", "Black Forest"]);
});

test("no player names, and matches without a usable map or civilization don't break it", () => {
  const catalog = buildCatalog([row("1", null, 10, ["Franks"]), row("2", "阿拉伯", 10, []), { id: "3", mapName: "Arabia", durationMs: 1, players: null }, row("4", "Arena", 9, ["Goths", "Goths"])]);
  assert.deepEqual(catalog.maps.map((g) => g.slug), ["arabia", "arena"]);
  assert.deepEqual(catalog.civs.map((g) => g.slug), ["franks", "goths"]);
  assert.deepEqual(catalog.civs[0].played, []);
  assert.ok(!JSON.stringify(catalog).includes("Secret"));
});
