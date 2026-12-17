// GET: public profile, ratings and recent matches of a player.
// ?page=N (2 and up) returns only that page of matches, for "Load more".
import { NextResponse } from "next/server";
import { getMatches, getProfile } from "@/lib/aoe2companion";
import { profileReplayStats } from "@/lib/profileReplayStats";
import { apiError } from "@/lib/http";
import { isHiddenProfile, isMatchId, parsePage } from "@/lib/validate";

export async function GET(request: Request, { params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  if (!isMatchId(profileId) || isHiddenProfile(profileId)) return apiError(404, "not_found", "Player not found.");
  const page = parsePage(new URL(request.url).searchParams.get("page"));
  if (page == null) return apiError(400, "bad_request", "Invalid page.");
  try {
    const id = Number(profileId);
    const [matches, profile] = await Promise.all([getMatches(id, page), page === 1 ? getProfile(id) : null]);
    const stats = await profileReplayStats(matches, id).catch(() => ({ apm: {}, openings: {} }));
    return NextResponse.json({ ...(page === 1 && { profile }), matches, ...stats });
  } catch {
    return apiError(502, "source_unavailable", "Could not fetch the player's data.");
  }
}
