import http from "node:http";
import type { AddressInfo } from "node:net";
import cors from "cors";
import express from "express";
import { Server } from "socket.io";
import {
  TOKEN_MAX_LENGTH,
  TOKEN_MIN_LENGTH,
  type ClientToServerEvents,
  type ServerMessage,
  type ServerToClientEvents,
} from "@basket/shared";
import {
  Matchmaker,
  type Connection,
  type MatchmakerOptions,
} from "./matchmaking.js";
import { RateLimiter } from "./rateLimiter.js";

export type RateLimitOptions = {
  burst: number; // messages one connection can send at once
  perSecond: number; // messages per second it can keep sending
  maxDrops: number; // dropped messages in 10 s that close the connection
};

export type GameServerOptions = MatchmakerOptions & {
  port?: number; // 0 picks a free port (used by the tests)
  // One origin, or several separated by commas
  clientOrigin?: string;
  rateLimit?: RateLimitOptions;
  maxConnections?: number;
};

const DEFAULT_RATE_LIMIT: RateLimitOptions = {
  burst: 20,
  perSecond: 10,
  maxDrops: 200,
};
const DEFAULT_MAX_CONNECTIONS = 100;
const DROPS_WINDOW_MS = 10_000;

export async function startGameServer(options: GameServerOptions = {}) {
  const origins = (
    options.clientOrigin ??
    process.env.CLIENT_ORIGIN ??
    "http://localhost:3000"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const rateLimit = options.rateLimit ?? DEFAULT_RATE_LIMIT;
  const maxConnections = options.maxConnections ?? DEFAULT_MAX_CONNECTIONS;

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: origins }));
  app.get("/health", (_req, res) => res.send("ok"));

  const httpServer = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(
    httpServer,
    {
      cors: { origin: origins },
      // The game only needs WebSocket
      transports: ["websocket"],
      // Every command is tiny: anything bigger than this closes the connection
      maxHttpBufferSize: 10_000,
      // Browsers always send their Origin, so another website can't use this
      // server from its visitors' browsers. A script doesn't have to send it:
      // this is NOT a protection against scripts
      allowRequest: (req, callback) => {
        const origin = req.headers.origin;
        callback(null, origin === undefined || origins.includes(origin));
        // callback(null, true);
      },
    },
  );

  // The memory of the server is limited: a full server says so
  io.use((_socket, next) => {
    if (io.engine.clientsCount > maxConnections) {
      // if (io.engine.clientsCount > 1000) {
      next(new Error("The server is full, try again later"));
      return;
    }
    next();
  });

  const matchmaker = new Matchmaker(options);

  io.on("connection", (socket) => {
    // The token identifies the player. Anything that doesn't look like one
    // gets a random token, so that connection simply can't come back later
    const raw = socket.handshake.auth?.token;
    const token =
      typeof raw === "string" &&
      raw.length >= TOKEN_MIN_LENGTH &&
      raw.length <= TOKEN_MAX_LENGTH
        ? raw
        : `anonymous-${socket.id}`;

    const connection: Connection = {
      id: socket.id,
      token,
      send: (message: ServerMessage) => socket.emit("message", message),
      close: () => socket.disconnect(true),
    };

    // Flood protection: what goes over the limit is dropped before anything
    // reads it, and a connection that keeps flooding is closed
    const limiter = new RateLimiter(rateLimit.burst, rateLimit.perSecond);
    let windowStart = Date.now();
    let drops = 0;
    socket.use((_packet, next) => {
      if (limiter.allow()) {
        next();
        return;
      }

      const now = Date.now();
      if (now - windowStart > DROPS_WINDOW_MS) {
        windowStart = now;
        drops = 0;
      }
      drops++;
      if (drops > rateLimit.maxDrops) socket.disconnect(true);
    });

    socket.on("queue:join", () => {
      matchmaker.join(connection);
      if (matchmaker.isWaiting(connection.id)) socket.emit("queue:waiting");
    });

    socket.on("queue:leave", () => matchmaker.leaveQueue(connection));

    socket.on("match:resign", () => matchmaker.resign(connection));

    socket.on("command", (message) => {
      try {
        matchmaker.command(connection, message);
      } catch (error) {
        // One broken command must never bring the server down
        console.error("Unexpected error while handling a command", error);
        connection.send({ type: "error", message: "Internal server error" });
      }
    });

    socket.on("disconnect", () => matchmaker.disconnect(connection));

    // Coming back to a match that was already going: the room sends the view
    matchmaker.connect(connection);
  });

  await new Promise<void>((resolve) =>
    httpServer.listen(options.port ?? 0, resolve),
  );

  return {
    port: (httpServer.address() as AddressInfo).port,
    matchmaker,
    close: (): Promise<void> => {
      matchmaker.close();
      return new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
    },
  };
}
