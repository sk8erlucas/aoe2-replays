// Online matches: download the replay from Microsoft, parse it and store it
// once per match id. Matches are public, so there is no access token.
import { gunzipSync } from "node:zlib";
import type { ReplayData } from "@aoe2-replays/shared";
import { analyze } from "@aoe2-replays/viewer";
import type { JsonValue } from "@prisma/orm-postgres/contract-builder";
import { and } from "@prisma/orm-postgres/orm-client";
import { getMatch, type MatchSummary } from "@/lib/aoe2companion";
import { captureCatalogWrite, CATALOG_FIELDS, invalidateMatchCatalog, recordCatalogMatch } from "@/lib/catalog";
import { db } from "@/lib/db";
import { newResults } from "@/lib/matchResults";
import { minimapPng } from "@/lib/minimap";
import { recordedOpenings } from "@/lib/openings";
import { MAX_UPLOAD_BYTES, parseReplay } from "@/lib/parser";
import { storedGame } from "@/lib/replays";
import { extractReplay, replayUrl } from "@/lib/replayZip";
import { allow } from "@/lib/ratelimit";
import { LIMITS, envInt } from "@/lib/validate";
import { countEvent } from "@/lib/visits";
import { logError } from "@/lib/log";

const MAX_ZIP_BYTES = MAX_UPLOAD_BYTES;
// Anyone can make the site store a match (~230 KB), so the ones nobody opens go.
const MATCH_TTL_DAYS = envInt("MATCH_TTL_DAYS", 90);
const DAY_MS = 86400_000;
/**
 * Bump when the parser starts giving data worth downloading a stored match
 * again for: matches stored with an older one are refreshed when opened (see
 * refreshMatch). 1: resource_totals (19/11/2026). 2: reveal_map and new map
 * objects (pineapple bushes, chickens) (21/11/2026). 3: spruce forests (trees
 * and terrain IDs past 127) (22/11/2026). 4: Shift-queued orders (`queued`)
 * and the names of tapirs and other new animals (03/12/2026). 5: object_totals,
 * each player's losses as the game counted them (07/12/2026). 6: the look of
 * trees, mines and houses, the recorder's camera, gather points of several
 * buildings and units let out one by one (08/12/2026). 7: lobby shared exploration.
 * 8: retry revision-7 rows that may have been marked current after an error.
 */
export const MATCH_PARSER_REVISION = 8;
// While a new version goes out, the parser can still be the old one: what it gives
// doesn't count as this revision. Update it with the revision: something every
// replay has since then.
const isCurrent = (data: ReplayData) => data.camera != null && typeof data.game.shared_exploration === "boolean";
// Longest a viewer waits for a refresh before getting the stored copy.
const REFRESH_WAIT_MS = 20_000;

export { isMatchId } from "@/lib/validate";

export class ImportError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// Every column but the gzip data.
const MATCH_META = [
  "id", "instanceId", "sourceProfileId", "importedAt", "lastViewedAt", "schemaVersion", "gameVersion", "saveVersion",
  "mapName", "mapSize", "durationMs", "players", "dataBytes", "parserRevision", "refreshFailedRevision", "results",
] as const;

export async function findMatch(id: string) {
  return db().orm.public.Match.where({ id }).select(...MATCH_META).first();
}

/**
 * The stored parser JSON (gzip) and whether it is from the current parser
 * revision. Without `refresh` an outdated copy is served as it is.
 */
export async function matchData(id: string, { refresh = true } = {}): Promise<{ data: Uint8Array; current: boolean } | null> {
  const row = await db()
    .orm.public.Match.where({ id })
    .select("data", "parserRevision", "refreshFailedRevision", "sourceProfileId", "instanceId")
    .first();
  if (!row) return null;
  void markViewed(id);
  if (row.parserRevision >= MATCH_PARSER_REVISION) return { data: row.data, current: true };
  const fresh = refresh && row.refreshFailedRevision < MATCH_PARSER_REVISION ? await refreshMatch(id, row.sourceProfileId, row.instanceId) : null;
  return fresh ? { data: fresh, current: true } : { data: row.data, current: false };
}

// Drawing one reads the whole replay, and previews are public: the latest are kept (a few KB each).
const minimaps = new Map<string, string>();
const MAX_MINIMAPS = 200;

/** The stored match's minimap as a data URL, for link previews. Null if it can't be drawn. Doesn't count as a view. */
export async function matchMinimap(id: string): Promise<string | null> {
  const kept = minimaps.get(id);
  if (kept) return kept;
  try {
    const row = await db().orm.public.Match.where({ id }).select("data").first();
    if (!row) return null;
    const png = minimapPng(JSON.parse(gunzipSync(row.data).toString("utf8")) as ReplayData);
    if (!png) return null;
    const url = `data:image/png;base64,${png.toString("base64")}`;
    const [oldest] = minimaps.keys();
    if (minimaps.size >= MAX_MINIMAPS) minimaps.delete(oldest);
    minimaps.set(id, url);
    return url;
  } catch (err) {
    logError("could not draw the minimap of match", id, err);
    return null;
  }
}

const refreshing = new Map<string, Promise<Uint8Array | null>>();

function storedMatch(data: ReplayData, raw: string) {
  const stored = storedGame(data, raw);
  const rates = new Map(analyze(data).players.map(({ number, apm }) => [number, apm]));
  const openings = recordedOpenings(data);
  return {
    ...stored,
    players: stored.players.map((p) => ({ ...p, apm: rates.get(p.number) ?? null, opening: openings.get(p.number) ?? null })),
  };
}

/**
 * Downloads and parses a stored match again with the current parser, and
 * stores it. Null (the stored copy stays) if Microsoft can't be reached, the
 * site is busy, or it takes too long; a refresh still running then finishes
 * for the next visit. If Microsoft no longer has the replay (kept ~4 months) or
 * the parser can't read it, the failed revision is recorded so it isn't tried
 * on every visit. Transient parser errors remain retryable. Refreshes take at most half of the
 * site's hourly imports: the rest is for new matches.
 */
async function refreshMatch(id: string, profileId: string, instanceId: string): Promise<Uint8Array | null> {
  // A deleted match can be imported again while the old refresh is still running.
  const identity = { id, instanceId };
  const key = JSON.stringify([id, instanceId]);
  let job = refreshing.get(key);
  if (!job) {
    if (!allow("refresh:all", Math.ceil(LIMITS.importsPerHourGlobal / 2), 3600_000)) return null;
    if (!allow("import:all", LIMITS.importsPerHourGlobal, 3600_000)) return null;
    job = (async () => {
      try {
        const { replay } = await downloadAny(id, profileId);
        const parsed = await parseReplay(new Blob([replay as BlobPart]));
        if (!parsed.ok) {
          if ([400, 422].includes(parsed.status) && parsed.code !== "memory_limit") await markRefreshFailed(identity);
          return null;
        }
        if (!isCurrent(parsed.data)) return null; // tried again on another visit
        const stored = storedMatch(parsed.data, parsed.raw);
        const captured = captureCatalogWrite();
        const written = await db()
          .orm.public.Match.where(identity)
          .where((m) => m.parserRevision.lt(MATCH_PARSER_REVISION))
          .select(...CATALOG_FIELDS)
          .updateAll({ ...stored, parserRevision: MATCH_PARSER_REVISION })
          .toArray();
        if (written.length) {
          recordCatalogMatch(written[0], captured);
          return stored.data;
        }
        // Another process may already have stored a newer revision.
        const current = await db().orm.public.Match.where(identity).select("data", "parserRevision").first();
        return current && current.parserRevision >= MATCH_PARSER_REVISION ? current.data : null;
      } catch (err) {
        if (err instanceof ImportError && err.status === 404) await markRefreshFailed(identity);
        else logError("could not refresh match", id, err);
        return null;
      } finally {
        refreshing.delete(key);
      }
    })();
    refreshing.set(key, job);
  }
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), REFRESH_WAIT_MS));
  return Promise.race([job, timeout]);
}

async function markRefreshFailed(identity: { id: string; instanceId: string }) {
  await Promise.resolve(
    db()
      .orm.public.Match.where(identity)
      .where((m) => and(m.parserRevision.lt(MATCH_PARSER_REVISION), m.refreshFailedRevision.lt(MATCH_PARSER_REVISION)))
      .updateAndCount({ refreshFailedRevision: MATCH_PARSER_REVISION }),
  ).catch((err) => logError("could not mark match refresh failure", identity.id, err));
}

// At most one write per match and day: the condition makes repeat views a no-op.
async function markViewed(id: string) {
  const now = new Date();
  const dayAgo = new Date(now.getTime() - DAY_MS);
  await Promise.resolve(
    db()
      .orm.public.Match.where({ id })
      .where((m) => m.lastViewedAt.lt(dayAgo))
      .updateAndCount({ lastViewedAt: now }),
  ).catch((err) => logError("could not mark match as viewed", err));
}

/** Stores more complete results for the same match instance. Never fails: the match is fine without them. */
export async function rememberResults(snapshot: { id: string; instanceId: string; results: JsonValue | null }, info: MatchSummary | null) {
  try {
    let current = snapshot;
    for (let attempt = 0; attempt < 3; attempt++) {
      const results = newResults(current.results, info);
      if (!results) return;
      const captured = captureCatalogWrite();
      // Only if nobody stored others since it was read.
      const before = current.results;
      const updated = await db()
        .orm.public.Match.where({ id: current.id, instanceId: current.instanceId })
        .where((m) => (before === null ? m.results.isNull() : m.results.eq(before)))
        .select(...CATALOG_FIELDS)
        .updateAll({ results })
        .toArray();
      if (updated.length) {
        recordCatalogMatch(updated[0], captured);
        return;
      }
      const latest = await db().orm.public.Match.where({ id: current.id }).select("id", "instanceId", "results").first();
      if (!latest || latest.instanceId !== snapshot.instanceId) return;
      current = latest;
    }
  } catch (err) {
    logError("could not store the results of match", snapshot.id, err);
  }
}

/** Deletes matches nobody opened in MATCH_TTL_DAYS (0 keeps them forever). */
export async function deleteStaleMatches() {
  if (MATCH_TTL_DAYS <= 0) return;
  const oldest = new Date(Date.now() - MATCH_TTL_DAYS * DAY_MS);
  const deleted = await db().orm.public.Match.where((m) => m.lastViewedAt.lt(oldest)).deleteAndCount();
  if (deleted) invalidateMatchCatalog();
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) throw new ImportError(502, "replay_unavailable", "Microsoft returned no replay.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new ImportError(413, "too_large", "The replay is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function download(matchId: string, profileId: string): Promise<Uint8Array> {
  const url = replayUrl(matchId, profileId);
  if (!url) throw new ImportError(400, "bad_request", "Invalid match or player id.");
  let res: Response;
  try {
    res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new ImportError(502, "replay_unavailable", "Could not reach Microsoft's replay service.");
  }
  if (!res.ok) {
    if (res.status === 408 || res.status === 429 || res.status >= 500) {
      throw new ImportError(502, "source_unavailable", "Microsoft's replay service is temporarily unavailable.");
    }
    throw new ImportError(404, "replay_unavailable", "Microsoft has no replay for this match (it may have expired).");
  }
  const zip = await readCapped(res, MAX_ZIP_BYTES);
  if (zip[0] !== 0x50 || zip[1] !== 0x4b) {
    throw new ImportError(404, "replay_unavailable", "Microsoft has no replay for this match (it may have expired).");
  }
  let replay: Uint8Array | null;
  try {
    replay = extractReplay(zip);
  } catch {
    throw new ImportError(422, "corrupt_replay", "The file from Microsoft is damaged.");
  }
  if (!replay) throw new ImportError(422, "corrupt_replay", "The file from Microsoft contains no replay.");
  return replay;
}

// Each player's game uploads its own copy, and some are missing (in two 4v4s
// tested on 12/11/2026, 3 and 4 of 8 copies gave 404 while the rest were there).
const MAX_OTHER_COPIES = 7;
const tryAnotherCopy = (err: unknown): err is ImportError => err instanceof ImportError && (
  (err.status === 404 && err.code === "replay_unavailable") || (err.status === 502 && err.code === "source_unavailable")
);

/** The given player's copy, or else the first copy found among the other players of the match. */
async function downloadAny(matchId: string, profileId: string): Promise<{ replay: Uint8Array; source: string }> {
  try {
    return { replay: await download(matchId, profileId), source: profileId };
  } catch (err) {
    if (!tryAnotherCopy(err)) throw err;
    let transient = err.status === 502 ? err : null;
    const match = await getMatch(Number(matchId)).catch(() => {
      throw new ImportError(502, "source_unavailable", "Could not find other replay copies.");
    });
    const others = (match?.teams ?? [])
      .flatMap((team) => team.players.map((p) => p.profileId))
      .filter((id): id is number => id != null && String(id) !== profileId)
      .slice(0, MAX_OTHER_COPIES);
    for (const id of others) {
      try {
        return { replay: await download(matchId, String(id)), source: String(id) };
      } catch (other) {
        if (!tryAnotherCopy(other)) throw other;
        if (other.status === 502) transient ??= other;
      }
    }
    throw transient ?? err;
  }
}

const inFlight = new Map<string, Promise<void>>();

/** Downloads, parses and stores a match unless it is already stored. */
export async function importMatch(matchId: string, profileId: string): Promise<void> {
  if (await findMatch(matchId)) return;
  const running = inFlight.get(matchId);
  if (running) return running;
  const job = (async () => {
    const { replay, source } = await downloadAny(matchId, profileId);
    const parsed = await parseReplay(new Blob([replay as BlobPart]));
    if (!parsed.ok) throw new ImportError(parsed.status, parsed.code, parsed.message);
    const captured = captureCatalogWrite();
    // Another process may have stored it meanwhile: then that copy stays.
    const [inserted] = await db()
      .orm.public.Match.select(...CATALOG_FIELDS)
      .createAll(
        [
          {
            id: matchId,
            sourceProfileId: source,
            parserRevision: isCurrent(parsed.data) ? MATCH_PARSER_REVISION : MATCH_PARSER_REVISION - 1,
            ...storedMatch(parsed.data, parsed.raw),
          },
        ],
        { onConflict: "skip" },
      )
      .toArray();
    const saved = inserted ?? (await db().orm.public.Match.where({ id: matchId }).select(...CATALOG_FIELDS).firstOrThrow());
    recordCatalogMatch(saved, captured);
    void countEvent("downloads");
    void getMatch(Number(matchId)).then((info) => rememberResults(saved, info), () => {});
  })();
  inFlight.set(matchId, job);
  try {
    await job;
  } finally {
    inFlight.delete(matchId);
  }
}
