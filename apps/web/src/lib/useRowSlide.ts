import { useLayoutEffect, useRef, type RefObject } from "react";

const SLIDE_MS = 350;

/**
 * Rows that change places slide to the new one instead of jumping. `box` holds
 * them, each with its `data-row`; `rows` is what they come from: a new value
 * is when they may have moved. Each slide adds to the ones still going, so
 * changes in quick succession (fast speeds) stay smooth.
 */
export function useRowSlide(box: RefObject<HTMLElement | null>, rows: unknown) {
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const now = new Map<string, number>();
    for (const row of el.querySelectorAll<HTMLElement>("[data-row]")) {
      const key = row.dataset.row ?? "";
      const top = row.offsetTop - el.offsetTop; // where it belongs, whatever slide is going
      now.set(key, top);
      const before = tops.current.get(key);
      if (still || before === undefined || before === top) continue;
      row.animate([{ transform: `translateY(${before - top}px)` }, { transform: "translateY(0)" }], {
        duration: SLIDE_MS,
        easing: "ease-out",
        composite: "add",
      });
    }
    tops.current = now;
  }, [box, rows]);
}
