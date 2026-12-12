import React, { useContext, useEffect } from "react";
import type { Match, MatchActions, RoomStatus } from "@basket/shared";
import { GameContext } from "../../context/GameContext";
import MatchInfo from "../game-started/MatchInfo";
import Gameboard from "../gameboard/Gameboard";
import MatchActionsContainer from "../game-started/MatchActionsContainer";
import { describeEnd } from "../../online/describeEnd";
//@ts-ignore
import "../../styles/GameContainer.css";
//@ts-ignore
import "../../styles/OnlineGame.css";
import { Link } from "react-router-dom";
import { secondsLeft, useNow } from "../../online/useCountdown";

interface Props {
  match: Match;
  status: RoomStatus;
  offline: boolean;
  pending: boolean;
  actions: MatchActions;
  onResign: () => void;
  receivedAt: number;
  onFindAnother: () => void;
}

const OnlineGame = ({
  match,
  status,
  offline,
  pending,
  actions,
  onResign,
  receivedAt,
  onFindAnother,
}: Props) => {
  const {
    setActionConfirmed,
    setActivateConfirmButton,
    setFinalisingAction,
    setPlayerClikedTeamA,
    setPlayerClikedTeamB,
    setTileClicked,
  } = useContext(GameContext);

  // The player can only act on his own turn, with nothing in flight
  const canAct = status.youMustAct && !status.ended && !offline;

  const showTimers = !status.ended && !offline;
  const now = useNow(showTimers);
  const turnSeconds = showTimers
    ? secondsLeft(status.deadline, status.serverNow, receivedAt, now)
    : null;
  const opponentSeconds = showTimers
    ? secondsLeft(
        status.opponentReconnectDeadline,
        status.serverNow,
        receivedAt,
        now,
      )
    : null;
  const urgent = status.youMustAct && turnSeconds !== null && turnSeconds <= 10;

  // The context is shared with the local game, and a selection made on a
  // match that has changed is stale. The version grows with every change of
  // the match (not when the opponent connects or leaves)
  useEffect(() => {
    setActionConfirmed(() => "");
    setActivateConfirmButton(() => false);
    setFinalisingAction(() => false);
    setPlayerClikedTeamA(() => [0, 0]);
    setPlayerClikedTeamB(() => [0, 0]);
    setTileClicked(() => [0, 0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.version]);

  // Leaving the online game must not leave anything selected for the local one
  useEffect(() => {
    return () => {
      setActionConfirmed(() => "");
      setActivateConfirmButton(() => false);
      setFinalisingAction(() => false);
      setPlayerClikedTeamA(() => [0, 0]);
      setPlayerClikedTeamB(() => [0, 0]);
      setTileClicked(() => [0, 0]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clicks on the board and the buttons are stopped before they reach the
  // components when the player can't act. Hovering and Stats still work
  const blockControls = (event: React.MouseEvent): void => {
    if (canAct && !pending) return;

    const target = event.target as HTMLElement;
    if (target.closest("#gameboard, .actions-container, .confirm-button")) {
      event.stopPropagation();
    }
  };

  return (
    <>
      {status.ended && (
        <Link to={"/"}>
          <div className="back-container">
            <div className="back-button-container">
              <svg
                className="arrow-go-left back-button"
                width="16"
                height="21"
                viewBox="0 0 16 21"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M1.3776 9.14146C1.24392 9.23256 1.13439 9.35479 1.05844 9.49762C0.982489 9.64046 0.9424 9.79961 0.941624 9.96138C0.940847 10.1231 0.979406 10.2827 1.05398 10.4262C1.12855 10.5698 1.23691 10.6931 1.3697 10.7854L14.3263 19.8477C14.4758 19.9526 14.6511 20.0146 14.8333 20.0268C15.0155 20.0391 15.1975 20.0011 15.3596 19.9172C15.5218 19.8332 15.6578 19.7065 15.7529 19.5506C15.8481 19.3948 15.8987 19.2159 15.8993 19.0333L15.9857 1.03349C15.9858 0.851337 15.9363 0.672591 15.8424 0.516481C15.7485 0.360372 15.6139 0.232803 15.4529 0.147496C15.292 0.0621879 15.1108 0.0223684 14.929 0.0323194C14.7471 0.0422703 14.5713 0.101615 14.4207 0.203972L1.3776 9.14146Z"
                  fill="#050259"
                ></path>
              </svg>
            </div>
            <span>Back</span>
          </div>
        </Link>
      )}
      <div className="online-bar">
        <span>You are {status.you}</span>
        <span role="status" aria-live="polite">
          {status.ended
            ? "Match over"
            : status.youMustAct
              ? "Your turn"
              : "Waiting for the opponent"}
        </span>
        {turnSeconds !== null && (
          <span role="timer" className={urgent ? "online-urgent" : ""}>
            {status.youMustAct
              ? `${turnSeconds} s left to act${urgent ? " - hurry up!" : ""}`
              : `${turnSeconds} s left for the opponent`}
          </span>
        )}
        {!status.opponentConnected && !status.ended && (
          <span>
            <span role="status">The opponent is disconnected.</span>{" "}
            {opponentSeconds !== null && (
              <span role="timer">
                They lose the match in {opponentSeconds} s.
              </span>
            )}
          </span>
        )}
        {offline && <span>Connection lost. Reconnecting...</span>}
        {!status.ended && (
          <button
            onClick={() => {
              if (window.confirm("Do you really want to resign?")) onResign();
            }}
          >
            Resign
          </button>
        )}
      </div>

      {status.ended && (
        <div className="online-result">
          <span>{describeEnd(status)}</span>
          <span>
            TeamA {match.teamA.stats.points} - {match.teamB.stats.points} TeamB
          </span>
          <button onClick={onFindAnother}>Find another match</button>
        </div>
      )}

      <div className="game-container" onClickCapture={blockControls}>
        <MatchInfo match={match} />
        <Gameboard match={match} setMatchState={() => {}} actions={actions} />
        <MatchActionsContainer
          match={match}
          setMatchState={() => {}}
          actions={actions}
          pending={pending}
          canAct={canAct}
        />
      </div>
    </>
  );
};

export default OnlineGame;
