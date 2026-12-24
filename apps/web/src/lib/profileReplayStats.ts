import type { MatchSummary } from "@/lib/aoe2companion";
import { db } from "@/lib/db";
import { readOpening, type Opening } from "@/lib/openings";

export type ProfileReplayStats = { apm: Record<string, number>; openings: Record<string, Opening> };

export async function profileReplayStats(matches: MatchSummary[], profileId: number): Promise<ProfileReplayStats> {
  const stats: ProfileReplayStats = { apm: {}, openings: {} };
  if (!matches.length) return stats;
  // One lookup per page; only public matches already processed, without reading replay blobs.
  const ids = matches.map(({ matchId }) => String(matchId));
  const rows = await db()
    .orm.public.Match.where((m) => m.id.in(ids))
    .select("id", "players")
    .all();
  for (const { id, players } of rows) {
    if (!Array.isArray(players)) continue;
    for (const player of players) {
      if (!player || typeof player !== "object" || Array.isArray(player) || player.profile_id !== profileId) continue;
      if (typeof player.apm === "number" && Number.isFinite(player.apm) && player.apm >= 0) stats.apm[id] = player.apm;
      const opening = readOpening(player);
      if (opening) stats.openings[id] = opening;
      break;
    }
  }
  return stats;
}
