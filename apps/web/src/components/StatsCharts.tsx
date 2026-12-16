"use client";

// The charts of /stats that react to the pointer. Every value they show on
// hover is also in a table on the page.
import { useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { axisTicks, colorSteps, stepOf } from "@/lib/statsSummary";

/** `short` is the label on the axis, where there is little room. */
type ChartPoint = { label: string; short: string; values: number[] };
type TimeChartProps = {
  title: string;
  points: ChartPoint[];
  /** Names, in the same order as each point's values. Colors follow it (`--chart-1`, `--chart-2`). */
  names: string[];
  kind?: "line" | "columns";
};

const color = (i: number) => `var(--chart-${i + 1})`;
const percent = (v: number) => `${v * 100}%`;

export function TimeChart({ title, points, names, kind = "line" }: TimeChartProps) {
  const { t, locale } = useI18n();
  const [active, setActive] = useState<number | null>(null);
  if (points.length === 0) return <p className="chart-empty">{t.stats.empty}</p>;

  const last = points.length - 1;
  // Another period can have fewer points than the one being pointed at.
  const current = active === null ? null : Math.min(active, last);
  const ticks = axisTicks(Math.max(...points.flatMap((p) => p.values)));
  const top = ticks[ticks.length - 1];
  const x = (i: number) => (kind === "columns" ? (i + 0.5) / points.length : last === 0 ? 0.5 : i / last);
  const y = (v: number) => 1 - v / top;
  const format = (v: number) => v.toLocaleString(locale);
  // First, middle and last: the rest is in the tooltip.
  const labels = last === 0 ? [0] : last < 4 ? [0, last] : [0, Math.round(last / 2), last];

  function follow(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    const i = kind === "columns" ? Math.floor(share * points.length) : Math.round(share * last);
    setActive(Math.max(0, Math.min(last, i)));
  }
  function step(event: React.KeyboardEvent) {
    const move = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!move) return;
    event.preventDefault();
    setActive(Math.max(0, Math.min(last, (current ?? last) + move)));
  }

  return (
    <figure className="time-chart">
      {names.length > 1 && (
        <ul className="chart-legend">
          {names.map((name, i) => (
            <li key={name}>
              <span className="chart-key" style={{ background: color(i) }} />
              {name}
            </li>
          ))}
        </ul>
      )}
      <div className="chart-area">
        <div className="chart-ticks" aria-hidden="true">
          {ticks.map((v) => (
            <div key={v} style={{ top: percent(y(v)) }}>
              <span>{format(v)}</span>
            </div>
          ))}
        </div>
        <div
          className="chart-plot"
          role="group"
          aria-label={title}
          tabIndex={0}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((i) => i ?? last)}
          onBlur={() => setActive(null)}
          onKeyDown={step}
        >
          {kind === "columns" ? (
            <div className="chart-columns" aria-hidden="true">
              {points.map((p, i) => (
                <span key={p.label} className={i === current ? "active" : undefined}>
                  <i style={{ height: percent(p.values[0] / top) }} />
                </span>
              ))}
            </div>
          ) : (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {names.map((name, s) => (
                <polyline
                  key={name}
                  points={points.map((p, i) => `${x(i) * 100},${y(p.values[s]) * 100}`).join(" ")}
                  style={{ stroke: color(s) }}
                />
              ))}
            </svg>
          )}
          {kind === "line" && current !== null && <span className="chart-crosshair" style={{ left: percent(x(current)) }} />}
          {kind === "line" &&
            names.map((name, s) => (
              <span
                key={name}
                className="chart-dot"
                style={{ left: percent(x(current ?? last)), top: percent(y(points[current ?? last].values[s])), background: color(s) }}
              />
            ))}
          {current !== null && (
            <div className={`chart-tip${x(current) > 0.5 ? " left" : ""}`} style={{ left: percent(x(current)) }} role="status">
              <span>{points[current].label}</span>
              {names.map((name, s) => (
                <p key={name}>
                  <span className="chart-key" style={{ background: color(s) }} />
                  <strong>{format(points[current].values[s])}</strong> {name}
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="chart-dates" aria-hidden="true">
          {labels.map((i) => (
            <span
              key={i}
              className={last === 0 ? undefined : i === 0 ? "start" : i === last ? "end" : undefined}
              style={{ left: percent(last === 0 ? 0.5 : i / last) }}
            >
              {points[i].short}
            </span>
          ))}
        </div>
      </div>
      <details className="chart-table">
        <summary>{t.stats.asTable}</summary>
        <div className="table-scroll">
          <table className="stats ratings">
            <thead>
              <tr>
                <th scope="col">{t.stats.date}</th>
                {names.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.label}>
                  <th scope="row">{p.label}</th>
                  {p.values.map((v, s) => (
                    <td key={names[s]}>{format(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

const MAP = "/images/world.svg";

type Tip = { x: number; y: number; name: string; visitors: number };
type WorldMapProps = { title: string; countries: Array<{ code: string; name: string; visitors: number }> };

/** Countries painted by visitors. The shapes come from a static file (tools/worldmap), cached between visits. */
export function WorldMap({ title, countries }: WorldMapProps) {
  const { t, locale } = useI18n();
  const [tip, setTip] = useState<Tip | null>(null);
  const steps = colorSteps(Math.max(0, ...countries.map((c) => c.visitors)));

  return (
    <figure className="world-map" onPointerLeave={() => setTip(null)}>
      <div className="world-map-area">
        <svg viewBox="0 0 960 422" role="img" aria-label={title}>
          <use href={`${MAP}#land`} className="map-land" onPointerEnter={() => setTip(null)} />
          {countries.map((c) => (
            <use
              key={c.code}
              href={`${MAP}#country-${c.code}`}
              className="map-country"
              style={{ fill: `var(--map-${stepOf(c.visitors, steps) + 1})` }}
              onPointerMove={(event) => {
                const box = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
                setTip({
                  x: (event.clientX - box.left) / box.width,
                  y: (event.clientY - box.top) / box.height,
                  name: c.name,
                  visitors: c.visitors,
                });
              }}
            />
          ))}
        </svg>
        {tip && (
          <div className={`chart-tip${tip.x > 0.5 ? " left" : ""}`} style={{ left: percent(tip.x), top: percent(tip.y) }}>
            <span>{tip.name}</span>
            <p>
              <strong>{tip.visitors.toLocaleString(locale)}</strong> {t.stats.visitors}
            </p>
          </div>
        )}
      </div>
      {steps.length > 0 && (
        <ul className="map-legend">
          {steps.map((from, i) => (
            <li key={from}>
              <span style={{ background: `var(--map-${i + 1})` }} />
              {t.stats.orMore(from.toLocaleString(locale))}
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
