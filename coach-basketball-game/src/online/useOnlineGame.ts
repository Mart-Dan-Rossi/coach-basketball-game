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

// If the server doesn't answer a command in this time, the screen is unlocked
const ANSWER_TIMEOUT_MS = 10_000;

export type OnlinePhase =
  | "connecting" // opening the connection
  | "idle" // connected, not looking for a match
  | "searching" // in the queue
  | "playing" // in a match
  | "ended" // the match is over
  | "replaced" // the session was opened somewhere else
  | "offline"; // the connection was lost

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function useOnlineGame(onError?: (message: string) => void) {
  const [phase, setPhase] = useState<OnlinePhase>("connecting");
  const [match, setMatch] = useState<Match | null>(null);
  const [status, setStatus] = useState<RoomStatus | null>(null);
  // True from the moment a command is sent until the server answers
  const [pending, setPending] = useState(false);
  // When (in this browser's own time) the last update arrived
  const [receivedAt, setReceivedAt] = useState(0);

  const socketRef = useRef<GameSocket | null>(null);
  // The narration the client already has, needed to rebuild the next update
  const narrationRef = useRef<string[]>([]);
  const pendingRef = useRef(false);
  const answerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const setPendingTo = useCallback((value: boolean) => {
    pendingRef.current = value;
    setPending(value);
    if (!value && answerTimer.current !== null) {
      clearTimeout(answerTimer.current);
      answerTimer.current = null;
    }
  }, []);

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
      setPendingTo(false);
      setPhase((prev) => (prev === "replaced" ? prev : "offline"));
    });

    socket.on("queue:waiting", () => setPhase("searching"));

    socket.on("message", (message: ServerMessage) => {
      switch (message.type) {
        case "queued":
          setPhase("searching");
          return;

        case "replaced":
          setPendingTo(false);
          setPhase("replaced");
          return;

        case "error":
          onErrorRef.current?.(message.message);
          setPendingTo(false);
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
            setReceivedAt(performance.now());
            setPhase(message.status.ended ? "ended" : "playing");
            setPendingTo(false);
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
      if (answerTimer.current !== null) clearTimeout(answerTimer.current);
    };
  }, [setPendingTo]);

  const findMatch = useCallback(() => {
    setMatch(null);
    setStatus(null);
    setPendingTo(false);
    narrationRef.current = [];
    socketRef.current?.emit("queue:join");
  }, [setPendingTo]);

  const cancelSearch = useCallback(() => {
    socketRef.current?.emit("queue:leave");
    setPhase("idle");
  }, []);

  const resign = useCallback(() => {
    socketRef.current?.emit("match:resign");
  }, []);

  // The team never goes in the command: the server knows who is who
  const send = useCallback(
    (command: GameCommand) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        onErrorRef.current?.("Not connected to the server");
        return;
      }
      // One command at a time: the next one waits for the server's answer
      if (pendingRef.current) return;

      setPendingTo(true);
      answerTimer.current = setTimeout(() => {
        answerTimer.current = null;
        setPendingTo(false);
        onErrorRef.current?.("The server did not answer");
      }, ANSWER_TIMEOUT_MS);

      socket.emit("command", command);
    },
    [setPendingTo],
  );

  return {
    phase,
    match,
    status,
    pending,
    receivedAt,
    findMatch,
    cancelSearch,
    resign,
    send,
  };
}
