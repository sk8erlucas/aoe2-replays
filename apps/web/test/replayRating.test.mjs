import assert from "node:assert/strict";
import { test } from "node:test";

import { replayRating } from "../src/lib/replayRating.ts";

const player = (number, ratings) => ({ number, ratings });
const both = [{ leaderboard_id: 3, rating: 985, rank: null }, { leaderboard_id: 4, rating: 1031, rank: 36510 }];

test("a replay's rating: the 1v1 one for two players, the team one for more", () => {
  assert.equal(replayRating([player(1, both), player(2, both)], 1), 985);
  assert.equal(replayRating([1, 2, 3, 4].map((n) => player(n, both)), 4), 1031);
});

test("no rating: older replays, players without games in that ladder", () => {
  assert.equal(replayRating([player(1), player(2, [both[1]])], 1), null);
  assert.equal(replayRating([player(1), player(2, [both[1]])], 2), null);
});
