import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays, axisTicks, colorSteps, countries, cumulative, deviceOf, isBot, parseRange, rangeStart, sectionOf, series, stepOf,
} from "../src/lib/statsSummary.ts";

test("an address only says its section, and embedded pages aren't counted", () => {
  for (const [path, section] of [
    ["/", "home"], ["/m/516586396-arabia-1v1", "match"], ["/r/abc", "replay"], ["/p/123", "player"], ["/login", "account"],
    ["/nothing/here", "other"], ["/constructor", "other"], ["/__proto__", "other"], ["/embed/m/1", null],
  ]) assert.equal(sectionOf(path), section, path);
});

test("robots are not visitors", () => {
  const phone = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36";
  const pc = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36";
  assert.deepEqual([phone, pc].map(isBot), [false, false]);
  assert.deepEqual([phone, pc].map(deviceOf), ["mobile", "desktop"]);
  for (const ua of [null, "", "Mozilla/5.0 (compatible; Googlebot/2.1)", "Mozilla/5.0 HeadlessChrome/143.0", "curl/8"]) assert.equal(isBot(ua), true, String(ua));
});

test("countries with few visitors are never named, and neither is an unknown one", () => {
  const entries = [
    { key: "IS", count: 4, peak: 4 }, { key: "AR", count: 30, peak: 6 }, { key: "", count: 9, peak: 9 }, { key: "ES", count: 5, peak: 3 },
    { key: "<b>", count: 50, peak: 50 }, { key: "NZ", count: 20, peak: 2 }, // the same one or two people, day after day
  ];
  assert.deepEqual(countries(entries), { shown: [{ key: "AR", count: 30 }, { key: "ES", count: 5 }], other: 83 });
  assert.deepEqual(countries([]), { shown: [], other: 0 });
});

test("a series starts with its first data, fills the days without any and ignores other metrics", () => {
  const rows = [
    { day: "2026-12-14", metric: "views", count: 7 }, { day: "2026-12-16", metric: "views", count: 2 },
    { day: "2026-12-16", metric: "visitors", count: 1 }, { day: "2026-12-10", metric: "uploads", count: 3 },
  ];
  assert.deepEqual(series(rows, ["visitors", "views"], "2026-11-17", "2026-12-16"), [
    { day: "2026-12-14", values: [0, 7] }, { day: "2026-12-15", values: [0, 0] }, { day: "2026-12-16", values: [1, 2] },
  ]);
  assert.deepEqual(series(rows, ["downloads"], "2026-11-17", "2026-12-16"), []);
});

test("a long series goes by week, from Monday, and keeps the total", () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({ day: addDays("2026-12-16", -i), metric: "views", count: 1 }));
  const points = series(rows, ["views"], rangeStart("2026-12-16", 365), "2026-12-16");
  assert.ok(points.every((p) => new Date(p.day).getUTCDay() === 1));
  assert.equal(points.at(-1).day, "2026-12-14");
  assert.equal(points.reduce((sum, p) => sum + p.values[0], 0), 200);
});

test("the running total includes what came before its first week", () => {
  const rows = [{ day: "2026-12-15", count: 1 }, { day: "2026-01-01", count: 10 }, { day: "2026-12-09", count: 2 }];
  assert.deepEqual(cumulative(rows, "2026-12-16", 3), [
    { day: "2026-11-30", values: [10] }, { day: "2026-12-07", values: [12] }, { day: "2026-12-14", values: [13] },
  ]);
  assert.deepEqual(cumulative([], "2026-12-16", 3), []);
});

test("color steps are round, at most five, and every shown country has one", () => {
  assert.deepEqual(colorSteps(0), []);
  assert.deepEqual(colorSteps(7), [5]);
  assert.deepEqual(colorSteps(60), [5, 10, 20, 50]);
  for (const max of [5, 99, 100, 12_345, 2_000_000]) {
    const steps = colorSteps(max);
    assert.ok(steps.length <= 5 && new Set(steps).size === steps.length && steps[0] === 5);
    assert.equal(stepOf(5, steps), 0);
    assert.equal(stepOf(max, steps), steps.length - 1);
  }
});

test("the axis reaches the biggest value with whole numbers", () => {
  for (const max of [0, 1, 2, 3, 7, 10, 11, 99, 101, 4999]) {
    const ticks = axisTicks(max);
    assert.ok(ticks.at(-1) >= max && ticks.every(Number.isInteger), `${max}: ${ticks}`);
  }
});

test("only the offered periods", () => {
  assert.deepEqual(["7", "365", "8", undefined, ["7"], "1e9"].map(parseRange), [7, 365, 30, 30, 30, 30]);
});
