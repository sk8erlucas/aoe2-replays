// '@aoe2-replays/viewer/video': the video encoder (browser only, loads Mediabunny).
import type { FeedEntry, GifHeight, HealthBarMode, Quality, Renderer, Replay, SpriteSet, TerrainSet, VideoHeight, VideoZoom } from './index';

export interface VideoFormat {
  codec: 'avc' | 'vp9' | 'vp8';
  extension: 'mp4' | 'webm';
  mimeType: string;
}
/** What this browser can encode at that size (WebCodecs); null if it can't. */
export function videoFormat(height?: VideoHeight, vertical?: boolean): Promise<VideoFormat | null>;
/** The viewer's players panel, drawn top right on every frame. */
export interface VideoTable {
  caption: string;
  columns: Array<{ key: string; label: string }>;
  /** In the order they are listed at game time t (it follows the score). */
  players: (t: number) => Array<{ number: number; name: string; color: string; newTeam?: boolean }>;
  /** Cells by player number at game time t (numbers already formatted are fine). */
  rows: (t: number) => Map<number, Record<string, number | string | null>>;
}
/** Chat and age-up notices, drawn bottom left as the viewer shows them. */
export interface VideoFeed {
  /** Game ms a line stays on screen. */
  windowMs: number;
  /** In time order; `line` is the text after the name (chat or the notice, already translated). */
  entries: Array<FeedEntry & { name: string; color: string | null; line: string }>;
}
/** A line of the score, drawn bottom right: a player (with its colour) or a team line (color null). */
export interface VideoScoreLine {
  name: string;
  color: string | null;
  points: number;
  /** First of a new team: a rule above it. */
  newTeam?: boolean;
  /** Resigned: dimmed. */
  out?: boolean;
}
export interface VideoOptions {
  /** Game ms. */
  from: number;
  to: number;
  speed: number;
  height?: VideoHeight;
  fps?: number;
  quality?: Quality;
  sprites?: SpriteSet | null;
  terrain?: TerrainSet | null;
  /** The viewer's renderer, for the 'viewer' framing. */
  camera?: Renderer | null;
  /** Who the camera follows: where the action is, where the recorder looked, or a player (never free). Default 'auto'. */
  follow?: 'auto' | 'recorder' | number;
  /** Fog of war as this player (and team) saw it; null (default) for none. */
  fog?: number | null;
  /** Health bars, as in the viewer (default 'damaged'). */
  healthBars?: HealthBarMode;
  /** Framing: the viewer's, close, medium (default), far, or the whole map. */
  zoom?: VideoZoom;
  /** 9:16 instead of 16:9. */
  vertical?: boolean;
  /** Tracks to play under the video, in order, looping; null for none. */
  music?: string[] | null;
  overlay?: { players?: { name: string; color: string }[]; watermark?: string | null; font?: string; table?: VideoTable | null; feed?: VideoFeed | null; score?: ((t: number) => VideoScoreLine[]) | null };
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}
/** Renders [from, to] of the match frame by frame; rejects with an AbortError when cancelled. */
export function recordVideo(replay: Replay, options: VideoOptions): Promise<{ blob: Blob; extension: VideoFormat['extension'] }>;
/**
 * Renders [from, to] of the match as a looping GIF, without sound (10 frames a
 * second); works without WebCodecs. `music` and `fps` are ignored.
 */
export function recordGif(replay: Replay, options: Omit<VideoOptions, 'height'> & { height?: GifHeight }): Promise<{ blob: Blob; extension: 'gif' }>;
