import assert from "node:assert/strict";
import { test } from "node:test";
import { CatalogIndex } from "../src/lib/catalogIndex.ts";
import { buildCatalog } from "../src/lib/matchCatalog.ts";

const civilizations = ["Franks", "franks", "Goths", "Britons", "Turks", "Malians", "Vikings", "Italians", "Mayans", "Chinese", "Incas", "Huns"];
const buildings = ["lumberCamp", "mill", "barracks", "miningCamp", "dock", "market", "range", "stable", "blacksmith"];
function row(id, version = 0) {
  const n = Number(id);
  const players = Array.from({ length: n % 11 === 0 ? 12 : 4 }, (_, i) => ({
    number: i + 1,
    name: `Player ${i}`,
    profile_id: i + 1,
    civilization: civilizations[(n + i * 3 + version) % civilizations.length],
    team_id: 2 + i % 2,
    opening: [buildings[(n + i) % 9], buildings[(n + i + 1) % 9], buildings[(n + i + 2 + version % 2) % 9]],
  }));
  return {
    id: String(id),
    instanceId: `instance-${id}`,
    importedAt: new Date(1700000000000 + Math.floor(n / 3) * 1000),
    parserRevision: version + 1,
    mapName: ["Arabia", "arabia", "Black Forest", "Arena", null][(n + version) % 5],
    durationMs: (10 + (n * 13 + version) % 60) * 60_000,
    players,
    results: players.map((p, i) => ({ profile_id: p.profile_id, won: i % 2 === 0, rating: 1400 + (n * 37 + i * 100) % 1400 })),
  };
}
const newest = (a, b) => b.importedAt - a.importedAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

test("incremental catalog matches the complete calculation after inserts, refreshes, ties and evictions", () => {
  const limit = 80;
  const rows = new Map(Array.from({ length: 80 }, (_, i) => [String(i + 1), row(i + 1)]));
  const sorted = () => [...rows.values()].sort(newest).slice(0, limit);
  const index = new CatalogIndex(sorted(), limit);
  assert.ok(!JSON.stringify(index).includes("Player "), "the index does not retain player names");
  const check = () => assert.deepEqual(index.snapshot(), buildCatalog(sorted()));
  check();
  for (let i = 0; i < 90; i++) {
    const id = i % 3 === 0 ? String(20 + i % 60) : String(81 + i);
    const updated = row(id, 1 + Math.floor(i / 3));
    rows.set(id, updated);
    assert.equal(index.put(updated), true);
    check();
  }
});

test("featured matches respect the newest 500 and older results cannot replace newer revisions", () => {
  const rows = Array.from({ length: 505 }, (_, i) => row(i + 1)).sort(newest);
  const index = new CatalogIndex(rows, 505);
  assert.deepEqual(index.snapshot(), buildCatalog(rows));
  const updated = row(300, 4);
  assert.equal(index.put(updated), true);
  rows[rows.findIndex((r) => r.id === updated.id)] = updated;
  assert.deepEqual(index.snapshot(), buildCatalog(rows));
  assert.equal(index.put(row(300, 0)), true);
  assert.deepEqual(index.snapshot(), buildCatalog(rows));
  assert.equal(index.put({ ...updated, results: null }), true);
  assert.deepEqual(index.snapshot(), buildCatalog(rows), "a delayed write cannot erase more complete results");
  assert.equal(index.put({ ...updated, instanceId: "replacement" }), false);
});
