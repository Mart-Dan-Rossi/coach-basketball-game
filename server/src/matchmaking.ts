import type { MatchEnd, TeamName } from "@basket/shared";
import { Room, realClock, type Clock, type RoomClient } from "./room.js";

// A connection as the matchmaker sees it. `id` identifies the physical
// connection (a socket); `token` identifies the PLAYER and survives reloads
export interface Connection extends RoomClient {
  readonly id: string;
  readonly token: string;
  // The server closes this connection (it was replaced by a newer one)
  close(): void;
}

type Seat = { room: Room; side: TeamName; connection: Connection | null };

export type MatchmakerOptions = {
  clock?: Clock;
  turnTimeoutMs?: number;
  reconnectTimeoutMs?: number;
  // Decides which of the two players is TeamA. Replaceable for tests
  coinFlip?: () => boolean;
  onMatchStarted?: (players: [Connection, Connection]) => void;
  onMatchEnded?: (end: MatchEnd) => void;
};

export class Matchmaker {
  private queue: Connection[] = [];
  // One seat per player token
  private seats = new Map<string, Seat>();
  private readonly options: MatchmakerOptions;

  constructor(options: MatchmakerOptions = {}) {
    this.options = options;
  }

  get waiting(): number {
    return this.queue.length;
  }

  // For tests and diagnostics
  get rooms(): Room[] {
    return [...new Set([...this.seats.values()].map((s) => s.room))];
  }

  get activeRooms(): number {
    return this.rooms.length;
  }

  isWaiting(id: string): boolean {
    return this.queue.some((c) => c.id === id);
  }

  // A connection arrives. If its token already has a match, it takes the seat
  // back and the previous connection (if any) is replaced. Returns true when
  // the player returned to a match that was already going
  connect(connection: Connection): boolean {
    const seat = this.seats.get(connection.token);

    if (seat) {
      const previous = seat.connection;
      seat.connection = connection;

      if (previous && previous.id !== connection.id) {
        previous.send({ type: "replaced" });
        previous.close();
      }

      // The room sends the full view to the newcomer and tells the opponent
      seat.room.join(seat.side, connection);
      return true;
    }

    // He was waiting in the queue with another connection
    const waitingIndex = this.queue.findIndex(
      (c) => c.token === connection.token,
    );
    if (waitingIndex !== -1) {
      const previous = this.queue[waitingIndex];
      this.queue[waitingIndex] = connection;
      previous.send({ type: "replaced" });
      previous.close();
      connection.send({ type: "queued" });
    }

    return false;
  }

  // The player asks for a match
  join(connection: Connection): void {
    if (this.seats.has(connection.token)) {
      connection.send({ type: "error", message: "You are already in a match" });
      return;
    }
    if (this.queue.some((c) => c.token === connection.token)) return;

    this.queue.push(connection);
    if (this.queue.length < 2) return;

    const [first, second] = this.queue.splice(0, 2);
    this.startRoom(first, second);
  }

  // The player cancels the search
  leaveQueue(connection: Connection): void {
    this.queue = this.queue.filter((c) => c.id !== connection.id);
  }

  // A message from a player that is in a match. The side NEVER comes from
  // the message: it is the seat the server gave to the token
  command(connection: Connection, message: unknown): void {
    const seat = this.seats.get(connection.token);
    if (!seat || seat.connection?.id !== connection.id) {
      connection.send({ type: "error", message: "You are not in a match" });
      return;
    }
    seat.room.handleCommand(seat.side, message);
  }

  // The player gives up. Only the connection that holds the seat can do it
  resign(connection: Connection): void {
    const seat = this.seats.get(connection.token);
    if (!seat) {
      // if (!seat || seat.connection?.id !== connection.id) {
      connection.send({ type: "error", message: "You are not in a match" });
      return;
    }
    seat.room.resign(seat.side);
  }

  // A connection dropped (or the player closed the tab)
  disconnect(connection: Connection): void {
    this.leaveQueue(connection);

    const seat = this.seats.get(connection.token);
    // Only the CURRENT connection of the seat counts: when an old connection
    // closes after being replaced, the player did not leave
    if (seat && seat.connection?.id === connection.id) {
      seat.connection = null;
      seat.room.disconnect(seat.side);
    }
  }

  private startRoom(first: Connection, second: Connection): void {
    const firstIsA = (this.options.coinFlip ?? (() => Math.random() < 0.5))();
    const [playerA, playerB] = firstIsA ? [first, second] : [second, first];

    const room = new Room({
      clock: this.options.clock ?? realClock,
      turnTimeoutMs: this.options.turnTimeoutMs,
      reconnectTimeoutMs: this.options.reconnectTimeoutMs,
      onEnd: (end) => {
        // The room is over: free the seats so memory doesn't grow
        this.seats.delete(playerA.token);
        this.seats.delete(playerB.token);
        this.options.onMatchEnded?.(end);
      },
    });

    this.seats.set(playerA.token, { room, side: "TeamA", connection: playerA });
    this.seats.set(playerB.token, { room, side: "TeamB", connection: playerB });

    this.options.onMatchStarted?.([playerA, playerB]);
    room.join("TeamA", playerA);
    room.join("TeamB", playerB);
  }

  // The server is shutting down: nothing keeps running
  close(): void {
    for (const room of this.rooms) room.dispose();
    this.seats.clear();
    this.queue = [];
  }
}
