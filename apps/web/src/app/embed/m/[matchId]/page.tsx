// The viewer for other sites' <iframe>. Online matches only (they are public),
// and only what is stored: loading someone else's page must not make the site
// ask Microsoft or aoe2companion for anything.
// The headers that let other sites frame it are in next.config.ts.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findMatch } from "@/lib/matches";
import { matchIntro } from "@/lib/matchIntro";
import { matchIdOf, matchPath } from "@/lib/matchSlug";
import { EmbedView } from "./EmbedView";

type Props = { params: Promise<{ matchId: string }> };

// Search engines should send people to the match page, not here.
export const metadata: Metadata = { robots: { index: false } };

export default async function Page({ params }: Props) {
  const matchId = matchIdOf((await params).matchId);
  if (!matchId) notFound();
  const match = await findMatch(matchId).catch(() => null);
  return (
    <EmbedView
      matchId={matchId}
      stored={match != null}
      path={match ? matchPath(matchId, match.mapName, match.players) : `/m/${matchId}`}
      intro={await matchIntro(match, null)}
    />
  );
}
