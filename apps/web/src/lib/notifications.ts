// The bell: looks up new matches of the linked and followed players while the
// user is on the site. Nothing polls aoe2companion for users who aren't here.
import { getMatches, getMatchesOf } from "@/lib/aoe2companion";
import type { AccountUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  NOTIFICATION_BACKFILL_MS,
  NOTIFICATION_RETENTION_MS,
  pickNotifications,
  type Watched,
} from "@/lib/notificationRules";
import { allow } from "@/lib/ratelimit";
import { LIMITS, isHiddenProfile } from "@/lib/validate";

const CHECK_EVERY_MS = 2 * 60_000;
const MAX_PER_USER = 100;
export const SHOWN = 30;

/** Adds the matches finished since the last check. Failures of the source are the caller's to ignore. */
export async function syncNotifications(user: AccountUser): Promise<void> {
  const now = Date.now();
  // Players hidden after being followed or linked bring nothing new either.
  const follows = (await db().orm.public.FollowedPlayer.where({ userId: user.id }).orderBy((f) => f.createdAt.asc()).all().toArray())
    .filter((f) => !isHiddenProfile(f.profileId))
    .slice(0, LIMITS.maxFollows);
  const linked = isHiddenProfile(user.aoeProfileId) ? null : user.aoeProfileId;
  if (!linked && follows.length === 0) return;
  if (user.notificationsCheckedAt && now - user.notificationsCheckedAt.getTime() < CHECK_EVERY_MS) return;
  if (!allow("notify:all", LIMITS.notificationChecksPerMinute, 60_000)) return;

  // Claimed before calling out, so several open tabs make one request, not one each.
  const claimed = await db()
    .orm.public.User.where({ id: user.id, notificationsCheckedAt: user.notificationsCheckedAt })
    .updateAndCount({ notificationsCheckedAt: new Date(now) });
  if (claimed === 0) return;

  // Separate requests: a page of matches shared with busy friends could push the user's own out.
  const [mine, theirs] = await Promise.all([
    linked ? getMatches(Number(linked)) : [],
    follows.length > 0 ? getMatchesOf(follows.map((f) => Number(f.profileId))) : [],
  ]);

  const watched: Watched[] = follows.map((f) => ({
    profileId: f.profileId,
    since: f.createdAt.getTime() - NOTIFICATION_BACKFILL_MS,
    mine: false,
  }));
  if (linked) {
    watched.push({
      profileId: linked,
      since: (user.aoeLinkedAt?.getTime() ?? now) - NOTIFICATION_BACKFILL_MS,
      mine: true,
    });
  }

  const rows = pickNotifications([...mine, ...theirs], watched, now);
  if (rows.length === 0) return;
  await db().orm.public.Notification.createAndCount(
    rows.map((row) => ({ ...row, userId: user.id })),
    { onConflict: "skip" },
  );
  const overflow = await db()
    .orm.public.Notification.where({ userId: user.id })
    .orderBy((n) => n.finishedAt.desc())
    .offset(MAX_PER_USER)
    .select("matchId")
    .all()
    .toArray();
  if (overflow.length > 0) {
    const ids = overflow.map((n) => n.matchId);
    await db().orm.public.Notification.where({ userId: user.id }).where((n) => n.matchId.in(ids)).deleteAndCount();
  }
}

export async function listNotifications(userId: string) {
  const [items, unread] = await Promise.all([
    db().orm.public.Notification.where({ userId }).orderBy((n) => n.finishedAt.desc()).limit(SHOWN).all().toArray(),
    db().orm.public.Notification.where({ userId, readAt: null }).aggregate((a) => ({ n: a.count() })),
  ]);
  return {
    unread: unread.n,
    items: items.map((n) => ({
      matchId: n.matchId,
      profileId: n.profileId,
      playerName: n.playerName,
      mine: n.mine,
      won: n.won,
      mapName: n.mapName,
      leaderboardName: n.leaderboardName,
      finishedAt: n.finishedAt,
      read: n.readAt !== null,
    })),
  };
}

export async function deleteStaleAccountData() {
  const now = new Date();
  const oldest = new Date(now.getTime() - NOTIFICATION_RETENTION_MS);
  await db().orm.public.Session.where((s) => s.expiresAt.lt(now)).deleteAndCount();
  await db().orm.public.Notification.where((n) => n.finishedAt.lt(oldest)).deleteAndCount();
}
