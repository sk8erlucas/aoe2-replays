// Fixed-window limits kept in memory: enough for a single web instance.
type Window = { start: number; end: number; count: number };
export type Windows = Map<string, Window>;
const shared: Windows = new Map();
const MAX_WINDOWS = 20_000;

/**
 * Makes room when there are too many keys: the finished windows go and, if that
 * isn't enough, the ones with the fewest hits. Never all of them: whoever sent
 * requests from many addresses would reset everyone's limits, theirs included.
 */
function makeRoom(windows: Windows, now: number) {
  for (const [key, w] of windows) if (now >= w.end) windows.delete(key);
  const extra = windows.size - Math.floor(MAX_WINDOWS * 0.9);
  if (extra <= 0) return;
  const fewest = [...windows].sort(([, a], [, b]) => a.count - b.count).slice(0, extra);
  for (const [key] of fewest) windows.delete(key);
}

/**
 * Returns false when `key` already used `limit` hits in the current window. A limit of 0 means no limit.
 * `windows` keeps a limit that anyone can fill apart from the rest, so it can't push out the login's.
 */
export function allow(key: string, limit: number, windowMs: number, now = Date.now(), windows = shared): boolean {
  if (limit <= 0) return true;
  const w = windows.get(key);
  if (!w || now - w.start >= windowMs) {
    if (windows.size >= MAX_WINDOWS) makeRoom(windows, now);
    windows.set(key, { start: now, end: now + windowMs, count: 1 });
    return true;
  }
  if (w.count >= limit) return false;
  w.count++;
  return true;
}

/** Whether `key` has hits left in its current window, without using one. */
export function hasRoom(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  if (limit <= 0) return true;
  const w = shared.get(key);
  return !w || now - w.start >= windowMs || w.count < limit;
}
