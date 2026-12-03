import { isDeepStrictEqual } from "node:util";
import { Match } from "@basket/shared";

type Side = "TeamA" | "TeamB";
const SIDES: Side[] = ["TeamA", "TeamB"];

export function createViewChecker() {
  // What each client has received so far, like a real browser would
  const clientNarration: Record<Side, string[]> = { TeamA: [], TeamB: [] };
  let updates = 0;
  let secretChecks = 0;

  function checkSecretSelection(match: Match): void {
    if (match.getActivePlayer()) return;

    for (const viewer of SIDES) {
      const opponentName: Side = viewer === "TeamA" ? "TeamB" : "TeamA";
      const opponent = opponentName === "TeamA" ? match.teamA : match.teamB;

      const selected = opponent.players.find((p) => p.playerSelected);
      if (!selected) continue;

      const other = opponent.players.find(
        (p) => p !== selected && p.playerHaveTurn,
      );
      if (!other) continue;

      // The same match, but the opponent selected a different player
      const parallel = Match.fromSnapshot(match.toSnapshot());
      const parallelTeam =
        opponentName === "TeamA" ? parallel.teamA : parallel.teamB;
      parallelTeam.players
        .find((p) => p.position === selected.position)!
        .setPlayerSelected(false);
      parallelTeam.players
        .find((p) => p.position === other.position)!
        .setPlayerSelected(true);

      if (
        !isDeepStrictEqual(
          match.toClientView(viewer, 0),
          parallel.toClientView(viewer, 0),
        )
      ) {
        throw new Error(
          `${viewer} can tell which player ${opponentName} selected (${selected.position} or ${other.position})`,
        );
      }
      secretChecks++;
    }
  }

  function check(match: Match): void {
    for (const viewer of SIDES) {
      const view = match.toClientView(viewer, clientNarration[viewer].length);
      const client = Match.fromClientView(view, clientNarration[viewer]);
      clientNarration[viewer] = client.narration;
      updates++;

      if (!isDeepStrictEqual(client.narration, match.narration)) {
        throw new Error(`${viewer}: the narration rebuilt by the client is different`);
      }

      // While somebody is acting everything is public
      if (match.getActivePlayer()) {
        if (!isDeepStrictEqual(client.toSnapshot(), match.toSnapshot())) {
          throw new Error(`${viewer}: the client match differs from the server match`);
        }
        if (
          !isDeepStrictEqual(client.getAvailableActions(), match.getAvailableActions())
        ) {
          throw new Error(`${viewer}: the client sees different available actions`);
        }
      }
    }

    checkSecretSelection(match);
  }

  return {
    check,
    summary: () =>
      `VIEWS: ${updates} client updates rebuilt | ${secretChecks} secret-selection comparisons`,
  };
}