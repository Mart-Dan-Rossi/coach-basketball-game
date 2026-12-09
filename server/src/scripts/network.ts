import { isDeepStrictEqual } from "node:util";
import { io, type Socket } from "socket.io-client";
import {
  Match,
  type ClientToServerEvents,
  type RoomStatus,
  type ServerMessage,
  type ServerToClientEvents,
} from "@basket/shared";
import { startGameServer } from "../server.js";
import { randomMessage } from "./botPlayer.js";

const MAX_STEPS = Number(process.env.MAX_STEPS ?? 3000);
const game = { steps: 0, max: MAX_STEPS };

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(
  condition: () => boolean,
  ms: number,
  what: string,
): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms)
      throw new Error(`Timed out waiting for ${what}`);
    await sleep(5);
  }
}

let total = 0;
let problems = 0;
function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (!condition) problems++;
  console.log(
    `${condition ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`,
  );
}

// A browser: it only knows what the server sends, and everything travels as text
class NetworkPlayer {
  readonly socket: ClientSocket;
  match: Match | null = null;
  status: RoomStatus | null = null;
  errors: string[] = [];
  sizes: number[] = [];
  waiting = false;
  plays = false;
  private actedOn = -1;

  constructor(url: string) {
    this.socket = io(url, { transports: ["websocket"], forceNew: true });
    this.socket.on("queue:waiting", () => {
      this.waiting = true;
    });
    this.socket.on("message", (message) => this.receive(message));
  }

  get connected(): boolean {
    return this.socket.connected;
  }

  private receive(message: ServerMessage): void {
    this.sizes.push(JSON.stringify(message).length);

    if (message.type === "error") {
      this.errors.push(message.message);
      return;
    }

    this.match = Match.fromClientView(
      message.view,
      this.match?.narration ?? [],
    );
    this.status = message.status;
    this.maybeAct();
  }

  maybeAct(): void {
    if (!this.plays || !this.match || !this.status) return;

    const { youMustAct, ended, version, you } = this.status;
    // The same version can arrive twice (for example when the opponent joins)
    if (
      !youMustAct ||
      ended ||
      version === this.actedOn ||
      game.steps >= game.max
    )
      return;

    this.actedOn = version;
    game.steps++;
    if (game.steps % 5000 === 0) console.log(`  ... ${game.steps} steps`);

    try {
      this.socket.emit("command", randomMessage(this.match, you));
    } catch (error) {
      this.errors.push(String(error));
    }
  }
}

async function playOverTheNetwork(): Promise<void> {
  const server = await startGameServer({ port: 0 });
  const url = `http://localhost:${server.port}`;
  const p1 = new NetworkPlayer(url);
  const p2 = new NetworkPlayer(url);

  try {
    await waitFor(
      () => p1.connected && p2.connected,
      5000,
      "the sockets to connect",
    );

    p1.socket.emit("queue:join");
    await waitFor(() => p1.waiting, 5000, "the waiting message");
    check(
      "the first player is told to wait",
      p1.match === null && server.matchmaker.waiting === 1,
    );

    p2.socket.emit("queue:join");
    await waitFor(
      () => p1.status !== null && p2.status !== null,
      5000,
      "the match to start",
    );
    const room = server.matchmaker.rooms[0];
    check(
      "two players make one match with different sides",
      server.matchmaker.rooms.length === 1 && p1.status!.you !== p2.status!.you,
    );

    // Somebody who is not acting tries to act as the other team
    const [actor, spectator] = p1.status!.youMustAct ? [p1, p2] : [p2, p1];
    const before = JSON.stringify(room.match.toSnapshot());
    spectator.socket.emit("command", {
      type: "selectPlayer",
      position: "1",
      side: actor.status!.you,
    });
    await waitFor(
      () => spectator.errors.length === 1,
      5000,
      "the error for the injected side",
    );
    check(
      "a player can't act as the other team through the network",
      JSON.stringify(room.match.toSnapshot()) === before &&
        actor.errors.length === 0,
    );

    // Now both play
    const errorsBefore = p1.errors.length + p2.errors.length;
    p1.plays = true;
    p2.plays = true;
    p1.maybeAct();
    p2.maybeAct();

    let problem = "";
    let lastSteps = -1;
    let lastProgress = Date.now();
    while (!(p1.status?.ended || p2.status?.ended) && game.steps < game.max) {
      if (p1.errors.length + p2.errors.length > errorsBefore) {
        problem = `a valid command was rejected: ${[...p1.errors, ...p2.errors].pop()}`;
        break;
      }
      if (game.steps !== lastSteps) {
        lastSteps = game.steps;
        lastProgress = Date.now();
      } else if (Date.now() - lastProgress > 15_000) {
        problem = `nothing happened for 15 s after ${game.steps} steps`;
        break;
      }
      await sleep(5);
    }
    await sleep(500); // let the last updates arrive

    check(
      "no valid command is rejected and the match never stalls",
      problem === "",
      problem || `${game.steps} steps over the network`,
    );
    check(
      "both clients end with the server narration",
      isDeepStrictEqual(p1.match?.narration, room.match.narration) &&
        isDeepStrictEqual(p2.match?.narration, room.match.narration),
    );

    if (p1.status?.ended) {
      check(
        "both are told how it ended",
        isDeepStrictEqual(p1.status.ended, p2.status?.ended),
        JSON.stringify(p1.status.ended),
      );
    }

    // The size of a message must not grow with the match
    const sizes = p1.sizes.slice(10); // the first ones carry the whole narration
    const window = Math.min(100, Math.floor(sizes.length / 3));
    if (window >= 20) {
      const avg = (xs: number[]) =>
        Math.round(xs.reduce((s, x) => s + x, 0) / xs.length);
      const first = avg(sizes.slice(0, window));
      const last = avg(sizes.slice(-window));
      const max = sizes.reduce((m, x) => Math.max(m, x), 0);
      console.log(
        `SIZES (characters per message, one client): first ${window} avg ${first} | last ${window} avg ${last} | max ${max} | ${p1.sizes.length} messages`,
      );
      check(
        "the size of a message does not grow with the match",
        last <= first * 2,
      );
    }
  } finally {
    p1.socket.close();
    p2.socket.close();
    await server.close();
  }
}

async function disconnectionOverTheNetwork(): Promise<void> {
  const server = await startGameServer({ port: 0, reconnectTimeoutMs: 400 });
  const url = `http://localhost:${server.port}`;
  const a = new NetworkPlayer(url);
  const b = new NetworkPlayer(url);

  try {
    await waitFor(
      () => a.connected && b.connected,
      5000,
      "the sockets to connect",
    );
    a.socket.emit("queue:join");
    b.socket.emit("queue:join");
    await waitFor(
      () => a.status !== null && b.status !== null,
      5000,
      "the match to start",
    );

    a.socket.disconnect();
    await waitFor(
      () => b.status?.opponentConnected === false,
      3000,
      "the disconnection notice",
    );
    check("the opponent is told about the disconnection", true);

    await waitFor(() => b.status?.ended != null, 5000, "the forfeit");
    check(
      "the player that left loses the match",
      b.status!.ended!.reason === "forfeit" &&
        b.status!.ended!.winner === b.status!.you,
      JSON.stringify(b.status!.ended),
    );
  } finally {
    a.socket.close();
    b.socket.close();
    await server.close();
  }
}

async function oversizedMessage(): Promise<void> {
  const server = await startGameServer({ port: 0 });
  const url = `http://localhost:${server.port}`;
  const c = new NetworkPlayer(url);

  try {
    await waitFor(() => c.connected, 5000, "the socket to connect");
    c.socket.emit("command", { type: "endTurn", junk: "x".repeat(30_000) });
    await waitFor(() => !c.connected, 5000, "the connection to be closed");
    check("an oversized message closes the connection", true);
  } finally {
    c.socket.close();
    await server.close();
  }
}

try {
  await playOverTheNetwork();
  await disconnectionOverTheNetwork();
  await oversizedMessage();
} catch (error) {
  problems++;
  console.log("FAIL the test could not finish:", error);
}

console.log(`\nNETWORK: ${total} checks, ${problems} problems`);
process.exitCode = problems > 0 ? 1 : 0;
