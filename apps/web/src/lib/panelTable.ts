// What each tab of the players panel shows: shared by the panel over the map
// and the video export, which draws the same table on its frames.
import type { Player } from "@aoe2-replays/shared";
import type { Replay } from "@aoe2-replays/viewer";
import type { Messages } from "@/i18n/messages";

export const PANEL_TABS = ["villagers", "army", "resources", "overview", "score"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];
export type PanelRow = Record<string, number | string | null>;
export type PanelColumn = { key: string; label: string; title: string };
export type PanelTable = { rows: Map<number, PanelRow>; columns: PanelColumn[] };
type PanelLabels = Messages["viewer"]["panels"];

const JOBS = ["food", "wood", "gold", "stone", "build", "idle"] as const;
const ARMY = ["infantry", "archers", "cavalry", "siege", "ships", "monks"] as const;
const STOCK = ["food", "wood", "gold", "stone"] as const;
const OVERVIEW = ["age", "pop", "researches", "buildings", "relics", "apm"] as const;
const SCORE = ["total", "military", "economy", "technology", "society"] as const;
const TAB_KEY = "viewer-panel-tab";
const LAYOUT_KEY = "viewer-panel-layout";

/** Every tab in the order picked, the ones hidden, and whether names are left out. `compact` null: by screen size. */
export type PanelLayout = { order: PanelTab[]; hidden: PanelTab[]; compact: boolean | null };
export const DEFAULT_LAYOUT: PanelLayout = { order: [...PANEL_TABS], hidden: [], compact: null };

const isTab = (v: unknown): v is PanelTab => (PANEL_TABS as readonly unknown[]).includes(v);

/** A stored layout made valid: unknown tabs dropped, new ones added at the end, at least one showing. */
export function parseLayout(stored: string | null): PanelLayout {
  let raw: Partial<Record<keyof PanelLayout, unknown>> | null = null;
  try {
    raw = JSON.parse(stored ?? "null");
  } catch {
    // damaged: the default
  }
  const tabs = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter(isTab))] : []);
  const order = tabs(raw?.order);
  const hidden = tabs(raw?.hidden);
  return {
    order: [...order, ...PANEL_TABS.filter((k) => !order.includes(k))],
    hidden: hidden.length < PANEL_TABS.length ? hidden : [],
    compact: typeof raw?.compact === "boolean" ? raw.compact : null,
  };
}

export const visibleTabs = (layout: PanelLayout): PanelTab[] => layout.order.filter((k) => !layout.hidden.includes(k));

/** Shows or hides a tab; the last one showing stays. */
export function toggleTab(layout: PanelLayout, tab: PanelTab): PanelLayout {
  if (layout.hidden.includes(tab)) return { ...layout, hidden: layout.hidden.filter((k) => k !== tab) };
  return visibleTabs(layout).length > 1 ? { ...layout, hidden: [...layout.hidden, tab] } : layout;
}

/** Moves a tab one place (by -1 or 1) in the order. */
export function moveTab(layout: PanelLayout, tab: PanelTab, by: -1 | 1): PanelLayout {
  const i = layout.order.indexOf(tab);
  const j = i + by;
  if (i < 0 || j < 0 || j >= layout.order.length) return layout;
  const order = [...layout.order];
  [order[i], order[j]] = [order[j], order[i]];
  return { ...layout, order };
}

export function readLayout(): PanelLayout {
  try {
    return parseLayout(localStorage.getItem(LAYOUT_KEY));
  } catch {
    return DEFAULT_LAYOUT; // storage blocked
  }
}

/** The tab the panel is showing: the one picked last, or the first if it is hidden now. */
export function shownTab(layout: PanelLayout, picked: PanelTab): PanelTab {
  const tabs = visibleTabs(layout);
  return tabs.includes(picked) ? picked : tabs[0];
}

/** The visible tab after `current`, or null after the last one (the minimap button then hides the panels). */
export function nextTab(layout: PanelLayout, current: PanelTab): PanelTab | null {
  const tabs = visibleTabs(layout);
  return tabs[tabs.indexOf(current) + 1] ?? null;
}

export function saveLayout(layout: PanelLayout) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // storage blocked: only for this visit
  }
}

/** The tab picked last in this browser, else villagers. */
export function readPanelTab(): PanelTab {
  try {
    const stored = localStorage.getItem(TAB_KEY);
    if (stored && (PANEL_TABS as readonly string[]).includes(stored)) return stored as PanelTab;
  } catch {
    // storage blocked: the default
  }
  return "villagers";
}

export function savePanelTab(tab: PanelTab) {
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch {
    // storage blocked: only for this visit
  }
}

function toRows(m: Map<number, object>): Map<number, PanelRow> {
  return new Map([...m].map(([n, v]) => [n, Object.fromEntries(Object.entries(v)) as PanelRow]));
}

/** The rows (by player number) and columns of a tab at game time t. */
export function panelTable(replay: Replay, tab: PanelTab, t: number, p: PanelLabels, players: Player[]): PanelTable {
  if (tab === "army") {
    return {
      rows: toRows(replay.armyAt(t)),
      columns: [
        { key: "total", label: "Σ", title: p.armyTotal },
        ...ARMY.map((k) => ({ key: k, label: p.armyShort[k], title: p.armyKinds[k] })),
      ],
    };
  }
  if (tab === "resources") {
    const stock = replay.stockAt(t);
    const rows = new Map<number, PanelRow>();
    for (const pl of players) {
      const s = stock?.get(pl.number);
      rows.set(pl.number, s ? { ...s } : { total: null, food: null, wood: null, gold: null, stone: null });
    }
    return {
      rows,
      columns: [
        { key: "total", label: "Σ", title: p.stockTitle },
        ...STOCK.map((k) => ({ key: k, label: p.stockShort[k], title: p.stockKinds[k] })),
      ],
    };
  }
  if (tab === "score") {
    return {
      rows: toRows(replay.scoresAt(t)),
      columns: SCORE.map((k) => ({ key: k, label: p.scoreShort[k], title: p.scoreTitles[k] })),
    };
  }
  if (tab === "overview") {
    const rows = new Map<number, PanelRow>();
    for (const [n, o] of replay.overviewAt(t)) {
      rows.set(n, { age: p.ages[o.age - 1] ?? String(o.age), pop: o.villagers + o.army, researches: o.researches, buildings: o.buildings, relics: o.relics, apm: o.apm });
    }
    return { rows, columns: OVERVIEW.map((k) => ({ key: k, label: p.overviewShort[k], title: p.overviewTitles[k] })) };
  }
  return {
    rows: toRows(replay.villagerJobsAt(t)),
    columns: [
      { key: "total", label: "Σ", title: p.villagersTotal },
      ...JOBS.map((j) => ({ key: j, label: p.short[j], title: p.jobs[j] })),
    ],
  };
}

/** A cell as text: thousands as "12.3k" so the column stays narrow, missing as a dash. */
export function panelCell(key: string, v: number | string | null | undefined): string {
  if (v == null) return "–";
  if (typeof v === "number" && v >= 10_000) return `${(v / 1000).toFixed(1)}k`;
  return String(v);
}
