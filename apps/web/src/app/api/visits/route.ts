// POST { section } or { play, id }: counts a page view or a replay watched, for
// /stats. Says nothing back, whether it counted or not.
import { rejectCrossSite } from "@/lib/auth";
import { apiError, readJson, withErrors } from "@/lib/http";
import { isPlayKind, isSection } from "@/lib/statsSummary";
import { isMatchId, isReplayId } from "@/lib/validate";
import { countPage, countPlay } from "@/lib/visits";

export async function POST(request: Request) {
  return withErrors(async () => {
    const refused = rejectCrossSite(request);
    if (refused) return refused;
    const body = await readJson(request, 256);
    const { section, play, id } = body ?? {};
    if (isSection(section)) {
      await countPage(request, section);
    } else if (isPlayKind(play) && typeof id === "string" && (play === "upload" ? isReplayId(id) : isMatchId(id))) {
      await countPlay(request, play, id);
    } else {
      return apiError(400, "bad_request", "Unknown visit.");
    }
    return new Response(null, { status: 204 });
  });
}
