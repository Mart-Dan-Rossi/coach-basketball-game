import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  Match,
  type ClientToServerEvents,
  type GameCommand,
  type RoomStatus,
  type ServerMessage,
  type ServerToClientEvents,
} from "@basket/shared";
import { getToken } from "./session";

const SERVER_URL = process.env.REACT_APP_SERVER_URL ?? "http://localhost:3001";

export type OnlinePhase =
  | "connecting" // opening the connection
  | "idle" // connected, not looking for a match
  | "searching" // in the queue
  | "playing" // in a match
  | "ended" // the match is over
  | "replaced" // the session was opened somewhere else
  | "offline"; // the connection was lost

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function useOnlineGame() {
  const [phase, setPhase] = useState<OnlinePhase>("connecting");
  const [match, setMatch] = useState<Match | null>(null);
  const [status, setStatus] = useState<RoomStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<GameSocket | null>(null);
  // The narration the client already has, needed to rebuild the next update
  const narrationRef = useRef<string[]>([]);

  useEffect(() => {
    const socket: GameSocket = io(SERVER_URL, {
      auth: { token: getToken() },
      transports: ["websocket"],
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setPhase((prev) =>
        prev === "connecting" || prev === "offline" ? "idle" : prev,
      );
    });

    socket.on("disconnect", () => {
      setPhase((prev) => (prev === "replaced" ? prev : "offline"));
    });

    socket.on("queue:waiting", () => setPhase("searching"));

    socket.on("message", (message: ServerMessage) => {
      switch (message.type) {
        case "queued":
          setPhase("searching");
          return;

        case "replaced":
          setPhase("replaced");
          return;

        case "error":
          setError(message.message);
          return;

        case "update":
          try {
            const next = Match.fromClientView(
              message.view,
              narrationRef.current,
            );
            narrationRef.current = next.narration;
            setMatch(next);
            setStatus(message.status);
            setPhase(message.status.ended ? "ended" : "playing");
          } catch {
            // The narration got out of sync: reconnecting asks for the whole match
            socket.disconnect();
            socket.connect();
          }
          return;
      }
    });

    return () => {
      // React runs effects twice in development: the first connection must
      // not keep talking to this component
      socket.removeAllListeners();
      socket.close();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, []);

  const findMatch = useCallback(() => {
    setError(null);
    setMatch(null);
    setStatus(null);
    narrationRef.current = [];
    socketRef.current?.emit("queue:join");
  }, []);

  const cancelSearch = useCallback(() => {
    socketRef.current?.emit("queue:leave");
    setPhase("idle");
  }, []);

  const resign = useCallback(() => {
    socketRef.current?.emit("match:resign");
  }, []);

  // The team never goes in the command: the server knows who is who
  const send = useCallback((command: GameCommand) => {
    socketRef.current?.emit("command", command);
  }, []);

  return { phase, match, status, error, findMatch, cancelSearch, resign, send };
}
