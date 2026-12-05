import { isDeepStrictEqual } from "node:util";
import {
  Match,
  type RoomStatus,
  type ServerMessage,
  type TeamName,
} from "@basket/shared";
import { Room, type Clock, type RoomClient } from "../room.js";

// ---------- Reproducible dice ----------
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
const SEED = Number(process.env.SEED ?? 1);
const MAX_STEPS = Number(process.env.MAX_STEPS ?? 3000);
Math.random = mulberry32(SEED);

// ---------- Fake clock: time only moves when the test says so ----------
class FakeClock implements Clock {
  private time = 0;
  private nextId = 1;
  private timers = new Map<number, { at: number; fn: () => void }>();

  now(): number {
    return this.time;
  }
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.set(id, { at: this.time + ms, fn });
    return id;
  }
  clearTimeout(handle: unknown): void {
    this.timers.delete(handle as number);
  }
  advance(ms: number): void {
    const target = this.time + ms;
    for (;;) {
      let nextId = -1;
      let nextAt = Infinity;
      for (const [id, timer] of this.timers) {
        if (timer.at <= target && timer.at < nextAt) {
          nextAt = timer.at;
          nextId = id;
        }
      }
      if (nextId === -1) break;
      const timer = this.timers.get(nextId)!;
      this.timers.delete(nextId);
      this.time = timer.at;
      timer.fn();
    }
    this.time = target;
  }
}

// ---------- A client like a browser: everything arrives as text ----------
class FakeClient implements RoomClient {
  match: Match | null = null;
  status: RoomStatus | null = null;
  errors: string[] = [];

  send(message: ServerMessage): void {
    const received = JSON.parse(JSON.stringify(message)) as ServerMessage;
    if (received.type === "error") {
      this.errors.push(received.message);
      return;
    }
    this.match = Match.fromClientView(
      received.view,
      this.match?.narration ?? [],
    );
    this.status = received.status;
  }
}

// ---------- Helpers ----------
let total = 0;
let problems = 0;
function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (!condition) problems++;
  console.log(
    `${condition ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`,
  );
}

const other = (side: TeamName): TeamName =>
  side === "TeamA" ? "TeamB" : "TeamA";

function newRoom() {
  const clock = new FakeClock();
  const a = new FakeClient();
  const b = new FakeClient();
  const room = new Room({ clock });
  room.join("TeamA", a);
  room.join("TeamB", b);
  const byTeam = { TeamA: a, TeamB: b };
  const snapshot = () => JSON.stringify(room.match.toSnapshot());
  return { clock, room, a, b, byTeam, snapshot };
}

function firstSelection(match: Match, side: TeamName): unknown {
  const team = side === "TeamA" ? match.teamA : match.teamB;
  const player = team.players.find(
    (p) => p.playerHaveTurn && !p.playerSelected,
  )!;
  return { type: "selectPlayer", position: player.position };
}

function pick<T>(items: T[]): T {
  if (items.length === 0) throw new Error("The bot has no option to play");
  return items[Math.floor(Math.random() * items.length)];
}

// A random valid message, decided ONLY from what the client can see
function randomMessage(match: Match, side: TeamName): unknown {
  const team = side === "TeamA" ? match.teamA : match.teamB;
  const active = match.getActivePlayer();

  if (!active) {
    return pick(
      team.players
        .filter((p) => p.playerHaveTurn && !p.playerSelected)
        .map((p) => ({ type: "selectPlayer", position: p.position })),
    );
  }

  const options: unknown[] = [];
  for (const action of match.getAvailableActions()) {
    switch (action) {
      case "move":
      case "dribbling":
        for (const dx of [-1, 0, 1]) {
          for (const dy of [-1, 0, 1]) {
            if (match.canMoveBy(active, dx, dy)) {
              options.push({ type: "move", mode: action, dx, dy });
            }
          }
        }
        break;
      case "pass":
        for (const mate of team.players) {
          if (mate !== active) {
            options.push({
              type: "pass",
              receiver: [mate.ubicationX, mate.ubicationY],
            });
          }
        }
        break;
      case "stealAttempt":
        options.push({ type: "stealAttempt" });
        break;
      case "overwhelmingWaiting":
      case "withCaution":
      case "withoutTheBall":
      case "tripleThreat":
        options.push({ type: "wait", waitType: action });
        break;
      case "shoot":
        options.push({ type: "shoot" });
        break;
      case "endTurn":
        break;
    }
  }
  return options.length > 0 && Math.random() < 0.85
    ? pick(options)
    : { type: "endTurn" };
}

// ---------- 1. The server acts for an idle player ----------
{
  const { clock, a, room, snapshot } = newRoom();
  check(
    "the first deadline is 60 s away",
    a.status?.deadline === 60_000,
    `${a.status?.deadline}`,
  );

  const before = snapshot();
  clock.advance(59_999);
  check("nothing happens before 60 s", snapshot() === before);
  clock.advance(1);
  check(
    "after 60 s the server acts for the idle player",
    snapshot() !== before,
  );
  check("the match is still going", room.match.getPendingTeam() !== null);
}

// ---------- 2. A valid command restarts the counter ----------
{
  const { clock, room, snapshot } = newRoom();
  clock.advance(59_000);
  const pending = room.match.getPendingTeam()!;
  room.handleCommand(pending, firstSelection(room.match, pending));

  const after = snapshot();
  clock.advance(59_000); // 118 s in total, the new deadline is at 119 s
  check("a valid command restarts the 60 s counter", snapshot() === after);
  clock.advance(2_000);
  check("the server acts 60 s after the LAST command", snapshot() !== after);
}

// ---------- 3. A rejected command changes nothing and does not restart it ----------
{
  const { clock, room, byTeam, snapshot } = newRoom();
  const pending = room.match.getPendingTeam()!;
  const before = snapshot();

  clock.advance(30_000);
  room.handleCommand(pending, { type: "nope" });
  check(
    "garbage gets an error only for the sender",
    byTeam[pending].errors.length === 1 &&
      byTeam[other(pending)].errors.length === 0,
  );

  room.handleCommand(other(pending), { type: "selectPlayer", position: "1" });
  check(
    "a player can't act when it is not his turn",
    byTeam[other(pending)].errors.length === 1 && snapshot() === before,
  );

  clock.advance(30_000);
  check("rejected commands don't postpone the deadline", snapshot() !== before);
}

// ---------- 4. Disconnection and return ----------
{
  const { clock, room, a, b } = newRoom();
  room.disconnect("TeamA");
  check(
    "the opponent is told about it",
    b.status?.opponentConnected === false &&
      b.status?.opponentReconnectDeadline === 200_000,
  );

  clock.advance(199_000);
  check("199 s disconnected is not a forfeit", b.status?.ended === null);

  room.join("TeamA", a); // the same client object comes back, with old narration
  check(
    "coming back gives exactly the server narration",
    isDeepStrictEqual(a.match?.narration, room.match.narration),
  );
  check(
    "the opponent sees him connected again",
    b.status?.opponentConnected === true,
  );

  room.disconnect("TeamA");
  clock.advance(199_999);
  check(
    "the 200 s count starts again on a new disconnection",
    b.status?.ended === null,
  );
  clock.advance(1);
  check(
    "200 s disconnected loses the match",
    b.status?.ended?.reason === "forfeit" &&
      b.status?.ended?.winner === "TeamB",
  );

  room.handleCommand("TeamB", { type: "endTurn" });
  check(
    "nobody can play after the end",
    b.errors.includes("The match is over"),
  );
}

// ---------- 5. A match nobody plays does not get stuck ----------
{
  const { clock, a, b, room } = newRoom();
  const startQuarter = room.match.quarter;
  let automatic = 0;
  while (!b.status?.ended && automatic < 3000) {
    clock.advance(60_000);
    automatic++;
  }

  const violations = room.match.narration.filter((line) =>
    line.includes("5 seconds violation"),
  ).length;

  console.log(
    `IDLE DETAIL: inbounding=${room.match.passingFromOutbands} | repositionings=${room.match.positionResets} | "5 seconds violation" lines=${violations} | clock=${room.match.timeLeft.minutes}:${room.match.timeLeft.seconds}`,
  );

  check(
    "an idle match is closed by the three 5-seconds-violations rule",
    b.status?.ended?.reason === "finished" && b.status?.ended?.winner === null,
    `${automatic} automatic actions, ended: ${JSON.stringify(b.status?.ended)}`,
  );
  check(
    "it happens quickly, without 3000 empty turns",
    automatic < 1500,
    `${automatic} automatic actions`,
  );
  
  check(
    "both clients agree with the server",
    isDeepStrictEqual(a.match?.narration, room.match.narration) &&
      isDeepStrictEqual(b.match?.narration, room.match.narration),
  );
}

// ---------- 6. A match played by two clients that only know their own view ----------
{
  const { room, a, b, byTeam } = newRoom();
  let steps = 0;
  let mismatch = "";

  while (!a.status?.ended && steps < MAX_STEPS) {
    const pending = a.match!.getPendingTeam(); // decided from the CLIENT copy
    if (!pending) break;

    room.handleCommand(
      pending,
      JSON.parse(
        JSON.stringify(randomMessage(byTeam[pending].match!, pending)),
      ),
    );
    steps++;

    if (byTeam[pending].errors.length > 0) {
      mismatch = `a valid command was rejected at step ${steps}: ${byTeam[pending].errors[0]}`;
      break;
    }
    if (
      a.status?.waitingFor !== b.status?.waitingFor ||
      a.status?.waitingFor !== room.match.getPendingTeam()
    ) {
      mismatch = `the clients disagree about who must act at step ${steps}`;
      break;
    }
  }

  check(
    "no valid command is rejected and everybody agrees on who acts",
    mismatch === "",
    mismatch || `${steps} steps`,
  );
  check(
    "the clients end with the server narration",
    isDeepStrictEqual(a.match?.narration, room.match.narration) &&
      isDeepStrictEqual(b.match?.narration, room.match.narration),
  );
  if (a.status?.ended) {
    check(
      "both clients are told how it ended",
      isDeepStrictEqual(a.status.ended, b.status?.ended),
      `${a.status.ended.reason}, winner ${a.status.ended.winner}, ${room.match.teamA.stats.points}-${room.match.teamB.stats.points}`,
    );
  }
}

console.log(`\nROOM: ${total} checks, ${problems} problems`);
process.exitCode = problems > 0 ? 1 : 0;
