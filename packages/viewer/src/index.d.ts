import type { Player, ReplayData } from '@aoe2-replays/shared';

/** What a shot looks like in the air. */
export type ShotKind = 'arrow' | 'stone' | 'boulder' | 'bolt' | 'ball' | 'bullet' | 'fire';
/** The game's own numbers for what a unit or building shoots. */
export interface ShotData {
  /** Its graphic. */
  g: string;
  /** Tiles per second. */
  v: number;
  /** Height of its arc over the distance. */
  arc: number;
  /** Height it leaves from, in elevation levels. */
  z: number;
  /** Ms into the blow it leaves at. */
  lead?: number;
  /** Particles where it lands and where it leaves. */
  hit?: string;
  muzzle?: string;
}

/** Structured so each UI language words it its own way. */
export interface LogEntry {
  t: number;
  player: number | null;
  kind: 'build' | 'queue' | 'dequeue' | 'research' | 'resign' | 'delete' | 'chat';
  /** Object or technology name (game names, in English). */
  name?: string;
  amount?: number;
  /** Wall pieces in one command. */
  segments?: number;
  /** A wall whose foundations were all deleted before anyone started them. */
  cancelled?: boolean;
  /** Chat message. */
  text?: string;
}

export class Unit {
  id: number | null;
  player: number;
  typeId: number | null;
  spawnT: number;
  /** When it left the game: deleted by its owner, eaten, or estimated fallen (Infinity if never). */
  removedAt: number;
  /** removedAt is an estimated death in a fight. */
  fell: boolean;
  /** It fell in a fight the engine worked out (its hit points ran out). */
  killed?: boolean;
  /** A monk took it at `removedAt`: it goes on as another Unit, with the same id, of its new player. */
  converted?: boolean;
  /** The gold a trade cart or cog brought home, each round (estimated). */
  sold?: Array<{ t: number; gold: number }>;
  /** The orders show it died within this window (see Replay#deathEvidence). */
  fellExact?: { from: number; to: number; t: number };
  /** Hit points left, once it has been hit. */
  hp?: number;
  /** A hunted animal: when it was brought down (then it is a carcass being eaten), else Infinity. */
  killedAt: number;
  approx: boolean;
  positionAt(t: number): { x: number; y: number; moving: boolean; target: { x: number; y: number } | null };
  /**
   * What the unit is doing at t, estimated: a resource category ('tree', 'gold', 'stone', 'berries', 'fish'),
   * 'build', 'farm', 'hunt', 'shepherd', 'attack', or null.
   */
  activityAt(t: number): string | null;
  /** The activity running at t (kind as in activityAt; prey: the animal a hunter or shepherd is after), or null. */
  workAt(t: number): { t0: number; t1: number; kind: string; prey?: Unit } | null;
  /** Upgrades it got while alive (Knight -> Cavalier), chronological. */
  upgrades: Array<{ t: number; typeId: number }>;
  /** Inside a building or a transport (garrisoned) at t: not drawn. */
  hiddenAt(t: number): boolean;
  /** Its type at t: `typeId` (trained, already upgraded if it came out after the research) or the last upgrade by then. */
  typeAt(t: number): number | null;
  /** The formation its player picked for it by t (FORMATION), or null for the engine's usual spread. */
  formationAt(t: number): 'line' | 'box' | 'staggered' | 'flank' | null;
}

export interface Building {
  id: number | null;
  player: number;
  typeId: number;
  x: number;
  y: number;
  t: number;
  size: number;
  /** When its construction begins (the first builder arrives), estimated. */
  startT: number;
  buildTime: number;
  /** When its owner deleted it (Infinity if never). */
  removedAt: number;
  /** Until when its rubble shows. */
  ruinUntil: number;
  /** Type whose sprite it uses, when not its own (a map's gate drawn as the built one). */
  drawAs?: number;
  /** Gates: times its player locked or unlocked it (GATE), chronological; see Replay.gateLocked. */
  locks: number[] | null;
}

export interface State {
  t: number;
  units: Array<{
    unit: Unit;
    /** The unit's type at this time (see Unit.typeAt). */
    typeId: number | null;
    x: number;
    y: number;
    moving: boolean;
    target: { x: number; y: number } | null;
    /** A gatherer walking a load to its drop site and back (estimated); `loaded` on the way there. */
    trip?: boolean;
    /** Also carts and cogs bringing goods home. */
    loaded?: boolean;
    /** A monk carrying a relic (estimated). */
    relic?: boolean;
    /** A trebuchet unpacking or packing: the looks (types) it turns from and to, and how far along (0..1). */
    setup?: { from: number; to: number; p: number };
    /** 1 → 0 from when a unit falls until its body is gone (FALLEN_MS). */
    fading?: number;
    /** A bird, up in the air (birds.js); `dir` is where it heads. */
    flying?: boolean;
    dir?: { dx: number; dy: number };
    /** Share of its hit points left, 0..1 (estimated, see Replay.healthAt); null for Gaia or without data. */
    health: number | null;
  }>;
  /**
   * `planned`: placed but not started yet (a foundation; walls only, see #wall).
   * `health`: share of its hit points, construction included (see Replay.healthAt).
   */
  buildings: Array<{ building: Building; progress: number; planned: boolean; health: number | null }>;
  /** Buildings gone a short while ago (about a minute, or until built over): drawn as rubble. */
  ruins: Building[];
  resigned: Set<number>;
  /** Set by the renderer: how far it draws each unit from where the engine has it (spread.js). */
  apart?: Map<Unit, { x: number; y: number }>;
}

export type Hit =
  | ({ kind: 'unit' } & State['units'][number])
  | ({ kind: 'building' } & State['buildings'][number])
  | { kind: 'mine'; mine: Mine };

export interface Mine {
  id: number;
  category: 'gold' | 'stone';
  x: number;
  y: number;
  /** At the start (the replay's). */
  amount: number;
  /** When it ran out (estimated), or Infinity. */
  depletedAt: number;
}

/** Food, wood, gold, stone. */
export type Cost = [number, number, number, number];

/** Game data made by tools/sprites (game-data.json). */
export interface GameData {
  /**
   * cost: [food, wood, gold, stone] (missing if free); pop: population it takes, only if not 1; r: room it takes, tiles from its centre;
   * blast: splash radius (tiles) and the game's blast level (1 or less also fells trees: onagers);
   * walk, blow: how long its steps and its attack animation take (ms); shot: what it shoots.
   */
  units: Record<string, { speed: number; class: number; r?: number; train: Array<[number, number]>; cost?: Cost; pop?: number; blast?: [number, number]; walk?: number; blow?: number; shot?: ShotData }>;
  /** pop: population room it gives (a house 5). */
  buildings: Record<string, { size: number; buildTime: number; cost?: Cost; pop?: number; blow?: number; shot?: ShotData }>;
  /** Tech id -> where it is researched ([building type, seconds]), its cost and the units it upgrades ([from, to]). */
  techs?: Record<string, { at: Array<[number, number]>; up?: Array<[number, number]>; cost?: Cost }>;
  /** What each map object carries (a gold mine 800, a javelina 300): food, wood, gold or stone. */
  gaia?: Record<string, number>;
  /** English names of the units techs upgrade to (no replay command names them). */
  names?: Record<string, string>;
  /** Hunted and herded animals: hit points, armours ([class, amount]) and the carcass object they leave (dead). */
  animals?: Record<string, { hp: number; arm: Array<[number, number]>; dead?: number; speed?: number }>;
  /** What a villager at each task, a fishing ship and a cart work at (object type -> rate per second). */
  work?: Record<string, number>;
  /** A hunting villager's attacks ([class, amount]), reload (s) and range (tiles). */
  hunter?: { atk: Array<[number, number]>; reload: number; range: number };
}

export interface VillagerJobs {
  total: number;
  food: number;
  wood: number;
  gold: number;
  stone: number;
  build: number;
  /** Standing with nothing to do. */
  idle: number;
  /** Walking somewhere or fighting. */
  other: number;
  /** Inside a building (town bell, garrison). */
  garrisoned: number;
}

export type ArmyKind = 'infantry' | 'archers' | 'cavalry' | 'siege' | 'ships' | 'monks' | 'other';

export type Army = { total: number } & Record<ArmyKind, number>;

export interface PlayerOverview {
  age: number;
  /** Actions in the last minute (exact). */
  apm: number;
  villagers: number;
  army: number;
  /** Researches done (ages apart). */
  researches: number;
  /** Standing finished buildings, walls and farms apart. */
  buildings: number;
  walls: number;
  farms: number;
  /** Relics in its monasteries (estimated). */
  relics: number;
}

/** A research as the engine places it: started when its building's queue frees up, done after its research time (estimated). */
export interface Research {
  player: number;
  techId: number;
  name: string;
  building: Building | null;
  /** When it was clicked (and paid); t0 is when it starts, after what was queued before. */
  clickedAt: number;
  t0: number;
  t1: number;
}

/** Taken out of a production queue: paid when queued (at), given back at t. */
export interface Cancelled {
  player: number;
  t: number;
  at: number;
  unitId?: number;
  techId?: number;
}

export class Replay {
  /** The busiest place (most positioned orders, recent ones weigh more) in the last seconds of game time. */
  /**
   * For a unit standing and attacking: how long ago it began its blow (ms) and which way
   * its target is, or null. Its reload time is the game's; when each blow falls, ours.
   */
  swingAt(unit: Unit, t: number): { ms: number; dir: { dx: number; dy: number } | null };
  /** A building's gather point at time t (exact), or null. */
  rallyAt(building: Building, t: number): { x: number; y: number } | null;
  hotspot(t: number, options?: { windowMs?: number; radius?: number }): { x: number; y: number; score: number } | null;
  /** All at once: seconds in a long match. In a page, use `build`. */
  constructor(data: ReplayData, options?: { gameData?: GameData | null });
  /** The same without blocking the page. `onProgress` gets the share done (0..1); aborting rejects. */
  static build(
    data: ReplayData,
    options?: { gameData?: GameData | null; onProgress?: (share: number) => void; signal?: AbortSignal },
  ): Promise<Replay>;
  game: GameData | null;
  data: ReplayData;
  duration: number;
  players: Player[];
  playerByNumber: Map<number, Player>;
  resignedAt: Map<number, number>;
  /** Each player's age arrivals (2 Feudal .. 4 Imperial): exact with the game's notices, else estimated. */
  ageUps: Map<number, Array<{ age: number; t: number }>>;
  /** A villager (unknown trained units too: they almost always are). */
  isVillager(unit: Unit): boolean;
  /** A hunter still bringing its animal down at t: it shoots (it eats once the animal is down). */
  shootsPreyAt(unit: Unit, t: number): boolean;
  /** What a hunted animal leaves when brought down (its carcass object type), or null. */
  carcassOf(typeId: number | null): number | null;
  log: LogEntry[];
  /** Each tech once per player (a repeated click is ignored), in click order. */
  researches: Research[];
  cancelled: Cancelled[];
  /** Each relic a player put in one of its monasteries, from then until it fell (estimated). */
  relics: Array<{ id: number; player: number; t0: number; t1: number }>;
  /** Relics in a monastery of `player` at t (estimated). */
  relicsAt(player: number, t: number): number;
  objectName(typeId: number): string;
  /** What a player is researching at t (estimated), with progress 0..1. */
  researchesAt(player: number, t: number): Array<{ techId: number; name: string; t0: number; t1: number; progress: number }>;
  /**
   * Line of sight, speed or carry capacity of a unit or building type for a player at
   * `now`, with the effects of its researches done by then and its civilization's bonuses.
   * Undefined without game data.
   */
  attributeAt(player: number, typeId: number, attr: 'los' | 'speed' | 'carry', now: number, options?: { building?: boolean; base?: number }): number | undefined;
  /**
   * What one villager (or fishing ship) brings in per game second at `now`, walks included,
   * with its player's upgrades and civilization bonuses (estimated). `own`: the job's rate, if not the usual.
   */
  gatherRate(player: number, kind: string, now: number, options?: { own?: number; ship?: boolean; trip?: number | null }): number;
  /** The map's gold and stone mines. */
  readonly mines: Mine[];
  /** What is left in a mine at t (estimated: who mines where, at the engine's rates). */
  resourceLeftAt(mine: Mine, t: number): number;
  /**
   * Who won (player numbers), or null if the replay doesn't tell: it has no result, so it is
   * the only side with someone who didn't resign.
   */
  readonly winners: Set<number> | null;
  /** What a unit or building costs a player at `now`, with its discounts. Null if unknown. */
  costAt(player: number, typeId: number, now: number, building?: boolean): Cost | null;
  /** Each player's villagers at t by job (estimated). */
  villagerJobsAt(t: number): Map<number, VillagerJobs>;
  /**
   * What the game's selection panel shows of a player's unit or building at t, with its owner's
   * researches and civilization bonuses: attack is melee or pierce (`pierce`), whichever it has more of.
   * Null for Gaia or without combat data.
   */
  statsAt(obj: Unit | Building, t: number): {
    hp: number;
    attack: number;
    pierce: boolean;
    meleeArmor: number;
    pierceArmor: number;
    range: number;
    speed: number | null;
  } | null;
  /** Each player's stockpile (food + wood + gold + stone) at t as the game had it, or null if the replay lacks it. */
  resourcesAt(t: number): Map<number, number | null> | null;
  /**
   * Each player's stockpile at t: the total is the game's (from the replay's syncs),
   * the split by resource estimated and corrected to it every sync. Null without totals.
   */
  stockAt(t: number): Map<number, { total: number; food: number; wood: number; gold: number; stone: number } | null> | null;
  /**
   * Each player's score at t like the game's, estimated with its rules: military
   * (enemy kills, the least exact), economy (from the game's totals; null without
   * them), technology and society.
   */
  scoresAt(t: number): Map<number, { total: number; military: number; economy: number | null; technology: number; society: number }>;
  /** Each player's army at t by kind (estimated). */
  armyAt(t: number): Map<number, Army>;
  /** Age, units, researches and buildings per player at t (estimated, ages exact with notices). */
  overviewAt(t: number): Map<number, PlayerOverview>;
  /** A player's population at t (used, and room from their houses up to the limit), estimated; null for an unknown player. */
  populationAt(player: number, t: number): { used: number; room: number } | null;
  focusOf(player: number, t: number): { t: number; player: number; x: number; y: number };
  /** Age (1 Dark .. 4 Imperial) of a player at time t, estimated from age research. */
  ageAt(player: number, t: number): number;
  /** Estimated age arrivals (2 Feudal .. 4 Imperial) within the match, sorted by time. */
  ageMarks(): Array<{ player: number; age: number; t: number }>;
  latestFocus(t: number): { t: number; player: number; x: number; y: number } | null;
  stateAt(t: number): State;
  /** Whether a gate is open: someone of its side is at it and it isn't locked (estimated). */
  gateOpen(gate: Building, state: State): boolean;
  /** Units inside a building or a transport at t (estimated). */
  insideOf(place: Building | Unit, t: number): number;
  /** Relics in this monastery at t (estimated). */
  relicsIn(building: Building, t: number): number;
  /**
   * Share of its hit points (0..1) a player's unit or building has at t, as the
   * engine's estimated fights left it; a building going up counts its `progress`.
   * Null for Gaia or without combat data.
   */
  healthAt(obj: Unit | Building, t: number, progress?: number): number | null;
  /** A gate its player locked by t (closed to its own side too). */
  gateLocked(gate: Building, t: number): boolean;
  /**
   * Arrows and siege shots in the air at state.t (estimated, only drawn):
   * from (x0, y0, z0) to (x1, y1, z1), p of the way there; what flies depends on
   * who shot it (stones from mangonels, cannonballs, bolts...), and seed keeps
   * the same look on every frame.
   */
  shotsAt(state: State): Array<{ player: number; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; p: number; kind: ShotKind; seed: number; shot: ShotData | null }>;
  /** shotsAt, and what landed a moment ago (`p`: 0..1 of IMPACT_MS; `ms` since then; `hit`: the game's particles there, or null). */
  volleysAt(state: State): {
    shots: ReturnType<Replay["shotsAt"]>;
    impacts: Array<{ player: number; x: number; y: number; p: number; ms: number; big: boolean; stone: boolean; seed: number; hit: string | null }>;
  };
  logUntil(t: number): LogEntry[];
  /** Where the recorder's camera was at t (exact), or null if the replay lacks it. */
  cameraAt(t: number): { x: number; y: number } | null;
  /** Flares showing at t, p of the way through; with `seenBy`, only the ones that player got. */
  flaresAt(t: number, seenBy?: number | null): Array<{ player: number; x: number; y: number; p: number }>;
}

/** Camera mode: null = free, 'auto' = follow the action, 'recorder' = where the recorder was looking, number = follow that player. */
export type FollowMode = null | 'auto' | 'recorder' | number;

export type HealthBarMode = 'damaged' | 'all' | 'off';
export const HEALTH_BAR_MODES: HealthBarMode[];

export class Renderer {
  constructor(canvas: HTMLCanvasElement, replay: Replay, options?: { quality?: Quality });
  follow: FollowMode;
  /** Camera position (map u/v) and zoom in CSS px per unit. */
  readonly cam: { u: number; v: number; scale: number };
  readonly target: { u: number; v: number; scale: number };
  /** Drawing size in CSS px. */
  readonly view: { w: number; h: number };
  /** Tile coordinates (and height) to CSS pixels on the canvas. */
  toScreen(x: number, y: number, z: number): [number, number];
  /** CSS pixels on the canvas to ground tile coordinates (ignores elevation). */
  toWorld(sx: number, sy: number): [number, number];
  /** Whether (x, y) is in sight with the fog on, as last drawn (always true without fog). */
  inSight(x: number, y: number): boolean;
  /** Draw at an exact size, for a canvas that is not on the page. */
  setFixedSize(w: number, h: number): void;
  resize(): void;
  /** Whole map in view (switches to free camera). */
  fit(): void;
  centerOn(x: number, y: number, options?: { scale?: number; instant?: boolean }): void;
  /** Scale for the default close, in-game-like zoom. */
  closeScale(): number;
  setFollow(mode: FollowMode): void;
  /** Fog of war as this player (and their team) saw it; null for none. */
  setFog(player: number | null): void;
  /** Health bars: on units and buildings that lost hit points, on all of them, or none. */
  setHealthBars(mode: HealthBarMode): void;
  healthBars: HealthBarMode;
  /** The player whose fog of war is shown, or null. */
  fogPlayer: number | null;
  zoomAt(sx: number, sy: number, factor: number): void;
  pan(dx: number, dy: number): void;
  /** Glide the camera; returns true while it is still moving. */
  update(dtMs: number, t: number): boolean;
  /** `pointer` (CSS px): what is under it is outlined, and a building shows its rally flag. */
  draw(state: State, options?: { pointer?: { x: number; y: number } | null }): void;
  /** The minimap's look, like the game's modes: terrain in colour, in grey, or none. */
  minimapMode: 'color' | 'gray' | 'none';
  /** What was clicked, marked on the ground like a selection in the game; null for nothing. */
  selection: Unit | Building | Mine | null;
  /** The selection as it is at this state, or null if it isn't on the map now or can't be seen. */
  selectedAt(state: State): Hit | null;
  drawMinimap(canvas: HTMLCanvasElement, state: State): void;
  minimapToWorld(canvas: HTMLCanvasElement, mx: number, my: number): [number, number];
  pick(state: State, sx: number, sy: number): Hit | null;
  /** Game sprites to draw with; null keeps the plain shapes. */
  setSprites(sprites: SpriteSet | null): void;
  /** Game terrain textures; resolves when the ground is rebuilt with them (redraw then). */
  setTerrain(terrain: TerrainSet | null): Promise<void>;
  /** Current graphics quality ('high' by default). */
  readonly quality: Quality;
  /** Changes the graphics quality; resolves when the ground is rebuilt (redraw then). */
  setQuality(quality: Quality): Promise<void>;
}

export type Quality = 'high' | 'medium' | 'low';
export const QUALITIES: Quality[];
export interface QualitySettings {
  maxDpr: number;
  fps: number;
  terrain: boolean;
  blend: boolean;
  water: boolean;
  chunkK: number;
  chunks: number;
  baseK: number;
  lowRes: boolean;
  sharedCiv: number | null;
  rubble: boolean;
  jobs: boolean;
  frameStep: number;
  atlasMB: number;
}
export const QUALITY_SETTINGS: Record<Quality, QualitySettings>;
/** Quality for a device, from what the browser reports (all fields optional). */
export function pickQuality(device?: {
  deviceMemory?: number;
  cores?: number;
  screenWidth?: number;
  coarse?: boolean;
  reducedMotion?: boolean;
}): Quality;
/** The next lower quality, or null at the lowest. */
export function lowerQuality(quality: Quality): Quality | null;
/** Says when the frame rate stays too low while playing (drop a quality level then). */
export class FpsWatch {
  constructor(options?: { windowMs?: number; ratio?: number });
  reset(): void;
  frame(dtMs: number, targetFps: number): boolean;
}

/** Game terrain textures in apps/web/public/sprites/terrain (made by tools/sprites/terrain.py). */
export class TerrainSet {
  static load(baseUrl: string): Promise<TerrainSet>;
}

/** Game sprites from the atlases in apps/web/public/sprites (made by tools/sprites). */
export class SpriteSet {
  static load(baseUrl: string): Promise<SpriteSet>;
  /** Fetches the sprite lists of these civilizations (only the ones a match uses). */
  loadCivs(civIds: Array<number | null | undefined>): Promise<void>;
  /** Called whenever an atlas page finishes loading (redraw then). */
  onLoad: (() => void) | null;
  /** Atlas images requested and still downloading. */
  readonly pending: number;
  /** Decoded size of the loaded atlas pages, in bytes (approximate). */
  readonly decodedBytes: number;
}

export function formatTime(ms: number): string;
export function formationOffset(index: number): [number, number];
/** Where a relic is at t, and whether it is out of sight (carried, or in a monastery). */
export function relicAt(relic: { x: number; y: number }, t: number): { x: number; y: number; hidden: boolean };
/** Tiles of a WALL command, in the order the game creates its pieces. */
export function wallTiles(wall: { x: number; y: number; x_end: number; y_end: number }): { x: number; y: number }[];

export const PLAYER_COLORS: Record<number, string>;
export const TERRAIN_COLORS: Record<string, string>;
export const RESOURCE_COLORS: Record<string, string>;

export interface BuildOrderItem {
  t: number;
  kind: 'build' | 'queue' | 'research' | 'age';
  name: string;
  amount?: number;
}

export interface AgeUp {
  key: 'feudal' | 'castle' | 'imperial';
  label: string;
  /** Exact: when the research was first clicked. */
  clickedAt: number;
  /**
   * When the age was reached. With the game's age-up notices (stored as chat) it
   * is exact, and null if it never was (cancelled, or the game ended first).
   * Without them, estimated: click time plus research time.
   */
  reachedAt: number | null;
  /** True when reachedAt comes from the game's notices. */
  exact: boolean;
}

export interface PlayerAnalysis {
  number: number;
  /** Time until the player resigned, or the whole game. */
  activeMs: number;
  actions: number;
  /** Null when the player was active less than 30 s. */
  apm: number | null;
  /** Actions per bucket of `bucketMs`. */
  activity: number[];
  buildOrder: BuildOrderItem[];
  /** Units queued, by type: 'economy' (villagers, fishing, trade, transport) or 'military'. */
  trained: Array<{ name: string; amount: number; kind: 'economy' | 'military' }>;
  /** Totals queued of each kind (queued, not necessarily trained: cancellations are not in a replay). */
  economy: number;
  military: number;
  ageUps: AgeUp[];
}

export interface Analysis {
  bucketMs: number;
  players: PlayerAnalysis[];
}

/** A step of a build order guide (see buildOrderSteps). */
export interface BuildOrderStep {
  t: number;
  /** 1 Dark .. 4 Imperial. */
  age: number;
  /** Estimated. idle: standing, walking somewhere, fighting or garrisoned. */
  villagers: { total: number; food: number; wood: number; gold: number; stone: number; build: number; idle: number };
  /** Against the previous step. */
  changes: Record<BuildOrderJob, number>;
  /** What villagers gathered last, against the previous step ('new': nothing by then), most first. Estimated. */
  moves: Array<{ from: BuildOrderSource | 'new'; to: BuildOrderSource; amount: number }>;
  /** What the player ordered since the previous step, repeats added up. */
  actions: Array<{ t: number; kind: 'build' | 'queue' | 'research' | 'ageClick' | 'age' | 'lure'; name: string; amount: number; age?: number }>;
}
export type BuildOrderSource = 'herd' | 'hunt' | 'berries' | 'fish' | 'farm' | 'wood' | 'gold' | 'stone';
export type BuildOrderJob = 'food' | 'wood' | 'gold' | 'stone' | 'build';
export const JOBS: BuildOrderJob[];
/** One player's build order, a step every `every` ms or each time their villager count changes. */
export function buildOrderSteps(
  replay: Replay,
  player: number,
  options?: { every?: number | 'villager'; untilMs?: number; military?: boolean },
): BuildOrderStep[];
/** The step showing at time t (the last one at or before it), or -1. */
export function stepIndexAt(steps: BuildOrderStep[], t: number): number;

export const AGES: Array<{ key: AgeUp['key']; label: string; tech: string; seconds: number }>;
/** With `replay` (the engine), units trained leave out cancellations and clicks over a full queue. */
export function analyze(data: ReplayData, options?: { replay?: Replay | null }): Analysis;
export function bucketSize(durationMs: number, maxBars?: number): number;

/**
 * Plain-text match context for pasting into an AI chat; `full` adds every command,
 * `player` focuses it on one player (their build order and commands only).
 */
export function buildAiContext(
  data: ReplayData,
  options?: { full?: boolean; locale?: 'es' | 'en'; player?: number | null },
): { text: string; tokens: number };

/** The map turned to the game's orientation, for the engine and renderer (analysis keeps the original). */
export function toGameOrientation(data: ReplayData): ReplayData;

/** True for a game announcement (e.g. an age-up) that the replay stores as chat. */
export function isSystemMessage(message: { message: string }): boolean;
/** The chat without the game's announcements: only what players wrote. */
export function playerChat(data: ReplayData): ReplayData['chat'];

/** A line the game shows over the map: chat, an age arrival or a resignation. */
export interface FeedEntry {
  /** Position in the feed: a stable key. */
  id: number;
  t: number;
  player: number | null;
  kind: 'chat' | 'age' | 'resign';
  /** Chat only: what the player wrote (user content: show it as text). */
  text?: string;
  /** Chat only: sent to the team. */
  team?: boolean;
  /** Age arrivals only: 2 Feudal .. 4 Imperial. */
  age?: number;
}
/** Chat, age arrivals and resignations in time order. */
export function messageFeed(replay: Replay): FeedEntry[];
/** Game ms a line stays on screen at this speed (about 10 s of real time). */
export function feedWindow(speed: number): number;
/** Lines on screen at t (the newest `max`), with `fade` from 1 to 0 as they expire. */
export function visibleFeed(
  feed: FeedEntry[],
  t: number,
  options?: { windowMs?: number; max?: number },
): Array<FeedEntry & { fade: number }>;

export type VideoHeight = 720 | 1080;
export const VIDEO_SIZES: Record<VideoHeight, [number, number]>;
/** Length of the video in ms: (to - from) / speed. */
export function videoLengthMs(range: { from: number; to: number; speed: number }): number;
export function estimateBytes(range: { from: number; to: number; speed: number; height: VideoHeight; music?: boolean }): number;
export type VideoZoom = 'viewer' | 'close' | 'medium' | 'far' | 'map';
/** Share of the viewer's close zoom for each framing ('viewer' and 'map' apart). */
export const VIDEO_ZOOMS: Record<'close' | 'medium' | 'far', number>;
/** [width, height]: landscape, or 9:16 portrait. */
export function videoSize(height?: VideoHeight, vertical?: boolean): [number, number];
export type GifHeight = 360 | 480;
export const GIF_SIZES: Record<GifHeight, [number, number]>;
/** Frames per second of an exported GIF. */
export const GIF_FPS: number;
/** Longest GIF (ms of the GIF itself). */
export const GIF_MAX_MS: number;
/** [width, height] of the GIF: landscape, or portrait (9:16). */
export function gifSize(height?: GifHeight, vertical?: boolean): [number, number];
/** Rough size of a GIF in bytes, for the dialog. */
export function estimateGifBytes(range: { from: number; to: number; speed: number; height: GifHeight }): number;

/** Who hears a sound: everyone, where it happens on the map (on screen), or only its player (and `to`). sounds.js */
export type SoundScope = 'all' | 'map' | 'player';
export type SoundKind =
  | 'train' | 'built' | 'destroyed' | 'die' | 'convert' | 'herd' | 'tech' | 'age_up'
  | 'wonder_started' | 'wonder_completed' | 'wonder_destroyed' | 'eliminated'
  | 'under_attack' | 'town_under_attack' | 'flare' | 'relic' | 'tribute' | 'market_buy' | 'market_sell'
  | 'victory' | 'defeat';
export interface GameSound {
  t: number;
  kind: SoundKind;
  scope: SoundScope;
  player: number;
  typeId?: number;
  x?: number;
  y?: number;
  /** Who else hears a 'player' sound (flares, tribute): those players, or 'all'. */
  to?: number[] | 'all';
}
export const UNDER_ATTACK_COOLDOWN_MS: number;
/** Every sound of a replay, sorted by time (estimated like the rest of the engine). */
export function soundTimeline(replay: Replay): GameSound[];
/** Whether the player whose view is selected (or null: nobody's) hears it. */
export function hears(sound: GameSound, listener: number | null): boolean;
/** Index of the first sound after t. */
export function soundsAfter(timeline: GameSound[], t: number): number;
/** Blows begun after t0 and up to state.t by the units `keep` accepts (on screen). */
export type Ambience = 'plains' | 'forest' | 'jungle' | 'ocean' | 'lake' | 'desert' | 'snow';
/** Background of a terrain, from its legend entry. */
export function ambienceOf(entry: { name?: string | null; category?: string | null } | undefined): Ambience;
/** The background most of these tiles ([x, y]) call for, or null. */
export function ambienceAround(replay: Replay, tiles: Array<[number, number]>): Ambience | null;
export type WorkKind = 'tree' | 'gold' | 'stone' | 'build' | 'animal';
export const WORK_MS: number;
/** Villagers whose work blow fell after t0 and up to state.t, among those `keep` accepts. */
export function workBetween(replay: Replay, state: State, t0: number, keep?: (x: number, y: number) => boolean, periodMs?: number): Array<{ kind: WorkKind; x: number; y: number }>;
/** Victory or defeat for each player whose result is known (`won`, else the resignations). */
export function endingSounds(replay: Replay, won?: Map<number, boolean | null>): GameSound[];
export function blowsBetween(replay: Replay, state: State, t0: number, keep?: (x: number, y: number) => boolean): Array<{ typeId: number; x: number; y: number }>;
