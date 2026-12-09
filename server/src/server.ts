import http from "node:http";
import type { AddressInfo } from "node:net";
import cors from "cors";
import express from "express";
import { Server } from "socket.io";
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
    const connection: Connection = {
      id: socket.id,
      send: (message: ServerMessage) => socket.emit("message", message),
    };

    socket.on("queue:join", () => {
      matchmaker.join(connection);
      if (matchmaker.isWaiting(connection.id)) socket.emit("queue:waiting");
    });

    socket.on("queue:leave", () => matchmaker.leaveQueue(connection));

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
