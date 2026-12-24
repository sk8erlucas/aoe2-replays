// The totals of /stats, read at most every few minutes per range.
import { db, sql } from "@/lib/db";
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

async function topMatches(from: string): Promise<TopMatch[]> {
  const { rows } = await sql().query<{ key: string; views: number }>(
    `SELECT key, sum(count)::int AS views FROM daily_stats WHERE metric = 'match' AND day >= $1::date
     GROUP BY key HAVING sum(count) >= $2 ORDER BY views DESC, key DESC`,
    [from, MIN_MATCH_VIEWS],
  );
  const out: TopMatch[] = [];
  // In batches until there are enough: some matches are gone (nobody opened them in months) or have a hidden player.
  for (let i = 0; i < rows.length && out.length < TOP_MATCHES; i += BATCH) {
    out.push(...(await shownMatches(rows.slice(i, i + BATCH).map((r) => ({ id: r.key, views: r.views })))));
  }
  return out.slice(0, TOP_MATCHES);
}

/** The ones that can be shown, in the same order. */
async function shownMatches(rows: Array<{ id: string; views: number }>): Promise<TopMatch[]> {
  const ids = rows.map((r) => r.id);
  const matches = await db()
    .orm.public.Match.where((m) => m.id.in(ids))
    .select("id", "mapName", "durationMs", "players")
    .all()
    .toArray();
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
  const [first, daily, keyed, peaks, top, users] = await Promise.all([
    sql().query<{ day: string | null }>("SELECT to_char(min(day), 'YYYY-MM-DD') AS day FROM daily_stats WHERE metric = 'views'"),
    sql().query<{ metric: string; day: string; count: number }>(
      `SELECT metric, to_char(day, 'YYYY-MM-DD') AS day, sum(count)::int AS count FROM daily_stats
       WHERE metric = ANY($1::text[]) AND day >= $2::date GROUP BY metric, day`,
      [["visitors", "views", "plays", "uploads", "downloads"], from],
    ),
    sql().query<{ metric: string; key: string; count: number }>(
      `SELECT metric, key, sum(count)::int AS count FROM daily_stats
       WHERE metric = ANY($1::text[]) AND day >= $2::date GROUP BY metric, key`,
      [["country", "section", "plays", "device", "language"], from],
    ),
    // The most addresses told apart with a single key, per country ("AR <run>", see visits.ts).
    sql().query<{ country: string; peak: number }>(
      `SELECT split_part(key, ' ', 1) AS country, max(count) AS peak
       FROM daily_stats WHERE metric = 'country_run' AND day >= $1::date GROUP BY 1`,
      [from],
    ),
    topMatches(from),
    // Only how many accounts were created each day. Deleted ones are gone, so they don't count.
    sql().query<{ day: string; count: number }>("SELECT to_char(created_at, 'YYYY-MM-DD') AS day, count(*)::int AS count FROM users GROUP BY 1"),
  ]);
  const days = daily.rows;
  const total = (metric: string) => days.reduce((sum, r) => (r.metric === metric ? sum + r.count : sum), 0);
  const entries = (metric: string) =>
    keyed
      .rows.filter((r) => r.metric === metric)
      .map((r) => ({ key: r.key, count: r.count }))
      .sort(byCount);
  const peakOf = new Map(peaks.rows.map((r) => [r.country, r.peak]));
  return {
    since: first.rows[0]?.day ?? null,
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
      total: users.rows.reduce((sum, r) => sum + r.count, 0),
      weekly: cumulative(users.rows, today, ACCOUNT_WEEKS),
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
