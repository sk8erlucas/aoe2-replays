// POST { section } or { play, id }: counts a page view or an online match watched,
// for /stats. Uploaded replays are counted where their data is read, not here.
// Says nothing back, whether it counted or not.
import { rejectCrossSite } from "@/lib/auth";
import { apiError, readJson, withErrors } from "@/lib/http";
import { isSection } from "@/lib/statsSummary";
import { isMatchId } from "@/lib/validate";
import { countPage, countPlay } from "@/lib/visits";

export async function POST(request: Request) {
  return withErrors(async () => {
    const refused = rejectCrossSite(request);
    if (refused) return refused;
    const body = await readJson(request, 256);
    const { section, play, id } = body ?? {};
    if (isSection(section)) {
      await countPage(request, section);
    } else if ((play === "match" || play === "embed") && typeof id === "string" && isMatchId(id)) {
      await countPlay(request, play, id);
    } else {
      return apiError(400, "bad_request", "Unknown visit.");
    }
    return new Response(null, { status: 204 });
  });
}
