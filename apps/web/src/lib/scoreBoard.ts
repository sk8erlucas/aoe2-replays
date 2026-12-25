import type { Player } from "@aoe2-replays/shared";

/** A line of the score over the map: a player, or a team's average after its players. */
export type ScoreLine =
  | { kind: "player"; number: number; name: string; points: number; out: boolean; newTeam: boolean }
  | { kind: "team"; team: number; points: number; newTeam: false; out: false };

type Ranked = Pick<Player, "number" | "team_id">;
type Totals = Map<number, { total: number }>;

/**
 * Players by score, teams kept together: the team with the highest average (the
 * number its line shows) first, and each team's players from most to least points.
 * Ties keep the given order. Team 1 in a replay means no team: each stands alone.
 */
export function rankPlayers<P extends Ranked>(players: P[], totals: Totals): P[] {
  const points = (p: P) => totals.get(p.number)?.total ?? 0;
  const teams = new Map<string, P[]>();
  for (const p of players) {
    const key = p.team_id > 1 ? `team-${p.team_id}` : `player-${p.number}`;
    const team = teams.get(key);
    if (team) team.push(p);
    else teams.set(key, [p]);
  }
  const average = (team: P[]) => team.reduce((sum, p) => sum + points(p), 0) / team.length;
  return [...teams.values()]
    .map((team) => ({ team: team.sort((a, b) => points(b) - points(a)), average: average(team) }))
    .sort((a, b) => b.average - a.average)
    .flatMap(({ team }) => team);
}

/** Whether the player at `i` opens a new team in a list sorted by team. */
export function startsTeam(players: Ranked[], i: number): boolean {
  return i > 0 && players[i].team_id !== players[i - 1].team_id;
}

/**
 * The lines of the score as the game lists them: players ranked by team and
 * score (rankPlayers), and under each team of two or more its average score, like
 * the game's team line. Team 1 in a replay means no team: those players stand alone.
 */
export function scoreBoard(
  given: Pick<Player, "number" | "name" | "team_id">[],
  totals: Totals,
  out: (n: number) => boolean,
): ScoreLine[] {
  const players = rankPlayers(given, totals);
  const lines: ScoreLine[] = [];
  let i = 0;
  while (i < players.length) {
    const team = players[i].team_id;
    let j = i;
    while (j < players.length && players[j].team_id === team && team > 1) j++;
    if (j === i) j = i + 1; // no team: one at a time
    const group = players.slice(i, j).flatMap((p) => {
      const row = totals.get(p.number);
      return row ? [{ p, points: row.total }] : [];
    });
    group.forEach(({ p, points }, k) => {
      lines.push({ kind: "player", number: p.number, name: p.name, points, out: out(p.number), newTeam: k === 0 && lines.length > 0 });
    });
    if (team > 1 && group.length > 1) {
      const sum = group.reduce((a, g) => a + g.points, 0);
      lines.push({ kind: "team", team, points: Math.round(sum / group.length), newTeam: false, out: false });
    }
    i = j;
  }
  return lines;
}
