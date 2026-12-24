"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import type { GameSounds } from "@/lib/gameSounds";
import { readVolume, saveVolume, readOn, saveOn } from "@/lib/audioPrefs";

const ON_KEY = "viewer-sounds-on";
const VOLUME_KEY = "viewer-sounds-volume";

// The game's sounds (GameSounds): on unless turned off, which is remembered.
// Everyone hears ages, wonders and a player leaving; what happens on the map,
// where you look (and, with a player's fog, where they see); the selected
// player's own sounds (units, research, under attack, the ending) unless `own` is off.
export function SoundControl({
  sounds,
  own,
  onOwn,
  selectedName,
}: {
  sounds: GameSounds;
  own: boolean;
  onOwn: (on: boolean) => void;
  selectedName: string;
}) {
  const { t } = useI18n();
  const [on, setOn] = useState(() => readOn(ON_KEY));
  const [volume, setVolume] = useState(() => readVolume(VOLUME_KEY, 0.7));

  useEffect(() => {
    sounds.setVolume(volume);
  }, [sounds, volume]);

  useEffect(() => {
    sounds.setEnabled(on);
  }, [sounds, on]);

  function toggle() {
    const next = !on;
    setOn(next);
    saveOn(ON_KEY, next);
    if (next) {
      sounds.setEnabled(true);
      sounds.unlock(); // inside the click: browsers allow audio from here on
    }
  }

  return (
    <div className="music-control">
      <button type="button" aria-pressed={on} onClick={toggle} title={on ? t.viewer.soundsOffTitle : t.viewer.soundsOnTitle}>
        <span aria-hidden="true">🔊</span> {t.viewer.sounds}
      </button>
      {on && (
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          aria-label={t.viewer.soundsVolume}
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolume(v);
            saveVolume(VOLUME_KEY, v);
          }}
        />
      )}
      {on && (
        <label className="check" title={t.viewer.soundsOwnHint}>
          <input type="checkbox" checked={own} onChange={(e) => onOwn(e.target.checked)} />
          {t.viewer.soundsOwn(selectedName)}
        </label>
      )}
    </div>
  );
}
