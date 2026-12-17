/** A cache that shares a load and never starts another while it is running. */
export function createCatalogCache<T>(load: () => Promise<T>, ttlMs: number) {
  type Entry = { at: number; value: Promise<T>; loading: boolean; generation: number };
  let cached: Entry | undefined;
  let generation = 0;

  function readAt(required: number): Promise<T> {
    const previous = cached;
    if (previous?.loading) {
      // Readers after a write need a new snapshot, but must wait for the old query.
      return previous.generation < required ? previous.value.catch(() => undefined).then(() => readAt(required)) : previous.value;
    }
    if (previous && previous.generation >= required && Date.now() - previous.at < ttlMs) return previous.value;
    const value = Promise.resolve().then(load).then(
      (value) => {
        entry.loading = false;
        return value;
      },
      (err: unknown) => {
        entry.loading = false;
        if (cached === entry) cached = undefined;
        throw err;
      },
    );
    const entry: Entry = { at: Date.now(), value, loading: true, generation };
    cached = entry;
    return entry.value;
  }

  return { read: () => readAt(generation), invalidate: () => { generation++; } };
}
