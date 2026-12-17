import assert from "node:assert/strict";
import { test } from "node:test";
import { recordedOpenings, readOpening } from "../src/lib/openings.ts";
import { buildCatalog } from "../src/lib/matchCatalog.ts";

const event = (t, player, building_id) => ({ t, player, type: "BUILD", building_id });
const game = { starting_age_id: 0, players: [{ number: 1 }, { number: 2 }, { number: 3, is_ai: true }] };

test("openings use the first distinct key orders per human player before Castle Age, resignation and 15 minutes", () => {
  const timeline = [
    event(100, 1, 70),
    event(200, 1, 562),
    event(300, 2, 12),
    event(400, 1, 562),
    event(500, 1, 68),
    { t: 600, player: 2, type: "RESEARCH", technology_id: 102 },
    event(700, 1, 584),
    event(800, 1, 12),
    event(900, 2, 87),
    event(1000, 2, 101),
    ...[562, 68, 584].map((id) => event(1100, 3, id)),
  ];
  assert.deepEqual([...recordedOpenings({ game, timeline })], [[1, ["lumberCamp", "mill", "miningCamp"]]]);
  assert.equal(recordedOpenings({ game: { ...game, starting_age_id: 3 }, timeline }).size, 0);
  assert.equal(recordedOpenings({ game, timeline: [...timeline.slice(0, 6), event(900_000, 1, 584)] }).size, 0);
  assert.equal(recordedOpenings({ game, timeline: [...timeline.slice(0, 6), { t: 601, player: 1, type: "RESIGN" }, event(700, 1, 584)] }).size, 0);
});

test("opening counts use player samples, keep civilizations separate and link to a public example", () => {
  const economy = ["lumberCamp", "mill", "miningCamp"];
  const military = ["barracks", "range", "blacksmith"];
  const player = (number, civilization, opening) => ({ number, civilization, opening, name: "Not in aggregate" });
  const match = (id, players) => ({ id, mapName: "Arena", durationMs: 2_000_000, players });
  const { maps, civs } = buildCatalog([
    match("5", [player(1, "Franks", economy), player(2, "Franks", economy), player(3, "Turks", military)]),
    match("4", [player(1, "Turks", economy), player(2, "Turks", ["invalid", "mill", "dock"])]),
    match("3", [player(1, "Turks", null)]),
  ]);
  assert.equal(maps[0].openings.sample, 4);
  assert.deepEqual(maps[0].openings.rows, [
    { buildings: economy, count: 3, path: "/m/5-arena?bo=1" },
    { buildings: military, count: 1, path: "/m/5-arena?bo=3" },
  ]);
  assert.equal(civs.find((civ) => civ.name === "Turks").openings.rows.length, 2);
  assert.equal(civs.find((civ) => civ.name === "Franks").openings.sample, 2);
  assert.ok(!JSON.stringify(maps[0].openings).includes("Not in aggregate"));
  assert.equal(readOpening({ number: 1, opening: ["mill", "mill", "barracks"] }), null);
});
