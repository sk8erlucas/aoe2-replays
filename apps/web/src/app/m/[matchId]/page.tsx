// The match page. The server sends what it knows of the match (map, mode, teams,
// links to the players) so search engines and link previews get the content;
// the viewer itself loads in the browser (MatchView).
import { getMatch } from "@/lib/aoe2companion";
import { findMatch } from "@/lib/matches";
import { matchDescription } from "@/lib/matchMeta";
import { serverMessages } from "@/lib/pageMeta";
import { isHiddenProfile, isMatchId } from "@/lib/validate";
import { MatchPage, type MatchIntro } from "./MatchView";

type Props = { params: Promise<{ matchId: string }> };

export default async function Page({ params }: Props) {
  const { matchId } = await params;
  return <MatchPage intro={isMatchId(matchId) ? await intro(matchId) : null} />;
}

async function intro(matchId: string): Promise<MatchIntro | null> {
  // The same (cached) lookups as the metadata.
  const [match, info] = await Promise.all([findMatch(matchId).catch(() => null), getMatch(Number(matchId)).catch(() => null)]);
  if (!match && !info) return null;
  const t = await serverMessages();
  const map = match?.mapName ?? info?.mapName ?? t.common.unknownMap;
  const stored = (match?.players ?? []) as Array<{ name?: string; team_id?: number }>;
  const durationMs = match?.durationMs ?? null;
  const players = info?.teams.some((team) => team.players.length)
    ? info.teams.flatMap((team) => team.players.map((p) => ({ name: p.name, profileId: p.profileId != null && !isHiddenProfile(String(p.profileId)) ? p.profileId : null })))
    : stored.flatMap((p) => (p.name ? [{ name: p.name, profileId: null }] : []));
  return { map, description: matchDescription(t.meta, { map, durationMs, info, stored }), players };
}
