import React, { useContext, useEffect } from "react";
import type { Match, RoomStatus } from "@basket/shared";
import { GameContext } from "../../context/GameContext";
import MatchInfo from "../game-started/MatchInfo";
import Gameboard from "../gameboard/Gameboard";
import MatchActionsContainer from "../game-started/MatchActionsContainer";
import { describeEnd } from "../../online/describeEnd";
//@ts-ignore
import "../../styles/GameContainer.css";
//@ts-ignore
import "../../styles/OnlineGame.css";

interface Props {
  match: Match;
  status: RoomStatus;
  offline: boolean;
  error: string | null;
  onResign: () => void;
  onFindAnother: () => void;
}

// Step 6.2: read only. The match comes from the server and nothing is sent
const OnlineGame = ({
  match,
  status,
  offline,
  error,
  onResign,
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

  // The context is shared with the local game: whatever it left selected
  // must not show up here
  useEffect(() => {
    setActionConfirmed(() => "");
    setActivateConfirmButton(() => false);
    setFinalisingAction(() => false);
    setPlayerClikedTeamA(() => [0, 0]);
    setPlayerClikedTeamB(() => [0, 0]);
    setTileClicked(() => [0, 0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clicks on the board and on the action buttons are stopped before they
  // reach the components. Hovering still works, and so does the Stats button
  const blockControls = (event: React.MouseEvent): void => {
    const target = event.target as HTMLElement;
    if (target.closest("#gameboard, .actions-container, .confirm-button")) {
      event.stopPropagation();
    }
  };

  return (
    <>
      <div className="online-bar">
        <span>You are {status.you}</span>
        <span>
          {status.ended
            ? "Match over"
            : status.youMustAct
              ? "Your turn"
              : "Waiting for the opponent"}
        </span>
        {!status.opponentConnected && !status.ended && (
          <span>The opponent is disconnected</span>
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

      {error && <p className="online-error">{error}</p>}

      <div className="game-container" onClickCapture={blockControls}>
        <MatchInfo match={match} />
        <Gameboard match={match} setMatchState={() => {}} />
        <MatchActionsContainer match={match} setMatchState={() => {}} />
      </div>
    </>
  );
};

export default OnlineGame;
