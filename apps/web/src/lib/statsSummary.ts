// What /stats counts and how the totals are shaped for the page. Pure and
// without `@/` imports, so the tests can load it directly.

/** Parts of the site. The browser sends one of these, never the address of the page. */
export const SECTIONS = ["home", "match", "replay", "player", "maps", "civs", "guides", "tools", "favorites", "stats", "account", "privacy", "other"] as const;
export type Section = (typeof SECTIONS)[number];

/** Where a replay was watched: an online match, an uploaded replay, or the viewer embedded in another site. */
export const PLAY_KINDS = ["match", "upload", "embed"] as const;
export type PlayKind = (typeof PLAY_KINDS)[number];

const BY_PATH: Record<string, Section> = {
  "": "home",
  m: "match",
  r: "replay",
  p: "player",
  maps: "maps",
  civs: "civs",
  guides: "guides",
  tools: "tools",
  favorites: "favorites",
  stats: "stats",
  account: "account",
  login: "account",
  register: "account",
  privacy: "privacy",
};

/** The section of an address, or null where visits aren't counted (pages shown inside other sites). */
export function sectionOf(pathname: string): Section | null {
  const first = pathname.split("/")[1] ?? "";
  if (first === "embed") return null;
  return Object.hasOwn(BY_PATH, first) ? BY_PATH[first] : "other";
}

export const isSection = (v: unknown): v is Section => (SECTIONS as readonly unknown[]).includes(v);
export const isPlayKind = (v: unknown): v is PlayKind => (PLAY_KINDS as readonly unknown[]).includes(v);

/** Search engines, link previews and monitors that run the page's scripts. Without a user agent it isn't a browser. */
export function isBot(userAgent: string | null): boolean {
  return !userAgent || /bot\b|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|monitor|pingdom|uptime|python|curl/i.test(userAgent);
}

export const deviceOf = (userAgent: string) => (/Mobi|Android|iPhone|iPad|Tablet/i.test(userAgent) ? "mobile" : "desktop");

/** Days a visitor can choose. The first is not the default. */
export const RANGES = [7, 30, 90, 365] as const;
export type Range = (typeof RANGES)[number];
export const DEFAULT_RANGE: Range = 30;

export const parseRange = (v: unknown): Range => RANGES.find((r) => String(r) === v) ?? DEFAULT_RANGE;

/** Countries with fewer visitors in the period are only shown added together: few enough could point to a person. */
export const MIN_COUNTRY = 5;
/**
 * And this many different addresses on a single day: visitors can't be told
 * apart from one day to the next, so five could be one person coming back.
 */
export const MIN_COUNTRY_DAY = 3;
/** Same for matches: one or two people watching isn't a ranking. */
export const MIN_MATCH_VIEWS = 3;

const DAY_MS = 86400_000;

/** A UTC day as YYYY-MM-DD. */
export const dayOf = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => dayOf(new Date(Date.parse(day) + n * DAY_MS));
/** The first day of a range that ends today. */
export const rangeStart = (today: string, days: number) => addDays(today, 1 - days);

export type DayCount = { day: string; metric: string; count: number };
/** One position on a chart: a day, or the week that starts on it. */
export type Point = { day: string; values: number[] };

/** More days than these don't fit one by one on a phone. */
const MAX_DAILY = 92;

/** The Monday of a day's week. */
const weekOf = (day: string) => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));

export const isWeekly = (from: string, today: string) => from < rangeStart(today, MAX_DAILY);

/**
 * One value per metric for every day (or week) of the range, with zeros where
 * nothing happened. It starts on the first day with data: before that nothing
 * was counted, which isn't a zero.
 */
export function series(rows: DayCount[], metrics: string[], from: string, today: string): Point[] {
  const own = rows.filter((r) => metrics.includes(r.metric) && r.day >= from && r.day <= today);
  if (own.length === 0) return [];
  const start = own.reduce((min, r) => (r.day < min ? r.day : min), today);
  const bucket = isWeekly(start, today) ? weekOf : (day: string) => day;
  const points = new Map<string, Point>();
  for (let day = start; day <= today; day = addDays(day, 1)) {
    const key = bucket(day);
    if (!points.has(key)) points.set(key, { day: key, values: metrics.map(() => 0) });
  }
  for (const r of own) points.get(bucket(r.day))!.values[metrics.indexOf(r.metric)] += r.count;
  return [...points.values()];
}

/** Running total at the end of each week, up to `weeks` back. */
export function cumulative(rows: Array<{ day: string; count: number }>, today: string, weeks: number): Point[] {
  if (rows.length === 0) return [];
  const sorted = [...rows].sort((a, b) => (a.day < b.day ? -1 : 1));
  const oldest = addDays(weekOf(today), -7 * (weeks - 1));
  const first = weekOf(sorted[0].day);
  const points: Point[] = [];
  let total = 0;
  let i = 0;
  for (let week = first > oldest ? first : oldest; week <= today; week = addDays(week, 7)) {
    const end = addDays(week, 7);
    for (; i < sorted.length && sorted[i].day < end; i++) total += sorted[i].count;
    points.push({ day: week, values: [total] });
  }
  return points;
}

export type Entry = { key: string; count: number };

/** Biggest first; same counts by name, so the order doesn't jump between visits. */
export const byCount = (a: Entry, b: Entry) => b.count - a.count || a.key.localeCompare(b.key);

/** `peak`: the most different addresses seen on one day. */
export type CountryEntry = Entry & { peak: number };

/** Countries that can be named, and everyone else (small countries and unknown ones) in one number. */
export function countries(entries: CountryEntry[]): { shown: Entry[]; other: number } {
  const shown = entries
    .filter((e) => /^[A-Z]{2}$/.test(e.key) && e.count >= MIN_COUNTRY && e.peak >= MIN_COUNTRY_DAY)
    .map(({ key, count }) => ({ key, count }))
    .sort(byCount);
  const total = entries.reduce((sum, e) => sum + e.count, 0);
  return { shown, other: total - shown.reduce((sum, e) => sum + e.count, 0) };
}

/**
 * Lower bounds of the map's color steps (5 at most): round numbers from
 * MIN_COUNTRY up to the biggest country, further apart as they grow, because a
 * few countries always have most of the visits.
 */
export function colorSteps(max: number, steps = 5): number[] {
  const round: number[] = [];
  for (let base = 1; base <= max; base *= 10) for (const m of [1, 2, 5]) if (base * m >= MIN_COUNTRY && base * m <= max) round.push(base * m);
  if (round.length <= steps) return round;
  return Array.from({ length: steps }, (_, i) => round[Math.round((i * (round.length - 1)) / (steps - 1))]);
}

export const stepOf = (count: number, bounds: number[]) => bounds.findLastIndex((b) => count >= b);

/** A round top for a chart's axis, and the half way mark when it is a whole number. */
export function axisTicks(max: number): number[] {
  if (max <= 1) return [0, 1];
  const base = 10 ** Math.floor(Math.log10(max));
  const top = [1, 2, 4, 5, 10].map((m) => m * base).find((v) => v >= max)!;
  return top % 2 === 0 ? [0, top / 2, top] : [0, top];
}
