import type { Game } from "@aoe2-replays/shared";

const RANDOM_MAP = 3;
const TEAM_RANDOM_MAP = 4;

/**
 * A player's rating as the replay has it: 1v1 or team, by how many play. It is the
 * one from before the match, the same aoe2companion gives (checked with the 70
 * players of 10 matches). Null in older replays and for the unranked.
 */
export function replayRating(players: Game["players"], number: number): number | null {
  const board = players.length === 2 ? RANDOM_MAP : TEAM_RANDOM_MAP;
  const ratings = players.find((p) => p.number === number)?.ratings;
  return ratings?.find((r) => r.leaderboard_id === board)?.rating ?? null;
}
