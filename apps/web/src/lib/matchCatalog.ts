// Stored online matches grouped by map and by civilization, for /maps and /civs.
// Players' names never get here. Pure, so it is testable.
import { matchPath, nameSlug, teamSizes } from "./matchSlug.ts";

export type CatalogRow = { id: string; mapName: string | null; durationMs: number; players: unknown };
export type CatalogMatch = { id: string; path: string; map: string | null; size: string | null; durationMs: number; civs: string[] };
export type Count = { slug: string; name: string; games: number };
export type Group = Count & {
  medianMs: number;
  /** The other side, most played first: civilizations on a map, maps of a civilization. */
  played: Count[];
  latest: CatalogMatch[];
};
export type Catalog = { maps: Group[]; civs: Group[] };

/** Groups with fewer matches say too little for a search engine. */
export const MIN_INDEXED = 3;
const TOP = 10;
const LATEST = 20;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

const byGames = (a: Count, b: Count) => b.games - a.games || a.name.localeCompare(b.name);

class Grouping {
  #groups = new Map<string, { name: string; matches: CatalogMatch[]; played: Map<string, Count> }>();

  /** A match counts once per group and per name, however many players picked the same civilization. */
  add(name: string | null, match: CatalogMatch, others: Array<string | null>) {
    const slug = nameSlug(name);
    if (!name || !slug) return;
    let group = this.#groups.get(slug);
    if (!group) this.#groups.set(slug, (group = { name, matches: [], played: new Map() }));
    group.matches.push(match);
    for (const other of others) {
      const otherSlug = nameSlug(other);
      if (!other || !otherSlug) continue;
      const count = group.played.get(otherSlug) ?? { slug: otherSlug, name: other, games: 0 };
      count.games++;
      group.played.set(otherSlug, count);
    }
  }

  list(): Group[] {
    return [...this.#groups]
      .map(([slug, g]) => ({
        slug,
        name: g.name,
        games: g.matches.length,
        medianMs: median(g.matches.map((m) => m.durationMs)),
        played: [...g.played.values()].sort(byGames).slice(0, TOP),
        latest: g.matches.slice(0, LATEST),
      }))
      .sort(byGames);
  }
}

/** `rows` newest first. */
export function buildCatalog(rows: CatalogRow[]): Catalog {
  const maps = new Grouping();
  const civs = new Grouping();
  for (const row of rows) {
    const picks = (Array.isArray(row.players) ? row.players : [])
      .map((p) => (p as { civilization?: unknown } | null)?.civilization)
      .filter((c): c is string => typeof c === "string" && c !== "");
    const match: CatalogMatch = {
      id: row.id,
      path: matchPath(row.id, row.mapName, row.players),
      map: row.mapName,
      size: teamSizes(row.players),
      durationMs: row.durationMs,
      civs: picks,
    };
    const different = [...new Set(picks)];
    maps.add(row.mapName, match, different);
    for (const civ of different) civs.add(civ, match, [row.mapName]);
  }
  return { maps: maps.list(), civs: civs.list() };
}
