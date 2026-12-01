import {
  createMatch,
  getInitialPlayerStatsOnCreation,
  playerZoneId,
  boardXDimentions,
  boardYDimentions,
} from "@basket/shared";

const positions = ["1", "2", "3", "4", "5"];
const stats = () => positions.map((p) => getInitialPlayerStatsOnCreation(p));
const match = createMatch(stats(), stats());

const playerA = match.teamA.players[0];
const playerB = match.teamB.players[0];

let total = 0;
const differences: string[] = [];

for (let x = 1; x <= boardXDimentions; x++) {
  for (let y = 1; y <= boardYDimentions; y++) {
    // The same tile seen from the other team: mirrored on X, same Y
    playerA.ubicationX = x;
    playerA.ubicationY = y;
    playerB.ubicationX = boardXDimentions + 1 - x;
    playerB.ubicationY = y;

    const zoneA = playerZoneId(playerA, false);
    const zoneB = playerZoneId(playerB, true);
    total++;

    if (zoneA !== zoneB) {
      differences.push(
        `TeamA (${x},${y}) -> zone ${zoneA} | TeamB (${playerB.ubicationX},${y}) -> zone ${zoneB}`,
      );
    }
  }
}

console.log(`Tiles compared: ${total} | different: ${differences.length}`);
differences.slice(0, 15).forEach((d) => console.log("  ", d));
if (differences.length > 0) process.exitCode = 1;