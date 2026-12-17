// Stored online matches grouped by map and by civilization, for /maps and /civs.
// Players' names never get here. Pure, so it is testable.
import { matchPath, nameSlug, teamSizes } from "./matchSlug.ts";
import { openingPath, readOpening, summarizeOpenings, type Opening, type OpeningSummary } from "./openings.ts";

export type CatalogRow = { id: string; mapName: string | null; durationMs: number; players: unknown; results?: unknown };
export type CatalogMatch = { id: string; path: string; map: string | null; size: string | null; durationMs: number; civs: string[] };
export type FeaturedMatch = CatalogMatch & { rating: number };
/** `won` of the `decided` matches: those with a known result and the civilization on one side only. */
export type Count = { slug: string; name: string; games: number; won: number; decided: number };
export type Group = Count & {
  medianMs: number;
  /** The other side, most played first: civilizations on a map, maps of a civilization. */
  played: Count[];
  latest: CatalogMatch[];
  openings: OpeningSummary;
};
export type Catalog = { maps: Group[]; civs: Group[]; featured: FeaturedMatch[] };

/** Groups with fewer matches say too little for a search engine. */
export const MIN_INDEXED = 3;
/** With fewer decided matches a win rate is mostly luck. */
export const MIN_DECIDED = 5;
// Featured: the best rated of the latest matches, leaving out early resignations.
const FEATURED = 6;
const FEATURED_FROM = 500;
const FEATURED_MIN_RATING = 1500;
const FEATURED_MIN_MS = 10 * 60_000;
const TOP = 10;
const LATEST = 20;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** Share of wins, 0 to 100, or null with too few decided matches. */
export function winRate({ won, decided }: Pick<Count, "won" | "decided">): number | null {
  return decided >= MIN_DECIDED ? Math.round((won / decided) * 100) : null;
}

type Result = { won: boolean; rating: number | null };

/** Stored results by profile id. */
function readResults(value: unknown): Map<number, Result> {
  const out = new Map<number, Result>();
  for (const r of Array.isArray(value) ? (value as Array<Record<string, unknown> | null>) : []) {
    if (typeof r?.profile_id !== "number" || typeof r.won !== "boolean") continue;
    out.set(r.profile_id, { won: r.won, rating: typeof r.rating === "number" ? r.rating : null });
  }
  return out;
}

/** Did the side with this civilization win? Null if both had it or it isn't known. */
type Won = boolean | null;
type CatalogOpening = { civ: string | null; opening: Opening };
export type GroupFragment = {
  slug: string;
  name: string;
  matches: CatalogMatch[];
  played: Count[];
  won: number;
  decided: number;
  openings: Array<{ buildings: Opening["buildings"]; path: string }>;
};

function tally(count: Pick<Count, "won" | "decided">, won: Won) {
  if (won == null) return;
  count.decided++;
  if (won) count.won++;
}

const byGames = (a: Count, b: Count) => b.games - a.games || a.name.localeCompare(b.name);

class Grouping {
  #groups = new Map<string, { name: string; matches: CatalogMatch[]; played: Map<string, Count>; won: number; decided: number; openings: Array<{ buildings: Opening["buildings"]; path: string }> }>();

  /** A match counts once per group and per name, however many players picked the same civilization. */
  add(name: string | null, match: CatalogMatch, others: Array<{ name: string | null; won: Won }>, openings: CatalogOpening[], won: Won = null) {
    const slug = nameSlug(name);
    if (!name || !slug) return;
    let group = this.#groups.get(slug);
    if (!group) this.#groups.set(slug, (group = { name, matches: [], played: new Map(), won: 0, decided: 0, openings: [] }));
    group.matches.push(match);
    for (const { opening } of openings) {
      group.openings.push({ buildings: opening.buildings, path: openingPath(match.path, opening.player) });
    }
    tally(group, won);
    for (const other of others) {
      const otherSlug = nameSlug(other.name);
      if (!other.name || !otherSlug) continue;
      const count = group.played.get(otherSlug) ?? { slug: otherSlug, name: other.name, games: 0, won: 0, decided: 0 };
      count.games++;
      tally(count, other.won);
      group.played.set(otherSlug, count);
    }
  }

  fragments(): GroupFragment[] {
    return [...this.#groups].map(([slug, group]) => ({ ...group, slug, played: [...group.played.values()] }));
  }

  list(): Group[] {
    return [...this.#groups]
      .map(([slug, g]) => ({
        slug,
        name: g.name,
        games: g.matches.length,
        won: g.won,
        decided: g.decided,
        medianMs: median(g.matches.map((m) => m.durationMs)),
        played: [...g.played.values()].sort(byGames).slice(0, TOP),
        latest: g.matches.slice(0, LATEST),
        openings: summarizeOpenings(g.openings),
      }))
      .sort(byGames);
  }
}

function addRow(row: CatalogRow, maps: Grouping, civs: Grouping): FeaturedMatch | null {
  const players = (Array.isArray(row.players) ? row.players : []) as Array<{ civilization?: unknown; profile_id?: unknown; team_id?: unknown; opening?: unknown; number?: unknown } | null>;
  const results = readResults(row.results);
  const picks: string[] = [];
  const openings: CatalogOpening[] = [];
  const wonWith = new Map<string, Won>();
  const sideOf = new Map<string, string>();
  const ratings: number[] = [];
  for (const [k, p] of players.entries()) {
    const result = results.get(Number(p?.profile_id ?? NaN));
    if (result?.rating != null) ratings.push(result.rating);
    const civ = p?.civilization;
    const opening = readOpening(p);
    if (opening) openings.push({ civ: typeof civ === "string" ? civ : null, opening });
    if (typeof civ !== "string" || civ === "") continue;
    picks.push(civ);
    const won = result?.won ?? null;
    // Team 1 (or less) is no team: each of those players is a side.
    const side = Number(p?.team_id ?? 0) > 1 ? `team ${p?.team_id}` : `player ${k}`;
    const again = sideOf.has(civ);
    if (!again) sideOf.set(civ, side);
    wonWith.set(civ, again && (sideOf.get(civ) !== side || wonWith.get(civ) !== won) ? null : won);
  }
  const match: CatalogMatch = {
    id: row.id,
    path: matchPath(row.id, row.mapName, row.players),
    map: row.mapName,
    size: teamSizes(row.players),
    durationMs: row.durationMs,
    civs: picks,
  };
  maps.add(row.mapName, match, [...wonWith].map(([name, won]) => ({ name, won })), openings);
  for (const [civ, won] of wonWith) civs.add(civ, match, [{ name: row.mapName, won }], openings.filter((o) => o.civ === civ), won);
  // Everyone's rating is known: one strong player doesn't make the match.
  if (row.durationMs >= FEATURED_MIN_MS && ratings.length > 1 && ratings.length === players.length) {
    const rating = Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length);
    if (rating >= FEATURED_MIN_RATING) return { ...match, rating };
  }
  return null;
}

/** Contributions of one match, without truncating groups or opening examples. */
export function catalogFragment(row: CatalogRow) {
  const maps = new Grouping();
  const civs = new Grouping();
  const featured = addRow(row, maps, civs);
  return { maps: maps.fragments(), civs: civs.fragments(), featured };
}

/** `rows` newest first. */
export function buildCatalog(rows: CatalogRow[]): Catalog {
  const maps = new Grouping();
  const civs = new Grouping();
  const rated: FeaturedMatch[] = [];
  for (const [i, row] of rows.entries()) {
    const featured = addRow(row, maps, civs);
    if (i < FEATURED_FROM && featured) rated.push(featured);
  }
  const featured = rated.sort((a, b) => b.rating - a.rating).slice(0, FEATURED);
  return { maps: maps.list(), civs: civs.list(), featured };
}
