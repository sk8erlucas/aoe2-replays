// Counts visits for the public statistics, keeping only totals per day.
//
// To count a visitor once a day, each one leaves a mark: a hash of their address
// and browser with a key made at random for that day. Keys and marks are deleted
// when the day ends, so nobody can be followed from one day to the next. The
// key also needs IP_HASH_SECRET: a copy of the database isn't enough to test addresses.
import { createHmac, randomBytes } from "node:crypto";
import { pickLocale } from "@/i18n/messages";
import { clientIp, limitAddress, visitorCountry } from "@/lib/clientIp";
import { db } from "@/lib/db";
import { allow } from "@/lib/ratelimit";
import { type PlayKind, type Section, dayOf, deviceOf, isBot } from "@/lib/statsSummary";

type Add = { metric: string; key?: string };

/** Longest range of /stats, twice. Totals older than that say nothing on the page. */
const KEEP_DAYS = 730;

const hmac = (key: string, value: string) => createHmac("sha256", key).update(value).digest("base64url");

/** Adds one to each total, all at once. */
async function add(day: string, adds: Add[]) {
  // Always in the same order, so two visits at once can't wait for each other.
  const rows = adds.map(({ metric, key = "" }) => ({ metric, key })).sort((a, b) => (a.metric + a.key < b.metric + b.key ? -1 : 1));
  await db().$executeRaw`
    INSERT INTO daily_stats (day, metric, key, count)
    SELECT ${day}::date, metric, key, 1
    FROM unnest(${rows.map((r) => r.metric)}::text[], ${rows.map((r) => r.key)}::text[]) AS t(metric, key)
    ON CONFLICT (metric, day, key) DO UPDATE SET count = daily_stats.count + 1`;
}

/** Counts something that already happened (an upload, a download). Never fails: it did happen. */
export async function countEvent(metric: "uploads" | "downloads") {
  await add(dayOf(new Date()), [{ metric }]).catch((err) => console.error("could not count", metric, err));
}

let today: { day: string; key: Promise<string> } | null = null;

async function readKey(day: string): Promise<string> {
  const row = { day: new Date(day), key: randomBytes(32).toString("base64url") };
  await db().visitKey.createMany({ data: [row], skipDuplicates: true });
  const stored = await db().visitKey.findUniqueOrThrow({ where: { day: row.day } });
  return hmac(process.env.IP_HASH_SECRET ?? "dev-only-secret", stored.key);
}

function keyOf(day: string): Promise<string> {
  if (today?.day === day) return today.key;
  const entry = { day, key: readKey(day) };
  today = entry;
  entry.key.catch(() => {
    if (today === entry) today = null;
  });
  return entry.key;
}

type Visitor = { address: string; userAgent: string };

/** Who to count, or null for bots and whoever sends too many. */
function visitorOf(headers: Headers): Visitor | null {
  const userAgent = headers.get("user-agent");
  if (!userAgent || isBot(userAgent)) return null;
  const ip = clientIp(headers);
  const address = ip ? limitAddress(ip) : "local";
  // Nobody opens this many pages: it keeps one address from inflating the totals or filling the table.
  if (!allow(`visit:${address}`, 60, 60_000) || !allow(`visits:${address}`, 1000, 86400_000)) return null;
  return { address, userAgent };
}

/** True the first time this visitor does `what` today. */
async function firstToday(day: string, what: string, { address, userAgent }: Visitor): Promise<boolean> {
  const mark = hmac(await keyOf(day), JSON.stringify([what, address, userAgent]));
  const { count } = await db().visitMark.createMany({ data: [{ day: new Date(day), mark }], skipDuplicates: true });
  return count === 1;
}

/** A page view, and the visitor's country, device and language if it is their first one today. */
export async function countPage(request: Request, section: Section) {
  const visitor = visitorOf(request.headers);
  if (!visitor) return;
  const day = dayOf(new Date());
  const adds: Add[] = [{ metric: "views" }, { metric: "section", key: section }];
  if (await firstToday(day, "visit", visitor)) {
    const cookie = /(?:^|;\s*)lang=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1];
    adds.push(
      { metric: "visitors" },
      { metric: "country", key: visitorCountry(request.headers) ?? "" },
      { metric: "device", key: deviceOf(visitor.userAgent) },
      { metric: "language", key: pickLocale(cookie, request.headers.get("accept-language")) },
    );
  }
  await add(day, adds);
}

/** A replay watched: once a day per visitor and replay. For an uploaded one only the total is kept, never which. */
export async function countPlay(request: Request, kind: PlayKind, id: string) {
  const visitor = visitorOf(request.headers);
  if (!visitor) return;
  if (kind !== "upload" && (await db().match.count({ where: { id } })) === 0) return;
  const day = dayOf(new Date());
  if (!(await firstToday(day, `play:${id}`, visitor))) return;
  await add(day, [{ metric: "plays", key: kind }, ...(kind === "upload" ? [] : [{ metric: "match", key: id }])]);
}

/** Runs every hour: forgets yesterday's keys and marks. */
export async function deleteStaleVisits() {
  const day = new Date(dayOf(new Date()));
  await db().visitKey.deleteMany({ where: { day: { lt: day } } });
  await db().visitMark.deleteMany({ where: { day: { lt: day } } });
  await db().dailyStat.deleteMany({ where: { day: { lt: new Date(day.getTime() - KEEP_DAYS * 86400_000) } } });
}
