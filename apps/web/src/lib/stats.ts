// The totals of /stats, read at most every few minutes per range.
import { db } from "@/lib/db";
import { matchPath, teamSizes } from "@/lib/matchSlug";
import {
  type Entry,
  type Point,
  type Range,
  MIN_MATCH_VIEWS,
  byCount,
  countries,
  cumulative,
  dayOf,
  rangeStart,
  series,
} from "@/lib/statsSummary";
import { isHiddenProfile } from "@/lib/validate";

const TTL_MS = 5 * 60_000;
const TOP_MATCHES = 10;
const BATCH = 40;
const ACCOUNT_WEEKS = 26;

export type TopMatch = { id: string; path: string; map: string | null; size: string | null; durationMs: number; players: string[]; views: number };
export type Stats = {
  /** Visits are counted since this day; null before the first one. */
  since: string | null;
  from: string;
  today: string;
  totals: Record<"visitors" | "views" | "plays" | "uploads" | "downloads", number>;
  /** Visitors and page views. */
  traffic: Point[];
  plays: Point[];
  uploads: Point[];
  downloads: Point[];
  countries: { shown: Entry[]; other: number };
  sections: Entry[];
  playKinds: Entry[];
  devices: Entry[];
  languages: Entry[];
  topMatches: TopMatch[];
  accounts: { total: number; weekly: Point[] };
};

async function topMatches(since: Date): Promise<TopMatch[]> {
  const rows = await db().dailyStat.groupBy({
    by: ["key"],
    where: { metric: "match", day: { gte: since } },
    _sum: { count: true },
    having: { count: { _sum: { gte: MIN_MATCH_VIEWS } } },
    orderBy: [{ _sum: { count: "desc" } }, { key: "desc" }],
  });
  const out: TopMatch[] = [];
  // In batches until there are enough: some matches are gone (nobody opened them in months) or have a hidden player.
  for (let i = 0; i < rows.length && out.length < TOP_MATCHES; i += BATCH) {
    out.push(...(await shownMatches(rows.slice(i, i + BATCH).map((r) => ({ id: r.key, views: r._sum.count ?? 0 })))));
  }
  return out.slice(0, TOP_MATCHES);
}

/** The ones that can be shown, in the same order. */
async function shownMatches(rows: Array<{ id: string; views: number }>): Promise<TopMatch[]> {
  const matches = await db().match.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true, mapName: true, durationMs: true, players: true },
  });
  const byId = new Map(matches.map((m) => [m.id, m]));
  const out: TopMatch[] = [];
  for (const row of rows) {
    const m = byId.get(row.id);
    if (!m) continue;
    const players = (Array.isArray(m.players) ? m.players : []) as Array<{ name?: unknown; profile_id?: number | null } | null>;
    if (players.some((p) => isHiddenProfile(p?.profile_id))) continue;
    out.push({
      id: m.id,
      path: matchPath(m.id, m.mapName, m.players),
      map: m.mapName,
      size: teamSizes(m.players),
      durationMs: m.durationMs,
      players: players.map((p) => p?.name).filter((n): n is string => typeof n === "string"),
      views: row.views,
    });
  }
  return out;
}

async function load(range: Range): Promise<Stats> {
  const today = dayOf(new Date());
  const from = rangeStart(today, range);
  const since = new Date(from);
  const [first, daily, keyed, peaks, top, users] = await Promise.all([
    db().dailyStat.aggregate({ where: { metric: "views" }, _min: { day: true } }),
    db().dailyStat.groupBy({
      by: ["metric", "day"],
      where: { metric: { in: ["visitors", "views", "plays", "uploads", "downloads"] }, day: { gte: since } },
      _sum: { count: true },
    }),
    db().dailyStat.groupBy({
      by: ["metric", "key"],
      where: { metric: { in: ["country", "section", "plays", "device", "language"] }, day: { gte: since } },
      _sum: { count: true },
    }),
    // The most addresses told apart with a single key, per country ("AR <run>", see visits.ts).
    db().$queryRaw<Array<{ country: string; peak: number }>>`
      SELECT split_part(key, ' ', 1) AS country, max(count) AS peak
      FROM daily_stats WHERE metric = 'country_run' AND day >= ${from}::date GROUP BY 1`,
    topMatches(since),
    // Only how many accounts were created each day. Deleted ones are gone, so they don't count.
    db().$queryRaw<Array<{ day: string; count: number }>>`
      SELECT to_char(created_at, 'YYYY-MM-DD') AS day, count(*)::int AS count FROM users GROUP BY 1`,
  ]);
  const days = daily.map((r) => ({ day: dayOf(r.day), metric: r.metric, count: r._sum.count ?? 0 }));
  const total = (metric: string) => days.reduce((sum, r) => (r.metric === metric ? sum + r.count : sum), 0);
  const entries = (metric: string) =>
    keyed
      .filter((r) => r.metric === metric)
      .map((r) => ({ key: r.key, count: r._sum.count ?? 0 }))
      .sort(byCount);
  const peakOf = new Map(peaks.map((r) => [r.country, r.peak]));
  return {
    since: first._min.day && dayOf(first._min.day),
    from,
    today,
    totals: { visitors: total("visitors"), views: total("views"), plays: total("plays"), uploads: total("uploads"), downloads: total("downloads") },
    traffic: series(days, ["visitors", "views"], from, today),
    plays: series(days, ["plays"], from, today),
    uploads: series(days, ["uploads"], from, today),
    downloads: series(days, ["downloads"], from, today),
    countries: countries(entries("country").map((e) => ({ ...e, peak: peakOf.get(e.key) ?? 0 }))),
    sections: entries("section"),
    playKinds: entries("plays"),
    devices: entries("device"),
    languages: entries("language"),
    topMatches: top,
    accounts: {
      total: users.reduce((sum, r) => sum + r.count, 0),
      weekly: cumulative(users, today, ACCOUNT_WEEKS),
    },
  };
}

const cached = new Map<Range, { at: number; value: Promise<Stats> }>();

export function siteStats(range: Range): Promise<Stats> {
  const hit = cached.get(range);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const entry = { at: Date.now(), value: load(range) };
  cached.set(range, entry);
  // A failure isn't kept: the next visit tries again.
  entry.value.catch(() => {
    if (cached.get(range) === entry) cached.delete(range);
  });
  return entry.value;
}
