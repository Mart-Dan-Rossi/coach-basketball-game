import { useEffect, useRef } from "react";
import toast from "react-hot-toast";
import type { RoomStatus } from "@basket/shared";
import { secondsLeft } from "./useCountdown";

// Fixed ids: showing a toast with the same id updates it instead of stacking
const OPPONENT_TURN = "online-opponent-turn";
const OPPONENT_AWAY = "online-opponent-away";
const OFFLINE = "online-offline";
const AUTO_ACTION = "online-auto-action";
const OPPONENT_BACK = "online-opponent-back";

// How many seconds before the deadline the opponent's countdown is shown
const SHOW_OPPONENT_TURN_FROM = 10;

// The notices of the online game. `now` ticks while the game is on screen
export function useOnlineNotices(
  status: RoomStatus,
  receivedAt: number,
  now: number,
  offline: boolean,
): void {
  const lastAutoVersion = useRef<number | null>(null);
  const wasAway = useRef(false);

  const turnSeconds = secondsLeft(
    status.deadline,
    status.serverNow,
    receivedAt,
    now,
  );
  const awaySeconds = secondsLeft(
    status.opponentReconnectDeadline,
    status.serverNow,
    receivedAt,
    now,
  );

  // The opponent is about to run out of time
  const showOpponentTurn =
    !status.ended &&
    !offline &&
    !status.youMustAct &&
    status.opponentConnected &&
    turnSeconds !== null &&
    turnSeconds <= SHOW_OPPONENT_TURN_FROM;

  useEffect(() => {
    if (showOpponentTurn) {
      toast(`Opponent's turn: ${turnSeconds} s left`, {
        id: OPPONENT_TURN,
        icon: "⏳",
        duration: Infinity,
      });
    } else {
      toast.dismiss(OPPONENT_TURN);
    }
  }, [showOpponentTurn, turnSeconds]);

  // The opponent left
  const opponentAway = !status.ended && !status.opponentConnected;

  useEffect(() => {
    if (opponentAway) {
      wasAway.current = true;
      toast(
        awaySeconds !== null
          ? `The opponent is disconnected. They lose the match in ${awaySeconds} s`
          : "The opponent is disconnected",
        { id: OPPONENT_AWAY, icon: "📡", duration: Infinity },
      );
    } else {
      toast.dismiss(OPPONENT_AWAY);
      if (wasAway.current && !status.ended) {
        toast("The opponent is back", {
          id: OPPONENT_BACK,
          icon: "✅",
          duration: 3000,
        });
      }
      wasAway.current = false;
    }
  }, [opponentAway, awaySeconds, status.ended]);

  // This browser lost its connection
  useEffect(() => {
    if (offline) {
      toast.error("Connection lost. Reconnecting...", {
        id: OFFLINE,
        duration: Infinity,
      });
    } else {
      toast.dismiss(OFFLINE);
    }
  }, [offline]);

  // The server acted for a player that ran out of time
  const auto = status.autoAction;
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      // What happened before this screen was opened is not news
      firstRender.current = false;
      lastAutoVersion.current = auto?.version ?? null;
      return;
    }
    if (!auto || auto.version === lastAutoVersion.current) return;
    lastAutoVersion.current = auto.version;

    toast(
      auto.side === status.you
        ? "Time ran out: the server acted for you"
        : "Time ran out for the opponent: the server acted for them",
      { id: AUTO_ACTION, icon: "⏱️", duration: 4000 },
    );
  }, [auto, status.you]);

  // Leaving the game must not leave notices on screen
  useEffect(() => {
    return () => {
      toast.dismiss(OPPONENT_TURN);
      toast.dismiss(OPPONENT_AWAY);
      toast.dismiss(OFFLINE);
    };
  }, []);
}
