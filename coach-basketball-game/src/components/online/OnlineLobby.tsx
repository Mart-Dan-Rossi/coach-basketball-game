import React from "react";
import { Link } from "react-router-dom";
// @ts-ignore
import "../../styles/MainMenu.css";
import type { RoomStatus } from "@basket/shared";
import { useOnlineGame } from "../../online/useOnlineGame";

function describeEnd(status: RoomStatus): string {
  const { ended, you } = status;
  if (!ended) return "";

  if (ended.winner === null) return "Draw";

  if (ended.reason === "resigned") {
    return ended.winner === you
      ? "You won: the opponent resigned"
      : "You resigned";
  }

  const won = ended.winner === you;
  if (ended.reason === "forfeit") {
    return won
      ? "You won: the opponent left the match"
      : "You lost: you were disconnected for too long";
  }
  return won ? "You won!" : "You lost";
}

const OnlineLobby = () => {
  const { phase, match, status, error, findMatch, cancelSearch, resign } =
    useOnlineGame();

  return (
    <div className="main-menu">
      <div className="flex-index">
        <div>
          <span className="title">Play online</span>
        </div>

        <main>
          <div className="main-options">
            {phase === "connecting" && <p>Connecting to the server...</p>}
            {phase === "offline" && (
              <p>Connection lost. Trying to reconnect...</p>
            )}
            {phase === "replaced" && (
              <p>This game was opened in another tab or device.</p>
            )}

            {phase === "idle" && (
              <button onClick={findMatch}>Find match</button>
            )}

            {phase === "searching" && (
              <>
                <p>Looking for an opponent...</p>
                <button onClick={cancelSearch}>Cancel</button>
              </>
            )}

            {phase === "playing" && match && status && (
              <>
                <p>Match found! You are {status.you}.</p>
                <p>
                  Quarter {match.quarter} - {match.timeLeft.minutes}:
                  {String(match.timeLeft.seconds).padStart(2, "0")}
                </p>
                <p>
                  TeamA {match.teamA.stats.points} - {match.teamB.stats.points}{" "}
                  TeamB
                </p>
                <p>
                  {status.youMustAct
                    ? "It's your turn"
                    : "Waiting for the opponent"}
                </p>
                {!status.opponentConnected && (
                  <p>The opponent is disconnected.</p>
                )}
                <button
                  onClick={() => {
                    if (window.confirm("Do you really want to resign?"))
                      resign();
                  }}
                >
                  Resign
                </button>
              </>
            )}

            {phase === "ended" && status && (
              <>
                <p>{describeEnd(status)}</p>
                <button onClick={findMatch}>Find another match</button>
              </>
            )}

            {error && <p>{error}</p>}

            <Link to={"/"}>
              <p>Back to the menu</p>
            </Link>
          </div>
        </main>
      </div>
    </div>
  );
};

export default OnlineLobby;
