import { blowsBetween, hears, soundTimeline, soundsAfter, type GameSound, type Replay, type State } from "@aoe2-replays/viewer";

// The game's sounds in the viewer (public/sounds, made by tools/music/sounds.py; see
// public/images/CREDITS.md). What sounds when, and who hears it, comes from
// sounds.js; this plays it with the Web Audio API, each clip cut from one of three
// files ("audio sprites"): interface, units and combat.

type Manifest = {
  files: Record<string, string>;
  clips: [string, number, number][];
  events: Record<string, number[]>;
  ui: Record<string, number>;
  units: Record<string, [number, number, number]>;
  buildings: Record<string, [number, number]>;
};

const BASE = "/sounds/";
const GROUPS = ["ui", "units", "combat"];
// Interface sounds over the rest, as in the game.
const LEVEL = { all: 1, player: 0.9, map: 0.6, blow: 0.35 };
const MAX_VOICES = 14;
const REPEAT_S = 0.15; // the same sound again this soon is dropped (a wall goes up in pieces)
const SEEK_MS = 2500; // more game time than this between two frames is a jump: no backlog
const MAX_BLOWS = 4; // per frame
const EDGE_PX = 40; // a little past the edge of the screen still counts as in view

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

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  dispose() {
    this.stopWaiting?.();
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
      const seen = sx >= -EDGE_PX && sx <= how.width + EDGE_PX && sy >= -EDGE_PX && sy <= how.height + EDGE_PX;
      return seen ? Math.max(-1, Math.min(1, (sx / how.width) * 2 - 1)) * 0.7 : null;
    };
    const timeline = (this.timeline ??= soundTimeline(this.replay));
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
    // Blows only at speeds where they can still be told apart.
    if (how.speed > 8) return;
    let blows = 0;
    for (const b of blowsBetween(this.replay, state, from, (x, y) => where(x, y) != null)) {
      if (blows++ >= MAX_BLOWS) break;
      this.play(this.manifest.units[b.typeId]?.[1], LEVEL.blow, where(b.x, b.y) ?? 0);
    }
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

  private play(event: number | undefined, level: number, pan: number) {
    const ctx = this.ctx;
    const m = this.manifest;
    if (!ctx || !m || !event || this.voices >= MAX_VOICES) return;
    const clips = m.events[event];
    if (!clips?.length) return;
    const now = ctx.currentTime;
    if (now - (this.recent.get(event) ?? -Infinity) < REPEAT_S) return;
    const [group, start, duration] = m.clips[clips[Math.floor(Math.random() * clips.length)]];
    const buffer = this.buffers.get(group);
    if (!buffer) return;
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
  }
}
