import {
  createMatch,
  executeCommand,
  getInitialPlayerStatsOnCreation,
  type Match,
  type MatchEnd,
  type RoomStatus,
  type ServerMessage,
  type TeamName,
} from "@basket/shared";

// A clock that can be replaced in tests, so nobody has to wait 60 real seconds
export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => {
    const handle = setTimeout(fn, ms);
    // A pending timer must never keep the process alive on its own: in
    // production the listening server does that
    handle.unref();
    return handle;
  },
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

// Whatever is on the other side of a player: a socket in production
export interface RoomClient {
  send(message: ServerMessage): void;
}

export type RoomOptions = {
  clock?: Clock;
  turnTimeoutMs?: number; // idle time before the server acts for a player
  reconnectTimeoutMs?: number; // disconnected time before forfeiting
  onEnd?: (end: MatchEnd) => void;
};

const SIDES: TeamName[] = ["TeamA", "TeamB"];
const other = (side: TeamName): TeamName =>
  side === "TeamA" ? "TeamB" : "TeamA";

const genericTeam = () =>
  ["1", "2", "3", "4", "5"].map((position) =>
    getInitialPlayerStatsOnCreation(position),
  );

export class Room {
  readonly match: Match;

  private readonly clock: Clock;
  private readonly turnTimeoutMs: number;
  private readonly reconnectTimeoutMs: number;
  private readonly onEnd?: (end: MatchEnd) => void;

  private clients: Record<TeamName, RoomClient | null> = {
    TeamA: null,
    TeamB: null,
  };
  // How many narration lines each client already has (-1: nothing yet)
  private knownNarration: Record<TeamName, number> = { TeamA: -1, TeamB: -1 };

  private turnTimer: unknown = null;
  private deadline: number | null = null;

  private reconnectTimer: Record<TeamName, unknown> = {
    TeamA: null,
    TeamB: null,
  };
  private reconnectDeadline: Record<TeamName, number | null> = {
    TeamA: null,
    TeamB: null,
  };

  private end: MatchEnd | null = null;

  // Grows with every change of the match, so a client can ignore duplicated updates
  private version = 0;

  private lastAutoAction: { side: TeamName; version: number } | null = null;

  constructor(options: RoomOptions = {}) {
    this.clock = options.clock ?? realClock;
    this.turnTimeoutMs = options.turnTimeoutMs ?? 60_000;
    this.reconnectTimeoutMs = options.reconnectTimeoutMs ?? 200_000;
    this.onEnd = options.onEnd;

    this.match = createMatch(genericTeam(), genericTeam());
    this.match.start();
    this.armTurnTimer();
  }

  // A player arrives, or comes back after a disconnection
  join(side: TeamName, client: RoomClient): void {
    this.clients[side] = client;
    this.knownNarration[side] = -1; // the newcomer gets the whole narration
    this.clearReconnectTimer(side);

    this.sendUpdate(side);
    this.sendUpdate(other(side)); // the opponent learns that he is back
  }

  disconnect(side: TeamName): void {
    if (this.end || !this.clients[side]) return;

    this.clients[side] = null;
    this.reconnectDeadline[side] = this.clock.now() + this.reconnectTimeoutMs;
    this.reconnectTimer[side] = this.clock.setTimeout(
      () => this.finish({ winner: other(side), reason: "forfeit" }),
      this.reconnectTimeoutMs,
    );

    this.sendUpdate(other(side));
  }

  // A player gives up: the opponent wins
  resign(side: TeamName): void {
    if (this.end) return;
    this.finish({ winner: other(side), reason: "resigned" });
  }

  // The only way a client changes the match
  handleCommand(side: TeamName, raw: unknown): void {
    const client = this.clients[side];
    if (!client) return;

    if (this.end) {
      client.send({ type: "error", message: "The match is over" });
      return;
    }

    try {
      executeCommand(this.match, side, raw);
    } catch (error) {
      // A rejected command changes nothing, not even the idle counter
      client.send({
        type: "error",
        message: error instanceof Error ? error.message : "Unexpected error",
      });
      return;
    }

    this.afterChange();
  }

  // Stops every timer without telling anybody (the server is shutting down)
  dispose(): void {
    this.clearTurnTimer();
    for (const side of SIDES) this.clearReconnectTimer(side);
  }

  private afterChange(): void {
    this.version++;

    if (this.match.gameOver) {
      const { points: a } = this.match.teamA.stats;
      const { points: b } = this.match.teamB.stats;
      this.finish({
        // The leader wins; with a tie, nobody does
        winner: a === b ? null : a > b ? "TeamA" : "TeamB",
        reason: "finished",
      });
      return;
    }

    this.armTurnTimer();
    if (!this.end) this.broadcast();
  }

  private armTurnTimer(): void {
    this.clearTurnTimer();

    if (!this.match.getPendingTeam()) {
      // The match is not over and nobody has to act: it is stuck
      console.error("Room stuck: nobody has to act");
      this.finish({ winner: null, reason: "error" });
      return;
    }

    this.deadline = this.clock.now() + this.turnTimeoutMs;
    this.turnTimer = this.clock.setTimeout(
      () => this.onTurnTimeout(),
      this.turnTimeoutMs,
    );
  }

  private onTurnTimeout(): void {
    this.turnTimer = null;

    // Who has to act is decided NOW, not when the timer was armed
    const side = this.match.getPendingTeam();
    if (!side) {
      this.finish({ winner: null, reason: "error" });
      return;
    }

    try {
      this.autoAction(side);
      this.lastAutoAction = { side, version: this.version + 1 };
    } catch (error) {
      console.error("The automatic action failed", error);
      this.finish({ winner: null, reason: "error" });
      return;
    }

    this.afterChange();
  }

  // What the server does for a player that did not act in time
  private autoAction(side: TeamName): void {
    if (this.match.getActivePlayer()) {
      executeCommand(this.match, side, { type: "endTurn" });
      return;
    }

    // Nobody is acting yet: there is no turn to end, so a player is selected
    const team = side === "TeamA" ? this.match.teamA : this.match.teamB;
    const player = team.players.find(
      (p) => p.playerHaveTurn && !p.playerSelected,
    );
    if (!player) throw new Error(`${side} has nobody to select`);

    executeCommand(this.match, side, {
      type: "selectPlayer",
      position: player.position,
    });
  }

  private finish(end: MatchEnd): void {
    if (this.end) return;

    this.end = end;
    this.clearTurnTimer();
    for (const side of SIDES) this.clearReconnectTimer(side);

    this.broadcast();
    this.onEnd?.(end);
  }

  private clearTurnTimer(): void {
    if (this.turnTimer !== null) this.clock.clearTimeout(this.turnTimer);
    this.turnTimer = null;
    this.deadline = null;
  }

  private clearReconnectTimer(side: TeamName): void {
    if (this.reconnectTimer[side] !== null) {
      this.clock.clearTimeout(this.reconnectTimer[side]);
    }
    this.reconnectTimer[side] = null;
    this.reconnectDeadline[side] = null;
  }

  private broadcast(): void {
    for (const side of SIDES) this.sendUpdate(side);
  }

  private sendUpdate(side: TeamName): void {
    const client = this.clients[side];
    if (!client) return;

    const view = this.match.toClientView(side, this.knownNarration[side]);
    this.knownNarration[side] = view.narrationTotal;

    client.send({ type: "update", view, status: this.statusFor(side) });
  }

  private statusFor(side: TeamName): RoomStatus {
    const pending = this.end ? null : this.match.getPendingTeam();
    const opponent = other(side);

    return {
      you: side,
      waitingFor: pending,
      youMustAct: pending === side,
      deadline: pending ? this.deadline : null,
      opponentConnected: this.clients[opponent] !== null,
      opponentReconnectDeadline: this.reconnectDeadline[opponent],
      ended: this.end,
      version: this.version,
      // The server's own clock: deadline and opponentReconnectDeadline are on
      // it too, so the client only needs the difference between them
      serverNow: this.clock.now(),
      autoAction: this.lastAutoAction,
    };
  }
}
