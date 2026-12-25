"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReplayData } from "@aoe2-replays/shared";
import {
  FpsWatch,
  HEALTH_BAR_MODES,
  PLAYER_COLORS,
  QUALITIES,
  QUALITY_SETTINGS,
  Renderer,
  Replay,
  SpriteSet,
  TerrainSet,
  feedWindow,
  formatTime,
  lowerQuality,
  messageFeed,
  pickQuality,
  playerChat,
  toGameOrientation,
  type FollowMode,
  type LogEntry,
  type GameData,
  type HealthBarMode,
  type Hit,
  type Quality,
  type State,
} from "@aoe2-replays/viewer";
import { AiContextPanel } from "@/components/AiContextPanel";
import { AnalysisPanel } from "@/components/AnalysisPanel";
import { BuildOrderPanel } from "@/components/BuildOrderPanel";
import { ChatOverlay } from "@/components/ChatOverlay";
import { ChatPanel } from "@/components/ChatPanel";
import { GamePanels, ResearchPanel } from "@/components/GamePanels";
import { emblemUrl } from "@/lib/emblems";
import { SelectionPanel, type Selection } from "@/components/SelectionPanel";
import { EmbedLegal } from "@/components/LegalNotice";
import { MusicControl } from "@/components/MusicControl";
import { PlayerBar } from "@/components/PlayerBar";
import { SoundControl } from "@/components/SoundControl";
import { SaveMoment, type MomentTarget } from "@/components/SaveMoment";
import { ScoreOverlay } from "@/components/ScoreOverlay";
import { usePopup } from "@/components/usePopup";
import { VideoExport, recorderOf } from "@/components/VideoExport";
import { useI18n } from "@/i18n/I18nProvider";
import { nextTab, readLayout, readPanelTab, savePanelTab, shownTab, visibleTabs, type PanelTab } from "@/lib/panelTable";
import { GameSounds } from "@/lib/gameSounds";
import { replayRating } from "@/lib/replayRating";

const SPEEDS = [1, 2, 4, 8, 16];
// Range thumb width (px, see .controls .seek), min gap between flags in a row, rows before overlapping.
const THUMB = 16;
const FLAG_GAP = 9;
const MAX_FLAG_ROWS = 4;
const AGE_KEYS: Record<number, "feudal" | "castle" | "imperial"> = { 2: "feudal", 3: "castle", 4: "imperial" };

// Loaded once per page; if it fails the viewer keeps drawing plain shapes.
let spritesPromise: Promise<SpriteSet | null> | null = null;
function loadSprites() {
  spritesPromise ??= SpriteSet.load("/sprites").catch(() => null);
  return spritesPromise;
}

// Terrain textures, also from tools/sprites; without them the ground is flat colour.
let terrainPromise: Promise<TerrainSet | null> | null = null;
function loadTerrain() {
  terrainPromise ??= TerrainSet.load("/sprites").catch(() => null);
  return terrainPromise;
}

type Tooltip = { x: number; y: number; text: string } | null;

// Graphics quality: "auto" picks one for the device and drops a level if playback stutters.
type QualityPref = "auto" | Quality;
const QUALITY_KEY = "viewer-quality";

function readQualityPref(): QualityPref {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    if (v === "auto" || QUALITIES.includes(v as Quality)) return v as QualityPref;
  } catch {
    // storage blocked: use the default
  }
  return "auto";
}

function deviceQuality(): Quality {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return pickQuality({
    deviceMemory: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
    screenWidth: Math.min(screen.width, screen.height),
    coarse: matchMedia("(pointer: coarse)").matches,
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
  });
}

// Unit train locations, speeds and build times from the game (tools/sprites).
const PANELS_KEY = "viewer-panels";
const MINIMAP_MODE_KEY = "viewer-minimap-mode";
const MINIMAP_MODES = ["color", "gray", "none"] as const;
type MinimapMode = (typeof MINIMAP_MODES)[number];

/** Panels over the map: on unless turned off before (and off on small screens by default). */
function readPanels(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const stored = localStorage.getItem(PANELS_KEY);
    if (stored) return stored === "on";
  } catch {
    // storage blocked: the default
  }
  return window.matchMedia?.("(min-width: 761px)").matches ?? true;
}

const CHAT_KEY = "viewer-chat";
const SCORE_KEY = "viewer-score";
const HEALTH_KEY = "viewer-health-bars";

/** Health bars: on damaged units and buildings unless chosen otherwise before. */
function readHealthBars(): HealthBarMode {
  if (typeof window === "undefined") return "damaged";
  try {
    const v = localStorage.getItem(HEALTH_KEY);
    return HEALTH_BAR_MODES.find((m) => m === v) ?? "damaged";
  } catch {
    return "damaged";
  }
}

/** Chat over the map: on unless turned off before. */
function readChatOverlay(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(CHAT_KEY) !== "off";
  } catch {
    return true;
  }
}

const SIDEBAR_KEY = "viewer-sidebar";
const CONTROLS_KEY = "viewer-controls";

/** A choice kept between visits ("on"/"off"), else the default. */
function readSwitch(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const v = localStorage.getItem(key);
    if (v) return v === "on";
  } catch {
    // storage blocked: the default
  }
  return fallback;
}

function saveSwitch(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // storage blocked: lasts this visit
  }
}

/** Every control in view on wide screens; on phones, the timeline only until asked for more. */
function readControlsOpen(): boolean {
  return readSwitch(CONTROLS_KEY, typeof window === "undefined" || (window.matchMedia?.("(min-width: 761px)").matches ?? true));
}

/** Score over the map: on unless turned off before, as in the game. */
function readScoreOverlay(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(SCORE_KEY) !== "off";
  } catch {
    return true;
  }
}

let gameDataPromise: Promise<GameData | null> | null = null;
function loadGameData() {
  gameDataPromise ??= fetch("/sprites/game-data.json", { cache: "no-cache" })
    .then((res) => (res.ok ? (res.json() as Promise<GameData>) : null))
    .catch(() => null);
  return gameDataPromise;
}

/** Data from outside the replay (online matches): rating and result per player number. */
export type PlayerExtra = { rating: number | null; ratingDiff: number | null; won: boolean | null };

type ViewerProps = {
  data: ReplayData;
  actions?: React.ReactNode;
  extras?: Map<number, PlayerExtra>;
  openingPlayer?: number;
  /** The player the match was opened for (from their profile): their own sounds play by default. */
  owner?: number;
  /** Where saved moments point to; without it there is no "Save moment". */
  moment?: MomentTarget;
  /** Embedded in another site: only the map and basic controls, with a link to this page of ours. */
  embedPath?: string;
};

export function ReplayViewer(props: ViewerProps) {
  const { t } = useI18n();
  const { data } = props;
  const [built, setBuilt] = useState<{ data: ReplayData; replay: Replay } | null>(null);
  const [percent, setPercent] = useState(0);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  // A long match takes seconds to simulate: in parts, so the page stays alive.
  useEffect(() => {
    const stop = new AbortController();
    (async () => {
      // Null if unavailable: the engine then uses its estimates.
      const gameData = await loadGameData();
      // The engine and renderer get the map turned to the game's orientation; panels keep the original.
      const replay = await Replay.build(toGameOrientation(data), {
        gameData,
        signal: stop.signal,
        onProgress: (share) => setPercent(Math.floor(share * 100)),
      });
      if (!stop.signal.aborted) setBuilt({ data, replay });
    })().catch((error: unknown) => {
      if (!stop.signal.aborted) setFailure({ error });
    });
    return () => stop.abort();
  }, [data]);
  if (failure) throw failure.error; // to the error page, like any error while drawing
  if (built?.data !== data) {
    return (
      <>
        <main className="page message-page muted">
          <p id="viewer-preparing">{t.viewer.preparing}</p>
          <progress className="viewer-progress" max={100} value={percent} aria-labelledby="viewer-preparing" />
        </main>
        {props.embedPath != null && <EmbedLegal />}
      </>
    );
  }
  return <ReplayStage key={props.openingPlayer} {...props} replay={built.replay} />;
}

function ReplayStage({ data, actions, extras, moment, embedPath, replay, openingPlayer, owner: ownerProp }: ViewerProps & { replay: Replay }) {
  const { t: tr } = useI18n();
  const chatCount = useMemo(() => playerChat(data).length, [data]);
  const feed = useMemo(() => messageFeed(replay), [replay]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const minimap = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<Renderer | null>(null);
  const time = useRef(0);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const playingRef = useRef(false);
  const speedRef = useRef(2);
  const dirty = useRef(true);

  const [t, setT] = useState(0);
  // An embed only loads after pressing play on its cover.
  const [playing, setPlaying] = useState(embedPath != null);
  const [speed, setSpeed] = useState(2);
  const [follow, setFollowState] = useState<FollowMode>("auto");
  // Fog of war as one player saw it (null: none). Kept across renderer rebuilds.
  const [fog, setFogState] = useState<number | null>(null);
  const fogRef = useRef<number | null>(null);
  const [tooltip, setTooltip] = useState<Tooltip>(null);
  const [tab, setTab] = useState<"events" | "chat" | "analysis" | "buildOrder" | "ai">(openingPlayer == null ? "events" : "buildOrder");
  const [notice, setNotice] = useState<string | null>(null);
  const [logPlayer, setLogPlayer] = useState<number | null>(null); // events of one player, or all
  const [qualityPref, setQualityPref] = useState<QualityPref>(readQualityPref);
  const [autoQuality, setAutoQuality] = useState<Quality>(deviceQuality);
  const quality: Quality = qualityPref === "auto" ? autoQuality : qualityPref;
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  const [loadingGraphics, setLoadingGraphics] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab | null>(null);
  const [panels, setPanels] = useState(() => embedPath == null && (openingPlayer != null || readPanels()));
  const [chatOverlay, setChatOverlay] = useState(readChatOverlay);
  const [scoreOverlay, setScoreOverlay] = useState(readScoreOverlay);
  const [healthBars, setHealthBarsState] = useState(readHealthBars);
  const [sidebar, setSidebar] = useState(() => readSwitch(SIDEBAR_KEY, true));
  const [controlsOpen, setControlsOpen] = useState(readControlsOpen);
  const healthBarsRef = useRef(healthBars);

  function setHealthBars(mode: HealthBarMode) {
    setHealthBarsState(mode);
    healthBarsRef.current = mode;
    renderer.current?.setHealthBars(mode);
    dirty.current = true;
    try {
      localStorage.setItem(HEALTH_KEY, mode);
    } catch {
      // storage blocked: lasts this visit
    }
  }

  function toggleChatOverlay() {
    setChatOverlay(!chatOverlay);
    try {
      localStorage.setItem(CHAT_KEY, chatOverlay ? "off" : "on");
    } catch {
      // storage blocked: lasts this visit
    }
  }

  function toggleScoreOverlay() {
    setScoreOverlay(!scoreOverlay);
    try {
      localStorage.setItem(SCORE_KEY, scoreOverlay ? "off" : "on");
    } catch {
      // storage blocked: lasts this visit
    }
  }

  function togglePanels() {
    setPanels(!panels);
    try {
      localStorage.setItem(PANELS_KEY, panels ? "off" : "on");
    } catch {
      // storage blocked: lasts this visit
    }
  }

  // What was clicked on the map, shown in the selection panel like the game's;
  // `selectedHit` is how the map has it at the last frame (null when it isn't there).
  const [selection, setSelection] = useState<Selection | null>(null);
  const selectionRef = useRef<Selection | null>(null);
  const selectedHit = useRef<Hit | null>(null);
  const clickFrom = useRef<{ x: number; y: number } | null>(null);
  function choose(sel: Selection | null) {
    setSelection(sel);
    selectionRef.current = sel;
    dirty.current = true;
  }
  function chooseAt(x: number, y: number) {
    const r = renderer.current;
    if (!r) return;
    const hit = r.pick(replay.stateAt(time.current), x, y);
    selectedHit.current = hit; // paused, nothing else draws the panel again after the next frame
    choose(hit ? (hit.kind === "unit" ? hit.unit : hit.kind === "building" ? hit.building : hit.mine) : null);
    // Its sound, like the game; an animal already brought down and an unfinished building have none.
    if (hit?.kind === "unit" && hit.typeId != null && !(hit.unit.killedAt <= time.current)) sounds.select("unit", hit.typeId);
    if (hit?.kind === "building" && hit.building.startT + hit.building.buildTime <= time.current) sounds.select("building", hit.building.typeId);
  }

  // The minimap's look, like the game's button: terrain in colour, grey or none. Kept in the browser.
  const [minimapMode, setMinimapMode] = useState<MinimapMode>("color");
  const minimapModeRef = useRef<MinimapMode>("color");
  useEffect(() => {
    try {
      const stored = localStorage.getItem(MINIMAP_MODE_KEY);
      if (MINIMAP_MODES.includes(stored as MinimapMode)) {
        setMinimapMode(stored as MinimapMode);
        minimapModeRef.current = stored as MinimapMode;
      }
    } catch {
      // storage blocked: colour
    }
  }, []);
  function cycleMinimapMode() {
    const next = MINIMAP_MODES[(MINIMAP_MODES.indexOf(minimapMode) + 1) % MINIMAP_MODES.length];
    setMinimapMode(next);
    minimapModeRef.current = next;
    dirty.current = true;
    try {
      localStorage.setItem(MINIMAP_MODE_KEY, next);
    } catch {
      // storage blocked: lasts this visit
    }
  }

  // The tab of the panels by the minimap, picked last in this browser.
  const [panelPick, setPanelPick] = useState<PanelTab>("villagers");
  useEffect(() => setPanelPick(readPanelTab()), []);
  function pickPanel(tab: PanelTab) {
    setPanelPick(tab);
    savePanelTab(tab);
  }
  // The minimap button, like the game's: shows the panels, then each tab in turn, then hides them.
  function cyclePanels() {
    if (!panels) return togglePanels();
    const layout = readLayout();
    const next = nextTab(layout, shownTab(layout, panelPick));
    if (next) return pickPanel(next);
    togglePanels();
    pickPanel(visibleTabs(layout)[0]);
  }
  function toggleSidebar() {
    setSidebar(!sidebar);
    saveSwitch(SIDEBAR_KEY, !sidebar);
  }

  function toggleControls() {
    setControlsOpen(!controlsOpen);
    saveSwitch(CONTROLS_KEY, !controlsOpen);
  }
  const { open: helpOpen, setOpen: setHelpOpen, box: helpBox } = usePopup();
  const { open: settingsOpen, setOpen: setSettingsOpen, box: settingsBox } = usePopup();

  function showNotice(text: string) {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 4000);
  }

  function chooseQuality(pref: QualityPref) {
    setQualityPref(pref);
    try {
      localStorage.setItem(QUALITY_KEY, pref);
    } catch {
      // storage blocked: the choice lasts this visit
    }
  }

  // Playback too slow (auto only) or drawing failed (out of memory): one level down.
  const lowerRef = useRef<(failed: boolean) => void>(() => {});
  lowerRef.current = (failed) => {
    const next = lowerQuality(quality);
    if (!next || (!failed && qualityPref !== "auto")) return;
    if (qualityPref === "auto") setAutoQuality(next);
    else setQualityPref(next); // not saved: the next visit tries the chosen level again
    showNotice(tr.viewer.qualityLowered(tr.viewer.qualities[next]));
  };

  useEffect(() => {
    const r = renderer.current;
    if (!r || r.quality === quality) return;
    r.setQuality(quality).then(() => {
      dirty.current = true;
    });
    dirty.current = true;
  }, [quality]);

  // Link to this match at the current second. The #fragment is left out: on a
  // private upload it carries the management token.
  async function shareMoment() {
    const seconds = Math.floor(time.current / 1000);
    const url = `${location.origin}${location.pathname}?t=${seconds}`;
    try {
      await navigator.clipboard.writeText(url);
      showNotice(tr.viewer.momentCopied(formatTime(seconds * 1000)));
    } catch {
      window.prompt(tr.common.copyPrompt, url);
    }
  }

  playingRef.current = playing;
  speedRef.current = speed;

  // The selected player: always one, picked in the players list. Theirs are the
  // top bar (resources, population, age), the research panel, the camera when it
  // follows "the player" and their own sounds. At first, the match's owner: the
  // player it was opened for (their profile), else the one who recorded it (even
  // without their camera in the file, which recorderOf needs).
  const recordedBy = data.game.players.find((p) => p.number === data.game.recorded_by)?.number ?? null;
  const owner = ownerProp ?? openingPlayer ?? recordedBy;
  const [selected, setSelected] = useState<number>(() => owner ?? replay.players[0]?.number ?? 1);
  const selectedRef = useRef(selected);

  // The selected player's civilization emblem, faded on the parchment like the game's selection panel.
  const [emblem, setEmblem] = useState<string | null>(null);
  const selectedCiv = replay.playerByNumber.get(selected)?.civilization;
  useEffect(() => {
    let live = true;
    emblemUrl(selectedCiv).then((url) => live && setEmblem(url));
    return () => {
      live = false;
    };
  }, [selectedCiv]);
  selectedRef.current = selected;

  // The game's sounds: what everyone hears always; the selected player's own ones
  // (units, research, under attack, the ending) unless turned off under Sounds.
  const sounds = useMemo(() => new GameSounds(replay), [replay]);
  const [ownSounds, setOwnSounds] = useState(true);
  const ownSoundsRef = useRef(ownSounds);
  ownSoundsRef.current = ownSounds;
  useEffect(() => () => sounds.dispose(), [sounds]);
  // Victory or defeat: the online result when there is one (else the resignations say).
  useEffect(() => {
    sounds.setResults(new Map([...(extras ?? [])].map(([n, e]) => [n, e.won])));
  }, [sounds, extras]);
  const listener = (): number | null => (ownSoundsRef.current ? selectedRef.current : null);

  const playerName = (n: number | null) => (n == null ? "" : replay.playerByNumber.get(n)?.name ?? "Gaia");
  const playerColor = (n: number | null) => {
    const p = n == null ? undefined : replay.playerByNumber.get(n);
    return p ? PLAYER_COLORS[p.color_id] : undefined;
  };

  function setFog(player: number | null) {
    fogRef.current = player;
    renderer.current?.setFog(player);
    setFogState(player);
    dirty.current = true;
  }

  function setFollow(mode: FollowMode) {
    renderer.current?.setFollow(mode);
    setFollowState(mode);
    dirty.current = true;
  }

  // The camera on a player: the recorder's own camera when the file has it, else
  // where their orders are.
  const followTarget = (n: number): FollowMode => (recorderOf(data)?.number === n ? "recorder" : n);
  const camera: "player" | "action" | "free" = follow === null ? "free" : follow === "auto" ? "action" : "player";

  function setCamera(mode: "player" | "action" | "free") {
    setFollow(mode === "free" ? null : mode === "action" ? "auto" : followTarget(selectedRef.current));
  }

  // Picking a player: the camera following "the player" goes with them; a free
  // camera jumps to their town, as the list did before.
  function selectPlayer(n: number) {
    setSelected(n);
    selectedRef.current = n;
    if (camera === "player") setFollow(followTarget(n));
    else if (camera === "free") goToTown(n);
  }

  // Close-up on a player's town (their starting town center), with the camera left free.
  function goToTown(number: number) {
    const r = renderer.current;
    if (!r) return;
    const home = replay.players.find((p) => p.number === number)?.start ?? replay.focusOf(number, time.current);
    setFollow(null);
    r.centerOn(home.x, home.y, { scale: r.closeScale() });
  }

  function tooltipFor(state: State): Tooltip {
    const r = renderer.current;
    const at = pointer.current;
    const hit = r && at && r.pick(state, at.x, at.y);
    if (!hit || !at) return null;
    if (hit.kind === "mine") {
      const { mine } = hit;
      const left = Math.max(1, Math.round(replay.resourceLeftAt(mine, state.t)));
      return { x: at.x, y: at.y, text: `${tr.viewer.mine[mine.category]} · ${tr.viewer.mineLeft(left, Math.round(mine.amount))}` };
    }
    const obj = hit.kind === "unit" ? hit.unit : hit.building;
    const typeId = hit.kind === "unit" ? hit.unit.typeAt(state.t) : obj.typeId;
    const parts = [typeId != null ? replay.objectName(typeId) : tr.viewer.unit, playerName(obj.player)];
    if (hit.kind === "building" && hit.planned) parts.push(tr.viewer.planned);
    else if (hit.kind === "building" && hit.progress < 1) parts.push(tr.viewer.built(Math.round(hit.progress * 100)));
    if (hit.health != null && hit.health < 1 && !(hit.kind === "building" && hit.progress < 1)) {
      parts.push(tr.viewer.health(Math.max(1, Math.round(hit.health * 100))));
    }
    // With the fog on, only what that player could know.
    if (r.fogPlayer == null || r.fogPlayer === obj.player) {
      const inside = replay.insideOf(obj, state.t);
      if (inside) parts.push(tr.viewer.inside(inside));
      const relics = hit.kind === "building" ? replay.relicsIn(hit.building, state.t) : 0;
      if (relics) parts.push(tr.viewer.relics(relics));
    }
    if (hit.kind === "unit" && hit.unit.approx) parts.push(tr.viewer.approx);
    return { x: at.x, y: at.y, text: parts.join(" · ") };
  }

  useEffect(() => {
    const el = canvas.current!;
    const r = new Renderer(el, replay, { quality: qualityRef.current });
    renderer.current = r;
    let spriteSet: SpriteSet | null = null;
    time.current = 0;
    r.resize();
    // Start close, like in-game, on the first action (or the first player's start).
    const first = replay.latestFocus(0) ?? replay.focusOf(replay.players[0]?.number ?? 1, 0);
    r.centerOn(first.x, first.y, { scale: r.closeScale(), instant: true });
    r.setFollow("auto");
    setFollowState("auto");
    r.setFog(fogRef.current);
    r.setHealthBars(healthBarsRef.current);
    // ?t=<seconds> opens the match at that moment (shareable links).
    const startAt = Number(new URLSearchParams(location.search).get("t"));
    if (startAt > 0) time.current = Math.min(replay.duration, startAt * 1000);
    dirty.current = true;
    loadSprites().then(async (sprites) => {
      if (!sprites) return;
      // Below high quality one civilization's buildings stand in for everyone's.
      const shared = QUALITY_SETTINGS[qualityRef.current].sharedCiv;
      await sprites.loadCivs([...replay.players.map((p) => p.civilization_id), shared]);
      if (renderer.current !== r) return;
      sprites.onLoad = () => {
        dirty.current = true;
      };
      r.setSprites(sprites);
      spriteSet = sprites;
      dirty.current = true;
    });
    loadTerrain()
      .then((terrain) => r.setTerrain(terrain))
      .then(() => {
        if (renderer.current === r) dirty.current = true;
      })
      .catch(() => {});

    const onResize = () => {
      r.resize();
      dirty.current = true;
    };
    const onWheel = (e: WheelEvent) => {
      // Embedded, the wheel belongs to the page around it (Ctrl+wheel zooms, as in embedded maps).
      if (embedPath != null && !e.ctrlKey && !document.fullscreenElement) return;
      e.preventDefault();
      r.zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.15 : 1 / 1.15);
      dirty.current = true;
    };
    window.addEventListener("resize", onResize);
    el.addEventListener("wheel", onWheel, { passive: false });

    let raf = 0;
    let last = performance.now();
    let lastDraw = 0;
    let shownT = -1;
    let shownTip = "";
    let shownLoading = false;
    const fps = new FpsWatch();
    const frame = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      if (playingRef.current) {
        time.current = Math.min(replay.duration, time.current + dt * speedRef.current);
        if (time.current >= replay.duration) setPlaying(false);
      }
      const moving = r.update(dt, time.current);
      // Lower qualities cap the frame rate (phones: battery and heat).
      const targetFps = QUALITY_SETTINGS[r.quality].fps;
      const due = now - lastDraw >= 1000 / targetFps - 2;
      if ((playingRef.current || moving || dirty.current) && due) {
        if (playingRef.current && lastDraw && fps.frame(now - lastDraw, targetFps)) lowerRef.current(false);
        else if (!playingRef.current) fps.reset();
        lastDraw = now;
        dirty.current = false;
        const state = replay.stateAt(time.current);
        try {
          r.selection = selectionRef.current;
          r.draw(state, { pointer: pointer.current });
          selectedHit.current = r.selection ? r.selectedAt(state) : null;
          if (minimap.current) {
            r.minimapMode = minimapModeRef.current;
            r.drawMinimap(minimap.current, state);
          }
          const { w, h } = r.view;
          sounds.update(state, { listener: listener(), speed: speedRef.current, playing: playingRef.current, toScreen: (x, y) => r.toScreen(x, y, 0), toWorld: (sx, sy) => r.toWorld(sx, sy), inSight: (x, y) => r.inSight(x, y), width: w, height: h });
        } catch (err) {
          // Most likely out of memory on a phone: a lighter quality instead of a frozen map.
          console.error(err);
          lowerRef.current(true);
        }
        const tip = tooltipFor(state);
        const key = tip ? `${tip.text}@${tip.x},${tip.y}` : "";
        if (key !== shownTip) {
          shownTip = key;
          setTooltip(tip);
        }
      }
      // The clock and panels only need ~10 updates per second while playing.
      if (Math.abs(time.current - shownT) >= 100 || (time.current !== shownT && !playingRef.current)) {
        shownT = time.current;
        setT(time.current);
      }
      const busy = (spriteSet?.pending ?? 0) > 0;
      if (busy !== shownLoading) {
        shownLoading = busy;
        setLoadingGraphics(busy);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      el.removeEventListener("wheel", onWheel);
      renderer.current = null;
    };
    // tooltipFor only reads refs and the replay, so it is safe to leave out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay, embedPath]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      // Leave the browser's own shortcuts (Ctrl+F, Ctrl+1...) alone.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const r = renderer.current;
      const jump = e.shiftKey ? 30_000 : 5000;
      const digit = /^Digit([1-8])$/.exec(e.code);
      if (e.key === "?") setHelpOpen((o) => !o);
      else if (e.code === "Escape") {
        setHelpOpen(false);
        choose(null);
        if (full && !document.fullscreenElement) setFull(false); // the browser's own full screen exits by itself
      } else if (e.code === "KeyF" && e.shiftKey) toggleFullscreen();
      else if (e.code === "KeyV") togglePanels();
      else if (e.code === "KeyC") toggleChatOverlay();
      else if (e.code === "KeyP") toggleScoreOverlay();
      else if (e.code === "KeyB" && embedPath == null) toggleSidebar();
      else if (e.code === "KeyH") {
        const i = HEALTH_BAR_MODES.indexOf(healthBarsRef.current);
        setHealthBars(HEALTH_BAR_MODES[(i + 1) % HEALTH_BAR_MODES.length]);
      }
      else if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowRight") seek(time.current + jump);
      else if (e.code === "ArrowLeft") seek(time.current - jump);
      else if (e.code === "Home") seek(0);
      else if (e.code === "End") seek(replay.duration);
      else if (e.code === "BracketRight" || e.code === "Period") changeSpeed(1);
      else if (e.code === "BracketLeft" || e.code === "Comma") changeSpeed(-1);
      else if (e.code === "Equal" || e.code === "NumpadAdd") zoom(1.25);
      else if (e.code === "Minus" || e.code === "NumpadSubtract") zoom(0.8);
      else if (e.code === "KeyF") setFollow("auto");
      else if (e.code === "KeyM") showFullMap();
      else if (digit) {
        const p = players[Number(digit[1]) - 1];
        if (p) {
          setSelected(p.number);
          selectedRef.current = p.number;
          setFollow(followTarget(p.number));
        }
      } else if (r) {
        const step = 120;
        const pan = ({ KeyW: [0, step], KeyS: [0, -step], KeyA: [step, 0], KeyD: [-step, 0] } as Record<string, number[]>)[e.code];
        if (pan) {
          r.pan(pan[0], pan[1]);
          setFollowState(null);
          dirty.current = true;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function seek(ms: number) {
    time.current = Math.max(0, Math.min(replay.duration, ms));
    dirty.current = true;
  }

  // Full screen for the map and its controls. Where the browser can't put an
  // element in full screen (Safari on iPhone) the viewer covers the window instead.
  function toggleFullscreen() {
    const el = root.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (document.fullscreenEnabled && el.requestFullscreen) el.requestFullscreen().catch(() => setFull(!full));
    else setFull(!full);
  }

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // The map's size changes with the layout, not always with the window.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      renderer.current?.resize();
      dirty.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, [full, sidebar, controlsOpen]);

  function togglePlay() {
    if (!playing && time.current >= replay.duration) time.current = 0;
    setPlaying(!playing);
  }

  function zoom(factor: number) {
    const r = renderer.current;
    const el = canvas.current;
    if (!r || !el) return;
    r.zoomAt(el.clientWidth / 2, el.clientHeight / 2, factor);
    dirty.current = true;
  }

  function changeSpeed(step: number) {
    const i = SPEEDS.indexOf(speed);
    const next = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 1 : i) + step))];
    if (next === speed) return;
    setSpeed(next);
    showNotice(tr.viewer.speedNotice(next));
  }

  function showFullMap() {
    renderer.current?.fit();
    setFollowState(null);
    dirty.current = true;
  }

  // Panel data only changes when the visible log or resign set changes.
  const log = replay.logUntil(t);
  const logKey = log.length;
  const resigned = new Set([...replay.resignedAt].filter(([, rt]) => rt <= t).map(([p]) => p));
  const winners = useMemo(() => replay.winners, [replay]);
  const ended = winners != null && replay.players.every((p) => winners.has(p.number) || resigned.has(p.number));
  const logItems = useMemo(
    () => (logPlayer == null ? log : log.filter((e) => e.player === logPlayer)).slice(-200).reverse(),
    [logKey, logPlayer], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const players = useMemo(
    () => [...replay.players].sort((a, b) => a.team_id - b.team_id || a.number - b.number),
    [replay],
  );
  // Age flags over the timeline, stacked in rows where they would overlap.
  const seekTrack = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  useEffect(() => {
    const el = seekTrack.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setTrackWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const ageFlags = useMemo(() => {
    const ends: number[] = []; // right edge (px) of the last flag in each row
    const flags = replay.ageMarks().map((m) => {
      const at = m.t / Math.max(1, replay.duration);
      const x = THUMB / 2 + (trackWidth - THUMB) * at;
      let row = ends.findIndex((end) => end <= x);
      if (row < 0) row = ends.length < MAX_FLAG_ROWS ? ends.length : ends.indexOf(Math.min(...ends));
      ends[row] = x + FLAG_GAP;
      return { ...m, at, row };
    });
    return { flags, rows: Math.max(1, ends.length) };
  }, [replay, trackWidth]);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>()); // pointers down, for pinch zoom
  const pinch = useRef<number | null>(null); // last distance between two fingers
  const logText = (e: LogEntry) => {
    const l = tr.viewer.log;
    if (e.kind === "chat") return `: “${e.text ?? ""}”`;
    if (e.kind === "resign") return ` ${l.resign}`;
    if (e.kind === "queue") return ` ${l.queue(e.amount ?? 1, e.name ?? "")}`;
    if (e.kind === "dequeue") return ` ${l.dequeue(e.name ?? "")}`;
    if (e.kind === "research") return ` ${l.research(e.name ?? "")}`;
    if (e.kind === "delete") return ` ${l.delete(e.amount ?? 1, e.name ?? "")}`;
    if (e.cancelled && e.segments) return ` ${l.buildCancelled(e.name ?? "", e.segments)}`;
    return ` ${l.build(e.name ?? "", e.segments)}`;
  };
  const g = data.game;
  const teams = new Set(g.players.map((p) => p.team_id)).size;

  return (
    <div className={`viewer${full ? " full" : ""}${embedPath != null ? " embedded" : ""}${sidebar ? "" : " no-sidebar"}`} role="main" ref={root}>
      {embedPath == null && <div className="viewer-info">
        <p className="muted">
          {tr.viewer.summary(data.map.name ?? tr.common.mapNumber(data.map.id), g.players.length, teams)} ·{" "}
          {formatTime(replay.duration)} · {g.game_version} (save {g.save_version})
          {g.untested_version && tr.viewer.untested}
        </p>
        {actions}
      </div>}

      <div className="viewer-body">
        <section className="stage">
          <canvas
            ref={canvas}
            aria-label={tr.viewer.mapLabel}
            onPointerDown={(e) => {
              touches.current.set(e.pointerId, { x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY });
              drag.current = touches.current.size === 1 ? { x: e.clientX, y: e.clientY } : null;
              clickFrom.current = touches.current.size === 1 ? { x: e.clientX, y: e.clientY } : null;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              pointer.current = { x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY };
              // Two fingers: pinch to zoom around their midpoint.
              if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, pointer.current);
              if (touches.current.size === 2 && renderer.current) {
                const [a, b] = [...touches.current.values()];
                const dist = Math.hypot(a.x - b.x, a.y - b.y);
                if (pinch.current && dist > 0) {
                  renderer.current.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, dist / pinch.current);
                }
                pinch.current = dist;
                dirty.current = true;
                return;
              }
              if (drag.current && renderer.current) {
                const dx = e.clientX - drag.current.x;
                const dy = e.clientY - drag.current.y;
                // Small jitters on click should not drop the camera out of follow mode.
                if (Math.abs(dx) + Math.abs(dy) > 2) {
                  renderer.current.pan(dx, dy);
                  drag.current = { x: e.clientX, y: e.clientY };
                  if (follow !== null) setFollowState(null);
                }
              }
              dirty.current = true;
            }}
            onPointerUp={(e) => {
              // A click, not a drag: select what is under it, like the game.
              const from = clickFrom.current;
              if (from && Math.abs(e.clientX - from.x) + Math.abs(e.clientY - from.y) < 5) chooseAt(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
              clickFrom.current = null;
              touches.current.delete(e.pointerId);
              pinch.current = null;
              drag.current = null;
            }}
            onPointerCancel={(e) => {
              touches.current.delete(e.pointerId);
              pinch.current = null;
              drag.current = null;
            }}
            onPointerLeave={() => {
              pointer.current = null;
              dirty.current = true;
            }}
          />
          {!loadingGraphics && <ResearchPanel replay={replay} t={t} player={selected} />}
          {!loadingGraphics && (panels || scoreOverlay) && (
            <div className="stats-stack">
              {panels && (
                <GamePanels replay={replay} t={t} picked={panelPick} onPick={pickPanel} players={players} color={playerColor} onTab={setPanelTab} />
              )}
              {scoreOverlay && <ScoreOverlay replay={replay} t={t} players={players} color={playerColor} />}
            </div>
          )}
          {!loadingGraphics && <PlayerBar replay={replay} player={selected} t={t} color={playerColor(selected)} />}
          {embedPath == null && (
            <div className="stage-menu" role="group" aria-label={tr.viewer.onMap}>
              <button type="button" className="menu-button menu-chat" aria-pressed={chatOverlay} onClick={toggleChatOverlay} aria-label={tr.chat.overlay.button} title={tr.chat.overlay.buttonTitle} />
              <div className="topbar-popup viewer-settings" ref={settingsBox}>
                <button
                  type="button"
                  className="menu-button menu-settings"
                  aria-label={tr.viewer.settings}
                  aria-expanded={settingsOpen}
                  aria-haspopup="dialog"
                  onClick={() => setSettingsOpen(!settingsOpen)}
                  title={tr.viewer.settingsTitle}
                />
                {/* Always mounted: closing it must not stop the music. */}
                <div className="topbar-panel settings-panel" role="dialog" aria-label={tr.viewer.settings} hidden={!settingsOpen}>
                  {data.game.reveal_map !== "all_visible" && <label title={tr.viewer.fogHint}>
                    {tr.viewer.fog}{" "}
                    <select value={fog === null ? "none" : String(fog)} onChange={(e) => setFog(e.target.value === "none" ? null : Number(e.target.value))}>
                      <option value="none">{tr.viewer.fogNone}</option>
                      {players.map((p) => (
                        <option key={p.number} value={p.number}>
                          {tr.viewer.fogOf(p.name)}
                        </option>
                      ))}
                    </select>
                  </label>}
                  <label title={tr.viewer.healthBarsHint}>
                    {tr.viewer.healthBars}{" "}
                    <select value={healthBars} onChange={(e) => setHealthBars(e.target.value as HealthBarMode)}>
                      {HEALTH_BAR_MODES.map((m) => (
                        <option key={m} value={m}>
                          {tr.viewer.healthBarModes[m]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label title={tr.viewer.qualityHint}>
                    {tr.viewer.quality}{" "}
                    <select value={qualityPref} onChange={(e) => chooseQuality(e.target.value as QualityPref)}>
                      <option value="auto">{tr.viewer.qualityAuto(tr.viewer.qualities[autoQuality])}</option>
                      {QUALITIES.map((q) => (
                        <option key={q} value={q}>
                          {tr.viewer.qualities[q]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <MusicControl playing={playing} />
                  <SoundControl sounds={sounds} own={ownSounds} onOwn={setOwnSounds} selectedName={playerName(selected)} />
                </div>
              </div>
              <div className="topbar-popup keys-help" ref={helpBox}>
                <button
                  type="button"
                  aria-expanded={helpOpen}
                  aria-haspopup="dialog"
                  onClick={() => setHelpOpen(!helpOpen)}
                  className="menu-button menu-help"
                  aria-label={tr.viewer.keys.title}
                  title={`${tr.viewer.keys.title} (?)`}
                />
                {helpOpen && (
                  <div className="topbar-panel keys-panel" role="dialog" aria-label={tr.viewer.keys.title}>
                    <h2>{tr.viewer.keys.title}</h2>
                    <dl>
                      {tr.viewer.keys.list.map(([keys, what]) => (
                        <div key={keys}>
                          <dt>
                            <kbd>{keys}</kbd>
                          </dt>
                          <dd>{what}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </div>
            </div>
          )}
          {chatOverlay && (
            <ChatOverlay feed={feed} t={t} windowMs={feedWindow(speed)} name={playerName} color={playerColor} />
          )}
          {loadingGraphics && (
            <div className="stage-loading" role="status">
              {tr.viewer.loadingGraphics}
            </div>
          )}
          {tooltip && (
            <div className="tooltip" style={{ left: tooltip.x + 14, top: tooltip.y + 14 }}>
              {tooltip.text}
            </div>
          )}
        </section>

        {embedPath == null && <aside className="sidebar" hidden={!sidebar}>
          <h2>{tr.viewer.players}</h2>
          <ul className="players">
            {players.map((p) => {
              const out = resigned.has(p.number);
              const extra = extras?.get(p.number);
              const rating = extra?.rating ?? replayRating(data.game.players, p.number);
              // The known result (online matches), else what the resignations say, once the match is over: no spoilers.
              const known = extra?.won ?? null;
              const won = known ?? (winners && ended ? winners.has(p.number) : null);
              return (
                <li key={p.number} className={`${out ? "resigned" : ""}${p.number === selected ? " selected" : ""}`}>
                  <button type="button" className="player-jump" aria-pressed={p.number === selected} title={tr.viewer.selectPlayer(p.name)} onClick={() => selectPlayer(p.number)}>
                    <span className="swatch" style={{ background: PLAYER_COLORS[p.color_id] ?? "#fff" }} />
                    <span className="name">{p.name}</span>
                    <span className="meta">
                      {p.civilization ?? `civ ${p.civilization_id}`} · {tr.viewer.team(p.team_id)}
                      {out && tr.viewer.resignedAt(formatTime(replay.resignedAt.get(p.number) ?? 0))}
                      {rating != null && ` · ${rating}`}
                      {extra?.ratingDiff ? ` (${extra.ratingDiff > 0 ? "+" : ""}${extra.ratingDiff})` : ""}
                    </span>
                    {won != null && (
                      <span className={`result ${won ? "win" : "loss"}`} title={known == null ? tr.viewer.winGuess : undefined}>
                        {won ? tr.profile.win : tr.profile.loss}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="tabs" role="tablist">
            {(["events", "chat", "analysis", "buildOrder", "ai"] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={tab === key ? "active" : ""}
                onClick={() => setTab(key)}
              >
                {tr.viewer.tabs[key]}
                {key === "chat" && chatCount ? ` (${chatCount})` : ""}
              </button>
            ))}
          </div>
          {tab === "analysis" && <AnalysisPanel data={data} replay={replay} onSeek={seek} />}
          {tab === "buildOrder" && <BuildOrderPanel data={data} replay={replay} t={t} onSeek={seek} initialPlayer={openingPlayer} />}
          {tab === "ai" && <AiContextPanel data={data} />}
          {tab === "chat" && <ChatPanel data={data} t={t} onSeek={seek} />}
          {tab === "events" && (
            <label className="log-filter">
              <span className="sr-only">{tr.viewer.eventsOf}</span>
              <select
                value={logPlayer ?? ""}
                onChange={(e) => setLogPlayer(e.target.value === "" ? null : Number(e.target.value))}
              >
                <option value="">{tr.viewer.allPlayers}</option>
                {players.map((p) => (
                  <option key={p.number} value={p.number}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <ol className="log" hidden={tab !== "events"}>
            {logItems.map((e: LogEntry, i: number) => (
              <li key={`${e.t}-${i}`}>
                <span className="time">{formatTime(e.t)}</span>
                <span className={e.kind}>
                  <span className="who">
                    {playerColor(e.player) && (
                      <span className="swatch" style={{ background: playerColor(e.player) }} aria-hidden="true" />
                    )}
                    {playerName(e.player)}
                  </span>
                  {logText(e)}
                </span>
              </li>
            ))}
          </ol>
        </aside>}
        {embedPath == null && (
          <button
            type="button"
            className="sidebar-handle"
            onClick={toggleSidebar}
            aria-expanded={sidebar}
            aria-label={sidebar ? tr.viewer.sidebarHide : tr.viewer.sidebarShow}
            title={sidebar ? tr.viewer.sidebarHide : tr.viewer.sidebarShow}
          >
            <span aria-hidden="true">{sidebar ? "›" : "‹"}</span>
          </button>
        )}
      </div>

      <footer className={`controls deck${controlsOpen ? "" : " compact"}`}>
        <div className="deck-main" style={emblem ? ({ "--emblem": `url(${emblem})` } as React.CSSProperties) : undefined}>
        <div className="controls-main">
          <button type="button" className="play" onClick={togglePlay} aria-label={playing ? tr.viewer.pause : tr.viewer.play}>
            {playing ? "❚❚" : "▶"}
          </button>
          <span className="clock">
            {formatTime(t)} / {formatTime(replay.duration)}
          </span>
          <div className="seek-track" ref={seekTrack} style={{ "--rows": ageFlags.rows } as React.CSSProperties}>
            {ageFlags.flags.map((m) => {
              const age = tr.analysis.ages[AGE_KEYS[m.age] ?? "feudal"];
              const label = tr.viewer.ageFlag(playerName(m.player), age, formatTime(m.t));
              return (
                <button
                  key={`${m.player}-${m.age}`}
                  type="button"
                  className="age-flag"
                  style={{ "--at": m.at, "--row": m.row } as React.CSSProperties}
                  title={label}
                  aria-label={label}
                  onClick={() => seek(m.t)}
                >
                  <span className="swatch" style={{ background: playerColor(m.player) ?? "#fff" }} />
                </button>
              );
            })}
            <input
              className="seek"
              type="range"
              min={0}
              max={replay.duration}
              step={100}
              value={t}
              aria-label={tr.viewer.time}
              onChange={(e) => seek(Number(e.target.value))}
            />
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={toggleFullscreen}
            aria-pressed={full}
            aria-label={full ? tr.viewer.fullscreenExit : tr.viewer.fullscreen}
            title={`${full ? tr.viewer.fullscreenExit : tr.viewer.fullscreen} (Shift+F)`}
          >
            <span aria-hidden="true">{full ? "⤡" : "⤢"}</span>
          </button>
          <button
            type="button"
            className="icon-button controls-toggle"
            onClick={toggleControls}
            aria-expanded={controlsOpen}
            aria-label={controlsOpen ? tr.viewer.lessControls : tr.viewer.moreControls}
            title={controlsOpen ? tr.viewer.lessControls : tr.viewer.moreControls}
          >
            <span aria-hidden="true">{controlsOpen ? "▾" : "▴"}</span>
          </button>
          {embedPath != null && (
            <a className="embed-link" href={`${embedPath}?t=${Math.floor(t / 1000)}`} target="_blank" rel="noopener" onClick={() => setPlaying(false)}>
              {tr.embed.open}
            </a>
          )}
        </div>
        {notice && (
          <span className="share-notice" role="status">
            {notice}
          </span>
        )}
        <div className="controls-rest" hidden={!controlsOpen}>
          <div className="control-group">
            <label>
              {tr.viewer.speed}{" "}
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
            </label>
            <div className="camera-modes" role="group" aria-label={tr.viewer.camera}>
              <span>{tr.viewer.camera}</span>
              <button type="button" className="toggle" aria-pressed={camera === "player"} onClick={() => setCamera("player")} title={tr.viewer.cameraPlayerTitle}>
                {tr.viewer.cameraPlayer(playerName(selected))}
              </button>
              <button type="button" className="toggle" aria-pressed={camera === "action"} onClick={() => setCamera("action")} title={tr.viewer.cameraActionTitle}>
                {tr.viewer.cameraAction}
              </button>
              <button type="button" className="toggle" aria-pressed={camera === "free"} onClick={() => setCamera("free")} title={tr.viewer.cameraFreeTitle}>
                {tr.viewer.cameraFree}
              </button>
            </div>
          </div>
          {embedPath == null && <div className="control-group">
            <button type="button" className="share-moment" onClick={shareMoment} title={tr.viewer.shareMomentHint}>
              {tr.viewer.shareMoment}
            </button>
            {moment && <SaveMoment {...moment} now={() => time.current} onNotice={showNotice} />}
            <VideoExport
              replay={replay}
              renderer={renderer}
              now={() => time.current}
              pause={() => setPlaying(false)}
              players={players}
              color={playerColor}
              panels={panels}
              score={scoreOverlay}
              panelTab={panelTab}
              feed={chatOverlay ? feed : null}
              quality={quality}
              mapName={data.map.name ?? null}
              loadGraphics={() => Promise.all([loadSprites(), loadTerrain()])}
            />
          </div>}
          <div className="control-group zoom-buttons">
            <button type="button" onClick={() => zoom(1.25)} aria-label={tr.viewer.zoomIn} title={`${tr.viewer.zoomIn} (+)`}>
              +
            </button>
            <button type="button" onClick={() => zoom(0.8)} aria-label={tr.viewer.zoomOut} title={`${tr.viewer.zoomOut} (−)`}>
              −
            </button>
          </div>
        </div>
        {selection && (
          <SelectionPanel
            replay={replay}
            t={t}
            selection={selection}
            hit={selectedHit.current}
            knows={fog === null || !("player" in selection) || selection.player === fog}
            name={playerName}
            color={playerColor}
            onClose={() => choose(null)}
            onCenter={() => {
              const h = selectedHit.current;
              const at = h?.kind === "unit" ? h : h?.kind === "building" ? h.building : h?.mine;
              if (!at || !renderer.current) return;
              setFollow(null);
              renderer.current.centerOn(at.x, at.y);
            }}
          />
        )}
        </div>
        <div className="minimap-frame">
            <canvas
              ref={minimap}
              className="minimap"
              aria-label={tr.viewer.minimapLabel}
              onPointerDown={(e) => {
                const r = renderer.current;
                if (!r || !minimap.current) return;
                const [x, y] = r.minimapToWorld(minimap.current, e.nativeEvent.offsetX, e.nativeEvent.offsetY);
                setFollow(null);
                r.centerOn(x, y);
              }}
            />
          <button
            type="button"
            className="socket socket-tl socket-icon s-score"
            aria-pressed={scoreOverlay}
            onClick={toggleScoreOverlay}
            aria-label={tr.viewer.score.button}
            title={tr.viewer.score.buttonTitle}
          />
          <button
            type="button"
            className="socket socket-tr socket-icon s-panels"
            aria-pressed={panels}
            onClick={cyclePanels}
            aria-label={tr.viewer.panels.button}
            title={tr.viewer.panels.cycle(panels ? tr.viewer.panels.tabs[shownTab(readLayout(), panelPick)] : null)}
          />
          <button type="button" className="socket socket-bl" onClick={showFullMap} aria-label={tr.viewer.fullMap} title={`${tr.viewer.fullMapTitle} (M)`}>
            <span aria-hidden="true">◇</span>
          </button>
          <button
            type="button"
            className={`socket socket-br s-mode s-mode-${minimapMode}`}
            onClick={cycleMinimapMode}
            aria-label={tr.viewer.minimapMode(tr.viewer.minimapModes[minimapMode])}
            title={tr.viewer.minimapMode(tr.viewer.minimapModes[minimapMode])}
          />
        </div>
      </footer>
      {/* Inside the element that goes full screen, so it stays visible there. */}
      {embedPath != null && <EmbedLegal />}
    </div>
  );
}
