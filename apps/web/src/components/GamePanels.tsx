"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Player } from "@aoe2-replays/shared";
import type { Replay } from "@aoe2-replays/viewer";
import { useI18n } from "@/i18n/I18nProvider";
import {
  DEFAULT_LAYOUT,
  moveTab,
  panelCell,
  panelTable,
  readLayout,
  saveLayout,
  shownTab,
  toggleTab,
  visibleTabs,
  type PanelLayout,
  type PanelTab,
} from "@/lib/panelTable";
import { rankPlayers, startsTeam } from "@/lib/scoreBoard";
import { useRowSlide } from "@/lib/useRowSlide";

const ICON_PX = 30; // shown size of a research icon

// The game's research icons (tools/sprites/techicons.py): one atlas, fetched once.
type TechIcons = { size: number; cols: number; techs: Record<string, number> };
let iconsPromise: Promise<TechIcons | null> | null = null;
function loadIcons(): Promise<TechIcons | null> {
  iconsPromise ??= fetch("/sprites/tech-icons.json")
    .then((r) => (r.ok ? (r.json() as Promise<TechIcons>) : null))
    .catch(() => null);
  return iconsPromise;
}

function TechIcon({ icons, techId, name }: { icons: TechIcons | null; techId: number; name: string }) {
  const cell = icons?.techs[techId];
  if (!icons || cell == null) return <span className="research-name">{name}</span>;
  return (
    <span
      className="research-icon"
      role="img"
      aria-label={name}
      style={{
        backgroundSize: `${icons.cols * ICON_PX}px auto`,
        backgroundPosition: `-${(cell % icons.cols) * ICON_PX}px -${Math.floor(cell / icons.cols) * ICON_PX}px`,
      }}
    />
  );
}

/** What the selected player is researching, top left under the resource bar, with the game's icons. */
export function ResearchPanel({ replay, t, player }: { replay: Replay; t: number; player: number }) {
  const { t: tr } = useI18n();
  const p = tr.viewer.panels;
  const researching = replay.researchesAt(player, t);
  const who = replay.playerByNumber.get(player);
  const [icons, setIcons] = useState<TechIcons | null>(null);
  useEffect(() => {
    let live = true;
    loadIcons().then((i) => live && setIcons(i));
    return () => {
      live = false;
    };
  }, []);
  if (!who || researching.length === 0) return null;
  return (
    <div className="stage-panel research-panel" aria-label={p.researchOf(who.name)}>
      <ul>
        {researching.map((r) => (
          <li key={r.techId} title={p.researchEnds(r.name)}>
            <TechIcon icons={icons} techId={r.techId} name={r.name} />
            <span className="research-bar" aria-hidden="true">
              <span style={{ width: `${Math.round(r.progress * 100)}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Panels by the minimap, like the game's spectator view: per player (by team
 * and score), villagers by job, army by kind, resources in stock (the game's, from the
 * replay), a summary and the score, one tab each (which ones and in what order
 * is the viewer's choice, kept in the browser). The tab shown is the viewer's
 * (`picked`), so the minimap button can step through them. All but the resources are estimated by the engine (see tasks/done/18-visores-de-partida.md).
 */
export function GamePanels({
  replay,
  t,
  picked,
  onPick,
  players,
  color,
  onTab,
}: {
  replay: Replay;
  t: number;
  picked: PanelTab;
  onPick: (tab: PanelTab) => void;
  players: Player[];
  color: (n: number) => string | undefined;
  /** Told which tab is showing (null once the panel closes), for the video. */
  onTab: (tab: PanelTab | null) => void;
}) {
  const { t: tr } = useI18n();
  const p = tr.viewer.panels;
  const second = Math.floor(t / 1000);
  const [layout, setLayout] = useState<PanelLayout>(DEFAULT_LAYOUT);
  const [configuring, setConfiguring] = useState(false);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    setLayout(readLayout());
    const query = window.matchMedia("(max-width: 600px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const tabs = visibleTabs(layout);
  const tab = shownTab(layout, picked);
  useEffect(() => {
    onTab(tab);
    return () => onTab(null);
  }, [tab, onTab]);
  const compact = layout.compact ?? narrow;
  const pickTab = onPick;
  const changeLayout = (next: PanelLayout) => {
    setLayout(next);
    saveLayout(next);
  };
  const { rows, columns } = useMemo(() => panelTable(replay, tab, second * 1000, p, players), [replay, tab, second, p, players]);
  // By score as it stands now, teams together, like the score over the map.
  const ranked = useMemo(() => rankPlayers(players, replay.scoresAt(second * 1000)), [replay, second, players]);
  const body = useRef<HTMLTableSectionElement>(null);
  useRowSlide(body, ranked);
  const noStock = tab === "resources" && replay.resourcesAt(0) === null;

  return (
    <>
      <div className={`stage-panel villagers-panel${compact ? " compact" : ""}`}>
        <div className="panel-head">
          <div className="panel-tabs" role="tablist" aria-label={p.tabsLabel}>
            {tabs.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                className={tab === k ? "active" : ""}
                title={p.tabTitles[k]}
                onClick={() => pickTab(k)}
              >
                {p.tabs[k]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="panel-configure"
            aria-expanded={configuring}
            aria-label={p.configure}
            title={p.configure}
            onClick={() => setConfiguring(!configuring)}
          >
            ⚙
          </button>
        </div>
        {configuring && (
          <div className="panel-layout" role="group" aria-label={p.configure}>
            <ul>
              {layout.order.map((k, i) => (
                <li key={k}>
                  <label>
                    <input
                      type="checkbox"
                      checked={tabs.includes(k)}
                      disabled={tabs.length === 1 && tabs[0] === k}
                      onChange={() => changeLayout(toggleTab(layout, k))}
                    />{" "}
                    {p.tabs[k]}
                  </label>
                  <button type="button" disabled={i === 0} aria-label={p.moveUp(p.tabs[k])} onClick={() => changeLayout(moveTab(layout, k, -1))}>
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={i === layout.order.length - 1}
                    aria-label={p.moveDown(p.tabs[k])}
                    onClick={() => changeLayout(moveTab(layout, k, 1))}
                  >
                    ↓
                  </button>
                </li>
              ))}
            </ul>
            <label>
              <input type="checkbox" checked={compact} onChange={() => changeLayout({ ...layout, compact: !compact })} /> {p.compact}
            </label>
            <button type="button" onClick={() => setConfiguring(false)}>
              {p.configureDone}
            </button>
          </div>
        )}
        <table role="tabpanel">
          <caption>{p.captions[tab]}</caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">{p.player}</span>
              </th>
              {columns.map((c) => (
                <th key={c.key} scope="col" title={c.title}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body}>
            {ranked.map((pl, i) => {
              const row = rows.get(pl.number);
              if (!row) return null;
              const newTeam = startsTeam(ranked, i);
              return (
                <tr key={pl.number} data-row={pl.number} className={newTeam ? "team-start" : ""}>
                  <th scope="row" title={compact ? pl.name : undefined}>
                    <span className="swatch" style={{ background: color(pl.number) ?? "#fff" }} aria-hidden="true" />
                    <span className={compact ? "sr-only" : "name"}>{pl.name}</span>
                  </th>
                  {columns.map((c) => {
                    const v = row[c.key];
                    return (
                      <td key={c.key} className={v ? "" : "zero"}>
                        {panelCell(c.key, v)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {noStock && <p className="panel-note">{p.noResources}</p>}
      </div>
    </>
  );
}
