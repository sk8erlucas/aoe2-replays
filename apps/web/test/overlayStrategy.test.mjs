// Build order -> AoE2 Overlay strategy, and the link payload there and back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeStrategy, encodeStrategy, mapId, overlayImportUrl, toOverlayStrategy } from "../src/lib/overlayStrategy.ts";

const zero = { food: 0, wood: 0, gold: 0, stone: 0, build: 0 };
const step = (t, villagers, actions = [], moves = [], age = 1) => ({
  t,
  age,
  villagers: { food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: 0, ...villagers },
  changes: zero,
  moves,
  actions,
});

const words = {
  name: (player, civ, map) => `${player}: ${civ} on ${map}`,
  description: (player, until) => `${player} until ${until}`,
  action: (a) => `${a.kind} ${a.name} x${a.amount}`,
  moved: (moves) => (moves.length ? moves.map((m) => `${m.amount} ${m.from} to ${m.to}`).join(", ") : null),
  changed: (c) => (c.wood ? `wood ${c.wood}` : null),
  keepGoing: "keep going",
  tag: "replay",
};

const steps = [
  step(0, { total: 3, idle: 3 }),
  step(30_000, { total: 4, food: 4 }, [{ t: 1000, kind: "queue", name: "Villager", amount: 4 }]),
  step(60_000, { total: 4, food: 4 }),
  step(90_000, { total: 6, food: 4, wood: 2 }, [], [{ from: "herd", to: "wood", amount: 2 }]),
  step(120_000, { total: 7, food: 4, wood: 2, build: 1 }, [], [], 2),
];

test("steps become the overlay's, without the empty ones", () => {
  const s = toOverlayStrategy(steps, { player: "Ana", civilization: "Britons", map: "Black Forest" }, words);
  assert.equal(s.name, "Ana: Britons on Black Forest");
  assert.equal(s.civilization, "Britons");
  assert.equal(s.author, "Ana");
  assert.deepEqual(s.maps, ["black_forest"]);
  assert.equal(s.source, undefined);
  assert.equal(s.description, "Ana until 2:00");
  assert.deepEqual(s.build_order.map((b) => b.time), [30, 90, 120]);
  assert.deepEqual(s.build_order[0].notes, ["queue Villager x4"]);
  assert.deepEqual(s.build_order[1].notes, ["2 herd to wood"]);
  assert.deepEqual(s.build_order[2].notes, ["keep going"]);
  assert.deepEqual(s.build_order[2].resources, { food: 4, wood: 2, gold: 0, stone: 0, builder: 1 });
  assert.equal(s.build_order[2].age, 2);
});

test("a step where villagers only left their job is kept", () => {
  const left = { ...step(150_000, { total: 7, food: 4, wood: 1, build: 1, idle: 1 }, [], [], 2), changes: { ...zero, wood: -1 } };
  const s = toOverlayStrategy([...steps, left], { player: "Ana", civilization: null, map: null }, words);
  assert.deepEqual([s.build_order.at(-1).time, s.build_order.at(-1).resources.wood, s.build_order.at(-1).notes], [150, 1, ["wood -1"]]);
});

test("unknown civilization is generic, and the source only when given", () => {
  const s = toOverlayStrategy(steps, { player: "Ana", civilization: null, map: null, source: "https://x.test/m/1" }, words);
  assert.equal(s.civilization, "Generic");
  assert.equal(s.maps, undefined);
  assert.equal(s.source, "https://x.test/m/1");
});

test("map ids follow the overlay's", () => {
  assert.equal(mapId("Arabia"), "arabia");
  assert.equal(mapId("Black Forest"), "black_forest");
  assert.equal(mapId("Lombardía"), "lombardia");
});

test("the payload goes there and back, and stays in the fragment", async () => {
  const s = toOverlayStrategy(steps, { player: "Ana & Bo", civilization: "Malay", map: "Arena" }, words);
  const payload = await encodeStrategy(s);
  assert.match(payload, /^1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeStrategy(payload), s);
  const url = new URL(overlayImportUrl(payload));
  assert.equal(url.protocol, "https:");
  assert.equal(url.pathname, "/estrategias/importar");
  assert.equal(url.hash, `#bo=${payload}`);
  assert.ok(!url.search.includes(payload));
});
