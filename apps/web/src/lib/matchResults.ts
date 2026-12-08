// Who won a match and with what rating, as stored next to it (matches.results).
// The replay doesn't say; aoe2companion does. Pure, so it is testable.
import type { MatchSummary } from "./aoe2companion";

export type PlayerResult = { profile_id: number; won: boolean; rating: number | null };

/** Null while the match isn't decided (or nobody knows how it ended). */
export function resultsOf(info: MatchSummary | null): PlayerResult[] | null {
  const out: PlayerResult[] = [];
  for (const p of (info?.teams ?? []).flatMap((team) => team.players)) {
    if (p.profileId != null && p.won != null) out.push({ profile_id: p.profileId, won: p.won, rating: p.rating });
  }
  return out.some((p) => p.won) && out.some((p) => !p.won) ? out : null;
}
