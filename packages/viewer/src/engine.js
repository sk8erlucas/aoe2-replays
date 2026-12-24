// Replay engine: turns the parser JSON into a state that can be queried at any
// time. No DOM here, so it can be tested in Node and reused with other renderers.
//
// A replay only stores player commands, so this is an approximation: units walk
// to their target around water, woods, cliffs and the buildings standing then
// (ships keep to the water; see pathing.js and #updateObstacles), trained units appear next to the building
// that trained them and head for its gather point, and buildings rise linearly
// over an estimated build time.
// Resources are consumed by villagers told to gather them, at estimated rates
// (what each tree, mine, bush or animal holds is the game's, from game-data.json);
// when one runs out they move on to the nearest of the same kind, like in-game.
// Gatherers are drawn walking their loads to the nearest drop site and back,
// around what stands in between, and the farther it is, the less they bring in.
// The rates follow each player's upgrades and
// civilization bonuses, as do costs (gatherRate, costAt). Carts and cogs sent to
// someone else's market go back and forth and bring gold home (#trade).
// Orders on animals become hunting or herding, orders on enemies an attack of a
// fixed length (the replay never says who won), and deleted objects disappear.
// Castles, towers and town centers shoot at enemies in range, and archers and
// siege at their target (shotsAt). Their hits are worked out in #autoFight; a
// castle or tower told to shoot at an enemy building keeps at it until it falls.
// Soldiers also fight on their own by stance (STANCE command; aggressive by
// default), and on attack-move and patrol, what they meet (#autoFight). Each
// takes a spot of its own around its target (crowd.js, #takeSpot). One hit from
// out of its sight goes after whoever did it. Height counts as in the game.
// A unit that starts taking orders from an enemy was converted (#conversions).
// Deaths, while simulating: a soldier left out when its group is ordered again
// died in between (exact to that window, #deathEvidence); otherwise hit points
// run out in the fights (#hit: the game's numbers, upgrades and civ bonuses),
// never before the orders last name the unit. Replays with object_totals also
// say how many units each player lost every few seconds (losses.js): no more
// than those fall, and the ones the fights missed fall too (#settleLosses).
// Animals only move in the replay through the clicks on them: an order on an
// animal says where it was right then, so it walks there (a boar lured to the
// town center, a sheep pushed home). In between, a boar goes after the villager
// who shot it (#chaseHunters). Animals are food shared by everyone eating
// them; when one is finished its eaters move on to the nearest of the same kind.
// An animal is brought down before it is eaten: hunters shoot it from their
// range (the game's hunter attack against its hit points and armour), then the
// carcass is eaten (#huntDamage).
// Siege's shots (blasts, bolts, boulders) fly for as long as in the game and hurt who
// is where they land, not who they were aimed at (#shoot, #landShots); trebuchets unpack to
// shoot and pack to leave, and nothing shoots at what is nearer than its shortest
// range. Told to attack the ground it walks into range and keeps shooting there;
// onagers' blasts fell the trees around what they shoot at: a point, a tree
// clicked (until it falls) or an enemy (#fireAtGround, #landShots). Once someone has
// onagers, a walk ordered onto a tree's tile means it was down (#openedWood).
// The rest is guessed: eaten animals vanish when their food runs out; without
// object_totals, a unit last sent to fight (or into enemy ground) and never
// ordered again is taken as fallen; so are units over the population limit (others must have died). What a player
// who resigns leaves stays where it was, idle. Buildings have the game's hit
// points: those told to attack one hit it until it falls (not before the last
// order naming it). Besides, a building under a real assault (siege or several
// soldiers) that its owner never uses again is taken as razed (the simulation
// hits less than the game: units without an id, siege on its own), and one with
// a new foundation over it as gone by then. A farm someone farms is standing.
// On water maps, whether an unknown ID is a ship comes from where its orders are
// (#planIds). Transports carry who boards them to where they are told to unload
// (#board, #unload); fishing ships and villagers on the shore fish.
// Stumps and rubble stay as long as in the game, or until built over (#clearGround).
// Garrisoned units are inside their building (not drawn) until let out; back
// to work sends them to what they were doing. A builder that is done goes on to
// the nearest unfinished building of its player.
// Researches queue in their building and take the game's time; when one ends,
// the units it upgrades (Knight -> Cavalier) change, since queue orders always
// name the base unit. Units and researches taken out of a queue are in the
// replay (SPECIAL order 4): they never happen and the queue moves up.

import {
  AGE_TECHS, ANIMAL_FOOD, ARROW_SPEED, BUILDING_FIRE, CARCASS_ROT_MS, COMBAT_STEP_MS, MONK_HEAL_RANGE, REPAIR_HELPER_SHARE, REPAIR_RATE, REPAIR_UNIT_SHARE, LATER_USE_MS, DEFENSIVE_CHASE, FIRE_PERIOD_MS, MIN_SIGHT, STANCES, DANGEROUS_ANIMALS, DROP_SITE_REACH, DROP_SITES, RESEARCH_TIMES, ATTACK_HOLD_MS, SHOT_KINDS, SHOT_SPEEDS, BUILD_TIMES, DEFAULT_ANIMAL_FOOD, DEFAULT_BUILD_TIME, DEFAULT_FOOTPRINT,
  DEFAULT_SPEED, DEFAULT_TRAIN_TIME, FADE_MS, FALLEN_MS, FALLEN_AFTER_MS, FOOTPRINTS, GATHER_RATES, HERDABLE, HIDDEN_OBJECT_TYPES,
  FARM_RUIN_MS, FISH_FOOD, FISH_TRAP_RATE, RUIN_MS, SHORE_FISH, SHORE_FISH_RATE, STUMP_MS, HIT_MS, IMPACT_MS, SWING_LEAD_MS, SETUP_MS, RAM_CREW_SPEED, RAM_CREW_ATTACK, PIERCED_SHARE, STONES,
  ENEMY_BASE_RADIUS, ENEMY_BUILDING_REACH, FARM_RATE, HERD_RATE, TRADE_GOLD, HUNTED_REACH, MEAT_RATE, MELEE_STOP, RANGED_CLASSES, RANGED_STOP, RESOURCE_AMOUNTS, RETARGET_RADIUS, SPEEDS, TRIP_EXTRA_S, TRAIN_TIMES,
} from './palette.js';
import { isSystemMessage, noticeTimes, settleAgeUps } from './notices.js';
import { NavGrid, tileSides } from './pathing.js';
import { ELEVATION_UNITS } from './relief.js';
import { stockTimeline } from './economy.js';
import { NOT_ACTIONS } from './analysis.js';
import { Crowd, DEFAULT_ROOM } from './crowd.js';
import { exactBirths } from './births.js';
import { BIRD_TYPES, birdAt } from './birds.js';
import { LossLedger, lossIntervals, placeDeaths } from './losses.js';

// How far a villager sent to a taken farm looks for a free one (tiles). Estimated.
const FARM_SEARCH = 10;
// Longest a foundation waits for its first builder; beyond, that builder isn't
// taken as the first one (see #joinCrew). Estimated.
const FOUNDATION_WAIT_MS = 90_000;
// How far a builder that is done looks for another building to put up (tiles). Estimated.
const BUILD_SEARCH = 10;
// Build orders from the same group this close together are one shift-queue.
const BUILD_QUEUE_GAP_MS = 3000;
// Attack-move and patrol walk to the clicked point too (a patrol then goes back and forth; not modelled).
const MOVING_COMMANDS = new Set(['MOVE', 'ORDER', 'BUILD', 'WALL', 'GATHER_POINT', 'DE_ATTACK_MOVE', 'PATROL', 'ATTACK_GROUND']);
// Commands that don't tell the selected units to do anything else: a flare, a
// market trade or a building's queue doesn't stop villagers working.
const KEEPS_WORKING = new Set([
  'GAME', 'DE_TRANSFORM', 'DE_QUEUE', 'RESEARCH', 'GATHER_POINT', 'DE_MULTI_GATHERPOINT', 'STANCE', 'FORMATION',
  'FLARE', 'SELL', 'BUY', 'DE_TRIBUTE', 'RESIGN', 'UNGARRISON', 'DE_107_A', 'DE_107_B',
  // Garrisoning (order 5) is handled on its own. The others: 1 and 2 pack and
  // unpack trebuchets, 4 takes out of a queue, 8 has villagers bring in what they
  // carry (they go back to work by themselves).
  'SPECIAL', 'TOWN_BELL', 'BACK_TO_WORK',
]);
const GATE_REACH = 1; // tiles past its edge at which a gate opens for its side. Estimated.
// Units that fit in the buildings most used to garrison.
const GARRISON_MAX = [[/^Town Center/, 15], [/^Castle/, 20], [/Tower|^Keep/, 5]];
// SPECIAL with this order_id and an own building as target: garrison in it.
const GARRISON_ORDER = 5;
// SPECIAL with this order_id on a building: take one out of its production
// queue (slot_id: which icon, counting from the one in production). Measured
// with the replay's resource totals: the cost comes back.
const DEQUEUE_ORDER = 4;
// Added to either when given with Shift. On a queue it takes out 5 at once:
// 40 Huskarls queued in 9 barracks gave back some 2860 resources for 20 of these
// orders, and one at a time would be 1560 at most.
const SPECIAL_SHIFT = 256;
// SPECIAL with this order_id: villagers take what they carry to the drop site, and go back to work.
const DROP_OFF_ORDER = 8;
const SHIFT_AMOUNT = 5;
// FORMATION's formation_id (aocref). A group moved with one keeps that shape (#formationSlots).
const FORMATIONS = { 2: 'line', 4: 'box', 7: 'staggered', 8: 'flank' };
// Tiles between soldiers in formation (staggered: twice as far), and between
// the two halves of a flank formation. Estimated.
const FORMATION_GAP = 1;
const FLANK_GAP = 5;
// A group in formation first gets into shape around where it stands, then sets
// off together: unless one of them is farther than this from the others' middle
// (tiles), or all are already within the slack of their place. Estimated.
const FORM_UP_REACH = 12;
const FORM_UP_SLACK = 1;
// Auto scout (DE_AUTOSCOUT): the game sends the scout to the nearest place not
// yet explored; here, an outward spiral around its player's start, this many
// tiles further out each lap, for this long at most or until its next order. Estimated.
const SCOUT_FIRST_RING = 12;
const SCOUT_LAP = 10;
const SCOUT_MAX_MS = 15 * 60_000;
const specialOrder = (e) => (e.type === 'SPECIAL' ? e.order_id & ~SPECIAL_SHIFT : null);
// A unit taken out of a queue this long after the engine had it come out was still
// waiting (no room for more population). Estimated.
const STUCK_MS = 120_000;
// A building's production queue holds this many (units and researches), like in the game.
const QUEUE_LIMIT = 15;
// The town bell sends this many villagers (the town center holds 15) from this
// far (tiles) into the town center. Estimated.
const BELL_CAPACITY = 15;
const BELL_RADIUS = 20;
// Where villagers told to take shelter (DE_107_A) go: the nearest of these.
// The recorder's camera: points closer in time than this are one movement, and a
// longer step than this (tiles) is a jump (a hotkey, a click on the minimap).
const CAMERA_GLIDE_MS = 600;
export const CAMERA_JUMP = 12;
const FLARE_MS = 8000; // how long a flare shows (estimated)
const SHELTERS = /^(Town Center|Castle|Watch Tower|Guard Tower|Keep|Krepost|Donjon|Fortified Tower)$/;
// Commands whose selection is units (not a building being told to train or rally).
// Only soldiers get these (stances, attack-move, patrol, formations, auto scout).
const MILITARY_ORDERS = new Set(['STANCE', 'DE_ATTACK_MOVE', 'PATROL', 'FORMATION', 'DE_AUTOSCOUT']);
const TRADE_CLASS = 19;
const MONK_CLASS = 18;
const MONK_NAME = /Monk|Missionary/;
// Relics (#carryRelics): where they go, the orders that take a monk elsewhere,
// and how near (tiles) a monk picks one up or leaves it, looked for every so
// often for so long after the order. Estimated.
const RELIC_HOLDERS = /^(Monastery|Fortified Church)/;
const RELIC_INTERRUPTS = new Set(['MOVE', 'ORDER', 'STOP', 'SPECIAL', 'FOLLOW', 'GUARD', 'PATROL', 'DE_ATTACK_MOVE']);
const RELIC_REACH = 2;
const RELIC_STEP_MS = 500;
const RELIC_WALK_MS = 600_000;
// A group ordered again: these orders select units, so a unit missing from one
// is no longer selectable (dead). See #deathEvidence.
const GROUP_ORDERS = new Set(['MOVE', 'ORDER', 'DE_ATTACK_MOVE', 'PATROL', 'STANCE', 'FORMATION', 'STOP', 'GUARD', 'FOLLOW', 'ATTACK_GROUND']);
// Losses the game counted (see #settleLosses): how near an enemy has to be (tiles),
// and from when a soldier far from any can be one of them. Estimated.
// No room around its target: how long a unit waits before looking again. Estimated.
const SPOT_WAIT_MS = 6000;
const LOSS_REACH = 12;
const LOSS_ANYWHERE_MS = 12 * 60_000;
// How many objects over the game's count are left alone (the engine's usual
// error, see tools/measure), and the parts of a town center the game counts besides it.
const COUNT_SLACK = 8;
const COUNT_SLACK_SHARE = 0.06;
const TOWN_CENTER_PARTS = 4;
const MINES = new Set(['gold', 'stone']);
const MINE_LOG_MS = 10_000; // how often what is left in a mine is written down
const DROP_WINDOW_MS = 180_000; // the same group ordered again within this
const GROUP_KEPT = 0.5; // ...keeping at least this share of it
const DROP_LATEST_MS = 15_000; // in a longer window, it falls this long before the window ends
const ARMY_SHARE = 0.75;
const UNIT_COMMANDS = new Set(['MOVE', 'ORDER', 'BUILD', 'WALL', 'REPAIR', 'PATROL', 'ATTACK_GROUND', 'DE_ATTACK_MOVE']);
// A unit first commanded this long before its estimated training end can still be it:
// the estimate ignores what speeds training up (civ bonuses).
const BIND_SLACK_MS = 30_000;
// Beyond this gap between an ID's creation and a unit's training end, a pair is as bad as it gets.
const BIND_DRIFT_MS = 300_000;
// Inside the window an ID was created in, how much its end counts against the rest
// (new units usually get an order soon). Measured best with tools/measure.
const CREATED_LATE = 0.2;
// An ID that says a unit came out further than this from the estimate is probably another unit's.
const SPAWN_SHIFT_MS = 300_000;
// SPECIAL orders only trebuchets get: pack and unpack. Which is which, from the
// replays: 2 on a new trebuchet that then stood still for minutes (unpack); 1 right
// after a STOP and before a MOVE, or a while after attacking (pack). The game also
// sends 1 by itself when an unpacked one is told to go somewhere.
const TREBUCHET_ORDERS = new Set([1, 2]);
const PACK_ORDER = 1;
const UNPACK_ORDER = 2;
const TREBUCHET = /Trebuchet/;
// The game has it as two units: one that walks and one that shoots.
const TREBUCHET_PACKED = 331;
const TREBUCHET_UNPACKED = 42;
// Commands given to buildings: a later unit order without IDs is for the units
// selected before (a MOVE can't be for a barracks; its gather point is GATHER_POINT).
const BUILDING_COMMANDS = new Set(['DE_QUEUE', 'RESEARCH', 'GATHER_POINT', 'DE_MULTI_GATHERPOINT', 'BUY', 'SELL', 'DE_TRANSFORM', 'DE_107_B']);
const GATHER_STEP_MS = 1000;
const RATE_STEP_MS = 10_000; // how often gatherers look whether an upgrade made them faster
const OBSTACLE_STEP_MS = 2000; // how often buildings that went up or fell are looked for
const GRID_CELL = 4; // tiles per spatial-grid cell for resource lookups
// Buildings units walk over (the game's data: they don't obstruct), or that move.
const WALKED_OVER = /Farm|Fish Trap|Pasture|Mule Cart/;
const GATHER_REACH = 1.5; // tiles: closer than this to a resource counts as gathering it

// The ANIMAL_FOOD key in an animal's name, if any: "Wild Boar" -> "Boar", "Cow A" -> "Cow".
const ANIMAL_KINDS = Object.keys(ANIMAL_FOOD).map((k) => [k, new RegExp(`\\b${k}\\b`)]);
function animalKind(name) {
  return ANIMAL_KINDS.find(([, re]) => re.test(name))?.[0] ?? null;
}

/**
 * Commands without object IDs reuse the player's previous selection. Returns a
 * function giving each command's IDs in timeline order. Unit orders take the
 * last selection that was not a building's.
 */
export function selectionTracker() {
  const any = new Map();
  const units = new Map();
  return (e) => {
    const ids = e.object_ids ?? [];
    if (ids.length) {
      any.set(e.player, ids);
      if (!BUILDING_COMMANDS.has(e.type)) units.set(e.player, ids);
      return ids;
    }
    return (BUILDING_COMMANDS.has(e.type) ? any : units).get(e.player) ?? [];
  };
}

// The parser read SPECIAL and UNGARRISON actions one byte off before November
// 2026 (28824 came out as 7378944); replays stored then still carry those IDs.
// Real IDs stay far below 2^20.
function fixShiftedIds(timeline) {
  for (const e of timeline) {
    if ((e.type !== 'SPECIAL' && e.type !== 'UNGARRISON') || !e.object_ids?.length) continue;
    if (e.object_ids.every((id) => id >= 1 << 20)) e.object_ids = e.object_ids.map((id) => id >> 8);
  }
}

// Objects the parser didn't know before November 2026 (aocref lacks them):
// replays stored then have them nameless, the bushes as decoration and the
// spruce trees too (so whole forests were missing).
const LEGEND_FIXES = {
  2650: { name: 'Pineapple Bush', category: 'berries' },
  2084: { name: 'Wild Chicken A', category: 'animal' },
  2086: { name: 'Wild Chicken B', category: 'animal' },
  2088: { name: 'Wild Chicken C', category: 'animal' },
  2731: { name: 'Tree (Spruce)', category: 'tree' },
  2732: { name: 'Tree (Spruce Snow)', category: 'tree' },
  2737: { name: 'Elk', category: 'animal' },
  // Snow maps (Michi): a walrus is hunted like a boar; a polar bear attacks like a wolf.
  1924: { name: 'Walrus', category: 'animal' },
  2090: { name: 'Polar Bear', category: 'animal' },
  // South American animals (December 2026): a tapir is hunted like a boar.
  2589: { name: 'Tapir', category: 'animal' },
  2590: { name: 'Capybara', category: 'animal' },
  2591: { name: 'Guanaco', category: 'animal' },
  2592: { name: 'Snake', category: 'animal' },
};
const TERRAIN_FIXES = {
  110: { name: 'Forest, Birch', category: 'forest' },
  111: { name: 'Swamp', category: 'shallows' },
  112: { name: 'Forest, Palm Grass', category: 'forest' },
  114: { name: 'Water, Yellow Shallow', category: 'water' },
  115: { name: 'Shallows, Yellow', category: 'shallows' },
  116: { name: 'Water, Yellow Deep', category: 'water' },
  122: { name: 'Grass Flowers 1', category: 'grass' },
  123: { name: 'Grass Flowers 2', category: 'grass' },
  124: { name: 'Snow Soft', category: 'snow' },
  125: { name: 'Snow Soft Light', category: 'snow' },
  126: { name: 'Snow Soft Deep', category: 'snow' },
  127: { name: 'Ice Soft', category: 'snow' },
  128: { name: 'Forest, Dry South American', category: 'forest' },
  130: { name: 'Water, Weeds', category: 'water' },
  131: { name: 'Forest, Spruce', category: 'forest' },
  132: { name: 'Forest, Spruce Snow', category: 'forest' },
  133: { name: 'Forest, Oak Green', category: 'forest' },
};
function withLegendFixes(legend) {
  const missing = Object.keys(LEGEND_FIXES).filter((id) => legend.objects?.[id] && legend.objects[id].name == null);
  const terrain = Object.keys(legend.terrain ?? {}).some((id) => id < 0 || (TERRAIN_FIXES[id] && legend.terrain[id].name == null));
  if (!missing.length && !terrain) return legend;
  const objects = { ...legend.objects };
  for (const id of missing) objects[id] = LEGEND_FIXES[id];
  return { ...legend, objects, terrain: terrain ? fixTerrainLegend(legend.terrain) : legend.terrain };
}

// Before November 2026 the parser read terrain IDs past 127 as negative
// ("Forest, Spruce", 131, came out as -125): the map's and the legend's.
function fixTerrainIds(data) {
  if (!data.map?.terrain?.some((v) => v < 0)) return;
  data.map = { ...data.map, terrain: data.map.terrain.map((v) => (v < 0 ? v + 256 : v)) };
}
function fixTerrainLegend(terrain) {
  const out = {};
  for (const [key, value] of Object.entries(terrain)) {
    const id = Number(key) < 0 ? Number(key) + 256 : Number(key);
    out[id] = value.name == null && TERRAIN_FIXES[id] ? TERRAIN_FIXES[id] : value;
  }
  return out;
}

// Spread a group around its target so units don't stack on one point.
/** Where a relic is at t, and whether it is out of sight (carried, or in a monastery). */
export function relicAt(r, t) {
  let at = { x: r.x, y: r.y, hidden: false };
  for (const m of r.moves ?? []) {
    if (m.t > t) break;
    at = m.hidden ? { ...at, hidden: true } : { x: m.x, y: m.y, hidden: false };
  }
  return at;
}

// A way on foot or by sea: its corners, the first one where it starts, and how long it is.
function routeOf(points) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return { points, length };
}

// `walked` tiles along a route: where that is, and the way it heads there.
function alongRoute({ points }, walked) {
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    const d = Math.hypot(dx, dy);
    if (walked > d && i < points.length - 1) {
      walked -= d;
      continue;
    }
    const k = d > 0 ? Math.min(1, walked / d) : 0;
    return { x: points[i - 1].x + dx * k, y: points[i - 1].y + dy * k, dx, dy };
  }
  return { ...points[0], dx: 0, dy: 0 };
}

export function formationOffset(index) {
  if (index === 0) return [0, 0];
  const ring = Math.ceil((Math.sqrt(index + 1) - 1) / 2);
  const angle = index * 2.399963; // golden angle
  const r = 0.6 * ring + 0.3;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
}

/**
 * Tiles of a wall dragged from (x, y) to (x_end, y_end), in the order the game
 * creates its pieces: a straight run and a 45° one, the longer first (the
 * diagonal on a tie). Worked out from the IDs and positions of the pieces
 * players click later: tasks/done/28-datos-exactos-del-juego.md.
 */
export function wallTiles({ x, y, x_end: x1, y_end: y1 }) {
  const dx = Math.abs(x1 - x);
  const dy = Math.abs(y1 - y);
  const sx = Math.sign(x1 - x);
  const sy = Math.sign(y1 - y);
  const steps = Math.max(dx, dy);
  const diagonal = Math.min(dx, dy);
  const diagonalFirst = diagonal * 2 >= steps;
  const tiles = [{ x, y }];
  for (let i = 0; i < steps; i++) {
    const last = tiles[i];
    const both = diagonalFirst ? i < diagonal : i >= steps - diagonal;
    tiles.push({ x: last.x + (both || dx > dy ? sx : 0), y: last.y + (both || dy > dx ? sy : 0) });
  }
  return tiles;
}

export class Unit {
  constructor({ id, player, typeId, x, y, t = 0, approx = false }) {
    this.id = id;
    this.player = player;
    this.typeId = typeId;
    this.spawnT = t;
    this.removedAt = Infinity; // deleted by its owner, eaten, or (estimated) fallen
    this.fell = false; // removedAt is an estimated death: fade out
    this.lastOrderT = -Infinity; // last time its player gave it any order
    this.approx = approx;
    // Each segment starts at t0 in (x0, y0) and walks to (x1, y1).
    this.path = [{ t0: t, x0: x, y0: y, x1: x, y1: y, speed: DEFAULT_SPEED, auto: false }];
    this.speed = DEFAULT_SPEED;
    // Its speed at t with its player's upgrades (Wheelbarrow, Husbandry...), set by
    // the engine when it has game data; else `speed`.
    this.speedAt = null;
    // What the unit is doing over time: { t0, t1, kind } with kind a resource
    // category (tree, gold, stone, berries) or 'build'. Chronological.
    this.activities = [];
    // Upgrades researched while it lives (Knight -> Cavalier): [{ t, typeId }], chronological.
    this.upgrades = [];
    // Times inside a building (garrisoned): [{ t0, t1 }], not drawn then.
    this.hidden = [];
    // Set later, if at all. All named here, in one order: added one by one, units
    // end up with a thousand different layouts and reading any of their fields
    // takes the JavaScript engine several times longer.
    this.cursor = 0; // see segmentAt
    this.nav = undefined; // the grid it walks on
    this.key = undefined; // trained: the queue command that did (trainedByKey)
    this.queuedAt = undefined;
    this.queuedType = undefined;
    this.dequeued = undefined;
    this.boundAt = undefined;
    this.gridEntry = undefined; // #autoFight
    this.crowdCell = undefined; // crowd.js
    this.sweep = undefined;
    this.fight = undefined;
    this.struck = undefined; // the last unit that hit it: { by, t }
    this.targets = undefined;
    this.killedAt = Infinity; // a hunted animal: when it was brought down (a carcass after)
    this.stances = undefined;
    this.spotWait = undefined;
    this.attackQueue = undefined;
    this.shiftQueue = undefined;
    this.hp = undefined;
    this.spared = -Infinity; // last time a blow left it standing because it can't fall yet (#hit)
    this.damage = undefined;
    this.hitBy = undefined;
    this.killed = undefined;
    this.killedBySplash = false;
    this.converted = undefined; // a monk took it: it goes on as another Unit of its new player (#convert)
    this.was = undefined; // ...and that one's Unit before it
    this.fellExact = undefined;
    this.garrison = undefined;
    this.inside = undefined; // transports and rams: who was in it, like a building's
    this.garrisoned = undefined;
    this.trade = undefined; // carts and cogs: the route they are on (#trade)
    this.sold = undefined; // carts and cogs: [{ t, gold }] brought home, chronological
    this.loads = undefined; // carts and cogs: [{ t, full }] goods taken on and sold, chronological
    this.relicTrips = undefined; // monks: [{ t0, t1 }] while carrying a relic (#carryRelics)
    this.landing = undefined; // a transport told to unload: where, until it gets there
    this.farm = undefined;
    this.placedAt = undefined;
    this.deleted = undefined;
    this.dropped = undefined;
    this.stalled = undefined;
    this.unaffordable = undefined;
    this.variant = undefined;
    this.amount = undefined;
    this.bird = false; // flies on its own (birds.js)
    this.setups = undefined; // trebuchets: [{ t, open }] each time one began to unpack or to pack, chronological (SETUP_MS long)
    this.volleys = undefined; // what siege shot: [{ t, x0, y0, x1, y1, target }], chronological (#loose)
    this.formations = undefined; // soldiers: [{ t, formation }] picked by its player, chronological
  }

  hiddenAt(t) {
    for (const h of this.hidden) if (h.t0 <= t && t < h.t1) return true;
    return false;
  }

  /** Its stance at t (STANCES in palette.js): aggressive until told otherwise. */
  stanceAt(t) {
    let stance = 'aggressive';
    for (const s of this.stances ?? []) {
      if (s.t > t) break;
      stance = s.stance;
    }
    return stance;
  }

  /** The formation its player picked for it by t ('line', 'box', 'staggered', 'flank'), or null. */
  formationAt(t) {
    let formation = null;
    for (const f of this.formations ?? []) {
      if (f.t > t) break;
      formation = f.formation;
    }
    return formation;
  }

  /** Its type at t: the trained one, or the last upgrade done by then. */
  typeAt(t) {
    let type = this.typeId;
    for (const u of this.upgrades) {
      if (u.t > t) break;
      type = u.typeId;
    }
    return type;
  }

  startActivity(t, kind, until = Infinity) {
    this.stopActivity(t);
    this.activities.push({ t0: t, t1: until, kind });
  }

  /** Activity after the current one, e.g. farming once the farm is built. */
  queueActivity(t0, kind, until = Infinity) {
    this.activities.push({ t0, t1: until, kind });
  }

  // Ends whatever runs at t and drops anything queued to start later.
  stopActivity(t) {
    while (this.activities.length && this.activities[this.activities.length - 1].t0 >= t) this.activities.pop();
    const last = this.activities[this.activities.length - 1];
    if (last && last.t1 > t) last.t1 = t;
  }

  activityAt(t) {
    return this.workAt(t)?.kind ?? null;
  }

  /** The activity running at t ({ t0, t1, kind, ... }), or null. */
  workAt(t) {
    for (let i = this.activities.length - 1; i >= 0; i--) {
      const a = this.activities[i];
      if (a.t0 <= t) return a.t1 > t ? a : null;
    }
    return null;
  }

  // Segments are in time order: the last one started by t. Asked mostly for
  // times a little after the last one (the simulation, playback), so the last
  // answer and the one after it are tried first.
  segmentAt(t) {
    const path = this.path;
    const c = this.cursor;
    if (c < path.length && path[c].t0 <= t) {
      if (c + 1 >= path.length || path[c + 1].t0 > t) return path[c];
      if (c + 2 >= path.length || path[c + 2].t0 > t) {
        this.cursor = c + 1;
        return path[c + 1];
      }
    }
    let lo = 0;
    let hi = path.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (path[mid].t0 <= t) lo = mid;
      else hi = mid - 1;
    }
    this.cursor = lo;
    return path[lo];
  }

  positionAt(t) {
    const seg = this.segmentAt(t);
    const dx = seg.x1 - seg.x0;
    const dy = seg.y1 - seg.y0;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) return { x: seg.x0, y: seg.y0, moving: false, target: null };
    const walked = (seg.speed * Math.max(0, t - seg.t0)) / 1000;
    if (walked >= dist) return { x: seg.x1, y: seg.y1, moving: false, target: null };
    const k = walked / dist;
    return { x: seg.x0 + dx * k, y: seg.y0 + dy * k, moving: true, target: { x: seg.x1, y: seg.y1 } };
  }

  /**
   * Walks to (x, y) from t. `auto`: not its player's order (it fights on its own).
   * `pace`: walks no faster than this (a group in formation keeps step with its slowest).
   */
  moveTo(t, x, y, auto = false, pace = Infinity) {
    const from = this.positionAt(t);
    // Commands at the same time replace each other (and what was left of the way there).
    while (this.path.length > 1 && this.path[this.path.length - 1].t0 >= t) this.path.pop();
    if (this.setups && (from.x !== x || from.y !== y)) t = this.setUp(t, false); // a trebuchet packs first
    // Around obstacles: one segment per leg, each starting when the last one ends.
    const points = this.nav && (from.x !== x || from.y !== y) ? this.nav.path(from.x, from.y, x, y) : [{ x, y }];
    let t0 = t;
    let at = from;
    const speed = Math.min(pace, this.speedAt ? this.speedAt(t) : this.speed);
    for (const p of points) {
      this.path.push({ t0, x0: at.x, y0: at.y, x1: p.x, y1: p.y, speed, auto });
      t0 += (Math.hypot(p.x - at.x, p.y - at.y) / Math.max(0.1, speed)) * 1000;
      at = p;
    }
  }

  /** Trebuchets: unpacks (`open`) or packs from t, once done with the last time. Returns when it will be. */
  setUp(t, open) {
    const last = this.setups?.at(-1);
    if (!!last?.open === open) return Math.max(t, last ? last.t + SETUP_MS : t);
    const from = last ? Math.max(t, last.t + SETUP_MS) : t;
    (this.setups ??= []).push({ t: from, open });
    return from + SETUP_MS;
  }

  /** Trebuchets at t: { open, p }, whether it is (being) unpacked and how far along that is (0..1). */
  setupAt(t) {
    const s = this.setups?.findLast((x) => x.t <= t);
    return s ? { open: s.open, p: Math.min(1, (t - s.t) / SETUP_MS) } : { open: false, p: 1 };
  }

  /** When it gets to the end of its last order's way (its path is all straight legs). */
  arrivalT() {
    const seg = this.path[this.path.length - 1];
    return seg.t0 + (Math.hypot(seg.x1 - seg.x0, seg.y1 - seg.y0) / Math.max(0.1, seg.speed)) * 1000;
  }
}

// Town centers built during the game use another id than the starting one.
const SAME_BUILDING = { 621: 109, 109: 621 };
const TC_FOUNDATION = 621;
const TOWN_CENTER = 109;
const HOUSE = 70;
// Population room of a town center (the game's data; 109 is not among the buildings villagers place).
const TOWN_CENTER_POP = 5;
// How close a unit told to follow or guard stays to its target (tiles). Estimated.
const FOLLOW_STOP = 1.5;
// Siege (rams, mangonels, bombards, scorpions; trebuchets by name): one is enough to raze.
const SIEGE_CLASSES = new Set([13, 51, 54, 55]);
// Siege that leaves units alone unless told to.
const BUILDINGS_ONLY = /Trebuchet|\bRam\b|Petard|Siege Tower|Demolition|Incendiary|Cannon Galleon/;
const SIEGE_NAME = /Trebuchet|Ram|Mangonel|Onager|Bombard|Cannon|Scorpion/;
// Without siege, this many soldiers sent against a building is taken as an assault. Estimated.
const RAZE_MIN_ATTACKERS = 3;
// Footprints that overlap by more than this (tiles) can't both stand.
const OVERLAP_SLACK = 0.25;
const CASTLE = 82;
const WALL_NAME = /Wall|Gate|Palisade/;
// The stone gates a player builds, by the axis they run along on the map the
// renderer gets (turned by toGameOrientation; in the game's own coordinates it is
// the other way around). See #mapGates.
const GATE_ALONG_X = 490;
const GATE_ALONG_Y = 487;
// Replay.build: the constructor leaves the simulation for later, and how long each part of it takes.
const IN_STEPS = Symbol('in steps');
const SLICE_MS = 24;
// A cell of the resource grid, as one number (searches reach a little outside the map).
const cellKey = (gx, gy) => (gx + 64) * 4096 + gy + 64;
// Engine activity -> villager job for the panels.
// Gathering -> the drop sites that take it (a town center takes everything).
const DROP_OFF = {
  tree: ['Lumber Camp'], gold: ['Mining Camp'], stone: ['Mining Camp'],
  berries: ['Mill'], farm: ['Mill'], hunt: ['Mill'], shepherd: ['Mill'],
  fish: ['Mill', 'Dock', 'Harbor', 'Port', 'Shipyard'],
};
const DROP_ANYTHING = /^Town Center/;
// What a villager carries before walking to drop it off, and how much faster it
// gathers than the estimated rates (those include the walks). Estimated, for the
// look of it: the gathering totals don't depend on these.
// The carry itself is the game's (game-data.json `carry`, by villager task unit:
// hunters carry more), with Wheelbarrow and Hand Cart; CARRY without data.
const CARRY = 10;
const HUNTER = 122;
const RAW_RATE = 1.4;
// APM now (overviewAt): actions in the last minute.
const APM_WINDOW_MS = 60_000;
// Most arrows in one building volley (with units garrisoned inside).
const MAX_ARROWS = 25;
// What counts for the society score (scoresAt).
const SOCIETY = /^(Castle|Wonder)$/;
const costSum = (c) => (c ? c[0] + c[1] + c[2] + c[3] : 0);
// Game attribute ids of the effect commands attributeAt applies.
const FX_ATTRIBUTE = { los: 1, speed: 5, range: 12, work: 13, carry: 14, food: 103, wood: 104, gold: 105, stone: 106, price: 100 };
const COSTS = ['food', 'wood', 'gold', 'stone'];
// The villager task unit that does each job: the game's work rates, loads and
// their upgrades are by task unit (the female ones have the same).
const TASK_UNIT = { tree: 123, gold: 579, stone: 124, berries: 120, hunt: HUNTER, shepherd: 592, farm: 259, fish: 56 };
const BASE_RATE = { ...GATHER_RATES, hunt: MEAT_RATE, shepherd: HERD_RATE, farm: FARM_RATE };
// Farther than this from any drop site (tiles), no trips are drawn.
const TRIP_MAX = 15;
// A way to the drop site this many times longer than straight isn't taken. Estimated.
const TRIP_DETOUR = 2;
const VILLAGER_JOB = {
  tree: 'wood', gold: 'gold', stone: 'stone', berries: 'food', farm: 'food', hunt: 'food', shepherd: 'food', fish: 'food',
  build: 'build', attack: 'other',
};
// Unit classes (game data) -> army kind for the panels. Civilian classes are no army:
// villager, trade cog, trade cart, transport, fishing ship, king, herdable livestock.
const ARMY_CLASSES = {
  6: 'infantry', 35: 'infantry',
  0: 'archers', 36: 'archers', 44: 'archers',
  12: 'cavalry', 23: 'cavalry', 47: 'cavalry',
  13: 'siege', 51: 'siege', 54: 'siege', 55: 'siege',
  22: 'ships', 53: 'ships',
  18: 'monks',
};
const CIVILIAN_CLASSES = new Set([2, 4, 19, 20, 21, 58, 59]);
// Unit classes (game data) that move on water: trade cog, transport, fishing ship, warships.
const SHIP_CLASSES = new Set([2, 20, 21, 22, 53]);
const FISHING_CLASS = 21;
const TRANSPORT_CLASS = 20;
const COG_CLASS = 2;
const DOCK = /^(Dock|Harbor|Port|Shipyard)\b/;
const MARKET = /^Market/;
// Farther than this from a market's side (tiles), a cart or cog didn't get to it.
// Wide enough for a crowd around it. Estimated.
const TRADE_REACH = 6;
const TRADE_STOP_MS = 2000; // at each end, at least (estimated)
const VILLAGER = 83;
const VILLAGER_CLASS = 4;
const FISH_TRAP = 'Fish Trap';
const FISHING_SHIP = 13;
const GALLEY = 539;
// What a fishing ship carries (the game's), and how far from its dock its trips are drawn (tiles).
const FISHING_CARRY = 15;
const FISHING_TRIP_MAX = 40;
// A fish is eaten from this near (tiles): it is in the water, a villager's feet aren't.
const FISH_REACH = 2.5;
// How far behind a boar gives up (tiles). Estimated.
const CHASE_REACH = 12;
// A villager sent off this near to the boar it was sent to had shot it. Estimated.
const LURE_REACH = 8;
// An ID with this many times more clicks on water than on land is a ship, and the
// other way around a land unit. Measured on a Graupel 4v4.
const SIDE_SHARE = 2;
// Told something else this close to unloading or boarding, it had finished: the
// engine's ships and units get there a little late. Estimated.
const BOARDING_SLACK_MS = 20_000;
// A transport this near (tiles) to where a unit can walk takes it in. Estimated.
const BOARDING_REACH = 6;
// Ships in a group keep this many times the distance of land units. Estimated.
const SHIP_SPREAD = 1.6;
const MAX_HALF_SIZE = 2.5; // tiles: from the centre of the largest building (a wonder) to its side
const MIN_RELOAD = 0.25; // seconds between hits, at least: a fire ship's
// Attack ground: it stops this far inside its range of the point (tiles).
const GROUND_FIRE_MARGIN = 0.5;
const HEIGHT_EDGE = 0.25;
// How long a soldier keeps after someone out of sight who hit it. Estimated.
const STRUCK_MS = 10_000;
// One that can't fall yet (seen in a later order, or its player had no more losses
// by then) keeps this share of its hit points, and for this long others leave it
// for someone else: before, it stood with an empty bar, still being hit, for a
// minute on average (tasks/done/47-visor-movil-y-sobrevivientes.md). Estimated.
const SPARED_SHARE = 0.2;
const SPARED_MS = 8000;
const MONK_RANGE = 9; // tiles (the game's)
// From the order to a conversion, about as long as it takes in the game.
const CONVERT_MS = 8000;
// Herdables (sheep, turkeys, goats...) belong to whoever finds them, as in the
// game: a player's unit within their sight takes them (the game's 3 tiles for
// all of them). How often that is checked, in game time.
const HERD_SIGHT = 3;
const HERD_CHECK_MS = 1000;
const HERD_CELL = 4; // tiles per cell of the grid of units near herdables
// Some orders name -1 (unsigned) among their units.
const NO_ID = 0xffffffff;
// The game's blast levels: 0 hurts everything, 1 trees too (onagers), 2 nearby
// units (mangonels), 3 only the target.
const FELLS_TREES = 1;
const HURTS_NEARBY = 2;
const SCORPION_CLASS = 55;
const INFANTRY_CLASS = 6;
const RAM = /\bRam\b/;
const BUILDING_ARMOUR = 11; // the armour class all buildings have
// A bolt's half width, how far one has to get from where a boulder was aimed to be
// safe, how far units walk between fight steps, and how far past its shortest range
// siege backs off (tiles). Estimated.
const BOLT_WIDTH = 0.1;
const DODGE_SLACK = 0.5;
const NEAR_SLACK = 4;
const BACK_OFF_MARGIN = 0.5;
// Walks ordered onto trees (#openedWood): the hole around each is at least an
// onager's blast (the game's), and it takes two this close together (tiles) to
// tell them from a stray click (the minimap). Estimated.
const OPENED_RADIUS = 1.25;
const OPENED_PAIR_REACH = 3;
// Shorter than this (tiles), a ship and a land unit can't hit each other. Estimated.
const COAST_REACH = 3;
const SHIP_NAME = /Ship|Boat|Galley|Galleon|Hulk|Cog|Longboat|Caravel|Dromon|Junk|Canoe|Raft|Carrack|Lou Chuan|Catamaran/;

// How long a shot is in the air (ms): a blow at arm's length still shows.
const flightMs = (d, kind, shot) => Math.max(150, (d / (shot?.v || (SHOT_SPEEDS[kind] ?? ARROW_SPEED))) * 1000);

// Where a shot from `from` meets a building: a little inside its nearest side.
function facing(from, { x, y, size }) {
  const half = Math.max(0, size / 2 - 0.5);
  return { x: Math.min(x + half, Math.max(x - half, from.x)), y: Math.min(y + half, Math.max(y - half, from.y)) };
}

// How long before t one that shoots every `period` last did, each at its own times.
function volleyAge(seed, t, period) {
  return (t + ((seed * 7919) % period)) % period;
}

export class Replay {
  /**
   * `gameData` (optional, from tools/sprites game-data.json) replaces guessed
   * speeds, train and build times, and says where each unit is trained.
   */
  // `deathEvidence: false` leaves out the deaths the orders show (to measure
  // the rest against them).
  /** Builds it all at once, which takes seconds in a long match. In a page, use Replay.build. */
  constructor(data, options = {}) {
    this.#load(data, options);
    if (options[IN_STEPS]) return;
    const steps = this.#simulate();
    while (!steps.next().done);
  }

  /**
   * The same a little at a time, so that the page goes on meanwhile. `onProgress`
   * gets the share of the match done (0..1); aborting `signal` rejects with its reason.
   */
  static async build(data, { onProgress, signal, ...options } = {}) {
    signal?.throwIfAborted();
    const replay = new Replay(data, { ...options, [IN_STEPS]: true });
    const steps = replay.#simulate();
    // A message rather than a timer: those wait a second each in a background tab.
    const { port1, port2 } = new MessageChannel();
    try {
      for (;;) {
        const until = performance.now() + SLICE_MS;
        let step;
        do step = steps.next();
        while (!step.done && performance.now() < until);
        if (step.done) return replay;
        onProgress?.(replay.duration ? Math.min(1, step.value / replay.duration) : 1);
        await new Promise((resolve) => {
          port1.onmessage = resolve;
          port2.postMessage(null);
        });
        signal?.throwIfAborted();
      }
    } finally {
      port1.close();
    }
  }

  #load(data, { gameData = null, dry = false, deathEvidence = true, births = exactBirths }) {
    fixTerrainIds(data);
    this.data = data;
    this.game = gameData;
    this.legend = withLegendFixes(data.legend ?? { objects: {}, terrain: {}, technologies: {} });
    this.duration = data.game.duration_ms;
    this.players = data.game.players;
    this.playerByNumber = new Map(this.players.map((p) => [p.number, p]));
    this.units = [];
    this.herdables = new Set(); // herdable animals, Gaia's and the players' (see #herds)
    this.herdCheckT = 0;
    this.newUnits = []; // added since the last fight step (see #aliveAt)
    this.unitById = new Map();
    this.buildings = [];
    this.buildingById = new Map();
    this.resources = [];
    this.resignedAt = new Map();
    this.log = [];
    // Where each command with a map position was given: drives the camera.
    this.focusPoints = [];
    this.resourceById = new Map();
    this.resourceGrid = new Map();
    this.decorations = []; // plants, stumps, cliffs: only drawn
    this.gatherers = new Map(); // unit -> resource or animal food being gathered
    this.animalFood = new Map(); // animal unit -> { animal, kind, remaining, depletedAt }
    this.exits = []; // trained units about to leave their building: { unit, t, building }
    this.afterBuild = []; // builders of a drop site, to start gathering when it is done
    this.wallLines = []; // one per wall command: its pieces, builders and log entry
    this.wallBuilder = new Map(); // villager id -> the wall line it is building
    this.gateGuess = new Map(); // unknown id locked or unlocked (GATE) -> the gate taken for it (#guessGate)
    this.wounded = new Set(); // units and buildings short of hit points (see #heal)
    this.earlyRallies = new Map(); // unknown building ID -> gather points set on it (#nameBuilding)
    this.traders = new Set(); // carts and cogs on a trade route (#trade)
    this.repairers = new Map(); // villager -> { target, t } it was sent to repair
    this.lures = []; // first time villagers are sent to each boar or the like: { t, player, name }
    this.farmers = new Map(); // farm -> the villager last sent to farm it
    this.simT = 0;
    this.ageUps = new Map(); // player -> [{ age, t }] (arrival: exact with the game's notices, else estimated)
    // Each research once per player: { player, techId, name, building, t0, t1 } (t1 estimated).
    this.researches = [];
    // Taken out of a queue: { player, t, at (when queued), unitId | techId }. Paid, then given back.
    this.cancelled = [];
    this.relics = []; // { id, player, t0, t1 }: a relic in a monastery of `player` (#carryRelics)
    // Castles and towers told to shoot at something: { from, target, t }, chronological.
    this.buildingShots = [];

    // Object IDs are handed out in creation order: (id, time) pairs that are known
    // place an unknown ID in time, to bind it to the unit trained around then.
    this.idAnchors = [];
    this.trainedByKey = new Map(); // `${event index}:${i}` -> unit trained by that queue command
    this.dry = dry;

    this.landings = []; // transports on their way to unload: { carrier, t, orderT, landing }
    this.boarding = []; // waiting for a transport to come for them: { unit, carrier, inside }
    this.trapWork = []; // fishing at a trap: { work, trap }
    this.chases = new Set(); // boars and the like after the villager who shot them: food (#chaseHunters)
    this.newFarmers = []; // not yet on their farm: { unit, work } (see #planTrip)
    this.farmWork = []; // farming: { work, farm, unit }
    this.groundFire = new Map(); // unit shooting at the ground now -> { t, x, y, range, next, tree }
    this.groundShots = new Map(); // unit -> [{ t, x, y }]: every attack ground order it got, for the shots
    this.inFlight = []; // stones, bolts and boulders of siege in the air (#loose)
    if (!dry) fixShiftedIds(data.timeline);
    this.nav = dry ? null : this.#navGrids();
    this.openGates = new Map(); // side -> its grid (see #landOf)
    this.unsettled = []; // buildings that may still go up or fall (see #updateObstacles)
    // What the orders say about deaths, exactly: see #deathEvidence.
    this.evidence = dry ? null : Replay.#deathEvidence(data.timeline);
    if (this.evidence && !deathEvidence) this.evidence.fell = new Map();
    // Who commands each ID, over the whole match.
    this.ownerOfId = new Map();
    for (const e of data.timeline) for (const id of e.object_ids ?? []) if (!this.ownerOfId.has(id)) this.ownerOfId.set(id, e.player);
    this.conversions = dry ? [] : this.#conversions(data.timeline);
    // Each player's losses as the game counted them (losses.js), if the replay has them.
    this.ledgers = new Map();
    if (!dry && gameData?.units && data.object_totals?.length) {
      const intervals = new Map(this.players.map((p) => [p.number, lossIntervals(data.object_totals, p.number)]));
      const lastOwner = new Map([...this.ownerOfId, ...this.conversions.map((c) => [c.id, c.player])]);
      placeDeaths(this.evidence.fell, (id) => lastOwner.get(id), (player) => intervals.get(player));
      for (const [player, list] of intervals) if (list.length) this.ledgers.set(player, new LossLedger(list));
    }
    this.#loadInitialObjects();
    this.#updateObstacles(0);
    // A dry run only trains: when each unit comes out, to match it with its ID.
    if (dry) this.plannedIds = new Map();
    else {
      const run = new Replay(data, { gameData, dry: true });
      this.plannedIds = Replay.#planIds(run, births(data));
      this.createdIn = run.createdIn; // unknown ID -> [from, to] it was created in
      this.plannedKeys = new Map([...this.plannedIds].map(([id, key]) => [key, id]));
      this.idWants = run.idWants; // what all of an unknown ID's orders say it is
      this.idAfloat = run.idAfloat; // and whether it is a ship
      // IDs that turn out to be buildings (a castle given an order before its
      // ID is known): never units.
      this.laterBuildings = new Set(run.buildingById.keys());
    }
  }

  // Plays the orders, then settles what only the whole match tells. Stops after
  // each step, with the game time it got to.
  *#simulate() {
    yield* this.#processTimeline();
    if (this.dry) return;
    this.#applyUpgrades();
    this.#settleWalls();
    this.#settleAgeUps();
    this.#estimateFalls();
    yield this.duration;
    this.#estimateRazed();
    this.#clearBuiltOver();
    this.#fillWallGaps();
    this.#applyResigns();
    yield this.duration;
    this.#enforcePopulationLimit();
    yield this.duration;
    this.#carryRelics();
    this.#endFallenWork();
    this.#dropUnaffordable();
    this.#razeMissing();
    this.#settleRelics(this.#endFallenWork());
    // Whoever was still inside a building that fell is out.
    for (const b of this.buildings) for (const h of b.inside ?? []) h.t1 = Math.max(h.t0, Math.min(h.t1, b.removedAt));
    this.#sinkPassengers();
    this.#clearGround();
  }

  // No fish from a trap that is gone, nor food from a farm: its farmer stands
  // idle, as in the game. True if some work got shorter.
  #endFallenWork() {
    let changed = false;
    const end = (work, at) => {
      const t1 = Math.max(work.t0, Math.min(work.t1, at));
      if (t1 === work.t1) return;
      work.t1 = t1;
      changed = true;
    };
    for (const { work, trap } of this.trapWork) end(work, trap.removedAt);
    for (const { work, farm } of this.farmWork) end(work, farm.removedAt);
    return changed;
  }

  objectName(typeId) {
    // Upgraded units (Cavalier) are in no command, so not in the legend: the game data names them.
    return this.legend.objects?.[typeId]?.name ?? this.game?.names?.[typeId] ?? `#${typeId}`;
  }

  objectCategory(typeId) {
    return this.legend.objects?.[typeId]?.category ?? 'decoration';
  }

  // The map for walking: woods where something grows (with the game's data, which
  // says what does), and cliffs.
  #navGrids() {
    const { map, initial_objects: objects } = this.data;
    const solid = this.game?.solid;
    const grown = solid && map?.size ? new Set() : null;
    if (grown) for (const o of objects) if (solid[o.type_id]) grown.add(Math.floor(o.y) * map.size + Math.floor(o.x));
    const nav = NavGrid.fromMap(map, this.legend.terrain, grown?.size ? (i) => grown.has(i) : undefined);
    if (!nav || !solid) return nav;
    for (const o of objects) {
      const size = /^Cliff/.test(this.objectName(o.type_id)) ? solid[o.type_id] : null;
      if (!size) continue;
      const [w, h] = map.turned ? [size[1], size[0]] : size;
      nav.land.put(nav.land.tiles(o.x, o.y, w / 2, h / 2), 1);
    }
    return nav;
  }

  // The land as a player's side can walk it: its own gates open. Nature's animals
  // get the map's.
  #landOf(player) {
    if (player <= 0) return this.nav.land;
    const side = this.#side(player);
    let grid = this.openGates.get(side);
    if (!grid) {
      this.openGates.set(side, (grid = this.nav.land.fork()));
      // Its gates already standing are closed on the map's grid (locked ones stay closed).
      for (const b of this.unsettled) if (b.solid && !b.lockedSolid && b.player > 0 && this.#side(b.player) === side && this.#isGate(b)) grid.put(b.solid, -1);
    }
    return grid;
  }

  #isGate(b) {
    return /Gate/.test(this.objectName(b.typeId));
  }

  /** A gate its player locked by t: closed to its own side too. */
  gateLocked(b, t) {
    let locked = false;
    for (const at of b.locks ?? []) {
      if (at > t) break;
      locked = !locked;
    }
    return locked;
  }

  /** Whether a gate is open in this state (stateAt): someone of its side is at it, and it isn't locked. */
  gateOpen(b, state) {
    if (this.gateLocked(b, state.t)) return false;
    const near = b.size / 2 + GATE_REACH;
    return state.units.some((s) => s.unit.player > 0 && s.fading == null && Math.abs(s.x - b.x) <= near && Math.abs(s.y - b.y) <= near
      && Math.hypot(s.x - b.x, s.y - b.y) <= near && !this.#enemies(b.player, s.unit.player));
  }

  // The tiles a building keeps others out of at `now`, or null. Foundations don't
  // until work on them starts. A finished town center can be walked under, except
  // for a quarter of it (the game's data: its other parts don't obstruct).
  #solidTiles(b, now) {
    const grid = this.nav.land;
    if (b.startT > now || b.removedAt <= now || WALKED_OVER.test(this.objectName(b.typeId))) return null;
    if (b.typeId === TOWN_CENTER || (b.typeId === TC_FOUNDATION && b.startT + b.buildTime <= now)) {
      return grid.tiles(b.x + (this.data.map.turned ? -1 : 1), b.y - 1, 1, 1);
    }
    const { reachX, reachY } = this.#footprint(b);
    // A diagonal gate: its middle, without the posts (which diagonal isn't known here).
    const middle = reachX > 1 && reachY > 1 && this.#isGate(b);
    return grid.tiles(b.x, b.y, middle ? 1 : reachX, middle ? 1 : reachY);
  }

  // Buildings that went up or fell since the last time, on every side's grid.
  // Whoever was standing where one goes up steps aside, like in the game.
  #updateObstacles(now) {
    if (!this.nav || now % OBSTACLE_STEP_MS) return;
    let rising = null;
    let gone = false;
    for (const b of this.unsettled) {
      if (!this.#settleObstacle(b, now)) continue;
      gone ||= b.solidStage === 3;
      if (b.solid && now > 0) for (const i of b.solid) (rising ??= new Set()).add(i);
    }
    if (gone) this.unsettled = this.unsettled.filter((b) => b.solidStage !== 3);
    if (!rising) return;
    const n = this.nav.land.size;
    for (const u of this.#aliveAt(now)) {
      if (!u.nav || u.nav === this.nav.water || (u.hidden.length && u.hiddenAt(now))) continue;
      const at = u.positionAt(now);
      if (at.moving || !rising.has(Math.floor(at.y) * n + Math.floor(at.x)) || u.nav.isOpen(at.x, at.y)) continue;
      const to = u.nav.stepOut(at.x, at.y);
      u.moveTo(now, to.x, to.y, true);
    }
  }

  // A building's tiles on every side's grid as they are at `now`: false if
  // nothing changed since the last time.
  #settleObstacle(b, now) {
    const was = b.solid;
    // Same stage as before: nothing to do. 4: a locked gate.
    const stage = b.removedAt <= now ? 3 : b.startT > now ? 0 : b.typeId === TC_FOUNDATION && b.startT + b.buildTime <= now ? 2
      : b.locks && this.gateLocked(b, now) ? 4 : 1;
    if (stage === b.solidStage) return false;
    b.solidStage = stage;
    b.solid = this.#solidTiles(b, now);
    const gate = this.#isGate(b);
    const own = this.#side(b.player);
    const change = (grid) => {
      if (was) grid.put(was, -1);
      if (b.solid) grid.put(b.solid, 1);
    };
    change(this.nav.land);
    change(this.nav.water); // docks
    const wasLocked = b.lockedSolid;
    b.lockedSolid = gate && stage === 4 ? b.solid : null;
    for (const [side, grid] of this.openGates) {
      if (!gate || side !== own || b.player <= 0) change(grid);
      else {
        // Its own side walks through it, unless it is locked.
        if (wasLocked) grid.put(wasLocked, -1);
        if (b.lockedSolid) grid.put(b.lockedSolid, 1);
      }
    }
    return true;
  }

  #anchor(id, t) {
    if (id == null) return;
    const a = this.idAnchors;
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (a[mid].id < id) lo = mid + 1;
      else hi = mid;
    }
    a.splice(lo, 0, { id, t });
  }

  // Time window in which an unknown ID was created, from its known neighbours.
  #idWindow(id) {
    let from = 0;
    let to = Infinity;
    for (const a of this.idAnchors) {
      if (a.id < id) from = Math.max(from, a.t);
      else if (a.id > id) {
        to = a.t;
        break;
      }
    }
    return [from, Math.max(from, to)];
  }

  // Gates a map starts with (Arena, fortresses) are in the header as the game
  // keeps them: a middle piece ("Gate (up.)", "Gate (down.)"...) and two side
  // posts ("Gate"), each its own object. A gate a player builds is one object
  // whose sprite already has the posts: the middle piece is drawn as the built
  // gate along the same axis, and the posts are left out.
  #mapGates() {
    const name = (o) => this.objectName(o.type_id);
    const middles = this.data.initial_objects.filter((o) => /^Gate \(.+\)$/.test(name(o)));
    const posts = new Set();
    const drawAs = new Map();
    for (const m of middles) {
      const mine = this.data.initial_objects.filter((o) => o !== m && o.player === m.player && name(o) === 'Gate'
        && Math.hypot(o.x - m.x, o.y - m.y) <= 2);
      for (const o of mine) posts.add(o);
      const alongX = mine.length ? Math.abs(mine[0].x - m.x) > Math.abs(mine[0].y - m.y) : m.y % 1 !== 0;
      drawAs.set(m, alongX ? GATE_ALONG_X : GATE_ALONG_Y);
    }
    return { posts, drawAs };
  }

  #loadInitialObjects() {
    // All at time 0: sorted once rather than inserted one by one.
    this.idAnchors = this.data.initial_objects.map((o) => ({ id: o.id, t: 0 })).sort((a, b) => a.id - b.id);
    const gates = this.#mapGates();
    for (const o of this.data.initial_objects) {
      if (HIDDEN_OBJECT_TYPES.has(o.type_id) || gates.posts.has(o)) continue;
      // The parser has fish as decoration.
      const category = FISH_FOOD[o.type_id] ? 'fish' : this.objectCategory(o.type_id);
      if (category === 'unit' || category === 'animal') {
        const unit = this.#addUnit(new Unit({ id: o.id, player: o.player, typeId: o.type_id, x: o.x, y: o.y }));
        unit.variant = o.variant; // where it faces, of 16
        unit.amount = o.amount;
        if (category === 'animal' && HERDABLE.test(this.objectName(o.type_id))) this.herdables.add(unit);
        unit.bird = o.player === 0 && BIRD_TYPES.has(o.type_id);
      } else if (category === 'building') {
        const look = gates.drawAs.get(o);
        const b = this.#addBuilding({ id: o.id, player: o.player, typeId: o.type_id, x: o.x, y: o.y, t: 0, buildTime: 0 });
        if (o.type_id === HOUSE) b.variant = o.variant;
        if (look) {
          b.drawAs = look;
          b.size = this.game?.buildings?.[look]?.size || b.size;
        }
      } else if (category === 'decoration') {
        this.decorations.push(o);
      } else {
        const amount = o.amount ?? this.game?.gaia?.[o.type_id] ?? FISH_FOOD[o.type_id] ?? RESOURCE_AMOUNTS[category] ?? Infinity;
        const r = { ...o, category, remaining: amount, cutAt: Infinity, depletedAt: Infinity, stumpUntil: 0 };
        if (MINES.has(category)) {
          r.amount = amount;
          r.left = []; // [t, amount left, ...] while it is mined (resourceLeftAt)
        }
        this.resources.push(r);
        this.resourceById.set(o.id, r);
        const key = cellKey(Math.floor(o.x / GRID_CELL), Math.floor(o.y / GRID_CELL));
        if (!this.resourceGrid.has(key)) this.resourceGrid.set(key, []);
        this.resourceGrid.get(key).push(r);
      }
    }
  }

  #addUnit(unit) {
    unit.speed = this.game?.units?.[unit.typeId]?.speed ?? (this.game?.animals?.[unit.typeId]?.speed || undefined) ?? SPEEDS[this.objectName(unit.typeId)] ?? DEFAULT_SPEED;
    // Units and animals walk on land, ships sail on water. Nature's that start on
    // water go straight wherever they are clicked.
    if (this.nav) {
      if (this.isShip(unit.typeId)) unit.nav = this.nav.water;
      else if (unit.player > 0 || this.nav.land.costAt(unit.path[0].x0, unit.path[0].y0) > 0) unit.nav = this.#landOf(unit.player);
    }
    unit.path[0].speed = unit.speed;
    if (unit.player > 0 && this.game?.units) {
      unit.speedAt = (t) => (this.attributeAt(unit.player, unit.typeAt(t), 'speed', t) ?? unit.speed) + RAM_CREW_SPEED * this.#ramCrew(unit, t);
    }
    this.units.push(unit);
    this.newUnits.push(unit);
    if (unit.id != null) {
      this.unitById.set(unit.id, unit);
      this.#applyDeath(unit);
    }
    return unit;
  }

  /** Whether a unit type sails. */
  isShip(typeId) {
    if (typeId == null) return false;
    this.ships ??= new Map();
    if (!this.ships.has(typeId)) {
      const cls = this.game?.units?.[typeId]?.class;
      this.ships.set(typeId, cls != null ? SHIP_CLASSES.has(cls) : SHIP_NAME.test(this.objectName(typeId)));
    }
    return this.ships.get(typeId);
  }

  /**
   * What the orders say about each ID, before simulating (exact, from the
   * replay alone):
   * - seen: the last time it was alive (named in an order, its own player's
   *   or an enemy's on it);
   * - fell: when a soldier died, for one left out of its group: a player
   *   orders the same group again (most of it, within DROP_WINDOW_MS) and it
   *   is missing, and it never shows up again. The game only selects living
   *   units, so it died between the two orders: halfway, or DROP_LATEST_MS
   *   before the second in a long window (the fight can take it earlier).
   */
  static #deathEvidence(timeline) {
    const seen = new Map();
    for (const e of timeline) {
      for (const id of e.object_ids ?? []) seen.set(id, e.t);
      if (e.target_id != null && e.target_id >= 0) seen.set(e.target_id, Math.max(seen.get(e.target_id) ?? 0, e.t));
    }
    const fell = new Map();
    const recent = new Map(); // player -> its last orders to 3 or more units: { t, ids }
    for (const e of timeline) {
      if (!GROUP_ORDERS.has(e.type)) continue;
      const ids = e.object_ids ?? [];
      if (ids.length < 3) continue;
      const now = new Set(ids);
      const list = (recent.get(e.player) ?? []).filter((p) => e.t - p.t <= DROP_WINDOW_MS);
      for (const p of list) {
        const kept = ids.filter((id) => p.ids.has(id)).length;
        if (kept < 3 || kept < ids.length * GROUP_KEPT) continue;
        for (const id of p.ids) {
          if (now.has(id) || fell.has(id) || (seen.get(id) ?? 0) > p.t) continue;
          const t = Math.round(Math.max((p.t + e.t) / 2, e.t - DROP_LATEST_MS));
          fell.set(id, { from: p.t, to: e.t, t });
        }
      }
      list.push({ t: e.t, ids: now });
      recent.set(e.player, list);
    }
    return { seen, fell };
  }

  // Units a monk took over: an ID ordered by one player and later by an enemy of
  // theirs. When: shortly after the new owner sent someone onto it, or else by
  // its first order for them. [{ t, id, player }], chronological.
  #conversions(timeline) {
    const last = new Map(); // id -> { player, t } of its last order
    for (const o of this.data.initial_objects) if (o.player > 0) last.set(o.id, { player: o.player, t: 0 });
    const clicked = new Map(); // `${player}:${id}` -> when that player last sent someone onto it
    const out = [];
    for (const e of timeline) {
      if (e.type === 'ORDER' && e.target_id >= 0) clicked.set(`${e.player}:${e.target_id}`, e.t);
      if (!UNIT_COMMANDS.has(e.type) && !MILITARY_ORDERS.has(e.type) && e.type !== 'STOP') continue;
      for (const id of e.object_ids ?? []) {
        if (id >= NO_ID) continue;
        const known = last.get(id);
        if (known && known.player !== e.player && this.#enemies(known.player, e.player)) {
          const sent = clicked.get(`${e.player}:${id}`);
          out.push({ t: sent > known.t ? Math.min(e.t, sent + CONVERT_MS) : e.t, id, player: e.player });
        }
        last.set(id, { player: e.player, t: e.t });
      }
    }
    return out.sort((a, b) => a.t - b.t);
  }

  // Goes on under its new player, from where it stood.
  #convert({ t, id, player }) {
    const old = this.unitById.get(id);
    if (!old || old.player === player || old.removedAt <= t || old.spawnT > t || this.objectCategory(old.typeId) === 'animal') return;
    const { x, y } = old.positionAt(t);
    if (old.fell) {
      // The death its orders show is its new player's.
      const scheduled = this.#ledgerOf(old)?.scheduled;
      const set = scheduled?.indexOf(old.removedAt) ?? -1;
      if (set >= 0) scheduled.splice(set, 1);
      old.fell = false;
      old.fellExact = undefined;
    }
    old.removedAt = t;
    old.converted = true;
    old.hitBy = undefined; // nobody's kill
    this.gatherers.delete(old);
    const unit = this.#addUnit(new Unit({ id, player, typeId: old.typeAt(t), x, y, t, approx: old.approx }));
    unit.was = old;
    unit.hp = old.hp;
    if (old.damage?.length) {
      unit.damage = [t, old.damage.at(-1)];
      this.wounded.add(unit);
    }
  }

  // Herdables found or taken up to `t`, a check every HERD_CHECK_MS: a Gaia one
  // goes to the player with a unit nearest within its sight; a player's one goes
  // to another player who has a unit that close while its owner has none. Units
  // inside buildings and the herdables themselves find nothing.
  #herds(t) {
    for (let s = this.herdCheckT + HERD_CHECK_MS; s <= t; s += HERD_CHECK_MS) {
      this.herdCheckT = s;
      const herds = [...this.herdables].filter((h) => h.spawnT <= s && h.removedAt > s && !(h.killedAt <= s));
      if (!herds.length) continue;
      const grid = new Map();
      for (const u of this.units) {
        if (u.player <= 0 || u.spawnT > s || u.removedAt <= s || this.herdables.has(u) || u.hiddenAt(s)) continue;
        const { x, y } = u.positionAt(s);
        const key = cellKey(Math.floor(x / HERD_CELL), Math.floor(y / HERD_CELL));
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push({ player: u.player, x, y });
      }
      if (!grid.size) continue;
      for (const h of herds) {
        const { x, y } = h.positionAt(s);
        const cx = Math.floor(x / HERD_CELL);
        const cy = Math.floor(y / HERD_CELL);
        let owner = false;
        let best = null;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            for (const o of grid.get(cellKey(cx + dx, cy + dy)) ?? []) {
              const d = Math.hypot(o.x - x, o.y - y);
              if (d > HERD_SIGHT) continue;
              if (o.player === h.player) owner = true;
              else if (!best || d < best.d) best = { d, player: o.player };
            }
          }
        }
        if (best && !owner) this.#herd(h, best.player, s);
      }
    }
  }

  // A herdable going to a new owner: it goes on as another Unit with the same ID, from where it stood (like #convert).
  #herd(old, player, t) {
    const { x, y } = old.positionAt(t);
    old.removedAt = t;
    old.converted = true;
    const unit = this.#addUnit(new Unit({ id: old.id, player, typeId: old.typeAt(t) ?? old.typeId, x, y, t, approx: old.approx }));
    unit.was = old;
    unit.variant = old.variant;
    unit.amount = old.amount;
    this.herdables.add(unit);
  }

  // The unit with this ID at t: another one before it was converted.
  #unitAt(id, t) {
    let unit = this.unitById.get(id);
    while (unit?.was && t < unit.spawnT) unit = unit.was;
    return unit;
  }

  // A soldier the orders show died (see #deathEvidence) is gone from then on,
  // already while simulating: it no longer fights, sees or takes room.
  #applyDeath(unit) {
    const f = this.evidence?.fell.get(unit.id);
    if (!f || unit.removedAt <= f.t || (this.#kindOf(unit) !== 'military' && !this.isShip(unit.typeId))) return;
    unit.removedAt = Math.max(f.t, unit.spawnT);
    unit.fell = true;
    unit.fellExact = f; // its death is known to within this window
    this.#ledgerOf(unit)?.scheduled.push(unit.removedAt);
  }

  // The count of losses this unit's death is part of, if the replay has them.
  // Ships sink without leaving a body, so the game's count doesn't have them.
  #ledgerOf(unit) {
    return this.#combatType(unit.typeId).ship ? null : this.ledgers.get(unit.player);
  }

  // The last time the orders show this unit or building standing (-Infinity if
  // never named). A finished town center goes by a second ID (doneId).
  #seenAt(unit) {
    const id = unit.id ?? this.plannedKeys?.get(unit.key); // not named yet, but it will be
    const seen = (x) => (x == null ? -Infinity : this.evidence?.seen.get(x) ?? -Infinity);
    return Math.max(seen(id), seen(unit.doneId));
  }

  #buildSeconds(typeId) {
    return this.game?.buildings?.[typeId]?.buildTime ?? BUILD_TIMES[this.objectName(typeId)] ?? DEFAULT_BUILD_TIME;
  }

  #addBuilding({ id = null, player, typeId, x, y, t, buildTime }) {
    const name = this.objectName(typeId);
    const known = this.game?.buildings?.[typeId];
    const b = {
      id, player, typeId, x, y, t,
      size: known?.size || FOOTPRINTS[name] || DEFAULT_FOOTPRINT,
      buildTime: buildTime ?? this.#buildSeconds(typeId) * 1000,
      // Placed at t (a foundation); construction starts at startT. Only walls
      // differ: their pieces go up one after another (see #wall).
      startT: t,
      queueEnd: 0,
      removedAt: Infinity, // deleted by its owner: leaves rubble
      ruinUntil: 0, // until when (#clearGround)
      locks: null, // gates: times its player locked or unlocked it (GATE), chronological
      lockedSolid: null, // gates: the tiles it closes to its own side while locked (#updateObstacles)
    };
    this.buildings.push(b);
    if (this.nav) this.unsettled.push(b);
    if (id != null) this.buildingById.set(id, b);
    return b;
  }

  // Units trained during the game have IDs the header never mentions. The first
  // time a player commands an unknown ID, bind it to the oldest unit that player
  // trained and that is still unbound; if there is none, spawn it at their start.
  // `want` ('villager' or 'military', from the kind of order) picks among them
  // first, so an army sent to attack does not take over the newest villagers.
  // `among`: units it has to be one of, if any of them is still unbound.
  #resolveUnit(id, player, t, want = null, among = []) {
    const known = this.unitById.get(id);
    if (known) return known;
    if (this.buildingById.has(id) || this.laterBuildings?.has(id)) return null;
    want = this.idWants?.get(id) ?? want;
    const free = among.filter((u) => u.id == null && u.player === player && u.removedAt > t);
    const planned = this.trainedByKey.get(this.plannedIds.get(id));
    if (planned && planned.id == null && planned.player === player && (!free.length || free.includes(planned))) return this.#bind(planned, id, t);
    // Prefer the unit trained when this ID was created (IDs grow in creation
    // order), then one already out of its building, then the kind the order wants.
    const [from, to] = this.#idWindow(id);
    const gap = (u) => (u.spawnT < from ? from - u.spawnT : u.spawnT > to ? u.spawnT - to : 0);
    const kindMiss = (u) => (want && !this.#isKind(u, want) ? 1 : 0);
    // A ship is never what builds or chops, nor a soldier what sails.
    const afloat = this.idAfloat?.get(id) ?? (want === 'villager' ? false : null);
    const fits = (u) => u.id == null && u.player === player && u.removedAt > t && (afloat == null || this.isShip(u.typeId) === afloat);
    const unbound = (free.length ? free : this.units.filter(fits))
      .sort((a, b) => kindMiss(a) - kindMiss(b) || Math.round((gap(a) - gap(b)) / 5000)
        || (a.spawnT > t) - (b.spawnT > t) || a.spawnT - b.spawnT);
    if (unbound[0]) return this.#bind(unbound[0], id, t);
    const start = this.playerByNumber.get(player)?.start ?? { x: 0, y: 0 };
    if (afloat) {
      const dock = this.buildings.find((b) => b.player === player && b.t <= t && b.removedAt > t && DOCK.test(this.objectName(b.typeId))) ?? start;
      const typeId = want === 'military' ? GALLEY : FISHING_SHIP;
      return this.#launch(this.#addUnit(new Unit({ id, player, typeId, x: dock.x, y: dock.y, t, approx: true })));
    }
    return this.#addUnit(new Unit({ id, player, typeId: null, x: start.x + 2, y: start.y + 2, t, approx: true }));
  }

  // A new ship starts on the water by its dock, and what a building by the coast
  // trains, on land.
  #launch(unit) {
    const at = unit.path[0];
    if (unit.nav && !unit.nav.costAt(at.x0, at.y0)) {
      const { x, y } = unit.nav.stepOut(at.x0, at.y0);
      unit.path[0] = { ...at, x0: x, y0: y, x1: x, y1: y };
    }
    return unit;
  }

  #bind(unit, id, t) {
    unit.id = id;
    unit.boundAt = t; // its first order: it was out by then
    unit.lastOrderT = t; // this is its player's order: it no longer walks to the gather point
    this.#anchor(id, Math.min(unit.spawnT, t));
    if (unit.spawnT > t) {
      unit.spawnT = t;
      unit.path[0].t0 = t;
    }
    this.unitById.set(id, unit);
    this.#applyDeath(unit);
    return unit;
  }

  /**
   * IDs are handed out in creation order, so a player's unknown IDs sorted by
   * number are their trained units in the order they came out. Matches the two
   * lists keeping that order (most pairs; a unit may never be commanded, and an
   * ID can't be a unit that came out well after its first command, nor a
   * villager if the order was an attack). Returns id -> trained unit key.
   */
  static #planIds(dry, births) {
    const seen = new Map(); // unknown id -> { t, player, want }
    const groups = []; // object_ids of plain moves to 3 or more units
    // Who commands each ID: an order on an ID an enemy commands is an attack,
    // even before the target is known as a unit.
    const owner = new Map();
    for (const e of dry.data.timeline) {
      for (const id of e.object_ids ?? []) if (!owner.has(id)) owner.set(id, e.player);
    }
    const attacks = (e) => e.type === 'ORDER' && owner.has(e.target_id) && dry.#enemies(e.player, owner.get(e.target_id));
    const trebuchets = new Set();
    // Who shoots at the ground is never a villager, and a click of theirs on a
    // tree is to bring it down, not to chop it; nor are those sent with them.
    const shooters = new Set();
    const shooting = selectionTracker(); // an order with no IDs is for the units selected before
    for (const e of dry.data.timeline) {
      const ids = shooting(e);
      if (e.type === 'ATTACK_GROUND') for (const id of ids) shooters.add(id);
    }
    const clearing = (e) => e.type === 'ORDER' && shooters.size > 0 && dry.resourceById.get(e.target_id)?.category === 'tree'
      && e.object_ids?.length > 0 && e.object_ids.filter((id) => shooters.has(id)).length * 2 >= e.object_ids.length;
    // Where each ID's orders are (but attacks on land: ships shoot at it too): on tiles only ships can be on, or only land units.
    const { map } = dry.data;
    const sides = map?.terrain?.length ? tileSides(map, dry.legend.terrain) : null;
    const clicks = new Map(); // id -> [on land, on water]
    if (sides?.includes(1)) {
      const selected = selectionTracker();
      for (const e of dry.data.timeline) {
        const ids = selected(e);
        if (!UNIT_COMMANDS.has(e.type) || !(e.x >= 0) || !(e.y >= 0)) continue;
        const side = sides[Math.floor(e.y) * map.size + Math.floor(e.x)];
        if (!side || (side < 0 && attacks(e))) continue;
        for (const id of ids) {
          if (!clicks.has(id)) clicks.set(id, [0, 0]);
          clicks.get(id)[side > 0 ? 1 : 0]++;
        }
      }
    }
    const afloat = (id) => {
      const [land, water] = clicks.get(id) ?? [0, 0];
      return water > land * SIDE_SHARE ? true : land > water * SIDE_SHARE ? false : null;
    };
    for (const e of dry.data.timeline) {
      const pack = e.type === 'SPECIAL' && TREBUCHET_ORDERS.has(specialOrder(e));
      if (pack) for (const id of e.object_ids ?? []) trebuchets.add(id);
      if (!pack && !UNIT_COMMANDS.has(e.type) && !MILITARY_ORDERS.has(e.type) && !(e.type === 'UNGARRISON' && e.x >= 0)) continue;
      // Over all its orders: one villager order (gather, build) makes it a
      // villager, one to trade a trade cart; otherwise attacks, attack-moves,
      // patrols and stances make it a soldier. Its first order alone is often
      // a plain move, which says nothing.
      const want = pack || e.type === 'ATTACK_GROUND' || clearing(e) ? 'military' : dry.#orderWants(e) ?? (MILITARY_ORDERS.has(e.type) || attacks(e) ? 'military' : null);
      for (const id of e.object_ids ?? []) {
        if (dry.unitById.has(id) || dry.buildingById.has(id)) continue;
        const known = seen.get(id);
        if (!known) seen.set(id, { id, t: e.t, player: e.player, want });
        else if (want && (!known.want || known.want === 'military' || want === 'monk')) known.want = want; // a relic says it all
      }
      if (!want && (e.object_ids?.length ?? 0) >= 3) groups.push(e.object_ids);
    }
    // Weaker: moved along with soldiers (a group of 3 or more, most of the
    // members that say what they are soldiers) makes it a soldier, if nothing else says.
    const kindOfId = (id) => seen.get(id)?.want ?? (dry.unitById.has(id) ? dry.#kindOf(dry.unitById.get(id)) : null);
    for (const ids of groups) {
      const kinds = ids.map(kindOfId).filter(Boolean);
      if (kinds.length < 2 || kinds.filter((k) => k === 'military').length < kinds.length * ARMY_SHARE) continue;
      for (const id of ids) {
        const x = seen.get(id);
        if (x && !x.want) x.inArmy = true;
      }
    }
    for (const x of seen.values()) {
      if (x.inArmy || (!x.want && shooters.has(x.id))) x.want = 'military';
      x.afloat = afloat(x.id);
      if (x.want === 'fishing' || x.want === 'transport') x.afloat = true;
      // Villagers are sent to the water only to build a dock or fish from the shore.
      else if (x.want === 'villager') x.afloat = false;
    }
    dry.idAfloat = new Map([...seen.values()].filter((x) => x.afloat != null).map((x) => [x.id, x.afloat]));
    // When each ID was created, roughly: no later than the first order to any
    // higher ID (of any player), and new units usually get an order soon.
    dry.idWants = new Map([...seen.values()].filter((x) => x.want).map((x) => [x.id, x.want]));
    // The births the game counted (births.js) narrow that down from both sides.
    const all = [...seen.values()].sort((a, b) => b.id - a.id);
    dry.createdIn = new Map();
    const queued = new Set(dry.data.timeline.filter((e) => e.type === 'DE_QUEUE').map((e) => `${e.player}:${e.unit_id}`));
    let soonest = Infinity;
    let k = births.length - 1;
    for (const x of all) {
      for (; k >= 0 && births[k].id >= x.id; k--) soonest = Math.min(soonest, births[k].to);
      x.created = soonest = Math.min(soonest, x.t);
    }
    let earliest = 0;
    k = 0;
    for (let i = all.length - 1; i >= 0; i--) {
      const x = all[i];
      for (; k < births.length && births[k].id <= x.id; k++) earliest = Math.max(earliest, births[k].from);
      dry.createdIn.set(x.id, [Math.min(earliest, x.created), x.created]);
      const born = births[k - 1];
      if (born?.id === x.id && queued.has(`${x.player}:${born.type}`)) x.type = born.type;
    }

    const plan = new Map();
    for (const p of dry.players) {
      const ids = all.filter((x) => x.player === p.number).reverse();
      const units = dry.units.filter((u) => u.key && u.player === p.number).sort((a, b) => a.spawnT - b.spawnT);
      const n = ids.length;
      const m = units.length;
      if (!n || !m) continue;
      // A pair is worth 1 to 2: as many pairs as possible, then the ones whose
      // creation time agrees with the unit's training end.
      const gain = (i, j) => {
        const id = ids[i];
        const u = units[j];
        if (u.spawnT > id.t + BIND_SLACK_MS) return 0;
        if (id.want && !dry.#isKind(u, id.want)) return 0;
        if (id.afloat != null && dry.isShip(u.typeId) !== id.afloat) return 0;
        if (id.type != null && u.queuedType !== id.type) return 0;
        if (trebuchets.has(id.id) && !TREBUCHET.test(dry.objectName(u.typeId))) return 0;
        const [from, to] = dry.createdIn.get(id.id);
        const off = Math.max(0, from - u.spawnT, u.spawnT - to) + CREATED_LATE * Math.abs(id.created - u.spawnT);
        return 2 - Math.min(off, BIND_DRIFT_MS) / BIND_DRIFT_MS;
      };
      // Keep two score rows; backtracking only needs which transition won each cell.
      const w = m + 1;
      const step = new Uint8Array(n * m);
      let above = new Float32Array(w);
      let row = new Float32Array(w);
      for (let i = 0; i < n; i++) {
        for (let j = 1; j <= m; j++) {
          const up = above[j];
          const left = row[j - 1];
          const g = gain(i, j - 1);
          const paired = g > 0 ? Math.fround(above[j - 1] + g) : -Infinity;
          const cell = i * m + j - 1;
          // Keep the previous tie-break order after rounding to Float32: pair, up, left.
          if (paired >= up && paired >= left) {
            row[j] = paired;
            step[cell] = 2;
          } else if (up >= left) {
            row[j] = up;
            step[cell] = 1;
          } else {
            row[j] = left;
          }
        }
        [above, row] = [row, above];
      }
      for (let i = n, j = m; i > 0 && j > 0;) {
        const move = step[(i - 1) * m + j - 1];
        if (move === 2) {
          plan.set(ids[i - 1].id, units[j - 1].key);
          i--;
          j--;
        } else if (move === 1) i--;
        else j--;
      }
    }
    return plan;
  }

  *#processTimeline() {
    const selected = selectionTracker();
    const opened = this.dry || !this.game ? null : this.#openedWood();
    for (const [index, e] of this.data.timeline.entries()) {
      yield e.t;
      while (this.conversions[0]?.t <= e.t) {
        this.#advanceGathering(this.conversions[0].t);
        this.#convert(this.conversions.shift());
      }
      if (!this.dry) this.#herds(e.t);
      if (!this.dry) this.#advanceGathering(e.t);
      if (opened?.has(e) && this.#treesFall(e.t)) this.#fellAround(e.x, e.y, OPENED_RADIUS, e.t);
      let ids = selected(e);
      // A player ordering a herdable, or sending someone onto it, shows it is
      // theirs by then (maybe found where the engine can't tell).
      if (!this.dry && e.player > 0) {
        for (const id of e.type === 'ORDER' && e.target_id >= 0 ? [...ids, e.target_id] : ids) {
          const u = this.unitById.get(id);
          if (u && u.player !== e.player && this.herdables.has(u) && u.spawnT <= e.t && u.removedAt > e.t && !(u.killedAt <= e.t)) {
            this.#herd(u, e.player, e.t);
          }
        }
      }
      if (specialOrder(e) === DEQUEUE_ORDER) {
        for (const id of ids) {
          const b = this.buildingById.get(id);
          if (!b || b.player !== e.player) continue;
          // With Shift, several of the same; once it empties the queue, what came out before stays.
          const waiting = () => !!b.queue?.some((q) => q.t1 > e.t);
          const stuck = !waiting();
          const kind = this.#dequeue(b, e.slot_id ?? 0, e.t);
          for (let i = 1; kind && e.order_id & SPECIAL_SHIFT && i < SHIFT_AMOUNT && (stuck || waiting()); i++) {
            if (!this.#dequeue(b, e.slot_id ?? 0, e.t, kind)) break;
          }
        }
        continue;
      }
      if (this.dry) {
        if (e.type === 'DE_QUEUE') this.#queue(e, ids, index);
        else if (e.type === 'BUILD') this.#build(e, this.#samePlace(e));
        else if (e.type === 'WALL') this.#wall(e, ids);
        else if (e.type === 'RESEARCH') this.#occupy(e, ids);
        continue;
      }

      // Shift-queued foundations: the group shares them out, one villager each
      // (the first gets everyone, each later one takes the next villager); with
      // more foundations than villagers, they take the rest in turn, each after
      // the one before (#holdQueued). The same spot clicked again places nothing new.
      let builders = ids;
      let samePlace = null;
      let laterBuilder = null;
      if (e.type === 'BUILD') {
        samePlace = this.#samePlace(e);
        const k = this.#queuedBuild(e, ids, samePlace);
        if (k > 0) builders = k < ids.length ? [ids[k]] : [];
        if (samePlace && k !== 0) builders = [];
        else if (k >= ids.length && ids.length) laterBuilder = ids[k % ids.length];
      }
      ids = builders;
      // Shift orders for units still building or tearing a building down: done after it.
      if (e.queued && (e.type === 'MOVE' || e.type === 'ORDER')) ids = this.#holdQueued(e, ids);

      if (specialOrder(e) === GARRISON_ORDER) {
        if (e.queued) ids = this.#holdQueued(e, ids);
        const building = this.buildingById.get(e.target_id);
        if (building && building.player === e.player) {
          this.#garrison(ids.map((id) => this.unitById.get(id)), building, e.t);
          continue;
        }
        // Into a transport, a ram or a siege tower.
        const carrier = building ? null : this.unitById.get(e.target_id)
          ?? (this.idWants?.get(e.target_id) === 'transport' ? this.#resolveUnit(e.target_id, e.player, e.t) : null);
        if (carrier && carrier.player === e.player) {
          this.#garrison(ids.map((id) => this.#resolveUnit(id, e.player, e.t)), carrier, e.t);
          continue;
        }
      } else if (specialOrder(e) === PACK_ORDER || specialOrder(e) === UNPACK_ORDER) {
        const unpack = specialOrder(e) === UNPACK_ORDER;
        for (const id of ids) {
          // A trained one may not be bound yet: only to the unit its ID was planned for.
          const u = this.unitById.get(id) ?? (this.plannedIds.has(id) ? this.#resolveUnit(id, e.player, e.t, 'military') : null);
          if (u?.player !== e.player || u.typeId !== TREBUCHET_PACKED) continue;
          if (unpack) {
            const at = u.positionAt(e.t);
            if (at.moving) u.moveTo(e.t, at.x, at.y);
          }
          if (unpack || u.setups) u.setUp(e.t, unpack);
          // Packing stops what it was shooting at, for the damage and the shots too.
          if (!unpack && u.activityAt(e.t) === 'attack') {
            u.stopActivity(e.t);
            u.fight = null;
            u.sweep = null;
          }
        }
        continue;
      } else if (specialOrder(e) === DROP_OFF_ORDER) {
        for (const id of ids) {
          const work = this.unitById.get(id)?.activities.at(-1);
          if (work?.t1 > e.t && DROP_OFF[work.kind]) (work.returns ??= []).push(e.t);
        }
        continue;
      } else if (e.type === 'GATE') {
        // Lock or unlock: each one switches it (#updateObstacles).
        for (const id of ids) {
          const gate = this.buildingById.get(id) ?? this.gateGuess.get(id) ?? this.#guessGate(id, e.player, e.t);
          if (gate?.player !== e.player || !this.#isGate(gate)) continue;
          (gate.locks ??= []).push(e.t);
          // Closed (or open) from now on: the next walks have to know.
          if (this.nav && gate.solidStage != null && gate.solidStage !== 3) this.#settleObstacle(gate, e.t);
        }
        continue;
      } else if (e.type === 'TOWN_BELL') {
        const tc = this.buildingById.get(e.building_id);
        if (tc && tc.player === e.player) {
          if (e.mode === 1) this.#garrison(this.#bellVillagers(tc, e.t), tc, e.t);
          else this.#ungarrison(tc, e.t, true);
        }
        continue;
      } else if (e.type === 'DE_107_A' && e.object_ids?.length) {
        this.#takeShelter(ids.map((id) => this.#resolveUnit(id, e.player, e.t, 'villager')), e);
        continue;
      } else if (e.type === 'BACK_TO_WORK' || e.type === 'UNGARRISON') {
        // Clicked on one unit inside: only that one comes out.
        const inside = ids.flatMap((id) => [...(this.buildingById.get(id)?.garrisoned ?? [])]);
        const one = e.type === 'UNGARRISON' && e.target_id >= 0 ? this.#resolveUnit(e.target_id, e.player, e.t, null, inside) : null;
        for (const id of ids) {
          const b = this.buildingById.get(id);
          if (!b && e.type === 'UNGARRISON') {
            const carrier = e.x >= 0 ? this.#resolveUnit(id, e.player, e.t, 'transport') : this.unitById.get(id);
            if (carrier?.player === e.player) this.#unload(carrier, e);
          }
          if (b && b.player === e.player) this.#ungarrison(b, e.t, e.type === 'BACK_TO_WORK' || !!e.back_to_work, one);
        }
        continue;
      }

      if (e.type === 'STANCE') {
        const stance = STANCES[e.stance_id] ?? 'aggressive';
        for (const id of ids) {
          const unit = this.#resolveUnit(id, e.player, e.t, 'military');
          if (unit?.player === e.player) (unit.stances ??= []).push({ t: e.t, stance });
        }
        continue;
      }
      if (e.type === 'FORMATION') {
        const formation = FORMATIONS[e.formation_id];
        for (const id of formation ? ids : []) {
          const unit = this.#resolveUnit(id, e.player, e.t, 'military');
          if (unit?.player === e.player) (unit.formations ??= []).push({ t: e.t, formation });
        }
        continue;
      }

      // A wall queued with Shift for villagers still building (another wall, a
      // house): they finish that first and go on to this one (#wall).
      let busyUntil = null;
      if (e.type === 'WALL' && e.queued) {
        for (const id of ids) {
          const unit = this.unitById.get(id);
          const until = unit?.player === e.player ? this.#busyUntil(unit, e.t) : null;
          if (until) (busyUntil ??= new Map()).set(id, until);
        }
      }

      // Any new order for a unit interrupts what it was gathering (or the wall
      // it was building), and whatever it was fighting on its own.
      for (const id of KEEPS_WORKING.has(e.type) ? [] : ids) {
        if (busyUntil?.has(id)) continue; // see after #wall
        this.#leaveWall(id, e.t);
        const unit = this.unitById.get(id);
        if (unit) {
          if (unit.garrison && unit.player === e.player) this.#outside(unit, e.t);
          if (unit.garrisoned?.size && unit.player === e.player) this.#castOff(unit, e.t);
          // Taken away from a boar it was about to shoot: it had, and the engine's
          // walk is a little late.
          const prey = e.type === 'MOVE' ? this.gatherers.get(unit) : null;
          if (prey?.animal) {
            const from = unit.positionAt(e.t);
            const at = prey.animal.positionAt(e.t);
            if (Math.hypot(at.x - from.x, at.y - from.y) <= LURE_REACH) this.#provoke(prey, unit);
          }
          this.#stopGathering(unit, e.t);
          unit.lastOrderT = e.t;
          this.repairers.delete(unit);
          unit.sweep = null;
          unit.fight = null;
          if (!e.queued) {
            unit.attackQueue = null;
            unit.shiftQueue = null;
          }
          if (unit.activities[unit.activities.length - 1]?.auto) unit.stopActivity(e.t);
        }
      }
      if (e.type === 'GATHER_POINT' || e.type === 'DE_MULTI_GATHERPOINT') {
        for (const id of ids) {
          const building = this.buildingById.get(id);
          if (e.x == null) continue;
          const point = { t: e.t, targetId: e.target_id, x: e.x, y: e.y };
          if (building) this.#rallyTo(building, point);
          else {
            // Set before the building was ever queued in: kept until its ID is known.
            if (!this.earlyRallies.has(id)) this.earlyRallies.set(id, []);
            this.earlyRallies.get(id).push(point);
          }
        }
      }

      if (e.type === 'DE_AUTOSCOUT') {
        for (const id of ids) {
          const unit = this.#resolveUnit(id, e.player, e.t, 'military');
          if (unit?.player === e.player && unit.removedAt > e.t) this.#autoScout(unit, e.t);
        }
        continue;
      }

      let built = null;
      if (e.type === 'DE_QUEUE') this.#queue(e, ids, index);
      else if (e.type === 'BUILD') {
        built = this.#build(e, samePlace);
        if (laterBuilder != null && built) this.#holdQueued(e, [laterBuilder], built);
      }
      else if (e.type === 'WALL') {
        built = this.#wall(e, ids, busyUntil);
        // Builders still busy go on to it after: what they were to do once done
        // is off. A wall with no room for a single piece isn't placed, and they keep at it.
        for (const id of built ? busyUntil?.keys() ?? [] : []) this.unitById.get(id).lastOrderT = e.t;
        if (busyUntil && !built) ids = ids.filter((id) => !busyUntil.has(id));
      } else if (e.type === 'RESIGN') {
        if (!this.resignedAt.has(e.player)) {
          this.resignedAt.set(e.player, e.t);
          this.log.push({ t: e.t, player: e.player, kind: 'resign' });
        }
        continue;
      } else if (e.type === 'DELETE') {
        const unknown = ids.some((id) => !this.buildingById.has(id) && !this.unitById.has(id));
        if (unknown) this.#bindDeletedWall(this.#deleteBurst(index), e);
        // Pieces deleted one by one come about a second apart.
        const burst = unknown ? this.#deleteBurst(index, 5000) : null;
        const deleted = [];
        for (const id of ids) {
          const gone = this.buildingById.get(id) ?? this.unitById.get(id) ?? this.#bindDeleted(id, e.player, e.t, burst);
          if (!gone || gone.player !== e.player || gone.removedAt <= e.t) continue;
          gone.removedAt = e.t;
          if (gone instanceof Unit) {
            gone.deleted = true; // fades out
            const ledger = this.#ledgerOf(gone); // its body counts too
            if (ledger) ledger.dead++;
          }
          deleted.push(gone);
        }
        if (deleted.length) {
          this.log.push({ t: e.t, player: e.player, kind: 'delete', name: this.objectName(deleted[0].typeAt?.(e.t) ?? deleted[0].typeId), amount: deleted.length });
        }
        continue;
      } else if (e.type === 'RESEARCH') {
        this.#occupy(e, ids);
        const age = AGE_TECHS[e.technology_id];
        if (age) {
          const list = this.ageUps.get(e.player) ?? [];
          if (!list.some((a) => a.age === age[0])) list.push({ age: age[0], clickedAt: e.t, seconds: age[1] });
          this.ageUps.set(e.player, list);
        }
        const tech = this.legend.technologies?.[e.technology_id] ?? `tech #${e.technology_id}`;
        this.log.push({ t: e.t, player: e.player, kind: 'research', name: tech });
      }

      if (MOVING_COMMANDS.has(e.type) && e.x != null) {
        this.focusPoints.push({ t: e.t, player: e.player, x: e.x, y: e.y });
      }
      if (e.type === 'ORDER' || e.type === 'STOP') this.#orderShooters(e, ids);

      // A click on an animal says where it is, whoever gives it: after a lure the
      // town center's arrows and gather point on the boar are often the only clicks
      // that show it arrived.
      const clicked = e.target_id != null && e.x != null ? this.unitById.get(e.target_id) : null;
      if (clicked && (clicked.player === 0 || HERDABLE.test(this.objectName(clicked.typeId)))) {
        this.#placeAnimal(clicked, e.t, e.x, e.y);
      }

      // Stop: stand where it is. Follow and guard: walk up to the target (where it
      // is right then; following it afterwards isn't modelled).
      if (e.type === 'STOP') {
        for (const id of ids) {
          const unit = this.unitById.get(id);
          if (!unit) continue;
          const at = unit.positionAt(e.t);
          unit.moveTo(e.t, at.x, at.y);
        }
      } else if ((e.type === 'FOLLOW' || e.type === 'GUARD') && e.target_id != null) {
        const other = this.unitById.get(e.target_id);
        const target = other ? other.positionAt(e.t) : this.buildingById.get(e.target_id);
        const stop = other ? FOLLOW_STOP : (target?.size ?? 0) / 2 + FOLLOW_STOP;
        if (target) {
          ids.map((id) => this.unitById.get(id))
            .filter((u) => u && u !== other && u.player === e.player)
            .forEach((unit, i) => this.#approach(unit, e.t, target, stop, i));
        }
      }

      // The repair button: the same as a click on it, but it can be nothing else.
      if (e.type === 'REPAIR' && e.target_id != null) {
        ids.map((id) => this.#resolveUnit(id, e.player, e.t, 'villager'))
          .filter((u) => u?.player === e.player)
          .forEach((unit, i) => this.#engage(unit, e, i));
      }

      if (MOVING_COMMANDS.has(e.type) && e.x != null && e.type !== 'GATHER_POINT') {
        const want = this.#orderWants(e);
        const units = ids.map((id) => this.#resolveUnit(id, e.player, e.t, want)).filter(Boolean);
        const slots = this.#formationSlots(units, e);
        // In formation, the group gets into shape and then walks at its slowest one's speed.
        const pace = slots ? Math.min(...units.map((u) => (u.speedAt ? u.speedAt(e.t) : u.speed))) : Infinity;
        const setOff = slots && !e.queued ? this.#formUp(units, slots, e.t) : e.t;
        units.forEach((unit, i) => this.#command(unit, e, i, built, slots?.get(unit), pace, setOff));
      }
    }
    if (!this.dry) this.#herds(this.duration); // after the last command too
    this.#advanceGathering(this.duration);
    this.#dropUncommanded();
    for (const c of this.data.chat ?? []) {
      if (!isSystemMessage(c)) this.log.push({ t: c.t, player: c.player, kind: 'chat', text: c.message });
    }
    this.log.sort((a, b) => a.t - b.t);
  }

  // One unit's part of a command with a map position: gather the resource
  // clicked, engage what was clicked (#engage), or walk there; builders of
  // `built` then build it.
  // `setOff`: when it leaves for there (a group in formation, once in shape).
  #command(unit, e, i, built = null, slot = null, pace = Infinity, setOff = e.t) {
    if (e.type === 'SPECIAL') { // garrison, after what it was building
      const into = this.buildingById.get(e.target_id);
      if (into && into.removedAt > e.t) this.#garrison([unit], into, e.t);
      return;
    }
    const target = e.type === 'ORDER' ? this.resourceById.get(e.target_id) : null;
    if (target && this.#canGather(unit, target)) {
      this.#stopGathering(unit, e.t);
      this.#gather(unit, target, e.t);
      return;
    }
    if (e.type === 'ORDER' && target?.category !== 'relic' && this.#engage(unit, e, i)) return;
    if (e.type === 'ATTACK_GROUND' && this.#groundFire(unit, e, i)) return;
    if (target?.category === 'tree' && target.remaining > 0 && this.#fellsTrees(this.#upgradedType(unit, e.t))
      && this.#groundFire(unit, { t: e.t, x: Math.floor(target.x) + 0.5, y: Math.floor(target.y) + 0.5 }, i, target)) return;
    const spread = this.isShip(unit.typeId) ? SHIP_SPREAD : 1;
    const [ox, oy] = slot ?? formationOffset(i).map((v) => v * spread);
    const from = unit.positionAt(e.t);
    // A Shift move is the next leg of the way: it starts where the walk its
    // player ordered ends; a monk's errands too (relics, its monastery). A
    // Shift wall, when its builders are done (#wall).
    const last = unit.path[unit.path.length - 1];
    const leg = e.type === 'MOVE' || (e.type === 'ORDER' && this.#isKind(unit, 'monk'));
    const start = e.queued && leg && !last.auto ? Math.max(e.t, unit.arrivalT())
      : e.type === 'WALL' && built?.line ? Math.max(e.t, built.line.startAt) : setOff;
    unit.moveTo(start, e.x + ox, e.y + oy, false, pace);
    // Attack-move and patrol fight what they meet; patrol goes back and forth.
    if (e.type === 'DE_ATTACK_MOVE' || e.type === 'PATROL' || this.#unknownEnemy(unit, e)) {
      unit.sweep = { x: e.x + ox, y: e.y + oy, back: e.type === 'PATROL' ? { x: from.x, y: from.y } : null };
    }
    // Builders work until the building is done (or a new order comes);
    // whoever builds a farm then farms it, like in the game.
    if (built) this.#buildThen(unit, built, start);
  }

  // Where each soldier of a group goes, around the clicked point, when its
  // player picked a formation for them: a line across the way they walk (melee
  // in front, ranged behind), the same twice as spread (staggered), a hollow
  // square with the ranged inside (box), or a line split in two (flank). Null
  // without one: the engine's usual spread. They get into shape first (#formUp)
  // and walk at the slowest one's speed (#command).
  #formationSlots(units, e) {
    if (units.length < 2 || !(e.type === 'MOVE' || e.type === 'DE_ATTACK_MOVE' || e.type === 'PATROL')) return null;
    const formation = units[0].formationAt(e.t);
    if (!formation || units.some((u) => u.player !== e.player || this.#kindOf(u) !== 'military')) return null;
    const ships = units.some((u) => this.isShip(u.typeId));
    let cx = 0;
    let cy = 0;
    const at = units.map((u) => u.positionAt(e.t));
    for (const p of at) {
      cx += p.x / units.length;
      cy += p.y / units.length;
    }
    const len = Math.hypot(e.x - cx, e.y - cy);
    const [fx, fy] = len > 0.5 ? [(e.x - cx) / len, (e.y - cy) / len] : [Math.SQRT1_2, Math.SQRT1_2];
    const [sx, sy] = [-fy, fx]; // to its right
    const ranged = (u) => RANGED_CLASSES.has(this.game?.units?.[u.typeAt(e.t)]?.class);
    const across = (i) => (at[i].x - cx) * sx + (at[i].y - cy) * sy;
    const ahead = (i) => (at[i].x - cx) * fx + (at[i].y - cy) * fy;
    // Melee first, the ones further ahead in the front ranks; within each rank,
    // from left to right as they stand, so nobody crosses over.
    const order = units.map((u, i) => i).sort((a, b) => ranged(units[a]) - ranged(units[b]) || ahead(b) - ahead(a));
    const gap = FORMATION_GAP * (ships ? SHIP_SPREAD : 1) * (formation === 'staggered' ? 2 : 1);
    const n = units.length;
    const slots = []; // [across, ahead], front rank first
    if (formation === 'box' && n >= 5) {
      const side = Math.ceil(Math.sqrt(n));
      const cells = [];
      for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) cells.push([c, r]);
      const edge = ([c, r]) => (c === 0 || r === 0 || c === side - 1 || r === side - 1 ? 0 : 1);
      cells.sort((a, b) => edge(a) - edge(b) || a[1] - b[1] || a[0] - b[0]);
      for (const [c, r] of cells.slice(0, n)) slots.push([(c - (side - 1) / 2) * gap, ((side - 1) / 2 - r) * gap, edge([c, r])]);
    } else {
      const width = Math.min(n, Math.max(2, Math.ceil(Math.sqrt(n * 1.5))));
      const ranks = Math.ceil(n / width);
      for (let k = 0; k < n; k++) {
        const r = Math.floor(k / width);
        const inRank = Math.min(width, n - r * width);
        let c = (k % width) - (inRank - 1) / 2;
        if (formation === 'flank') c += Math.sign(c || 1) * (FLANK_GAP / 2 / gap);
        slots.push([c * gap, ((ranks - 1) / 2 - r) * gap, r]);
      }
    }
    const out = new Map();
    for (let k = 0; k < n;) {
      const rank = slots[k][2];
      let end = k;
      while (end < n && slots[end][2] === rank) end++;
      const who = order.slice(k, end).sort((a, b) => across(a) - across(b));
      const where = slots.slice(k, end).sort((a, b) => a[0] - b[0]);
      who.forEach((i, j) => {
        const [a, f] = where[j];
        out.set(units[i], [sx * a + fx * f, sy * a + fy * f]);
      });
      k = end;
    }
    return out;
  }

  // A group in formation takes its shape (`slots`, around the clicked point)
  // around the middle of where its soldiers stand, each at its own speed, and
  // sets off when the last one is in place: that time, or `t` if it doesn't
  // need to (see FORM_UP_REACH). The game forms up around its own leader.
  #formUp(units, slots, t) {
    const at = units.map((u) => u.positionAt(t));
    const cx = at.reduce((sum, p) => sum + p.x, 0) / at.length;
    const cy = at.reduce((sum, p) => sum + p.y, 0) / at.length;
    if (at.some((p) => Math.hypot(p.x - cx, p.y - cy) > FORM_UP_REACH)) return t;
    const place = (u) => {
      const [ox, oy] = slots.get(u);
      return { x: cx + ox, y: cy + oy };
    };
    if (units.every((u, i) => Math.hypot(at[i].x - place(u).x, at[i].y - place(u).y) <= FORM_UP_SLACK)) return t;
    let ready = t;
    for (const unit of units) {
      const p = place(unit);
      unit.moveTo(t, p.x, p.y);
      ready = Math.max(ready, unit.arrivalT());
    }
    return ready;
  }

  // Auto scout: an outward spiral around its player's start (see SCOUT_LAP),
  // from where it is, until its next order. The game looks for places nobody
  // explored yet: this only covers ground the same way.
  #autoScout(unit, t) {
    const size = this.data.map.size;
    const at = unit.positionAt(t);
    const home = this.playerByNumber.get(unit.player)?.start ?? at;
    let angle = Math.atan2(at.y - home.y, at.x - home.x);
    let radius = Math.max(SCOUT_FIRST_RING, Math.hypot(at.x - home.x, at.y - home.y));
    const inside = (v) => Math.min(size - 1.5, Math.max(1.5, v));
    let when = t;
    while (when < t + SCOUT_MAX_MS && radius < size) {
      angle += Math.PI / 4;
      radius += SCOUT_LAP / 8;
      // Its own walk, not its player's: a Shift move replaces what is left of it.
      unit.moveTo(when, inside(home.x + Math.cos(angle) * radius), inside(home.y + Math.sin(angle) * radius), true);
      when = Math.max(when + 1, unit.arrivalT());
    }
  }

  // A soldier sent to something the engine can't place yet (an enemy with no
  // known ID): an attack on whatever is there, not a walk past it.
  #unknownEnemy(unit, e) {
    if (e.type !== 'ORDER' || e.target_id == null || e.target_id < 0 || unit.player <= 0 || this.#kindOf(unit) !== 'military') return false;
    if (this.unitById.has(e.target_id) || this.buildingById.has(e.target_id)) return false;
    const owner = this.ownerOfId.get(e.target_id);
    return owner == null || this.#enemies(unit.player, owner);
  }

  // How far from its target a unit fights: its range with its player's upgrades.
  #reach(unit, t) {
    const type = unit.typeAt(t);
    const data = this.game?.units?.[type];
    if (!RANGED_CLASSES.has(data?.class)) return MELEE_STOP;
    if (data.class === MONK_CLASS) return MONK_RANGE;
    if (data.range === 0) return MELEE_STOP; // rams
    return data.range ? Math.max(MELEE_STOP, this.attributeAt(unit.player, type, 'range', t)) : RANGED_STOP;
  }

  // A Shift order (MOVE, ORDER or a foundation `built` for it) waits, for each
  // villager still building what it was told to, until the building stands;
  // then it is done instead of what builders do by themselves (farm it, gather
  // next to it), in the order given (unit.shiftQueue, see #nextQueued). For a
  // unit tearing down an enemy building, until that one falls (then the next,
  // see #attackBuildings). Returns the IDs it is for right away. Replays parsed
  // before December 2026 lack the flag: there it replaces what came before, as
  // it used to (foundations are still told apart by timing, see #queuedBuild).
  #holdQueued(e, ids, built = null) {
    return ids.filter((id) => {
      const unit = this.unitById.get(id);
      if (!unit || unit.player !== e.player) return true;
      const busy = unit.shiftQueue?.length
        || this.afterBuild.some((g) => g.unit === unit && g.t > e.t && g.orderT >= unit.lastOrderT);
      if (busy) {
        (unit.shiftQueue ??= []).push({ e, built });
        // Its builder comes later than usual: the foundation waits for it (#joinCrew).
        if (built) built.awaited = true;
        return false;
      }
      if (built) {
        this.#command(unit, e, 0, built);
        return false;
      }
      if (e.type === 'SPECIAL') return true;
      // After an attack it waits until the target falls (#nextAttack): a unit
      // falls in the simulation, a building with hit points too.
      const target = unit.activityAt(e.t) === 'attack' ? unit.targets?.[unit.targets.length - 1]?.target : null;
      if (target && target.removedAt > e.t && (target instanceof Unit || this.game?.buildings?.[target.typeId]?.hp)) {
        (unit.attackQueue ??= []).push(e);
        return false;
      }
      return true;
    });
  }

  // The next Shift order a builder had waiting (#holdQueued), now that its
  // building stands: false if none is left to do.
  #nextQueued(unit, now) {
    while (unit.shiftQueue?.length) {
      const { e, built } = unit.shiftQueue.shift();
      if (built && (built.removedAt <= now || (built.begun && built.startT + built.buildTime <= now))) continue; // gone, or built by others
      unit.lastOrderT = now;
      this.#command(unit, { ...e, t: now }, 0, built);
      // Gathering and fighting have no end here: what was queued after them is dropped.
      if (!built) unit.shiftQueue = null;
      return true;
    }
    return false;
  }

  // What kind of unit an order is most likely for, to bind unknown IDs.
  #orderWants(e) {
    if (e.type === 'BUILD' && this.objectName(e.building_id) === FISH_TRAP) return 'fishing';
    if (e.type === 'BUILD' || e.type === 'WALL' || e.type === 'REPAIR') return 'villager';
    if (e.type === 'UNGARRISON' && e.x >= 0) return 'transport'; // only they are told where
    if (e.type !== 'ORDER' || e.target_id == null) return null;
    const resource = this.resourceById.get(e.target_id);
    if (resource?.category === 'fish') return SHORE_FISH.has(resource.type_id) ? null : 'fishing';
    // Only monks pick up relics.
    if (resource) return resource.category === 'relic' ? 'monk' : 'villager';
    const other = this.unitById.get(e.target_id);
    if (other) return other.player === 0 ? null : this.#enemies(e.player, other.player) ? 'military' : null;
    const place = this.buildingById.get(e.target_id);
    if (!place) return null;
    if (this.#enemies(e.player, place.player)) return 'military';
    // Trade carts are sent to markets; a villager on a market only repairs it.
    const name = this.objectName(place.typeId);
    if (/^Market/.test(name)) return 'trade';
    if (name === FISH_TRAP) return 'fishing';
    if (DOCK.test(name)) return place.player === e.player ? null : 'trade'; // fishing ships bring their load in
    return 'villager';
  }

  // What an order can tell apart: villager, trade (carts and cogs), fishing,
  // transport or military (the rest).
  #kindOf(unit) {
    if (this.#isVillager(unit)) return 'villager';
    const cls = this.game?.units?.[unit.typeId]?.class;
    if (cls === FISHING_CLASS) return 'fishing';
    if (cls === TRANSPORT_CLASS) return 'transport';
    if (cls == null) {
      // No game data: by name.
      const name = this.objectName(unit.typeId);
      if (name === 'Fishing Ship') return 'fishing';
      if (name === 'Transport Ship') return 'transport';
      if (/^Trade C/.test(name)) return 'trade';
    }
    return cls === TRADE_CLASS || cls === COG_CLASS ? 'trade' : 'military';
  }

  // Whether a unit is what an order wants (#orderWants): a kind (#kindOf), or a
  // monk (one kind of 'military' for the rest).
  #isKind(unit, want) {
    if (want !== 'monk') return this.#kindOf(unit) === want;
    return unit.typeId != null && (this.game?.units?.[unit.typeId]?.class === MONK_CLASS || MONK_NAME.test(this.objectName(unit.typeId)));
  }

  #isVillager(unit) {
    if (unit.typeId == null) return true; // unknown trained units are almost always villagers
    return this.game?.units?.[unit.typeId]?.class === 4 || this.objectName(unit.typeId) === 'Villager';
  }

  // Players without a team (team 1 or less) fight everyone.
  #enemies(a, b) {
    if (a === b || b <= 0) return false;
    const ta = this.playerByNumber.get(a)?.team_id ?? 0;
    const tb = this.playerByNumber.get(b)?.team_id ?? 0;
    return ta <= 1 || tb <= 1 || ta !== tb;
  }

  // Walk toward a point and stop `stop` tiles short of it.
  // How many others eat this: each new eater takes the next place around it.
  #eatersOf(food, unit) {
    let n = 0;
    for (const [other, f] of this.gatherers) if (f === food && other !== unit) n++;
    return n;
  }

  #approach(unit, t, at, stop, i, auto = false) {
    const from = unit.positionAt(t);
    const dx = from.x - at.x;
    const dy = from.y - at.y;
    // Buildings are square: short of their side, not of a circle inside them.
    const half = at.size / 2;
    const gap = at.size && stop >= half ? (k) => Math.hypot(Math.max(0, Math.abs(dx * k) - half), Math.max(0, Math.abs(dy * k) - half)) : null;
    const d = Math.hypot(dx, dy);
    if (gap ? gap(1) <= stop - half && Math.max(Math.abs(dx), Math.abs(dy)) >= half : d <= stop) {
      unit.moveTo(t, from.x, from.y, auto);
      return;
    }
    let k = d > 0 ? stop / d : 0;
    if (gap && d > 0) {
      // The share of the way from its middle where the gap is what it should be.
      let lo = 0;
      let hi = Math.max(1, (half + stop) / Math.max(Math.abs(dx), Math.abs(dy)));
      for (let n = 0; n < 12; n++) {
        k = (lo + hi) / 2;
        if (gap(k) <= stop - half) lo = k;
        else hi = k;
      }
      k = hi;
    }
    const [ox, oy] = formationOffset(i);
    const spread = this.isShip(unit.typeId) ? SHIP_SPREAD : 0.4;
    unit.moveTo(t, at.x + dx * k + ox * spread, at.y + dy * k + oy * spread, auto);
  }

  /**
   * An ORDER on a unit or building: hunt or herd an animal, attack an enemy,
   * or help build an unfinished building of one's own side or repair a damaged
   * one (or siege and ships). False if it is
   * none of these (the unit then just walks to the clicked point).
   */
  #engage(unit, e, i) {
    const t = e.t;
    if (unit.player <= 0 || this.herdables.has(unit)) return false; // herded animals move with their herder's orders, they never fight
    if (this.#kindOf(unit) === 'trade') {
      const place = this.buildingById.get(e.target_id) ?? this.#bindClicked(e);
      if (place && place.removedAt > t && this.#trade(unit, place, t, i)) return true;
    }
    // Fishing, trade and transport: their orders on fish, markets or docks are not attacks.
    if (/Fishing|Trade|Transport/.test(this.objectName(unit.typeId))) {
      const trap = this.#kindOf(unit) === 'fishing' ? this.buildingById.get(e.target_id) ?? this.#bindClicked(e) : null;
      if (!trap || trap.player !== unit.player || trap.removedAt <= t || this.objectName(trap.typeId) !== FISH_TRAP) return false;
      this.#approach(unit, t, trap, trap.size / 2, i);
      if (t < trap.startT + trap.buildTime) this.#buildThen(unit, trap, t);
      else this.#fishTrap(unit, trap, t);
      return true;
    }
    const carrier = this.unitById.get(e.target_id);
    if (carrier?.player === unit.player && carrier.removedAt > t && this.#kindOf(carrier) === 'transport' && !this.isShip(unit.typeId)) {
      this.#garrison([unit], carrier, t);
      return true;
    }
    const villager = this.#isVillager(unit);
    const reach = this.#reach(unit, t);
    let other = this.unitById.get(e.target_id);
    if (other && other !== unit && (other.removedAt > t || this.animalFood.has(other))) {
      const herdable = HERDABLE.test(this.objectName(other.typeId));
      // Wild animals, and the player's own sheep (herdables belong to whoever found them).
      const animal = other.player === 0 || (herdable && villager && other.player === unit.player);
      if (!animal && !this.#enemies(unit.player, other.player)) return villager && this.#repair(unit, other, t, i);
      if (animal) this.#placeAnimal(other, t, e.x, e.y);
      if (animal && villager) {
        let food = this.#foodOf(other);
        // Already eaten (several sent to one sheep): the nearest like it, as in the game.
        if (food.remaining <= 0) food = this.#nextAnimal(food, unit, t);
        if (!food) return false;
        other = food.animal;
        if (!food.retarget && !food.lured) {
          food.lured = true;
          this.lures.push({ t, player: unit.player, name: this.objectName(other.typeId) });
        }
        this.#approach(unit, t, other.positionAt(t), MELEE_STOP, i);
        this.#hunt(unit, food, t);
        this.gatherers.set(unit, food);
        return true;
      }
      const to = other.positionAt(t);
      this.#approach(unit, t, to, reach, i);
      unit.startActivity(t, 'attack', t + ATTACK_HOLD_MS);
      (unit.targets ??= []).push({ t, target: other });
      // Once that one is down (or the hold is over), whatever else is there.
      if (!villager && !animal) unit.sweep = { x: to.x, y: to.y, back: null };
      return true;
    }
    const place = this.buildingById.get(e.target_id) ?? this.#bindClicked(e);
    if (!place || place.removedAt <= t) return false;
    if (this.#enemies(unit.player, place.player)) {
      this.#approach(unit, t, place, place.size / 2 + (villager ? MELEE_STOP : reach), i);
      // With the building's hit points it is attacked until it falls (#attackBuilding).
      unit.startActivity(t, 'attack', this.game?.buildings?.[place.typeId]?.hp ? Infinity : t + ATTACK_HOLD_MS);
      (unit.targets ??= []).push({ t, target: place });
      return true;
    }
    if (villager && this.#repair(unit, place, t, i, e.type === 'REPAIR')) return true;
    if (!villager || place.player !== unit.player) return false;
    if (t >= place.startT + place.buildTime) {
      if (this.objectName(place.typeId) !== 'Farm') return false;
      // One farmer per farm: if it's taken, the nearest free one, like in the game.
      const farm = this.#freeFarm(place, unit, t);
      this.#approach(unit, t, farm, MELEE_STOP, 0);
      this.#farm(unit, farm, t);
      return true;
    }
    this.#approach(unit, t, place, place.size / 2 + MELEE_STOP, i);
    // A wall piece nobody had reached yet: this villager starts it on arrival.
    if (place.line) {
      const at = unit.positionAt(t);
      const arrive = t + (Math.hypot(place.x - at.x, place.y - at.y) / Math.max(0.1, unit.speed)) * 1000;
      place.helpStart = Math.min(place.helpStart ?? Infinity, arrive);
    }
    this.#buildThen(unit, place, t);
    return true;
  }

  // A cart sent (or gathered) to someone else's market, or a cog to their dock,
  // goes back and forth between it and its own nearest one until told something
  // else, and brings gold home every round, as in the game.
  #trade(unit, place, t, i) {
    const cls = this.game?.units?.[unit.typeId]?.class;
    const kind = cls === COG_CLASS || this.isShip(unit.typeId) ? DOCK : MARKET;
    if (place.player <= 0 || place.player === unit.player || !kind.test(this.objectName(place.typeId))) return false;
    const home = this.#ownNearest(unit, kind, t);
    this.#approach(unit, t, place, place.size / 2 + MELEE_STOP, i);
    if (!home) return true;
    unit.trade = { home, away: place, kind, i, back: false, orderT: unit.lastOrderT, arrives: unit.arrivalT() };
    this.traders.add(unit);
    return true;
  }

  #ownNearest(unit, kind, t) {
    const at = unit.positionAt(t);
    let best = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (b.player !== unit.player || b.removedAt <= t || b.startT + b.buildTime > t || !kind.test(this.objectName(b.typeId))) continue;
      const d = Math.hypot(b.x - at.x, b.y - at.y);
      if (d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  // Carts and cogs that got to one end of their route turn back to the other.
  #tradeOn(now) {
    for (const unit of this.traders) {
      const { trade } = unit;
      if (unit.lastOrderT !== trade.orderT || unit.removedAt <= now || (this.resignedAt.get(unit.player) ?? Infinity) <= now) {
        this.traders.delete(unit);
        unit.trade = null;
        continue;
      }
      if (trade.arrives > now) continue;
      const end = trade.back ? trade.home : trade.away;
      const at = unit.positionAt(now);
      const there = Math.max(Math.abs(at.x - end.x), Math.abs(at.y - end.y)) - end.size / 2 <= TRADE_REACH;
      if (!there) {
        // No way to it (a dock on another lake).
        this.traders.delete(unit);
        unit.trade = null;
        continue;
      }
      if (trade.back && end.removedAt <= now) {
        // Its market fell while it came back: on to another one, still loaded.
        trade.home = this.#ownNearest(unit, trade.kind, now);
        if (trade.home) {
          this.#approach(unit, now, trade.home, trade.home.size / 2 + MELEE_STOP, trade.i, true);
          trade.arrives = Math.max(now + TRADE_STOP_MS, unit.arrivalT());
        } else {
          this.traders.delete(unit);
          unit.trade = null;
        }
        continue;
      }
      if (trade.back) (unit.sold ??= []).push({ t: now, gold: this.#tradeGold(unit, trade, now) });
      trade.back = !trade.back;
      // It takes the goods on at the far market and brings them home.
      (unit.loads ??= []).push({ t: now, full: trade.back });
      if (trade.back && trade.home.removedAt <= now) trade.home = this.#ownNearest(unit, trade.kind, now);
      const to = trade.back ? trade.home : trade.away;
      if (!to || to.removedAt <= now) {
        this.traders.delete(unit);
        unit.trade = null;
        continue;
      }
      this.#approach(unit, now, to, to.size / 2 + MELEE_STOP, trade.i, true);
      // Already there (no way to it, or side by side): not a round every second.
      trade.arrives = Math.max(now + TRADE_STOP_MS, unit.arrivalT());
    }
  }

  // The farther apart the two markets, the more it pays, and more than in
  // proportion; Caravan and the like make it pay the same for a shorter trip.
  #tradeGold(unit, { home, away }, now) {
    const d = Math.max(0, Math.hypot(home.x - away.x, home.y - away.y) - (home.size + away.size) / 2);
    const size = this.data.map?.size || 200;
    const type = unit.typeAt(now);
    const base = this.game?.work?.[type];
    const better = base ? this.attributeAt(unit.player, type, 'work', now, { base }) / base : 1;
    return TRADE_GOLD * better * d * (d / size + 0.3);
  }

  // A villager sent to something of its side that the engine's fights left short
  // of hit points repairs it until it is whole (#heal) or it gets another order.
  // Clicking a drop site while gathering is bringing the load in, not a repair.
  // False if there is nothing to repair. What it costs isn't modelled.
  #repair(unit, target, t, i, ordered = false) {
    if (!this.wounded.has(target) || target.removedAt <= t) return false;
    const building = !(target instanceof Unit);
    if (building) {
      if (t < target.startT + target.buildTime) return false;
      const name = this.objectName(target.typeId);
      if (name === 'Farm') return false;
      const before = unit.activities[unit.activities.length - 1];
      const gathering = before?.t1 === t && before.kind !== 'build' && before.kind !== 'attack';
      if (!ordered && gathering && (DROP_SITES[name] || name === 'Town Center')) return false;
    } else if (!this.#mechanical(target.typeAt(t))) return false;
    this.#approach(unit, t, building ? target : target.positionAt(t), (building ? target.size / 2 : 0) + MELEE_STOP, i);
    unit.startActivity(t, 'build');
    this.repairers.set(unit, { target, t });
    return true;
  }

  // Siege and ships: villagers repair them, monks and buildings don't heal them.
  #mechanical(typeId) {
    const cls = this.game?.units?.[typeId]?.class;
    return SIEGE_CLASSES.has(cls) || SHIP_CLASSES.has(cls);
  }

  // Units walk into a building and stay inside (out of sight) until let out,
  // remembering what they were doing for "back to work".
  #garrison(units, building, t) {
    let i = 0;
    for (const unit of units) {
      if (!unit || unit.player !== building.player || unit.removedAt <= t) continue;
      if (unit.garrison) {
        // Sent there again. Another building: it was out, as with any order (or its building fell).
        const { building: old } = unit.garrison;
        if (old === building) continue;
        this.#outside(unit, Math.min(t, old.removedAt));
      }
      const resume = { resource: this.gatherers.get(unit) ?? null, kind: unit.activityAt(t), farm: unit.farm ?? null };
      if (unit.id != null) this.#leaveWall(unit.id, t);
      this.#stopGathering(unit, t);
      unit.lastOrderT = t;
      if (building instanceof Unit) {
        this.#enter(unit, building, Infinity, resume);
        if (!this.#board(unit, building, t)) {
          unit.moveTo(t, unit.positionAt(t).x, unit.positionAt(t).y);
          this.boarding.push({ unit, carrier: building, inside: unit.hidden[unit.hidden.length - 1] });
        }
        continue;
      }
      this.#approach(unit, t, building, building.size / 2, i++);
      this.#enter(unit, building, unit.arrivalT(), resume);
    }
  }

  // Walks to where the transport is, or will be: to the shore nearest to it, and
  // it is inside once both are there. False if it can't get near (the transport is
  // at another island): it waits for it, in sight (see #boardWaiting).
  #board(unit, carrier, t) {
    const at = carrier.path[carrier.path.length - 1];
    if (!this.#getsTo(unit, unit.positionAt(t), { x: at.x1, y: at.y1 }, BOARDING_REACH)) return false;
    unit.moveTo(t, at.x1, at.y1);
    unit.hidden[unit.hidden.length - 1].t0 = Math.max(unit.arrivalT(), carrier.arrivalT());
    return true;
  }

  // Whether a unit at `from` can get within `reach` tiles of a place.
  #getsTo(unit, from, to, reach) {
    if (!unit.nav) return true;
    const near = unit.nav.closest(from.x, from.y, to.x, to.y);
    return Math.hypot(near.x - to.x, near.y - to.y) <= reach;
  }

  // Those waiting for a transport get in when it stops where they can get to it.
  #boardWaiting(now) {
    this.boarding = this.boarding.filter(({ unit, carrier, inside }) => {
      if (unit.removedAt <= now || unit.garrison?.building !== carrier || unit.hidden[unit.hidden.length - 1] !== inside) return false;
      if (carrier.removedAt <= now) {
        this.#outside(unit, now);
        return false;
      }
      return carrier.arrivalT() > now || !this.#board(unit, carrier, now);
    });
  }

  // A transport told where to unload sails there and lets everyone out when it
  // arrives (see #advanceGathering). Without a place (a ram), they come out right there.
  #unload(carrier, e) {
    if (!(e.x >= 0)) {
      this.#disembark(carrier, e.t);
      return;
    }
    if (carrier.garrisoned?.size) this.#castOff(carrier, e.t);
    carrier.lastOrderT = e.t;
    carrier.moveTo(e.t, e.x, e.y);
    const end = carrier.path[carrier.path.length - 1];
    carrier.landing = { x: end.x1, y: end.y1, t: carrier.arrivalT() };
    this.landings.push({ carrier, t: carrier.landing.t, orderT: e.t, landing: carrier.landing });
  }

  // A carrier gets another order: those almost inside are in, the rest wait for it
  // to stop again, and if it was about to unload, it had.
  #castOff(carrier, t) {
    const { landing } = carrier;
    if (landing && landing.t - t <= BOARDING_SLACK_MS) this.#disembark(carrier, t);
    carrier.landing = undefined;
    for (const unit of carrier.garrisoned) {
      const inside = unit.hidden[unit.hidden.length - 1];
      if (inside.t0 <= t || inside.t0 === Infinity) continue;
      if (inside.t0 - t <= BOARDING_SLACK_MS) inside.t0 = t;
      else {
        inside.t0 = Infinity;
        this.boarding.push({ unit, carrier, inside });
      }
    }
  }

  #disembark(carrier, t) {
    for (const unit of [...(carrier.garrisoned ?? [])]) {
      if (unit.hidden[unit.hidden.length - 1].t0 <= t) this.#outside(unit, t); // the rest are still on their way to it
    }
    carrier.landing = undefined;
  }

  // Puts a unit that was inside `carrier` on the land next to it.
  #land(unit, carrier, t) {
    const at = carrier.landing ?? carrier.positionAt(t);
    const shore = unit.nav && !unit.nav.isOpen(at.x, at.y) ? unit.nav.stepOut(at.x, at.y) : at;
    const [ox, oy] = formationOffset(carrier.garrisoned?.size ?? 0);
    const spread = !unit.nav || unit.nav.isOpen(shore.x + ox, shore.y + oy);
    const x = shore.x + (spread ? ox : 0);
    const y = shore.y + (spread ? oy : 0);
    while (unit.path.length > 1 && unit.path[unit.path.length - 1].t0 >= t) unit.path.pop();
    unit.path.push({ t0: t, x0: x, y0: y, x1: x, y1: y, speed: unit.speed, auto: false });
  }

  // Whoever was aboard a ship that sank went down with it, unless the orders show otherwise.
  #sinkPassengers() {
    for (const carrier of this.units) {
      if (!carrier.inside || carrier.removedAt === Infinity) continue;
      for (const h of carrier.inside) {
        const { unit } = h;
        const gone = carrier.removedAt;
        if (h.t0 >= gone) h.t1 = h.t0; // it never got to board
        if (h.t1 <= gone || h.t0 >= gone || unit.removedAt <= gone) continue;
        h.t1 = gone;
        if (this.isShip(carrier.typeId) && this.#seenAt(unit) <= gone) {
          unit.removedAt = gone;
          continue;
        }
        // Ordered since: it waits where those orders found it, and they stand.
        const next = unit.path.findIndex((s) => s.t0 >= gone);
        if (next > 0) {
          const { x0: x, y0: y } = unit.path[next];
          unit.path.splice(next, 0, { t0: gone, x0: x, y0: y, x1: x, y1: y, speed: unit.speed, auto: false });
        } else this.#land(unit, carrier, gone);
      }
    }
  }

  #canGather(unit, resource) {
    if (resource.category === 'relic') return false; // a monk picks it up (#carryRelics)
    // Soldiers sent onto a tree or a mine only walk there.
    if (resource.category !== 'fish') return !this.isShip(unit.typeId) && this.#isVillager(unit);
    const kind = this.#kindOf(unit);
    return kind === 'fishing' || (kind === 'villager' && SHORE_FISH.has(resource.type_id));
  }

  #gather(unit, resource, t) {
    const ship = this.isShip(unit.typeId);
    if (ship) this.#approach(unit, t, resource, MELEE_STOP, this.#eatersOf(resource, unit));
    else unit.moveTo(t, resource.x, resource.y);
    this.gatherers.set(unit, resource);
    unit.startActivity(t, resource.category);
    if (ship && SHORE_FISH.has(resource.type_id)) unit.activities[unit.activities.length - 1].rate = SHORE_FISH_RATE;
  }

  #fishTrap(unit, trap, t) {
    unit.startActivity(t, 'fish');
    const work = unit.activities[unit.activities.length - 1];
    work.rate = FISH_TRAP_RATE;
    this.trapWork.push({ work, trap });
  }

  #enter(unit, building, t, resume) {
    const inside = { t0: t, t1: Infinity, unit };
    unit.hidden.push(inside);
    (building.inside ??= []).push(inside); // for its arrows (#arrows)
    unit.garrison = { building, resume };
    (building.garrisoned ??= new Set()).add(unit);
  }

  // Units inside can't be selected: one that gets an order is out (or was told
  // something else on its way in). Where it was going in, it walks from.
  #outside(unit, t) {
    const inside = unit.hidden[unit.hidden.length - 1];
    const { building } = unit.garrison;
    const aboard = inside && inside.t0 <= t;
    if (inside?.t0 === Infinity) inside.t0 = t; // still waiting for its transport
    if (inside) inside.t1 = Math.max(inside.t0, t);
    building.garrisoned?.delete(unit);
    if (building instanceof Unit && aboard) this.#land(unit, building, t);
    const { resume } = unit.garrison;
    unit.garrison = null;
    return { out: Math.max(t, inside?.t0 ?? t), resume };
  }

  // Villagers sent to the nearest building that takes them in, each to its own.
  #takeShelter(villagers, e) {
    const places = this.buildings.filter((b) => b.player === e.player && b.removedAt > e.t && b.startT + b.buildTime <= e.t
      && SHELTERS.test(this.objectName(b.typeId)));
    const groups = new Map();
    for (const u of villagers) {
      if (!u || u.player !== e.player) continue;
      const at = u.positionAt(e.t);
      let best = null;
      let bestD = Infinity;
      for (const b of places) {
        const d = Math.hypot(b.x - at.x, b.y - at.y);
        if (d < bestD) [best, bestD] = [b, d];
      }
      if (best) groups.set(best, [...(groups.get(best) ?? []), u]);
    }
    for (const [b, units] of groups) this.#garrison(units, b, e.t);
  }

  // Everyone inside comes out: back to their work (gathering, farming), or to the
  // building's gather point when just ungarrisoned. With `one`, only that unit.
  #ungarrison(building, t, backToWork, one = null) {
    if (!building.garrisoned?.size) return;
    let i = 0;
    for (const unit of [...building.garrisoned]) {
      if (one && unit !== one) continue;
      const { out, resume: { resource, kind, farm } } = this.#outside(unit, t);
      unit.lastOrderT = t;
      if (unit.removedAt <= t) continue;
      if (backToWork && resource && (resource.remaining ?? 1) > 0 && !(resource.animal && resource.animal.removedAt <= out)) {
        const to = resource.animal ? resource.animal.positionAt(out) : resource;
        unit.moveTo(out, to.x, to.y);
        this.gatherers.set(unit, resource);
        if (resource.animal) this.#hunt(unit, resource, out);
        else unit.startActivity(out, kind ?? resource.category);
      } else if (backToWork && kind === 'farm' && farm && farm.removedAt > out) {
        this.#approach(unit, out, farm, MELEE_STOP, 0);
        this.#farm(unit, farm, out);
      } else {
        const rally = this.rallyAt(building, t);
        const targetId = building.rally?.targetId ?? -1;
        if (rally && this.buildingById.get(targetId) !== building) {
          // Like trained units, they go to work on what the gather point is on:
          // villagers let out of the town center onto a boar it was shooting hunt it.
          const resource = this.resourceById.get(targetId);
          if (resource && resource.remaining > 0 && this.#canGather(unit, resource)) {
            this.#gather(unit, resource, out);
            continue;
          }
          if (targetId >= 0 && this.#engage(unit, { t: out, target_id: targetId, x: rally.x, y: rally.y }, i)) {
            i++;
            continue;
          }
          const [ox, oy] = formationOffset(i++);
          unit.moveTo(out, rally.x + ox, rally.y + oy);
        }
      }
    }
  }

  // The villagers a town bell sends inside: the nearest ones of its player.
  #bellVillagers(tc, t) {
    return this.units
      .filter((u) => u.player === tc.player && u.spawnT <= t && u.removedAt > t && !(u.garrison?.building.removedAt > t) && this.#isVillager(u))
      .map((u) => {
        const at = u.positionAt(t);
        return { u, d: Math.hypot(at.x - tc.x, at.y - tc.y) };
      })
      .filter((x) => x.d <= BELL_RADIUS)
      .sort((a, b) => a.d - b.d)
      .slice(0, BELL_CAPACITY)
      .map((x) => x.u);
  }

  // The click of an order on an animal is where the animal was: it walks there,
  // arriving at the time of the click (or as soon as it can from where it was).
  #placeAnimal(animal, t, x, y) {
    if (x == null || y == null || x < 0) return;
    const from = animal.positionAt(t);
    const d = Math.hypot(from.x - x, from.y - y);
    if (d <= GATHER_REACH) return;
    const start = Math.max(animal.placedAt ?? animal.spawnT, t - (d / Math.max(0.1, animal.speed)) * 1000);
    animal.moveTo(start, x, y);
    animal.placedAt = t;
  }

  #foodOf(animal) {
    let food = this.animalFood.get(animal);
    if (!food) {
      const name = this.objectName(animal.typeId);
      const known = animalKind(name);
      food = {
        animal,
        kind: HERDABLE.test(name) ? 'shepherd' : 'hunt',
        // Boars and the like must be lured one by one: eaters don't walk to a live one
        // (only to one already hunted, see #huntedNear).
        retarget: !DANGEROUS_ANIMALS.test(name),
        name: known ?? name,
        remaining: animal.amount ?? this.game?.gaia?.[animal.typeId] ?? (known ? ANIMAL_FOOD[known] : DEFAULT_ANIMAL_FOOD),
        depletedAt: Infinity,
        // What it takes to bring it down (the game's data; without it, nothing).
        hp: this.game?.animals?.[animal.typeId]?.hp ?? 0,
        arm: this.game?.animals?.[animal.typeId]?.arm ?? [],
      };
      this.animalFood.set(animal, food);
    }
    return food;
  }

  // Hunting or herding `food`: the activity keeps its animal, so the render
  // knows when the hunter is shooting (alive) and when eating (#huntDamage).
  #hunt(unit, food, t) {
    unit.startActivity(t, food.kind);
    unit.activities[unit.activities.length - 1].prey = food.animal;
  }

  #provoke(food, unit) {
    if (food.retarget || food.chasing || food.hp <= 0) return;
    food.chasing = unit;
    this.chases.add(food);
  }

  // A boar (or the like) goes after the villager who shot it first, until it is
  // brought down, gets too far behind or the villager goes inside: then it stays
  // where it is. That is how players take one to their town center.
  #chaseHunters(now) {
    for (const food of this.chases) {
      const { animal, chasing: unit } = food;
      const at = animal.positionAt(now);
      const to = unit.positionAt(now);
      const d = Math.hypot(to.x - at.x, to.y - at.y);
      const over = food.hp <= 0 || animal.removedAt <= now || unit.removedAt <= now || d > CHASE_REACH || unit.hiddenAt(now);
      if (over) {
        this.chases.delete(food);
        food.chasing = null;
        if (at.moving) animal.moveTo(now, at.x, at.y);
      } else if (d > MELEE_STOP * 2) {
        const k = (d - MELEE_STOP) / d;
        animal.moveTo(now, at.x + (to.x - at.x) * k, at.y + (to.y - at.y) * k);
      }
    }
  }

  // Brought down: a carcass from now, which rots if nobody eats it (#rotCarcasses).
  #downed(food, now) {
    food.animal.killedAt = Math.min(food.animal.killedAt, now);
    food.eatenAt ??= now;
  }

  // An animal with hit points to bring down (the game's data), as food; else null.
  #prey(animal) {
    if (!animal || animal.player !== 0 || !this.game?.animals?.[animal.typeId]) return null;
    return this.#foodOf(animal);
  }

  // What one arrow of a building's takes from an animal in a combat step (the
  // game's attack, with its player's upgrades, against the animal's armour).
  #volleyDamage(b, food, now) {
    const a = this.#stats(b.player, b.typeId, now, true);
    if (!a?.atk.size) return 0;
    const arm = new Map(food.arm);
    let perHit = 0;
    for (const [cls, amount] of a.atk) if (arm.has(cls)) perHit += Math.max(0, amount - arm.get(cls));
    return Math.max(1, perHit) * (COMBAT_STEP_MS / 1000 / Math.max(MIN_RELOAD, a.reload));
  }

  // Hit points a second one villager takes from it: the game's hunter attack
  // against its armour (attack minus armour per class it has, at least 1),
  // over the hunter's reload.
  #huntDamage(food) {
    const h = this.game?.hunter;
    if (!h) return Infinity;
    const arm = new Map(food.arm);
    let perHit = 0;
    for (const [cls, amount] of h.atk) if (arm.has(cls)) perHit += Math.max(0, amount - arm.get(cls));
    return Math.max(1, perHit) / Math.max(MIN_RELOAD, h.reload);
  }

  // How far hunters shoot from (the game's).
  #huntRange() {
    return Math.max(GATHER_REACH, this.game?.hunter?.range ?? 0);
  }

  /**
   * Nearest animal like `food`'s (any herdable for sheep) that `unit` can eat at
   * `now`; failing that, like in the game, the nearest animal already being
   * hunted (a boar lured to the town center), whatever its kind.
   */
  #nextAnimal(food, unit, now) {
    return (food.retarget && this.#sameAnimal(food, unit, now)) || this.#huntedNear(food, unit, now);
  }

  #huntedNear(food, unit, now) {
    const from = unit.positionAt(now);
    let best = null;
    let bestD = HUNTED_REACH;
    for (const [animal, other] of this.animalFood) {
      if (other === food || other.remaining <= 0 || animal.spawnT > now || animal.removedAt <= now) continue;
      if (animal.player !== 0 && animal.player !== unit.player) continue; // someone else's sheep
      if (this.#laterUse(animal, now)) continue;
      const at = animal.positionAt(now);
      const d = Math.hypot(at.x - from.x, at.y - from.y);
      if (d < bestD) {
        best = other;
        bestD = d;
      }
    }
    return best;
  }

  #sameAnimal(food, unit, now) {
    const from = food.animal.positionAt(now);
    let best = null;
    let bestD = RETARGET_RADIUS;
    for (const other of this.units) {
      if (other === food.animal || other.spawnT > now || other.removedAt <= now) continue;
      if (other.player !== 0 && !(food.kind === 'shepherd' && other.player === unit.player)) continue;
      const name = this.objectName(other.typeId);
      if (food.kind === 'shepherd' ? !HERDABLE.test(name) : (animalKind(name) ?? name) !== food.name) continue;
      if ((this.animalFood.get(other)?.remaining ?? 1) <= 0 || this.#laterUse(other, now)) continue;
      const at = other.positionAt(now);
      const d = Math.hypot(at.x - from.x, at.y - from.y);
      if (d < bestD) {
        best = other;
        bestD = d;
      }
    }
    return best && this.#foodOf(best);
  }

  // An animal some order names well after `now` (a sheep pushed home, a pig
  // its player sends villagers to): the orders show it alive then, so hunters
  // done with theirs don't move on to it now, and it doesn't rot meanwhile.
  #laterUse(animal, now) {
    return animal.id != null && (this.evidence?.seen.get(animal.id) ?? -Infinity) > now + LATER_USE_MS;
  }

  // Builders work until the building is done (or a new order comes). Then, like
  // in the game, whoever built a farm farms it, and whoever built a drop site
  // (lumber or mining camp, mill) starts gathering what is next to it.
  #buildThen(unit, building, t) {
    this.#joinCrew(unit, building, t);
    const done = building.startT + building.buildTime;
    unit.startActivity(t, 'build', done);
    const name = this.objectName(building.typeId);
    let after = null;
    // Several built the farm: one farms it, the rest look for a free one (see #advanceGathering).
    if (name === 'Farm') after = { unit, t: done, orderT: t, building, farm: true };
    else if (name === FISH_TRAP) after = { unit, t: done, orderT: t, building, trap: true };
    else if (!building.line) after = { unit, t: done, orderT: t, building, kinds: DROP_SITES[name] ?? null };
    if (after) this.afterBuild.push(after);
    building.crew.get(unit).push({ activity: unit.activities.at(-1), after });
  }

  // The nearest building of the unit's player still going up within reach (walls
  // keep their own builders).
  #foundationNear(unit, done, now, only = null) {
    const at = unit.positionAt(now);
    let best = null;
    let bestD = BUILD_SEARCH;
    for (const b of this.buildings) {
      if (b === done || b.line || b.player !== unit.player || b.t > now || b.removedAt <= now) continue;
      if (only && !only(b)) continue;
      if (b.startT + b.buildTime <= now + GATHER_STEP_MS) continue;
      const d = Math.hypot(b.x - at.x, b.y - at.y) - b.size / 2;
      if (d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  // More builders, faster: like in the game, n villagers build at (n + 2) / 3 the
  // speed of one, so each newcomer cuts what is left from when it arrives. Builders that leave aren't
  // tracked. Wall pieces keep their own schedule (see #wall).
  #joinCrew(unit, building, t) {
    building.crew ??= new Map(); // unit -> [{ activity, after }] to move when the end changes
    if (building.crew.has(unit)) return;
    building.crew.set(unit, []);
    // Work starts when the first builder gets there: until then it is a foundation.
    // One nobody is ever sent to, or whose first known builder only gets there much
    // later, rises from its placement, as before: someone the replay doesn't show
    // (an unbound villager) must have built it.
    const arrival = Math.max(t, unit.arrivalT());
    if (!building.line && building.crew.size === 1 && !building.begun && arrival > building.startT
      && (building.awaited || arrival - building.startT <= FOUNDATION_WAIT_MS)) {
      building.startT = arrival;
    }
    building.begun = true;
    const done = building.startT + building.buildTime;
    const from = Math.max(arrival, building.startT);
    if (building.line || building.crew.size < 2 || from >= done) return;
    const n = building.crew.size;
    const end = from + ((done - from) * (n + 1)) / (n + 2);
    building.buildTime = end - building.startT;
    for (const jobs of building.crew.values()) {
      for (const { activity, after } of jobs) {
        if (activity.t1 === done) activity.t1 = end;
        if (after && after.t === done) after.t = end;
      }
    }
  }

  #farm(unit, farm, t) {
    unit.startActivity(t, 'farm');
    const work = unit.activities[unit.activities.length - 1];
    this.farmWork.push({ work, farm, unit });
    if (unit.nav) this.newFarmers.push({ unit, work });
    this.farmers.set(farm, unit);
    unit.farm = farm;
  }

  // Someone other than `unit` farms it at t.
  #farmTaken(f, unit, t) {
    const u = this.farmers.get(f);
    return !!u && u !== unit && u.farm === f && u.removedAt > t && u.activityAt(t) === 'farm';
  }

  #freeFarm(farm, unit, t) {
    const taken = (f) => this.#farmTaken(f, unit, t);
    if (!taken(farm)) return farm;
    let best = farm;
    let bestD = FARM_SEARCH;
    for (const f of this.buildings) {
      if (f === farm || f.player !== unit.player || f.removedAt <= t || f.startT + f.buildTime > t) continue;
      if (this.objectName(f.typeId) !== 'Farm' || taken(f)) continue;
      const d = Math.hypot(f.x - farm.x, f.y - farm.y);
      if (d < bestD) {
        best = f;
        bestD = d;
      }
    }
    return best;
  }

  // The research queues in its building like a unit: what is queued after it waits.
  // A second click on a tech already researched or under way is ignored, like in
  // the game (one cancelled from the queue can be clicked again, see #dequeue).
  #occupy(e, ids) {
    if (this.researches.some((r) => r.player === e.player && r.techId === e.technology_id)) return null;
    const places = this.game?.techs?.[e.technology_id]?.at;
    const building = this.buildingById.get(ids[0]) ?? this.#bindBuilding(ids[0], e.player, places?.map(([at]) => at), e.t);
    const name = this.legend.technologies?.[e.technology_id] ?? `tech #${e.technology_id}`;
    const seconds = places?.find(([at]) => at === building?.typeId || at === SAME_BUILDING[building?.typeId])?.[1]
      ?? places?.[0]?.[1] ?? RESEARCH_TIMES[name];
    const t0 = Math.max(e.t, building?.queueEnd ?? 0);
    const r = { player: e.player, techId: e.technology_id, name, building: building ?? null, clickedAt: e.t, t0, t1: t0 + (seconds ?? 0) * 1000 };
    this.researches.push(r);
    if (building && seconds) {
      building.queueEnd = r.t1;
      (building.queue ??= []).push({ kind: `t${e.technology_id}`, t0, t1: r.t1, research: r });
    }
    return r;
  }

  // The game shows a queue as icons: the one in production, then one per run of
  // the same unit (or research) waiting, with a count; a click on one takes its
  // last item out. Measured: slot 1 three times after queuing 4 villagers gives
  // back 150 food (only slots 0 and 1 show up in real matches). The rest of the queue
  // moves up by the time that item would have taken, its cost comes back (see
  // economy.js) and the unit never comes out. With nothing left
  // in the queue, the player was housed and what the engine let out was still in:
  // the last one goes, if no order ever names it. Returns the kind of item taken
  // out (only `kind`, if given), or null.
  #dequeue(building, slot, t, kind = null) {
    const groups = [];
    for (const q of building.queue ?? []) {
      if (q.t1 <= t) continue;
      const g = groups[groups.length - 1];
      // The first icon is the one in production, on its own.
      if (g && g.kind === q.kind && groups.length > 1) g.items.push(q);
      else groups.push({ kind: q.kind, items: [q] });
    }
    const item = groups.length ? groups[slot]?.items.at(-1) : building.queue?.findLast((q) => q.unit && q.t1 > t - STUCK_MS
      && q.unit.id == null && !this.plannedKeys?.has(q.unit.key) && q.unit.removedAt > t);
    if (!item || (kind && item.kind !== kind)) return null;
    let next = Math.max(item.t0, t);
    building.queue.splice(building.queue.indexOf(item), 1);
    for (const q of building.queue) {
      if (q.t0 < item.t1 - 1) continue;
      const length = q.length ?? q.t1 - q.t0;
      q.t0 = next;
      // Still when its ID says it came out, if it does.
      q.t1 = next = q.unit ? this.#trainedAt(q.unit.key, next + length, t) : next + length;
      if (q.unit) {
        q.unit.spawnT = q.unit.path[0].t0 = q.t1;
        const exit = this.exits.find((x) => x.unit === q.unit);
        if (exit) exit.t = q.t1;
      } else {
        q.research.t0 = q.t0;
        q.research.t1 = q.t1;
      }
    }
    if (building.queueEnd >= item.t1 - 1) building.queueEnd = next;
    if (item.unit) {
      const u = item.unit;
      u.dequeued = true;
      u.removedAt = u.spawnT; // for whoever already had it around
      this.units.splice(this.units.indexOf(u), 1);
      this.trainedByKey.delete(u.key);
      if (u.id != null) this.unitById.delete(u.id);
      this.exits = this.exits.filter((x) => x.unit !== u);
      this.cancelled.push({ player: building.player, t, at: u.queuedAt, unitId: u.queuedType });
      this.log.push({ t, player: building.player, kind: 'dequeue', name: this.objectName(u.typeId) });
    } else {
      this.researches.splice(this.researches.indexOf(item.research), 1);
      this.cancelled.push({ player: building.player, t, at: item.research.clickedAt, techId: item.research.techId });
      this.log.push({ t, player: building.player, kind: 'dequeue', name: item.research.name });
    }
    return item.kind;
  }

  // Upgrades take effect when their research is done: every unit of that player
  // of the old type becomes the new one, and later ones come out upgraded (the
  // queue orders always name the base unit). A player who resigned before never
  // got it.
  // What a unit is at `now` while the orders play: its upgrades (Mangonel ->
  // Onager) only go into unit.upgrades once they are over (#applyUpgrades).
  #upgradedType(unit, now) {
    let type = unit.typeId;
    if (type == null || !this.game?.techs) return type;
    for (const r of this.researches) {
      // Done before it came out too: queue orders always name the base unit.
      if (r.player !== unit.player || r.t1 > now) continue;
      for (const [from, to] of this.game.techs[r.techId]?.up ?? []) if (from === type) type = to;
    }
    return type;
  }

  // While the orders play, fights are with what each unit is by then (a Cavalier
  // isn't a Knight): the upgrades done go into the units as they finish.
  // #applyUpgrades sets them for good, once it is known which ones were.
  #upgradeAlive(alive, now) {
    if (!this.game?.techs) return;
    const done = (this.liveDone ??= new Set());
    for (const r of this.researches) {
      if (r.t1 > now || done.has(r)) continue;
      done.add(r);
      if (r.t1 > (this.resignedAt.get(r.player) ?? Infinity)) continue;
      for (const [from, to] of this.game.techs[r.techId]?.up ?? []) {
        const up = { player: r.player, from, to };
        (this.liveUps ??= []).push(up);
        for (const u of alive) this.#upgradeOne(u, up, now);
      }
    }
  }

  #upgradeOne(u, { player, from, to }, now) {
    if (u.player !== player || u.typeAt(now) !== from) return;
    u.upgrades.push({ t: now, typeId: to });
    // Hurt already: it keeps what it lost, off its new hit points (as healthAt shows it).
    const max = u.hp == null ? null : this.#stats(player, to, now)?.hp;
    if (max) u.hp = Math.max(1, max - (u.damage?.[u.damage.length - 1] ?? 0));
  }

  #applyUpgrades() {
    for (const u of this.units) u.upgrades = [];
    const ups = [];
    for (const r of this.researches) {
      const changes = this.game?.techs?.[r.techId]?.up;
      if (!changes || r.t1 > Math.min(this.duration, this.resignedAt.get(r.player) ?? Infinity)) continue;
      for (const [from, to] of changes) ups.push({ player: r.player, t: r.t1, from, to });
    }
    if (!ups.length) return;
    ups.sort((a, b) => a.t - b.t);
    for (const u of this.units) {
      if (u.player <= 0 || u.typeId == null) continue;
      let type = u.typeId;
      for (const up of ups) {
        if (up.player !== u.player || up.from !== type) continue;
        type = up.to;
        if (up.t <= u.spawnT) u.typeId = type;
        else u.upgrades.push({ t: up.t, typeId: type });
      }
    }
  }

  /** Closest resource of one of `kinds` with something left, within reach of (x, y). */
  #resourceNear(x, y, kinds, radius, only = null) {
    const reach = Math.ceil(radius / GRID_CELL);
    const cx = Math.floor(x / GRID_CELL);
    const cy = Math.floor(y / GRID_CELL);
    let best = null;
    let bestD = radius;
    for (let gx = cx - reach; gx <= cx + reach; gx++) {
      for (let gy = cy - reach; gy <= cy + reach; gy++) {
        const cell = this.resourceGrid.get(cellKey(gx, gy));
        if (!cell) continue;
        for (const r of cell) {
          if (r.remaining <= 0 || !kinds.includes(r.category) || (only && !only(r))) continue;
          const d = Math.hypot(r.x - x, r.y - y);
          if (d < bestD) {
            best = r;
            bestD = d;
          }
        }
      }
    }
    return best;
  }

  /**
   * A deleted ID the engine never saw: the player's building placed when that ID
   * was created (placement times are exact), else a trained unit nobody bound yet
   * that came out then, villagers first (the ones deleted most). Null if nothing
   * fits: better to leave something on the map than delete the wrong thing.
   */
  #bindDeleted(id, player, t, burst) {
    const [from, to] = this.#idWindow(id);
    const building = this.buildings.find((b) => b.id == null && !b.line && b.player === player
      && b.t >= from && b.t <= to && b.removedAt > t);
    if (building) {
      building.id = id;
      this.#nameBuilding(id, building);
      this.#anchor(id, building.t);
      return building;
    }
    // Consecutive IDs deleted together are wall pieces, not units.
    if (burst.has(id - 1) || burst.has(id + 1)) return null;
    const gap = (u) => (u.spawnT < from ? from - u.spawnT : u.spawnT > to ? u.spawnT - to : 0);
    const unit = this.units
      .filter((u) => u.key && u.id == null && u.player === player && u.spawnT <= t && u.removedAt > t && gap(u) <= BIND_SLACK_MS)
      .sort((a, b) => !this.#isVillager(a) - !this.#isVillager(b) || gap(a) - gap(b) || a.spawnT - b.spawnT)[0];
    if (!unit) return null;
    unit.id = id;
    this.unitById.set(id, unit);
    this.#anchor(id, unit.spawnT);
    return unit;
  }

  // An order on a building placed during the game (no known ID yet): the clicked
  // point falls inside its footprint, so that building gets the ID.
  #bindClicked(e) {
    if (e.target_id == null || e.x == null || this.unitById.has(e.target_id)) return null;
    // The nearest edge wins: next to a wall piece there are others within reach.
    let hit = null;
    let best = 0.5;
    for (const b of this.buildings) {
      if (b.id != null || b.t > e.t || b.removedAt <= e.t) continue;
      if (Math.max(Math.abs(b.x - e.x), Math.abs(b.y - e.y)) - b.size / 2 > best) continue; // too far whatever its shape
      const { reachX, reachY } = this.#footprint(b);
      const out = Math.max(Math.abs(b.x - e.x) - reachX, Math.abs(b.y - e.y) - reachY);
      if (out < best || (!hit && out === best)) {
        hit = b;
        best = out;
      }
    }
    if (!hit) return null;
    if (hit.line) {
      // A wall piece: its line has consecutive IDs, so the click binds them all.
      this.#bindLine(hit.line, e.target_id - hit.line.placed.indexOf(hit));
      return hit;
    }
    hit.id = e.target_id;
    this.#nameBuilding(hit.id, hit);
    this.#anchor(hit.id, hit.t);
    return hit;
  }

  // Where a unit can be trained: [[building type, seconds]]. A castle unit also
  // trained elsewhere (the Goths' Huskarl at the barracks, the Huns' Tarkan at
  // the stable) is a separate type in the game data, but the game may queue the
  // castle one there: its twins (same class, speed and castle training) count too.
  #trainSites(unitId) {
    this.trainCache ??= new Map();
    if (this.trainCache.has(unitId)) return this.trainCache.get(unitId);
    const units = this.game?.units ?? {};
    const own = units[unitId];
    let sites = own?.train ?? null;
    const castle = sites?.length === 1 && sites[0][0] === CASTLE ? sites[0] : null;
    if (castle) {
      const more = new Map();
      for (const u of Object.values(units)) {
        if (u === own || u.class !== own.class || u.speed !== own.speed) continue;
        if (!u.train?.some(([at, s]) => at === CASTLE && s === castle[1])) continue;
        for (const [at, s] of u.train) if (at !== CASTLE && !more.has(at)) more.set(at, s);
      }
      sites = [castle, ...more];
    }
    this.trainCache.set(unitId, sites);
    return sites;
  }

  // A building built during the game has no known ID until a command uses it.
  // Bind it to the oldest unbound building of that player of one of `trainedAt` (types that train the unit or research the tech).
  // A finished town center gets a new ID (its foundation is another object): a
  // town center known by its foundation's ID takes the new one too.
  #bindBuilding(id, player, trainedAt, t) {
    if (id == null || !trainedAt?.length || this.unitById.has(id)) return null;
    const fits = (typeId) => trainedAt.includes(typeId) || trainedAt.includes(SAME_BUILDING[typeId]);
    const mine = (b) => b.player === player && b.t <= t && b.removedAt > t && fits(b.typeId);
    let building = this.buildings.find((b) => b.id == null && mine(b));
    if (building) building.id = id;
    else {
      building = this.buildings.find((b) => b.typeId === TC_FOUNDATION && b.id != null && b.doneId == null && mine(b));
      if (!building) return null;
      building.doneId = id;
    }
    this.#nameBuilding(id, building);
    this.#anchor(id, building.id === id ? building.t : Math.min(t, building.startT + building.buildTime));
    return building;
  }

  // A gate built during the match has an ID nobody clicked yet: the player's
  // unbound gate placed when that ID was created (or the closest to then). Only
  // a guess, kept apart (gateGuess): it is not that building's ID for anything
  // else (attacks, deletes), and a later click can still tell which one it is.
  #guessGate(id, player, t) {
    if (id == null || this.unitById.has(id)) return null;
    const [from, to] = this.#idWindow(id);
    const guessed = new Set(this.gateGuess.values());
    let best = null;
    let bestOff = Infinity;
    for (const b of this.buildings) {
      if (b.id != null || guessed.has(b) || b.player !== player || b.t > t || b.removedAt <= t || !this.#isGate(b)) continue;
      const off = b.t < from ? from - b.t : b.t > to ? b.t - to : 0;
      if (off < bestOff) [best, bestOff] = [b, off];
    }
    if (best) this.gateGuess.set(id, best);
    return best;
  }

  // A building whose ID is known from now on, with the gather points it was given before.
  #nameBuilding(id, building) {
    this.buildingById.set(id, building);
    for (const point of this.earlyRallies.get(id) ?? []) this.#rallyTo(building, point);
    this.earlyRallies.delete(id);
  }

  #rallyTo(building, { t, targetId, x, y }) {
    building.rally = { targetId, x, y };
    (building.rallyPoints ??= []).push({ t, x, y });
  }

  // With several buildings selected, each unit goes to the one whose queue ends
  // first, like in the game.
  #queue(e, ids, index) {
    const sites = new Set();
    for (const id of ids) {
      const b = this.buildingById.get(id)
        ?? this.#bindBuilding(id, e.player, this.#trainSites(e.unit_id)?.map(([at]) => at), e.t);
      if (b && b.player === e.player) sites.add(b);
    }
    const name = this.objectName(e.unit_id);
    this.log.push({ t: e.t, player: e.player, kind: 'queue', name, amount: e.amount });
    if (!sites.size) return;
    const trains = this.#trainSites(e.unit_id);
    // What already came out is no longer in the queue (keeps it short).
    for (const b of sites) if (b.queue) b.queue = b.queue.filter((q) => q.t1 > e.t);
    const waiting = (b) => b.queue?.length ?? 0;
    for (let i = 0; i < e.amount; i++) {
      let building = null;
      for (const b of sites) {
        if (waiting(b) >= QUEUE_LIMIT) continue; // full: the game refuses the click (and charges nothing)
        if (!building || Math.max(e.t, b.queueEnd) < Math.max(e.t, building.queueEnd)) building = b;
      }
      if (!building) break;
      const gameTime = trains?.find(([at]) => at === building.typeId || at === SAME_BUILDING[building.typeId])?.[1];
      const trainTime = (gameTime ?? TRAIN_TIMES[name] ?? DEFAULT_TRAIN_TIME) * 1000;
      const start = Math.max(e.t, building.queueEnd);
      building.queueEnd = this.#trainedAt(`${index}:${i}`, start + trainTime, e.t);
      const [ox, oy] = formationOffset(this.units.length % 12);
      const unit = this.#addUnit(new Unit({
        id: null, player: e.player, typeId: e.unit_id,
        x: building.x + building.size / 2 + 0.5 + ox, y: building.y + building.size / 2 + 0.5 + oy,
        t: building.queueEnd, approx: true,
      }));
      this.#launch(unit);
      unit.key = `${index}:${i}`;
      unit.queuedAt = e.t;
      unit.queuedType = e.unit_id;
      this.trainedByKey.set(unit.key, unit);
      this.exits.push({ unit, t: building.queueEnd, building });
      (building.queue ??= []).push({ kind: `u${e.unit_id}`, t0: start, t1: building.queueEnd, length: trainTime, unit });
    }
  }

  // When a unit comes out: the estimate, moved inside the time its ID says it was
  // created in. What comes after it in the queue moves along (a queue that waited
  // for houses, for instance).
  #trainedAt(key, estimate, queuedAt) {
    const span = this.createdIn?.get(this.plannedKeys.get(key));
    if (!span) return estimate;
    const t = Math.min(Math.max(estimate, span[0]), span[1]);
    return Math.abs(t - estimate) > SPAWN_SHIFT_MS ? estimate : Math.max(queuedAt, t);
  }

  // A foundation of the same type the player already has right there.
  #samePlace(e) {
    return this.buildings.find((b) => b.player === e.player && b.typeId === e.building_id
      && b.removedAt > e.t && b.x === e.x && b.y === e.y) ?? null;
  }

  // Position of this BUILD in a shift-queue by the same group: 0 for the first
  // (or a lone order), then 1, 2... Clicks on an existing foundation don't count.
  #queuedBuild(e, ids, samePlace) {
    const key = `${e.player}:${[...ids].sort((a, b) => a - b).join(',')}`;
    const last = this.lastBuild;
    // Replays parsed since December 2026 say which ones were Shift-queued;
    // older ones are guessed by how close together they come.
    this.shiftFlags ??= this.data.timeline.some((x) => x.queued);
    const queued = this.shiftFlags ? !!e.queued : e.t - (last?.t ?? -Infinity) <= BUILD_QUEUE_GAP_MS;
    if (last && last.key === key && queued) {
      last.t = e.t;
      return samePlace ? -1 : ++last.k;
    }
    this.lastBuild = { key, t: e.t, k: 0 };
    return 0;
  }

  // Half the tiles a building takes each way. A straight gate is one tile
  // thick: centred on a tile across, on an edge along.
  #footprint({ x, y, size, typeId }) {
    const gate = size > 1 && /Gate/.test(this.objectName(typeId));
    return {
      reachX: gate && x % 1 !== 0 && y % 1 === 0 ? 0.5 : size / 2,
      reachY: gate && y % 1 !== 0 && x % 1 === 0 ? 0.5 : size / 2,
    };
  }

  #build(e, samePlace = null) {
    if (samePlace) return samePlace;
    const building = this.#addBuilding({ player: e.player, typeId: e.building_id, x: e.x, y: e.y, t: e.t });
    building.variant = e.variant; // houses: which of their looks
    // Nothing can be placed on a tree: it had been cut down.
    if (!this.dry) {
      for (const r of this.#resourcesUnder(building)) {
        if (r.remaining <= 0 || r.category === 'fish' || r.category === 'relic') continue;
        r.remaining = 0;
        r.depletedAt = e.t;
        if (r.category === 'tree') this.#felled(r);
      }
    }
    // A gate goes on top of the player's wall and replaces those segments (no rubble).
    if (/Gate/.test(this.objectName(e.building_id))) {
      const { reachX, reachY } = this.#footprint(building);
      for (const w of this.buildings) {
        if (w === building || w.player !== e.player || w.removedAt <= e.t) continue;
        // A gate where one stood (the map's, or one razed before) means the old one was gone.
        const oldGate = /Gate/.test(this.objectName(w.typeId)) && Math.hypot(w.x - e.x, w.y - e.y) < 1;
        if (!oldGate && (w.size > 1 || !/Wall/.test(this.objectName(w.typeId)))) continue;
        if (oldGate || (Math.abs(w.x - e.x) <= reachX && Math.abs(w.y - e.y) <= reachY)) {
          w.removedAt = e.t;
          w.replaced = true;
        }
      }
    }
    this.log.push({ t: e.t, player: e.player, kind: 'build', name: this.objectName(e.building_id) });
    return building;
  }

  // The game creates one foundation per wall piece, with consecutive IDs from
  // the first clicked end. The builders walk to the nearer end and raise the
  // pieces one after another; extra builders speed each piece up (+1/3 each,
  // as for any building). What is left when they get other orders stays a
  // foundation (see #settleWalls).
  // When a villager is done with the wall or the building it was told to put up
  // last (null if it isn't building), and where it ends up then.
  #busyUntil(unit, t) {
    let until = null;
    let at = null;
    const line = unit.id != null ? this.wallBuilder.get(unit.id) : null;
    if (line && line.stoppedAt > t) {
      const last = line.order[line.order.length - 1];
      if (last.startT + last.buildTime > t) [until, at] = [last.startT + last.buildTime, last];
    }
    for (const g of this.afterBuild) {
      if (g.unit === unit && g.orderT >= unit.lastOrderT && g.t > t && g.t > (until ?? -Infinity)) [until, at] = [g.t, g.building];
    }
    return until == null ? null : { t: until, at };
  }

  // `busyUntil`: builders of a Shift-queued wall still building something else
  // (#busyUntil): the wall goes up after it, from where they end up.
  #wall(e, ids, busyUntil = null) {
    const tiles = wallTiles(e);
    const [x0, x1] = [Math.min(...tiles.map((p) => p.x)), Math.max(...tiles.map((p) => p.x)) + 1];
    const [y0, y1] = [Math.min(...tiles.map((p) => p.y)), Math.max(...tiles.map((p) => p.y)) + 1];
    const around = this.buildings.filter((b) => b.t <= e.t && b.removedAt > e.t
      && b.x + b.size / 2 > x0 && b.x - b.size / 2 < x1 && b.y + b.size / 2 > y0 && b.y - b.size / 2 < y1);
    const gaps = []; // tiles only a building is in the way of (see #fillWallGaps)
    const free = tiles.filter((tile) => {
      const by = this.#wallBlockers(tile, e, around);
      if (by?.length) gaps.push({ tile, by });
      return !by;
    });
    const builders = ids
      .map((id) => (this.dry ? this.unitById.get(id) : this.#resolveUnit(id, e.player, e.t, 'villager')))
      .filter((u) => u && u.removedAt > e.t);
    const pieceTime = (this.#buildSeconds(e.building_id) * 1000 * 3) / (Math.max(1, builders.length) + 2);
    const busy = builders.map((u) => busyUntil?.get(u.id)).filter(Boolean);
    const startAt = Math.max(e.t, ...busy.map((b) => b.t));
    const placed = [];
    for (const tile of free) {
      placed.push(this.#addBuilding({
        player: e.player, typeId: e.building_id, x: tile.x + 0.5, y: tile.y + 0.5, t: e.t, buildTime: pieceTime,
      }));
    }
    if (!placed.length) return null;
    const from = busy.length ? busy.reduce((a, b) => (b.t > a.t ? b : a)).at : builders[0]?.positionAt(e.t);
    const near = (b) => (from ? Math.hypot(b.x - from.x, b.y - from.y) : 0);
    const order = from && near(placed[placed.length - 1]) < near(placed[0]) ? [...placed].reverse() : placed;
    const walk = from ? (near(order[0]) / Math.max(0.1, builders[0].speed)) * 1000 : 0;
    order.forEach((b, i) => {
      b.startT = startAt + walk + i * pieceTime;
    });
    const entry = { t: e.t, player: e.player, kind: 'build', name: this.objectName(e.building_id), segments: placed.length };
    this.log.push(entry);
    const line = { player: e.player, t: e.t, startAt, placed, order, gaps, entry, builders: new Set(), stoppedAt: Infinity, before: null };
    for (const b of placed) b.line = line;
    for (const u of builders) {
      if (u.id == null) continue;
      line.builders.add(u.id);
      // Still on the wall before this one: leaving this one leaves that one too (#leaveWall).
      const before = busyUntil?.has(u.id) ? this.wallBuilder.get(u.id) : null;
      if (before) (line.before ??= new Map()).set(u.id, before);
      this.wallBuilder.set(u.id, line);
    }
    this.wallLines.push(line);
    return order[order.length - 1];
  }

  // The game puts no wall piece on a tile with a resource, a building or the
  // same wall of that player. Stone goes over a palisade, and other players'
  // walls don't count (measured: tasks/done/28-datos-exactos-del-juego.md).
  // `around`: the buildings standing near the wall. Null if the tile is free,
  // else the buildings on it: none if it is a resource or the same wall.
  #wallBlockers({ x, y }, e, around) {
    const cx = x + 0.5;
    const cy = y + 0.5;
    const cell = this.resourceGrid.get(cellKey(Math.floor(cx / GRID_CELL), Math.floor(cy / GRID_CELL))) ?? [];
    if (cell.some((r) => r.remaining > 0 && Math.floor(r.x) === x && Math.floor(r.y) === y)) return [];
    const by = [];
    for (const b of around) {
      if (Math.abs(b.x - cx) >= b.size / 2 || Math.abs(b.y - cy) >= b.size / 2) continue;
      if (b.size <= 1 && WALL_NAME.test(this.objectName(b.typeId))) {
        if (b.player === e.player && b.typeId === e.building_id && !this.#retireUnderStone(b, e.t)) return [];
      } else if (!/Gate/.test(this.objectName(b.typeId))) by.push(b);
    }
    return by.length ? by : null;
  }

  // Walls drawn over a building that, as it turned out later (#estimateRazed,
  // #clearBuiltOver), had fallen by then: the missing pieces go up along with
  // the one next to them. They get no ID.
  #fillWallGaps() {
    for (const line of this.wallLines) {
      const built = [...line.placed];
      for (const { tile, by } of line.gaps) {
        if (by.some((b) => b.removedAt > line.t)) continue;
        const x = tile.x + 0.5;
        const y = tile.y + 0.5;
        const next = built.reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a));
        if (next.removedAt < Infinity && next.removedAt <= next.startT) continue; // only planned, then deleted
        const b = this.#addBuilding({ player: line.player, typeId: next.typeId, x, y, t: line.t, buildTime: next.buildTime });
        b.startT = next.startT;
        if (next.pausedAt != null) b.pausedAt = next.pausedAt;
        b.line = line;
        line.placed.push(b);
        line.entry.segments++;
      }
    }
  }

  // A palisade replaced by stone that was gone by `t`: the tile is free again.
  // It goes now, so that later clicks there are on the new one; the rest go at
  // the end (#settleWalls). False if it still stands.
  #retireUnderStone(palisade, t) {
    for (const line of this.wallLines) {
      if (line.player !== palisade.player || line.t < palisade.t) continue;
      for (const b of line.placed) {
        const done = b.startT + b.buildTime;
        if (b.typeId === palisade.typeId || b.x !== palisade.x || b.y !== palisade.y) continue;
        if (b.removedAt > t || done >= b.removedAt || done > line.stoppedAt) continue;
        palisade.removedAt = done;
        palisade.replaced = true;
        return true;
      }
    }
    return false;
  }

  #leaveWall(id, t) {
    let line = this.wallBuilder.get(id);
    this.wallBuilder.delete(id);
    while (line) {
      line.builders.delete(id);
      if (line.builders.size === 0) line.stoppedAt = Math.min(line.stoppedAt, t);
      line = line.before?.get(id);
    }
  }

  #bindLine(line, firstId) {
    line.placed.forEach((b, i) => {
      const id = firstId + i;
      if (b.id != null || this.buildingById.has(id) || this.unitById.has(id)) return;
      b.id = id;
      this.#nameBuilding(id, b);
    });
    this.#anchor(firstId, line.t);
  }

  // Unknown IDs the player deleted within `ms` of this DELETE.
  #deleteBurst(index, ms = 1000) {
    const timeline = this.data.timeline;
    const e = timeline[index];
    // Other players' commands can fall in between: scan by time, not by position.
    let first = index;
    while (first > 0 && e.t - timeline[first - 1].t <= ms) first--;
    const unknown = new Set();
    for (let i = first; i < timeline.length && timeline[i].t - e.t <= ms; i++) {
      const o = timeline[i];
      if (o.type !== 'DELETE' || o.player !== e.player) continue;
      for (const id of o.object_ids ?? []) {
        if (!this.buildingById.has(id) && !this.unitById.has(id)) unknown.add(id);
      }
    }
    return unknown;
  }

  // Deleting a wall's foundations sends one DELETE per piece, with IDs the
  // engine never saw. The ones sent together (same player, within a second,
  // consecutive IDs) go to that player's latest wall with exactly that many
  // pieces, none of them bound yet.
  #bindDeletedWall(unknown, e) {
    const sorted = [...unknown].sort((a, b) => a - b);
    if (sorted.length < 2 || sorted[sorted.length - 1] - sorted[0] !== sorted.length - 1) return;
    const line = this.wallLines.findLast((l) => l.player === e.player && l.t <= e.t
      && l.placed.length === sorted.length && l.placed.every((b) => b.id == null && b.removedAt > e.t));
    if (line) this.#bindLine(line, sorted[0]);
  }

  // Wall pieces the builders never reached stay foundations, unless a villager
  // was sent to one of them later (helpStart). One half built when they left
  // stays half built.
  #settleWalls() {
    for (const line of this.wallLines) {
      for (const b of line.order) {
        const scheduled = b.startT;
        // Deleting a piece also ends the work on it.
        if (scheduled >= Math.min(line.stoppedAt, b.removedAt)) b.startT = b.helpStart ?? Infinity;
        else {
          b.startT = Math.min(scheduled, b.helpStart ?? Infinity);
          if (scheduled + b.buildTime > line.stoppedAt && b.helpStart == null) b.pausedAt = line.stoppedAt;
        }
      }
      // Every piece deleted before it was started: the wall was only planned.
      if (line.placed.every((b) => b.removedAt < Infinity && b.removedAt <= b.startT)) line.entry.cancelled = true;
    }
    // Stone finished over the player's own palisade takes its place.
    const palisades = new Map();
    const tileOf = (b) => `${b.player}:${Math.floor(b.x)},${Math.floor(b.y)}`;
    for (const b of this.buildings) {
      if (b.size > 1 || !/Palisade/.test(this.objectName(b.typeId))) continue;
      if (!palisades.has(tileOf(b))) palisades.set(tileOf(b), []);
      palisades.get(tileOf(b)).push(b);
    }
    for (const line of this.wallLines) {
      const resigned = this.resignedAt.get(line.player) ?? Infinity;
      for (const b of line.placed) {
        const done = b.pausedAt != null ? Infinity : b.startT + b.buildTime;
        if (done > resigned) continue;
        for (const under of palisades.get(tileOf(b)) ?? []) {
          if (under.typeId === b.typeId || under.t > b.t || done >= Math.min(under.removedAt, b.removedAt)) continue;
          under.removedAt = done;
          under.replaced = true;
        }
      }
    }
    // A building deleted before it was finished (a foundation) leaves no rubble.
    for (const b of this.buildings) {
      const finished = b.pausedAt != null ? Infinity : b.startT + b.buildTime;
      if (b.removedAt < finished) b.replaced = true;
    }
  }

  #stopGathering(unit, t) {
    if (t != null) unit.stopActivity(t);
    this.gatherers.delete(unit);
  }

  /** Closest resource of the same kind that still has something left. */
  #nextResource(from, unit) {
    let only = null;
    if (from.category === 'fish') {
      const end = unit.path[unit.path.length - 1];
      only = (r) => this.#canGather(unit, r) && this.#getsTo(unit, { x: end.x1, y: end.y1 }, r, FISH_REACH);
    }
    return this.#resourceNear(from.x, from.y, [from.category], RETARGET_RADIUS, only);
  }

  // Runs the gathering estimate up to time `to`, one game second at a time.
  // Called before each command so retarget walks stay in chronological order.
  #advanceGathering(to) {
    while (this.simT + GATHER_STEP_MS <= to) {
      this.simT += GATHER_STEP_MS;
      const now = this.simT;
      this.#updateObstacles(now);
      if (this.exits.length && this.exits.some((g) => g.t <= now)) {
        const ready = this.exits.filter((g) => g.t <= now);
        this.exits = this.exits.filter((g) => g.t > now);
        ready.forEach((g, i) => this.#leaveBuilding(g, now, i));
      }
      if (this.afterBuild.length && this.afterBuild.some((g) => g.t <= now)) {
        const ready = this.afterBuild.filter((g) => g.t <= now);
        this.afterBuild = this.afterBuild.filter((g) => g.t > now);
        for (const g of ready) {
          if (g.unit.lastOrderT > g.orderT || g.unit.removedAt <= now) continue; // ordered elsewhere meanwhile
          if (g.unit.shiftQueue?.length && this.#nextQueued(g.unit, now)) continue;
          if (g.farm) {
            const farm = this.#freeFarm(g.building, g.unit, now);
            // Taken, and no free one finished: like in the game, it goes on to build
            // the nearest farm still going up (several queued with Shift), to farm it.
            const next = farm === g.building && this.#farmTaken(farm, g.unit, now)
              ? this.#foundationNear(g.unit, g.building, now, (b) => this.objectName(b.typeId) === 'Farm') : null;
            if (next) {
              this.#approach(g.unit, now, next, next.size / 2 + MELEE_STOP, 0);
              this.#buildThen(g.unit, next, now);
              continue;
            }
            // Onto it (it built it from the side).
            this.#approach(g.unit, now, farm, MELEE_STOP, 0);
            this.#farm(g.unit, farm, now);
            continue;
          }
          if (g.trap) {
            this.#fishTrap(g.unit, g.building, now);
            continue;
          }
          const r = g.kinds && this.#resourceNear(g.building.x, g.building.y, g.kinds, DROP_SITE_REACH);
          if (r) {
            g.unit.moveTo(now, r.x, r.y);
            this.gatherers.set(g.unit, r);
            g.unit.startActivity(now, r.category);
            continue;
          }
          // Like in the game, a builder with nothing to gather there goes on to
          // the nearest unfinished building of its player.
          const next = this.#foundationNear(g.unit, g.building, now);
          if (next) {
            this.#approach(g.unit, now, next, next.size / 2 + MELEE_STOP, 0);
            this.#buildThen(g.unit, next, now);
          }
        }
      }
      if (this.landings.length && this.landings.some((g) => g.t <= now)) {
        const ready = this.landings.filter((g) => g.t <= now);
        this.landings = this.landings.filter((g) => g.t > now);
        for (const { carrier, orderT, landing } of ready) {
          // Two orders can have the same time: the landing has to be the last one's.
          if (carrier.lastOrderT === orderT && carrier.landing === landing && carrier.removedAt > now) this.#disembark(carrier, now);
        }
      }
      if (this.boarding.length) this.#boardWaiting(now);
      if (this.traders.size) this.#tradeOn(now);
      for (const [unit, resource] of this.gatherers) {
        if (unit.removedAt <= now) {
          this.gatherers.delete(unit);
          continue;
        }
        const resigned = this.resignedAt.get(unit.player);
        if (resigned != null && resigned <= now) {
          this.gatherers.delete(unit);
          unit.stopActivity(now);
          continue;
        }
        const animal = resource.animal;
        if (resource.remaining <= 0 || (animal && animal.removedAt <= now)) {
          const next = animal ? this.#nextAnimal(resource, unit, now) : this.#nextResource(resource, unit);
          if (next && !next.animal) this.#gather(unit, next, now);
          else if (next) {
            this.gatherers.set(unit, next);
            this.#approach(unit, now, next.animal.positionAt(now), MELEE_STOP, this.#eatersOf(next, unit));
            this.#hunt(unit, next, now);
          } else {
            this.gatherers.delete(unit);
            unit.stopActivity(now);
          }
          continue;
        }
        const at = unit.positionAt(now);
        const spot = animal ? animal.positionAt(now) : resource;
        // An animal is brought down first: hunters shoot from their range, then eat.
        const alive = animal && resource.hp > 0;
        const reach = alive && resource.kind === 'hunt' ? this.#huntRange() : resource.category === 'fish' ? FISH_REACH : GATHER_REACH;
        if (Math.hypot(at.x - spot.x, at.y - spot.y) > reach) {
          // Arrived but the animal had moved on (lured or pushed): follow it.
          if (animal && !at.moving) this.#approach(unit, now, spot, MELEE_STOP, this.#eatersOf(resource, unit));
          continue; // still walking
        }
        if (alive) {
          resource.hp -= this.#huntDamage(resource) * (GATHER_STEP_MS / 1000);
          this.#provoke(resource, unit);
          if (resource.hp <= 0) this.#downed(resource, now);
          continue;
        }
        const job = unit.activities[unit.activities.length - 1];
        if (job?.route === undefined && DROP_OFF[job?.kind] && unit.nav && unit.nav !== this.nav.water) this.#planTrip(unit, job, at, now);
        const rate = this.gatherRate(unit.player, animal ? resource.kind : resource.category, now - (now % RATE_STEP_MS), {
          own: animal ? undefined : job?.rate, trip: animal ? null : job?.trip, ship: !animal && resource.category === 'fish' && this.isShip(unit.typeId),
        });
        resource.remaining -= rate * (GATHER_STEP_MS / 1000);
        if (resource.category === 'tree' && resource.cutAt > now) resource.cutAt = now;
        const { left } = resource;
        if (left && (resource.remaining <= 0 || !left.length || now - left[left.length - 2] >= MINE_LOG_MS)) {
          left.push(now, Math.max(0, resource.remaining));
        }
        if (animal) {
          resource.eatenAt = now;
          animal.killedAt = Math.min(animal.killedAt, now); // without the game's data: when first eaten
        }
        if (resource.remaining <= 0) {
          resource.depletedAt = now;
          if (resource.category === 'tree') this.#felled(resource);
          if (animal) animal.removedAt = Math.min(animal.removedAt, now);
        }
      }
      if (this.chases.size) this.#chaseHunters(now);
      if (this.newFarmers.length) {
        this.newFarmers = this.newFarmers.filter(({ unit, work }) => {
          if (work.t1 <= now || unit.removedAt <= now) return false;
          const at = unit.positionAt(now);
          if (!at.moving) this.#planTrip(unit, work, at, now);
          return at.moving;
        });
      }
      this.#rotCarcasses(now);
      this.#landShots(now);
      if (this.groundFire.size) this.#fireAtGround(now);
      if (!this.dry && now % COMBAT_STEP_MS === 0) this.#autoFight(now);
    }
  }

  /**
   * Attack ground: it walks into range of the clicked point and shoots there
   * until told something else, or until `tree` falls if it was clicked
   * (#fireAtGround). False for what doesn't shoot.
   */
  #groundFire(unit, e, i, tree = null) {
    const type = this.#upgradedType(unit, e.t);
    const data = this.game?.units?.[type];
    if (!RANGED_CLASSES.has(data?.class) || !(data.range > 0)) return false;
    // A point off the map (a malformed replay) would make #fellAround endless.
    const size = this.data.map?.size ?? 0;
    if (!(e.x >= 0 && e.y >= 0 && e.x <= size && e.y <= size)) return false;
    const range = Math.max(MELEE_STOP, this.attributeAt(unit.player, type, 'range', e.t) ?? data.range);
    this.#approach(unit, e.t, { x: e.x, y: e.y }, Math.max(MELEE_STOP, range - GROUND_FIRE_MARGIN), i);
    unit.startActivity(e.t, 'attack');
    if (tree) unit.activities[unit.activities.length - 1].clearing = true; // no fight (#estimateFalls)
    this.groundFire.set(unit, { t: e.t, x: e.x, y: e.y, range, tree });
    const shots = this.groundShots.get(unit) ?? this.groundShots.set(unit, []).get(unit);
    shots.push({ t: e.t, x: e.x, y: e.y });
    return true;
  }

  // One step of the shooting at the ground: once in range, a shot each reload
  // (the game's, with upgrades). See #land for what it does there.
  #fireAtGround(now) {
    for (const [unit, g] of this.groundFire) {
      if (unit.lastOrderT > g.t || unit.removedAt <= now || unit.activityAt(now) !== 'attack'
        || (this.resignedAt.get(unit.player) ?? Infinity) <= now) {
        this.groundFire.delete(unit);
        continue;
      }
      if (g.tree && g.tree.remaining <= 0) {
        this.groundFire.delete(unit);
        const at = unit.positionAt(now);
        if (at.moving) unit.moveTo(now, at.x, at.y);
        unit.stopActivity(now);
        continue;
      }
      const at = unit.positionAt(now);
      if (at.moving || Math.hypot(at.x - g.x, at.y - g.y) > g.range + GROUND_FIRE_MARGIN) continue;
      const shotT = this.#nextShot(unit, now);
      if (shotT <= now) this.#loose(unit, unit.positionAt(shotT), g, null, shotT);
    }
  }

  // When siege shoots next, standing at `now`: once it got there, was told to, and (a
  // trebuchet) unpacked, its first shot takes the time of its blow; then one each reload.
  #nextShot(unit, now) {
    const seg = unit.segmentAt(now);
    const there = seg.t0 + (Math.hypot(seg.x1 - seg.x0, seg.y1 - seg.y0) / Math.max(0.1, seg.speed)) * 1000;
    let from = Math.max(there, unit.workAt(now)?.t0 ?? now);
    if (unit.typeId === TREBUCHET_PACKED) from = unit.setUp(Math.min(now, from), true);
    const lead = this.#shotData(this.#gunType(unit, now))?.lead ?? SWING_LEAD_MS;
    const last = unit.volleys?.at(-1)?.t ?? -Infinity;
    return Math.max(from + lead, last + this.#reloadMs(unit, now), now - COMBAT_STEP_MS + 1);
  }

  /**
   * Siege shooting at `target` (a unit or a building) in the last COMBAT_STEP_MS: a
   * shot leaves each reload (#nextShot) while its target is between its shortest and
   * its longest range. What it does is for when and
   * where it lands (#landShots). `auto`: nobody told it to; then it holds its fire with its
   * own side in the blast, as in the game.
   */
  #shoot(u, target, reach, now, auto = false) {
    const type = this.#gunType(u, now);
    const { min, area } = this.#combatType(type);
    if (u.positionAt(now).moving || u.activityAt(now) !== 'attack') return;
    const period = this.#reloadMs(u, now);
    const building = !(target instanceof Unit);
    for (let shotT = this.#nextShot(u, now); shotT <= now; shotT += period) {
      const from = u.positionAt(shotT);
      const at = building ? target : target.positionAt(shotT);
      const d = Math.hypot(at.x - from.x, at.y - from.y) - (building ? target.size / 2 : 0);
      if (d > reach + 1 || d < min) return;
      if (auto && area && this.#near(at.x, at.y, area).some((o) => !this.#enemies(u.player, o.player))) return;
      this.#loose(u, from, building ? facing(from, target) : at, target, shotT);
    }
  }

  // One shot on its way: what it hits is seen when it lands, and the renderer shows this same one (volleysAt).
  #loose(u, from, at, target, t) {
    const type = this.#gunType(u, t);
    let { x, y } = at;
    if (this.#combatType(type).pierces) {
      // A bolt goes on through whoever it hits, as far as it reaches.
      const d = Math.hypot(x - from.x, y - from.y);
      const k = d > 0 ? Math.max(1, this.#reach(u, t) / d) : 1;
      if (target instanceof Unit) [x, y] = [from.x + (x - from.x) * k, from.y + (y - from.y) * k];
    }
    const flight = flightMs(Math.hypot(x - from.x, y - from.y), this.#shotKind(type), this.#shotData(type));
    const v = { t, x0: from.x, y0: from.y, x1: x, y1: y, target };
    (u.volleys ??= []).push(v);
    this.inFlight.push({ u, type, v, lands: t + flight });
  }

  // Siege's shots landing by now. They hit who is there then, whoever they were aimed
  // at: whoever walked away in time is safe. A blast hurts all within its radius, its
  // own side's units too (the game's; and brings trees down if it is an onager's:
  // that's how they open a way through a forest; the wood is lost, estimated). A
  // bolt goes through all the enemies on its way, at half its damage but for its target.
  #landShots(now) {
    if (!this.inFlight.length) return;
    const due = this.inFlight.filter((s) => s.lands <= now).sort((a, b) => a.lands - b.lands);
    if (!due.length) return;
    this.inFlight = this.inFlight.filter((s) => s.lands > now);
    for (const { u, type, v, lands } of due) {
      const t = Math.max(lands, now - GATHER_STEP_MS + 1); // damage is noted down in order
      const { area, pierces } = this.#combatType(type);
      const { target } = v;
      // #hit counts part of a shot each step: this many make a whole one.
      const reload = this.#stats(u.player, type, t)?.reload ?? this.game.units[type]?.reload;
      const whole = (Math.max(MIN_RELOAD, reload ?? MIN_RELOAD) * 1000) / COMBAT_STEP_MS;
      const strike = (o, share = 1) => {
        this.#hit(u, o, t, whole * share, true);
        if (o instanceof Unit && this.#enemies(u.player, o.player)) o.struck = { by: u, t };
      };
      if (this.#fellsTrees(type)) this.#fellAround(v.x1, v.y1, area, t);
      if (pierces && !(target && !(target instanceof Unit))) {
        const dx = v.x1 - v.x0;
        const dy = v.y1 - v.y0;
        const long = Math.hypot(dx, dy) || 1;
        for (const o of this.#near((v.x0 + v.x1) / 2, (v.y0 + v.y1) / 2, long / 2, t)) {
          if (!this.#enemies(u.player, o.player)) continue;
          const at = o.positionAt(t);
          const along = ((at.x - v.x0) * dx + (at.y - v.y0) * dy) / long;
          const off = Math.abs((at.x - v.x0) * dy - (at.y - v.y0) * dx) / long;
          if (along > 0 && along <= long && off <= this.#combatType(o.typeAt(t)).room + BOLT_WIDTH) strike(o, o === target ? 1 : PIERCED_SHARE);
        }
        continue;
      }
      if (!area && target) {
        if (target.removedAt > t && !(target instanceof Unit && (target.hiddenAt(t)
          || Math.hypot(target.positionAt(t).x - v.x1, target.positionAt(t).y - v.y1) > this.#combatType(target.typeAt(t)).room + DODGE_SLACK))) strike(target);
        continue;
      }
      for (const o of this.#near(v.x1, v.y1, area, t)) if (o !== u) strike(o);
      for (const b of this.buildings) {
        if (Math.abs(b.x - v.x1) > area + b.size / 2 || Math.abs(b.y - v.y1) > area + b.size / 2) continue;
        if (b.startT > t || b.removedAt <= t || !this.#enemies(u.player, b.player) || !this.game.buildings?.[b.typeId]?.hp) continue;
        strike(b);
      }
    }
  }

  // Players' units within `radius` of (x, y), by their edge, at t (the last fight step's by default).
  #near(x, y, radius, t = null) {
    const g = this.fightGrid;
    const out = [];
    const look = (o, at) => {
      if (Math.hypot(at.x - x, at.y - y) <= radius + this.#combatType(o.typeId).room) out.push(o);
    };
    if (!g) {
      const when = t ?? this.simT;
      for (const o of this.#aliveAt(when)) if (!o.hiddenAt(when)) look(o, o.positionAt(when));
      return out;
    }
    // The grid is a step old: whoever was a little farther may have got here since.
    const reach = radius + NEAR_SLACK;
    const n = g.n;
    const cell = (v) => Math.min(n - 1, Math.max(0, Math.floor(v / 8)));
    for (let gx = cell(x - reach); gx <= cell(x + reach); gx++) {
      for (let gy = cell(y - reach); gy <= cell(y + reach); gy++) {
        if (!g.mask[gx * n + gy]) continue;
        for (let side = 0; side < this.sideNumbers.length; side++) {
          for (const { u: o, at } of g.cells[side * n * n + gx * n + gy]) {
            if (t == null) look(o, at);
            else if (o.removedAt > t && !o.hiddenAt(t)) look(o, o.positionAt(t));
          }
        }
      }
    }
    return out;
  }

  // What shoots: an unpacked trebuchet is another unit for the game.
  #gunType(u, t) {
    const type = u.typeAt(t);
    return type === TREBUCHET_PACKED && this.game?.units?.[TREBUCHET_UNPACKED] ? TREBUCHET_UNPACKED : type;
  }

  // What it takes hits as.
  #bodyType(u, t) {
    return u.setups && this.game?.units?.[TREBUCHET_UNPACKED]?.hp && u.setupAt(t).open ? TREBUCHET_UNPACKED : u.typeAt(t);
  }

  // Infantry riding in a ram: each makes it faster and hit buildings harder, as in the game.
  #ramCrew(unit, t) {
    let n = 0;
    if (unit.inside && RAM.test(this.objectName(unit.typeId))) {
      for (const x of unit.inside) if (x.t0 <= t && t < x.t1 && x.unit.removedAt > t && this.game?.units?.[x.unit.typeAt(t)]?.class === INFANTRY_CLASS) n++;
    }
    return n;
  }

  // Whether what a unit type throws brings trees down.
  #fellsTrees(typeId) {
    return this.game?.units?.[typeId]?.blast?.[1] <= FELLS_TREES;
  }

  /**
   * Orders that show a way opened through the woods: a click on a tree is an
   * order on that tree, so a walk ordered onto its tile means it wasn't there
   * any more. Who felled it may be shots the engine didn't have (positions are
   * estimates). Only those with another one near: see OPENED_PAIR_REACH.
   * Returns a set of orders (timeline entries).
   */
  #openedWood() {
    const trees = new Set();
    for (const r of this.resources) if (r.category === 'tree') trees.add(cellKey(Math.floor(r.x), Math.floor(r.y)));
    // Two in the same cell are near enough: only one alone in its own looks around.
    const side = OPENED_PAIR_REACH * Math.SQRT1_2;
    const cells = new Map();
    const found = [];
    for (const e of this.data.timeline) {
      if (e.type !== 'MOVE' && e.type !== 'DE_ATTACK_MOVE' && e.type !== 'PATROL') continue;
      if (!(e.x >= 0 && e.y >= 0) || !trees.has(cellKey(Math.floor(e.x), Math.floor(e.y)))) continue;
      found.push(e);
      const key = cellKey(Math.floor(e.x / side), Math.floor(e.y / side));
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(e);
    }
    return new Set(found.filter((e) => {
      const cx = Math.floor(e.x / side);
      const cy = Math.floor(e.y / side);
      if (cells.get(cellKey(cx, cy)).length > 1) return true;
      for (let gx = cx - 2; gx <= cx + 2; gx++) {
        for (let gy = cy - 2; gy <= cy + 2; gy++) {
          if (cells.get(cellKey(gx, gy))?.some((o) => o !== e && Math.hypot(o.x - e.x, o.y - e.y) <= OPENED_PAIR_REACH)) return true;
        }
      }
      return false;
    }));
  }

  // Since somebody has what fells trees: one finished its upgrade, or the map gave it.
  #treesFall(now) {
    if (this.fellersOut) return true;
    this.fellersOut = this.researches.some((r) => r.t1 <= now && r.t1 <= (this.resignedAt.get(r.player) ?? Infinity) && this.game?.techs?.[r.techId]?.up?.some(([, to]) => this.#fellsTrees(to)))
      || this.units.some((u) => u.player > 0 && u.spawnT <= now && this.#fellsTrees(u.typeId));
    return this.fellersOut;
  }

  // Trees within `radius` of (x, y) go down at once.
  #fellAround(x, y, radius, now) {
    const reach = Math.ceil(radius / GRID_CELL) + 1;
    const cx = Math.floor(x / GRID_CELL);
    const cy = Math.floor(y / GRID_CELL);
    for (let gx = cx - reach; gx <= cx + reach; gx++) {
      for (let gy = cy - reach; gy <= cy + reach; gy++) {
        for (const r of this.resourceGrid.get(cellKey(gx, gy)) ?? []) {
          if (r.category !== 'tree' || r.remaining <= 0) continue;
          // From the middle of its tile: a tree takes the whole tile.
          if (Math.hypot(Math.floor(r.x) + 0.5 - x, Math.floor(r.y) + 0.5 - y) > radius) continue;
          r.remaining = 0;
          r.depletedAt = now;
          this.#felled(r);
        }
      }
    }
  }

  // A tree cut down leaves its tile open.
  #felled({ x, y }) {
    if (!this.nav) return;
    const i = Math.floor(y) * this.nav.land.size + Math.floor(x);
    for (const grid of [this.nav.land, ...this.openGates.values()]) grid.clearWood(i);
  }

  // What a unit type is in a fight: whether it is a ship, whether it shoots far
  // enough to fight from land to water (`far`), and whether it fights on its own
  // (soldiers and warships; not villagers, trade carts, monks, transports or
  // demolition ships, which blow up with their first hit). Cached per type.
  #combatType(typeId) {
    this.combatTypes ??= new Map();
    let c = this.combatTypes.get(typeId);
    if (!c) {
      const cls = this.game?.units?.[typeId]?.class;
      const military = typeId != null && this.#kindOf({ typeId }) === 'military';
      const data = this.game?.units?.[typeId];
      const area = data?.range > 0 && data.blast?.[1] <= HURTS_NEARBY ? data.blast[0] : 0;
      const pierces = cls === SCORPION_CLASS;
      c = {
        // Siege whose shots are followed until they land (#shoot): a blast, a bolt that
        // goes through several, or a trebuchet's boulder. `min`: too near for it.
        area,
        pierces,
        shoots: data?.atk?.length > 0 && (area > 0 || pierces || typeId === TREBUCHET_PACKED || typeId === TREBUCHET_UNPACKED),
        min: data?.min ?? 0,
        heals: this.game?.units?.[typeId]?.heals ?? 0,
        ship: this.isShip(typeId),
        far: RANGED_CLASSES.has(cls) && (this.game?.units?.[typeId]?.range ?? RANGED_STOP) >= COAST_REACH,
        room: this.game?.units?.[typeId]?.r || DEFAULT_ROOM,
        // Petards and demolition ships: no time between hits in the game's data, there is only one.
        blast: this.game?.units?.[typeId]?.reload === 0 && this.game.units[typeId].atk?.length > 0,
        // Siege shoots on its own too, except what is only for buildings.
        fighter: military && cls != null && cls !== MONK_CLASS
          && !BUILDINGS_ONLY.test(this.objectName(typeId)),
      };
      this.combatTypes.set(typeId, c);
    }
    return c;
  }

  // Players' units out and alive at `now`, kept up as the simulation moves on
  // (now only grows): new units wait until they come out.
  #aliveAt(now) {
    const a = (this.aliveCache ??= { waiting: [], alive: [] });
    if (this.newUnits.length) {
      for (const u of this.newUnits) if (u.player > 0) a.waiting.push(u);
      this.newUnits = [];
    }
    const still = [];
    for (const u of a.waiting) {
      if (u.removedAt <= now || u.dequeued) continue;
      if (u.spawnT <= now) {
        a.alive.push(u);
        for (const up of this.liveUps ?? []) this.#upgradeOne(u, up, now);
      } else still.push(u);
    }
    a.waiting = still;
    this.#upgradeAlive(a.alive, now);
    a.alive = a.alive.filter((u) => u.removedAt > now && u.spawnT <= now && !u.dequeued);
    return a.alive;
  }

  // Which side a player is on: their team, or alone without one.
  #side(player) {
    const team = this.playerByNumber.get(player)?.team_id ?? 0;
    return team > 1 ? team : -player;
  }

  // Every COMBAT_STEP_MS: soldiers take on enemies by their stance (see STANCES).
  // A grid of 8-tile cells per side (flat arrays, reused), and which sides
  // are in each cell, to skip the many soldiers with no enemy around.
  #autoFight(now) {
    const sides = (this.sideIndex ??= new Map(this.players.map((p) => [p.number, this.#sideIndex(p.number)])));
    const sideCount = this.sideNumbers.length;
    if (sideCount < 2) return;
    const n = Math.ceil((this.data.map?.size || 256) / 8) + 1;
    const g = (this.fightGrid ??= {
      n,
      cells: Array.from({ length: sideCount * n * n }, () => []),
      mask: new Uint16Array(n * n),
      around: new Uint8Array(sideCount * n * n),
      used: [],
    });
    for (const i of g.used) g.cells[i].length = 0;
    g.used.length = 0;
    g.mask.fill(0);
    const cellOf = (v) => Math.min(n - 1, Math.max(0, Math.floor(v / 8)));
    const crowd = (this.crowd ??= new Crowd(this.data.map?.size || 256));
    crowd.clear();
    const fighters = [];
    const everyone = [];
    const besiegers = [];
    const blasters = []; // only fight units when told to (see #combatType)
    const healers = [];
    for (const u of this.#aliveAt(now)) {
      if (u.attackQueue?.length) this.#releaseAttackQueue(u, now);
      // Not while it shoots at the ground: its last building is an earlier order.
      if (u.targets && u.activityAt(now) === 'attack' && !this.groundFire.has(u)
        && !(u.targets[u.targets.length - 1].target instanceof Unit)) besiegers.push(u);
      if (u.hidden.length && u.hiddenAt(now)) continue;

      const c = this.#combatType(u.upgrades.length ? u.typeAt(now) : u.typeId);
      const at = u.positionAt(now);
      const side = sides.get(u.player) ?? 0;
      if (c.heals && !at.moving && u.activityAt(now) !== 'attack') healers.push({ u, at, side, rate: c.heals });
      const cell = cellOf(at.x) * n + cellOf(at.y);
      const i = side * n * n + cell;
      const entry = (u.gridEntry ??= { u, at, side, cell, room: c.room, ship: c.ship, far: c.far, min: c.min });
      entry.at = at;
      entry.side = side;
      entry.cell = cell;
      entry.room = c.room;
      entry.far = c.far;
      entry.min = c.min;
      if (!g.cells[i].length) g.used.push(i);
      g.cells[i].push(entry);
      g.mask[cell] |= 1 << side;
      everyone.push(entry);
      if ((c.blast || c.shoots) && !c.fighter && u.activityAt(now) === 'attack' && !this.groundFire.has(u)) blasters.push(entry);
      if (c.fighter && (this.resignedAt.get(u.player) ?? Infinity) > now) fighters.push(entry);
    }
    const nearest = (entry, radius) => {
      const { at, side: own, ship, far, min = 0 } = entry;
      let best = null;
      let bestD = radius;
      const r = Math.ceil(radius / 8);
      const cx = cellOf(at.x);
      const cy = cellOf(at.y);
      for (let gx = Math.max(0, cx - r); gx <= Math.min(n - 1, cx + r); gx++) {
        for (let gy = Math.max(0, cy - r); gy <= Math.min(n - 1, cy + r); gy++) {
          const cell = gx * n + gy;
          if (!(g.mask[cell] & ~(1 << own))) continue;
          for (let side = 0; side < sideCount; side++) {
            if (side === own) continue;
            for (const o of g.cells[side * n * n + cell]) {
              if (o.ship !== ship && !far) continue;
              if (o.u.spared > now - SPARED_MS) continue; // it gets away (#hit)
              const d = Math.hypot(o.at.x - at.x, o.at.y - at.y);
              if (d <= bestD && d >= min) {
                best = o;
                bestD = d;
              }
            }
          }
        }
      }
      return best;
    };
    // Enemies within two cells (16 tiles, past anyone's sight).
    const lookAround = ({ cell, side }) => {
      const cx = Math.floor(cell / n);
      const cy = cell % n;
      const others = ~(1 << side);
      for (let gx = Math.max(0, cx - 2); gx <= Math.min(n - 1, cx + 2); gx++) {
        for (let gy = Math.max(0, cy - 2); gy <= Math.min(n - 1, cy + 2); gy++) if (g.mask[gx * n + gy] & others) return true;
      }
      return false;
    };
    g.around.fill(0); // per side and cell: 0 not looked at, 1 no, 2 yes
    const enemyAround = (entry) => {
      const i = entry.side * n * n + entry.cell;
      if (!g.around[i]) g.around[i] = lookAround(entry) ? 2 : 1;
      return g.around[i] === 2;
    };
    // Whoever stands, or walks up to an enemy, has that spot; the rest walk through.
    for (const entry of everyone) {
      const { u, at } = entry;
      const around = enemyAround(entry);
      if (!around && !u.targets) continue;
      if ((at.moving || !around) && u.activityAt(now) !== 'attack') continue;
      const end = u.path[u.path.length - 1];
      crowd.add(u, at.moving ? end.x1 : at.x, at.moving ? end.y1 : at.y, entry.room);
    }
    for (const ledger of this.ledgers.values()) ledger.advance(now);
    this.#attackBuildings(besiegers, now);
    for (const { u, at } of blasters) if (u.removedAt > now) this.#chase(u, at, now);
    for (const b of this.#firingBuildings(now)) {
      const side = sides.get(b.player) ?? 0;
      const fire = this.#fire(b);
      const o = b.shootAt;
      if (o?.prey) {
        if (o.t <= now && o.prey.hp > 0 && o.target.removedAt > now) {
          const at = o.target.positionAt(now);
          if (Math.hypot(at.x - b.x, at.y - b.y) <= fire.range + b.size / 2) {
            o.prey.hp -= this.#volleyDamage(b, o.prey, now) * this.#arrows(b, fire, now);
            if (o.prey.hp <= 0) this.#downed(o.prey, now);
            continue;
          }
        }
      } else if (o && o.t <= now && o.target.removedAt > now) {
        if (Math.hypot(o.target.x - b.x, o.target.y - b.y) <= fire.range + (b.size + o.target.size) / 2) {
          this.#hit(b, o.target, now, this.#arrows(b, fire, now));
          continue;
        }
      }
      const target = nearest({ at: b, side, ship: false, far: true }, fire.range + b.size / 2);
      if (target && target.u.removedAt > now) this.#hit(b, target.u, now, this.#arrows(b, fire, now));
    }
    for (const f of fighters) {
      const { u } = f;
      if (u.killedBySplash || this.groundFire.has(u)) continue; // splash victims cannot act later in this step
      if (!u.fight && !u.sweep && !enemyAround(f) && u.activityAt(now) !== 'attack') continue;
      if (u.stanceAt(now) === 'none') continue;
      this.#fight(f, nearest, now);
    }
    if (this.ledgers.size) this.#settleLosses(everyone, nearest, now);
    this.#heal(healers, sides, now);
  }

  // One COMBAT_STEP_MS of healing for everything short of hit points: units on
  // their own (Berserks, civilization bonuses) and inside a building, by a monk
  // standing near (one each, the nearest; with none in reach, a monk that isn't
  // told to stand its ground walks up to the nearest it sees that isn't
  // fighting: healing those in a fight kept alive some the game counted dead),
  // and what villagers repair. The rates are the game's, with the player's upgrades.
  #heal(healers, sides, now) {
    const rates = new Map(); // what others give it: target -> hit points a second
    for (const [unit, job] of this.repairers) {
      const { target, t } = job;
      // Sent inside, dead, or its player resigned (other orders take it off the list right away).
      if (unit.lastOrderT > t || unit.removedAt <= now || (this.resignedAt.get(unit.player) ?? Infinity) <= now) {
        this.repairers.delete(unit);
        continue;
      }
      if (target.removedAt <= now || !this.wounded.has(target)) {
        this.repairers.delete(unit);
        unit.stopActivity(now);
        continue;
      }
      const building = !(target instanceof Unit);
      const to = building ? target : target.positionAt(now);
      const at = unit.positionAt(now);
      const edge = building ? target.size / 2 : 0;
      // Corners are farther from the center than the sides.
      if (Math.hypot(at.x - to.x, at.y - to.y) <= edge * Math.SQRT2 + GATHER_REACH) {
        const full = REPAIR_RATE * (building ? 1 : REPAIR_UNIT_SHARE);
        rates.set(target, rates.has(target) ? rates.get(target) + full * REPAIR_HELPER_SHARE : full);
      } else if (!at.moving) this.#approach(unit, now, to, edge + MELEE_STOP, 0);
    }
    if (!this.wounded.size) return;

    const patients = [];
    for (const o of this.wounded) {
      if (o.removedAt <= now) this.wounded.delete(o);
      else if (healers.length && o instanceof Unit && !this.#mechanical(o.typeAt(now)) && !o.hiddenAt(now)) {
        patients.push({ o, at: o.positionAt(now), side: sides.get(o.player) ?? 0 });
      }
    }
    for (const h of healers) {
      let best = null;
      let bestD = MONK_HEAL_RANGE;
      for (const p of patients) {
        if (p.side !== h.side || p.o === h.u) continue; // a monk doesn't heal itself
        const d = Math.hypot(p.at.x - h.at.x, p.at.y - h.at.y);
        if (d <= bestD) {
          best = p;
          bestD = d;
        }
      }
      if (best) {
        rates.set(best.o, (rates.get(best.o) ?? 0) + h.rate);
        continue;
      }
      const stance = h.u.stanceAt(now);
      if (stance === 'stand' || stance === 'none') continue;
      let seen = null;
      let seenD = Math.max(MIN_SIGHT, this.game?.units?.[h.u.typeAt(now)]?.los ?? 0);
      for (const p of patients) {
        if (p.side !== h.side || p.o === h.u || p.o.activityAt(now) === 'attack') continue;
        const d = Math.hypot(p.at.x - h.at.x, p.at.y - h.at.y);
        if (d <= seenD) {
          seen = p;
          seenD = d;
        }
      }
      if (seen) this.#approach(h.u, now, seen.at, MONK_HEAL_RANGE - 1, 0, true);
    }
    for (const o of this.wounded) {
      const building = !(o instanceof Unit);
      let rate = rates.get(o) ?? 0;
      if (!building || now >= o.startT + o.buildTime) {
        rate += (this.#stats(o.player, building ? o.typeId : o.typeAt(now), now, building)?.regen ?? 0) / 60;
      }
      const home = building ? null : o.garrison?.building;
      if (home && !(home instanceof Unit) && home.removedAt > now && o.hiddenAt(now) && !this.#mechanical(o.typeAt(now))) {
        rate += this.#stats(home.player, home.typeId, now, true)?.heal ?? 0;
      }
      if (rate > 0) this.#restore(o, now, (rate * COMBAT_STEP_MS) / 1000);
    }
  }

  // Gives hit points back, at most what it lost.
  #restore(target, t, amount) {
    const lost = target.damage[target.damage.length - 1];
    const back = Math.min(amount, lost);
    target.hp += back;
    Replay.#logDamage(target, t, -back);
    if (back === lost) this.wounded.delete(target);
  }

  // Units told to attack a building (siege, soldiers or villagers) hit it once
  // there, until it falls; then they stop. Buildings without hit points in the
  // game data are left to the assault rule (#estimateRazed).
  #attackBuildings(units, now) {
    for (const u of units) {
      if (u.killedBySplash) continue;
      const b = u.targets[u.targets.length - 1].target;
      if (!b) continue;
      const at = u.positionAt(now);
      const reach = this.#reach(u, now);
      const d = Math.hypot(b.x - at.x, b.y - at.y) - b.size / 2;
      const here = !at.moving && d <= reach + 1;
      if (here && b.removedAt > now && u.typeId === TREBUCHET_PACKED) this.#nextShot(u, now); // unpacks
      if (!this.game?.buildings?.[b.typeId]?.hp) continue;
      if (b.removedAt <= now) {
        u.stopActivity(now);
        this.#nextAttack(u, now);
        continue;
      }
      if (u.hidden.length && u.hiddenAt(now)) continue;
      const c = this.#combatType(this.#gunType(u, now));
      if (d <= reach + 1) {
        if (c.shoots) this.#shoot(u, b, reach, now);
        else this.#hit(u, b, now);
      }
      if (u.removedAt <= now) continue; // blew up
      if (here && u.typeId === TREBUCHET_PACKED) continue; // packing to make room would cost it more
      if (here && d < c.min) this.#backOff(u, at, b, b.size / 2 + c.min, now);
      else if (!at.moving) this.#takeSpot(u, at, b, b.size / 2, b.size / 2 + reach, now);
    }
  }

  // What was queued behind an attack on a unit goes on once that unit is down,
  // or once the attack ran out (ATTACK_HOLD_MS) with it still up: for every
  // attacker, soldier or not, near enemies or not (#chase does it right away
  // for the soldiers it moves).
  #releaseAttackQueue(u, now) {
    const last = u.activities[u.activities.length - 1];
    if (last?.kind !== 'attack' || last.auto) return;
    const target = u.targets?.[u.targets.length - 1]?.target;
    if (!(target instanceof Unit)) return; // buildings: #attackBuildings
    if (target.removedAt > now && last.t1 > now) return;
    u.stopActivity(now);
    this.#nextAttack(u, now);
  }

  // On to what its player queued with Shift after an attack (#holdQueued), now
  // that its target fell, skipping what fell already: false if nothing is left.
  #nextAttack(u, now) {
    let next = u.attackQueue?.shift();
    const gone = (x) => (this.buildingById.get(x.target_id) ?? this.unitById.get(x.target_id))?.removedAt <= now;
    while (next && gone(next)) next = u.attackQueue.shift();
    if (!next) return false;
    u.sweep = null;
    u.fight = null;
    this.#command(u, { ...next, t: now }, 0);
    return true;
  }

  // Castles and towers told to shoot at an enemy building keep at it (in
  // #autoFight) until it falls or they get another order; any other order or a
  // stop lets them go back to the nearest enemies. Buildings without hit points
  // in the game data are left to the assault rule (#estimateRazed).
  #orderShooters(e, ids) {
    for (const id of ids) {
      const b = this.buildingById.get(id);
      if (!b || b.player !== e.player || !this.#fire(b)) continue;
      let target = e.type === 'ORDER' ? this.buildingById.get(e.target_id) : null;
      if (!target && e.type === 'ORDER' && e.x != null && !this.unitById.has(e.target_id)) {
        target = this.#enemyBuildingAt(e.player, e.x, e.y, e.t);
      }
      const hittable = target && this.#enemies(e.player, target.player) && this.game?.buildings?.[target.typeId]?.hp;
      // A town center shooting a boar so the hunters it lets out find it weak.
      const prey = !target && e.type === 'ORDER' ? this.#prey(this.unitById.get(e.target_id)) : null;
      if (b.shootAt) b.shootAt.end = e.t;
      b.shootAt = hittable ? { target, t: e.t, end: Infinity } : prey ? { target: prey.animal, t: e.t, end: Infinity, prey } : null;
      if (b.shootAt) (b.shootOrders ??= []).push(b.shootAt);
    }
  }

  // Arrows of a building's volley: its own, plus one for each unit inside, as in
  // the game (all garrisoned units count, a simplification). Capped for drawing.
  #arrows(b, fire, t) {
    let extra = 0;
    for (const x of b.inside ?? []) if (x.t0 <= t && x.t1 > t && x.unit.removedAt > t) extra++;
    return Math.min(MAX_ARROWS, fire.arrows + extra);
  }

  // Finished castles, towers and town centers standing at `now`, of players still in.
  #firingBuildings(now) {
    this.firing ??= this.buildings.filter((b) => b.player > 0 && this.#fire(b));
    if (this.firing.length !== this.firingOf) {
      // New ones placed since: look again (cheap, few buildings shoot).
      this.firing = this.buildings.filter((b) => b.player > 0 && this.#fire(b));
    }
    this.firingOf = this.firing.length;
    return this.firing.filter((b) => b.removedAt > now && now >= b.startT + b.buildTime
      && (this.resignedAt.get(b.player) ?? Infinity) > now);
  }

  /**
   * One combat step of `attacker` (a unit, or a building) on `target`: its hits
   * in COMBAT_STEP_MS, as the game works them out (per hit, each attack class
   * the target has an armour for: attack minus armour, at least 1 in all;
   * ranged ones times their accuracy), with both sides' upgrades and
   * civilization bonuses at `now`. A unit at 0 falls, but never before the
   * orders last name it (then it holds on at 1). Estimated: who hits whom is
   * the engine's guess, and positions are too. `atGround`: caught by a shot at
   * the ground, which felled its trees already.
   */
  #hit(attacker, target, now, volleys = 1, atGround = false, splash = false) {
    if (target.removedAt <= now) return; // already down in this step
    const a = this.#stats(attacker.player, attacker instanceof Unit ? this.#gunType(attacker, now) : attacker.typeId, now, !(attacker instanceof Unit));
    const building = !(target instanceof Unit);
    const t = this.#stats(target.player, building ? target.typeId : this.#bodyType(target, now), now, building);
    if (!a?.atk.size || !t) return;
    // Blows up with its one hit; orders still to come mean it hasn't yet.
    // Splash uses the same damage and loss rules, without detonating again.
    const blast = attacker instanceof Unit && this.#combatType(attacker.typeAt(now)).blast;
    if (blast && !splash) {
      if (attacker.removedAt <= now || this.#seenAt(attacker) > now) return;
      this.#kill(attacker, now);
    }
    if (!atGround && !splash && attacker instanceof Unit && this.#fellsTrees(attacker.typeAt(now))) {
      const at = building ? target : target.positionAt(now);
      this.#fellAround(at.x, at.y, this.game.units[attacker.typeAt(now)].blast[0], now);
    }
    let perHit = 0;
    for (const [cls, amount] of a.atk) {
      const armour = t.arm.get(cls);
      if (armour == null) continue;
      const crew = cls === BUILDING_ARMOUR && building && attacker instanceof Unit ? RAM_CREW_ATTACK * this.#ramCrew(attacker, now) : 0;
      perHit += Math.max(0, amount + crew - armour);
    }
    // Nothing misses a building: accuracy is for what moves.
    perHit = Math.max(1, perHit) * (building ? 1 : Math.min(100, a.acc || 100) / 100); // 0: a fire ship's flames, which don't miss
    perHit *= this.#advantage(attacker, target, now);
    if (this.#enemies(attacker.player, target.player)) target.hitBy = attacker.player; // for the military score
    if (!building && attacker instanceof Unit && !atGround && !splash) target.struck = { by: attacker, t: now };
    const hits = blast ? 1 : (COMBAT_STEP_MS / 1000 / Math.max(MIN_RELOAD, a.reload)) * volleys;
    // A building still going up has the part of its hit points built so far.
    target.hp ??= building ? t.hp * Math.max(0.1, Math.min(1, (now - target.startT) / Math.max(1, target.buildTime))) : t.hp;
    const before = target.hp;
    target.hp -= perHit * hits;
    // Alive in a later order: it gets away this time.
    // So does one more than its player lost by then, as the game counted them.
    const ledger = building ? null : this.#ledgerOf(target);
    const ship = !building && this.#combatType(target.typeId).ship;
    const floor = t.hp * SPARED_SHARE;
    if (target.hp < floor && (this.#seenAt(target) >= now || (ledger && !ledger.open) || (ship && !this.#canSink(target.player, now)))) {
      target.hp = Math.min(before, floor);
      if (!building) target.spared = now;
    }
    // Others may still be hitting it in the step it falls: nothing more to lose.
    Replay.#logDamage(target, now, Math.max(0, before) - Math.max(0, target.hp));
    if (target.damage) this.wounded.add(target);
    if (target.hp <= 0) {
      if (building) {
        target.removedAt = now;
        target.razed = true;
        target.razedBy = attacker.player;
      } else {
        this.#kill(target, now);
        if (splash) target.killedBySplash = true;
      }
    }
    if (blast && !splash) this.#blastAround(attacker, target, now);
  }

  // Use the game's radius around the source. As with ground attacks, only
  // enemies are hit: these estimated positions don't model friendly fire.
  #blastAround(attacker, direct, now) {
    const radius = this.game?.units?.[attacker.typeAt(now)]?.blast?.[0];
    if (!(radius > 0)) return;
    const { x, y } = attacker.positionAt(now);
    const enemy = (o) => o !== direct && o.removedAt > now && this.#enemies(attacker.player, o.player);
    for (const u of this.#aliveAt(now)) {
      if (!enemy(u) || u.hiddenAt(now)) continue;
      const at = u.positionAt(now);
      if (Math.hypot(at.x - x, at.y - y) <= radius) this.#hit(attacker, u, now, 1, false, true);
    }
    for (const b of this.buildings) {
      if (!enemy(b) || b.startT > now) continue;
      const dx = Math.max(0, Math.abs(x - b.x) - b.size / 2);
      const dy = Math.max(0, Math.abs(y - b.y) - b.size / 2);
      if (Math.hypot(dx, dy) <= radius) this.#hit(attacker, b, now, 1, false, true);
    }
  }

  // What the ground changes of a hit: a quarter more from higher ground and a
  // quarter less from lower, as in the game.
  #advantage(attacker, target, now) {
    const from = attacker instanceof Unit ? attacker.positionAt(now) : attacker;
    const to = target instanceof Unit ? target.positionAt(now) : target;
    const up = this.#heightAt(from.x, from.y) - this.#heightAt(to.x, to.y);
    return up > 0 ? 1 + HEIGHT_EDGE : up < 0 ? 1 - HEIGHT_EDGE : 1;
  }

  #heightAt(x, y) {
    const { elevation, size } = this.data.map ?? {};
    return elevation?.length ? elevation[Math.floor(y) * size + Math.floor(x)] ?? 0 : 0;
  }

  // Ships aren't in the count of losses, but they are in the count of objects: none
  // sinks while the engine has no more of its player than the game had next.
  #canSink(player, now) {
    const next = this.data.object_totals?.find((o) => o.t >= now && o.players[player]?.count != null);
    if (!next) return true;
    let count = 0;
    for (const u of this.#aliveAt(now)) if (u.player === player && this.objectCategory(u.typeId) !== 'animal') count++;
    for (const b of this.buildings) if (b.player === player && b.t <= now && b.removedAt > now) count += this.#isCenter(b, now) ? 1 + TOWN_CENTER_PARTS : 1;
    return count > next.players[player].count;
  }

  // A standing town center: the game counts its parts too.
  #isCenter(b, t) {
    return b.typeId === TOWN_CENTER || (b.typeId === TC_FOUNDATION && b.startT + b.buildTime <= t);
  }

  // Falls in a fight the engine worked out.
  #kill(unit, now) {
    const ledger = this.#ledgerOf(unit);
    if (ledger) {
      // One the orders had falling later falls now instead.
      const set = ledger.scheduled.indexOf(unit.removedAt);
      if (set >= 0) ledger.scheduled.splice(set, 1);
      ledger.dead++;
    }
    unit.removedAt = now;
    unit.fell = true;
    unit.killed = true;
  }

  // Losses the game counted and the simulation hasn't had: its fights start late
  // or go better than they did. The ones to fall are never named again by any
  // order: those being hit first (fewest hit points left), then those with an
  // enemy near, then soldiers away from home, the longest without orders.
  #settleLosses(entries, nearest, now) {
    for (const [player, ledger] of this.ledgers) {
      let due = ledger.due(now);
      if (due <= 0) continue;
      const list = [];
      for (const entry of entries) {
        const { u, at } = entry;
        if (entry.ship || u.player !== player || u.removedAt < Infinity || this.#seenAt(u) >= now || this.objectCategory(u.typeId) === 'animal') continue;
        const max = this.#stats(player, u.typeAt(now), now)?.hp;
        const hurt = u.hp != null && max ? 1 - u.hp / max : 0;
        let score = hurt > 0 ? 3 + hurt : 0;
        if (!score) {
          const enemy = nearest(entry, LOSS_REACH);
          if (enemy) score = 2 + (1 - Math.hypot(enemy.at.x - at.x, enemy.at.y - at.y) / LOSS_REACH);
          else if (now >= LOSS_ANYWHERE_MS && this.#kindOf(u) === 'military') score = 1 + (now - Math.max(u.spawnT, u.lastOrderT)) / this.duration / 2;
          else continue;
        }
        // One no order ever names may turn out never to have been trained (#enforcePopulationLimit).
        if (u.id == null && !this.plannedKeys.has(u.key)) score -= 1;
        list.push({ u, score });
      }
      list.sort((a, b) => b.score - a.score);
      for (const { u } of list) {
        if (due-- <= 0) break;
        this.#kill(u, now);
      }
    }
  }

  // Hit points short of full over time, as [t, total, t, total, ...] (for
  // healthAt). A negative amount is healing.
  static #logDamage(target, t, amount) {
    if (!amount) return;
    const log = (target.damage ??= []);
    const total = (log.length ? log[log.length - 1] : 0) + amount;
    if (log.length && log[log.length - 2] === t) log[log.length - 1] = total;
    else log.push(t, total);
  }

  /**
   * Share of its hit points a player's unit or building has at `t` (0..1), as
   * the engine's fights left it (#hit): 1 untouched; a building going up has
   * the part built so far (`progress`, from stateAt) minus what it lost and
   * didn't get back (#heal). Null for Gaia and for what has no hit points in the
   * game's data. Estimated, like the fights themselves.
   */
  healthAt(obj, t, progress = 1) {
    if (!(obj.player > 0)) return null;
    const building = !(obj instanceof Unit);
    const typeId = building ? obj.typeId : obj.typeAt(t);
    const log = obj.damage;
    if (!log || log[0] > t) return (building ? this.game?.buildings : this.game?.units)?.[typeId]?.hp ? progress : null;
    const st = this.#stats(obj.player, typeId, t, building);
    if (!st?.hp) return null;
    let lost = 0;
    {
      let lo = 0;
      let hi = log.length / 2 - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (log[mid * 2] <= t) lo = mid;
        else hi = mid - 1;
      }
      lost = log[lo * 2 + 1];
    }
    return Math.max(0, Math.min(1, progress - lost / st.hp));
  }

  /**
   * Combat numbers of a unit (or building) type for a player at `now`: the
   * game's (game-data.json), with the effects of the player's researches done
   * by then and its civilization's bonuses. Null without combat data. Cached
   * until the player's next research or age.
   */
  #stats(player, typeId, now, building = false) {
    // A town center built in the match keeps its foundation's type here; the finished one fights.
    if (building && typeId === TC_FOUNDATION && this.game?.buildings?.[TOWN_CENTER]) typeId = TOWN_CENTER;
    const base = building ? this.game?.buildings?.[typeId] : this.game?.units?.[typeId];
    if (!base?.hp) return null;
    const done = this.#effectsDone(player, now);
    const key = `${player}:${building ? 'b' : 'u'}${typeId}:${done.length}`;
    this.statCache ??= new Map();
    const hit = this.statCache.get(key);
    if (hit) return hit;
    const st = {
      hp: base.hp,
      atk: new Map(base.atk ?? []),
      arm: new Map(base.arm ?? []),
      reload: base.reload ?? 2,
      acc: base.acc,
      regen: base.regen ?? 0, // a minute
      heal: base.heal ?? 0, // those inside, a second
    };
    const cls = base.class;
    for (const fx of done) {
      for (const [type, unit, klass, attr, amount] of fx) {
        if (unit === -1 && klass === -1) continue;
        if (unit !== -1 && unit !== typeId) continue;
        if (klass !== -1 && klass !== cls) continue;
        if (attr === 0) st.hp = type === 0 ? amount : type === 4 ? st.hp + amount : st.hp * amount;
        else if (attr === 10) st.reload = type === 0 ? amount : type === 4 ? st.reload + amount : st.reload * amount;
        else if (attr === 11) st.acc = type === 0 ? amount : type === 4 ? (st.acc ?? 100) + amount : (st.acc ?? 100) * amount;
        else if (attr === 109) st.regen = type === 0 ? amount : type === 4 ? st.regen + amount : st.regen * amount;
        else if (attr === 108) st.heal = type === 0 ? amount : type === 4 ? st.heal + amount : st.heal * amount;
        else if (attr === 8 || attr === 9) {
          if (type === 5) continue;
          // Attack and armour amounts carry their class: class * 256 + amount.
          const sign = amount < 0 ? -1 : 1;
          const v = Math.abs(Math.round(amount));
          const c = v >> 8;
          const n = sign * (v & 255);
          const map = attr === 9 ? st.atk : st.arm;
          if (type === 0) map.set(c, n);
          else if (map.has(c)) map.set(c, map.get(c) + n);
        }
      }
    }
    this.statCache.set(key, st);
    return st;
  }

  /**
   * What the game's selection panel shows of a player's unit or building at `t`:
   * hit points, attack (melee or pierce, whichever it has more of), melee and
   * pierce armour, range and speed, with the researches and civilization bonuses
   * of its owner by then. Null for Gaia or without combat data.
   */
  statsAt(obj, t) {
    if (!(obj.player > 0)) return null;
    const building = !(obj instanceof Unit);
    const typeId = building ? obj.typeId : obj.typeAt(t);
    if (typeId == null) return null;
    const st = this.#stats(obj.player, typeId, t, building);
    if (!st) return null;
    // Attack and armour classes in the game's data: 4 melee, 3 pierce.
    const melee = st.atk.get(4) ?? 0;
    const pierce = st.atk.get(3) ?? 0;
    const range = this.attributeAt(obj.player, typeId, 'range', t, { building }) ?? 0;
    return {
      hp: Math.round(st.hp),
      attack: Math.max(melee, pierce),
      pierce: pierce > melee,
      meleeArmor: st.arm.get(4) ?? 0,
      pierceArmor: st.arm.get(3) ?? 0,
      range: Math.round(range * 10) / 10,
      speed: building ? null : Math.round((this.attributeAt(obj.player, typeId, 'speed', t) ?? 0) * 100) / 100,
    };
  }

  /**
   * Line of sight, speed or carry capacity (`attr`: 'los', 'speed', 'carry') of a
   * unit or building type for a player at `now`: the game's number with the
   * effects of the player's researches done by then and its civilization's
   * bonuses (Town Watch, Wheelbarrow, Hand Cart...). `base` replaces the type's
   * own number (what a villager carries depends on its task). Undefined without
   * game data for it.
   */
  attributeAt(player, typeId, attr, now, { building = false, base } = {}) {
    const data = building ? this.game?.buildings?.[typeId] : this.game?.units?.[typeId];
    const start = base ?? data?.[attr];
    if (start === undefined || (!data && attr !== 'work' && attr !== 'carry')) return start;
    const done = this.#effectsDone(player, now);
    const key = `${player}:${building ? 'b' : 'u'}${typeId}:${attr}:${start}:${done.length}`;
    this.attrCache ??= new Map();
    const hit = this.attrCache.get(key);
    if (hit !== undefined) return hit;
    const id = FX_ATTRIBUTE[attr];
    const cls = data?.class ?? VILLAGER_CLASS; // the task units aren't among those trained
    let v = start;
    for (const fx of done) {
      for (const [type, unit, klass, a, amount] of fx) {
        if (a !== id || unit === -1 && klass === -1) continue;
        if (unit !== -1 && unit !== typeId) continue;
        if (klass !== -1 && klass !== cls) continue;
        v = type === 0 ? amount : type === 4 ? v + amount : type === 5 ? v * amount : v;
      }
    }
    this.attrCache.set(key, v);
    return v;
  }

  /**
   * What one villager (or fishing ship) brings in a game second at `now`, walks
   * included. The estimated rates are for no upgrades: the work goes by the
   * game's rate and load, with the player's upgrades and its civilization's
   * bonuses, and the walk between loads by their speed. `own`: the rate of the job, if
   * it isn't the usual one. `trip`: tiles from there to its drop site (#planTrip), to
   * count the walk it really has instead of an average one.
   */
  gatherRate(player, kind, now, { own, ship = false, trip = null } = {}) {
    if (own != null || ship) return this.#rateNow(player, kind, now, own, ship);
    if (trip != null && TRIP_EXTRA_S[kind] != null && this.game?.work?.[TASK_UNIT[kind]]) return this.#tripRate(player, kind, now, trip);
    // Asked for every villager every second: worked out once per moment.
    if (this.rateMemo?.now !== now) this.rateMemo = { now, players: new Map() };
    let known = this.rateMemo.players.get(player);
    if (!known) this.rateMemo.players.set(player, (known = new Map()));
    let rate = known.get(kind);
    if (rate === undefined) known.set(kind, (rate = this.#rateNow(player, kind, now)));
    return rate;
  }

  // The game's own rate, load and speed, and the walk this one really has to its
  // drop site: `trip` tiles there and as many back.
  #tripRate(player, kind, now, trip) {
    if (this.tripMemo?.now !== now) this.tripMemo = { now, players: new Map() };
    const key = `${player}:${kind}`;
    let known = this.tripMemo.players.get(key);
    if (!known) {
      const type = TASK_UNIT[kind];
      const carry = this.attributeAt(player, type, 'carry', now, { base: this.game.carry?.[type] ?? CARRY });
      const rate = this.attributeAt(player, type, 'work', now, { base: this.game.work[type] });
      const speed = this.attributeAt(player, VILLAGER, 'speed', now) || SPEEDS.Villager;
      known = { carry, work: carry / rate, speed };
      this.tripMemo.players.set(key, known);
    }
    return known.carry / (known.work + (2 * trip) / known.speed + TRIP_EXTRA_S[kind]);
  }

  #rateNow(player, kind, now, own = null, ship = false) {
    const start = own ?? BASE_RATE[kind] ?? 0;
    const type = ship ? FISHING_SHIP : TASK_UNIT[kind];
    const work = ship ? 1 : this.game?.work?.[type];
    if (!work || !start) return start;
    const rate = this.attributeAt(player, type, 'work', now, { base: work });
    if (ship) return start * rate;
    const load = this.game.carry?.[type] ?? CARRY;
    const walk = Math.max(0, load / start - load / work); // seconds between loads
    const carry = this.attributeAt(player, type, 'carry', now, { base: load });
    const pace = this.game.units?.[VILLAGER]?.speed;
    const faster = pace ? this.attributeAt(player, VILLAGER, 'speed', now) / pace : 1;
    return carry / (carry / rate + walk / faster);
  }

  /**
   * What a unit, building or piece of wall costs a player at `now`: [food, wood,
   * gold, stone], with its researches and civilization's discounts. Null if unknown.
   */
  costAt(player, typeId, now, building = false) {
    const cost = (building ? this.game?.buildings : this.game?.units)?.[typeId]?.cost;
    if (!cost) return null;
    return cost.map((base, i) => {
      if (!base && !building) {
        // Some swap one resource for another (Kamandaran: archers for wood).
        const added = this.attributeAt(player, typeId, COSTS[i], now, { base: 0 });
        return Math.max(0, Math.round(added));
      }
      const own = this.attributeAt(player, typeId, COSTS[i], now, { building, base });
      return Math.max(0, Math.round(this.attributeAt(player, typeId, 'price', now, { building, base: own })));
    });
  }

  // Effect lists in force for a player at `now`: its civilization's bonuses
  // (those waiting for an age once it is reached) and its researches done.
  #effectsDone(player, now) {
    if (this.fxMemo?.now !== now) this.fxMemo = { now, byPlayer: new Map() };
    const memo = this.fxMemo.byPlayer.get(player);
    if (memo) return memo;
    const techs = this.game?.techs;
    const civ = this.playerByNumber.get(player)?.civilization_id;
    const done = new Set();
    const out = [];
    for (const r of this.researches) {
      if (r.player !== player || r.t1 > now) continue;
      done.add(r.techId);
      const fx = techs?.[r.techId]?.fx;
      if (fx) out.push(fx);
    }
    // Ages: 104 (Dark) from the start, 101-103 when researched.
    done.add(104);
    for (const bonus of this.game?.civs?.[civ] ?? []) {
      if ((bonus.req ?? []).every((id) => done.has(id))) out.push(bonus.fx);
    }
    this.fxMemo.byPlayer.set(player, out);
    return out;
  }

  // Sides numbered from 0 (teams, and each player without one), for the grid.
  #sideIndex(player) {
    this.sideNumbers ??= [];
    const side = this.#side(player);
    let i = this.sideNumbers.indexOf(side);
    if (i < 0) i = this.sideNumbers.push(side) - 1;
    return i;
  }

  // A spot of its own to fight from: the free one nearest to where it would stop
  // coming straight at the target, within its reach. With no room left there it
  // waits behind the others and looks again every SPOT_WAIT_MS. Standing within
  // reach, it only moves if someone is on its spot. `half`: the target's half side (buildings).
  #takeSpot(u, at, to, half, stop, now, auto = false) {
    const room = this.#combatType(u.typeAt(now)).room;
    const dx = at.x - to.x;
    const dy = at.y - to.y;
    const d = Math.hypot(dx, dy);
    const settled = !at.moving && this.crowd.free(u, at.x, at.y, room);
    if (settled && (d <= stop + 1 || u.spotWait > now)) return;
    const k = d > stop ? stop / d : 1;
    // Off the target itself, and not in the water or another building.
    const open = (px, py, d2) => (half ? Math.max(Math.abs(px - to.x), Math.abs(py - to.y)) >= half + room : d2 >= 4 * room * room)
      && (!u.nav || u.nav.isOpen(px, py));
    const away = (px, py) => (px - to.x) ** 2 + (py - to.y) ** 2;
    const near = (stop + 0.9) ** 2;
    const x = to.x + dx * k;
    const y = to.y + dy * k;
    let spot = this.crowd.spot(u, x, y, room, (px, py) => away(px, py) <= near && open(px, py, away(px, py)));
    if (!spot) {
      u.spotWait = now + SPOT_WAIT_MS;
      if (!settled || d > stop + 3) spot = this.crowd.spot(u, x, y, room, (px, py) => open(px, py, away(px, py)));
    }
    if (!spot) return;
    u.moveTo(now, spot.x, spot.y, auto);
    this.crowd.move(u, spot.x, spot.y, room);
  }

  // Too near its target to shoot it: straight back to where it can.
  #backOff(u, at, to, min, now) {
    const d = Math.hypot(at.x - to.x, at.y - to.y) || 1;
    const k = (min + BACK_OFF_MARGIN) / d;
    const x = to.x + (at.x - to.x) * k;
    const y = to.y + (at.y - to.y) * k;
    if (!u.nav || u.nav.isOpen(x, y)) u.moveTo(now, x, y);
  }

  #sight(u, reach, now) {
    return Math.max(MIN_SIGHT, this.game?.units?.[u.typeAt(now)]?.los ?? 0, reach);
  }

  // Told to attack: keeps after that unit while it is in sight, and hits it once
  // there. False when it fell, unless its player had queued something after it
  // (then on to that). Buildings are for #attackBuildings.
  #chase(u, at, now) {
    const other = u.targets?.[u.targets.length - 1]?.target;
    if (!(other instanceof Unit)) return true;
    if (other.removedAt <= now) {
      u.stopActivity(now);
      return !!u.attackQueue?.length && this.#nextAttack(u, now);
    }
    const reach = this.#reach(u, now);
    const to = other.positionAt(now);
    const d = Math.hypot(to.x - at.x, to.y - at.y);
    const c = this.#combatType(this.#gunType(u, now));
    if (d <= reach + 1) {
      if (c.shoots) this.#shoot(u, other, reach, now);
      else this.#hit(u, other, now);
    }
    if (!at.moving && d < c.min) this.#backOff(u, at, to, c.min, now);
    else if (u.typeId === TREBUCHET_PACKED && !at.moving && d <= reach + 1) return true;
    else if (u.removedAt > now && d < this.#sight(u, reach, now) * 2 && (!at.moving || d > reach + 1)) this.#takeSpot(u, at, to, 0, reach, now);
    return true;
  }

  #fight(entry, nearest, now) {
    const { u, at } = entry;
    const reach = this.#reach(u, now);
    const sight = this.#sight(u, reach, now);
    const stance = u.stanceAt(now);
    const last = u.activities[u.activities.length - 1];
    // Once the one it was told to attack falls, on to the next one around.
    if (u.activityAt(now) === 'attack' && !last?.auto && this.#chase(u, at, now)) return;
    if (u.activityAt(now) && !last?.auto) return; // busy with something else
    if (at.moving && !u.sweep && !u.fight) return; // a plain move walks past enemies

    // The enemy it was on, while in reach of a chase; else the nearest in sight.
    let target = null;
    const fight = u.fight;
    const on = fight?.target;
    if (on && on.removedAt > now && on.spared <= now - SPARED_MS && !(on.hidden.length && on.hiddenAt(now))) {
      const to = on.positionAt(now);
      const far = Math.hypot(to.x - at.x, to.y - at.y);
      const fromHome = Math.hypot(to.x - fight.home.x, to.y - fight.home.y);
      const keep = stance === 'stand' ? far <= reach + 0.5
        : stance === 'defensive' ? fromHome <= DEFENSIVE_CHASE + reach : far <= sight * 1.5 || u.struck?.by === on && u.struck.t >= now - STRUCK_MS;
      if (keep && far >= entry.min) target = { u: on, at: to };
    }
    if (!target) target = nearest(entry, stance === 'stand' ? reach + 0.5 : sight);
    // Nobody in sight, but someone is hitting it from farther away: after them.
    const by = !target && stance !== 'stand' && u.struck?.t >= now - COMBAT_STEP_MS ? u.struck.by : null;
    if (by && by.removedAt > now && by.spared <= now - SPARED_MS && !by.hiddenAt(now) && (this.isShip(by.typeId) === entry.ship || entry.far)) target = { u: by, at: by.positionAt(now) };

    if (!target) {
      if (fight) {
        u.fight = null;
        if (last?.auto) u.stopActivity(now);
        if (stance === 'defensive') u.moveTo(now, fight.home.x, fight.home.y, true);
        else if (u.sweep) u.moveTo(now, u.sweep.x, u.sweep.y, true);
      } else if (u.sweep && !at.moving) {
        // At the end of an attack-move it stops; a patrol turns back.
        const { back } = u.sweep;
        if (!back) u.sweep = null;
        else {
          u.sweep = { x: back.x, y: back.y, back: { x: u.sweep.x, y: u.sweep.y } };
          u.moveTo(now, back.x, back.y, true);
        }
      }
      return;
    }

    if (on !== target.u) {
      u.fight = { target: target.u, home: fight?.home ?? { x: at.x, y: at.y } };
      (u.targets ??= []).push({ t: now, target: target.u });
    }
    const d = Math.hypot(target.at.x - at.x, target.at.y - at.y);
    if (d <= reach + 1) {
      if (this.#combatType(u.typeAt(now)).shoots) this.#shoot(u, target.u, reach, now, true);
      else this.#hit(u, target.u, now);
    }
    if (u.removedAt <= now) return; // blew up
    if (stance !== 'stand') {
      // A new way only if the target moved off from where it was going.
      const end = u.path[u.path.length - 1];
      const aim = Math.hypot(end.x1 - target.at.x, end.y1 - target.at.y);
      if (!at.moving || aim > reach + 1) this.#takeSpot(u, at, target.at, 0, reach, now, true);
    }
    if (last?.kind === 'attack' && last.auto && last.t1 >= now) last.t1 = now + COMBAT_STEP_MS + 500;
    else {
      u.startActivity(now, 'attack', now + COMBAT_STEP_MS + 500);
      u.activities[u.activities.length - 1].auto = true;
    }
  }

  // Animals started and then left (eaters sent elsewhere) rot away.
  #rotCarcasses(now) {
    for (const [animal, food] of this.animalFood) {
      if (food.eatenAt == null || food.remaining <= 0 || animal.removedAt <= now) continue;
      if (now - food.eatenAt < CARCASS_ROT_MS || this.#laterUse(animal, now)) continue;
      food.remaining = 0;
      food.depletedAt = now;
      animal.removedAt = now;
    }
  }

  // A trained unit comes out and goes to its building's gather point as it is
  // now, like in the game: gathers a resource, herds or hunts an animal, helps
  // build, or waits on the ground spot. Not if its player already ordered it.
  #leaveBuilding({ unit, building }, now, i) {
    // Where it was put can be inside the building next door.
    const at = unit.path[0];
    if (unit.nav && unit.path.length === 1 && !unit.nav.isOpen(at.x0, at.y0)) {
      const { x, y } = unit.nav.stepOut(at.x0, at.y0);
      unit.path[0] = { ...at, x0: x, y0: y, x1: x, y1: y };
    }
    const rally = building.rally;
    if (!rally || unit.lastOrderT > -Infinity || unit.removedAt <= now) return;
    // The gather point on the building itself: it stays inside until let out.
    if (rally.targetId >= 0 && this.buildingById.get(rally.targetId) === building) {
      if ((building.garrisoned?.size ?? 0) < BELL_CAPACITY) this.#enter(unit, building, now, { resource: null, kind: null, farm: null });
      return;
    }
    const resource = this.resourceById.get(rally.targetId);
    if (resource && resource.remaining > 0 && this.#canGather(unit, resource)) {
      this.#gather(unit, resource, now);
      return;
    }
    // Used up: the nearest one like it, as those already working there do.
    const next = resource && !resource.animal && this.#resourceNear(resource.x, resource.y, [resource.category], RETARGET_RADIUS, (r) => this.#canGather(unit, r));
    if (next) {
      this.#gather(unit, next, now);
      return;
    }
    if (rally.targetId >= 0 && this.#engage(unit, { t: now, target_id: rally.targetId, x: rally.x, y: rally.y }, i)) return;
    const [ox, oy] = formationOffset(i);
    // A gather point on another island: to the shore, not across.
    const from = unit.positionAt(now);
    const to = unit.nav ? unit.nav.closest(from.x, from.y, rally.x + ox, rally.y + oy) : { x: rally.x + ox, y: rally.y + oy };
    unit.moveTo(now, to.x, to.y);
  }

  // Arrival in each age: the game's notices when the replay has them, else estimated.
  #settleAgeUps() {
    const notices = noticeTimes(this.data);
    for (const [player, clicks] of this.ageUps) {
      const settled = settleAgeUps(clicks.sort((a, b) => a.age - b.age), notices && (notices.get(player) ?? []));
      this.ageUps.set(player, settled.filter((a) => a.reachedAt != null).map((a) => ({ age: a.age, t: a.reachedAt })));
      // The age research ends on arrival; one never reached was cancelled (or the game ended first).
      for (const r of this.researches) {
        const age = r.player === player && AGE_TECHS[r.techId];
        if (!age) continue;
        const arrival = settled.find((a) => a.age === age[0])?.reachedAt;
        if (arrival == null) r.t1 = r.t0 = Infinity;
        else {
          const length = r.t1 - r.t0;
          r.t1 = arrival;
          r.t0 = Math.max(Math.min(r.t0, arrival), arrival - length);
        }
      }
    }
  }

  // A trained villager whose ID never shows up in any command of the whole match
  // is doubtful: it may have died early or been taken out of a queue in a way the
  // engine missed, or
  // have died early. It does its first job (gather point) and then leaves, rather
  // than standing idle for the rest of the game. Soldiers stay at their gather
  // point, like in the game: armies pile up there until sent out. Many are never
  // bound to an ID (a Franks player's 175 Knights left 80 unbound), and making
  // them all vanish emptied the armies on screen.
  #dropUncommanded() {
    for (const u of this.units) {
      if (!u.key || u.id != null || u.removedAt < Infinity || !this.#isVillager(u)) continue;
      const last = u.activities[u.activities.length - 1];
      let idleFrom;
      if (last) idleFrom = last.t1;
      else idleFrom = u.arrivalT();
      // Inside a building it isn't idle.
      const inside = u.hidden[u.hidden.length - 1];
      if (inside) idleFrom = Math.max(idleFrom, Math.min(inside.t1, u.garrison?.building.removedAt ?? Infinity));
      if (idleFrom >= this.duration) continue;
      u.removedAt = Math.max(u.spawnT, idleFrom);
      u.fell = true; // fades out
      u.dropped = true; // nobody killed it
    }
  }

  // A unit whose last order sent it to fight, and that its player never ordered
  // again while still playing well after, most likely fell in that fight.
  #estimateFalls() {
    const lastOrderOf = new Map();
    for (const e of this.data.timeline) {
      if (e.type !== 'GAME' && e.type !== 'DE_TRANSFORM') lastOrderOf.set(e.player, e.t);
    }
    for (const u of this.units) {
      // With the game's own count of losses there is nothing left to guess (ships aren't in it).
      if (u.player <= 0 || u.removedAt < Infinity || this.#ledgerOf(u)) continue;
      const playedOn = Math.min(lastOrderOf.get(u.player) ?? 0, this.resignedAt.get(u.player) ?? Infinity);
      // Only what its player told it: fights on its own (and the walks they
      // take) say nothing about how it ended.
      const last = u.activities.findLast((a) => !a.auto);
      let fellAt = null;
      if (last?.kind === 'attack' && !last.clearing && u.lastOrderT <= last.t0) {
        fellAt = last.t1;
      } else if (!last || last.t1 <= u.lastOrderT) {
        // Last sent somewhere enemy (next to their buildings or base) and left there.
        const seg = u.path.findLast((p) => !p.auto);
        const moved = Math.hypot(seg.x1 - seg.x0, seg.y1 - seg.y0);
        if (moved > 0 && seg.t0 >= u.lastOrderT && this.#enemyGround(u.player, seg.x1, seg.y1, seg.t0)) {
          fellAt = seg.t0 + (moved / Math.max(0.1, seg.speed)) * 1000 + ATTACK_HOLD_MS;
        }
      }
      if (fellAt == null) continue;
      // Alive as long as the orders name it.
      fellAt = Math.max(fellAt, this.#seenAt(u) + FADE_MS);
      if (playedOn - fellAt < FALLEN_AFTER_MS) continue;
      u.removedAt = fellAt;
      u.fell = true;
    }
  }

  // A building enemies were sent against (a real assault: siege, or several
  // attackers) and that its owner never used again (to train, research, set a
  // gather point, repair or garrison) though they kept playing well after, most
  // likely fell: when the last attack order has had time to land. Estimated.
  #estimateRazed() {
    const lastUse = new Map();
    const assaults = new Map(); // building -> { attackers: Set, siege, last }
    const lastOrderOf = new Map();
    const selected = selectionTracker();
    for (const e of this.data.timeline) {
      if (e.type !== 'GAME' && e.type !== 'DE_TRANSFORM') lastOrderOf.set(e.player, e.t);
      const ids = selected(e);
      for (const id of e.object_ids ?? []) {
        const b = this.buildingById.get(id);
        if (b?.player === e.player) lastUse.set(b, e.t);
      }
      let target = this.buildingById.get(e.target_id);
      if (!target && e.type === 'ATTACK_GROUND' && e.x != null) target = this.#buildingAt(e.x, e.y, e.t);
      // Castles and towers shoot at units on their own, never at buildings: an
      // order on a building (often a wall in their way) is the player's.
      const shooters = e.type === 'ORDER' ? ids.map((id) => this.buildingById.get(id))
        .filter((b) => b?.player === e.player && this.#fire(b)) : [];
      if (shooters.length && !target && e.x != null && !this.unitById.has(e.target_id)) {
        target = this.#enemyBuildingAt(e.player, e.x, e.y, e.t);
      }
      const shot = target ?? this.#unitAt(e.target_id, e.t);
      // Animals too (a town center shooting a boar), until they are down.
      const animal = !target && shot?.player === 0 && !!this.game?.animals?.[shot.typeId];
      if (shot && (this.#enemies(e.player, shot.player) || animal)) {
        for (const from of shooters) this.buildingShots.push({ from, target: shot, t: e.t });
      }
      if (!target) continue;
      if (target.player === e.player) {
        lastUse.set(target, e.t);
        continue;
      }
      if ((e.type !== 'ORDER' && e.type !== 'ATTACK_GROUND') || !this.#enemies(e.player, target.player)) continue;
      const a = assaults.get(target) ?? { attackers: new Set(), siege: false, last: 0, queued: true };
      // Shift orders start when what came before ends: their time says little.
      if (!e.queued) a.queued = false;
      for (const id of ids) {
        const unit = this.#unitAt(id, e.t);
        if (!unit || unit.player !== e.player || this.#isVillager(unit)) continue;
        a.attackers.add(id); // its ID: a converted one is another Unit
        if (SIEGE_CLASSES.has(this.game?.units?.[unit.typeId]?.class) || SIEGE_NAME.test(this.objectName(unit.typeId))) a.siege = true;
      }
      if (e.type === 'ATTACK_GROUND') a.siege = true;
      // A castle or tower kept on a wall brings it down; other buildings take more.
      for (const from of shooters) {
        if (WALL_NAME.test(this.objectName(target.typeId))) a.siege = true;
        else a.attackers.add(from);
      }
      a.last = e.t;
      a.by = e.player;
      assaults.set(target, a);
    }
    for (const [b, a] of assaults) {
      if (!a.siege && a.attackers.size < RAZE_MIN_ATTACKERS) continue;
      if ((lastUse.get(b) ?? -1) > a.last) continue;
      if (a.queued && b.removedAt < Infinity) continue; // its hit points brought it down: when is known
      // Not while it is still being hit: its hit points say it better, if they ran out.
      const fellAt = Math.max(a.last + ATTACK_HOLD_MS, b.damage?.at(-2) ?? 0);
      const playedOn = Math.min(lastOrderOf.get(b.player) ?? 0, this.resignedAt.get(b.player) ?? Infinity);
      if (fellAt <= b.t || playedOn - fellAt < FALLEN_AFTER_MS || b.removedAt <= fellAt) continue;
      b.removedAt = fellAt;
      b.razed = true;
      b.razedBy = a.by;
    }
  }

  // The nearest standing building of an enemy of `player` whose footprint holds (x, y) at t.
  #enemyBuildingAt(player, x, y, t) {
    let best = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (b.t > t || b.removedAt <= t || !this.#enemies(player, b.player)) continue;
      if (Math.abs(b.x - x) > b.size / 2 || Math.abs(b.y - y) > b.size / 2) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  // What a unit shoots (SHOT_KINDS), by its name.
  #shotKind(typeId) {
    this.shotKinds ??= new Map();
    let kind = this.shotKinds.get(typeId);
    if (!kind) {
      const name = this.objectName(typeId);
      kind = SHOT_KINDS.find(([re]) => re.test(name))?.[1] ?? 'arrow';
      this.shotKinds.set(typeId, kind);
    }
    return kind;
  }

  // The game's own numbers for what a unit or building shoots (`shot` in the game data), or null.
  #shotData(typeId) {
    return this.game?.units?.[typeId]?.shot ?? this.game?.buildings?.[typeId]?.shot ?? null;
  }

  // How a building shoots (BUILDING_FIRE), or null if it doesn't.
  #fire(b) {
    return BUILDING_FIRE[this.objectName(b.typeId)] ?? null;
  }

  // Standing building whose footprint holds (x, y) at t.
  #buildingAt(x, y, t) {
    return this.buildings.find((b) => b.t <= t && b.removedAt > t
      && Math.abs(b.x - x) <= b.size / 2 && Math.abs(b.y - y) <= b.size / 2) ?? null;
  }

  // Nothing can be placed on a standing building: whatever was there before a
  // new foundation (a razed house, an expired farm) was gone by then. Walls are
  // left to their own rules.
  #clearBuiltOver() {
    const byCell = new Map();
    const cells = (b) => {
      const keys = [];
      const r = b.size / 2;
      for (let cx = Math.floor((b.x - r) / GRID_CELL); cx <= Math.floor((b.x + r) / GRID_CELL); cx++) {
        for (let cy = Math.floor((b.y - r) / GRID_CELL); cy <= Math.floor((b.y + r) / GRID_CELL); cy++) keys.push(cellKey(cx, cy));
      }
      return keys;
    };
    // Gates are 4x1, not a square of their size: a new gate where one stood is in #build.
    const solid = this.buildings.filter((b) => !b.line && b.size > 1 && !/Gate/.test(this.objectName(b.typeId)))
      .sort((a, b) => a.t - b.t);
    for (const c of solid) {
      const near = new Set();
      for (const k of cells(c)) for (const b of byCell.get(k) ?? []) near.add(b);
      for (const b of near) {
        if (b.t >= c.t || b.removedAt <= c.t) continue;
        const reach = (b.size + c.size) / 2 - OVERLAP_SLACK;
        if (Math.abs(b.x - c.x) < reach && Math.abs(b.y - c.y) < reach) {
          b.removedAt = c.t;
          b.replaced = true;
        }
      }
      for (const k of cells(c)) (byCell.get(k) ?? byCell.set(k, []).get(k)).push(c);
    }
  }

  // The resources within a building's footprint.
  #resourcesUnder(b) {
    const { reachX, reachY } = this.#footprint(b);
    const under = [];
    for (let gx = Math.floor((b.x - reachX) / GRID_CELL); gx <= Math.floor((b.x + reachX) / GRID_CELL); gx++) {
      for (let gy = Math.floor((b.y - reachY) / GRID_CELL); gy <= Math.floor((b.y + reachY) / GRID_CELL); gy++) {
        for (const r of this.resourceGrid.get(cellKey(gx, gy)) ?? []) {
          if (Math.abs(r.x - b.x) < reachX && Math.abs(r.y - b.y) < reachY) under.push(r);
        }
      }
    }
    return under;
  }

  // How long stumps and rubble stay on the ground: what the game's data says, or
  // until something is placed on them.
  #clearGround() {
    for (const r of this.resources) if (r.category === 'tree' && r.depletedAt < Infinity) r.stumpUntil = r.depletedAt + STUMP_MS;
    const ruins = new Map(); // tile -> the buildings that left rubble there
    const n = this.data.map?.size || 256;
    const tiles = (b) => {
      const { reachX, reachY } = this.#footprint(b);
      const out = [];
      for (let x = Math.ceil(b.x - reachX - 0.5); x <= b.x + reachX - 0.5; x++) {
        for (let y = Math.ceil(b.y - reachY - 0.5); y <= b.y + reachY - 0.5; y++) out.push(y * n + x);
      }
      return out;
    };
    for (const b of this.buildings) {
      const name = this.objectName(b.typeId);
      // Docks sink without a trace; foundations and what was built over leave nothing either.
      if (b.removedAt === Infinity || b.replaced || DOCK.test(name)) continue;
      b.ruinUntil = b.removedAt + (/Farm|Pasture/.test(name) ? FARM_RUIN_MS : RUIN_MS);
      for (const i of tiles(b)) (ruins.get(i) ?? ruins.set(i, []).get(i)).push(b);
    }
    for (const b of this.buildings) {
      for (const r of this.#resourcesUnder(b)) {
        if (b.removedAt > r.depletedAt) r.stumpUntil = Math.min(r.stumpUntil, Math.max(b.t, r.depletedAt));
      }
      for (const i of tiles(b)) {
        for (const old of ruins.get(i) ?? []) {
          if (old !== b && b.removedAt > old.removedAt) old.ruinUntil = Math.min(old.ruinUntil, Math.max(b.t, old.removedAt));
        }
      }
    }
  }

  // In the game what a player who resigns leaves behind stays on the map: the
  // villagers stop working, soldiers stand where they are (and still fight
  // whoever comes close), buildings keep standing and nothing more is built,
  // trained or researched.
  #applyResigns() {
    for (const [player, t] of this.resignedAt) {
      for (const u of this.units) {
        if (u.player !== player || u.removedAt <= t) continue;
        if (u.spawnT > t) {
          // Still in a production queue: never comes out.
          u.removedAt = u.spawnT;
          u.fell = false;
          continue;
        }
        u.stopActivity(t);
        const at = u.positionAt(t);
        u.moveTo(t, at.x, at.y);
        u.upgrades = u.upgrades.filter((up) => up.t <= t);
      }
      for (const b of this.buildings) {
        if (b.player !== player || b.removedAt <= t || b.t > t) continue;
        if (b.startT + b.buildTime > t) {
          // Unfinished: stays as it was then.
          if (b.startT > t) b.startT = Infinity;
          else b.pausedAt = Math.min(b.pausedAt ?? Infinity, t);
        }
      }
    }
  }

  // Population: a unit only comes out of its building if its player has room
  // (houses, town centers, castles... up to the population limit), like in the
  // game. A trained unit no command ever names that would come out with no room
  // waits until there is some (a house finished, a unit gone) and, if that never
  // happens, never comes out: the player kept queuing while housed. A unit an
  // order names waits too, but was out by that order at the latest; if it has
  // no room by then and that goes over the limit, others must have died: the
  // one left unordered longest (army first) falls.
  #enforcePopulationLimit() {
    const limit = this.data.game.population_limit;
    if (!limit) return;
    for (const p of this.players) {
      const mine = this.units.filter((u) => u.player === p.number);
      const room = this.#roomOf(p, limit);
      const pop = new Map(mine.map((u) => [u, this.#popOf(u)]));
      const takes = (u) => pop.get(u);
      const usedAt = (t, but) => {
        let n = 0;
        for (const u of mine) if (u !== but && u.spawnT <= t && u.removedAt > t) n += takes(u);
        return n;
      };
      const queue = [...mine].sort((a, b) => a.spawnT - b.spawnT);
      for (let i = 0; i < queue.length; i++) {
        const born = queue[i];
        const t = born.spawnT;
        if (born.removedAt <= t || !takes(born)) continue;
        const used = usedAt(t, born);
        if (used + takes(born) <= room.at(t)) continue;
        // Waits for room: the next moment a unit goes or a building is done. One
        // an order names was out by that order at the latest.
        const latest = !born.key ? -Infinity : Math.min(born.removedAt - 1, born.id != null ? (born.boundAt ?? t) : this.duration);
        const moments = [...room.changes.filter((c) => c > t && c <= latest)];
        for (const u of mine) if (u !== born && u.spawnT <= t && u.removedAt > t && u.removedAt <= latest) moments.push(u.removedAt);
        moments.sort((x, y) => x - y);
        const when = moments.find((c) => c < this.duration && usedAt(c, born) + takes(born) <= room.at(c));
        if (when != null) {
          this.#delaySpawn(born, when);
          // Back in line at its new time.
          queue.splice(i, 1);
          let j = i;
          while (j < queue.length && queue[j].spawnT <= when) j++;
          queue.splice(j, 0, born);
          i--;
          continue;
        }
        if (born.id != null || !born.key) {
          let over = used + takes(born) - limit;
          if (over <= 0) continue;
          const alive = mine.filter((u) => u !== born && u.spawnT <= t && u.removedAt > t && takes(u) && this.#seenAt(u) <= t);
          alive.sort((a, b) => this.#isVillager(a) - this.#isVillager(b) || a.lastOrderT - b.lastOrderT || a.spawnT - b.spawnT);
          for (const u of alive) {
            if (over <= 0) break;
            over -= takes(u);
            u.removedAt = t;
            u.fell = true;
          }
          continue;
        }
        if (born.killed && this.#ledgerOf(born)) continue; // one of the losses the game counted
        born.removedAt = born.spawnT; // never comes out
        born.stalled = true;
      }
    }
  }

  // Relics: a monk sent to one picks it up when it gets there, and leaves it in
  // a monastery of its player it is then sent to (standing when it arrives);
  // from then the relic gives that player gold (RELIC_GOLD, in stockAt) until
  // the monastery falls and drops it. A monk that dies with one drops it where
  // it falls. Played after the fights, on the monks' final walks, in the order
  // the orders came: with two monks after one relic, the one whose order came
  // first keeps it, even if the other would get there first (estimated). Fills
  // `relics` and each relic's `moves`; #settleRelics follows the monasteries
  // that fall later in the build.
  #carryRelics() {
    this.relics = [];
    this.relicHolders = new Map(); // record in `relics` -> the monastery
    const relicIds = new Set(this.resources.filter((r) => r.category === 'relic').map((r) => r.id));
    if (!relicIds.size) return;
    const monk = (u, t) => this.game?.units?.[u.typeAt(t)]?.class === MONK_CLASS || MONK_NAME.test(this.objectName(u.typeAt(t)));
    const orders = new Map(); // monk -> [{ e, index }] its orders that send it somewhere
    const selected = selectionTracker(); // an order with no IDs is for the units selected before
    this.data.timeline.forEach((e, index) => {
      const ids = selected(e);
      if (!RELIC_INTERRUPTS.has(e.type)) return;
      for (const id of ids) {
        const u = this.#unitAt(id, e.t);
        if (!u || u.player !== e.player || !monk(u, e.t)) continue;
        if (!orders.has(u)) orders.set(u, []);
        orders.get(u).push({ e, index });
      }
    });
    const steps = [];
    // Each step lasts until an order that isn't queued with Shift replaces it.
    for (const [u, list] of orders) {
      let until = Math.min(u.removedAt, this.duration);
      for (let k = list.length - 1; k >= 0; k--) {
        steps.push({ u, ...list[k], until });
        if (!list[k].e.queued) until = Math.min(until, list[k].e.t);
      }
    }
    steps.sort((a, b) => a.e.t - b.e.t || a.index - b.index);
    const carrying = new Map(); // monk -> relic
    // A queued step starts once the one before it got there (a relic, a
    // monastery or a point on the map).
    const ready = new Map(); // monk -> when it got to its last stop
    const fromOf = (u, e) => (e.queued ? Math.max(e.t, ready.get(u) ?? e.t) : e.t);
    const move = (r, m) => {
      (r.moves ??= []).push(m);
      r.moves.sort((a, b) => a.t - b.t);
    };
    for (const { u, e, until } of steps) {
      const held = carrying.get(u);
      if (e.type === 'MOVE' && e.x != null) {
        const t = this.#reachedAt(u, e, 0, fromOf(u, e), until);
        if (t != null) ready.set(u, t);
      } else if (!held && e.type === 'ORDER' && relicIds.has(e.target_id)) {
        const r = this.resourceById.get(e.target_id);
        const from = fromOf(u, e);
        const there = relicAt(r, from);
        if (there.hidden) continue;
        const t = this.#reachedAt(u, there, 0, from, until);
        // Free when it gets there, and nobody else's later on: one monk at a time.
        if (t == null || relicAt(r, t).hidden || r.moves?.some((m) => m.t >= t && m.hidden)) continue;
        ready.set(u, t);
        move(r, { t, hidden: true });
        // Dropped where it dies, unless it leaves it in a monastery first.
        if (u.removedAt < this.duration) {
          const at = u.positionAt(u.removedAt);
          move(r, { t: u.removedAt, x: at.x, y: at.y, hidden: false, by: u });
        }
        carrying.set(u, r);
        (u.relicTrips ??= []).push({ t0: t, t1: u.removedAt });
      } else if (held) {
        const b = this.buildingById.get(e.target_id);
        if (!b || b.player !== u.player || !RELIC_HOLDERS.test(this.objectName(b.typeId))) continue;
        const t = this.#reachedAt(u, b, b.size / 2, fromOf(u, e), until);
        // Standing and finished when it gets there.
        if (t == null || t >= b.removedAt || t < b.startT + b.buildTime) continue;
        ready.set(u, t);
        held.moves = held.moves.filter((m) => m.by !== u);
        u.relicTrips.at(-1).t1 = t;
        if (b.removedAt < this.duration) move(held, { t: b.removedAt, x: b.x, y: b.y, hidden: false, in: b });
        const record = { id: held.id, player: u.player, t0: t, t1: b.removedAt };
        this.relics.push(record);
        this.relicHolders.set(record, b);
        carrying.delete(u);
      }
    }
  }

  // Monasteries that fell after #carryRelics (#razeMissing) drop their relics
  // then, and stop giving gold: the stock is worked out again if any did, or
  // if some work ended earlier (`changed`: farms that fell then).
  #settleRelics(changed = false) {
    for (const [record, b] of this.relicHolders ?? []) {
      if (b.removedAt >= record.t1) continue;
      changed = true;
      const r = this.resourceById.get(record.id);
      const at = Math.max(record.t0, b.removedAt);
      record.t1 = at;
      r.moves = r.moves.filter((m) => m.in !== b);
      r.moves.push({ t: at, x: b.x, y: b.y, hidden: false, in: b });
      r.moves.sort((x, y) => x.t - y.t);
    }
    this.relics = this.relics.filter((record) => record.t1 > record.t0);
    if (changed && this.stock !== undefined) this.stock = stockTimeline(this)?.players ?? null;
  }

  // When a unit first gets within `reach` (plus RELIC_REACH) of a place between
  // `from` and `until`, on its walks: null if it doesn't.
  #reachedAt(u, place, reach, from, until) {
    const end = Math.min(until, from + RELIC_WALK_MS);
    for (let t = from; t <= end; t += RELIC_STEP_MS) {
      const at = u.positionAt(t);
      if (Math.hypot(at.x - place.x, at.y - place.y) <= reach + RELIC_REACH) return t;
    }
    return null;
  }

  /** Relics in this monastery at t (estimated). */
  relicsIn(building, t) {
    let n = 0;
    for (const [r, b] of this.relicHolders ?? []) if (b === building && r.t0 <= t && r.t1 > t) n++;
    return n;
  }

  /** Units inside a building or a transport at t (estimated, from the garrison orders). */
  insideOf(place, t) {
    let n = 0;
    for (const i of place.inside ?? []) if (i.t0 <= t && t < i.t1 && i.unit.removedAt > t) n++;
    // Nothing says who didn't fit: never more than the game lets in.
    const name = n ? this.objectName(place.typeId) : '';
    return Math.min(n, GARRISON_MAX.find(([type]) => type.test(name))?.[1] ?? Infinity);
  }

  /** Relics in a monastery of `player` at t (estimated). */
  relicsAt(player, t) {
    let n = 0;
    for (const r of this.relics ?? []) if (r.player === player && r.t0 <= t && r.t1 > t) n++;
    return n;
  }

  // A click the player couldn't pay for is refused by the game: a trained unit
  // whose cost the estimated stock (corrected to the game's totals every ~17 s)
  // couldn't cover never comes out, unless an order names it (then it existed).
  // Needs the replay's totals and the game's costs; the stock is kept for stockAt.
  #dropUnaffordable() {
    if (!this.data.resource_totals?.length || !this.game?.units) return;
    const result = stockTimeline(this);
    this.stock = result?.players ?? null;
    for (const u of result?.refused ?? []) {
      if (u.id != null || u.stalled || (u.killed && this.#ledgerOf(u))) continue;
      u.removedAt = u.spawnT;
      u.stalled = true;
      u.unaffordable = true;
    }
  }

  // The game never counts fewer objects than a player has (object_totals): when
  // the engine has clearly more, the rest are buildings it didn't see fall (a
  // base overrun). Those never named again (nor being farmed) go, the nearest to
  // an enemy soldier first. Which ones is estimated; how many, to within the slack, is not.
  #razeMissing() {
    if (!this.ledgers.size) return;
    const animal = (u) => this.objectCategory(u.typeId) === 'animal';
    const soldiers = this.units.filter((u) => u.player > 0 && !animal(u) && this.#kindOf(u) === 'military');
    // No order names a farm again while it is farmed, but its farmer shows it
    // stands, then and until then.
    const farmedUntil = new Map();
    for (const { work, farm, unit } of this.farmWork) {
      farmedUntil.set(farm, Math.max(farmedUntil.get(farm) ?? -Infinity, Math.min(work.t1, unit.removedAt)));
    }
    const worked = (b, t) => (farmedUntil.get(b) ?? -Infinity) > t;
    for (const { number: player } of this.players) {
      const units = this.units.filter((u) => u.player === player && !animal(u));
      const buildings = this.buildings.filter((b) => b.player === player);
      let last = 0;
      for (const { t, players } of this.data.object_totals) {
        const count = players[player]?.count;
        if (count == null) continue;
        const from = last;
        last = t;
        const standing = buildings.filter((b) => b.t <= t && b.removedAt > t);
        let over = -count - Math.max(COUNT_SLACK, count * COUNT_SLACK_SHARE);
        for (const u of units) if (u.spawnT <= t && u.removedAt > t) over++;
        for (const b of standing) over += this.#isCenter(b, t) ? 1 + TOWN_CENTER_PARTS : 1;
        if (over <= 0) continue;
        const enemies = soldiers.filter((u) => u.spawnT <= t && u.removedAt > t && this.#enemies(player, u.player))
          .map((u) => ({ player: u.player, ...u.positionAt(t) }));
        if (!enemies.length) continue;
        const list = standing.filter((b) => b.t <= from && this.#seenAt(b) < t && !worked(b, t)).map((b) => {
          let d = Infinity;
          let by = null;
          for (const e of enemies) {
            const far = Math.hypot(e.x - b.x, e.y - b.y);
            if (far < d) {
              d = far;
              by = e.player;
            }
          }
          return { b, d, by };
        }).sort((x, y) => x.d - y.d);
        const gone = [];
        for (const x of list) {
          if (over <= 0) break;
          over -= this.#isCenter(x.b, t) ? 1 + TOWN_CENTER_PARTS : 1;
          gone.push(x);
        }
        gone.forEach(({ b, by }, i) => {
          b.removedAt = Math.round(Math.max(from, this.#seenAt(b)) + (t - Math.max(from, this.#seenAt(b))) * ((i + 1) / (gone.length + 1)));
          b.razed = true;
          b.razedBy = by;
        });
      }
    }
  }

  /** The map's gold and stone mines: { id, category, x, y, amount (at the start), depletedAt }. */
  get mines() {
    return this.resources.filter((r) => MINES.has(r.category));
  }

  /** What is left in a mine at t. Estimated: who mines where, at the engine's rates. */
  resourceLeftAt(mine, t) {
    const log = mine.left;
    if (!log?.length || log[0] > t) return mine.amount;
    let lo = 0;
    let hi = log.length / 2 - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (log[mid * 2] <= t) lo = mid;
      else hi = mid - 1;
    }
    return log[lo * 2 + 1];
  }

  /**
   * Who won, as player numbers, or null if the replay doesn't tell. The file has no
   * result: it is the only side with someone who didn't resign. Other endings (a
   * wonder, everyone's units killed, a recording that stops early) give null.
   */
  get winners() {
    const sides = new Map(); // side -> whether someone is still in
    for (const { number } of this.players) {
      const side = this.#side(number);
      sides.set(side, sides.get(side) || !this.resignedAt.has(number));
    }
    const standing = [...sides].filter(([, still]) => still);
    if (sides.size < 2 || standing.length !== 1) return null;
    return new Set(this.players.map((p) => p.number).filter((n) => this.#side(n) === standing[0][0]));
  }

  // Population a unit takes (sheep none, most units one).
  #popOf(u) {
    const known = u.typeId != null ? this.game?.units?.[u.typeId]?.pop : undefined;
    if (known != null) return known;
    return u.typeId != null && HERDABLE.test(this.objectName(u.typeId)) ? 0 : 1;
  }

  /**
   * A player's population at t, as in the game's top bar: { used, room } (room:
   * what their finished houses, town centers... give, up to the match's limit; the
   * limit itself for Huns or without game data). Estimated like the units it counts.
   */
  populationAt(player, t) {
    const p = this.playerByNumber.get(player);
    if (!p) return null;
    const limit = this.data.game.population_limit || 200;
    this.rooms ??= new Map();
    if (!this.rooms.has(player)) this.rooms.set(player, this.#roomOf(p, limit));
    let used = 0;
    for (const u of this.units) if (u.player === player && u.spawnT <= t && u.removedAt > t && !u.bird) used += this.#popOf(u);
    return { used, room: this.rooms.get(player).at(t) };
  }

  // A player's population room over time: { at(t), changes } from finished
  // buildings that give it, never above the limit. Huns need no houses.
  #roomOf(player, limit) {
    if (player.civilization === 'Huns' || !this.game?.buildings) return { at: () => limit, changes: [] };
    const steps = [];
    for (const b of this.buildings) {
      if (b.player !== player.number) continue;
      const pop = this.game.buildings[b.typeId]?.pop ?? this.game.buildings[SAME_BUILDING[b.typeId]]?.pop
        ?? (b.typeId === TOWN_CENTER || b.typeId === TC_FOUNDATION ? TOWN_CENTER_POP : 0);
      if (!pop || b.pausedAt != null) continue;
      const done = b.startT + b.buildTime;
      if (done >= b.removedAt || !Number.isFinite(done)) continue;
      steps.push({ t: done, d: pop });
      if (Number.isFinite(b.removedAt)) steps.push({ t: b.removedAt, d: -pop });
    }
    steps.sort((x, y) => x.t - y.t);
    return {
      changes: steps.map((x) => x.t),
      at: (t) => {
        let n = 0;
        for (const x of steps) {
          if (x.t > t) break;
          n += x.d;
        }
        return Math.min(limit, n);
      },
    };
  }

  // A unit that had to wait comes out later: what it did before then moves too.
  #delaySpawn(unit, t) {
    const by = t - unit.spawnT;
    unit.spawnT = t;
    for (const seg of unit.path) if (seg.t0 < t) seg.t0 = Math.min(t, seg.t0 + by);
    for (const a of unit.activities) {
      if (a.t1 <= t) a.t1 = a.t0 = t;
      else if (a.t0 < t) a.t0 = t;
    }
  }

  // Next to an enemy building standing at t, or close to an enemy's starting town.
  #enemyGround(player, x, y, t) {
    for (const p of this.players) {
      if (!this.#enemies(player, p.number) || !p.start) continue;
      if (Math.hypot(p.start.x - x, p.start.y - y) < ENEMY_BASE_RADIUS) return true;
    }
    return this.buildings.some((b) => b.t <= t && b.removedAt > t && this.#enemies(player, b.player)
      && Math.hypot(b.x - x, b.y - y) < b.size / 2 + ENEMY_BUILDING_REACH);
  }

  // A gatherer standing at its resource walks its loads to the nearest drop site
  // and back, like in the game: work until it carries a load, walk there, walk
  // back. Only how it looks (position, walking, heading, loaded); the estimate of what is
  // gathered follows from the same walk (gatherRate). Told to bring in what it has, it goes
  // then. Null when it isn't gathering or is next to the drop site.
  #tripAt(u, at, t) {
    const a = u.activities.length ? this.#activityRecord(u, t) : null;
    if (!a || !DROP_OFF[a.kind] || u.hidden.length && u.hiddenAt(t)) return null;
    // A hunter carries nothing until its animal is down: it is still shooting.
    const eatsFrom = a.prey ? Math.max(a.t0, a.prey.killedAt) : a.t0;
    if (t < eatsFrom) return null;
    const ship = this.isShip(u.typeId);
    if (a.drop === undefined) a.drop = this.#dropSite(u, a.kind, at, a.t0, ship);
    const site = a.drop;
    if (!site) return null;
    if (ship && this.nav) return this.#sailTrip(u, a, at, site, t);
    const dx = site.x - at.x;
    const dy = site.y - at.y;
    const d = Math.hypot(dx, dy);
    const straight = d - site.size / 2 - 0.5;
    if (straight < 1) return null;
    const route = a.route ?? routeOf([at, { x: at.x + (dx * straight) / d, y: at.y + (dy * straight) / d }]);
    const walkTiles = route.length;
    const raw = this.game?.work?.[TASK_UNIT[a.kind]];
    const rate = raw ? this.attributeAt(u.player, TASK_UNIT[a.kind], 'work', t, { base: raw }) : (BASE_RATE[a.kind] ?? 0.33) * RAW_RATE;
    const type = u.typeAt(t);
    const carry = this.attributeAt(u.player, type, 'carry', t, { base: this.game?.carry?.[a.kind === 'hunt' ? HUNTER : type] ?? CARRY }) ?? CARRY;
    const speed = this.attributeAt(u.player, type, 'speed', t) ?? u.speed;
    const work = (carry / rate) * 1000;
    const walk = (walkTiles / Math.max(0.1, speed)) * 1000;
    const round = work + 2 * walk;
    let from = eatsFrom;
    for (const r of a.returns ?? []) if (r <= t && (r - from) % round < work) from = r - work;
    const phase = (t - from) % round;
    if (phase < work) return null;
    const out = phase < work + walk;
    const k = out ? (phase - work) / walk : 1 - (phase - work - walk) / walk;
    const on = alongRoute(route, walkTiles * k);
    return {
      x: on.x,
      y: on.y,
      moving: true,
      trip: true,
      loaded: out, // on its way to the drop site, with its load
      dir: out ? { dx: on.dx, dy: on.dy } : { dx: -on.dx, dy: -on.dy },
    };
  }

  // The way a gatherer takes its loads, around the buildings standing when it
  // starts (the grid is the moment's: asked later it would have others).
  #planTrip(u, a, at, now) {
    a.drop = this.#dropSite(u, a.kind, at, now);
    a.route = null;
    a.trip = TRIP_MAX; // none near: it walks at least that
    if (!a.drop) return;
    const { x, y, size } = a.drop;
    const d = Math.hypot(x - at.x, y - at.y);
    const straight = d - size / 2 - 0.5;
    a.trip = Math.max(0, straight);
    if (straight < 1) return;
    const route = routeOf([{ x: at.x, y: at.y }, ...u.nav.path(at.x, at.y, at.x + ((x - at.x) * straight) / d, at.y + ((y - at.y) * straight) / d)]);
    // All the way around a wood: some gap the engine doesn't have was there.
    if (route.length <= straight * TRIP_DETOUR + 3) {
      a.route = route;
      a.trip = route.length;
    }
  }

  // The same for a fishing ship, around the coast.
  #sailTrip(u, a, at, site, t) {
    a.route ??= routeOf([{ x: at.x, y: at.y }, ...this.nav.water.path(at.x, at.y, site.x, site.y)]);
    const { length } = a.route;
    if (length < 1) return null;
    const work = (FISHING_CARRY / ((a.rate ?? GATHER_RATES.fish) * RAW_RATE)) * 1000;
    const sail = (length / Math.max(0.1, this.attributeAt(u.player, u.typeAt(t), 'speed', t) ?? u.speed)) * 1000;
    const phase = (t - a.t0) % (work + 2 * sail);
    if (phase < work) return null;
    const out = phase < work + sail;
    const { x, y, dx, dy } = alongRoute(a.route, length * (out ? (phase - work) / sail : 1 - (phase - work - sail) / sail));
    return { x, y, moving: true, trip: true, dir: out ? { dx, dy } : { dx: -dx, dy: -dy } };
  }

  #activityRecord(u, t) {
    for (let i = u.activities.length - 1; i >= 0; i--) {
      const a = u.activities[i];
      if (a.t0 <= t) return a.t1 > t ? a : null;
    }
    return null;
  }

  // Nearest finished building of its player that takes this resource, when the work
  // began; for a ship, one on its own water.
  #dropSite(unit, kind, at, t, ship = false) {
    const { player } = unit;
    const names = DROP_OFF[kind];
    let best = null;
    let bestD = ship ? FISHING_TRIP_MAX : TRIP_MAX;
    for (const b of this.buildings) {
      if (b.player !== player || b.startT + b.buildTime > t || b.removedAt <= t) continue;
      const name = this.objectName(b.typeId);
      if (ship ? !DOCK.test(name) : !names.includes(name) && !DROP_ANYTHING.test(name)) continue;
      const d = Math.hypot(b.x - at.x, b.y - at.y);
      if (d < bestD && (!ship || this.#getsTo(unit, at, b, b.size))) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  stateAt(t) {
    const units = [];
    for (const u of this.units) {
      if (u.spawnT > t) continue;
      if (u.removedAt <= t) {
        // Fallen and deleted units fade out instead of vanishing.
        if ((u.fell || u.deleted) && t < u.removedAt + FALLEN_MS) {
          // Where it fell: what was left of its way is not walked.
          units.push({ unit: u, typeId: u.typeAt(u.removedAt), ...u.positionAt(u.removedAt), moving: false, target: null, fading: 1 - (t - u.removedAt) / FALLEN_MS });
        }
        continue;
      }
      if (u.bird) {
        const { x0, y0 } = u.path[0];
        units.push({ unit: u, typeId: u.typeId, ...birdAt({ x: x0, y: y0, id: u.id }, t, this.data.map.size), moving: true, target: null, flying: true, health: null });
        continue;
      }
      if (u.hidden.length && u.hiddenAt(t)) continue; // inside a building
      const at = u.positionAt(t);
      // Back and forth on its route: no line to where it goes.
      if (at.moving && u.sold && u.segmentAt(t).auto) at.trip = true;
      const setup = u.setups ? u.setupAt(t) : null;
      const state = { unit: u, typeId: setup && setup.open === setup.p >= 0.5 ? TREBUCHET_UNPACKED : u.typeAt(t), ...at, ...(at.moving ? null : this.#tripAt(u, at, t)), health: this.healthAt(u, t) };
      // Halfway through (un)packing: the renderer turns one into the other.
      if (setup?.p < 1) state.setup = { from: setup.open ? u.typeAt(t) : TREBUCHET_UNPACKED, to: setup.open ? TREBUCHET_UNPACKED : u.typeAt(t), p: setup.p };
      if (u.loads?.findLast((l) => l.t <= t)?.full) state.loaded = true;
      if (u.relicTrips?.some((r) => r.t0 <= t && t < r.t1)) state.relic = true;
      units.push(state);
    }
    const buildings = [];
    const ruins = [];
    for (const b of this.buildings) {
      if (b.t > t) continue;
      if (b.removedAt <= t) {
        if (t < b.ruinUntil) ruins.push(b);
        continue;
      }
      // Placed but not started: a foundation (planned). Then the construction.
      const planned = t < b.startT;
      const until = Math.min(t, b.pausedAt ?? Infinity);
      const progress = planned ? 0 : b.buildTime > 0 ? Math.min(1, (until - b.startT) / b.buildTime) : 1;
      buildings.push({ building: b, progress, planned, health: planned ? null : this.healthAt(b, t, progress) });
    }
    const resigned = new Set([...this.resignedAt].filter(([, rt]) => rt <= t).map(([p]) => p));
    return { t, units, buildings, ruins, resigned };
  }

  /**
   * Arrows in the air at state.t (from stateAt): castles, towers and town
   * centers shoot volleys at the nearest enemies in range, or at what their
   * player told them to; archers and siege at what they were sent to attack,
   * once there. Each: { player, x0, y0, z0, x1, y1, z1, p (0..1 of the way),
   * kind (arrow, stone, boulder, bolt, ball, bullet or fire: SHOT_KINDS), seed, shot
   * (the game's numbers for it: its graphic, speed, arc..., see gamedata.py; or null) }.
   * Only how it looks: the hit points they take are worked out in #autoFight.
   */
  shotsAt(state) {
    return this.volleysAt(state).shots;
  }

  /**
   * shotsAt, and where stones landed a moment ago: impacts, each { player, x, y, p
   * (0..1 of IMPACT_MS), ms since then, big, seed, hit (the game's particle there, shown
   * up to HIT_MS, or null) }.
   */
  volleysAt(state) {
    const t = state.t;
    const shots = [];
    const impacts = [];
    const cell = 4;
    const grid = new Map();
    for (const s of state.units) {
      if (s.fading != null || s.unit.player <= 0) continue;
      const key = `${Math.floor(s.x / cell)},${Math.floor(s.y / cell)}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(s.unit);
    }
    // Shooter-specific volley times, so they don't all fire together.
    const volley = (seed) => t - volleyAge(seed, t, FIRE_PERIOD_MS);
    const lastsOf = (shot) => (shot?.hit ? HIT_MS : IMPACT_MS);
    const fly = (from, x0, y0, z0, x1, y1, z1, at, kind = 'arrow', shot = null) => {
      const flight = flightMs(Math.hypot(x1 - x0, y1 - y0), kind, shot);
      const p = (t - at) / flight;
      if (p >= 0 && p < 1) shots.push({ player: from, x0, y0, z0, x1, y1, z1, p, kind, seed: at % 997, shot });
      const landed = t - at - flight;
      if ((shot?.hit || kind === 'stone' || kind === 'boulder') && landed >= 0 && landed < lastsOf(shot)) {
        impacts.push({
          player: from, x: x1, y: y1, p: Math.min(1, landed / IMPACT_MS), ms: landed, big: kind === 'boulder', stone: kind === 'stone', seed: at % 997, hit: shot?.hit ?? null,
        });
      }
    };
    // Where the renderer shows a unit, if it moved it from its place (spread.js).
    const seen = (u, at) => {
      const off = state.apart?.get(u);
      return off ? { x: at.x + off.x, y: at.y + off.y } : at;
    };
    const ordered = new Map(); // building -> its last order
    for (const o of this.buildingShots) {
      if (o.t > t) break;
      ordered.set(o.from, o);
    }
    for (const { building: b, progress, planned } of state.buildings) {
      if (planned || progress < 1) continue;
      const fire = this.#fire(b);
      if (!fire) continue;
      const shot = this.#shotData(b.typeId);
      const z0 = shot?.z ? shot.z * ELEVATION_UNITS : fire.z;
      const shotT = volley(b.id ?? b.x * 997 + b.y);
      if (shotT < b.startT + b.buildTime) continue;
      const reach = fire.range + b.size / 2;
      const o = ordered.get(b);
      // An order on a building with hit points lasts until it falls (#orderShooters).
      const holds = o && (shotT < o.t + ATTACK_HOLD_MS
        || b.shootOrders?.some((x) => x.target === o.target && x.t === o.t && x.end > shotT));
      if (holds && o.target.removedAt > shotT && !(o.target.killedAt <= shotT)) {
        const at = o.target.positionAt ? o.target.positionAt(shotT) : o.target;
        if (Math.hypot(at.x - b.x, at.y - b.y) <= reach + (o.target.size ?? 0) / 2) {
          const arrows = this.#arrows(b, fire, shotT);
          const gap = Math.min(150, FIRE_PERIOD_MS / 2 / arrows);
          const to = seen(o.target, at);
          for (let i = 0; i < arrows; i++) fly(b.player, b.x, b.y, z0, to.x, to.y, 0.4, shotT + i * gap, fire.shot, shot);
          continue;
        }
      }
      // The nearest enemies where they were when the volley left.
      const near = [];
      const r = Math.ceil((reach + 2) / cell);
      const cx = Math.floor(b.x / cell);
      const cy = Math.floor(b.y / cell);
      for (let gx = cx - r; gx <= cx + r; gx++) {
        for (let gy = cy - r; gy <= cy + r; gy++) {
          for (const u of grid.get(`${gx},${gy}`) ?? []) {
            if (!this.#enemies(b.player, u.player) || u.spawnT > shotT || u.removedAt <= shotT) continue;
            if (u.hidden.length && u.hiddenAt(shotT)) continue;
            const at = u.positionAt(shotT);
            const d = Math.hypot(at.x - b.x, at.y - b.y);
            if (d <= reach) near.push({ at: seen(u, at), d });
          }
        }
      }
      near.sort((a, z) => a.d - z.d);
      const arrows = near.length ? this.#arrows(b, fire, shotT) : 0;
      const gap = Math.min(150, FIRE_PERIOD_MS / 2 / Math.max(1, arrows));
      for (let i = 0; i < arrows; i++) {
        const { at } = near[i % near.length];
        fly(b.player, b.x, b.y, z0, at.x, at.y, 0.4, shotT + i * gap, fire.shot, shot);
      }
    }
    for (const s of state.units) {
      const u = s.unit;
      if (!(u.targets || this.groundShots.get(u))) continue;
      const typeId = this.#gunType(u, t);
      const type = this.game?.units?.[typeId];
      // Rams and monks are of ranged classes but throw nothing.
      if (!RANGED_CLASSES.has(type?.class) || !(type.range > 0)) continue;
      const kind = this.#shotKind(typeId);
      const shot = this.#shotData(typeId);
      const lasts = lastsOf(shot);
      const reach = Math.max(RANGED_STOP, this.#reach(u, t)) + 1.5;
      const period = this.#reloadMs(u, t);
      const last = t - volleyAge(u.id ?? u.spawnT, t, period);
      // What left keeps flying whatever happens next: a slow shot from far (a trebuchet's
      // boulder) can still be in the air when the next one leaves or its target is gone.
      const flight = flightMs(reach + MAX_HALF_SIZE, kind, shot);
      const height = shot?.z ? shot.z * ELEVATION_UNITS : 0.5;
      const followed = this.#combatType(typeId).shoots;
      // The shots the fights worked out (#loose): nothing to guess.
      for (let i = followed && u.volleys ? u.volleys.length - 1 : -1; i >= 0; i--) {
        const v = u.volleys[i];
        if (v.t > t) continue;
        if (t - v.t >= flight + lasts) break;
        const out = seen(u, { x: v.x0, y: v.y0 });
        const to = v.target instanceof Unit ? seen(v.target, { x: v.x1, y: v.y1 }) : { x: v.x1, y: v.y1 };
        fly(u.player, out.x, out.y, height, to.x, to.y, v.target?.size ? 0.6 : v.target ? 0.4 : 0, v.t, kind, shot);
        // The handful of smaller stones that go with it, all over its blast: only a look.
        if (kind !== 'stone') continue;
        const spread = type.blast?.[0] ?? 0.5;
        for (let k = 1; k < (shot?.n ?? STONES); k++) {
          const seed = Math.sin(v.t * 0.37 + (u.id ?? u.spawnT) + k * 78.233) * 43758.5453;
          const far = spread * Math.sqrt(seed - Math.floor(seed));
          const angle = k * 2.4 + seed;
          fly(u.player, out.x, out.y, height, to.x + Math.cos(angle) * far, to.y + Math.sin(angle) * far, 0, v.t + k * 25, kind, shot);
        }
      }
      for (let shotT = last - Math.floor((flight + lasts) / period) * period; shotT <= last; shotT += period) {
        if (t - shotT >= flight + lasts || u.activityAt(shotT) !== 'attack' || u.removedAt <= shotT) continue;
        const o = this.#aimOf(u, shotT);
        if (!o || o.target.removedAt <= shotT) continue;
        if (followed && !(o.target.size && !this.game.buildings?.[o.target.typeId]?.hp)) continue; // those above
        const at = o.target.positionAt ? o.target.positionAt(shotT) : o.target;
        const from = u.positionAt(shotT);
        if (from.moving || Math.hypot(at.x - from.x, at.y - from.y) > reach + (o.target.size ?? 0) / 2) continue;
        const out = seen(u, from);
        const to = seen(o.target, at);
        fly(u.player, out.x, out.y, height, to.x, to.y, o.target.size ? 0.6 : 0.4, shotT, kind, shot);
      }
    }
    return { shots, impacts };
  }

  // What it is attacking at t: { t, target }, the last it was sent to (or went
  // for on its own), or null. Its last order may be to shoot at the ground (#groundFire).
  #aimOf(unit, t) {
    let o = null;
    for (const x of unit.targets ?? []) if (x.t <= t) o = x;
    for (const g of this.groundShots.get(unit) ?? []) {
      if (g.t <= t && (!o || g.t >= o.t)) o = { t: g.t, target: { x: g.x, y: g.y, removedAt: Infinity } };
    }
    return o;
  }

  // Between one blow or shot of a unit and the next, with its player's upgrades.
  #reloadMs(unit, t) {
    const reload = this.#stats(unit.player, this.#gunType(unit, t), t)?.reload;
    return reload > 0 ? Math.max(MIN_RELOAD, reload) * 1000 : FIRE_PERIOD_MS;
  }

  /**
   * A unit standing and attacking at t: how long ago it began its blow (ms; its shot
   * leaves SWING_LEAD_MS in, or when the game says, see shotsAt) and which way its target is ({ dx, dy }, or
   * null). Between blows it waits for its reload time, as in the game.
   */
  swingAt(unit, t) {
    const target = this.#aimOf(unit, t)?.target;
    const at = target && target.removedAt > t ? target.positionAt?.(t) ?? target : null;
    const from = at && unit.positionAt(t);
    const type = this.#gunType(unit, t);
    const lead = this.#shotData(type)?.lead ?? SWING_LEAD_MS;
    // Siege only swings for a shot it does take.
    const shot = this.#combatType(type).shoots && unit.volleys?.findLast((v) => v.t - lead <= t);
    return {
      ms: shot ? t + lead - shot.t : volleyAge(unit.id ?? unit.spawnT, t + lead, this.#reloadMs(unit, t)),
      dir: at ? { dx: at.x - from.x, dy: at.y - from.y } : null,
    };
  }

  /**
   * What a player is researching at t, in click order, with how far along each
   * is (0..1). Estimated: research times are the game's, without civilization
   * bonuses; the ones taken out of the queue are left out.
   */
  researchesAt(player, t) {
    const end = Math.min(this.duration, this.resignedAt.get(player) ?? Infinity);
    return this.researches
      .filter((r) => r.player === player && r.t0 <= t && t < r.t1 && r.t1 <= end)
      .map((r) => ({ techId: r.techId, name: r.name, t0: r.t0, t1: r.t1, progress: (t - r.t0) / (r.t1 - r.t0) }));
  }

  /** A villager (unknown trained units too: they almost always are). */
  isVillager(unit) {
    return this.#isVillager(unit);
  }

  /** A hunter still bringing its animal down at t: it shoots (it eats once the animal is down). */
  shootsPreyAt(unit, t) {
    const work = unit.workAt(t);
    return work?.kind === 'hunt' && !!work.prey && work.prey.killedAt > t;
  }

  /** What a hunted animal leaves when brought down (its carcass object type), or null. */
  carcassOf(typeId) {
    return this.game?.animals?.[typeId]?.dead ?? null;
  }

  /**
   * Each player's villagers at t by what they are doing (estimated): food (berries,
   * hunting, herding, farming, fishing from shore), wood, gold, stone, build,
   * idle (standing with nothing to do), other (walking somewhere, fighting) and
   * garrisoned (inside a building).
   */
  villagerJobsAt(t) {
    const out = new Map();
    for (const p of this.players) out.set(p.number, { total: 0, food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: 0, other: 0, garrisoned: 0 });
    for (const u of this.units) {
      if (u.player <= 0 || u.spawnT > t || u.removedAt <= t || !this.#isVillager(u)) continue;
      const row = out.get(u.player);
      if (!row) continue;
      row.total++;
      const job = VILLAGER_JOB[u.activityAt(t)];
      if (u.hidden.length && u.hiddenAt(t)) row.garrisoned++;
      else if (job) row[job]++;
      else if (u.positionAt(t).moving) row.other++;
      else row.idle++;
    }
    return out;
  }

  /**
   * Each player's stockpile (food + wood + gold + stone) at t, as the game had
   * it: the replay's last sync at or before t (about every 17 s). Exact, but
   * only the sum. Null if the replay doesn't carry it (parsed before November 2026).
   */
  resourcesAt(t) {
    const list = this.data.resource_totals;
    if (!list?.length) return null;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].t <= t) lo = mid + 1;
      else hi = mid;
    }
    const out = new Map();
    const at = list[lo - 1];
    for (const p of this.players) out.set(p.number, at ? at.players[p.number] ?? 0 : null);
    return out;
  }

  /**
   * Each player's stockpile at t by resource: { total, food, wood, gold, stone }.
   * The total is the game's (last sync at or before t); the split is estimated
   * and corrected to that total every sync (see economy.js). Null if the replay
   * doesn't carry the totals.
   */
  stockAt(t) {
    if (this.stock === undefined) this.stock = stockTimeline(this)?.players ?? null;
    if (!this.stock) return null;
    const out = new Map();
    for (const p of this.players) {
      const list = this.stock.get(p.number) ?? [];
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].t <= t) lo = mid + 1;
        else hi = mid;
      }
      const at = list[lo - 1];
      out.set(p.number, at ? { total: at.total, food: at.food, wood: at.wood, gold: at.gold, stone: at.stone } : null);
    }
    return out;
  }

  /**
   * Each player's score at t, like the one over the game's minimap (estimated:
   * the replay doesn't have it), with the game's rules as far as they are known:
   * economy, a tenth of what was gathered (from the game's totals, so close);
   * technology, a fifth of what its researches done cost; society, a fifth of
   * its castles and wonders standing; military, a fifth of what the enemy units
   * and buildings it brought down cost (the least exact: deaths and who caused
   * them are estimates; one nobody is known to have hit is shared among its
   * enemies). Economy is null without the totals (replays parsed before
   * November 2026).
   */
  scoresAt(t) {
    if (this.stock === undefined) this.stockAt(0);
    const stock = this.stock;
    const kills = this.#kills();
    const out = new Map();
    for (const p of this.players) {
      const end = Math.min(this.duration, this.resignedAt.get(p.number) ?? Infinity);
      let economy = null;
      if (stock) {
        const list = stock.get(p.number) ?? [];
        let at = null;
        for (const s of list) {
          if (s.t > t) break;
          at = s;
        }
        economy = Math.floor((at?.gathered ?? 0) / 10);
      }
      let tech = 0;
      for (const r of this.researches) {
        if (r.player === p.number && r.t1 <= t && r.t1 <= end) tech += costSum(this.game?.techs?.[r.techId]?.cost);
      }
      out.set(p.number, { total: 0, military: 0, economy, technology: Math.floor(tech / 5), society: 0 });
    }
    for (const k of kills) {
      if (k.t > t) break;
      for (const n of k.by) {
        const row = out.get(n);
        if (row) row.military += k.value / k.by.length / 5;
      }
    }
    for (const b of this.buildings) {
      if (b.player <= 0 || b.removedAt <= t || b.startT + b.buildTime > t || !SOCIETY.test(this.objectName(b.typeId))) continue;
      const row = out.get(b.player);
      if (row) row.society += costSum(this.game?.buildings?.[b.typeId]?.cost) / 5;
    }
    for (const row of out.values()) {
      row.military = Math.floor(row.military);
      row.society = Math.floor(row.society);
      row.total = row.military + (row.economy ?? 0) + row.technology + row.society;
    }
    return out;
  }

  // Enemy units and buildings brought down, by time: { t, value, by: [players] }.
  #kills() {
    if (this.killList) return this.killList;
    const list = [];
    const add = (victim, t, value, by) => {
      if (!value) return;
      if (by != null && this.#enemies(by, victim.player)) {
        list.push({ t, value, by: [by] });
        return;
      }
      const enemies = this.players.map((p) => p.number)
        .filter((n) => this.#enemies(n, victim.player) && (this.resignedAt.get(n) ?? Infinity) > t);
      if (enemies.length) list.push({ t, value, by: enemies });
    };
    for (const u of this.units) {
      if (u.player <= 0 || !u.fell || u.deleted || u.dropped || !Number.isFinite(u.removedAt)) continue;
      if ((this.resignedAt.get(u.player) ?? Infinity) <= u.removedAt) continue;
      add(u, u.removedAt, costSum(this.game?.units?.[u.typeAt(u.removedAt - 1)]?.cost), u.hitBy);
    }
    for (const b of this.buildings) {
      if (b.player <= 0 || !b.razed || !Number.isFinite(b.removedAt)) continue;
      add(b, b.removedAt, costSum(this.game?.buildings?.[b.typeId]?.cost), b.razedBy);
    }
    this.killList = list.sort((a, b) => a.t - b.t);
    return this.killList;
  }

  /**
   * Each player's army at t by kind (estimated: units come out when their
   * training should end, and deaths are guesses): infantry, archers, cavalry,
   * siege, ships, monks and other (soldiers of unknown kind). Villagers,
   * herdables, fishing and trade are not army.
   */
  armyAt(t) {
    const out = new Map();
    for (const p of this.players) out.set(p.number, { total: 0, infantry: 0, archers: 0, cavalry: 0, siege: 0, ships: 0, monks: 0, other: 0 });
    for (const u of this.units) {
      if (u.player <= 0 || u.spawnT > t || u.removedAt <= t) continue;
      const row = out.get(u.player);
      const kind = row && this.#armyKind(u.typeAt(t));
      if (!kind) continue;
      row.total++;
      row[kind]++;
    }
    return out;
  }

  #armyKind(typeId) {
    if (typeId == null) return null; // unknown trained units are almost always villagers
    const cls = this.game?.units?.[typeId]?.class;
    if (cls != null) return ARMY_CLASSES[cls] ?? (CIVILIAN_CLASSES.has(cls) ? null : 'other');
    const name = this.objectName(typeId);
    if (name === 'Villager' || HERDABLE.test(name) || /Fishing|Trade|Transport|King/.test(name)) return null;
    if (this.objectCategory(typeId) !== 'unit') return null;
    return SIEGE_NAME.test(name) ? 'siege' : 'other';
  }

  /**
   * A summary per player at t: age (exact with the game's notices), units
   * alive (villagers and army, estimated), researches done (estimated end),
   * buildings standing (walls and farms apart) and its actions in the last
   * minute (APM now, exact; counted like the analysis).
   */
  overviewAt(t) {
    const out = new Map();
    for (const p of this.players) {
      const end = Math.min(this.duration, this.resignedAt.get(p.number) ?? Infinity);
      out.set(p.number, {
        age: this.ageAt(p.number, t),
        apm: this.#actionsBetween(p.number, t - APM_WINDOW_MS, t),
        villagers: 0,
        army: 0,
        researches: this.researches.filter((r) => r.player === p.number && r.t1 <= t && r.t1 <= end && !AGE_TECHS[r.techId]).length,
        buildings: 0,
        walls: 0,
        farms: 0,
        relics: this.relicsAt(p.number, t),
      });
    }
    for (const u of this.units) {
      if (u.player <= 0 || u.spawnT > t || u.removedAt <= t) continue;
      const row = out.get(u.player);
      if (!row) continue;
      if (this.#isVillager(u)) row.villagers++;
      else if (this.#armyKind(u.typeAt(t))) row.army++;
    }
    for (const b of this.buildings) {
      if (b.player <= 0 || b.t > t || b.removedAt <= t || b.startT + b.buildTime > t) continue;
      const row = out.get(b.player);
      if (!row) continue;
      const name = this.objectName(b.typeId);
      if (b.line || /Wall|Gate|Palisade/.test(name)) row.walls++;
      else if (name === 'Farm') row.farms++;
      else row.buildings++;
    }
    return out;
  }

  // How many actions a player took in (from, to], from its sorted action times.
  #actionsBetween(player, from, to) {
    if (!this.actionTimes) {
      this.actionTimes = new Map();
      for (const e of this.data.timeline) {
        if (NOT_ACTIONS.has(e.type)) continue;
        let list = this.actionTimes.get(e.player);
        if (!list) this.actionTimes.set(e.player, (list = []));
        list.push(e.t);
      }
      for (const list of this.actionTimes.values()) list.sort((a, b) => a - b);
    }
    const list = this.actionTimes.get(player) ?? [];
    const after = (x) => {
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid] <= x) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    return after(to) - after(from);
  }

  /** Where a building's gather point (rally flag) is at time t, or null if none was set. Exact. */
  rallyAt(building, t) {
    let found = null;
    for (const r of building.rallyPoints ?? []) {
      if (r.t > t) break;
      found = r;
    }
    return found && { x: found.x, y: found.y };
  }

  /**
   * Where the recorder's camera was at t ({ x, y }, exact to a tile), or null if
   * the replay doesn't have it. It glides between close points and stays put otherwise.
   */
  cameraAt(t) {
    const list = this.data.camera;
    if (!list?.length) return null;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].t <= t) lo = mid + 1;
      else hi = mid;
    }
    const a = list[Math.max(0, lo - 1)];
    const b = list[lo];
    if (!b || t < a.t || b.t - a.t > CAMERA_GLIDE_MS || Math.hypot(b.x - a.x, b.y - a.y) > CAMERA_JUMP) return { x: a.x, y: a.y };
    const k = (t - a.t) / (b.t - a.t);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }

  /**
   * Flares showing at t: { player, x, y, p } with p how far along it is (0 to 1).
   * With `seenBy`, only those sent to that player (or by them).
   */
  flaresAt(t, seenBy = null) {
    this.flares ??= this.data.timeline.filter((e) => e.type === 'FLARE' && e.x != null);
    return this.flares
      .filter((e) => e.t <= t && t < e.t + FLARE_MS && (seenBy == null || e.player === seenBy || !e.targets || e.targets[seenBy]))
      .map((e) => ({ player: e.player, x: e.x, y: e.y, p: (t - e.t) / FLARE_MS }));
  }

  /** Age (1 Dark .. 4 Imperial) a player is in at time t (exact with the game's notices, else estimated). */
  ageAt(player, t) {
    let age = 1;
    for (const a of this.ageUps.get(player) ?? []) if (a.t <= t && a.age > age) age = a.age;
    return age;
  }

  /**
   * Every age arrival (2 Feudal .. 4 Imperial), sorted by time: for
   * flags on the timeline. Arrivals after the end of the match or after the
   * player resigned are left out (the research never finished).
   */
  ageMarks() {
    const marks = [];
    for (const [player, list] of this.ageUps) {
      const end = Math.min(this.duration, this.resignedAt.get(player) ?? Infinity);
      for (const a of list) if (a.t <= end) marks.push({ player, age: a.age, t: a.t });
    }
    return marks.sort((a, b) => a.t - b.t || a.player - b.player);
  }

  /** Last place a player gave an order at or before t, else their start. */
  focusOf(player, t) {
    let found = null;
    for (const f of this.focusPoints) {
      if (f.t > t) break;
      if (f.player === player) found = f;
    }
    return found ?? { t: 0, player, ...(this.playerByNumber.get(player)?.start ?? { x: 0, y: 0 }) };
  }

  /**
   * Where the action is: the place with the most positioned orders in the last
   * `windowMs` of game time (recent ones weigh more), from players still in the
   * game. Null if nobody gave a positioned order in that window.
   */
  hotspot(t, { windowMs = 20_000, radius = 12 } = {}) {
    const recent = [];
    for (const f of this.focusPoints) {
      if (f.t > t) break;
      if (f.t < t - windowMs) continue;
      const resigned = this.resignedAt.get(f.player);
      if (resigned == null || resigned > t) recent.push(f);
    }
    if (!recent.length) return null;
    const weight = (f) => 0.3 + 0.7 * (1 - (t - f.t) / windowMs);
    let best = null;
    for (const f of recent) {
      let score = 0;
      let x = 0;
      let y = 0;
      for (const g of recent) {
        if (Math.abs(g.x - f.x) > radius || Math.abs(g.y - f.y) > radius) continue;
        const w = weight(g);
        score += w;
        x += g.x * w;
        y += g.y * w;
      }
      if (!best || score > best.score) best = { score, x: x / score, y: y / score };
    }
    return { x: best.x, y: best.y, score: best.score };
  }

  /** Most recent positioned order by a player still in the game. */
  latestFocus(t) {
    let found = null;
    for (const f of this.focusPoints) {
      if (f.t > t) break;
      const resigned = this.resignedAt.get(f.player);
      if (resigned == null || resigned > t) found = f;
    }
    return found;
  }

  logUntil(t) {
    let end = 0;
    while (end < this.log.length && this.log[end].t <= t) end++;
    return this.log.slice(0, end);
  }
}
