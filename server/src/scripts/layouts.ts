import {
  getNewTeamsPositions,
  boardXDimentions,
  boardYDimentions,
  type Coordinate,
  type Team,
} from "@basket/shared";

// Every tile of the board perimeter
const throwers: Coordinate[] = [];
for (let x = 1; x <= boardXDimentions; x++) {
  throwers.push([x, 1], [x, boardYDimentions]);
}
for (let y = 2; y < boardYDimentions; y++) {
  throwers.push([1, y], [boardXDimentions, y]);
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

for (const thrower of throwers) {
  for (const defender of ["TeamA", "TeamB"] as const) {
    for (const keepsPosition of [true, false]) {
      total++;

      const attacking =
        (keepsPosition && defender !== "TeamA") ||
        (!keepsPosition && defender === "TeamA")
          ? "TeamA"
          : "TeamB";

      // Same order of checks as getNewTeamsPositions
      const zone =
        thrower[1] === 1
          ? "top"
          : thrower[1] === boardYDimentions
            ? "bottom"
            : thrower[0] === 1
              ? "left"
              : "right";

      const prefix = `${zone} | ${attacking} attacking`;
      const example = `thrower (${thrower[0]},${thrower[1]}), defender ${defender}, keeps ${keepsPosition}`;

      try {
        const [teamA, teamB] = getNewTeamsPositions(
          keepsPosition,
          { name: defender } as unknown as Team,
          [thrower[0], thrower[1]] as Coordinate,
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

        // 3. Exactly one player on the thrower tile, and he is from the attacking team
        const onThrowerTile = all.filter(
          ({ c }) => c[0] === thrower[0] && c[1] === thrower[1],
        );
        if (onThrowerTile.length !== 1) {
          report(
            `${prefix} | ${onThrowerTile.length} players on the thrower tile`,
            example,
          );
        } else if (onThrowerTile[0].team !== attacking) {
          report(`${prefix} | thrower is not from the attacking team`, example);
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