import {
  createMatch,
  getInitialPlayerStatsOnCreation,
  getReboundLandingTile,
  teamARimUbication,
  teamBRimUbication,
} from "@basket/shared";

const positions = ["1", "2", "3", "4", "5"];
const stats = () => positions.map((p) => getInitialPlayerStatsOnCreation(p));
const match = createMatch(stats(), stats());

const SAMPLES = 20000;
const shooters = [
  { team: "TeamA", x: 24, y: 4 },
  { team: "TeamA", x: 20, y: 8 },
  { team: "TeamA", x: 16, y: 13 },
  { team: "TeamA", x: 26, y: 8 },
  { team: "TeamB", x: 5, y: 12 },
  { team: "TeamB", x: 9, y: 8 },
] as const;

for (const s of shooters) {
  const player = (s.team === "TeamA" ? match.teamA : match.teamB).players[0];
  player.ubicationX = s.x;
  player.ubicationY = s.y;

  const rim = s.team === "TeamA" ? teamBRimUbication : teamARimUbication;
  const maxDistance = Math.hypot(s.x - rim[0], s.y - rim[1]);

  let farther = 0;
  let near = 0;
  let opposite = 0;
  let same = 0;
  let offBoard = 0;

  for (let i = 0; i < SAMPLES; i++) {
    const [lx, ly] = getReboundLandingTile(player);
    const d = Math.hypot(lx - rim[0], ly - rim[1]);

    // +1 because the landing tile is rounded to whole tiles
    if (d > maxDistance + 1) farther++;
    if (d <= maxDistance / 2) near++;
    if (lx < 1 || lx > 28 || ly < 1 || ly > 15) offBoard++;
    if (ly !== rim[1]) {
      if (Math.sign(ly - rim[1]) === Math.sign(s.y - rim[1])) same++;
      else opposite++;
    }
  }

  const pct = (n: number, total = SAMPLES) => `${((100 * n) / total).toFixed(1)}%`;
  console.log(
    `${s.team} shoots from (${s.x},${s.y}), distance ${maxDistance.toFixed(1)}: ` +
      `farther than the shot ${pct(farther)} | within half the distance ${pct(near)} | ` +
      (s.y === rim[1]
        ? "side: n/a (middle row)"
        : `opposite side ${pct(opposite, opposite + same)}`) +
      ` | off the board ${pct(offBoard)}`,
  );
}