"use client";

import { useMemo, useRef } from "react";
import type { Player } from "@aoe2-replays/shared";
import type { Replay } from "@aoe2-replays/viewer";
import { useI18n } from "@/i18n/I18nProvider";
import { scoreBoard } from "@/lib/scoreBoard";
import { useRowSlide } from "@/lib/useRowSlide";

/**
 * Each player's score over the map, bottom right, like the game shows it next
 * to the minimap: by team, the total only (the breakdown is in the panels),
 * and each team's average. Estimated with the game's rules (Replay#scoresAt).
 */
export function ScoreOverlay({
  replay,
  t,
  players,
  color,
}: {
  replay: Replay;
  t: number;
  players: Player[];
  color: (n: number) => string | undefined;
}) {
  const { t: tr } = useI18n();
  const s = tr.viewer.score;
  const second = Math.floor(t / 1000);
  const { lines, noEconomy } = useMemo(() => {
    const scores = replay.scoresAt(second * 1000);
    const out = (n: number) => (replay.resignedAt.get(n) ?? Infinity) <= second * 1000;
    return { lines: scoreBoard(players, scores, out), noEconomy: [...scores.values()].some((row) => row.economy == null) };
  }, [replay, second, players]);
  const list = useRef<HTMLUListElement>(null);
  useRowSlide(list, lines);

  return (
    <div className="stage-panel score-overlay" aria-label={s.label} title={noEconomy ? `${s.hint}. ${s.noEconomy}` : s.hint}>
      <ul ref={list}>
        {lines.map((l) =>
          l.kind === "team" ? (
            <li key={`team-${l.team}`} data-row={`team-${l.team}`} className="team" title={s.teamTitle}>
              <span className="name">{s.team(l.team)}</span>
              <span className="points">{l.points}</span>
            </li>
          ) : (
            <li key={l.number} data-row={l.number} className={`${l.newTeam ? "team-start" : ""}${l.out ? " out" : ""}`}>
              <span className="swatch" style={{ background: color(l.number) ?? "#fff" }} aria-hidden="true" />
              <span className="name">{l.name}</span>
              <span className="points">{l.points}</span>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
