import { CatalogIndex, type IndexedRow } from "./catalogIndex.ts";

/** A shared snapshot, updated from saved matches without rereading the catalog. */
export function createCatalogCache(load: () => Promise<IndexedRow[]>, loadOne: (id: string) => Promise<IndexedRow | null>, ttlMs: number, limit = 5000) {
  type Entry = { at: number; value: Promise<CatalogIndex>; refreshes: number };
  let cached: Entry | undefined;

  function track(entry: Entry, task: Promise<CatalogIndex>) {
    entry.value = task;
    void task.catch(() => { if (cached === entry && entry.value === task) cached = undefined; });
  }

  function reload(entry: Entry, value: Promise<CatalogIndex>) {
    entry.at = Date.now();
    entry.refreshes++;
    track(entry, value);
    value.then(() => { entry.refreshes--; }, () => { entry.refreshes--; });
  }

  function read() {
    if (!cached) {
      const value = Promise.resolve().then(load).then((rows) => new CatalogIndex(rows, limit));
      const entry: Entry = { at: Date.now(), value, refreshes: 0 };
      cached = entry;
      reload(entry, value);
    } else if (!cached.refreshes && Date.now() - cached.at >= ttlMs) {
      const entry = cached;
      const value = entry.value.then(load).then((rows) => new CatalogIndex(rows, limit));
      reload(entry, value);
    }
    return cached.value.then((index) => index.snapshot());
  }

  function stored(row: IndexedRow) {
    const entry = cached;
    if (!entry) return;
    const task = entry.value.then(async (index) => {
      if (!index.put(row)) {
        // An ID can be deleted and reimported while an older write is finishing.
        const latest = await loadOne(row.id);
        const reconciled = latest ? index.replace(latest) : index.delete(row.id);
        if (!reconciled) return new CatalogIndex(await load(), limit);
      }
      return index;
    });
    // A cache failure must not turn an already committed import into an error.
    track(entry, task);
  }

  function invalidate() {
    const entry = cached;
    if (!entry) return;
    const value = entry.value.then(load).then((rows) => new CatalogIndex(rows, limit));
    reload(entry, value);
  }

  return { read, stored, invalidate };
}
