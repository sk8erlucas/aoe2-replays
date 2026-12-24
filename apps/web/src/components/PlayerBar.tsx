"use client";

import type { Replay } from "@aoe2-replays/viewer";
import { useMemo } from "react";
import { useI18n } from "@/i18n/I18nProvider";

const RESOURCES = ["food", "wood", "gold", "stone"] as const;

// The selected player's top bar, like the game's: resources in stock (the game's
// totals, spread by the engine), population over the room their houses give, and
// age. Drawn with the game's own frame and icons (`/sprites/ui`, from tools/sprites/ui.py).
// Updated with the clock (`t`), about ten times a second.
export function PlayerBar({ replay, player, t, color }: { replay: Replay; player: number; t: number; color?: string }) {
  const { t: tr } = useI18n();
  const second = Math.floor(t / 1000) * 1000;
  const { stock, pop, ageIndex } = useMemo(
    () => ({ stock: replay.stockAt(second)?.get(player) ?? null, pop: replay.populationAt(player, second), ageIndex: replay.ageAt(player, second) - 1 }),
    [replay, player, second],
  );
  // Replays parsed before the game's totals were read have no stock at all: no row of dashes.
  const hasStock = useMemo(() => replay.resourcesAt(0) !== null, [replay]);
  const p = replay.playerByNumber.get(player);
  if (!p) return null;
  const b = tr.viewer.playerBar;
  const age = b.ages[ageIndex] ?? b.ages[0];
  return (
    <div className="player-bar" aria-label={b.label(p.name)}>
      <span className="who">
        <span className="swatch" style={{ background: color ?? "#fff" }} aria-hidden="true" />
        <span className="name">{p.name}</span>
      </span>
      {hasStock && RESOURCES.map((k) => (
        <span key={k} className={`res res-${k}`} title={b.resources[k]}>
          <span className={`ui-icon ui-${k}`} aria-hidden="true" />
          <span className="sr-only">{b.resources[k]}: </span>
          {stock ? Math.max(0, Math.round(stock[k])) : "—"}
        </span>
      ))}
      {pop && (
        <span className={`res res-pop${pop.used >= pop.room ? " housed" : ""}`} title={b.population}>
          <span className="ui-icon ui-pop" aria-hidden="true" />
          <span className="sr-only">{b.population}: </span>
          {pop.used}/{pop.room}
        </span>
      )}
      <span className="age">{age}</span>
    </div>
  );
}
