import { Player } from "./players.js";
import { Team } from "./team.js";
import { Match } from "./match.js";
import { PlayerEditableInfo } from "./myInterfaces.js";
import { teamAInitialPositions, teamBInitialPositions } from "../utilities/exportableFunctions.js";

export function createTeam(
  name: "TeamA" | "TeamB",
  stats: PlayerEditableInfo[],
  positions: number[][],
): Team {
  if (stats.length !== 5) throw new Error("A team needs exactly 5 players");

  const players = stats.map(
    (s, i) =>
      new Player(
        s.name,
        name,
        String(i + 1),
        s.height,
        s.weight,
        s.atleticism,
        s.perimeterDefence,
        s.insideDefence,
        s.rebounding,
        s.perimeterScoring,
        s.insideScoring,
        s.playMaking,
        positions[i][0],
        positions[i][1],
      ),
  );
  return new Team(name, players);
}

export function createMatch(
  teamAStats: PlayerEditableInfo[],
  teamBStats: PlayerEditableInfo[],
): Match {
  return new Match(
    createTeam("TeamA", teamAStats, teamAInitialPositions),
    createTeam("TeamB", teamBStats, teamBInitialPositions),
  );
}