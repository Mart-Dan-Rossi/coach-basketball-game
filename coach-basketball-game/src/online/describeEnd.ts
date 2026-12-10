import type { RoomStatus } from "@basket/shared";

export function describeEnd(status: RoomStatus): string {
  const { ended, you } = status;
  if (!ended) return "";

  if (ended.winner === null) return "Draw";

  const won = ended.winner === you;
  if (ended.reason === "resigned") {
    return won ? "You won: the opponent resigned" : "You resigned";
  }
  if (ended.reason === "forfeit") {
    return won
      ? "You won: the opponent left the match"
      : "You lost: you were disconnected for too long";
  }
  return won ? "You won!" : "You lost";
}