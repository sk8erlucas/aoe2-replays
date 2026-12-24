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
  const { stock, pop, ageIndex, jobs } = useMemo(
    () => ({
      stock: replay.stockAt(second)?.get(player) ?? null,
      pop: replay.populationAt(player, second),
      ageIndex: replay.ageAt(player, second) - 1,
      // Villagers at each resource (estimated), the small number the game shows by each one.
      jobs: replay.villagerJobsAt(second).get(player) ?? null,
    }),
    [replay, player, second],
  );
  // Replays parsed before the game's totals were read have no stock at all: then only the villagers at each.
  const hasStock = useMemo(() => replay.resourcesAt(0) !== null, [replay]);
  const p = replay.playerByNumber.get(player);
  if (!p) return null;
  const b = tr.viewer.playerBar;
  const age = b.ages[ageIndex] ?? b.ages[0];
  const shield = Math.min(3, Math.max(0, ageIndex));
  return (
    <div className="player-bar" aria-label={b.label(p.name)}>
      <span className="who">
        <span className="swatch" style={{ background: color ?? "#fff" }} aria-hidden="true" />
        <span className="name">{p.name}</span>
      </span>
      {RESOURCES.map((k) => (
        <span key={k} className={`res res-${k}`} title={`${b.resources[k]} · ${b.villagersOn(jobs?.[k] ?? 0)}`}>
          <span className={`ui-icon ui-${k}`} aria-hidden="true" />
          <span className="sr-only">{b.resources[k]}: </span>
          {hasStock && (stock ? Math.max(0, Math.round(stock[k])) : "—")}
          {jobs && <span className="vills">{jobs[k]}</span>}
        </span>
      ))}
      {pop && (
        <span className={`res res-pop${pop.used >= pop.room ? " housed" : ""}`} title={b.population}>
          <span className="ui-icon ui-pop" aria-hidden="true" />
          <span className="sr-only">{b.population}: </span>
          {pop.used}/{pop.room}
        </span>
      )}
      {jobs && (
        <span className={`res res-idle${jobs.idle > 0 ? " some" : ""}`} title={b.idle}>
          <span className="ui-icon ui-idle" aria-hidden="true" />
          <span className="sr-only">{b.idle}: </span>
          {jobs.idle}
        </span>
      )}
      <span className="age">
        <span className={`ui-icon ui-age ui-age-${shield}`} aria-hidden="true" />
        {age}
      </span>
    </div>
  );
}
