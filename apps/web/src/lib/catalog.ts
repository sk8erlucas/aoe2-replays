// The catalog of stored matches (see matchCatalog.ts), read at most every few minutes.
import { db } from "@/lib/db";
import { buildCatalog, type Catalog } from "@/lib/matchCatalog";

const TTL_MS = 10 * 60_000;
const MAX_MATCHES = 5000;

let cached: { at: number; value: Promise<Catalog> } | null = null;

async function load(): Promise<Catalog> {
  return buildCatalog(
    await db().match.findMany({
      orderBy: { importedAt: "desc" },
      take: MAX_MATCHES,
      select: { id: true, mapName: true, durationMs: true, players: true, results: true },
    }),
  );
}

export function matchCatalog(): Promise<Catalog> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const entry = { at: Date.now(), value: load() };
  cached = entry;
  // A failure isn't kept: the next visit tries again.
  entry.value.catch(() => {
    if (cached === entry) cached = null;
  });
  return entry.value;
}
