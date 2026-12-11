import type { Match } from "./match.js";
import type { Coordinate, WaitType } from "./myInterfaces.js";
import {
  boardXDimentions,
  boardYDimentions,
} from "../utilities/exportableFunctions.js";

// Everything a client can ask for. The team is NOT part of the command: the
// server decides it from the socket, so nobody can act for the other team
export type GameCommand =
  | { type: "selectPlayer"; position: string }
  | { type: "move"; mode: "move" | "dribbling"; dx: number; dy: number }
  | { type: "pass"; receiver: Coordinate }
  | { type: "stealAttempt" }
  | { type: "wait"; waitType: WaitType }
  | { type: "shoot" }
  | { type: "endTurn" };

const POSITIONS = ["1", "2", "3", "4", "5"];
const WAIT_TYPES: WaitType[] = [
  "overwhelmingWaiting",
  "withCaution",
  "withoutTheBall",
  "tripleThreat",
];

function isInteger(value: unknown): value is number {
  // Number.isInteger rejects NaN, Infinity and decimals
  return typeof value === "number" && Number.isInteger(value);
}

// Checks the shape of anything that comes from outside and returns a clean
// command, built from scratch (unknown extra properties are dropped)
export function parseCommand(input: unknown): GameCommand {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("Invalid command: it must be an object");
  }

  const raw = input as Record<string, unknown>;

  switch (raw.type) {
    case "selectPlayer": {
      if (
        typeof raw.position !== "string" ||
        !POSITIONS.includes(raw.position)
      ) {
        throw new Error("Invalid command: position must be '1' to '5'");
      }
      return { type: "selectPlayer", position: raw.position };
    }

    case "move": {
      if (raw.mode !== "move" && raw.mode !== "dribbling") {
        throw new Error("Invalid command: mode must be 'move' or 'dribbling'");
      }
      const { dx, dy } = raw;
      if (
        !isInteger(dx) ||
        !isInteger(dy) ||
        Math.abs(dx) > 1 ||
        Math.abs(dy) > 1 ||
        (dx === 0 && dy === 0)
      ) {
        throw new Error(
          "Invalid command: dx and dy must be -1, 0 or 1, not both 0",
        );
      }
      return { type: "move", mode: raw.mode, dx, dy };
    }

    case "pass": {
      const r = raw.receiver;
      if (
        !Array.isArray(r) ||
        r.length !== 2 ||
        !isInteger(r[0]) ||
        !isInteger(r[1]) ||
        r[0] < 1 ||
        r[0] > boardXDimentions ||
        r[1] < 1 ||
        r[1] > boardYDimentions
      ) {
        throw new Error(
          "Invalid command: receiver must be a tile inside the board",
        );
      }
      return { type: "pass", receiver: [r[0], r[1]] };
    }

    case "wait": {
      if (!WAIT_TYPES.includes(raw.waitType as WaitType)) {
        throw new Error("Invalid command: unknown waitType");
      }
      return { type: "wait", waitType: raw.waitType as WaitType };
    }

    case "stealAttempt":
      return { type: "stealAttempt" };
    case "shoot":
      return { type: "shoot" };
    case "endTurn":
      return { type: "endTurn" };

    default:
      throw new Error("Invalid command: unknown type");
  }
}

// The only door through which a client can change a match
export function executeCommand(
  match: Match,
  side: "TeamA" | "TeamB",
  input: unknown,
): void {
  if (side !== "TeamA" && side !== "TeamB") throw new Error("Invalid team");
  if (match.gameOver) throw new Error("The match is over");

  const command = parseCommand(input);

  switch (command.type) {
    case "selectPlayer":
      return match.selectPlayer(side, command.position);
    case "move":
      return match.movePlayer(side, command.mode, command.dx, command.dy);
    case "pass":
      return match.passBall(side, command.receiver);
    case "stealAttempt":
      return match.stealAttempt(side);
    case "wait":
      return match.wait(side, command.waitType);
    case "shoot":
      return match.shoot(side);
    case "endTurn":
      return match.endTurn(side);
  }
}

// The methods the screen uses to act. A Match has all of them (local game);
// in the online game this translator has them and sends a command instead.
// The team is never part of the message: the server knows who is who
export type MatchActions = Pick<
  Match,
  | "selectPlayer"
  | "movePlayer"
  | "passBall"
  | "stealAttempt"
  | "wait"
  | "shoot"
  | "endTurn"
>;

export function createCommandActions(
  send: (command: GameCommand) => void,
): MatchActions {
  return {
    selectPlayer: (_side, position) => send({ type: "selectPlayer", position }),
    movePlayer: (_side, mode, dx, dy) => send({ type: "move", mode, dx, dy }),
    passBall: (_side, receiver) => send({ type: "pass", receiver }),
    stealAttempt: () => send({ type: "stealAttempt" }),
    wait: (_side, waitType) => send({ type: "wait", waitType }),
    shoot: () => send({ type: "shoot" }),
    endTurn: () => send({ type: "endTurn" }),
  };
}
