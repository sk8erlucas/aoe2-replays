import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalog, winRate } from "../src/lib/matchCatalog.ts";
import { newResults, resultsOf } from "../src/lib/matchResults.ts";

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

/** Players 1, 2...: the odd ones win. */
const decided = (id, civs, ratings = []) => ({
  ...row(id, "Arabia", 30, civs),
  players: civs.map((civilization, i) => ({ name: `Secret ${i}`, civilization, team_id: 2 + (i % 2), profile_id: i + 1 })),
  results: civs.map((_, i) => ({ profile_id: i + 1, won: i % 2 === 0, rating: ratings[i] ?? null })),
});

test("win rates: only decided matches with the civilization on one side, and not with too few", () => {
  const rows = [
    ...["1", "2", "3", "4"].map((id) => decided(id, ["Franks", "Goths"])),
    decided("5", ["Goths", "Franks"]),
    decided("6", ["Franks", "Franks"]), // both sides
    decided("7", ["Franks", "Goths", "Franks", "Turks"]), // twice on the same side: one win
    row("8", "Arabia", 30, ["Franks", "Goths"]), // unknown result
  ];
  const { maps, civs } = buildCatalog(rows);
  const franks = civs.find((g) => g.slug === "franks");
  assert.deepEqual([franks.games, franks.won, franks.decided], [8, 5, 6]);
  assert.equal(winRate(franks), 83);
  assert.equal(winRate(civs.find((g) => g.slug === "turks")), null);
  const onMap = maps[0].played.find((c) => c.slug === "franks");
  assert.deepEqual([onMap.won, onMap.decided], [5, 6]);
});

test("win rates: the same civilization on two losing sides says nothing", () => {
  const sides = (teams) => {
    const match = decided("1", ["Goths", "Franks", "Franks"]);
    match.players.forEach((p, i) => (p.team_id = teams[i]));
    match.results.forEach((r, i) => (r.won = i === 0));
    return buildCatalog([match]).civs.find((g) => g.slug === "franks").decided;
  };
  assert.equal(sides([2, 3, 4]), 0);
  assert.equal(sides([1, 1, 1]), 0, "without teams everyone is a side");
  assert.equal(sides([2, 3, 3]), 1);
});

test("featured: the best rated first, with everyone's rating known, and no names", () => {
  const { featured } = buildCatalog([
    decided("1", ["Franks", "Goths"], [1600, 1700]),
    decided("2", ["Franks", "Goths"], [2400, 2500]),
    decided("3", ["Franks", "Goths"], [2600]),
    decided("4", ["Franks", "Goths"], [900, 1000]),
    { ...decided("5", ["Franks", "Goths"], [2800, 2800]), durationMs: 60_000 },
    { ...decided("6", ["Franks", "Goths"]), results: "broken" },
  ]);
  assert.deepEqual(featured.map((m) => [m.id, m.rating]), [["2", 2450], ["1", 1650]]);
  assert.ok(!JSON.stringify(featured).includes("Secret"));
});

test("results are kept only once a match is decided", () => {
  const info = (...won) => ({ teams: won.map((w, i) => ({ teamId: i, players: [{ profileId: i + 1, won: w, rating: 1000 }] })) });
  assert.equal(resultsOf(null), null);
  assert.equal(resultsOf(info(null, null)), null);
  assert.deepEqual(resultsOf(info(true, false)), [
    { profile_id: 1, won: true, rating: 1000 },
    { profile_id: 2, won: false, rating: 1000 },
  ]);
});

test("stored results are replaced only by more complete ones", () => {
  const info = (rating) => ({ teams: [true, false].map((won, i) => ({ teamId: i, players: [{ profileId: i + 1, won, rating: i ? rating : 1000 }] })) });
  const partial = newResults(null, info(null));
  assert.equal(partial.length, 2);
  assert.equal(newResults(partial, info(null)), null);
  const full = newResults(partial, info(1100));
  assert.equal(full[1].rating, 1100);
  assert.equal(newResults(full, info(null)), null);
});
