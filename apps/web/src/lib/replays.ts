// Stored replays: id and token generation, access checks, limits and expiry.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { ReplayData } from "@aoe2-replays/shared";
import { clientIp, limitAddress } from "@/lib/clientIp";
import { or } from "@prisma/orm-postgres/orm-client";
import { db } from "@/lib/db";
import { allow } from "@/lib/ratelimit";
import { envInt, isManageToken, isReplayId } from "@/lib/validate";

const TTL_DAYS = envInt("REPLAY_TTL_DAYS", 30);
const UPLOADS_PER_HOUR = envInt("UPLOADS_PER_HOUR", 20);
/** Replays an account can keep (they don't expire). 0 = no limit. */
export const MAX_ACCOUNT_REPLAYS = envInt("MAX_ACCOUNT_REPLAYS", 200);

export const TOKEN_HEADER = "x-manage-token";

const randomId = () => randomBytes(16).toString("base64url");
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export function hashIp(request: Request): string | null {
  const ip = clientIp(request.headers);
  if (!ip) return null;
  const secret = process.env.IP_HASH_SECRET ?? "dev-only-secret";
  return createHmac("sha256", secret).update(limitAddress(ip)).digest("hex");
}

export async function uploadsLastHour(ipHash: string): Promise<number> {
  const since = new Date(Date.now() - 3600_000);
  const { n } = await db().orm.public.Replay.where({ uploaderIpHash: ipHash }).where((r) => r.createdAt.gte(since)).aggregate((a) => ({ n: a.count() }));
  return n;
}

export async function userUploadsLastHour(userId: string): Promise<number> {
  const since = new Date(Date.now() - 3600_000);
  const { n } = await db().orm.public.Replay.where({ userId }).where((r) => r.createdAt.gte(since)).aggregate((a) => ({ n: a.count() }));
  return n;
}

export async function accountReplayCount(userId: string): Promise<number> {
  const { n } = await db().orm.public.Replay.where({ userId }).aggregate((a) => ({ n: a.count() }));
  return n;
}

export function accountFull(count: number) {
  return MAX_ACCOUNT_REPLAYS > 0 && count >= MAX_ACCOUNT_REPLAYS;
}

export function uploadLimitReached(count: number) {
  return UPLOADS_PER_HOUR > 0 && count >= UPLOADS_PER_HOUR;
}

// Stored replays are counted in the database, after parsing: files that fail, or
// many sent at once, would never reach that limit and still cost a parse each.
const TRIES_PER_UPLOAD = 3;

/** Counts one attempt to upload, whatever comes of it. False when there were too many. */
export function allowUploadTry(ipHash: string | null): boolean {
  return ipHash == null || allow(`upload:${ipHash}`, UPLOADS_PER_HOUR * TRIES_PER_UPLOAD, 3600_000);
}

export async function deleteExpired() {
  const now = new Date();
  await db().orm.public.Replay.where((r) => r.expiresAt.lt(now)).deleteAndCount();
}

/**
 * Stores a parsed replay. Returns the public id and the secret management token.
 * With `userId` it belongs to that account and never expires.
 */
export async function createReplay(
  data: ReplayData,
  raw: string,
  fileName: string,
  ipHash: string | null,
  userId: string | null = null,
) {
  const id = randomId();
  const token = randomBytes(24).toString("base64url");
  await db().orm.public.Replay.select("id").createAll([
    {
      id,
      manageTokenHash: sha256(token),
      expiresAt: !userId && TTL_DAYS > 0 ? new Date(Date.now() + TTL_DAYS * 86400_000) : null,
      uploaderIpHash: ipHash,
      userId,
      fileName: fileName.replaceAll("\0", "").slice(0, 200), // Postgres text cannot hold NUL
      ...storedGame(data, raw),
    },
  ]);
  return { id, token };
}

/** Columns shared by uploaded replays and imported matches. */
export function storedGame(data: ReplayData, raw: string) {
  const gz = gzipSync(raw);
  return {
    schemaVersion: data.schema_version,
    gameVersion: data.game.game_version,
    saveVersion: data.game.save_version,
    mapName: data.map.name,
    mapSize: data.map.size,
    durationMs: data.game.duration_ms,
    players: data.game.players.map((p) => ({
      number: p.number,
      name: p.name,
      profile_id: p.profile_id ?? null,
      civilization: p.civilization,
      color_id: p.color_id,
      team_id: p.team_id,
    })),
    data: gz,
    dataBytes: gz.length,
  };
}

function tokenMatches(token: string | null, hash: string) {
  if (!token || !isManageToken(token)) return false;
  const a = Buffer.from(sha256(token), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

// Every column but the gzip data, which is only read after an access check.
const REPLAY_META = [
  "id", "manageTokenHash", "isPublic", "createdAt", "expiresAt", "uploaderIpHash", "userId", "fileName", "title",
  "schemaVersion", "gameVersion", "saveVersion", "mapName", "mapSize", "durationMs", "players", "dataBytes",
] as const;

function liveReplay(id: string) {
  const now = new Date();
  return db()
    .orm.public.Replay.where({ id })
    .where((r) => or(r.expiresAt.isNull(), r.expiresAt.gt(now)))
    .select(...REPLAY_META)
    .first();
}

/**
 * Loads a replay if the caller may see it: public replays for anyone,
 * private ones only with the management token or to the account that owns it.
 * Otherwise null, so a private replay is indistinguishable from a missing one.
 */
export async function findVisibleReplay(id: string, token: string | null, userId: string | null = null) {
  if (!isReplayId(id)) return null;
  const replay = await liveReplay(id);
  if (!replay) return null;
  const tokenValid = tokenMatches(token, replay.manageTokenHash);
  const inAccount = userId != null && replay.userId === userId;
  const canManage = tokenValid || inAccount;
  if (!replay.isPublic && !canManage) return null;
  return { replay, canManage, tokenValid, inAccount };
}

/** The stored gzip JSON. Call only after an access check. */
export async function replayData(id: string) {
  const row = await db().orm.public.Replay.where({ id }).select("data").first();
  return row?.data ?? null;
}

/** The replay if the caller may change it: management token, or the owning account. */
export async function findManagedReplay(id: string, token: string | null, userId: string | null = null) {
  if (!isReplayId(id)) return null;
  const replay = await liveReplay(id);
  if (!replay) return null;
  if (tokenMatches(token, replay.manageTokenHash) || (userId != null && replay.userId === userId)) return replay;
  return null;
}

/** The account's replays, newest first (no data). */
export async function accountReplays(userId: string) {
  return db()
    .orm.public.Replay.where({ userId })
    .orderBy((r) => r.createdAt.desc())
    .select("id", "isPublic", "createdAt", "fileName", "title", "mapName", "durationMs", "players")
    .all()
    .toArray();
}
