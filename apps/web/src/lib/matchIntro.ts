// What the server knows of a match before the viewer loads: for search engines
// and to show meanwhile (/m/), and as the cover of the embedded viewer (/embed/m/).
import { getMatch } from "@/lib/aoe2companion";
import type { findMatch } from "@/lib/matches";
import { matchDescription } from "@/lib/matchMeta";
import { serverMessages } from "@/lib/pageMeta";
import { isHiddenProfile } from "@/lib/validate";

export type MatchIntro = {
  map: string;
  description: string;
  players: Array<{ name: string; profileId: number | null }>;
};

export async function matchIntro(matchId: string, match: Awaited<ReturnType<typeof findMatch>>): Promise<MatchIntro | null> {
  // aoe2companion is cached: the metadata asks for the same match.
  const info = await getMatch(Number(matchId)).catch(() => null);
  if (!match && !info) return null;
  const t = await serverMessages();
  const map = match?.mapName ?? info?.mapName ?? t.common.unknownMap;
  const stored = (match?.players ?? []) as Array<{ name?: string; team_id?: number }>;
  const players = info?.teams.some((team) => team.players.length)
    ? info.teams.flatMap((team) =>
        team.players.map((p) => ({ name: p.name, profileId: p.profileId != null && !isHiddenProfile(p.profileId) ? p.profileId : null })),
      )
    : stored.flatMap((p) => (p.name ? [{ name: p.name, profileId: null }] : []));
  return { map, description: matchDescription(t.meta, { map, durationMs: match?.durationMs ?? null, info, stored }), players };
}
