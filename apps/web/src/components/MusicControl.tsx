"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { readOn, readVolume, saveOn, saveVolume } from "@/lib/audioPrefs";
import { onFirstGesture } from "@/lib/gameSounds";

// The game's soundtrack (public/music, see public/images/CREDITS.md). On unless
// turned off (remembered). It plays while the replay plays and pauses with it,
// keeping its place. Browsers allow audio only after a click or key press: the
// first one (often the play button) gets the player ready.
export const TRACKS = ["01", "02", "03", "04", "05", "06"].map((n) => `/music/track-${n}.m4a`);
const ON_KEY = "viewer-music-on";
const VOLUME_KEY = "viewer-music-volume";

/** Random order, a different one each visit. */
function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function MusicControl({ playing }: { playing: boolean }) {
  const { t } = useI18n();
  const audio = useRef<HTMLAudioElement | null>(null);
  const order = useRef<string[]>([]);
  const index = useRef(0);
  const [on, setOn] = useState(() => readOn(ON_KEY));
  const [volume, setVolume] = useState(() => readVolume(VOLUME_KEY, 0.4));
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const onRef = useRef(on);
  onRef.current = on;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const stopWaiting = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      stopWaiting.current?.();
      audio.current?.pause();
      audio.current = null;
    };
  }, []);

  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
  }, [volume]);

  // The audio element, made the first time it is needed (only then is a track fetched).
  function element(): HTMLAudioElement {
    if (audio.current) return audio.current;
    const a = new Audio();
    a.preload = "auto";
    a.volume = volumeRef.current;
    // At the end of a track (or if one fails to load), the next one.
    const next = () => {
      index.current = (index.current + 1) % order.current.length;
      a.src = order.current[index.current];
      if (playingRef.current && onRef.current) void a.play().catch(() => {});
    };
    a.addEventListener("ended", next);
    a.addEventListener("error", next, { once: true });
    order.current = shuffled(TRACKS);
    index.current = 0;
    a.src = order.current[0];
    audio.current = a;
    return a;
  }

  // Inside a click or key press: play() there lets the browser (Safari) play it
  // later too. With the replay paused it stops right away, muted, and waits.
  function start() {
    const a = element();
    if (playingRef.current) {
      void a.play().catch(() => {});
      return;
    }
    a.muted = true;
    a.play()
      .then(() => {
        if (!playingRef.current) a.pause();
      })
      .catch(() => {})
      .finally(() => {
        a.muted = false;
      });
  }

  function waitForGesture() {
    stopWaiting.current ??= onFirstGesture(() => {
      stopWaiting.current = null;
      if (onRef.current) start();
    });
  }

  // The latest versions, for the effect below (it runs only when these two change).
  const actions = useRef({ element, waitForGesture });
  actions.current = { element, waitForGesture };

  useEffect(() => {
    const { element, waitForGesture } = actions.current;
    if (!on) {
      audio.current?.pause();
      return;
    }
    if (!playing) {
      audio.current?.pause();
      if (!audio.current) waitForGesture();
      return;
    }
    // Blocked until the first click or key press: it starts then.
    element()
      .play()
      .catch(() => waitForGesture());
  }, [playing, on]);

  function toggle() {
    const next = !on;
    setOn(next);
    saveOn(ON_KEY, next);
    if (next) start();
    else audio.current?.pause();
  }

  function changeVolume(v: number) {
    setVolume(v);
    saveVolume(VOLUME_KEY, v);
  }

  return (
    <div className="music-control">
      <button type="button" aria-pressed={on} onClick={toggle} title={on ? t.viewer.musicOffTitle : t.viewer.musicOnTitle}>
        <span aria-hidden="true">♪</span> {t.viewer.music}
      </button>
      {on && (
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          aria-label={t.viewer.musicVolume}
          onChange={(e) => changeVolume(Number(e.target.value))}
        />
      )}
    </div>
  );
}
