// GET: players the account follows. POST { profileId }: follows one more, up to the limit.
import { NextResponse } from "next/server";
import { getProfile } from "@/lib/aoe2companion";
import { currentSession, rejectCrossSite, unauthorized } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, readJson, withErrors } from "@/lib/http";
import { allow } from "@/lib/ratelimit";
import { LIMITS, isHiddenProfile, isMatchId } from "@/lib/validate";

async function list(userId: string) {
  const follows = await db()
    .orm.public.FollowedPlayer.where({ userId })
    .orderBy((f) => f.createdAt.asc())
    .select("profileId", "name")
    .all();
  return { follows, max: LIMITS.maxFollows };
}

export async function GET() {
  return withErrors(async () => {
    const session = await currentSession();
    return session ? NextResponse.json(await list(session.user.id)) : unauthorized();
  });
}

export async function POST(request: Request) {
  return withErrors(async () => {
    const refused = rejectCrossSite(request);
    if (refused) return refused;
    const session = await currentSession();
    if (!session) return unauthorized();
    const userId = session.user.id;
    const body = await readJson(request);
    const profileId = String(body?.profileId ?? "");
    if (!isMatchId(profileId)) return apiError(400, "bad_request", "Invalid profile id.");
    if (isHiddenProfile(profileId)) return apiError(404, "not_found", "Player not found.");

    const existing = await db().orm.public.FollowedPlayer.where({ userId, profileId }).first();
    if (existing) return NextResponse.json(await list(userId));
    if ((await db().orm.public.FollowedPlayer.where({ userId }).aggregate((a) => ({ n: a.count() }))).n >= LIMITS.maxFollows) {
      return apiError(409, "follow_limit", "You follow as many players as allowed.");
    }
    if (!allow(`account:${userId}`, 60, 60_000)) return apiError(429, "rate_limited", "Too many changes. Try again later.");
    let name: string;
    try {
      name = (await getProfile(Number(profileId))).name.replaceAll("\0", "");
    } catch {
      return apiError(502, "source_unavailable", "Could not look up that player.");
    }
    await db().transaction(async (tx) => {
      await tx.orm.public.FollowedPlayer.createAll([{ userId, profileId, name }], { onConflict: "skip" });
      await tx.orm.public.User.where({ id: userId }).updateFirst({ notificationsCheckedAt: null });
    });
    return NextResponse.json(await list(userId), { status: 201 });
  });
}
