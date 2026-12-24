// Civilization names from replays to the game's emblem files.
import assert from "node:assert/strict";
import { test } from "node:test";
import { emblemName } from "../src/lib/emblems.ts";

const known = new Set(["britons", "berber", "indians", "malay", "khmer"]);

test("civilization names find their emblem, plural or not", () => {
  assert.equal(emblemName("Britons", known), "britons");
  assert.equal(emblemName("Berbers", known), "berber");
  assert.equal(emblemName("Hindustanis", known), "indians");
  assert.equal(emblemName("Malay", known), "malay");
  assert.equal(emblemName("Nobody", known), null);
  assert.equal(emblemName(null, known), null);
});
