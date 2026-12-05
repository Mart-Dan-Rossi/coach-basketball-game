import {
  getNewTeamsPositions,
  boardXDimentions,
  boardYDimentions,
  type Coordinate,
  type Team,
} from "@basket/shared";

// Every tile of the board perimeter
const atackers: Coordinate[] = [];
for (let x = 1; x <= boardXDimentions; x++) {
  atackers.push([x, 1], [x, boardYDimentions]);
}
for (let y = 2; y < boardYDimentions; y++) {
  atackers.push([1, y], [boardXDimentions, y]);
}

type Group = { count: number; examples: string[] };
const groups = new Map<string, Group>();

function report(key: string, example: string): void {
  const group = groups.get(key) ?? { count: 0, examples: [] };
  group.count++;
  if (group.examples.length < 2) group.examples.push(example);
  groups.set(key, group);
}

let total = 0;

for (const atacker of atackers) {
  for (const defenderTeam of ["TeamA", "TeamB"] as const) {
    for (const keepsPosition of [true, false]) {
      total++;

      const attacking =
        (keepsPosition && defenderTeam !== "TeamA") ||
        (!keepsPosition && defenderTeam === "TeamA")
          ? "TeamA"
          : "TeamB";

      // Same order of checks as getNewTeamsPositions
      const zone =
        atacker[1] === 1
          ? "top"
          : atacker[1] === boardYDimentions
            ? "bottom"
            : atacker[0] === 1
              ? "left"
              : "right";

      const prefix = `${zone} | ${attacking} attacking`;
      const example = `atacker (${atacker[0]},${atacker[1]}), defender ${defenderTeam}, keeps ${keepsPosition}`;

      try {
        const [teamA, teamB] = getNewTeamsPositions(
          keepsPosition,
          { name: defenderTeam } as unknown as Team,
          [atacker[0], atacker[1]] as Coordinate,
        );

        const all = [
          ...teamA.map((c) => ({ team: "TeamA", c })),
          ...teamB.map((c) => ({ team: "TeamB", c })),
        ];

        if (teamA.length !== 5 || teamB.length !== 5) {
          report(`${prefix} | a team does not have 5 positions`, example);
          continue;
        }

        // 1. Every position must be inside the board
        const offBoard = all.filter(
          ({ c }) =>
            c[0] < 1 || c[0] > boardXDimentions || c[1] < 1 || c[1] > boardYDimentions,
        );
        if (offBoard.length > 0) {
          const first = offBoard[0];
          report(
            `${prefix} | off the board`,
            `${example} -> ${first.team} at (${first.c[0]},${first.c[1]})`,
          );
        }

        // 2. No two players on the same tile
        const seen = new Set<string>();
        const repeated = new Set<string>();
        for (const { c } of all) {
          const key = `${c[0]},${c[1]}`;
          if (seen.has(key)) repeated.add(key);
          seen.add(key);
        }
        if (repeated.size > 0) {
          report(
            `${prefix} | two players on the same tile`,
            `${example} -> tile (${[...repeated][0]})`,
          );
        }

        // 3. Exactly one player on the passer tile, and he is from the attacking team
        const onpasserTile = all.filter(
          ({ c }) => c[0] === atacker[0] && c[1] === atacker[1],
        );
        if (onpasserTile.length !== 1) {
          report(
            `${prefix} | ${onpasserTile.length} players on the passer tile`,
            example,
          );
        } else if (onpasserTile[0].team !== attacking) {
          report(`${prefix} | passer is not from the attacking team`, example);
        }
      } catch (err) {
        report(
          `${prefix} | throws: ${err instanceof Error ? err.message : String(err)}`,
          example,
        );
      }
    }
  }
}

console.log(`Cases checked: ${total}`);
if (groups.size === 0) {
  console.log("ALL OK");
} else {
  console.log(`Problems found in ${groups.size} groups:\n`);
  for (const [key, g] of [...groups.entries()].sort()) {
    console.log(`- ${key}  (${g.count} cases)`);
    g.examples.forEach((e) => console.log(`     e.g. ${e}`));
  }
  process.exitCode = 1;
}