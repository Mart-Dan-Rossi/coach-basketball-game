import React from "react";
import { Link } from "react-router-dom";
// @ts-ignore
import "../../styles/MainMenu.css";
import { useOnlineGame } from "../../online/useOnlineGame";
import OnlineGame from "./OnlineGame";

const OnlineLobby = () => {
  const { phase, match, status, error, findMatch, cancelSearch, resign } =
    useOnlineGame();

  // While there is a match on screen (also if the connection drops for a
  // moment) the board is shown instead of the menu
  if (
    match &&
    status &&
    (phase === "playing" || phase === "ended" || phase === "offline")
  ) {
    return (
      <OnlineGame
        match={match}
        status={status}
        offline={phase === "offline"}
        error={error}
        onResign={resign}
        onFindAnother={findMatch}
      />
    );
  }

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
