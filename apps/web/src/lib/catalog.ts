// The catalog of stored matches (see matchCatalog.ts), read at most every few minutes.
import { db } from "@/lib/db";
import { buildCatalog, type Catalog } from "@/lib/matchCatalog";

const TTL_MS = 10 * 60_000;
const MAX_MATCHES = 5000;

type CacheEntry = { at: number; value: Promise<Catalog> };
// App Router can bundle pages and route handlers separately in the same process.
const state = globalThis as typeof globalThis & { aoe2MatchCatalog?: CacheEntry };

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
  delete state.aoe2MatchCatalog;
}

export function matchCatalog(): Promise<Catalog> {
  const cached = state.aoe2MatchCatalog;
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const entry = { at: Date.now(), value: load() };
  state.aoe2MatchCatalog = entry;
  // A failure isn't kept: the next visit tries again.
  entry.value.catch(() => {
    if (state.aoe2MatchCatalog === entry) delete state.aoe2MatchCatalog;
  });
  return entry.value;
}
