import assert from "node:assert/strict";
import { test } from "node:test";
import { createCatalogCache } from "../src/lib/catalogCache.ts";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

test("catalog readers share a snapshot and writes invalidate it immediately", async () => {
  let count = 0;
  const cache = createCatalogCache(async () => ++count, 600_000);
  assert.deepEqual(await Promise.all([cache.read(), cache.read()]), [1, 1]);
  assert.equal(await cache.read(), 1);
  cache.invalidate();
  assert.equal(await cache.read(), 2);
});

test("writes during a load cannot start overlapping loads or publish a stale snapshot to later readers", async () => {
  const loads = [];
  const cache = createCatalogCache(() => {
    const next = deferred();
    loads.push(next);
    return next.promise;
  }, 600_000);
  const first = cache.read();
  await Promise.resolve();
  cache.invalidate();
  cache.invalidate();
  const later = [cache.read(), cache.read()];
  await Promise.resolve();
  assert.equal(loads.length, 1);
  loads[0].resolve("old");
  assert.equal(await first, "old");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loads.length, 2);
  cache.invalidate();
  const latest = cache.read();
  loads[1].resolve("new");
  assert.deepEqual(await Promise.all(later), ["new", "new"]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loads.length, 3);
  loads[2].resolve("latest");
  assert.equal(await latest, "latest");
  assert.equal(await cache.read(), "latest");
});

test("a failed catalog load is not cached", async () => {
  let count = 0;
  const cache = createCatalogCache(async () => {
    if (++count === 1) throw new Error("unavailable");
    return "recovered";
  }, 600_000);
  await assert.rejects(cache.read(), /unavailable/);
  assert.equal(await cache.read(), "recovered");
});

test("expiry cannot trigger another query while a load is pending", async () => {
  const pending = deferred();
  let count = 0;
  const cache = createCatalogCache(() => { count++; return pending.promise; }, 0);
  const first = cache.read();
  await Promise.resolve();
  const second = cache.read();
  assert.equal(count, 1);
  pending.resolve("one");
  assert.deepEqual(await Promise.all([first, second]), ["one", "one"]);
  assert.equal(await cache.read(), "one");
  assert.equal(count, 2, "an expired completed snapshot is loaded again");
});

test("a reader after invalidation retries when the earlier load fails", async () => {
  const pending = deferred();
  let count = 0;
  const cache = createCatalogCache(() => ++count === 1 ? pending.promise : Promise.resolve("new"), 600_000);
  const first = cache.read();
  await Promise.resolve();
  cache.invalidate();
  const later = cache.read();
  pending.reject(new Error("database unavailable"));
  await assert.rejects(first, /database unavailable/);
  assert.equal(await later, "new");
  assert.equal(count, 2);
});
