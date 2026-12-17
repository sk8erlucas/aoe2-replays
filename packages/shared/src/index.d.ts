// Parser JSON contract, schema_version 1. Source of truth: services/parser/README.md.

export interface Point {
  x: number;
  y: number;
}

export interface Player {
  number: number;
  name: string;
  profile_id: number | null;
  civilization_id: number;
  civilization: string | null;
  /** 0-based: 0 blue, 1 red, 2 green, 3 yellow, 4 teal, 5 purple, 6 gray, 7 orange. */
  color_id: number;
  team_id: number;
  is_ai: boolean;
  start: Point | null;
  /** Ratings before the match in the game's leaderboards (3: 1v1 random map, 4: team random map), from the end of the file. Optional: older replays lack it. */
  ratings?: { leaderboard_id: number; rating: number; rank: number | null }[];
}

export interface Game {
  game_version: string;
  save_version: number;
  build: number | null;
  untested_version: boolean;
  duration_ms: number;
  world_time_ms: number | null;
  speed: number;
  population_limit: number;
  victory_type_id: number;
  starting_age_id: number;
  treaty_length: number;
  multiplayer: boolean;
  /** Lobby setting for sharing exploration with teammates. Older parsed replays omit it. */
  shared_exploration?: boolean;
  players: Player[];
  /** Number of the player whose game recorded the file. Optional: older replays lack it. */
  recorded_by?: number | null;
  /** The lobby's reveal map setting. Optional: older replays lack it; null if not found. */
  reveal_map?: 'normal' | 'explored' | 'all_visible' | 'no_fog' | null;
}

export interface GameMap {
  id: number | null;
  name: string | null;
  size: number;
  /** Tile (x, y) is at index y * size + x. */
  terrain: number[];
  elevation: number[];
}

export interface InitialObject {
  id: number;
  player: number;
  type_id: number;
  class_id: number;
  x: number;
  y: number;
  /** Frame of its graphic: which tree, mine or plant of its kind, or the direction (of 16) a unit or animal faces. Optional: older replays lack it. */
  variant?: number;
  /** Food, wood, stone or gold it holds. Absent for none, for trees with the usual 100, and in older replays. */
  amount?: number;
}

export interface TimelineEvent {
  t: number;
  type: string;
  player?: number;
  object_ids?: number[];
  x?: number;
  y?: number;
  /** MOVE, ORDER, BUILD, WALL and SPECIAL garrison orders given with Shift: done after what the units were told before. Absent when not (and in replays parsed before December 2026). */
  queued?: boolean;
  /** UNGARRISON of one unit (target_id): it goes back to its work. */
  back_to_work?: boolean;
  /** BUILD of a house: which of its looks (0 to 2). */
  variant?: number;
  [field: string]: unknown;
}

export interface ChatMessage {
  t: number;
  player: number | null;
  channel: number | null;
  message: string;
}

export type TerrainCategory =
  | 'grass' | 'forest' | 'water' | 'deep_water' | 'shallows' | 'sand' | 'road' | 'snow' | 'farm' | 'rock';

export type ObjectCategory =
  | 'tree' | 'gold' | 'stone' | 'berries' | 'relic' | 'animal' | 'unit' | 'building' | 'decoration';

export interface Legend {
  terrain: Record<string, { name: string | null; category: TerrainCategory }>;
  objects: Record<string, { name: string | null; category: ObjectCategory }>;
  technologies: Record<string, string | null>;
}

export interface ResourceTotals {
  t: number;
  /** Player number (as a string key) -> resources in stock. */
  players: Record<string, number>;
}

export interface ReplayData {
  schema_version: 1;
  game: Game;
  map: GameMap;
  initial_objects: InitialObject[];
  timeline: TimelineEvent[];
  chat: ChatMessage[];
  /** Each player's stockpile (food + wood + gold + stone) as the game had it. Optional: older replays lack it. */
  resource_totals?: ResourceTotals[];
  /** What the game counted of each player's objects, every few seconds. Optional: older replays lack it. */
  object_totals?: ObjectTotals[];
  /** Where the recorder's camera was centred, each time it moved a tile or more. Optional: older replays lack it. */
  camera?: ({ t: number } & Point)[];
  legend: Legend;
}

export interface ObjectTotals {
  t: number;
  /** By player number. */
  players: Record<string, {
    /** Units and buildings, foundations included; in fights also bodies and projectiles. */
    count: number;
    /** 2 per object drawn (foundations are not). */
    shown: number;
    /** Resources in the objects: animals, what villagers carry. */
    held: number;
    /** Sum of their type IDs (a villager's says its job). */
    type_sum: number;
    /** Sum of their IDs. */
    id_sum: number;
    /** Sum of x + y, times 100. */
    position_sum: number;
  }>;
}

export interface ParserError {
  error: { code: 'invalid_replay' | 'unsupported_version' | 'corrupt_replay' | 'too_large' | 'memory_limit' | 'timeout' | string; message: string };
}
