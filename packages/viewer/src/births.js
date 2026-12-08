// When single objects appeared and their IDs, from what the game counted
// (object_totals, every few seconds). No DOM.
//
// Between two counts where a player has exactly one object more, the sum of
// their IDs grew by the new one's ID. An interval where something else was also
// gained or lost gives a meaningless number: IDs are handed out in creation
// order, so one that doesn't fit what the orders show (or the other births) is
// left out. See tasks/done/32-datos-sin-leer.md.

const UINT32 = 2 ** 32;

/**
 * [{ id, player, from, to, type }] in ID order: object `id` was created between
 * `from` and `to` (ms). `type` is the growth of the sum of types: the new
 * object's type unless another object changed type meanwhile (a villager does
 * with its job).
 */
export function exactBirths(data) {
  const totals = data.object_totals ?? [];
  if (totals.length < 2) return [];
  let initial = 0;
  for (const o of data.initial_objects) initial = Math.max(initial, o.id);

  // First time each ID is named, as the earliest over it and every higher one:
  // an ID was created no later than that.
  const named = new Map();
  const owner = new Map();
  for (const e of data.timeline) {
    for (const id of e.object_ids ?? []) {
      if (!named.has(id)) named.set(id, e.t);
      if (!owner.has(id)) owner.set(id, e.player);
    }
    if (e.target_id > 0 && !named.has(e.target_id)) named.set(e.target_id, e.t);
  }
  const ids = [...named.keys()].filter((id) => id > initial && id < 1 << 20).sort((a, b) => a - b);
  const latest = new Array(ids.length);
  for (let i = ids.length - 1, t = Infinity; i >= 0; i--) latest[i] = t = Math.min(t, named.get(ids[i]));
  const createdBy = (id) => {
    let lo = 0;
    let hi = ids.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ids[mid] < id) lo = mid + 1;
      else hi = mid;
    }
    return latest[lo] ?? Infinity;
  };
  const top = ids[ids.length - 1] ?? 0;

  const found = [];
  const before = new Map();
  for (const { t, players } of totals) {
    for (const [key, now] of Object.entries(players)) {
      const last = before.get(key);
      before.set(key, { t, ...now });
      if (!last || now.count - last.count !== 1) continue;
      const id = (now.id_sum - last.id_sum + UINT32) % UINT32;
      if (id <= initial || id > top || createdBy(id) < last.t) continue;
      const player = Number(key);
      if ((owner.get(id) ?? player) !== player) continue; // somebody else commands it
      found.push({ id, player, from: last.t, to: t, type: now.type_sum - last.type_sum });
    }
  }
  return inOrder(found);
}

// The most births that agree with each other: a higher ID never came before a
// lower one (longest chain with `to` growing with the ID).
function inOrder(births) {
  const sorted = births.sort((a, b) => a.id - b.id || a.to - b.to);
  const tails = []; // index of the last birth of the best chain of each length
  const prev = new Array(sorted.length).fill(-1);
  sorted.forEach((b, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[tails[mid]].to <= b.to) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const out = [];
  for (let i = tails[tails.length - 1] ?? -1; i >= 0; i = prev[i]) out.push(sorted[i]);
  return out.reverse();
}
