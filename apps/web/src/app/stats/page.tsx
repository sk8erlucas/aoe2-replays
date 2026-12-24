// Public statistics of the site. Rendered on the server; only totals get here.
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { formatTime } from "@aoe2-replays/viewer";
import { TimeChart, WorldMap } from "@/components/StatsCharts";
import { MESSAGES, REPO_URL, pickLocale } from "@/i18n/messages";
import { pageMeta, serverMessages } from "@/lib/pageMeta";
import { siteStats } from "@/lib/stats";
import { DEFAULT_RANGE, MIN_COUNTRY, MIN_COUNTRY_DAY, MIN_MATCH_VIEWS, RANGES, isWeekly, parseRange, type Entry, type Point } from "@/lib/statsSummary";
import { logError } from "@/lib/log";

const CODE_URL = `${REPO_URL}/blob/main/apps/web/src/lib/visits.ts`;

export async function generateMetadata(): Promise<Metadata> {
  const { stats } = await serverMessages();
  return pageMeta(stats.title, stats.lead, "/stats");
}

type BarRow = { key: string; label: string; count: number; text: string };

/** One bar per row, sharing a scale: the value is always written next to it. */
function Bars({ rows, empty }: { rows: BarRow[]; empty: string }) {
  if (rows.length === 0) return <p className="chart-empty">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <ul className="bar-list">
      {rows.map((r) => (
        <li key={r.key}>
          <span>{r.label}</span>
          <strong>{r.text}</strong>
          <i aria-hidden="true">
            <b style={{ width: `${(r.count / max) * 100}%` }} />
          </i>
        </li>
      ))}
    </ul>
  );
}

export default async function StatsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = pickLocale((await cookies()).get("lang")?.value, (await headers()).get("accept-language"));
  const t = MESSAGES[locale];
  const s = t.stats;
  const range = parseRange((await searchParams).days);
  const stats = await siteStats(range).catch((err) => {
    logError("could not read the statistics", err);
    return null;
  });
  if (!stats) {
    return (
      <main className="page message-page">
        <h1>{s.title}</h1>
        <p className="muted">{s.unavailable}</p>
      </main>
    );
  }

  const number = (n: number) => n.toLocaleString(locale);
  const date = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Date(day).toLocaleDateString(t.common.dateLocale, { ...options, timeZone: "UTC" });
  // The year only where the same day could appear twice.
  const points = (list: Point[], weekly: boolean) =>
    list.map((p) => {
      const short = date(p.day, { day: "numeric", month: "short", ...(weekly && { year: "2-digit" }) });
      return { label: weekly ? s.weekOf(short) : short, short, values: p.values };
    });
  const inRange = (list: Point[]) => points(list, list.length > 0 && isWeekly(list[0].day, stats.today));
  const regions = new Intl.DisplayNames([locale], { type: "region" });
  const countries = stats.countries.shown.map((c) => ({ code: c.key, name: regions.of(c.key) ?? c.key, visitors: c.count }));
  const bars = (entries: Entry[], names: Record<string, string>, share = false): BarRow[] => {
    const total = entries.reduce((sum, e) => sum + e.count, 0);
    return entries.map((e) => ({
      key: e.key,
      label: names[e.key] ?? e.key,
      count: e.count,
      text: share ? (e.count / total).toLocaleString(locale, { style: "percent" }) : number(e.count),
    }));
  };

  return (
    <main className="page">
      <div className="container stats-page">
        <h1>{s.title}</h1>
        <p className="guide-lead">{s.lead}</p>
        <nav className="range-picker" aria-label={s.period}>
          {RANGES.map((r) => (
            <Link key={r} href={r === DEFAULT_RANGE ? "/stats" : `/stats?days=${r}`} aria-current={r === range ? "page" : undefined} prefetch={false}>
              {s.days(r)}
            </Link>
          ))}
        </nav>

        <dl className="stat-tiles">
          {(["visitors", "views", "plays", "uploads", "downloads"] as const).map((key) => (
            <div key={key}>
              <dt>{s.totals[key]}</dt>
              <dd>{number(stats.totals[key])}</dd>
            </div>
          ))}
          <div>
            <dt>{s.totals.accounts}</dt>
            <dd>{number(stats.accounts.total)}</dd>
          </div>
        </dl>
        <p className="stats-note">{stats.since ? s.since(date(stats.since, { day: "numeric", month: "long", year: "numeric" })) : s.notStarted}</p>

        <section className="stats-card">
          <h2>{s.traffic}</h2>
          <TimeChart title={s.traffic} names={[s.totals.visitors, s.totals.views]} points={inRange(stats.traffic)} />
        </section>

        <section className="stats-card">
          <h2>{s.countries}</h2>
          <p className="stats-note">{s.countriesNote(MIN_COUNTRY, MIN_COUNTRY_DAY)}</p>
          <div className="stats-map">
            <WorldMap title={s.countries} countries={countries} />
            <div className="table-scroll country-table" tabIndex={0} role="region" aria-label={s.countries}>
              <table className="stats ratings">
                <thead>
                  <tr>
                    <th scope="col">{s.country}</th>
                    <th scope="col">{s.totals.visitors}</th>
                  </tr>
                </thead>
                <tbody>
                  {countries.map((c) => (
                    <tr key={c.code}>
                      <th scope="row">{c.name}</th>
                      <td>{number(c.visitors)}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">{s.otherCountries}</th>
                    <td>{number(stats.countries.other)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <div className="stats-grid">
          <section className="stats-card">
            <h2>{s.totals.plays}</h2>
            <TimeChart title={s.totals.plays} names={[s.totals.plays]} points={inRange(stats.plays)} kind="columns" />
            <h3>{s.playKindsTitle}</h3>
            <Bars rows={bars(stats.playKinds, s.playKinds)} empty={s.empty} />
          </section>
          <section className="stats-card">
            <h2>{s.topMatches}</h2>
            {stats.topMatches.length === 0 ? (
              <p className="chart-empty">{s.topEmpty(MIN_MATCH_VIEWS)}</p>
            ) : (
              <ol className="top-matches">
                {stats.topMatches.map((m) => (
                  <li key={m.id}>
                    <div>
                      <Link href={m.path} prefetch={false}>
                        {[m.map ?? t.common.unknownMap, m.size, formatTime(m.durationMs)].filter(Boolean).join(" · ")}
                      </Link>
                      <p>{m.players.join(", ")}</p>
                    </div>
                    <strong>{s.views(number(m.views))}</strong>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="stats-card">
            <h2>{s.sections}</h2>
            <Bars rows={bars(stats.sections, s.sectionNames)} empty={s.empty} />
          </section>
          <section className="stats-card">
            <h2>{s.devices}</h2>
            <Bars rows={bars(stats.devices, s.deviceNames, true)} empty={s.empty} />
            <h2>{s.languages}</h2>
            <Bars rows={bars(stats.languages, s.languageNames, true)} empty={s.empty} />
          </section>

          <section className="stats-card">
            <h2>{s.totals.uploads}</h2>
            <TimeChart title={s.totals.uploads} names={[s.totals.uploads]} points={inRange(stats.uploads)} kind="columns" />
          </section>
          <section className="stats-card">
            <h2>{s.totals.downloads}</h2>
            <TimeChart title={s.totals.downloads} names={[s.totals.downloads]} points={inRange(stats.downloads)} kind="columns" />
          </section>
        </div>

        <section className="stats-card">
          <h2>{s.accountsTitle}</h2>
          <TimeChart title={s.accountsTitle} names={[s.totals.accounts]} points={points(stats.accounts.weekly, true)} />
        </section>

        <section className="stats-how">
          <h2>{s.howTitle}</h2>
          <ul>
            {s.how(MIN_COUNTRY).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p>
            <Link href="/privacy">{t.footer.privacy}</Link> · <a href={CODE_URL}>{s.code}</a>
          </p>
        </section>
      </div>
    </main>
  );
}
