import type { ClientView } from "./entities/match.js";

export type TeamName = "TeamA" | "TeamB";

export type MatchEnd = {
  // null when the match is closed by an internal error or ends in a tie
  winner: TeamName | null;
  reason: "finished" | "forfeit" | "resigned" | "error";
};

// What the client needs to explain to the player what is going on
export type RoomStatus = {
  you: TeamName;
  waitingFor: TeamName | null; // the team the match is waiting for
  youMustAct: boolean;
  deadline: number | null; // epoch ms when the server acts for the idle player
  opponentConnected: boolean;
  opponentReconnectDeadline: number | null; // epoch ms when the opponent forfeits
  ended: MatchEnd | null;
  version: number; // Grows with every change of the match, so a client can ignore duplicated updates
};

export type ServerMessage =
  | { type: "update"; view: ClientView; status: RoomStatus }
  | { type: "error"; message: string }
  // The player is waiting in the queue (for example after reconnecting)
  | { type: "queued" }
  // Another connection took this player's seat. This one is closed
  | { type: "replaced" };

// What a browser sends when it connects (Socket.IO "auth")
export const TOKEN_MIN_LENGTH = 16;
export const TOKEN_MAX_LENGTH = 100;

// Typed Socket.IO events, shared by the server and the browser
export interface ClientToServerEvents {
  "queue:join": () => void;
  "queue:leave": () => void;
  "match:resign": () => void;
  command: (message: unknown) => void;
}

export interface ServerToClientEvents {
  "queue:waiting": () => void;
  message: (message: ServerMessage) => void;
}
