import type { Match, TeamName } from "@basket/shared";

function pick<T>(items: T[]): T {
  if (items.length === 0) throw new Error("The bot has no option to play");
  return items[Math.floor(Math.random() * items.length)];
}

// A random valid message, decided ONLY from what the client can see
export function randomMessage(match: Match, side: TeamName): unknown {
  const team = side === "TeamA" ? match.teamA : match.teamB;
  const active = match.getActivePlayer();

  if (!active) {
    return pick(
      team.players
        .filter((p) => p.playerHaveTurn && !p.playerSelected)
        .map((p) => ({ type: "selectPlayer", position: p.position })),
    );
  }

  const options: unknown[] = [];
  for (const action of match.getAvailableActions()) {
    switch (action) {
      case "move":
      case "dribbling":
        for (const dx of [-1, 0, 1]) {
          for (const dy of [-1, 0, 1]) {
            if (match.canMoveBy(active, dx, dy)) {
              options.push({ type: "move", mode: action, dx, dy });
            }
          }
        }
        break;
      case "pass":
        for (const mate of team.players) {
          if (mate !== active) {
            options.push({
              type: "pass",
              receiver: [mate.ubicationX, mate.ubicationY],
            });
          }
        }
        break;
      case "stealAttempt":
        options.push({ type: "stealAttempt" });
        break;
      case "overwhelmingWaiting":
      case "withCaution":
      case "withoutTheBall":
      case "tripleThreat":
        options.push({ type: "wait", waitType: action });
        break;
      case "shoot":
        options.push({ type: "shoot" });
        break;
      case "endTurn":
        break;
    }
  }
  return options.length > 0 && Math.random() < 0.85
    ? pick(options)
    : { type: "endTurn" };
}
