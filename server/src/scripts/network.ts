import { isDeepStrictEqual } from "node:util";
import { io, type Socket } from "socket.io-client";
import {
  createCommandActions,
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
// The checks play at full speed: they need a limit that never stops them
const FAST = { burst: 1_000_000, perSecond: 1_000_000, maxDrops: 1_000_000 };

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
  replaced = false;
  private actedOn = -1;

  constructor(
    url: string,
    token: string = `network-token-${Math.random().toString(36).slice(2)}-0123456789`,
  ) {
    this.socket = io(url, {
      transports: ["websocket"],
      forceNew: true,
      auth: { token },
    });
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

    if (message.type === "replaced") {
      this.replaced = true;
      return;
    }

    if (message.type === "queued") {
      this.waiting = true;
      return;
    }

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
  const server = await startGameServer({ port: 0, rateLimit: FAST });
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
  const server = await startGameServer({
    port: 0,
    rateLimit: FAST,
    reconnectTimeoutMs: 400,
  });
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
  const server = await startGameServer({ port: 0, rateLimit: FAST });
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

async function reloadOverTheNetwork(): Promise<void> {
  const server = await startGameServer({
    port: 0,
    rateLimit: FAST,
    reconnectTimeoutMs: 5000,
  });
  const url = `http://localhost:${server.port}`;
  const tokenA = "network-token-player-a-0123456789";
  const a1 = new NetworkPlayer(url, tokenA);
  const b = new NetworkPlayer(url, "network-token-player-b-0123456789");

  try {
    await waitFor(
      () => a1.connected && b.connected,
      5000,
      "the sockets to connect",
    );
    a1.socket.emit("queue:join");
    b.socket.emit("queue:join");
    await waitFor(
      () => a1.status !== null && b.status !== null,
      5000,
      "the match to start",
    );
    const side = a1.status!.you;

    // He plays a bit, then reloads the page
    a1.plays = true;
    b.plays = true;
    game.steps = 0;
    game.max = 40;
    a1.maybeAct();
    b.maybeAct();
    await waitFor(() => game.steps >= 40, 10_000, "40 steps");
    await sleep(200);

    a1.plays = false;
    a1.socket.disconnect();
    await waitFor(
      () => b.status?.opponentConnected === false,
      3000,
      "the disconnection notice",
    );

    // The new page opens a new connection with the same token
    const a2 = new NetworkPlayer(url, tokenA);
    await waitFor(
      () => a2.status !== null,
      5000,
      "the view of the returning player",
    );

    check("he returns to the same side", a2.status!.you === side);
    check(
      "he gets the whole narration again",
      isDeepStrictEqual(
        a2.match?.narration,
        server.matchmaker.rooms[0].match.narration,
      ),
    );
    check(
      "the opponent sees him connected again",
      b.status?.opponentConnected === true && b.status?.ended === null,
    );

    // A second tab replaces the first
    const a3 = new NetworkPlayer(url, tokenA);
    await waitFor(() => a2.replaced, 5000, "the replaced notice");
    await waitFor(() => a3.status !== null, 5000, "the view of the new tab");
    check(
      "a second tab replaces the first one",
      a2.replaced && a3.status!.you === side,
    );
    check(
      "replacing a tab does not make the player lose",
      b.status?.ended === null,
    );
    a2.socket.close();
    a3.socket.close();
  } finally {
    a1.socket.close();
    b.socket.close();
    await server.close();
  }
}

async function resignOverTheNetwork(): Promise<void> {
  const server = await startGameServer({ port: 0, rateLimit: FAST });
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

    a.socket.emit("match:resign");
    await waitFor(() => b.status?.ended != null, 5000, "the resignation");

    check(
      "the opponent wins when a player resigns",
      b.status!.ended!.reason === "resigned" &&
        b.status!.ended!.winner === b.status!.you,
      JSON.stringify(b.status!.ended),
    );
    check(
      "the player that resigned is told too",
      a.status?.ended?.reason === "resigned" &&
        a.status?.ended?.winner === b.status!.you,
    );
  } finally {
    a.socket.close();
    b.socket.close();
    await server.close();
  }
}

async function moveOverTheNetwork(): Promise<void> {
  const server = await startGameServer({ port: 0, rateLimit: FAST });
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

    const room = server.matchmaker.rooms[0];
    const players = [a, b];
    const bySide = (side: string) =>
      players.find((p) => p.status!.you === side)!;

    // Both teams select until somebody is active
    for (let i = 0; i < 4 && !room.match.getActivePlayer(); i++) {
      const pending = room.match.getPendingTeam()!;
      const mine = bySide(pending);
      const before = mine.status!.version;
      mine.socket.emit("command", firstFreePlayer(room.match, pending));
      await waitFor(
        () => mine.status!.version !== before,
        5000,
        "the selection",
      );
    }

    const active = room.match.getActivePlayer()!;
    const mover = bySide(active.team);
    console.log(
      `MOVE active=${active.team}-${active.position} at (${active.ubicationX},${active.ubicationY}) | pending=${room.match.getPendingTeam()} | mover sees you=${mover.status!.you} youMustAct=${mover.status!.youMustAct} | available=${room.match.getAvailableActions().join(",")}`,
    );

    // Try the four orthogonal directions until the server accepts one
    const mode = room.match.getAvailableActions().includes("move")
      ? "move"
      : "dribbling";

    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (!room.match.canMoveBy(active, dx, dy)) continue;

      const from: [number, number] = [active.ubicationX, active.ubicationY];
      const before = mover.status!.version;
      const errorsBefore = mover.errors.length;
      // The same path as the browser: through the translator
      createCommandActions((command) =>
        mover.socket.emit("command", command),
      ).movePlayer(active.team, mode, dx, dy);
      await waitFor(
        () =>
          mover.status!.version !== before ||
          mover.errors.length > errorsBefore,
        5000,
        `the answer to the move (${dx},${dy})`,
      );

      if (mover.errors.length > errorsBefore) {
        check(
          `the server accepts the move (${dx},${dy})`,
          false,
          mover.errors[mover.errors.length - 1],
        );
        break;
      }

      if (mover.errors.length > errorsBefore) {
        check(
          `the server accepts the move (${dx},${dy})`,
          false,
          mover.errors[mover.errors.length - 1],
        );
        break;
      }

      const serverNow: [number, number] = [
        active.ubicationX,
        active.ubicationY,
      ];
      const seen = mover.match!.getActivePlayer()!;
      check(
        `a move (${dx},${dy}) goes where it was asked`,
        serverNow[0] === from[0] + dx && serverNow[1] === from[1] + dy,
        `from ${from} to ${serverNow}`,
      );
      check(
        "the client sees the player where the server has him",
        seen.ubicationX === serverNow[0] && seen.ubicationY === serverNow[1],
        `client: ${seen.ubicationX},${seen.ubicationY}`,
      );
      // The board drawn by the screen is match.gameboard, not the coordinates
      const board = mover.match!.gameboard;
      const wrong: string[] = [];
      for (const team of [mover.match!.teamA, mover.match!.teamB]) {
        for (const p of team.players) {
          const expected = p.team === "TeamA" ? 1 : 2;
          const found = board[p.ubicationY - 1]?.[p.ubicationX - 1];
          if (found !== expected) {
            wrong.push(
              `${p.team}-${p.position} at (${p.ubicationX},${p.ubicationY}) but the board has ${found}`,
            );
          }
        }
      }
      check(
        "the board of the client matches the position of every player",
        wrong.length === 0,
        wrong.slice(0, 3).join(" | "),
      );
      break;
    }
  } finally {
    a.socket.close();
    b.socket.close();
    await server.close();
  }
}

function firstFreePlayer(
  match: import("@basket/shared").Match,
  side: string,
): unknown {
  const team = side === "TeamA" ? match.teamA : match.teamB;
  const player = team.players.find(
    (p) => p.playerHaveTurn && !p.playerSelected,
  )!;
  return { type: "selectPlayer", position: player.position };
}

async function rateLimitOverTheNetwork(): Promise<void> {
  const server = await startGameServer({
    port: 0,
    rateLimit: { burst: 5, perSecond: 1, maxDrops: 20 },
  });
  const url = `http://localhost:${server.port}`;

  const open = (token: string) => {
    const answers: string[] = [];
    const socket: ClientSocket = io(url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      auth: { token },
    });
    socket.on("message", (message) => {
      if (message.type === "error") answers.push(message.message);
    });
    return { socket, answers };
  };

  const flooder = open("flooder-token-0123456789");
  const polite = open("polite-token-0123456789");

  try {
    await waitFor(
      () => flooder.socket.connected && polite.socket.connected,
      5000,
      "the sockets to connect",
    );

    for (let i = 0; i < 100; i++)
      flooder.socket.emit("command", { type: "endTurn" });
    await waitFor(
      () => !flooder.socket.connected,
      5000,
      "the flooder to be disconnected",
    );
    check(
      "a flood is dropped: only the burst gets an answer, and the connection is closed",
      flooder.answers.length <= 6 && !flooder.socket.connected,
      `${flooder.answers.length} answers to 100 messages`,
    );

    // Somebody who plays normally isn't affected, not even by the other one
    for (let i = 0; i < 5; i++) {
      polite.socket.emit("command", { type: "endTurn" });
      await sleep(250);
    }
    await waitFor(
      () => polite.answers.length === 5,
      5000,
      "the answers of the normal player",
    );
    check(
      "a normal player gets an answer to every message",
      polite.answers.length === 5 && polite.socket.connected,
    );
  } finally {
    flooder.socket.close();
    polite.socket.close();
    await server.close();
  }
}

async function originOverTheNetwork(): Promise<void> {
  const server = await startGameServer({
    port: 0,
    rateLimit: FAST,
    clientOrigin: "https://good.example",
  });
  const url = `http://localhost:${server.port}`;

  const tryToConnect = async (origin?: string): Promise<boolean> => {
    const socket: ClientSocket = io(url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      auth: {
        token: `origin-check-${Math.random().toString(36).slice(2)}-0123456789`,
      },
      ...(origin ? { extraHeaders: { Origin: origin } } : {}),
    });
    const connected = await new Promise<boolean>((resolve) => {
      socket.on("connect", () => resolve(true));
      socket.on("connect_error", () => resolve(false));
    });
    socket.close();
    return connected;
  };

  try {
    check(
      "the page of the game can connect",
      await tryToConnect("https://good.example"),
    );
    check(
      "another website can't connect",
      !(await tryToConnect("https://evil.example")),
    );
    check(
      "a script without Origin can (that is how these checks run)",
      await tryToConnect(),
    );
  } finally {
    await server.close();
  }
}

async function fullServerOverTheNetwork(): Promise<void> {
  const server = await startGameServer({
    port: 0,
    rateLimit: FAST,
    maxConnections: 2,
  });
  const url = `http://localhost:${server.port}`;
  const sockets: ClientSocket[] = [];

  const connect = (n: number): Promise<string> =>
    new Promise((resolve) => {
      const socket: ClientSocket = io(url, {
        transports: ["websocket"],
        forceNew: true,
        reconnection: false,
        auth: { token: `full-check-${n}-0123456789-abcdef` },
      });
      sockets.push(socket);
      socket.on("connect", () => resolve("connected"));
      socket.on("connect_error", (error) => resolve(error.message));
    });

  try {
    const first = await connect(1);
    const second = await connect(2);
    const third = await connect(3);
    check(
      "a server with room accepts connections",
      first === "connected" && second === "connected",
    );
    check(
      "a full server refuses new connections and says why",
      third.toLowerCase().includes("full"),
      third,
    );
  } finally {
    sockets.forEach((socket) => socket.close());
    await server.close();
  }
}

try {
  await playOverTheNetwork();
  await disconnectionOverTheNetwork();
  await oversizedMessage();
  await reloadOverTheNetwork();
  await resignOverTheNetwork();
  await moveOverTheNetwork();
  await rateLimitOverTheNetwork();
  await originOverTheNetwork();
  await fullServerOverTheNetwork();
} catch (error) {
  problems++;
  console.log("FAIL the test could not finish:", error);
}

console.log(`\nNETWORK: ${total} checks, ${problems} problems`);
process.exitCode = problems > 0 ? 1 : 0;
