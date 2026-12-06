// Readable match addresses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { matchIdOf, matchPath, withQuery } from "../src/lib/matchSlug.ts";

const teams = (...sizes) => sizes.flatMap((n, i) => Array.from({ length: n }, () => ({ team_id: i + 1 })));

test("the number identifies the match, whatever comes after it", () => {
  assert.equal(matchIdOf("516586396"), "516586396");
  assert.equal(matchIdOf("516586396-black-forest-4v4"), "516586396");
  assert.equal(matchIdOf("516586396-"), "516586396");
  for (const bad of ["", "abc", "-1", "12a", "1234567890123", "12/../x"]) assert.equal(matchIdOf(bad), null, bad);
});

test("map and team sizes in the path", () => {
  assert.equal(matchPath("1", "Black Forest", teams(4, 4)), "/m/1-black-forest-4v4");
  assert.equal(matchPath("1", "Arabia", teams(1, 1)), "/m/1-arabia-1v1");
  assert.equal(matchPath("1", "Arabia", teams(1, 3)), "/m/1-arabia-3v1");
  assert.equal(matchPath("1", "Arabia", teams(1, 1, 1, 1)), "/m/1-arabia-ffa");
  assert.equal(matchPath("1", "Bahía d'Été / v2!", null), "/m/1-bahia-dete-v2");
});

test("without a usable map name or teams, only what there is", () => {
  assert.equal(matchPath("1", null, []), "/m/1");
  assert.equal(matchPath("1", "黑森林", teams(1, 1)), "/m/1-1v1");
});

test("a canonical path leads back to the same match, also when the name is cut", () => {
  for (const name of ["Black Forest", "x".repeat(39) + " y z", "--", "../..", "?a=b#c"]) {
    const path = matchPath("42", name, teams(2, 2));
    assert.match(path, /^\/m\/42(-[a-z0-9]+)*$/);
    assert.equal(matchIdOf(path.slice(3)), "42");
  }
});

test("redirects keep the moment and the player", () => {
  assert.equal(withQuery("/m/1", {}), "/m/1");
  assert.equal(withQuery("/m/1", { t: "60", p: "5", x: undefined }), "/m/1?t=60&p=5");
  assert.equal(withQuery("/m/1", { a: ["1&2", "3"] }), "/m/1?a=1%262&a=3");
});
