import { ambienceAround, blowsBetween, endingSounds, hears, soundTimeline, soundsAfter, workBetween, type GameSound, type Replay, type State } from "@aoe2-replays/viewer";

// The game's sounds in the viewer (public/sounds, made by tools/music/sounds.py; see
// public/images/CREDITS.md). What sounds when, and who hears it, comes from
// sounds.js; this plays it with the Web Audio API, each clip cut from one of five
// files ("audio sprites"): interface, units, combat, voices and the background of each terrain.

type Manifest = {
  files: Record<string, string>;
  clips: [string, number, number][];
  events: Record<string, number[]>;
  ui: Record<string, number>;
  units: Record<string, [train: number, attack: number, dying: number, selection: number]>;
  buildings: Record<string, [built: number, destroyed: number, selection: number]>;
  ambience: Record<string, number>;
  work: Record<string, [number, number]>;
};

const BASE = "/sounds/";
const GROUPS = ["ui", "units", "combat", "voices", "ambience"];
// Interface sounds over the rest, as in the game.
const LEVEL = { all: 1, player: 0.9, select: 0.7, map: 0.6, blow: 0.35, work: 0.25, ambience: 0.22 };
const MAX_VOICES = 14;
const KEPT_VOICES = 4; // never taken by blows, work or background: a big fight must not silence the notices
const REPEAT_S = 0.15; // the same sound again this soon is dropped (a wall goes up in pieces)
const SEEK_MS = 2500; // more game time than this between two frames is a jump: no backlog
const MAX_BLOWS = 4; // per frame
const EDGE_PX = 40; // a little past the edge of the screen still counts as in view
const MAX_WORK = 3; // per frame
const AMBIENCE_GAP_S = [3, 8]; // between two background sounds: random, like the game's
const MAX_AMBIENCE = 2; // at once
const SAMPLES = 5; // per side: a grid of screen points says what ground is on view

/** Runs `fn` on the next click, tap or key press (browsers only allow audio after one). */
export function onFirstGesture(fn: () => void): () => void {
  const handler = () => {
    stop();
    fn();
  };
  const stop = () => {
    document.removeEventListener("pointerdown", handler, true);
    document.removeEventListener("keydown", handler, true);
  };
  document.addEventListener("pointerdown", handler, true);
  document.addEventListener("keydown", handler, true);
  return stop;
}

export type Listening = {
  /** The player whose view is selected (their sounds play), or null. */
  listener: number | null;
  speed: number;
  playing: boolean;
  toScreen: (x: number, y: number) => [number, number];
  toWorld: (sx: number, sy: number) => [number, number];
  /** With a player's fog: whether they see that spot (what happens in the dark is not heard). */
  inSight: (x: number, y: number) => boolean;
  width: number;
  height: number;
};

export class GameSounds {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private manifest: Manifest | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loading = false;
  private timeline: GameSound[] | null = null;
  private won = new Map<number, boolean | null>();
  private nextAmbience = 0;
  private ambienceVoices = 0;
  private lastT: number | null = null;
  private recent = new Map<number, number>();
  private voices = 0;
  private enabled = false;
  private volume = 0.7;
  private stopWaiting: (() => void) | null = null;

  constructor(private replay: Replay) {}

  setEnabled(on: boolean) {
    this.enabled = on;
    this.lastT = null;
    if (!on) {
      this.stopWaiting?.();
      this.stopWaiting = null;
      void this.ctx?.suspend();
      return;
    }
    if (this.ctx?.state === "suspended") void this.ctx.resume();
    if (!this.ctx || this.ctx.state !== "running") this.stopWaiting ??= onFirstGesture(() => this.unlock());
  }

  /** The known result of each player (online matches), for victory and defeat. */
  setResults(won: Map<number, boolean | null>) {
    this.won = won;
    this.timeline = null;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  dispose() {
    this.stopWaiting?.();
    this.stopWaiting = null; // mounted again (React's development mode): it waits for a click again
    void this.ctx?.close();
    this.ctx = null;
  }

  /** Inside a click or key press: makes the audio context and starts loading the sounds. */
  unlock() {
    this.stopWaiting = null;
    if (!this.enabled) return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    void this.load();
  }

  private async load() {
    if (this.loading || !this.ctx) return;
    this.loading = true;
    try {
      const res = await fetch(`${BASE}sounds.json`);
      if (!res.ok) throw new Error(`sounds.json ${res.status}`);
      this.manifest = (await res.json()) as Manifest;
      // The interface first: it is small and tells the most.
      for (const group of GROUPS) {
        const file = this.manifest.files[group];
        if (!file || !this.ctx) continue;
        const data = await (await fetch(BASE + file)).arrayBuffer();
        this.buffers.set(group, await this.ctx.decodeAudioData(data));
      }
    } catch {
      // No sounds (offline, old browser): the replay plays on in silence.
    }
  }

  /** Called with each frame drawn: plays what happened since the previous one. */
  update(state: State, how: Listening) {
    const from = this.lastT;
    this.lastT = state.t;
    const ctx = this.ctx;
    if (!this.enabled || !how.playing || !ctx || ctx.state !== "running" || !this.manifest || from == null) return;
    const span = state.t - from;
    if (span <= 0 || span > Math.max(SEEK_MS, 250 * how.speed)) return;

    const where = (x: number, y: number) => {
      const [sx, sy] = how.toScreen(x, y);
      const seen = sx >= -EDGE_PX && sx <= how.width + EDGE_PX && sy >= -EDGE_PX && sy <= how.height + EDGE_PX && how.inSight(x, y);
      return seen ? Math.max(-1, Math.min(1, (sx / how.width) * 2 - 1)) * 0.7 : null;
    };
    const timeline = (this.timeline ??= [...soundTimeline(this.replay), ...endingSounds(this.replay, this.won)].sort((a, b) => a.t - b.t));
    for (let i = soundsAfter(timeline, from); i < timeline.length && timeline[i].t <= state.t; i++) {
      const s = timeline[i];
      if (!hears(s, how.listener)) continue;
      let pan = 0;
      if (s.scope === "map") {
        const p = s.x == null || s.y == null ? null : where(s.x, s.y);
        if (p == null) continue;
        pan = p;
      }
      this.play(this.eventOf(s), LEVEL[s.scope], pan);
    }
    this.ambience(how);
    // Blows and work only at speeds where they can still be told apart.
    if (how.speed > 8) return;
    const seen = (x: number, y: number) => where(x, y) != null;
    let blows = 0;
    for (const b of blowsBetween(this.replay, state, from, seen)) {
      if (blows++ >= MAX_BLOWS) break;
      this.play(this.manifest.units[b.typeId]?.[1], LEVEL.blow, where(b.x, b.y) ?? 0);
    }
    if (how.speed > 4) return;
    let work = 0;
    for (const w of workBetween(this.replay, state, from, seen)) {
      if (work++ >= MAX_WORK) break;
      this.play(this.manifest.work[w.kind]?.[0], LEVEL.work, where(w.x, w.y) ?? 0);
    }
  }

  /** A unit, animal or building clicked on the map: its sound, also with the replay paused. */
  select(kind: "unit" | "building", typeId: number) {
    if (!this.enabled || this.ctx?.state !== "running") return;
    const event = kind === "unit" ? this.manifest?.units[typeId]?.[3] : this.manifest?.buildings[typeId]?.[2];
    this.play(event, LEVEL.select, 0);
  }

  // Now and then, a sound of the ground on view (birds over grass, waves over the sea).
  private ambience(how: Listening) {
    const ctx = this.ctx!;
    if (ctx.currentTime < this.nextAmbience || this.ambienceVoices >= MAX_AMBIENCE) return;
    const [lo, hi] = AMBIENCE_GAP_S;
    this.nextAmbience = ctx.currentTime + lo + Math.random() * (hi - lo);
    const tiles: [number, number][] = [];
    for (let i = 0; i < SAMPLES; i++) {
      for (let j = 0; j < SAMPLES; j++) tiles.push(how.toWorld(((i + 0.5) / SAMPLES) * how.width, ((j + 0.5) / SAMPLES) * how.height));
    }
    const kind = ambienceAround(this.replay, tiles);
    const event = kind ? this.manifest!.ambience[kind] : undefined;
    const voice = this.play(event, LEVEL.ambience, (Math.random() - 0.5) * 0.6);
    if (!voice) return;
    this.ambienceVoices++;
    voice.addEventListener("ended", () => this.ambienceVoices--);
  }

  private eventOf(s: GameSound): number | undefined {
    const m = this.manifest!;
    const type = String(s.typeId);
    switch (s.kind) {
      case "train":
        return m.units[type]?.[0];
      case "built":
        return m.buildings[type]?.[0];
      case "die":
        return m.units[type]?.[2];
      case "destroyed":
        return m.buildings[type]?.[1];
      default:
        return m.ui[s.kind];
    }
  }

  private play(event: number | undefined, level: number, pan: number): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    const m = this.manifest;
    if (!ctx || !m || !event) return null;
    if (this.voices >= (level < LEVEL.map ? MAX_VOICES - KEPT_VOICES : MAX_VOICES)) return null;
    const clips = m.events[event];
    if (!clips?.length) return null;
    const now = ctx.currentTime;
    if (now - (this.recent.get(event) ?? -Infinity) < REPEAT_S) return null;
    const [group, start, duration] = m.clips[clips[Math.floor(Math.random() * clips.length)]];
    const buffer = this.buffers.get(group);
    if (!buffer) return null;
    this.recent.set(event, now);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = level;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    source.connect(gain).connect(panner).connect(this.master!);
    this.voices++;
    source.onended = () => {
      this.voices--;
      source.disconnect();
    };
    // A little past the end: AAC can shift the clip a few milliseconds later.
    source.start(0, start, duration + 0.05);
    return source;
  }
}
