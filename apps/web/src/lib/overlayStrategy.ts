// A player's build order (see buildOrderSteps in the viewer) as an AoE2 Overlay
// strategy: the community format (Build Order Guide / RTS Overlay) that the
// overlay imports, documented in its repo (strategies/README.md).
//
// It goes to the overlay compressed in the #fragment of a link, so it reaches
// neither its server nor its logs: /estrategias/importar#bo=<payload> reads it in
// the browser and shows it before anything is saved.
import type { BuildOrderStep } from "@aoe2-replays/viewer";

export const OVERLAY_SITE = "https://aoe2overlay.sitemaster.com.ar";
/** Payload format: `1.` + base64url(deflate-raw(JSON)). The number lets the format change later. */
const PAYLOAD_VERSION = "1";

export type OverlayStep = {
  villager_count: number;
  age: number;
  /** Game seconds. */
  time: number;
  resources: { food: number; wood: number; gold: number; stone: number; builder: number };
  notes: string[];
};

export type OverlayStrategy = {
  name: string;
  civilization: string;
  author: string;
  source?: string;
  description: string;
  maps?: string[];
  tags: string[];
  build_order: OverlayStep[];
};

/** How the strategy is worded, in the interface's language. */
export type StrategyWords = {
  name: (player: string, civ: string, map: string | null) => string;
  description: (player: string, until: string) => string;
  action: (action: BuildOrderStep["actions"][number]) => string;
  moved: (moves: BuildOrderStep["moves"]) => string | null;
  /** Villagers more or fewer on each job, when nobody took up another one (some left theirs). */
  changed: (changes: BuildOrderStep["changes"]) => string | null;
  /** A step where nothing changed but the villager count. */
  keepGoing: string;
  tag: string;
};

export type StrategyMeta = {
  player: string;
  civilization: string | null;
  map: string | null;
  /** Link to the match, only when it is public. */
  source?: string;
};

/** The overlay's map id: "Black Forest" -> "black_forest". */
export function mapId(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** mm:ss of game seconds. */
function clock(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Steps become the overlay's: villagers by resource (estimated), age and game
 * time, with the orders as notes. Steps where nothing happened are left out.
 */
export function toOverlayStrategy(steps: BuildOrderStep[], meta: StrategyMeta, words: StrategyWords): OverlayStrategy {
  const build_order: OverlayStep[] = [];
  for (const [i, s] of steps.entries()) {
    const moved = words.moved(s.moves) ?? words.changed(s.changes);
    const notes = [...(moved ? [moved] : []), ...s.actions.map(words.action)];
    const grew = i > 0 && s.villagers.total !== steps[i - 1]!.villagers.total;
    if (!notes.length && !grew) continue;
    build_order.push({
      villager_count: s.villagers.total,
      age: Math.min(4, Math.max(1, s.age)),
      time: Math.round(s.t / 1000),
      resources: {
        food: s.villagers.food,
        wood: s.villagers.wood,
        gold: s.villagers.gold,
        stone: s.villagers.stone,
        builder: s.villagers.build,
      },
      notes: notes.length ? notes : [words.keepGoing],
    });
  }
  const last = steps.at(-1);
  const civ = meta.civilization ?? "Generic";
  const map = meta.map ? mapId(meta.map) : "";
  return {
    name: words.name(meta.player, civ, meta.map).slice(0, 100),
    civilization: civ,
    author: meta.player,
    ...(meta.source ? { source: meta.source } : {}),
    description: words.description(meta.player, clock(last?.t ?? 0)),
    ...(map ? { maps: [map] } : {}),
    tags: [words.tag],
    build_order,
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** The strategy, compressed for a link's #fragment. */
export async function encodeStrategy(strategy: OverlayStrategy): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(strategy));
  return `${PAYLOAD_VERSION}.${toBase64Url(await pipe(json, new CompressionStream("deflate-raw")))}`;
}

/** Back from encodeStrategy (the overlay has its own copy; this one is for tests). */
export async function decodeStrategy(payload: string): Promise<unknown> {
  const [version, data] = payload.split(".");
  if (version !== PAYLOAD_VERSION || !data) throw new Error("bad payload");
  const json = await pipe(fromBase64Url(data), new DecompressionStream("deflate-raw"));
  return JSON.parse(new TextDecoder().decode(json));
}

/** Opens the overlay's import page with the strategy. */
export function overlayImportUrl(payload: string): string {
  return `${OVERLAY_SITE}/estrategias/importar?utm_source=aoe2-replays&utm_medium=referral&utm_campaign=build-order#bo=${payload}`;
}

/** File name for the JSON download. */
export function strategyFileName(strategy: OverlayStrategy): string {
  return `${mapId(strategy.name) || "build_order"}.json`;
}
