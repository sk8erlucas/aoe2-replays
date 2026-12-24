// Colors and per-type numbers used by the viewer. All values are our own
// approximations: nothing here is extracted from the game files.

export const TERRAIN_COLORS = {
  grass: '#5f8f3e',
  forest: '#3d6b2c',
  water: '#2d6aa8',
  deep_water: '#1f4e86',
  shallows: '#5b93c4',
  sand: '#d6bb7f',
  road: '#b39566',
  snow: '#e8eef0',
  farm: '#a08040',
  rock: '#80776b',
};

export const RESOURCE_COLORS = {
  tree: '#1e4a1a',
  gold: '#f5cd3c',
  stone: '#c4c4c4',
  berries: '#c4386d',
  fish: '#7fa8b8',
  relic: '#ffffff',
};

export const ANIMAL_COLOR = '#8a5a30';

// Keyed by DE color_id, which is 0-based: in the sample replay the player who
// quit at 0:01 has color_id 5 and a teammate's chat says "report purple".
export const PLAYER_COLORS = {
  0: '#3a6fe0', // blue
  1: '#e2342c', // red
  2: '#3caf4a', // green
  3: '#f0d12e', // yellow
  4: '#2ec4c8', // teal
  5: '#9a52d8', // purple
  6: '#a0a0a0', // gray
  7: '#f08c28', // orange
};
// The game's own (spritecolors.json), for what is painted in its sprites: the ones above
// are ours, softer, for the interface, the minimap and whatever is drawn without sprites.
export const SPRITE_COLORS = {
  0: '#0000ff', 1: '#ff0000', 2: '#00a91b', 3: '#d6d61b', 4: '#7beff0', 5: '#8a13f7', 6: '#666666', 7: '#ff9205',
};

// Building footprint in tiles, by name. Unknown buildings use DEFAULT_FOOTPRINT.
export const FOOTPRINTS = {
  'Town Center': 4,
  House: 2,
  Mill: 2,
  'Lumber Camp': 2,
  'Mining Camp': 2,
  Barracks: 3,
  'Archery Range': 3,
  Stable: 3,
  Blacksmith: 3,
  Market: 4,
  Monastery: 3,
  University: 3,
  Castle: 4,
  Dock: 3,
  Farm: 3,
  'Palisade Wall': 1,
  'Stone Wall': 1,
  Outpost: 1,
  'Watch Tower': 1,
};
export const DEFAULT_FOOTPRINT = 2;

// Build time in game seconds with one builder.
export const BUILD_TIMES = {
  House: 25,
  Mill: 35,
  'Lumber Camp': 35,
  'Mining Camp': 35,
  Farm: 15,
  'Palisade Wall': 5,
  Barracks: 50,
};
export const DEFAULT_BUILD_TIME = 40;

// Train time in game seconds.
export const TRAIN_TIMES = {
  Villager: 25,
  'Scout Cavalry': 30,
};
export const DEFAULT_TRAIN_TIME = 25;

// Movement speed in tiles per game second.
export const SPEEDS = {
  Villager: 0.8,
  'Scout Cavalry': 1.2,
  Pig: 0.7,
  Sheep: 0.7,
};
export const DEFAULT_SPEED = 1.0;

// Extra objects that make up a Town Center; only the main one (109) is drawn.
export const HIDDEN_OBJECT_TYPES = new Set([618, 619, 620, 1649, 890]);

// Resource amounts and effective gather rates (per villager, per game second,
// including walks to the drop-off). Estimates: a replay never says how much
// was gathered, only who was told to gather what.
export const RESOURCE_AMOUNTS = {
  tree: 100,
  gold: 800,
  stone: 350,
  berries: 125,
};

// Seconds each load takes besides the work itself and the walk to the drop site and
// back (a new tree, others in the way). Fitted against seven matches' exact totals;
// with these, what comes in depends on how far each one's drop site is.
export const TRIP_EXTRA_S = { tree: 6, gold: 1, stone: 4, berries: 0 };
// Per game second, walks included: for whoever's drop site isn't known (yet), and
// without the game's data.
export const GATHER_RATES = {
  tree: 0.31,
  gold: 0.33,
  stone: 0.28,
  berries: 0.3,
  fish: 0.4,
};
// Fishing ships are slower at shore fish and traps (the game's rates, less the trips like the rest).
export const SHORE_FISH_RATE = 0.17;
export const FISH_TRAP_RATE = 0.25;
// Fish by object type -> food (the game's). Of these, villagers only reach the ones by the shore.
export const FISH_FOOD = {
  53: 200, 61: 350, 69: 200, 450: 350, 451: 350, 452: 200, 454: 200, 455: 225, 456: 225, 457: 225, 458: 225, 459: 225,
  460: 200, 461: 200, 1141: 200,
};
export const SHORE_FISH = new Set([69, 1141]);

// What stays on the ground, in game time (the game's data): a felled tree's stump,
// a farm and the rubble of any other building.
export const STUMP_MS = 180_000;
export const FARM_RUIN_MS = 180_000;
export const RUIN_MS = 60_000;

// Farmers, per game second, walks included. Estimated like the rest.
export const FARM_RATE = 0.31;
// Gold a relic in a monastery gives its player, per game second (the game's).
export const RELIC_GOLD = 0.5;
// Aztec relics give a third more. (Burgundian ones food too, left to the
// reconciliation with the replay's totals: how much is not in the game's data.)
export const RELIC_BONUS = { Aztecs: 4 / 3 };
// What each player starts with in a standard game: food, wood, gold, stone.
export const STARTING_STOCK = [200, 200, 100, 200];
// Added when nobody starts with a town center (Nomad and the like): what one costs.
// Two matches of eight players: every first total is 1075, against 700 elsewhere.
export const NOMAD_STOCK = [0, 275, 0, 100];
// What some civilizations start with on top. These change between versions of the
// game, so each is only believed if the replay's first exact total agrees (startingStock).
export const STARTING_BONUS = {
  Persians: [50, 50, 0, 0],
  Lithuanians: [100, 0, 0, 0],
  Chinese: [-200, -50, 0, 0],
  Mayans: [-50, 0, 0, 0],
  Huns: [0, -100, 0, 0],
};
// The market (prices shared by everyone): each 100 bought costs price * 1.3 in
// gold and raises the price by 3; each 100 sold gives price * 0.7 and lowers it by 3.
export const MARKET_START_PRICE = 100;
export const MARKET_STEP = 3;
// Tributes cost the sender this much on top (Coinage and Banking lower it: not modelled).
export const TRIBUTE_FEE = 0.3;

// Gold a cart or cog brings home for its gold-making distance (#tradeGold), fitted
// against the replays' totals: the game doesn't have the formula in its data.
export const TRADE_GOLD = 0.78;

// How far (tiles) a gatherer looks for the next resource of the same kind.
export const RETARGET_RADIUS = 8;
// Villagers done with their food look this far for an animal already being hunted
// (a lured boar sits by the town center, a few tiles from the sheep under it). Estimated.
export const HUNTED_REACH = 12;

// Fighting. A replay says who was told to attack what, never who won or when the
// target fell: an attacker walks up to its target and fights for this long, or
// until its next order.
export const ATTACK_HOLD_MS = 25_000;
// Unit classes (game data) that fight from a distance, and where they stop (tiles).
export const RANGED_CLASSES = new Set([0, 13, 18, 22, 36, 44, 51, 54, 55]);
export const RANGED_STOP = 5;
export const MELEE_STOP = 0.8;
// What shoots on its own, by building name: range (tiles from its edge) and
// arrows per volley, drawn from where they would leave. Only how it looks:
// arrows hit nothing (a replay has no hit points). Approximate.
export const BUILDING_FIRE = {
  Castle: { range: 8, arrows: 3, z: 2.2 },
  Krepost: { range: 8, arrows: 2, z: 1.8 },
  Donjon: { range: 7, arrows: 1, z: 1.8 },
  'Town Center': { range: 6, arrows: 2, z: 1.6 },
  'Watch Tower': { range: 8, arrows: 1, z: 2.2 },
  'Guard Tower': { range: 8, arrows: 1, z: 2.2 },
  Keep: { range: 8, arrows: 1, z: 2.4 },
  'Fortified Tower': { range: 8, arrows: 2, z: 2.2 },
  'Bombard Tower': { range: 8, arrows: 1, z: 2.2, shot: 'ball' },
};
// Soldiers fight on their own, as in the game, by stance (STANCE command):
// aggressive (the default) takes on enemies in sight and chases them;
// defensive too, but goes back after a short chase; stand ground only shoots
// (or hits) what is in reach, without moving; no attack, nothing. Attack-move
// and patrol fight what they meet on the way and then go on. Looked at every
// COMBAT_STEP_MS of game time. Approximate: where the replay has them, the
// game's own counts say how many fall and when (losses.js).
export const STANCES = ['aggressive', 'defensive', 'stand', 'none'];
export const COMBAT_STEP_MS = 2000;
// Healing (see Replay#heal). A villager gives a building back 750 hit points a
// minute, and siege and ships a quarter of that (the game's data); how much each
// extra villager adds and how near a monk heals on its own are estimated.
export const REPAIR_RATE = 12.5; // a second
export const REPAIR_UNIT_SHARE = 0.25;
export const REPAIR_HELPER_SHARE = 0.5;
export const MONK_HEAL_RANGE = 4; // tiles
export const DEFENSIVE_CHASE = 5; // tiles from where it stood before going back
export const MIN_SIGHT = 4; // tiles: units with a shorter line of sight still react this far
// Seconds between volleys (buildings and ranged units), and how fast an arrow flies (tiles/s).
export const FIRE_PERIOD_MS = 2000;
export const ARROW_SPEED = 8;
// What each one shoots, by unit name (first match; arrows otherwise), and how
// fast it flies (tiles/s). Only how it looks; speeds are rough.
export const SHOT_KINDS = [
  [/Trebuchet/, 'boulder'],
  [/Mangonel|Onager|Dromon/, 'stone'],
  [/Scorpion|Ballista|Lou Chuan|Rocket Cart/, 'bolt'],
  [/Bombard Cannon|Houfnice|Cannon Galleon/, 'ball'],
  [/Hand Cannoneer|Janissary|Conquistador|Organ Gun|Hussite Wagon/, 'bullet'],
  [/Fire (Galley|Ship)/, 'fire'],
];
export const SHOT_SPEEDS = { arrow: ARROW_SPEED, stone: 6, boulder: 5, bolt: 11, ball: 12, bullet: 24, fire: 7 };
// Siege (the game's numbers, from its community wiki; the rest is in game-data.json):
// how long a trebuchet takes to unpack or to pack (game time), what each infantry unit
// riding in a ram adds to its speed and to its attack on buildings, and the share of
// its damage a scorpion's bolt does to those it goes through besides its target.
export const SETUP_MS = 11_100;
export const RAM_CREW_SPEED = 0.05;
export const RAM_CREW_ATTACK = 10;
export const PIERCED_SHARE = 0.5;
// Stones a mangonel throws at once when game-data.json lacks the game's (`shot.n`: 5 to 10).
// Only the first one does damage.
export const STONES = 5;
// Food in a hunted or herded animal, and how fast one villager takes it (per
// game second, walks included). The animal disappears when its food runs out.
export const ANIMAL_FOOD = { Sheep: 100, Goose: 100, Turkey: 100, Llama: 100, Pig: 100, Cow: 150, 'Water Buffalo': 150, Goat: 100, Chicken: 75, Capybara: 100, Deer: 140, Zebra: 140, Ostrich: 140, Guanaco: 140, Boar: 340, Tapir: 340, Elephant: 340, Rhinoceros: 340, Elk: 380, Walrus: 400, 'Polar Bear': 0 };
export const DEFAULT_ANIMAL_FOOD = 140;
export const MEAT_RATE = 0.34;
// Sheep and the like.
export const HERD_RATE = 0.3;
// A carcass left with some food rots away in the game; here it vanishes after this long
// without eaters. Estimated.
export const CARCASS_ROT_MS = 120_000;
// An animal its player names again in an order later than this is not one
// their hunters move on to by themselves: they push it home or send someone to
// it then (see Replay#laterUse). Estimated.
export const LATER_USE_MS = 10_000;
// A unit whose last order was an attack, and that its player never ordered again
// though they kept playing this long, is taken as fallen in that fight.
export const FALLEN_AFTER_MS = 60_000;
// The same for a unit last sent this close to an enemy building or base (tiles).
export const ENEMY_BUILDING_REACH = 6;
export const ENEMY_BASE_RADIUS = 18;
// How long a fallen unit takes to fade out.
export const FADE_MS = 2_000;
// It falls and its body sinks into the ground: this long in all (the game's: 30 frames of a second).
export const FALLEN_MS = 30_000;
// A blow or shot starts this long before it lands or leaves (drawing the bow, raising the sword).
export const SWING_LEAD_MS = 350;
// How long the dust of a stone that landed hangs, game time. Estimated.
export const IMPACT_MS = 700;
// The game's own smoke where a shot lands lasts up to this long.
export const HIT_MS = 2000;
// A tree falls after this much chopping; from then on its wood is taken from the
// ground, as in the game. Estimated.
export const TREE_FALL_MS = 5_000;

// Animals a villager herds (shepherd) rather than hunts.
export const HERDABLE = /^(Sheep|Goose|Turkey|Llama|Cow|Pig|Water Buffalo|Goat|Chicken|Capybara)\b/;
// Hunted only after luring them one at a time: hunters never move on to the next by themselves.
export const DANGEROUS_ANIMALS = /\b(Boar|Tapir|Javelina|Elephant|Rhinoceros|Bear|Elk|Walrus)\b/;

// Builders of a drop site start gathering the closest of these within reach (tiles).
// A town center takes any of them; a mill with no berries around leaves them idle.
export const DROP_SITES = {
  'Lumber Camp': ['tree'], 'Mining Camp': ['gold', 'stone'], Mill: ['berries'],
  'Town Center': ['tree', 'gold', 'stone', 'berries'],
};
export const DROP_SITE_REACH = 8;

// Research time (game seconds) of the techs that hold up a town center's queue, by legend name.
export const RESEARCH_TIMES = {
  Loom: 25, Wheelbarrow: 75, 'Hand Cart': 55, 'Town Watch': 25, 'Town Patrol': 40,
  'Feudal Age': 130, 'Castle Age': 160, 'Imperial Age': 190,
};

// Age techs: id -> [age it leads to, research time in game seconds].
export const AGE_TECHS = {
  101: [2, 130],
  102: [3, 160],
  103: [4, 190],
};
