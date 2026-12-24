// The catalog of stored matches (see matchCatalog.ts), read at most every few minutes.
import { db } from "@/lib/db";
import { createCatalogCache } from "@/lib/catalogCache";
import type { IndexedRow } from "@/lib/catalogIndex";

const TTL_MS = 10 * 60_000;
const MAX_MATCHES = 5000;
export const CATALOG_FIELDS = ["id", "instanceId", "importedAt", "parserRevision", "mapName", "durationMs", "players", "results"] as const;

// App Router can bundle pages and route handlers separately in the same process.
const state = globalThis as typeof globalThis & { aoe2MatchCatalogGeneration?: ReturnType<typeof createCatalogCache> };

function cache() {
  return state.aoe2MatchCatalogGeneration ??= createCatalogCache(
    () =>
      db()
        .orm.public.Match.orderBy([(m) => m.importedAt.desc(), (m) => m.id.desc()])
        .limit(MAX_MATCHES)
        .select(...CATALOG_FIELDS)
        .all()
        .toArray(),
    (id) => db().orm.public.Match.where({ id }).select(...CATALOG_FIELDS).first(),
    TTL_MS,
    MAX_MATCHES,
  );
}

export function captureCatalogWrite() {
  return cache().capture();
}

export function recordCatalogMatch(row: IndexedRow, captured: number) {
  return state.aoe2MatchCatalogGeneration?.stored(row, captured);
}

export function invalidateMatchCatalog() {
  state.aoe2MatchCatalogGeneration?.invalidate();
}

export function matchCatalog() {
  return cache().read();
}
