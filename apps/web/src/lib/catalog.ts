// The catalog of stored matches (see matchCatalog.ts), read at most every few minutes.
import { db } from "@/lib/db";
import { createCatalogCache } from "@/lib/catalogCache";
import { buildCatalog, type Catalog } from "@/lib/matchCatalog";

const TTL_MS = 10 * 60_000;
const MAX_MATCHES = 5000;

// App Router can bundle pages and route handlers separately in the same process.
const state = globalThis as typeof globalThis & { aoe2MatchCatalog?: ReturnType<typeof createCatalogCache<Catalog>> };

async function load(): Promise<Catalog> {
  return buildCatalog(
    await db().match.findMany({
      orderBy: { importedAt: "desc" },
      take: MAX_MATCHES,
      select: { id: true, mapName: true, durationMs: true, players: true, results: true },
    }),
  );
}

export function invalidateMatchCatalog() {
  state.aoe2MatchCatalog?.invalidate();
}

export function matchCatalog(): Promise<Catalog> {
  return (state.aoe2MatchCatalog ??= createCatalogCache(load, TTL_MS)).read();
}
