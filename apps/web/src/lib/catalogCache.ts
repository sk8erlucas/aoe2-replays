import { CatalogIndex, type IndexedRow } from "./catalogIndex.ts";

/** A shared snapshot, updated from saved matches without rereading the catalog. */
export function createCatalogCache(load: () => Promise<IndexedRow[]>, loadOne: (id: string) => Promise<IndexedRow | null>, ttlMs: number, limit = 5000, retryMs = 5000) {
  type Entry = { at: number; value: Promise<CatalogIndex>; refreshes: number };
  let cached: Entry | undefined;
  let generation = 0;

  function track(entry: Entry, task: Promise<CatalogIndex>) {
    entry.value = task;
    void task.catch(() => { if (cached === entry && entry.value === task) cached = undefined; });
  }

  function reload(entry: Entry, value: Promise<CatalogIndex>) {
    generation++;
    entry.at = Date.now();
    entry.refreshes++;
    track(entry, value);
    value.then(() => { entry.refreshes--; }, () => { entry.refreshes--; });
  }

  function refresh(entry: Entry) {
    const value = entry.value.then(async (index) => {
      try {
        return new CatalogIndex(await load(), limit);
      } catch {
        // Keep a usable snapshot and retry soon, instead of waiting the full TTL.
        entry.at = Date.now() - ttlMs + Math.min(retryMs, ttlMs);
        return index;
      }
    });
    reload(entry, value);
  }

  function read() {
    if (!cached) {
      const value = Promise.resolve().then(load).then((rows) => new CatalogIndex(rows, limit));
      const entry: Entry = { at: Date.now(), value, refreshes: 0 };
      cached = entry;
      reload(entry, value);
    } else if (!cached.refreshes && Date.now() - cached.at >= ttlMs) {
      refresh(cached);
    }
    return cached.value.then((index) => index.snapshot());
  }

  function stored(row: IndexedRow, captured: number) {
    const entry = cached;
    if (!entry) return;
    const task = entry.value.then(async (index) => {
      if (captured !== generation || !index.put(row)) {
        // A reload or replacement may have raced with this database write.
        try {
          const latest = await loadOne(row.id);
          const reconciled = latest ? index.replace(latest) : index.delete(row.id);
          if (!reconciled) return new CatalogIndex(await load(), limit);
        } catch {
          entry.at = 0;
        }
      }
      return index;
    });
    // A cache failure must not turn an already committed import into an error.
    track(entry, task);
  }

  function invalidate() {
    const entry = cached;
    if (!entry) return;
    refresh(entry);
  }

  return { read, stored, invalidate, capture: () => generation };
}
