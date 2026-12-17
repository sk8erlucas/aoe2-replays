"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReplayData } from "@aoe2-replays/shared";
import { JOBS, PLAYER_COLORS, buildOrderSteps, formatTime, stepIndexAt, type BuildOrderStep, type Replay } from "@aoe2-replays/viewer";
import { useI18n } from "@/i18n/I18nProvider";
import type { Messages } from "@/i18n/messages";
import {
  encodeStrategy,
  overlayImportUrl,
  strategyFileName,
  toOverlayStrategy,
  type OverlayStrategy,
  type StrategyWords,
} from "@/lib/overlayStrategy";

const EVERY = ["15", "30", "60", "villager"] as const;
type Every = (typeof EVERY)[number];
const UNTIL = ["feudal", "castle", "10", "15", "20", "all"] as const;
type Until = (typeof UNTIL)[number];
const SHOWN_JOBS = [...JOBS, "idle"] as const;

function everyMs(every: Every): number | "villager" {
  return every === "villager" ? "villager" : Number(every) * 1000;
}

// Last moment the export covers: an age arrival (if the player got there) or a minute.
function untilMs(replay: Replay, player: number, until: Until): number | undefined {
  if (until === "all") return undefined;
  if (until === "feudal" || until === "castle") {
    const age = until === "feudal" ? 2 : 3;
    return replay.ageUps.get(player)?.find((a) => a.age === age)?.t;
  }
  return Number(until) * 60_000;
}

function strategyWords(b: Messages["buildOrder"]): StrategyWords {
  return {
    name: b.strategyName,
    description: b.strategyDescription,
    action: (a) => {
      if (a.kind === "age") return b.action.age(b.ages[(a.age ?? 2) - 1] ?? "");
      if (a.kind === "build") return b.action.build(a.name, a.amount);
      if (a.kind === "queue") return b.action.queue(a.name, a.amount);
      if (a.kind === "lure") return b.action.lure(a.name, a.amount);
      if (a.kind === "ageClick") return b.action.ageClick(a.name);
      return b.action.research(a.name);
    },
    moved: (moves) => (moves.length ? b.moved(moves.map((m) => b.move(m.amount, m.from === "new" ? null : b.sources[m.from], b.sources[m.to]))) : null),
    changed: (changes) => {
      const parts = JOBS.filter((k) => changes[k]).map((k) => `${changes[k] > 0 ? "+" : ""}${changes[k]} ${b.jobs[k].toLowerCase()}`);
      return parts.length ? b.moved(parts) : null;
    },
    keepGoing: b.keepGoing,
    tag: b.tag,
  };
}

// The sidebar scrolls on its own: keep the active step in view without moving the page.
function keepInView(item: HTMLElement | null) {
  const box = item?.closest(".sidebar");
  if (!item || !(box instanceof HTMLElement)) return;
  const top = item.getBoundingClientRect().top - box.getBoundingClientRect().top;
  if (top < 0 || top + item.offsetHeight > box.clientHeight) {
    box.scrollTo({ top: box.scrollTop + top - box.clientHeight / 3, behavior: "smooth" });
  }
}

export function BuildOrderPanel({
  data,
  replay,
  t,
  onSeek,
  initialPlayer,
}: {
  data: ReplayData;
  replay: Replay;
  t: number;
  onSeek: (ms: number) => void;
  initialPlayer?: number;
}) {
  const { t: tr } = useI18n();
  const b = tr.buildOrder;
  const players = useMemo(
    () => [...data.game.players].sort((a, c) => a.team_id - c.team_id || a.number - c.number),
    [data],
  );
  const [player, setPlayer] = useState(initialPlayer ?? players[0]?.number ?? 1);
  const [every, setEvery] = useState<Every>("30");
  const [military, setMilitary] = useState(true);
  const [until, setUntil] = useState<Until>("castle");
  const [notice, setNotice] = useState<string | null>(null);
  const [payload, setPayload] = useState<string | null>(null);
  const [source, setSource] = useState<string | undefined>(undefined);

  const steps = useMemo(
    () => buildOrderSteps(replay, player, { every: everyMs(every), military }),
    [replay, player, every, military],
  );
  const active = stepIndexAt(steps, t);
  const activeRef = useRef<HTMLLIElement>(null);
  useEffect(() => keepInView(activeRef.current), [active]);

  // Online matches are public: their page is the strategy's source. Uploads may be private.
  useEffect(() => {
    if (location.pathname.startsWith("/m/")) setSource(`${location.origin}${location.pathname}`);
  }, []);

  const p = players.find((x) => x.number === player);
  const strategy: OverlayStrategy = useMemo(() => {
    // Built up to the exact cutoff: its last step is the arrival itself, with nothing after it.
    const cut = untilMs(replay, player, until);
    const exported = cut == null ? steps : buildOrderSteps(replay, player, { every: everyMs(every), military, untilMs: cut });
    return toOverlayStrategy(
      exported,
      { player: p?.name ?? "", civilization: p?.civilization ?? null, map: data.map.name, source },
      strategyWords(b),
    );
  }, [replay, player, until, every, military, steps, p, data.map.name, source, b]);

  // Prepared ahead so the link opens on the click itself (no popup blocker).
  useEffect(() => {
    let alive = true;
    setPayload(null);
    encodeStrategy(strategy)
      .then((x) => alive && setPayload(x))
      .catch(() => alive && setNotice(b.openFailed));
    return () => {
      alive = false;
    };
  }, [strategy, b]);

  const json = () => JSON.stringify(strategy, null, 2);
  async function copy() {
    try {
      await navigator.clipboard.writeText(json());
      setNotice(b.copied);
    } catch {
      window.prompt(tr.common.copyPrompt, json());
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([json()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = strategyFileName(strategy);
    a.click();
    URL.revokeObjectURL(url);
  }

  const { action: actionText, moved: movedText } = strategyWords(b);
  return (
    <div className="bo-panel">
      <p className="muted small">{b.intro}</p>
      <div className="bo-controls">
        <label>
          <span className="sr-only">{b.player}</span>
          <select value={player} onChange={(e) => setPlayer(Number(e.target.value))}>
            {players.map((x) => (
              <option key={x.number} value={x.number}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">{b.every}</span>
          <select value={every} onChange={(e) => setEvery(e.target.value as Every)}>
            {EVERY.map((k) => (
              <option key={k} value={k}>
                {b.everyOptions[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="bo-check">
          <input type="checkbox" checked={military} onChange={(e) => setMilitary(e.target.checked)} /> {b.military}
        </label>
      </div>

      <ol className="log bo-steps">
        {steps.map((s, i) => (
          <Step
            key={s.t}
            step={s}
            previousAge={steps[i - 1]?.age ?? 1}
            active={i === active}
            future={s.t > t}
            ref={i === active ? activeRef : undefined}
            onSeek={onSeek}
            words={b}
            actionText={actionText}
            movedText={movedText}
            color={p ? PLAYER_COLORS[p.color_id] : undefined}
          />
        ))}
      </ol>

      <section className="bo-export">
        <h2>{b.exportTitle}</h2>
        <p className="muted small">{b.exportLead}</p>
        <label>
          {b.until}{" "}
          <select value={until} onChange={(e) => setUntil(e.target.value as Until)}>
            {UNTIL.map((k) => (
              <option key={k} value={k}>
                {b.untilOptions[k]}
              </option>
            ))}
          </select>
        </label>
        <div className="bo-export-actions">
          <a
            className={`button-primary${payload ? "" : " disabled"}`}
            href={payload ? overlayImportUrl(payload) : undefined}
            aria-disabled={!payload}
            target="_blank"
            rel="noopener noreferrer"
          >
            {b.open}
          </a>
          <button type="button" onClick={copy}>
            {b.copy}
          </button>
          <button type="button" onClick={download}>
            {b.download}
          </button>
        </div>
        {notice && (
          <p className="muted small" role="status">
            {notice}
          </p>
        )}
      </section>
      <p className="muted small footnote">{b.footnote}</p>
    </div>
  );
}

function Step({
  step,
  previousAge,
  active,
  future,
  ref,
  onSeek,
  words,
  actionText,
  movedText,
  color,
}: {
  step: BuildOrderStep;
  previousAge: number;
  active: boolean;
  future: boolean;
  ref?: React.Ref<HTMLLIElement>;
  onSeek: (ms: number) => void;
  words: Messages["buildOrder"];
  actionText: StrategyWords["action"];
  movedText: StrategyWords["moved"];
  color?: string;
}) {
  const v = step.villagers;
  const moved = movedText(step.moves);
  return (
    <li ref={ref} className={`${active ? "active" : ""}${future ? " future" : ""}`} aria-current={active ? "step" : undefined}>
      <button type="button" className="time link" onClick={() => onSeek(step.t)} title={words.seek}>
        {formatTime(step.t)}
      </button>
      <div>
        <p className="bo-villagers">
          {color && <span className="swatch" style={{ background: color }} aria-hidden="true" />}
          <strong>{words.villagers(v.total)}</strong>
          {step.age !== previousAge && <span className="age"> · {words.ages[step.age - 1]}</span>}
        </p>
        <p className="bo-jobs">
          {SHOWN_JOBS.filter((k) => v[k] > 0 || (k !== "idle" && step.changes[k] !== 0)).map((k) => {
            const change = k === "idle" ? 0 : step.changes[k];
            return (
              <span key={k} className={`bo-job${k === "idle" ? " idle" : ""}`} title={words.jobs[k]}>
                {k !== "idle" && k !== "build" && <span className={`bo-icon ${k}`} aria-hidden="true" />}
                {words.jobsShort[k]} {v[k]}
                {change !== 0 && <span className={change > 0 ? "up" : "down"}> {change > 0 ? `+${change}` : change}</span>}
              </span>
            );
          })}
        </p>
        {(moved || step.actions.length > 0) && (
          <ul className="bo-actions">
            {moved && <li className="moved">{moved}</li>}
            {step.actions.map((a, i) => (
              <li key={i} className={a.kind}>
                {actionText(a)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
