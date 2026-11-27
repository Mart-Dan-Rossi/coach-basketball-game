import {
  createMatch,
  getInitialPlayerStatsOnCreation,
  type Match,
} from "@basket/shared";

const MAX_STEPS = 5000;
const MAX_STEPS_WITHOUT_CLOCK = 500;
const VERBOSE = !!process.env.VERBOSE;

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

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

const SEED = process.env.SEED
  ? Number(process.env.SEED)
  : Math.floor(Math.random() * 1_000_000_000);
Math.random = mulberry32(SEED);
console.log("SEED:", SEED);

type BotCommand = { label: string; run: () => void };

// Do random action and return description
function playOneStep(match: Match, recent: string[]): void {
  const active = match.getActivePlayer();
  const commands: BotCommand[] = [];

  if (!active) {
    // Selection Phase
    const side = match.teamA.teamTurn
      ? "TeamA"
      : match.teamB.teamTurn
        ? "TeamB"
        : null;
    if (!side)
      throw new Error(
        "Ther's no active player and no team has the turn to select",
      );

    const team = side === "TeamA" ? match.teamA : match.teamB;
    for (const p of team.players.filter((p) => p.playerHaveTurn)) {
      commands.push({
        label: `${side} selecciona ${p.position}`,
        run: () => match.selectPlayer(side, p.position),
      });
    }
    if (commands.length === 0)
      throw new Error(
        `${side} must select a player but no player has the turn`,
      );
  } else {
    // Actions phase
    const side = active.team;
    const team = side === "TeamA" ? match.teamA : match.teamB;

    for (const a of match.getAvailableActions()) {
      switch (a) {
        case "move":
        case "dribbling":
          for (const dx of [-1, 0, 1]) {
            for (const dy of [-1, 0, 1]) {
              if (match.canMoveBy(active, dx, dy)) {
                commands.push({
                  label: `${side}-${active.position} ${a} (${dx},${dy})`,
                  run: () => match.movePlayer(side, a, dx, dy),
                });
              }
            }
          }
          break;
        case "pass":
          for (const mate of team.players) {
            if (mate === active) continue;
            commands.push({
              label: `${side}-${active.position} pasa a ${mate.position}`,
              run: () =>
                match.passBall(side, [mate.ubicationX, mate.ubicationY]),
            });
          }
          break;
        case "stealAttempt":
          commands.push({
            label: `${side}-${active.position} attemps steal`,
            run: () => match.stealAttempt(side),
          });
          break;
        case "overwhelmingWaiting":
        case "withCaution":
        case "withoutTheBall":
        case "tripleThreat":
          commands.push({
            label: `${side}-${active.position} waits (${a})`,
            run: () => match.wait(side, a),
          });
          break;
        case "shoot":
          commands.push({
            label: `${side}-${active.position} shoots`,
            run: () => match.shoot(side),
          });
          break;
        case "endTurn":
          commands.push({
            label: `${side}-${active.position} end turn`,
            run: () => match.endTurn(side),
          });
          break;
      }
    }
  }

  // Sometimes it ends turn, mostly it does other actions
  const others = commands.filter((c) => !c.label.endsWith("end turn"));
  const chosen =
    others.length > 0 && Math.random() < 0.85 ? pick(others) : pick(commands);

  // It logs the command before executing it, in case the execution hangs or fails
  recent.push(chosen.label);
  if (recent.length > 20) recent.shift();
  if (VERBOSE) console.log(chosen.label);

  chosen.run();
}

// ---------- Match ----------
const positions = ["1", "2", "3", "4", "5"];
const match = createMatch(
  positions.map((p) => getInitialPlayerStatsOnCreation(p)),
  positions.map((p) => getInitialPlayerStatsOnCreation(p)),
);
match.start();

const recent: string[] = [];
let steps = 0;
let stepsWithoutClock = 0;
let lastClock = "";
let problem: string | null = null;

try {
  while (!match.gameOver && steps < MAX_STEPS) {
    playOneStep(match, recent);
    steps++;

    const clock = `${match.quarter}-${match.timeLeft.minutes}-${match.timeLeft.seconds}`;
    if (clock === lastClock) {
      stepsWithoutClock++;
      if (stepsWithoutClock > MAX_STEPS_WITHOUT_CLOCK) {
        problem = `Clock doesn't run since ${MAX_STEPS_WITHOUT_CLOCK} steps`;
        break;
      }
    } else {
      lastClock = clock;
      stepsWithoutClock = 0;
    }
  }
} catch (err) {
  problem = err instanceof Error ? `${err.message}\n${err.stack}` : String(err);
}

// ---------- Resume ----------
function dumpState(match: Match): void {
  console.log("\n----- MATCH STATE -----");
  console.log("match.teamTurn:", match.teamTurn);
  for (const team of [match.teamA, match.teamB]) {
    console.log(
      `\n${team.name}: teamTurn=${team.teamTurn} teamTurnLeft=${team.teamTurnLeft}`,
    );
    console.table(
      team.players.map((p) => ({
        pos: p.position,
        x: p.ubicationX,
        y: p.ubicationY,
        haveTurn: p.playerHaveTurn,
        movementLeft: p.movementLeft,
        selected: p.playerSelected,
        active: p.playerActive,
        ball: p.haveBall,
        ap: p.actionPoints,
        last: p.lastAction,
      })),
    );
  }
  console.log(
    "waitingPlayers:",
    match.waitingPlayers.map((p) => `${p.team}-${p.position}`),
  );
  console.log(
    "shotClock:",
    match.shotClock,
    "| passingFromOutbands:",
    match.passingFromOutbands,
  );
  console.log(
    `\nTablero: ${match.gameboard.length} filas x ${match.gameboard[0]?.length} columnas`,
  );
  console.log("\nLast 8 narration lines (newst first):");
  match.narration.slice(0, 8).forEach((l) => console.log("  *", l));
}

console.log("\n===== RESUME =====");
console.log("Steps:", steps);
console.log("Querter:", match.quarter, "| Time:", match.timeLeft);
console.log(
  "Score A-B:",
  match.teamA.stats.points,
  "-",
  match.teamB.stats.points,
);
console.log("Game over:", match.gameOver);
console.log("Narration inputs:", match.narration.length);

if (problem) {
  dumpState(match);
  console.log(`\nTo repeat match: SEED=${SEED} npm run play -w server`);

  console.log("\n!!! PROBLEM:", problem);
  console.log("\nLast commands (The last one is the one that fails):");
  recent.forEach((r) => console.log("  -", r));
  process.exitCode = 1;
}
