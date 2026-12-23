import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  createMatch,
  executeCommand,
  getInitialPlayerStatsOnCreation,
} from "@basket/shared";
import { randomMessage } from "./botPlayer.js";

// The expected results are committed: a change in them is a change in the
// behavior of the game, and it shows up in the review
const BASELINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../regression/baseline.json",
);

const BLOCK = 500; // narration lines per block hash
const MAX_STEPS = 200_000;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sha = (text: string, length = 16): string =>
  createHash("sha256").update(text).digest("hex").slice(0, length);

type Fingerprint = {
  steps: number;
  quarter: number;
  score: string;
  teamStats: { TeamA: unknown; TeamB: unknown };
  playerStatsHash: string;
  commandsHash: string;
  narrationLines: number;
  // One short hash per block of narration lines, oldest first
  narrationBlocks: string[];
};

function playMatch(seed: number): { fingerprint: Fingerprint; narration: string[] } {
  Math.random = mulberry32(seed);

  const generic = () =>
    ["1", "2", "3", "4", "5"].map((position) =>
      getInitialPlayerStatsOnCreation(position),
    );
  const match = createMatch(generic(), generic());
  match.start();

  const commands = createHash("sha256");
  let steps = 0;

  while (!match.gameOver) {
    if (steps >= MAX_STEPS) {
      throw new Error(`seed ${seed}: the match did not finish in ${MAX_STEPS} steps`);
    }

    const side = match.getPendingTeam();
    if (!side) throw new Error(`seed ${seed}: nobody has to act at step ${steps}`);

    // The same door the network uses
    const message = randomMessage(match, side);
    commands.update(`${side} ${JSON.stringify(message)}\n`);
    executeCommand(match, side, message);
    steps++;
  }

  const chronological = [...match.narration].reverse();
  const narrationBlocks: string[] = [];
  for (let i = 0; i < chronological.length; i += BLOCK) {
    narrationBlocks.push(sha(chronological.slice(i, i + BLOCK).join("\n"), 12));
  }

  const players = [...match.teamA.players, ...match.teamB.players];
  return {
    narration: chronological,
    fingerprint: {
      steps,
      quarter: match.quarter,
      score: `${match.teamA.stats.points}-${match.teamB.stats.points}`,
      teamStats: { TeamA: { ...match.teamA.stats }, TeamB: { ...match.teamB.stats } },
      playerStatsHash: sha(JSON.stringify(players.map((p) => p.stats))),
      commandsHash: commands.digest("hex").slice(0, 16),
      narrationLines: chronological.length,
      narrationBlocks,
    },
  };
}

function compare(expected: Fingerprint, actual: Fingerprint): string[] {
  const differences: string[] = [];

  for (const key of [
    "steps",
    "quarter",
    "score",
    "narrationLines",
    "playerStatsHash",
    "commandsHash",
  ] as const) {
    if (expected[key] !== actual[key]) {
      differences.push(`${key}: expected ${expected[key]}, got ${actual[key]}`);
    }
  }
  if (!isDeepStrictEqual(expected.teamStats, actual.teamStats)) {
    differences.push("the statistics of the teams differ");
  }

  const blocks = Math.max(expected.narrationBlocks.length, actual.narrationBlocks.length);
  for (let i = 0; i < blocks; i++) {
    if (expected.narrationBlocks[i] !== actual.narrationBlocks[i]) {
      differences.push(
        `the narration first differs in lines ${i * BLOCK + 1}-${(i + 1) * BLOCK} (counting from the start of the match)`,
      );
      break;
    }
  }
  return differences;
}

// ---------- Run ----------
const seeds = (process.env.SEEDS ?? "1,2,3").split(",").map((s) => Number(s.trim()));
if (seeds.some((s) => !Number.isInteger(s) || s < 0)) {
  throw new Error("SEEDS must be a list of whole numbers, like 1,2,3");
}

const update = process.env.UPDATE === "1";
if (update && process.env.CI) {
  // A change in the game has to be accepted by a person, never by the robot
  console.log("REFUSED: the expected results can't be updated in CI");
  process.exit(1);
}

const baseline: Record<string, Fingerprint> = fs.existsSync(BASELINE)
  ? JSON.parse(fs.readFileSync(BASELINE, "utf8"))
  : {};

let total = 0;
let problems = 0;
function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (!condition) problems++;
  console.log(`${condition ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
}

for (const seed of seeds) {
  const started = Date.now();
  const { fingerprint, narration } = playMatch(seed);
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    `seed ${seed}: ${fingerprint.steps} steps, ${fingerprint.score}, ${fingerprint.narrationLines} narration lines (${seconds} s)`,
  );

  // To see WHAT changed: DUMP=1 on the old and the new version, and diff the files
  if (process.env.DUMP === "1") {
    fs.writeFileSync(`regression_seed${seed}.txt`, narration.join("\n") + "\n");
  }

  if (update) {
    baseline[String(seed)] = fingerprint;
    console.log(`UPDATED the expected result of seed ${seed}`);
    continue;
  }

  const expected = baseline[String(seed)];
  if (!expected) {
    check(`seed ${seed} has an expected result`, false, "create it with UPDATE=1");
    continue;
  }
  const differences = compare(expected, fingerprint);
  check(
    `seed ${seed} plays exactly as expected`,
    differences.length === 0,
    differences.join(" | "),
  );
}

if (update) {
  const sorted = Object.fromEntries(
    Object.entries(baseline).sort(([a], [b]) => Number(a) - Number(b)),
  );
  fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
  fs.writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`\nREGRESSION: expected results written to ${path.relative(process.cwd(), BASELINE)}`);
} else {
  console.log(`\nREGRESSION: ${total} checks, ${problems} problems`);
  process.exitCode = problems > 0 ? 1 : 0;
}