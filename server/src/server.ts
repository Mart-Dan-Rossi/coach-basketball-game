import http from "node:http";
import type { AddressInfo } from "node:net";
import cors from "cors";
import express from "express";
import { Server } from "socket.io";
import { TOKEN_MIN_LENGTH, TOKEN_MAX_LENGTH } from "@basket/shared";
import type {
  ClientToServerEvents,
  ServerMessage,
  ServerToClientEvents,
} from "@basket/shared";
import {
  Matchmaker,
  type Connection,
  type MatchmakerOptions,
} from "./matchmaking.js";

export type GameServerOptions = MatchmakerOptions & {
  port?: number; // 0 picks a free port (used by the tests)
  clientOrigin?: string;
};

export async function startGameServer(options: GameServerOptions = {}) {
  const clientOrigin =
    options.clientOrigin ??
    process.env.CLIENT_ORIGIN ??
    "http://localhost:3000";

  const app = express();
  app.use(cors({ origin: clientOrigin }));
  app.get("/health", (_req, res) => res.send("ok"));

  const httpServer = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(
    httpServer,
    {
      cors: { origin: clientOrigin },
      // Every command is tiny: anything bigger than this closes the connection
      maxHttpBufferSize: 10_000,
    },
  );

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

    // Coming back to a match that was already going: the room sends the view
    if (matchmaker.connect(connection)) return registerEvents();
    registerEvents();

    function registerEvents(): void {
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
    }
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
