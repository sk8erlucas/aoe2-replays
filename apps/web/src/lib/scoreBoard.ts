import type { Player } from "@aoe2-replays/shared";

/** A line of the score over the map: a player, or a team's average after its players. */
export type ScoreLine =
  | { kind: "player"; number: number; name: string; points: number; out: boolean; newTeam: boolean }
  | { kind: "team"; team: number; points: number; newTeam: false; out: false };

/**
 * The lines of the score as the game lists them: players by team (as given,
 * already sorted), and under each team of two or more its average score, like
 * the game's team line. Team 1 in a replay means no team: those players stand alone.
 */
export function scoreBoard(
  players: Pick<Player, "number" | "name" | "team_id">[],
  totals: Map<number, { total: number }>,
  out: (n: number) => boolean,
): ScoreLine[] {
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
