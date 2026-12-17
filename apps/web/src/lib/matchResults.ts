// Who won a match and with what rating, as stored next to it (matches.results).
// The replay doesn't say; aoe2companion does. Pure, so it is testable.
import type { MatchSummary } from "./aoe2companion";

export type PlayerResult = { profile_id: number; won: boolean; rating: number | null };

export const resultQuality = (results: unknown) =>
  (Array.isArray(results) ? (results as Array<Partial<PlayerResult> | null>) : []).reduce((n, r) => n + (r ? 1 : 0) + (r?.rating != null ? 1 : 0), 0);

/** What to store instead of `stored`: only if it says more (players or ratings missing before). */
export function newResults(stored: unknown, info: MatchSummary | null): PlayerResult[] | null {
  const results = resultsOf(info);
  return results && resultQuality(results) > resultQuality(stored) ? results : null;
}

/** Null while the match isn't decided (or nobody knows how it ended). */
export function resultsOf(info: MatchSummary | null): PlayerResult[] | null {
  const out: PlayerResult[] = [];
  for (const p of (info?.teams ?? []).flatMap((team) => team.players)) {
    if (p.profileId != null && p.won != null) out.push({ profile_id: p.profileId, won: p.won, rating: p.rating });
  }
  return out.some((p) => p.won) && out.some((p) => !p.won) ? out : null;
}
