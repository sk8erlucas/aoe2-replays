// Readable match addresses: /m/516586396-black-forest-4v4. Only the number
// identifies the match; the rest comes from the stored replay (map and team
// sizes, never player names) and any other text after the number still works.

const MAX_MAP = 40;

/** The match id in the address, with or without the text after it. Null if it isn't one. */
export function matchIdOf(param: string): string | null {
  return /^(\d{1,12})(?:-.*)?$/.exec(param)?.[1] ?? null;
}

/** A name as part of an address: "Black Forest" -> "black-forest". Empty without latin letters or digits. */
export function nameSlug(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_MAP)
    .replace(/^-+|-+$/g, "");
}

/** "4v4", "ffa", or null if there is only one team. */
export function teamSizes(players: unknown): string | null {
  const sizes = new Map<unknown, number>();
  for (const p of Array.isArray(players) ? players : []) {
    const team = (p as { team_id?: unknown } | null)?.team_id ?? 0;
    sizes.set(team, (sizes.get(team) ?? 0) + 1);
  }
  if (sizes.size < 2) return null;
  const list = [...sizes.values()].sort((a, b) => b - a);
  return list.length > 2 && list[0] === 1 ? "ffa" : list.join("v");
}

/** The match's canonical path. Map names without latin letters are left out. */
export function matchPath(id: string, mapName: string | null | undefined, players: unknown): string {
  return `/m/${[id, nameSlug(mapName), teamSizes(players)].filter(Boolean).join("-")}`;
}

/** `path` with a page's search params (?p=, ?t=), for redirects. */
export function withQuery(path: string, query: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) params.append(key, v);
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}
