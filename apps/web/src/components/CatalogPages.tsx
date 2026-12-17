// /maps, /maps/<map>, /civs and /civs/<civilization>: the same two pages with
// the sides swapped. Rendered on the server.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatTime } from "@aoe2-replays/viewer";
import { matchCatalog } from "@/lib/catalog";
import { OpeningTable } from "@/components/OpeningTable";
import { MIN_DECIDED, MIN_INDEXED, winRate, type Count } from "@/lib/matchCatalog";
import { pageMeta, serverMessages } from "@/lib/pageMeta";

export type CatalogKind = "maps" | "civs";

const other = (kind: CatalogKind): CatalogKind => (kind === "maps" ? "civs" : "maps");
const percent = (c: Count) => {
  const rate = winRate(c);
  return rate == null ? "—" : `${rate}%`;
};
const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));

async function groupOf(kind: CatalogKind, slug: string) {
  return (await matchCatalog())[kind].find((g) => g.slug === slug) ?? null;
}

export async function catalogListMeta(kind: CatalogKind): Promise<Metadata> {
  const c = (await serverMessages()).catalog;
  return kind === "maps" ? pageMeta(c.mapsTitle, c.mapsLead, "/maps") : pageMeta(c.civsTitle, c.civsLead, "/civs");
}

export async function catalogGroupMeta(kind: CatalogKind, slug: string): Promise<Metadata> {
  const group = await groupOf(kind, slug).catch(() => null);
  if (!group) return {};
  const c = (await serverMessages()).catalog;
  const text = (kind === "maps" ? c.mapText : c.civText)(group.name, group.games, minutes(group.medianMs));
  return {
    ...pageMeta((kind === "maps" ? c.mapTitle : c.civTitle)(group.name), text, `/${kind}/${slug}`),
    ...(group.games < MIN_INDEXED ? { robots: { index: false, follow: true } } : {}),
  };
}

export async function CatalogListPage({ kind }: { kind: CatalogKind }) {
  const t = await serverMessages();
  const c = t.catalog;
  const groups = await matchCatalog().then((all) => all[kind], () => null);
  return (
    <main className="page">
      <article className="prose-page">
        <h1>{kind === "maps" ? c.mapsTitle : c.civsTitle}</h1>
        <p className="guide-lead">{kind === "maps" ? c.mapsLead : c.civsLead}</p>
        {groups && groups.length > 0 ? (
          <>
            <div className="table-scroll catalog-table">
              <table className="stats ratings">
                <thead>
                  <tr>
                    <th scope="col">{kind === "maps" ? t.profile.maps : t.profile.civs}</th>
                    <th scope="col">{t.profile.games}</th>
                    {kind === "civs" && <th scope="col">{t.profile.winRate}</th>}
                    <th scope="col">{c.median}</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.slug}>
                      <th scope="row">
                        <Link href={`/${kind}/${g.slug}`}>{g.name}</Link>
                      </th>
                      <td>{g.games}</td>
                      {kind === "civs" && <td>{percent(g)}</td>}
                      <td>{formatTime(g.medianMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="catalog-note">
              {c.sample} {kind === "civs" && c.winRateNote(MIN_DECIDED)}
            </p>
          </>
        ) : (
          <p className="catalog-note">{groups ? c.empty : c.unavailable}</p>
        )}
        <p className="guide-back">
          <Link href={`/${other(kind)}`}>{kind === "maps" ? c.civsTitle : c.mapsTitle}</Link>
        </p>
      </article>
    </main>
  );
}

function PlayedTable({ kind, label, rows, games, wins }: { kind: CatalogKind; label: string; rows: Count[]; games: string; wins: string }) {
  return (
    <div className="table-scroll catalog-table">
      <table className="stats ratings">
        <thead>
          <tr>
            <th scope="col">{label}</th>
            <th scope="col">{games}</th>
            <th scope="col">{wins}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.slug}>
              <th scope="row">
                <Link href={`/${kind}/${r.slug}`}>{r.name}</Link>
              </th>
              <td>{r.games}</td>
              <td>{percent(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export async function CatalogGroupPage({ kind, slug }: { kind: CatalogKind; slug: string }) {
  const group = await groupOf(kind, slug);
  if (!group) notFound();
  const t = await serverMessages();
  const c = t.catalog;
  return (
    <main className="page">
      <article className="prose-page">
        <h1>{(kind === "maps" ? c.mapTitle : c.civTitle)(group.name)}</h1>
        <p className="guide-lead">
          {(kind === "maps" ? c.mapText : c.civText)(group.name, group.games, minutes(group.medianMs))}
        </p>
        {group.played.length > 0 && (
          <section>
            <h2>{kind === "maps" ? c.civsPlayed : c.mapsPlayed}</h2>
            <PlayedTable
              kind={other(kind)}
              label={kind === "maps" ? t.profile.civs : t.profile.maps}
              rows={group.played}
              games={t.profile.games}
              wins={t.profile.winRate}
            />
          </section>
        )}
        {group.openings.sample >= MIN_INDEXED && <OpeningTable stats={group.openings} words={t.openings} />}
        <section>
          <h2>{c.latest}</h2>
          <ul className="guide-list catalog-matches">
            {group.latest.map((m) => (
              <li key={m.id}>
                <Link href={m.path} prefetch={false}>
                  {[m.map ?? t.common.unknownMap, m.size, formatTime(m.durationMs)].filter(Boolean).join(" · ")}
                </Link>
                <p>{m.civs.join(", ")}</p>
              </li>
            ))}
          </ul>
        </section>
        <p className="catalog-note">
          {c.sample} {c.winRateNote(MIN_DECIDED)}
        </p>
        <p className="guide-back">
          <Link href={`/${kind}`}>{kind === "maps" ? c.mapsTitle : c.civsTitle}</Link>
        </p>
      </article>
    </main>
  );
}
