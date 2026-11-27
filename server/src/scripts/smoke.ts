import { createMatch, getInitialPlayerStatsOnCreation } from "@basket/shared";

const positions = ["1", "2", "3", "4", "5"];

const match = createMatch(
  positions.map((p) => getInitialPlayerStatsOnCreation(p)),
  positions.map((p) => getInitialPlayerStatsOnCreation(p)),
);

match.start();

console.log("Narration (Newest first):");
console.log(match.narration.slice(0, 6));
console.log("Quarter:", match.quarter, "| Time:", match.timeLeft);
console.log("Turn of:", match.teamTurn);
console.log(
  "Players on gameboard:",
  match.gameboard.flat().filter((n) => n !== 0).length,
);
