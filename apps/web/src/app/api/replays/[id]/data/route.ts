// GET: the parser JSON, sent as stored (gzip); the page inflates it (lib/replayJson.ts).
import { currentSession } from "@/lib/auth";
import { apiError, withErrors } from "@/lib/http";
import { TOKEN_HEADER, findVisibleReplay, replayData } from "@/lib/replays";
import { countPlay } from "@/lib/visits";
import { logError } from "@/lib/log";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrors(async () => {
    const { id } = await params;
    const session = await currentSession();
    const found = await findVisibleReplay(id, request.headers.get(TOKEN_HEADER), session?.user.id ?? null);
    const data = found && (await replayData(id));
    if (!found || !data) return apiError(404, "not_found", "The replay does not exist, has expired or is private.");
    // Here, past the access check: a notice from the page could be sent for any id,
    // and the public total would tell whether a private replay exists.
    void countPlay(request, "upload", id).catch((err) => logError("could not count a replay watched", err));
    return new Response(Buffer.from(data), {
      headers: {
        // Not Content-Encoding: Next 16 drops it from route responses. The page inflates it.
        "content-type": "application/gzip",
        // Never cache in shared caches: a replay can be made private again.
        "cache-control": found.replay.isPublic ? "private, max-age=60" : "private, no-store",
      },
    });
  });
}
