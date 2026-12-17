// Small summaries of recorded commands, computed once when an online match is stored.
import type { ReplayData } from "@aoe2-replays/shared";

const BUILDINGS = {
  12: "barracks",
  45: "dock",
  68: "mill",
  84: "market",
  87: "range",
  101: "stable",
  103: "blacksmith",
  562: "lumberCamp",
  584: "miningCamp",
  1808: "muleCart",
} as const;

type BuildingId = keyof typeof BUILDINGS;
export type OpeningBuilding = (typeof BUILDINGS)[BuildingId];
export type Opening = { buildings: OpeningBuilding[]; player: number };
type Example = { buildings: OpeningBuilding[]; path: string };
export type OpeningSummary = { sample: number; rows: (Example & { count: number })[] };

const KEY_BUILDINGS = new Set<string>(Object.values(BUILDINGS));
const BUILDING_COUNT = 3;
const TIME_LIMIT = 15 * 60_000;
const CASTLE_TECH = 102;

export function recordedOpenings({ game, timeline }: Pick<ReplayData, "game" | "timeline">): Map<number, OpeningBuilding[]> {
  const opens = new Map<number, OpeningBuilding[]>();
  // Only compare matches using the default starting age option.
  if (game.starting_age_id !== 0) return opens;
  const eligible = new Set(game.players.filter((p) => !p.is_ai && p.number > 0).map((p) => p.number));
  for (const e of timeline) {
    if (e.t >= TIME_LIMIT || !eligible.size) break;
    const player = e.player;
    if (player == null || !eligible.has(player)) continue;
    if (e.type === "RESIGN" || (e.type === "RESEARCH" && e.technology_id === CASTLE_TECH)) {
      eligible.delete(player);
    } else if (e.type === "BUILD" && typeof e.building_id === "number" && Object.hasOwn(BUILDINGS, e.building_id)) {
      const key = BUILDINGS[e.building_id as BuildingId];
      const keys = opens.get(player) ?? [];
      if (keys.includes(key)) continue;
      keys.push(key);
      opens.set(player, keys);
      if (keys.length === BUILDING_COUNT) eligible.delete(player);
    }
  }
  return new Map([...opens].filter(([, keys]) => keys.length === BUILDING_COUNT));
}

export function readOpening(player: { opening?: unknown; number?: unknown } | null): Opening | null {
  const { opening, number } = player ?? {};
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number <= 0 ||
      !Array.isArray(opening) || opening.length !== BUILDING_COUNT || new Set(opening).size !== BUILDING_COUNT ||
      !opening.every((key) => typeof key === "string" && KEY_BUILDINGS.has(key))) return null;
  return { buildings: opening as OpeningBuilding[], player: number };
}

export function openingPath(path: string, player: number): string {
  return `${path}?bo=${player}`;
}

/** Input is newest first, so each row links to its latest recorded example. */
export function summarizeOpenings(entries: Example[]): OpeningSummary {
  const groups = new Map<string, Example & { count: number }>();
  for (const opening of entries) {
    const key = opening.buildings.join(":");
    const earlier = groups.get(key);
    if (earlier) earlier.count++;
    else groups.set(key, { ...opening, count: 1 });
  }
  const rows = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  return { sample: entries.length, rows };
}
