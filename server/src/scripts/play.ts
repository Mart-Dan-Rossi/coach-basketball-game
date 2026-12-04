import {
  boardXDimentions,
  createMatch,
  getInitialPlayerStatsOnCreation,
  playerZoneId,
  Team,
  teamARimUbication,
  teamBRimUbication,
  Match,
  Player,
  executeCommand,
} from "@basket/shared";

import { createViewChecker } from "./viewChecks.js";

const NETWORK = !!process.env.NETWORK;

const MAX_STEPS = Number(process.env.MAX_STEPS ?? 5000);
const MAX_STEPS_WITHOUT_CLOCK = 500;

const VERBOSE = !!process.env.VERBOSE;
const ROUNDTRIP = !!process.env.ROUNDTRIP;

const FAULTS = !!process.env.FAULTS;
const FAULT_MESSAGE = "injected fault";

let faultsCaught = 0;
let faultsNotReached = 0;

const VIEWS = !!process.env.VIEWS;
const viewChecker = createViewChecker();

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
        label: `${side} selects ${p.position}`,
        run: () =>
          NETWORK
            ? sendOverTheNetwork(match, side, {
                type: "selectPlayer",
                position: p.position,
              })
            : match.selectPlayer(side, p.position),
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
                  run: () =>
                    NETWORK
                      ? sendOverTheNetwork(match, side, {
                          type: "move",
                          mode: a,
                          dx,
                          dy,
                        })
                      : match.movePlayer(side, a, dx, dy),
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
                NETWORK
                  ? sendOverTheNetwork(match, side, {
                      type: "pass",
                      receiver: [mate.ubicationX, mate.ubicationY],
                    })
                  : match.passBall(side, [mate.ubicationX, mate.ubicationY]),
            });
          }
          break;
        case "stealAttempt":
          commands.push({
            label: `${side}-${active.position} attemps steal`,
            run: () =>
              NETWORK
                ? sendOverTheNetwork(match, side, { type: "stealAttempt" })
                : match.stealAttempt(side),
          });
          break;
        case "overwhelmingWaiting":
        case "withCaution":
        case "withoutTheBall":
        case "tripleThreat":
          commands.push({
            label: `${side}-${active.position} waits (${a})`,
            run: () =>
              NETWORK
                ? sendOverTheNetwork(match, side, { type: "wait", waitType: a })
                : match.wait(side, a),
          });
          break;
        case "shoot":
          commands.push({
            label: `${side}-${active.position} shoots`,
            run: () =>
              NETWORK
                ? sendOverTheNetwork(match, side, { type: "shoot" })
                : match.shoot(side),
          });
          break;
        case "endTurn":
          commands.push({
            label: `${side}-${active.position} end turn`,
            run: () =>
              NETWORK
                ? sendOverTheNetwork(match, side, { type: "endTurn" })
                : match.endTurn(side),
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

  if (FAULTS) {
    runWithFault(match, chosen.run, steps);
  } else {
    chosen.run();
  }
}

// ---------- Match ----------
const positions = ["1", "2", "3", "4", "5"];
let match = createMatch(
  positions.map((p) => getInitialPlayerStatsOnCreation(p)),
  positions.map((p) => getInitialPlayerStatsOnCreation(p)),
);

// ---------- Diagnostic: where do the fouls come from? ----------
const foulSources = new Map<string, number>();
const originalHandleFoul = match.handleFoul.bind(match);

// Name of the engine method that called handleFoul
function callerOfHandleFoul(): string {
  const frames = (new Error().stack ?? "").split("\n").slice(1);
  for (const frame of frames) {
    if (frame.includes("handleFoul")) continue;
    const name = frame.match(/at Match\.(\w+)/)?.[1];
    if (name) return name;
  }
  return "unknown";
}

match.handleFoul = (...args: Parameters<Match["handleFoul"]>) => {
  const [defender] = args;
  const key = `${defender.team} defender fouls, from ${callerOfHandleFoul()}`;
  foulSources.set(key, (foulSources.get(key) ?? 0) + 1);
  return originalHandleFoul(...args);
};

// ---------- Diagnostic: how many dribbles does each team make? ----------
const dribbles = new Map<string, number>();
const originalHandleMovePlayer = match.handleMovePlayer.bind(match);

match.handleMovePlayer = (...args: Parameters<Match["handleMovePlayer"]>) => {
  const [player, , typeOfMove] = args;
  if (typeOfMove === "dribbling") {
    dribbles.set(player.team, (dribbles.get(player.team) ?? 0) + 1);
  }
  return originalHandleMovePlayer(...args);
};

// ---------- Diagnostic: where does the ball end up after a repositioning? ----------
const placements = new Map<string, number>();

function trackPlacement(label: string): void {
  const holder = [...match.teamA.players, ...match.teamB.players].find(
    (p) => p.haveBall,
  );
  const where = holder
    ? `ball to ${holder.team} on the ${holder.ubicationX <= 14 ? "LEFT" : "RIGHT"} half`
    : "nobody has the ball";
  const key = `${label} -> ${where}`;
  placements.set(key, (placements.get(key) ?? 0) + 1);
}

const originalOutOfBounds = match.movePlayersToOutOfBandsPositions.bind(match);
match.movePlayersToOutOfBandsPositions = (
  ...args: Parameters<Match["movePlayersToOutOfBandsPositions"]>
) => {
  const result = originalOutOfBounds(...args);
  trackPlacement("out of bounds");
  return result;
};

const originalReboundFT = match.movePlayersToReboundOnFTPositions.bind(match);
match.movePlayersToReboundOnFTPositions = (
  ...args: Parameters<Match["movePlayersToReboundOnFTPositions"]>
) => {
  const result = originalReboundFT(...args);
  trackPlacement(`free throws of ${args[1].name}`);
  return result;
};

// ---------- Diagnostic: shots by zone text and distance to the rim ----------
type ShotRow = { attempts: number; made: number; points: Map<number, number> };

const shotsByLabel = new Map<string | number, ShotRow>();
const shotsByDistance = new Map<string | number, ShotRow>();
let currentShot: { label: string; distance: number } | null = null;

function addShot(
  map: Map<string | number, ShotRow>,
  key: string | number,
  made: boolean,
  points: number,
): void {
  const row = map.get(key) ?? { attempts: 0, made: 0, points: new Map() };
  row.attempts++;
  if (made) {
    row.made++;
    row.points.set(points, (row.points.get(points) ?? 0) + 1);
  }
  map.set(key, row);
}

function finishShot(made: boolean, points: number): void {
  if (!currentShot) return;
  const bucket =
    currentShot.distance < 0 ? -1 : Math.floor(currentShot.distance / 3) * 3;
  addShot(shotsByLabel, currentShot.label, made, points);
  addShot(shotsByDistance, bucket, made, points);
  currentShot = null;
}

// Every narration line goes through match.log, so the shot can be followed
// without touching the engine
const originalLog = match.log.bind(match);
match.log = (message: string) => {
  originalLog(message);

  const attempt = message.match(/is attempting a shot from (.+?)!?$/);
  if (attempt) {
    const shooter = match.getShooter();
    const rim =
      shooter?.team === "TeamA" ? teamBRimUbication : teamARimUbication;
    currentShot = {
      label: attempt[1],
      distance: shooter
        ? Math.hypot(shooter.ubicationX - rim[0], shooter.ubicationY - rim[1])
        : -1,
    };
    return;
  }

  const made = message.match(/add (\d+) points/);
  if (made) {
    finishShot(true, Number(made[1]));
  } else if (message.startsWith("The shot is off")) {
    finishShot(false, 0);
  }
};

match.start();

// ---------- Diagnostic: who acts first when both teams have selected? ----------
const initiative = new Map<string, number>();

// ---------- Diagnostic: why does the ball change team? ----------
const turnovers = new Map<string, number>();
let lastHolderTeam: string | null = null;

// ---------- Diagnostic: where is the ball while each team has it? ----------
const possession = { TeamA: 0, TeamB: 0, none: 0 };

// Progress of the ball holder towards the basket he attacks, in 4 bands
// (0 = own end of the court, 3 = the opponent's end)
const progressBands: Record<"TeamA" | "TeamB", number[]> = {
  TeamA: [0, 0, 0, 0],
  TeamB: [0, 0, 0, 0],
};
const zoneSeconds: Record<"TeamA" | "TeamB", Map<number, number>> = {
  TeamA: new Map(),
  TeamB: new Map(),
};
let lastClockKey = `${match.quarter}-${match.timeLeft.minutes}-${match.timeLeft.seconds}`;

const recent: string[] = [];
let steps = 0;
let before = describeTurns(match);
const trace: string[] = [];
let positionsBefore = "";
let narrationBefore = 0;
let stepsWithoutClock = 0;
let lastClock = "";
let problem: string | null = null;

try {
  while (!match.gameOver && steps < MAX_STEPS) {
    before = describeTurns(match);
    positionsBefore = describePositions(match);
    narrationBefore = match.narration.length;

    const holderBefore = [...match.teamA.players, ...match.teamB.players].find(
      (p) => p.haveBall,
    );
    lastHolderTeam = holderBefore ? holderBefore.team : lastHolderTeam;

    const hadActivePlayer = [
      ...match.teamA.players,
      ...match.teamB.players,
    ].some((p) => p.playerActive);

    playOneStep(match, recent);

    if (ROUNDTRIP) {
      // Play the next step with a match rebuilt from its own snapshot
      match = Match.fromSnapshot(
        JSON.parse(JSON.stringify(match.toSnapshot())),
      );
    }

    if (match.gameOver) {
      steps++;
      break;
    }
    const added = match.narration.length - narrationBefore;
    trace.push(
      `${recent[recent.length - 1]}\n      -> ${describeTurns(match)}` +
        `\n      narration: ${match.narration.slice(0, added).reverse().join(" / ") || "(none)"}`,
    );
    if (trace.length > 10) {
      trace.shift();
    }

    checkInvariants(match);

    if (VIEWS) {
      viewChecker.check(match);
    }

    const everyone = [...match.teamA.players, ...match.teamB.players];
    const nowActive = everyone.find((p) => p.playerActive);

    if (!hadActivePlayer && nowActive) {
      // Initiatives were compared only if the other team also has a selected player
      const otherTeam = nowActive.team === "TeamA" ? match.teamB : match.teamA;
      if (otherTeam.players.some((p) => p.playerSelected)) {
        const holder = everyone.find((p) => p.haveBall);
        const key = `ball ${holder ? holder.team : "nobody"} -> first to act ${nowActive.team}`;
        initiative.set(key, (initiative.get(key) ?? 0) + 1);
      }
    }

    const holderAfter = [...match.teamA.players, ...match.teamB.players].find(
      (p) => p.haveBall,
    );
    if (holderAfter && lastHolderTeam && holderAfter.team !== lastHolderTeam) {
      const command = recent[recent.length - 1]
        .replace(/^Team[AB]-\d /, "")
        .replace(/\(.*\)|\d+/g, "")
        .trim();
      const key = `${lastHolderTeam} -> ${holderAfter.team} by "${command}"`;
      turnovers.set(key, (turnovers.get(key) ?? 0) + 1);
    }

    const clockKey = `${match.quarter}-${match.timeLeft.minutes}-${match.timeLeft.seconds}`;
    if (clockKey !== lastClockKey) {
      lastClockKey = clockKey;

      // One second of game time passed: count it for the team with the ball
      const holder = [...match.teamA.players, ...match.teamB.players].find(
        (p) => p.haveBall,
      );

      if (!holder) {
        possession.none++;
      } else {
        const team = holder.team;
        possession[team]++;

        const progress =
          team === "TeamA"
            ? holder.ubicationX
            : boardXDimentions + 1 - holder.ubicationX;
        progressBands[team][Math.min(3, Math.floor((progress - 1) / 7))]++;

        const zone = playerZoneId(holder, team === "TeamA");
        zoneSeconds[team].set(zone, (zoneSeconds[team].get(zone) ?? 0) + 1);
      }
    }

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
    `\nBoard: ${match.gameboard.length} rows x ${match.gameboard[0]?.length} columns`,
  );
  console.log("\nLast 8 narration lines (newst first):");
  match.narration.slice(0, 8).forEach((l) => console.log("  *", l));
}

function printShotTable(
  title: string,
  map: Map<string | number, ShotRow>,
): void {
  const keys = [...map.keys()].sort((a, b) =>
    typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b)),
  );

  for (const key of keys) {
    const row = map.get(key)!;
    const percentage = ((100 * row.made) / row.attempts).toFixed(0);
    const points = [...row.points.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([p, n]) => `${p}pt x${n}`)
      .join(", ");
    const name =
      typeof key === "number"
        ? key < 0
          ? "unknown distance"
          : `distance ${key}-${key + 3}`
        : key;

    console.log(
      `SHOT ${title} ${name}: ${row.attempts} attempts, ${row.made} made (${percentage}%)${points ? ` | ${points}` : ""}`,
    );
  }
}

function describePositions(match: Match): string {
  return [...match.teamA.players, ...match.teamB.players]
    .map(
      (p) =>
        `${p.team === "TeamA" ? "A" : "B"}${p.position}(${p.ubicationX},${p.ubicationY})${p.haveBall ? "*" : ""}`,
    )
    .join(" ");
}

// Makes the Nth modification of a player or team throw. Returns a function
// that removes the fault.
function plantFault(failAt: number): () => void {
  let calls = 0;
  const undo: (() => void)[] = [];

  for (const proto of [Player.prototype, Team.prototype] as unknown as Record<
    string,
    unknown
  >[]) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      const original = proto[name];
      if (
        typeof original !== "function" ||
        !/^(set|subtract|reset|give|move|stats|change)/.test(name)
      ) {
        continue;
      }

      proto[name] = function (this: unknown, ...args: unknown[]) {
        calls++;
        if (calls === failAt) throw new Error(FAULT_MESSAGE);
        return (original as (...a: unknown[]) => unknown).apply(this, args);
      };
      undo.push(() => {
        proto[name] = original;
      });
    }
  }

  return () => undo.forEach((restore) => restore());
}

function runWithFault(match: Match, run: () => void, step: number): void {
  const before = JSON.stringify(match.toSnapshot());
  const unplant = plantFault(1 + (step % 6));

  try {
    run();
    // The fault point was never reached: the command just ran normally
    faultsNotReached++;
    return;
  } catch (error) {
    if (!(error instanceof Error) || error.message !== FAULT_MESSAGE) {
      throw error; // a real error, reported as always
    }
  } finally {
    unplant();
  }

  // The command failed half way: the match must be exactly as it was
  if (JSON.stringify(match.toSnapshot()) !== before) {
    throw new Error("A failed command left the match modified");
  }
  faultsCaught++;

  // Now the command runs for real
  run();
}

function describeTurns(match: Match): string {
  const list = (team: Team, key: "playerHaveTurn" | "playerSelected"): string =>
    team.players
      .filter((p) => p[key])
      .map((p) => p.position)
      .join("") || "-";

  const active = [...match.teamA.players, ...match.teamB.players].find(
    (p) => p.playerActive,
  );

  const shooters = [...match.teamA.players, ...match.teamB.players]
    .filter((p) => p.lastAction === "shotAttempt")
    .map((p) => `${p.team}-${p.position}${p.haveBall ? "*" : ""}`)
    .join(",");

  return (
    `turns A:[${list(match.teamA, "playerHaveTurn")}] B:[${list(match.teamB, "playerHaveTurn")}]` +
    ` | selected A:[${list(match.teamA, "playerSelected")}] B:[${list(match.teamB, "playerSelected")}]` +
    ` | active: ${active ? `${active.team}-${active.position}` : "none"}` +
    ` | waiting: [${match.waitingPlayers.map((p) => `${p.team}-${p.position}`).join(", ")}]` +
    ` | teamTurn A:${match.teamA.teamTurn} B:${match.teamB.teamTurn}` +
    ` | shot pending: ${match.shotHasBeenAttempted} shooters: [${shooters}]` +
    ` | outbounds: ${match.passingFromOutbands} resets: ${match.positionResets} ftLeft: ${match.freeThrowsLeft}`
  );
}

// Sends a command the way a browser would: as text, through the only door
function sendOverTheNetwork(
  match: Match,
  side: "TeamA" | "TeamB",
  message: unknown,
): void {
  const text = JSON.stringify(message);
  executeCommand(match, side, JSON.parse(text));
}

function statsLine(team: Team): string {
  const s = team.stats;
  return (
    `${team.name}: pts ${s.points}` +
    ` | FG ${s.fieldGoalsMade}/${s.fieldGoalsattempt}` +
    ` | 3P ${s.triplesMade}/${s.triplesAttempt}` +
    ` | FT ${s.freeThrowsMade}/${s.freeThrowsAttempt}` +
    ` | reb ${s.rebounds} (off ${s.offensiveRebounds})` +
    ` | ast ${s.assists} | TO ${s.turnOvers} | stl ${s.steals}` +
    ` | blk ${s.blocks} | fouls ${s.totalFouls}`
  );
}

function checkInvariants(match: Match): void {
  const all = [...match.teamA.players, ...match.teamB.players];

  // 1. 1 active player at most
  const actives = all.filter((p) => p.playerActive);
  if (actives.length > 1) {
    throw new Error(
      `There are ${actives.length} active players at the same time: ${actives.map((p) => `${p.team}-${p.position}`).join(", ")}`,
    );
  }

  // 2. No one shares a square, and all are within the board
  const rows = match.gameboard.length;
  const cols = match.gameboard[0].length;
  const seen = new Map<string, string>();
  const expected = match.gameboard.map((row) => row.map(() => 0));
  for (const p of all) {
    const name = `${p.team}-${p.position}`;
    if (
      p.ubicationX < 1 ||
      p.ubicationX > cols ||
      p.ubicationY < 1 ||
      p.ubicationY > rows
    ) {
      throw new Error(
        `${name} is out of the gameboard at (${p.ubicationX}, ${p.ubicationY})`,
      );
    }
    const key = `${p.ubicationX},${p.ubicationY}`;
    if (seen.has(key)) {
      throw new Error(
        `${name} and ${seen.get(key)} are on the same tile (${key})`,
      );
    }
    seen.set(key, name);
    expected[p.ubicationY - 1][p.ubicationX - 1] = p.team === "TeamA" ? 1 : 2;
  }

  // 3. The board does not matches the players' positions
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (match.gameboard[y][x] !== expected[y][x]) {
        throw new Error(
          `Gameboard desincronized in (${x + 1}, ${y + 1}): board=${match.gameboard[y][x]}, expected=${expected[y][x]}`,
        );
      }
    }
  }

  // 4. No players repeated in waitingPlayers
  const waitingNames = match.waitingPlayers.map(
    (p) => `${p.team}-${p.position}`,
  );
  const repeated = waitingNames.filter((n, i) => waitingNames.indexOf(n) !== i);
  if (repeated.length > 0) {
    throw new Error(
      `waitingPlayers have repeated players: ${[...new Set(repeated)].join(", ")}`,
    );
  }

  // 5. No active player, there must be someone to wait for: some team with selection turn and pending players (with turn and not selected)
  if (actives.length === 0) {
    const selecting = [match.teamA, match.teamB].filter((t) => t.teamTurn);
    if (selecting.length === 0) {
      throw new Error(
        "Match stuck: there are no active players and no team has the turn to select",
      );
    }
    for (const t of selecting) {
      if (!t.players.some((p) => p.playerHaveTurn && !p.playerSelected)) {
        throw new Error(
          `Match stuck: ${t.name} must select but has no pending players`,
        );
      }
    }
  }
  // 6. With no active player there can't be waiting players left: the list
  //    is always consumed when the acting player ends his turn
  if (actives.length === 0 && match.waitingPlayers.length > 0) {
    throw new Error(
      `Stale waiting players with no active player: ${match.waitingPlayers
        .map((p) => `${p.team}-${p.position}`)
        .join(", ")}`,
    );
  }

  // 7. With no active player, each team can have at most one selected player
  if (actives.length === 0) {
    for (const t of [match.teamA, match.teamB]) {
      const selected = t.players.filter((p) => p.playerSelected);
      if (selected.length > 1) {
        throw new Error(
          `${t.name} has ${selected.length} selected players with no active player`,
        );
      }
    }
  }

  // 8. At most one player can have the ball
  const withBall = all.filter((p) => p.haveBall);
  if (withBall.length > 1) {
    throw new Error(
      `More than one player has the ball: ${withBall.map((p) => `${p.team}-${p.position}`).join(", ")}`,
    );
  }

  // 9. While a shot is pending, its shooter must still have the ball
  if (match.shotHasBeenAttempted) {
    const shooter = match.getShooter();
    if (!shooter || !shooter.haveBall) {
      throw new Error(
        `A shot is pending but the shooter ${shooter ? `${shooter.team}-${shooter.position}` : "was not found"} does not have the ball`,
      );
    }
  }

  // 10. When a new round starts (everybody has a turn and nobody is active)
  //     no shot can be pending: runClock must have resolved it
  const roundJustStarted =
    actives.length === 0 && all.every((p) => p.playerHaveTurn);
  if (
    roundJustStarted &&
    match.shotHasBeenAttempted &&
    !match.isFreeThrowSerie &&
    match.freeThrowsLeft === 0
  ) {
    throw new Error("A new round started with a shot still pending");
  }

  // 11. A pending shot can't coexist with an inbound: a foul must resolve the
  //     shot (with its free throws) and a violation can't happen during a shot
  if (match.shotHasBeenAttempted && match.passingFromOutbands) {
    throw new Error("A shot is pending while the ball is being inbounded");
  }

  // 12. With an active player nobody is selecting, and two teams can't select at once
  if (actives.length > 0 && (match.teamA.teamTurn || match.teamB.teamTurn)) {
    throw new Error(
      `A player is active but a team still has the selection turn (A:${match.teamA.teamTurn} B:${match.teamB.teamTurn})`,
    );
  }
  if (match.teamA.teamTurn && match.teamB.teamTurn) {
    throw new Error("Both teams have the selection turn at the same time");
  }

  // 13. The board of a match must be its own copy, never the frozen constant
  if (
    Object.isFrozen(match.gameboard) ||
    match.gameboard.some((row) => Object.isFrozen(row))
  ) {
    throw new Error(
      "match.gameboard is frozen: it is sharing memory with a constant",
    );
  }

  // 14. The shotAttempt flags must match the pending shot: at most one
  //     player has it, and nobody has it when no shot or free throw is pending
  const flagged = all.filter((p) => p.shotAttempt);
  if (flagged.length > 1) {
    throw new Error(
      `More than one player has the shotAttempt flag: ${flagged.map((p) => `${p.team}-${p.position}`).join(", ")}`,
    );
  }
  if (
    flagged.length > 0 &&
    !match.shotHasBeenAttempted &&
    !match.isFreeThrowSerie &&
    match.freeThrowsLeft === 0
  ) {
    throw new Error(
      `${flagged[0].team}-${flagged[0].position} has the shotAttempt flag but no shot is pending`,
    );
  }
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

if (FAULTS) {
  console.log(
    `FAULTS: ${faultsCaught} commands failed on purpose and left the match untouched | ${faultsNotReached} finished before the fault point`,
  );
}

console.log(statsLine(match.teamA));
console.log(statsLine(match.teamB));

if (VIEWS) console.log(viewChecker.summary());

[...initiative.entries()]
  .sort()
  .forEach(([key, count]) => console.log(`INITIATIVE ${key}: ${count}`));

[...turnovers.entries()]
  .sort()
  .forEach(([key, count]) => console.log(`CHANGE ${key}: ${count}`));

[...foulSources.entries()]
  .sort()
  .forEach(([key, count]) => console.log(`FOUL ${key}: ${count}`));

[...placements.entries()]
  .sort()
  .forEach(([key, count]) => console.log(`PLACE ${key}: ${count}`));

for (const attacker of ["TeamA", "TeamB"]) {
  const defender = attacker === "TeamA" ? "TeamB" : "TeamA";
  const count = dribbles.get(attacker) ?? 0;
  const fouls =
    foulSources.get(`${defender} defender fouls, from handleMovePlayer`) ?? 0;
  console.log(
    `DRIBBLE ${attacker} dribbles: ${count} | fouled by ${defender}: ${fouls} | rate: ${((100 * fouls) / Math.max(count, 1)).toFixed(1)}%`,
  );
}

console.log(
  `POSSESSION TeamA: ${possession.TeamA}s | TeamB: ${possession.TeamB}s | nobody: ${possession.none}s`,
);
for (const team of ["TeamA", "TeamB"] as const) {
  console.log(
    `BANDS ${team} (own end -> opponent end): ${progressBands[team].join(" | ")}`,
  );
  console.log(
    `ZONES ${team}: ` +
      [...zoneSeconds[team].entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([zone, seconds]) => `${zone}:${seconds}`)
        .join("  "),
  );
}

printShotTable("zone text:", shotsByLabel);
printShotTable("by distance:", shotsByDistance);

if (problem) {
  console.log("\nLast steps with the state AFTER each one (oldest first):");
  trace.forEach((t) => console.log("  -", t));
  console.log("\nTurns BEFORE last command:\n  ", before);
  console.log("Turns AFTER:\n  ", describeTurns(match));
  console.log(
    "\nPositions BEFORE the last command (* = has the ball):\n  ",
    positionsBefore,
  );
  console.log("Positions AFTER:\n  ", describePositions(match));

  const addedLines = match.narration.length - narrationBefore;
  console.log(
    `\nNarration added by the last command (${addedLines} lines, newest first):`,
  );
  match.narration
    .slice(0, addedLines)
    .forEach((line) => console.log("  *", line));

  dumpState(match);
  console.log(`\nTo repeat match: SEED=${SEED} npm run play -w server`);

  console.log("\n!!! PROBLEM:", problem);
  console.log("\nLast commands (The last one is the one that fails):");
  recent.forEach((r) => console.log("  -", r));
  process.exitCode = 1;
}
