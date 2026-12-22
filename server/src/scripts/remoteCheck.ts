import { io, type Socket } from "socket.io-client";
import {
  Match,
  type ClientToServerEvents,
  type RoomStatus,
  type ServerMessage,
  type ServerToClientEvents,
} from "@basket/shared";

// Plays the beginning of a match against a running server, local or remote:
//   SERVER_URL=https://my-server.example.com npm run remote -w server
const SERVER_URL = (process.env.SERVER_URL ?? "http://localhost:3001").replace(
  /\/$/,
  "",
);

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
    await sleep(20);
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

// A free server that was asleep can take a minute or more to wake up
async function waitForHealth(): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < 120_000) {
    try {
      const response = await fetch(`${SERVER_URL}/health`);
      if (response.ok && (await response.text()) === "ok")
        return Date.now() - start;
    } catch {
      // not up yet
    }
    await sleep(2000);
  }
  throw new Error("The server did not answer /health in 120 s");
}

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

class RemotePlayer {
  readonly socket: ClientSocket;
  match: Match | null = null;
  status: RoomStatus | null = null;
  errors: string[] = [];

  constructor(token: string) {
    this.socket = io(SERVER_URL, {
      transports: ["websocket"],
      forceNew: true,
      auth: { token },
    });
    this.socket.on("connect_error", (error) =>
      console.log("connect_error:", error.message),
    );
    this.socket.on("message", (message: ServerMessage) => {
      if (message.type === "error") {
        this.errors.push(message.message);
        return;
      }
      if (message.type !== "update") return;
      this.match = Match.fromClientView(
        message.view,
        this.match?.narration ?? [],
      );
      this.status = message.status;
    });
  }

  get connected(): boolean {
    return this.socket.connected;
  }
}

const newToken = () =>
  `remote-check-${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function main(): Promise<void> {
  const wake = await waitForHealth();
  console.log(`HEALTH ${SERVER_URL}/health answered after ${wake} ms`);

  // A browser coming from another website must be refused
  const refused = await new Promise<boolean>((resolve) => {
    const socket = io(SERVER_URL, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      auth: { token: newToken() },
      extraHeaders: { Origin: "https://evil.example" },
    });
    socket.on("connect", () => {
      socket.close();
      resolve(false);
    });
    socket.on("connect_error", () => {
      socket.close();
      resolve(true);
    });
  });
  check(
    "a connection that says it comes from another website is refused",
    refused,
  );

  const a = new RemotePlayer(newToken());
  const b = new RemotePlayer(newToken());

  try {
    await waitFor(
      () => a.connected && b.connected,
      20_000,
      "the sockets to connect",
    );

    a.socket.emit("queue:join");
    b.socket.emit("queue:join");
    await waitFor(
      () => a.status !== null && b.status !== null,
      20_000,
      "the match to start",
    );

    check(
      "two players are matched with different sides",
      a.status!.you !== b.status!.you,
    );
    check(
      "exactly one of them must act",
      a.status!.youMustAct !== b.status!.youMustAct,
    );
    check(
      "the status carries a deadline and the server's clock",
      typeof a.status!.deadline === "number" &&
        typeof a.status!.serverNow === "number",
    );

    // The player whose turn it is selects somebody
    const [actor, other] = a.status!.youMustAct ? [a, b] : [b, a];
    const team =
      actor.status!.you === "TeamA" ? actor.match!.teamA : actor.match!.teamB;
    const player = team.players.find(
      (p) => p.playerHaveTurn && !p.playerSelected,
    )!;

    const before = actor.status!.version;
    const sentAt = Date.now();
    actor.socket.emit("command", {
      type: "selectPlayer",
      position: player.position,
    });
    await waitFor(
      () =>
        actor.status!.version !== before && other.status!.version !== before,
      15_000,
      "the answer to the command",
    );
    console.log(
      `ROUND TRIP command -> update in both clients: ${Date.now() - sentAt} ms`,
    );

    check(
      "after the command the turn passes to the other player",
      other.status!.youMustAct && !actor.status!.youMustAct,
    );

    // Resign, so the match doesn't stay alive in the server
    actor.socket.emit("match:resign");
    await waitFor(
      () => a.status!.ended !== null && b.status!.ended !== null,
      15_000,
      "the end of the match",
    );
    check(
      "resigning ends the match for both with the same result",
      a.status!.ended!.reason === "resigned" &&
        JSON.stringify(a.status!.ended) === JSON.stringify(b.status!.ended),
    );
    check(
      "the player that did not resign wins",
      a.status!.ended!.winner === other.status!.you,
      JSON.stringify(a.status!.ended),
    );
  } finally {
    a.socket.close();
    b.socket.close();
  }
}

try {
  await main();
} catch (error) {
  problems++;
  console.log("FAIL the check could not finish:", error);
}

console.log(`\nREMOTE: ${total} checks, ${problems} problems`);
process.exitCode = problems > 0 ? 1 : 0;
