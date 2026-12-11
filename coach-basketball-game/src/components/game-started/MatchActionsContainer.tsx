import React from "react";
import { useContext, useState, useEffect } from "react";
import { GameContext } from "../../context/GameContext";
//@ts-ignore
import "../../styles/MatchActionsContainer.css";
import { ActionId, WaitType } from "@basket/shared";
import { Match } from "@basket/shared";
import GameStatsModal from "./GameStatsModal";
import toast from "react-hot-toast";
import { runCommand } from "../../utilities/runCommand";
import type { MatchActions } from "@basket/shared";

interface Props {
  match: Match;
  setMatchState: (newMatchState: Match, action: string) => void;
  actions?: MatchActions;
  // Online: a command was sent and the server hasn't answered yet
  pending?: boolean;
  // Online: false when it's the opponent's turn
  canAct?: boolean;
}

const MatchActionsContainer = ({
  match,
  setMatchState,
  actions: actionsProp,
  pending = false,
  canAct = true,
}: Props) => {
  const actions: MatchActions = actionsProp ?? match;
  const {
    activateConfirmButton,
    setFinalisingAction,
    setActivateConfirmButton,
    confirmButtonHandler,
    setConfirmButtonHandler,
    setActionConfirmed,
    actionConfirmed,
  } = useContext(GameContext);

  let matchCopy = match;

  const [moveButtonSelected, setMoveButtonSelected] = useState(false);
  const [stealAttemptButtonSelected, setStealAttemptButtonSelected] =
    useState(false);
  const [
    interceptPassAttemptButtonSelected,
    setInterceptPassAttemptButtonSelected,
  ] = useState(false);
  const [waitPressingButtonSelected, setOverwhelmingWaitingButtonSelected] =
    useState(false);
  const [waitCarefullyButtonSelected, setWaitWithCautionButtonSelected] =
    useState(false);
  const [passButtonSelected, setPassButtonSelected] = useState(false);
  const [dribblingButtonSelected, setDribblingButtonSelected] = useState(false);
  const [
    waitWithoutTheBallButtonSelected,
    setWaitWithoutTheBallButtonSelected,
  ] = useState(false);
  const [tripleThreatButtonSelected, setTripleThreatButtonSelected] =
    useState(false);
  const [shootButtonSelected, setShootButtonSelected] = useState(false);
  const [endTurnButtonSelected, setEndTurnButtonSelected] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {}, [match.narration]);

  const available = match.getAvailableActions();

  const activeSide = match.getActivePlayer()?.team;

  const hideAll =
    !canAct ||
    pending ||
    actionConfirmed === "move" ||
    actionConfirmed === "dribbling" ||
    actionConfirmed === "pass";

  const isShown = (id: ActionId): boolean => !hideAll && available.includes(id);

  const allActionsButtons = {
    MOVE_BUTTON: {
      id: 0,
      text: "Move",
      showState: isShown("move"),
      selectedState: moveButtonSelected,
      selectedSetter: setMoveButtonSelected,
      actionFunction: handleMove,
    },
    STEAL_ATTEMPT_BUTTON: {
      id: 1,
      text: "Steal attempt",
      showState: isShown("stealAttempt"),
      selectedState: stealAttemptButtonSelected,
      selectedSetter: setStealAttemptButtonSelected,
      actionFunction: handleStealAttempt,
    },
    // INTERCEPT_PASS_ATTEMPT_BUTTON: {
    //   id: 2,
    //   text: "Intercept pass attempt",
    //   showState: isShown("interceptPassAttempt"),
    //   selectedState: interceptPassAttemptButtonSelected,
    //   selectedSetter: setInterceptPassAttemptButtonSelected,
    //   actionFunction: handleInterceptPassAttempt,
    // },
    OVERWHELING_WAITING_BUTTON: {
      id: 3,
      text: "Overwhelming waiting",
      showState: isShown("overwhelmingWaiting"),
      selectedState: waitPressingButtonSelected,
      selectedSetter: setOverwhelmingWaitingButtonSelected,
      actionFunction: () => handleWait("overwhelmingWaiting"),
    },
    WAIT_WITH_CAUTION_BUTTON: {
      id: 4,
      text: "Wait with caution",
      showState: isShown("withCaution"),
      selectedState: waitCarefullyButtonSelected,
      selectedSetter: setWaitWithCautionButtonSelected,
      actionFunction: () => handleWait("withCaution"),
    },
    PASS_BUTTON: {
      id: 5,
      text: "Pass",
      showState: isShown("pass"),
      selectedState: passButtonSelected,
      selectedSetter: setPassButtonSelected,
      actionFunction: handlePass,
    },
    DRIBBLING_BUTTON: {
      id: 6,
      text: "Dribbling",
      showState: isShown("dribbling"),
      selectedState: dribblingButtonSelected,
      selectedSetter: setDribblingButtonSelected,
      actionFunction: handleDribbling,
    },
    WAIT_WITHOUT_THE_BALL_BUTTON: {
      id: 7,
      text: "Wait without the ball",
      showState: isShown("withoutTheBall"),
      selectedState: waitWithoutTheBallButtonSelected,
      selectedSetter: setWaitWithoutTheBallButtonSelected,
      actionFunction: () => handleWait("withoutTheBall"),
    },
    TRIPLE_THREAT_BUTTON: {
      id: 8,
      text: "Triple threat",
      showState: isShown("tripleThreat"),
      selectedState: tripleThreatButtonSelected,
      selectedSetter: setTripleThreatButtonSelected,
      actionFunction: () => handleWait("tripleThreat"),
    },
    SHOOT_BUTTON: {
      id: 9,
      text: "Shoot",
      showState: isShown("shoot"),
      selectedState: shootButtonSelected,
      selectedSetter: setShootButtonSelected,

      actionFunction: handleShot,
    },
    END_TURN_BUTTON: {
      id: 10,
      text: "End turn",
      showState: isShown("endTurn"),
      selectedState: endTurnButtonSelected,
      selectedSetter: setEndTurnButtonSelected,
      actionFunction: handleEndTurn,
    },
  };

  function handleMove(): void {
    setActionConfirmed(() => "move");
    setFinalisingAction(() => true);
    setMoveButtonSelected(() => false);
  }

  function handleStealAttempt(): void {
    if (!activeSide) return;

    setActionConfirmed(() => "stealAttempt");

    runCommand(
      () => actions.stealAttempt(activeSide),
      "while handling steal attempt",
    );

    setMatchState(match, "Steal attempt");
  }

  function handleInterceptPassAttempt(): void {
    setActionConfirmed(() => "interceptPassAttempt");
  }

  function handlePass(): void {
    setActionConfirmed(() => "pass");
    setFinalisingAction(() => true);
  }

  function handleDribbling(): void {
    setActionConfirmed(() => "dribbling");
    setFinalisingAction(() => true);
    setDribblingButtonSelected(() => false);
  }

  function handleWait(type: WaitType): void {
    if (!activeSide) return;

    setActionConfirmed(() => type);

    // setWaitWithCautionButtonSelected(() => false);
    // setOverwhelmingWaitingButtonSelected(() => false);
    // setWaitWithoutTheBallButtonSelected(() => false);
    // setTripleThreatButtonSelected(() => false);

    runCommand(
      () => actions.wait(activeSide, type),
      `while handling ${type} wait`,
    );

    setMatchState(matchCopy, `Handle ${type} wait`);

    // setActivePlayer(() => matchCopy.getActivePlayer());
  }

  function handleShot(): void {
    if (!activeSide) return;

    setActionConfirmed(() => "end turn");
    setShootButtonSelected(() => false);
    setEndTurnButtonSelected(() => false);

    runCommand(() => actions.shoot(activeSide), "while handling shot");

    setMatchState(match, "Shoot");
  }

  function handleEndTurn(): void {
    if (!activeSide) return;

    setActionConfirmed(() => "end turn");

    setEndTurnButtonSelected(() => false);

    runCommand(() => actions.endTurn(activeSide), `while handling end turn`);
    setMatchState(matchCopy, `Handle end turn`);
  }

  function clickActionButtonHandler(
    previousValueOfThisActionState: boolean,
    setter: React.Dispatch<React.SetStateAction<boolean>>,
    actionFunction: (match: Match) => void,
  ): () => void {
    return () => {
      previousValueOfThisActionState
        ? setActivateConfirmButton(() => false)
        : setActivateConfirmButton(() => true);

      let actionContent = Object.values(allActionsButtons);

      for (let i = 0; i < actionContent.length; i++) {
        actionContent[i].selectedSetter(false);
      }

      setter(!previousValueOfThisActionState);

      setConfirmButtonHandler(() => actionFunction);
    };
  }

  function clickStatsButtonHandler(): void {
    setIsModalOpen(true);
  }

  return (
    <div>
      <div className="match-actions-container">
        <div className="header-container">
          <div className="stats-button">
            <button onClick={clickStatsButtonHandler}>Stats</button>
          </div>
          <h4>Actions</h4>
          <span>
            {canAct && match.getActivePlayer()
              ? `Points left: ${match.getActivePlayer()?.actionPoints}`
              : ""}
          </span>
        </div>

        <div className="actions-container">
          {Object.values(allActionsButtons).map((action) => {
            return (
              <div
                className={action.showState ? "" : "display-none"}
                key={action.text}
              >
                {action.showState && (
                  <button
                    onClick={clickActionButtonHandler(
                      action.selectedState,
                      action.selectedSetter,
                      action.actionFunction,
                    )}
                    className={action.selectedState ? "selected" : ""}
                  >
                    {action.text}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <button
          onClick={
            pending
              ? undefined
              : activateConfirmButton
                ? () => {
                    confirmButtonHandler();
                  }
                : () => {
                    toast("Select action first");
                  }
          }
          disabled={pending}
          className={
            activateConfirmButton && !pending
              ? "confirm-button"
              : "disabled confirm-button"
          }
        >
          {pending ? (
            <span
              className="online-spinner"
              aria-label="Waiting for the server"
            />
          ) : (
            "Confirm"
          )}
        </button>
      </div>

      <div className="game-narration-container">
        {match.narration.map((string, index) => {
          return <p key={`narrationRow${index}`}>{string}</p>;
        })}
      </div>
      <GameStatsModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        matchState={matchCopy}
      />
    </div>
  );
};

export default MatchActionsContainer;
