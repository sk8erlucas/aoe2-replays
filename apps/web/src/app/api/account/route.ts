// GET: the logged-in account. PATCH { profileId | null }: links or unlinks the
// player. DELETE { password }: deletes the account and everything tied to it.
import { NextResponse } from "next/server";
import { getProfile } from "@/lib/aoe2companion";
import { clearSessionCookie, currentSession, publicAccount, rejectCrossSite, unauthorized } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiError, readJson, withErrors } from "@/lib/http";
import { verifyPassword } from "@/lib/password";
import { allow } from "@/lib/ratelimit";
import { isHiddenProfile, isMatchId } from "@/lib/validate";

export async function GET() {
  return withErrors(async () => {
    const session = await currentSession();
    return session ? NextResponse.json(publicAccount(session.user)) : unauthorized();
  });
}

export async function PATCH(request: Request) {
  return withErrors(async () => {
    const refused = rejectCrossSite(request);
    if (refused) return refused;
    const session = await currentSession();
    if (!session) return unauthorized();
    const userId = session.user.id;
    const body = await readJson(request);
    if (!body || !("profileId" in body)) return apiError(400, "bad_request", "Missing profile id.");

    // Notifications about the previous player make no sense for the new one.
    // The user's own notifications go with the old link (their matches are someone else's now).
    const relink = (values: { aoeProfileId: string | null; aoeProfileName: string | null; aoeLinkedAt: Date | null; notificationsCheckedAt?: null }) =>
      db().transaction(async (tx) => {
        const user = await tx.orm.public.User.where({ id: userId }).updateFirst(values);
        await tx.orm.public.Notification.where({ userId, mine: true }).deleteAndCount();
        return user;
      });
    if (body.profileId === null) {
      const user = await relink({ aoeProfileId: null, aoeProfileName: null, aoeLinkedAt: null });
      return user ? NextResponse.json(publicAccount(user)) : unauthorized();
    }

    const profileId = String(body.profileId);
    if (!isMatchId(profileId)) return apiError(400, "bad_request", "Invalid profile id.");
    // Links aren't verified: without this, linking would be a way to follow a hidden player.
    if (isHiddenProfile(profileId)) return apiError(404, "not_found", "Player not found.");
    if (!allow(`account:${userId}`, 60, 60_000)) return apiError(429, "rate_limited", "Too many changes. Try again later.");
    let name: string;
    try {
      name = (await getProfile(Number(profileId))).name.replaceAll("\0", "");
    } catch {
      return apiError(502, "source_unavailable", "Could not look up that player.");
    }
    const user = await relink({ aoeProfileId: profileId, aoeProfileName: name, aoeLinkedAt: new Date(), notificationsCheckedAt: null });
    return user ? NextResponse.json(publicAccount(user)) : unauthorized();
  });
}

export async function DELETE(request: Request) {
  return withErrors(async () => {
    const refused = rejectCrossSite(request);
    if (refused) return refused;
    const session = await currentSession();
    if (!session) return unauthorized();
    if (!allow(`account-delete:${session.user.id}`, 10, 3600_000)) {
      return apiError(429, "rate_limited", "Too many attempts. Try again later.");
    }
    const body = await readJson(request);
    const password = typeof body?.password === "string" ? body.password : "";
    if (!(await verifyPassword(password, session.user.passwordHash))) {
      return apiError(403, "wrong_password", "Wrong password.");
    }
    // Sessions, follows, notifications and replays go with it (ON DELETE CASCADE).
    await db().orm.public.User.where({ id: session.user.id }).deleteFirst();
    return clearSessionCookie(NextResponse.json({ ok: true }));
  });
}
