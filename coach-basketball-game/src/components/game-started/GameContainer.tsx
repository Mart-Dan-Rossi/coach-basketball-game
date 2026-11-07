import React, { useRef } from "react";
import Gameboard from "../gameboard/Gameboard";
import { useContext, useEffect, useState } from "react";
import { GameContext } from "../../context/GameContext";
//@ts-ignore
import "../../styles/GameContainer.css";
import MatchInfo from "./MatchInfo";
import MatchActionsContainer from "./MatchActionsContainer";
import { Match } from "../../entities/match";
import { createMatch } from "../../entities/matchFactory";

const GameContainer = () => {
  const { teamAStats, teamBStats, matchHistoryRef } = useContext(GameContext);

  const [matchState, setMatchState] = useState(() =>
    createMatch(
      [
        teamAStats.playerA1Stats,
        teamAStats.playerA2Stats,
        teamAStats.playerA3Stats,
        teamAStats.playerA4Stats,
        teamAStats.playerA5Stats,
      ],
      [
        teamBStats.playerB1Stats,
        teamBStats.playerB2Stats,
        teamBStats.playerB3Stats,
        teamBStats.playerB4Stats,
        teamBStats.playerB5Stats,
      ],
    ),
  );

  const [, setRenderTick] = useState(0);

  const saveMatchSnapshot = (action: string) => {
    matchHistoryRef.current.push({
      action,
      timestamp: Date.now(),
      state: matchState.createSnapshot(),
    });

    if (matchHistoryRef.current.length > 30) {
      matchHistoryRef.current.shift();
    }
  };

  const updateMatchState = (newMatchState: Match, action: string): void => {
    saveMatchSnapshot(action);

    setMatchState(() => newMatchState);

    setRenderTick((t) => t + 1);
  };

  useEffect(() => {
    matchState.start();

    updateMatchState(matchState, "Jump ball");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="game-container">
      <MatchInfo match={matchState} />
      <Gameboard match={matchState} setMatchState={updateMatchState} />
      <MatchActionsContainer
        match={matchState}
        setMatchState={updateMatchState}
      />
    </div>
  );
};

export default GameContainer;
