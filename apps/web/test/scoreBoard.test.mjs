// The score over the map: players by team and each team's average, like the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreBoard } from "../src/lib/scoreBoard.ts";

const totals = (o) => new Map(Object.entries(o).map(([n, total]) => [Number(n), { total }]));
const none = () => false;

test("a 1v1 has no team lines", () => {
  const lines = scoreBoard(
    [{ number: 1, name: "A", team_id: 1 }, { number: 2, name: "B", team_id: 1 }],
    totals({ 1: 100, 2: 50 }),
    none,
  );
  assert.deepEqual(lines.map((l) => [l.kind, l.points, l.newTeam]), [["player", 100, false], ["player", 50, true]]);
});

test("teams of two or more get their average under their players", () => {
  const lines = scoreBoard(
    [
      { number: 1, name: "A", team_id: 2 },
      { number: 3, name: "C", team_id: 2 },
      { number: 2, name: "B", team_id: 3 },
      { number: 4, name: "D", team_id: 3 },
    ],
    totals({ 1: 100, 3: 51, 2: 10, 4: 20 }),
    (n) => n === 4,
  );
  assert.deepEqual(lines.map((l) => [l.kind, l.points]), [["player", 100], ["player", 51], ["team", 76], ["player", 10], ["player", 20], ["team", 15]]);
  assert.equal(lines[3].newTeam, true);
  assert.equal(lines[4].out, true);
  assert.equal(lines[2].team, 2);
});
