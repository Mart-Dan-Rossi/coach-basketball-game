import * as shared from "@basket/shared";

const { createMatch, getInitialPlayerStatsOnCreation, playerZoneId, boardXDimentions } =
  shared;

const positions = ["1", "2", "3", "4", "5"];
const stats = () => positions.map((p) => getInitialPlayerStatsOnCreation(p));
const match = createMatch(stats(), stats());

// Zone names, if `ranges` is exported from shared
const ranges = (shared as unknown as Record<string, unknown>).ranges as
  | Record<string, { id: number }>
  | undefined;

function zoneName(id: number): string {
  const found = ranges && Object.entries(ranges).find(([, r]) => r.id === id);
  return found ? `${id} ${found[0]}` : String(id);
}

for (const team of [match.teamA, match.teamB]) {
  const player = team.players[0];
  const zones: string[] = [];

  for (let x = 1; x <= boardXDimentions; x++) {
    player.ubicationX = x;
    player.ubicationY = 8;
    zones.push(zoneName(playerZoneId(player, team.name === "TeamA")));
  }

  console.log(`\n${team.name} on row y=8:`);
  let start = 0;
  for (let i = 1; i <= zones.length; i++) {
    if (i === zones.length || zones[i] !== zones[start]) {
      console.log(`  x=${start + 1}..${i}: ${zones[start]}`);
      start = i;
    }
  }
}