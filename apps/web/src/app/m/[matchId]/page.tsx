// The match page. The server sends what it knows of the match (map, mode, teams,
// links to the players) so search engines and link previews get the content;
// the viewer itself loads in the browser (MatchView).
import { notFound, permanentRedirect } from "next/navigation";
import { getMatch } from "@/lib/aoe2companion";
import { findMatch, rememberResults } from "@/lib/matches";
import { matchIntro } from "@/lib/matchIntro";
import { matchIdOf, matchPath, withQuery } from "@/lib/matchSlug";
import { MatchPage } from "./MatchView";

type Props = {
  params: Promise<{ matchId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function Page({ params, searchParams }: Props) {
  const { matchId: param } = await params;
  const matchId = matchIdOf(param);
  if (!matchId) notFound();
  const match = await findMatch(matchId).catch(() => null);
  // Until the match is stored its map isn't known for sure: any address with its number is fine.
  if (match) {
    const path = matchPath(matchId, match.mapName, match.players);
    if (path !== `/m/${param}`) permanentRedirect(withQuery(path, await searchParams));
  }
  // Cached: the metadata asks for the same match.
  const info = await getMatch(Number(matchId)).catch(() => null);
  if (match && !match.results) void rememberResults(matchId, info);
  return <MatchPage matchId={matchId} intro={await matchIntro(match, info)} />;
}
