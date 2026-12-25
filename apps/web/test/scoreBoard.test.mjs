// The score over the map: players by team and each team's average, like the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rankPlayers, scoreBoard, startsTeam } from "../src/lib/scoreBoard.ts";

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
  assert.deepEqual(lines.map((l) => [l.kind, l.points]), [["player", 100], ["player", 51], ["team", 76], ["player", 20], ["player", 10], ["team", 15]]);
  assert.equal(lines[3].newTeam, true);
  assert.equal(lines[3].out, true);
  assert.equal(lines[2].team, 2);
});

test("the leading team goes first and each team's players by score, as they stand now", () => {
  const players = [
    { number: 1, name: "A", team_id: 2 },
    { number: 3, name: "C", team_id: 2 },
    { number: 2, name: "B", team_id: 3 },
    { number: 4, name: "D", team_id: 3 },
  ];
  const order = (o) => rankPlayers(players, totals(o)).map((p) => p.number);
  assert.deepEqual(order({ 1: 100, 3: 100, 2: 100, 4: 100 }), [1, 3, 2, 4]); // ties: as given
  assert.deepEqual(order({ 1: 100, 3: 150, 2: 10, 4: 20 }), [3, 1, 4, 2]);
  // The best player alone does not put their team first.
  assert.deepEqual(order({ 1: 300, 3: 10, 2: 200, 4: 210 }), [4, 2, 1, 3]);
  const ranked = rankPlayers(players, totals({ 1: 300, 3: 10, 2: 200, 4: 210 }));
  assert.deepEqual(ranked.map((_, i) => startsTeam(ranked, i)), [false, false, true, false]);
  assert.deepEqual(players.map((p) => p.number), [1, 3, 2, 4]); // the given list is left alone
});

test("without teams everyone is ranked on their own", () => {
  const players = [1, 2, 3].map((number) => ({ number, name: String(number), team_id: 1 }));
  assert.deepEqual(rankPlayers(players, totals({ 1: 10, 2: 30, 3: 20 })).map((p) => p.number), [2, 3, 1]);
});
