"use client";

import type { Building, Hit, Mine, Replay, Unit } from "@aoe2-replays/viewer";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";

const ICON_PX = 56; // shown size of the unit icon
const STAT_PX = 18; // shown size of a stat icon
// Cells of stats.webp (tools/sprites/ui.py).
const STAT = { hp: 0, attack: 1, pierceAttack: 2, meleeArmor: 3, pierceArmor: 4, range: 5, speed: 6, garrison: 7, food: 8, wood: 9, gold: 10, stone: 11 } as const;
// The replay's mines carry no type: the game's gold and stone mines.
const MINE_TYPE = { gold: 66, stone: 102 } as const;

// The game's unit and building icons (tools/sprites/uniticons.py): one atlas, fetched with the first selection.
type UnitIcons = { size: number; cols: number; icons: Record<string, number> };
let iconsPromise: Promise<UnitIcons | null> | null = null;
function loadIcons(): Promise<UnitIcons | null> {
  iconsPromise ??= fetch("/sprites/unit-icons.json")
    .then((r) => (r.ok ? (r.json() as Promise<UnitIcons>) : null))
    .catch(() => null);
  return iconsPromise;
}

function UnitIcon({ typeId }: { typeId: number | null }) {
  const [icons, setIcons] = useState<UnitIcons | null>(null);
  useEffect(() => {
    let live = true;
    loadIcons().then((i) => live && setIcons(i));
    return () => {
      live = false;
    };
  }, []);
  const cell = typeId == null ? undefined : icons?.icons[typeId];
  if (!icons || cell == null) return <span className="sel-icon empty" aria-hidden="true" />;
  return (
    <span
      className="sel-icon"
      aria-hidden="true"
      style={{
        backgroundSize: `${icons.cols * ICON_PX}px auto`,
        backgroundPosition: `-${(cell % icons.cols) * ICON_PX}px -${Math.floor(cell / icons.cols) * ICON_PX}px`,
      }}
    />
  );
}

function Stat({ icon, label, children }: { icon: keyof typeof STAT; label: string; children: React.ReactNode }) {
  return (
    <li title={label}>
      <span className="sel-stat" style={{ backgroundPositionX: -STAT[icon] * STAT_PX }} aria-hidden="true" />
      <span className="sr-only">{label}: </span>
      {children}
    </li>
  );
}

export type Selection = Unit | Building | Mine;

/**
 * The game's selection panel, in the middle of the parchment under the map: the
 * clicked unit, building or mine at the clock's time, with its icon, owner, hit
 * points and numbers (with its owner's researches; estimated, like the fights),
 * what it is doing, its construction or what is inside. `hit` is the selection
 * as the map has it now (Renderer#selectedAt), null when it isn't there.
 */
export function SelectionPanel({
  replay,
  t,
  selection,
  hit,
  knows,
  name,
  color,
  onClose,
  onCenter,
}: {
  replay: Replay;
  t: number;
  selection: Selection;
  hit: Hit | null;
  /** Whether the viewer may see inside it (with the fog of another player, not). */
  knows: boolean;
  name: (player: number | null) => string;
  color: (player: number | null) => string | undefined;
  onClose: () => void;
  /** Moves the camera to it (a click on the portrait, as in the game). */
  onCenter: () => void;
}) {
  const { t: tr } = useI18n();
  const s = tr.viewer.selection;
  const mine = "depletedAt" in selection ? selection : null;
  const unit = hit?.kind === "unit" ? hit.unit : null;
  const building = hit?.kind === "building" ? hit.building : null;
  const obj = mine ? null : (selection as Unit | Building);
  const typeId = mine ? MINE_TYPE[mine.category] : hit?.kind === "unit" ? hit.typeId : obj && "typeAt" in obj ? obj.typeAt(t) : (obj?.typeId ?? null);
  const title = mine ? tr.viewer.mine[mine.category] : typeId != null ? replay.objectName(typeId) : tr.viewer.unit;
  const stats = obj && hit ? replay.statsAt(obj, t) : null;
  const health = hit && hit.kind !== "mine" ? hit.health : null;
  const hp = stats && health != null ? Math.max(1, Math.round(stats.hp * health)) : null;

  let note: string | null = null;
  if (!hit) note = s.gone;
  else if (mine) note = null;
  else if (building && hit.kind === "building") {
    if (hit.planned) note = tr.viewer.planned;
    else if (hit.progress < 1) note = tr.viewer.built(Math.round(hit.progress * 100));
  } else if (unit && hit.kind === "unit") {
    const kind = unit.activityAt(t);
    note = kind && kind in s.activities ? s.activities[kind as keyof typeof s.activities] : hit.moving ? s.walking : s.idle;
  }
  const inside = knows && hit && obj ? replay.insideOf(obj, t) : 0;
  const relics = knows && building ? replay.relicsIn(building, t) : 0;

  return (
    <section className={`selection-panel${hit ? "" : " gone"}`} aria-label={s.label} title={stats ? s.estimated : undefined}>
      <div className="sel-portrait">
        <button type="button" className="sel-go" onClick={onCenter} disabled={!hit} aria-label={s.center} title={s.center}>
          <UnitIcon typeId={typeId} />
        </button>
        {hp != null && stats && (
          <span className="sel-hp" title={s.hp}>
            <span className="sel-hp-bar" aria-hidden="true">
              <span style={{ width: `${Math.round((health ?? 1) * 100)}%` }} />
            </span>
            <span className="sr-only">{s.hp}: </span>
            {hp}/{stats.hp}
          </span>
        )}
      </div>
      <div className="sel-body">
        <div className="sel-title">
          <strong>{title}</strong>
          <button type="button" className="sel-close" onClick={onClose} aria-label={s.close} title={s.close}>
            ×
          </button>
        </div>
        {obj && (
          <span className="sel-owner">
            {color(obj.player) && <span className="swatch" style={{ background: color(obj.player) }} aria-hidden="true" />}
            {name(obj.player)}
          </span>
        )}
        <ul className="sel-stats">
          {stats && stats.attack > 0 && (
            <Stat icon={stats.pierce ? "pierceAttack" : "attack"} label={stats.pierce ? s.pierceAttack : s.attack}>
              {stats.attack}
            </Stat>
          )}
          {stats && (
            <Stat icon="meleeArmor" label={s.meleeArmor}>
              {stats.meleeArmor}
            </Stat>
          )}
          {stats && (
            <Stat icon="pierceArmor" label={s.pierceArmor}>
              {stats.pierceArmor}
            </Stat>
          )}
          {stats && stats.range > 0 && (
            <Stat icon="range" label={s.range}>
              {stats.range}
            </Stat>
          )}
          {stats?.speed != null && stats.speed > 0 && (
            <Stat icon="speed" label={s.speed}>
              {stats.speed}
            </Stat>
          )}
          {inside > 0 && (
            <Stat icon="garrison" label={s.garrison}>
              {inside}
            </Stat>
          )}
          {mine && hit && (
            <Stat icon={mine.category} label={s.left}>
              {Math.max(1, Math.round(replay.resourceLeftAt(mine, t)))}
            </Stat>
          )}
        </ul>
        {(note || relics > 0) && (
          <p className="sel-note">
            {note}
            {note && relics > 0 && " · "}
            {relics > 0 && tr.viewer.relics(relics)}
          </p>
        )}
      </div>
    </section>
  );
}
