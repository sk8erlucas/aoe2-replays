import assert from "node:assert/strict";
import { test } from "node:test";
import { createCatalogCache } from "../src/lib/catalogCache.ts";
import { buildCatalog } from "../src/lib/matchCatalog.ts";

const row = (id, revision = 1, instance = id) => ({
  id: String(id), instanceId: String(instance), parserRevision: revision,
  importedAt: new Date(1700000000000 + Number(id) * 1000), mapName: "Arabia", durationMs: 1_200_000,
  players: [{ number: 1, name: "private name", civilization: "Franks", team_id: 2 }, { number: 2, civilization: "Goths", team_id: 3 }],
  results: null,
});
const newest = (a, b) => b.importedAt - a.importedAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

test("sequential saves are immediately visible without querying the whole catalog again", async () => {
  const rows = new Map([["1", row(1)]]);
  let queries = 0;
  let pointQueries = 0;
  const cache = createCatalogCache(async () => { queries++; return [...rows.values()].sort(newest); }, async (id) => { pointQueries++; return rows.get(id) ?? null; }, 600_000);
  await Promise.all([cache.read(), cache.read()]);
  for (let i = 2; i <= 40; i++) {
    rows.set(String(i), row(i));
    await cache.stored(rows.get(String(i)), cache.capture());
    assert.deepEqual(await cache.read(), buildCatalog([...rows.values()].sort(newest)));
  }
  assert.equal(queries, 1);
  assert.equal(pointQueries, 0);
  assert.ok(!JSON.stringify(await cache.read()).includes("private name"));
});

test("a save during a pending query is included for later readers without overlapping queries", async () => {
  const pending = deferred();
  let queries = 0;
  const cache = createCatalogCache(() => { queries++; return pending.promise; }, async () => null, 600_000);
  const first = cache.read();
  await Promise.resolve();
  const saving = cache.stored(row(2), cache.capture());
  const savingAgain = cache.stored(row(3), cache.capture());
  assert.equal(saving, undefined, "a committed save does not wait for the catalog query");
  const later = [cache.read(), cache.read()];
  assert.equal(queries, 1);
  pending.resolve([row(1)]);
  await first;
  await saving;
  await savingAgain;
  assert.deepEqual(await Promise.all(later), [buildCatalog([row(3), row(2), row(1)]), buildCatalog([row(3), row(2), row(1)])]);
  assert.equal(queries, 1);
});

test("a deleted and reimported match is reconciled against its current row", async () => {
  let current = row(1);
  let pointQueries = 0;
  const cache = createCatalogCache(async () => [current], async () => { pointQueries++; return current; }, 600_000);
  await cache.read();
  current = { ...row(1, 2, "new-instance"), mapName: "Arena" };
  await cache.stored(current, cache.capture());
  assert.deepEqual(await cache.read(), buildCatalog([current]));
  await cache.stored(row(1), cache.capture()); // an old write completed after the new import
  assert.deepEqual(await cache.read(), buildCatalog([current]));
  assert.equal(pointQueries, 2);
});

test("a delayed write cannot reintroduce a match after a deletion reload", async () => {
  let rows = [row(1)];
  let pointQueries = 0;
  const cache = createCatalogCache(async () => rows, async (id) => { pointQueries++; return rows.find((r) => r.id === id) ?? null; }, 600_000);
  await cache.read();
  const token = cache.capture();
  rows = [];
  cache.invalidate();
  assert.deepEqual(await cache.read(), buildCatalog([]));
  cache.stored(row(1), token);
  assert.deepEqual(await cache.read(), buildCatalog([]));
  assert.equal(pointQueries, 1);

  const fresh = row(2);
  rows = [fresh];
  cache.stored(fresh, token);
  assert.deepEqual(await cache.read(), buildCatalog([fresh]), "a valid import is revalidated and remains visible");
});

test("a reconciliation failure keeps an already loaded catalog available", async () => {
  let offline = false;
  let current = row(1);
  const cache = createCatalogCache(async () => {
    if (offline) throw new Error("database unavailable");
    return [current];
  }, async () => { throw new Error("database unavailable"); }, 600_000, 5000, 0);
  assert.deepEqual(await cache.read(), buildCatalog([current]));
  offline = true;
  const old = current;
  current = row(1, 2, "new-instance");
  cache.stored(current, cache.capture());
  assert.deepEqual(await cache.read(), buildCatalog([old]));
  assert.deepEqual(await cache.read(), buildCatalog([old]), "a retry failure also serves the warm snapshot");
  offline = false;
  assert.deepEqual(await cache.read(), buildCatalog([current]), "a later retry sees the replacement");
});

test("reconciliation refills a full catalog when a cached match was deleted", async () => {
  let rows = [row(3), row(2)];
  let queries = 0;
  const cache = createCatalogCache(async () => { queries++; return rows; }, async () => null, 600_000, 2);
  await cache.read();
  rows = [row(3), row(1)];
  await cache.stored(row(2, 2, "replacement"), cache.capture());
  assert.deepEqual(await cache.read(), buildCatalog(rows));
  assert.equal(queries, 2);
});

test("failed loads are not cached and do not cause committed saves to fail", async () => {
  let queries = 0;
  const cache = createCatalogCache(async () => {
    if (++queries === 1) throw new Error("database unavailable");
    return [row(1)];
  }, async () => null, 600_000);
  const first = cache.read();
  const saved = Promise.resolve().then(() => cache.stored(row(1), cache.capture()));
  await assert.rejects(first, /database unavailable/);
  await assert.doesNotReject(saved);
  assert.deepEqual(await cache.read(), buildCatalog([row(1)]));
});

test("a failed reconciliation retries with a full reload on the next read", async () => {
  let current = row(1);
  let queries = 0;
  const cache = createCatalogCache(async () => { queries++; return [current]; }, async () => { throw new Error("unavailable"); }, 600_000);
  await cache.read();
  current = row(1, 2, "replacement");
  cache.stored(current, cache.capture());
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(await cache.read(), buildCatalog([current]));
  assert.equal(queries, 2);
});

test("expiry cannot start a second catalog query while a load is pending", async () => {
  const pending = deferred();
  let queries = 0;
  const cache = createCatalogCache(() => { queries++; return pending.promise; }, async () => null, 0);
  const first = cache.read();
  await Promise.resolve();
  const second = cache.read();
  assert.equal(queries, 1);
  pending.resolve([row(1)]);
  await Promise.all([first, second]);
  await cache.read();
  assert.equal(queries, 2);
});

test("a pending incremental update cannot indefinitely postpone expiry", async () => {
  let rows = [row(1)];
  let queries = 0;
  const cache = createCatalogCache(async () => { queries++; return rows; }, async () => null, 0);
  await cache.read();
  rows = [row(2), row(1)];
  const saving = cache.stored(row(2), cache.capture());
  const afterExpiry = cache.read();
  await saving;
  assert.deepEqual(await afterExpiry, buildCatalog(rows));
  assert.equal(queries, 2);
});

test("deletion during a load queues one fresh query and keeps later writes", async () => {
  const pending = deferred();
  let queries = 0;
  const cache = createCatalogCache(() => ++queries === 1 ? pending.promise : Promise.resolve([]), async () => null, 600_000);
  const first = cache.read();
  await Promise.resolve();
  cache.invalidate();
  const afterDeletion = cache.read();
  cache.stored(row(2), cache.capture());
  const afterWrite = cache.read();
  assert.equal(queries, 1);
  pending.resolve([row(1)]);
  assert.deepEqual(await first, buildCatalog([row(1)]));
  assert.deepEqual(await afterDeletion, buildCatalog([]));
  assert.deepEqual(await afterWrite, buildCatalog([row(2)]));
  assert.equal(queries, 2);
});
