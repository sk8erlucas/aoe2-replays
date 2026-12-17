// The catalog of stored matches (see matchCatalog.ts), read at most every few minutes.
import { db } from "@/lib/db";
import { createCatalogCache } from "@/lib/catalogCache";
import type { IndexedRow } from "@/lib/catalogIndex";

const TTL_MS = 10 * 60_000;
const MAX_MATCHES = 5000;
export const CATALOG_FIELDS = { id: true, instanceId: true, importedAt: true, parserRevision: true, mapName: true, durationMs: true, players: true, results: true } as const;

// App Router can bundle pages and route handlers separately in the same process.
const state = globalThis as typeof globalThis & { aoe2MatchCatalogGeneration?: ReturnType<typeof createCatalogCache> };

function cache() {
  return state.aoe2MatchCatalogGeneration ??= createCatalogCache(
    () => db().match.findMany({ orderBy: [{ importedAt: "desc" }, { id: "desc" }], take: MAX_MATCHES, select: CATALOG_FIELDS }),
    (id) => db().match.findUnique({ where: { id }, select: CATALOG_FIELDS }),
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
