// Counts visits for the public statistics, keeping only totals per day.
//
// To count a visitor once a day, each one leaves marks: hashes of their address
// and browser with a random key. The key is only in memory, never in the
// database or its backups, and changes every day: without it a mark says nothing,
// and nobody can be followed from one day to the next. The price: a restart
// makes a new key, so whoever comes back that same day counts again. Like
// ratelimit.ts, this expects a single web instance.
import { createHmac, randomBytes } from "node:crypto";
import { pickLocale } from "@/i18n/messages";
import { clientIp, limitAddress, visitorCountry } from "@/lib/clientIp";
import { db, sql } from "@/lib/db";
import { type Windows, allow } from "@/lib/ratelimit";
import { type PlayKind, type Section, addDays, dayOf, deviceOf, isBot } from "@/lib/statsSummary";
import { logError } from "@/lib/log";

/** Adds one to a total. With `mark`, only if nobody left that mark today. */
type Add = { metric: string; key?: string; mark?: string };

/** Longest range of /stats, twice. Totals older than that say nothing on the page. */
const KEEP_DAYS = 730;

const hmac = (key: string, value: string) => createHmac("sha256", key).update(value).digest("base64url");

/** Leaves the marks and adds to the totals in one statement: either everything is stored or nothing. */
async function add(day: string, adds: Add[]) {
  // Marks first and always in the same order, so two visits at once can't wait for each other.
  const order = ({ metric, key = "", mark }: Add) => `${mark ? 0 : 1} ${metric} ${key}`;
  const rows = [...adds].sort((a, b) => (order(a) < order(b) ? -1 : 1));
  const marks = [...new Set(rows.flatMap((r) => r.mark ?? []))].sort();
  await sql().query(
    `WITH fresh AS (
      INSERT INTO visit_marks (day, mark)
      SELECT $1::date, mark FROM unnest($2::text[]) AS m(mark)
      ON CONFLICT DO NOTHING
      RETURNING mark
    )
    INSERT INTO daily_stats (day, metric, key, count)
    SELECT $1::date, metric, key, 1
    FROM unnest($3::text[], $4::text[], $5::text[]) AS t(metric, key, mark)
    WHERE t.mark = '' OR t.mark IN (SELECT mark FROM fresh)
    ON CONFLICT (metric, day, key) DO UPDATE SET count = daily_stats.count + 1`,
    [day, marks, rows.map((r) => r.metric), rows.map((r) => r.key ?? ""), rows.map((r) => r.mark ?? "")],
  );
}

/** Counts something that already happened (an upload, a download). Never fails: it did happen. */
export async function countEvent(metric: "uploads" | "downloads") {
  await add(dayOf(new Date()), [{ metric }]).catch((err) => logError("could not count", metric, err));
}

let today = { day: "", key: "", run: "" };

/** The day's key, and a random name for it (`run`) that can be stored: it says nothing about the key. */
function keyOf(day: string) {
  if (today.day !== day) today = { day, key: randomBytes(32).toString("base64url"), run: randomBytes(6).toString("base64url") };
  return today;
}

// Apart from the other limits: visits from many addresses must not push out the login's.
// The site's own limit is apart too, or the addresses it holds back could push it out.
const perAddress: Windows = new Map();
const siteWide: Windows = new Map();

type Visitor = { address: string; userAgent: string };

/** Who to count, or null for bots and whoever sends too many. */
function visitorOf(headers: Headers): Visitor | null {
  const userAgent = headers.get("user-agent");
  if (!userAgent || isBot(userAgent)) return null;
  const ip = clientIp(headers);
  const address = ip ? limitAddress(ip) : "local";
  const now = Date.now();
  // Nobody opens this many pages: it keeps one address from inflating the totals or filling the table.
  if (!allow(`minute:${address}`, 60, 60_000, now, perAddress) || !allow(`day:${address}`, 1000, 86400_000, now, perAddress)) return null;
  // Nor does the whole site get this many: counting must never slow down the database for the rest.
  if (!allow("all", 1200, 60_000, now, siteWide)) return null;
  return { address, userAgent };
}

/**
 * The mark of doing `what` today. `visitor` tells browsers behind one address
 * apart; `address` doesn't, for the totals that decide what may be published:
 * a browser's name is easy to change.
 */
function marksFor(day: string, what: string, { address, userAgent }: Visitor) {
  const mark = (...who: string[]) => hmac(keyOf(day).key, JSON.stringify([what, ...who]));
  return { visitor: mark(address, userAgent), address: mark(address) };
}

/** A page view, and the visitor's country, device and language if it is their first one today. */
export async function countPage(request: Request, section: Section) {
  const visitor = visitorOf(request.headers);
  if (!visitor) return;
  const day = dayOf(new Date());
  const mark = marksFor(day, "visit", visitor);
  const country = visitorCountry(request.headers);
  const cookie = /(?:^|;\s*)lang=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  await add(day, [
    { metric: "views" },
    { metric: "section", key: section },
    { metric: "visitors", mark: mark.visitor },
    { metric: "device", key: deviceOf(visitor.userAgent), mark: mark.visitor },
    { metric: "language", key: pickLocale(cookie, request.headers.get("accept-language")), mark: mark.visitor },
    { metric: "country", key: country ?? "", mark: mark.address },
    // Apart for each key: after a restart the same address counts again, and it must not pass for another one.
    ...(country ? [{ metric: "country_run", key: `${country} ${keyOf(day).run}`, mark: mark.address }] : []),
  ]);
}

/**
 * A replay watched: once a day per visitor and replay. For an uploaded one only the
 * total is kept, never which, and it must come from someone allowed to see it.
 */
export async function countPlay(request: Request, kind: PlayKind, id: string) {
  const visitor = visitorOf(request.headers);
  if (!visitor) return;
  if (kind !== "upload" && !(await db().orm.public.Match.where({ id }).select("id").first())) return;
  const day = dayOf(new Date());
  const mark = marksFor(day, `play:${id}`, visitor);
  await add(day, [
    { metric: "plays", key: kind, mark: mark.visitor },
    ...(kind === "upload" ? [] : [{ metric: "match", key: id, mark: mark.address }]),
  ]);
}

/** Runs every hour: deletes the marks of past days. */
export async function deleteStaleVisits() {
  // `@db.Date` columns are ISO dates ("2026-12-24"), which compare in order as text.
  const today = dayOf(new Date());
  const oldest = addDays(today, -KEEP_DAYS);
  await db().orm.public.VisitMark.where((m) => m.day.lt(today)).deleteAndCount();
  await db().orm.public.DailyStat.where((s) => s.day.lt(oldest)).deleteAndCount();
}
