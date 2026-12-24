// Each player's stockpile by resource over time. No DOM.
//
// The replay's syncs carry each player's exact total (food + wood + gold +
// stone), about every 17 s, but not how it splits. Between two syncs this
// estimates what came in (the engine's gatherers at estimated rates, and the
// gold of the relics in monasteries) and what
// went out (the game's costs of what was queued, built and researched, market
// trades and tributes, all in the replay), and then
// corrects the estimate to the exact total: whatever is missing is added where
// the income and spending were, whatever is too much is taken from the income first. So the
// total is always the game's, and each resource an estimate that cannot drift
// far, since it is corrected every sync.

import {
  MARKET_START_PRICE, MARKET_STEP, NOMAD_STOCK, RELIC_BONUS, RELIC_GOLD, STARTING_BONUS, STARTING_STOCK, TRIBUTE_FEE,
} from './palette.js';

export const RESOURCES = ['food', 'wood', 'gold', 'stone'];
const FIRST_TOTAL_MS = 30_000; // a first total later than this says little about the start
const sumOf = (list) => list.reduce((a, b) => a + b, 0);
const FOOD = 0;
const WOOD = 1;
const GOLD = 2;
const STONE = 3;
// Market and tribute resource ids in the replay: 0 food, 1 wood, 2 stone, 3 gold.
const GAME_RESOURCE = { 0: FOOD, 1: WOOD, 2: STONE, 3: GOLD };
// What Coinage and Banking leave of the tribute fee, by tech.
const FEE_AFTER = { 23: 0.2, 17: 0 };
// Activity -> resource (how fast: Replay.gatherRate).
const INCOME = {
  tree: WOOD, gold: GOLD, stone: STONE, berries: FOOD, hunt: FOOD, shepherd: FOOD, farm: FOOD, fish: FOOD,
};

/**
 * { players, refused }: per player, the stock at each sync, chronological:
 * [{ t, total, drift, gathered, food, wood, gold, stone }] (drift: game total
 * minus the estimate before correcting it; gathered: everything gathered so far,
 * the game's total less what the estimate says came in or went out otherwise:
 * purchases, refunds, trades and tributes); and the trained units whose purchase the
 * stock couldn't pay (the game would have refused the click). Null if the
 * replay has no totals (parsed before November 2026).
 */
export function stockTimeline(replay) {
  const syncs = replay.data.resource_totals;
  if (!syncs?.length) return null;
  const civOf = new Map(replay.players.map((p) => [p.number, p.civilization]));
  const players = replay.players.map((p) => p.number);
  const flows = new Map(players.map((n) => [n, []])); // player -> [{ t, delta: [4] }]
  const flow = (player, t, delta, unit = null, income = false) => flows.get(player)?.push({ t, delta, unit, income });
  const cost = (c) => (c ? c.map((v) => -v) : null);

  const techs = replay.game?.techs ?? {};
  const prices = [MARKET_START_PRICE, MARKET_START_PRICE, MARKET_START_PRICE, MARKET_START_PRICE];
  for (const e of replay.data.timeline) {
    if (e.type === 'BUY' || e.type === 'SELL') {
      const r = GAME_RESOURCE[e.resource_id];
      if (r == null || r === GOLD) continue;
      const delta = [0, 0, 0, 0];
      for (let i = 0; i < (e.amount ?? 1); i++) {
        if (e.type === 'BUY') {
          delta[GOLD] -= prices[r] * 1.3;
          delta[r] += 100;
          prices[r] += MARKET_STEP;
        } else {
          delta[GOLD] += prices[r] * 0.7;
          delta[r] -= 100;
          prices[r] = Math.max(20, prices[r] - MARKET_STEP);
        }
      }
      flow(e.player, e.t, delta);
    } else if (e.type === 'DE_TRIBUTE') {
      const sent = [e.food ?? 0, e.wood ?? 0, e.gold ?? 0, e.stone ?? 0];
      const fee = replay.researches.reduce((low, r) => (r.player === e.player && r.t1 <= e.t ? Math.min(low, FEE_AFTER[r.techId] ?? low) : low), TRIBUTE_FEE);
      flow(e.player, e.t, sent.map((v) => -v * (1 + fee)));
      flow(e.target_player_id, e.t, sent);
    }
  }
  // Units queued, buildings placed (each wall piece) and researches, as the
  // engine has them: what was taken out of a queue is not there (its cost came back).
  for (const u of replay.units) {
    if (u.queuedAt == null) continue;
    const c = cost(replay.costAt(u.player, u.queuedType, u.queuedAt));
    if (c) flow(u.player, u.queuedAt, c, u);
  }
  for (const b of replay.buildings) {
    if (b.t <= 0) continue; // the map's
    const c = cost(replay.costAt(b.player, b.typeId, b.t, true));
    if (c) flow(b.player, b.t, c);
  }
  for (const r of replay.researches) {
    const c = cost(techs[r.techId]?.cost);
    if (c) flow(r.player, r.clickedAt ?? r.t0, c);
  }
  // Taken out of a queue: paid when queued, given back when taken out.
  for (const x of replay.cancelled ?? []) {
    const c = x.techId != null ? techs[x.techId]?.cost : replay.costAt(x.player, x.unitId, x.at);
    if (!c) continue;
    flow(x.player, x.at, cost(c));
    flow(x.player, x.t, [...c]);
  }

  // Income: what each unit was gathering, as rate changes over time.
  const upgrades = new Map(players.map((n) => [n, replay.researches.filter((r) => r.player === n).map((r) => r.t1).sort((a, b) => a - b)]));
  const rates = new Map(players.map((n) => [n, []])); // player -> [{ t, r, rate }]
  for (const u of replay.units) {
    const list = rates.get(u.player);
    if (!list) continue;
    for (const a of u.activities) {
      const what = INCOME[a.kind];
      if (what == null) continue;
      const t1 = Math.min(a.t1, u.removedAt);
      // A hunter brings food in only once its animal is down (before, it shoots).
      const t0 = a.prey ? Math.max(a.t0, a.prey.killedAt) : a.t0;
      if (t1 <= t0) continue;
      // A new rate every time one of its player's researches is done.
      const ship = replay.isShip(u.typeId);
      for (let from = t0; from < t1;) {
        const to = upgrades.get(u.player).find((t) => t > from && t < t1) ?? t1;
        const rate = replay.gatherRate(u.player, a.kind, from, { own: a.rate, ship, trip: a.prey ? null : a.trip }) / 1000;
        list.push({ t: from, r: what, rate });
        if (Number.isFinite(to)) list.push({ t: to, r: what, rate: -rate });
        from = to;
      }
    }
    // What its carts bring home.
    for (const { t, gold } of u.sold ?? []) if (t < u.removedAt) flow(u.player, t, [0, 0, gold, 0], u, true);
  }
  for (const r of replay.relics ?? []) {
    const list = rates.get(r.player);
    if (!list || r.t1 <= r.t0) continue;
    const rate = (RELIC_GOLD * (RELIC_BONUS[civOf.get(r.player)] ?? 1)) / 1000;
    list.push({ t: r.t0, r: GOLD, rate });
    if (Number.isFinite(r.t1)) list.push({ t: r.t1, r: GOLD, rate: -rate });
  }

  // One sweep through time per player: income accrues, each purchase is
  // charged only if it could be paid (the game refuses the click otherwise),
  // and at each sync the estimate is corrected to the game's total.
  const out = new Map();
  const refused = new Set();
  for (const n of players) {
    const moves = flows.get(n).sort((a, b) => a.t - b.t);
    const changes = rates.get(n).sort((a, b) => a.t - b.t);
    const stock = startingStock(replay, n, civOf.get(n), syncs, moves);
    const startingTotal = sumOf(stock);
    const rate = [0, 0, 0, 0];
    let earned = [0, 0, 0, 0];
    let spent = [0, 0, 0, 0];
    let now = 0;
    let moved = 0; // net of everything charged, refunded, traded and tributed
    const advance = (to) => {
      if (to <= now) return;
      for (let i = 0; i < 4; i++) {
        const got = rate[i] * (to - now);
        stock[i] += got;
        earned[i] += got;
      }
      now = to;
    };
    const samples = [];
    let c = 0;
    let m = 0;
    for (const s of syncs) {
      const total = s.players[n];
      if (total == null) continue;
      while (c < changes.length || m < moves.length) {
        const tc = c < changes.length ? changes[c].t : Infinity;
        const tm = m < moves.length ? moves[m].t : Infinity;
        const next = Math.min(tc, tm);
        if (next > s.t) break;
        advance(next);
        if (tc <= tm) {
          const ch = changes[c++];
          rate[ch.r] = Math.max(0, rate[ch.r] + ch.rate);
        } else {
          const { delta, unit, income } = moves[m++];
          if (income) {
            // Brought by a cart: none if it was never paid for.
            if (!refused.has(unit)) delta.forEach((v, i) => {
              stock[i] += v;
              earned[i] += v;
            });
            continue;
          }
          if (!affordable(stock, delta)) {
            if (unit) refused.add(unit);
            continue;
          }
          delta.forEach((v, i) => {
            stock[i] += v;
            moved += v;
            if (v < 0) spent[i] -= v;
          });
        }
      }
      advance(s.t);
      // How far off the estimate was before the correction: how good it is.
      const drift = total - stock.reduce((a, b) => a + b, 0);
      reconcile(stock, total, earned, spent);
      const gathered = Math.max(0, Math.round(total - startingTotal - moved));
      samples.push({ t: s.t, total, drift, gathered, food: stock[FOOD], wood: stock[WOOD], gold: stock[GOLD], stone: stock[STONE] });
      earned = [0, 0, 0, 0];
      spent = [0, 0, 0, 0];
    }
    out.set(n, samples);
  }
  return { players: out, refused };
}

// What a player starts with: the standard stock, a town center's cost if nobody has
// one, and the bonus of its civilization if that is closer to the first total.
function startingStock(replay, player, civ, syncs, moves) {
  const stock = [...STARTING_STOCK];
  const starts = replay.buildings.filter((b) => b.t <= 0 && b.player > 0);
  const hasCenter = starts.some((b) => /^Town Center/.test(replay.objectName(b.typeId)));
  // Without any building of theirs on record there is no telling (cut replays, tests).
  const units = replay.units.some((u) => u.player > 0 && u.spawnT <= 0);
  if (!hasCenter && units) NOMAD_STOCK.forEach((v, i) => { stock[i] += v; });

  const bonus = STARTING_BONUS[civ];
  const first = syncs.find((s) => s.players[player] != null);
  if (!bonus || !first || first.t > FIRST_TOTAL_MS) return stock;
  const paid = moves.reduce((sum, m) => (m.t <= first.t ? sum + sumOf(m.delta) : sum), 0);
  const off = (extra) => Math.abs(first.players[player] - (sumOf(stock) + extra + paid));
  return off(sumOf(bonus)) < off(0) ? stock.map((v, i) => v + bonus[i]) : stock;
}

// A purchase (only costs) the estimated stock can pay, like the game checks.
// Trades and tributes always go through. (Allowing a dip below zero, for the
// estimate's error, measured worse on two matches.)
function affordable(stock, delta) {
  if (delta.some((v) => v > 0)) return true;
  return delta.every((v, i) => stock[i] + v >= 0);
}

// Makes the four add up to the game's total: what is missing goes where the
// income and the spending were (else where the stock is), what is too much
// comes off the income first, then off the stock.
// Whole numbers, never negative.
export function reconcile(stock, total, earned, spent = [0, 0, 0, 0]) {
  for (let i = 0; i < 4; i++) stock[i] = Math.max(0, stock[i]);
  const sum = stock.reduce((a, b) => a + b, 0);
  const diff = total - sum;
  if (diff > 0) {
    // Short: more came in than guessed, or something charged never happened.
    const moved = earned.map((v, i) => v + spent[i]);
    const w = moved.some((v) => v > 0) ? moved : sum > 0 ? stock : [1, 1, 1, 1];
    const wsum = w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < 4; i++) stock[i] += (diff * w[i]) / wsum;
  } else if (diff < 0) {
    // Too much: first off what came in (the income is the guess), then off the stock.
    let over = -diff;
    for (const w of [earned, stock]) {
      const take = w.map((v, i) => Math.min(Math.max(0, v), stock[i]));
      const room = take.reduce((a, b) => a + b, 0);
      if (room <= 0) continue;
      const k = Math.min(1, over / room);
      for (let i = 0; i < 4; i++) stock[i] -= take[i] * k;
      over -= room * k;
      if (over <= 1e-9) break;
    }
  }
  // Largest remainders, so the whole numbers still add up to the total.
  const floors = stock.map(Math.floor);
  let left = total - floors.reduce((a, b) => a + b, 0);
  const order = [0, 1, 2, 3].sort((a, b) => (stock[b] - floors[b]) - (stock[a] - floors[a]));
  for (const i of order) {
    if (left <= 0) break;
    floors[i]++;
    left--;
  }
  for (let i = 0; i < 4; i++) stock[i] = floors[i];
}
