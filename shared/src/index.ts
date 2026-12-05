export const GAME_NAME = "Coach Basketball Game";

export function ping(): string {
  return "pong desde shared";
}

export * from "./entities/match.js";
export * from "./entities/players.js";
export * from "./entities/team.js";
export * from "./entities/myInterfaces.js";
export * from "./entities/matchFactory.js";
export * from "./utilities/exportableFunctions.js";
export * from "./entities/commands.js";
export * from "./protocol.js";
