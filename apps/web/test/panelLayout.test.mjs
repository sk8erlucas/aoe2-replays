// The players panel's tabs: which ones show and in what order, as stored in the browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_LAYOUT, PANEL_TABS, moveTab, nextTab, parseLayout, toggleTab, visibleTabs } from "../src/lib/panelTable.ts";

test("nothing stored, or something damaged, is the default", () => {
  for (const stored of [null, "", "{", "3", "[]", '"x"', '{"order":5,"hidden":"army","compact":"yes"}']) {
    assert.deepEqual(parseLayout(stored), DEFAULT_LAYOUT, String(stored));
  }
});

test("a stored layout survives tabs that come and go", () => {
  const layout = parseLayout('{"order":["score","gone","army","score"],"hidden":["villagers","gone"],"compact":true}');
  assert.deepEqual(layout.order, ["score", "army", "villagers", "resources", "overview"]);
  assert.deepEqual(visibleTabs(layout), ["score", "army", "resources", "overview"]);
  assert.equal(layout.compact, true);
  assert.deepEqual(parseLayout(JSON.stringify(layout)), layout);
});

test("one tab always shows", () => {
  assert.deepEqual(visibleTabs(parseLayout(JSON.stringify({ hidden: PANEL_TABS }))), [...PANEL_TABS]);
  let layout = DEFAULT_LAYOUT;
  for (const tab of PANEL_TABS) layout = toggleTab(layout, tab);
  assert.deepEqual(visibleTabs(layout), ["score"]);
  assert.deepEqual(visibleTabs(toggleTab(layout, "army")), ["army", "score"]);
});

test("tabs move one place and stop at the ends", () => {
  assert.deepEqual(moveTab(DEFAULT_LAYOUT, "army", -1).order.slice(0, 2), ["army", "villagers"]);
  assert.equal(moveTab(DEFAULT_LAYOUT, "villagers", -1), DEFAULT_LAYOUT);
  assert.equal(moveTab(DEFAULT_LAYOUT, "score", 1), DEFAULT_LAYOUT);
});

test("the minimap button steps through the visible tabs and then hides them", () => {
  const layout = toggleTab(DEFAULT_LAYOUT, "army");
  assert.equal(nextTab(layout, "villagers"), "resources");
  assert.equal(nextTab(layout, "score"), null);
  assert.equal(nextTab(DEFAULT_LAYOUT, PANEL_TABS[0]), PANEL_TABS[1]);
});
