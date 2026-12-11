import React from "react";
import { useEffect, useContext } from "react";
import { Team } from "@basket/shared";
//@ts-ignore
import "../../styles/Gameboard.css";
import PlayerImgContainer from "./PlayerImgContainer";
import { GameContext } from "../../context/GameContext";
import { boardXDimentions, boardYDimentions } from "@basket/shared";
import { Player } from "@basket/shared";
import { Match } from "@basket/shared";
import toast from "react-hot-toast";
import { runCommand } from "../../utilities/runCommand";
import { Coordinate } from "@basket/shared";
import type { MatchActions } from "@basket/shared";

interface Props {
  match: Match;
  setMatchState: (newMatchState: Match, action: string) => void;
  // Who executes the commands. Without it the match itself does (local game)
  actions?: MatchActions;
}

function Gameboard({ match, setMatchState, actions: actionsProp }: Props) {
  const actions: MatchActions = actionsProp ?? match;
  const teamA = match.teamA;
  const teamB = match.teamB;

  const activePlayer = match.getActivePlayer();

  const {
    actionConfirmed,
    setActionConfirmed,
    setActivateConfirmButton,
    setConfirmButtonHandler,
    finalisingAction,
    setFinalisingAction,
    tileClicked,
    setTileClicked,
    playerClikedTeamA,
    setPlayerClikedTeamA,
    playerClikedTeamB,
    setPlayerClikedTeamB,
    matchHistoryRef,
  } = useContext(GameContext);

  useEffect(() => {}, [
    playerClikedTeamA,
    playerClikedTeamB,
    match,
    activePlayer,
  ]);

  useEffect(() => {
    function validateTeamUbication(teamIndicator: "A" | "B"): void {
      let team = teamIndicator === "A" ? teamA : teamB;
      let teamNumber = teamIndicator === "A" ? 1 : 2;
      let playersUbications = team.players.map((player) => {
        //The gameboard is rotated
        return [player.ubicationY - 1, player.ubicationX - 1];
      });

      const mismatchFound = playersUbications.some((ubicationScanned) => {
        const numberInGameboard =
          match.gameboard[ubicationScanned[0]][ubicationScanned[1]] !==
          teamNumber;

        return numberInGameboard;
      });

      if (mismatchFound) {
        toast.error(
          "Error: match data and gameboard data mismatch. Check console for more data.",
        );

        console.error(
          "Gameboard:",
          match.gameboard,
          `Team${teamIndicator} positions:`,
          playersUbications,
        );

        console.error(
          "match data and gameboard data mismatch. Check console for more data.",
          matchHistoryRef.current,
        );
      }
    }

    validateTeamUbication("A");
    validateTeamUbication("B");
  }, [match.gameboard]);

  let teamAAnySelected = teamA.isAnyPlayerSelected();
  let teamBAnySelected = teamB.isAnyPlayerSelected();

  function paintPlayerOnThisTileAsSelected(
    team: Team,
    ubicationScaned: number[],
  ): "" | "selected-tile" | "highlighted-tile" {
    const playerOnThisUbication = team.players.find(
      (player) =>
        player.ubicationX === ubicationScaned[0] &&
        player.ubicationY === ubicationScaned[1],
    );

    if (playerOnThisUbication === undefined) return "";

    return playerOnThisUbication?.playerSelected
      ? "selected-tile"
      : playerOnThisUbication?.playerHaveTurn
        ? "highlighted-tile"
        : "";
  }

  function addClassToTileIfNeeded(
    teamNumber: number,
    col: number,
    row: number,
  ):
    | "selected-tile"
    | "highlighted-tile"
    | "selected-tile pointer"
    | "highlighted-tile pointer"
    | "active-tile"
    | "shooter-tile"
    | "not-highlighted"
    | undefined {
    let thisUbication = [col, row];

    if (actionConfirmed != "") {
      if (
        actionConfirmed === "move" ||
        actionConfirmed === "dribbling" ||
        actionConfirmed === "pass"
      ) {
        finalisingAction && setActivateConfirmButton(() => false);
      } else {
        setActivateConfirmButton(() => false);

        let teamASelectedPlayer = match.teamA.getSelectedPlayer();
        let teamBSelectedPlayer = match.teamB.getSelectedPlayer();

        if (!teamASelectedPlayer && !teamBSelectedPlayer) {
        }

        if (col === boardXDimentions && row === boardYDimentions) {
          setActionConfirmed(() => "");
        }
      }

      if (actionConfirmed === "move" || actionConfirmed === "dribbling") {
        if (activePlayer) {
          for (let dx = -1; dx < 2; dx++) {
            for (let dy = -1; dy < 2; dy++) {
              //Don't add class to player tile
              if (activePlayer && !(dx === 0 && dy === 0)) {
                //If the scanned ubication is around the active player
                if (
                  activePlayer.ubicationX &&
                  activePlayer.ubicationX + dx === thisUbication[0] &&
                  activePlayer.ubicationY &&
                  activePlayer.ubicationY + dy === thisUbication[1]
                ) {
                  //The player have more than 1.5 action points and the tile is in the diagonal or less than 1.5 points and the sile is next to the player
                  if (
                    (activePlayer.actionPoints >= 1.5 &&
                      Math.pow(dx, 2) + Math.pow(dy, 2) === 2) ||
                    (activePlayer.actionPoints >= 1 && (dx === 0 || dy === 0))
                  ) {
                    if (teamNumber === 0) {
                      if (
                        tileClicked[0] === thisUbication[0] &&
                        tileClicked[1] === thisUbication[1]
                      ) {
                        return "selected-tile pointer";
                      } else {
                        return "highlighted-tile pointer";
                      }
                    }
                  }
                }
              }
            }
          }
        } else {
          console.error(
            "Active player not found while attempt to move player",
            matchHistoryRef.current,
          );
          toast.error(
            "Error: Active player not found while attempt to move player",
          );
        }
      }

      if (actionConfirmed === "pass") {
        if (activePlayer) {
          if (
            activePlayer.ubicationX === thisUbication[0] &&
            activePlayer.ubicationY === thisUbication[1]
          ) {
            return "active-tile";
          } else if (teamNumber === (activePlayer.team === "TeamA" ? 1 : 2)) {
            if (
              (playerClikedTeamA[0] === col && playerClikedTeamA[1] === row) ||
              (playerClikedTeamB[0] === col && playerClikedTeamB[1] === row)
            ) {
              return "selected-tile";
            } else {
              return "highlighted-tile";
            }
          }
        } else {
          console.error(
            "Active player not found while attempt pass",
            matchHistoryRef.current,
          );
          toast.error("Error: Active player not found while attempt pass");
        }
      }

      if (
        actionConfirmed === "end turn" ||
        actionConfirmed === "overwhelmingWaiting" ||
        actionConfirmed === "withCaution" ||
        actionConfirmed === "withoutTheBall" ||
        actionConfirmed === "tripleThreat"
      ) {
        if (activePlayer) {
          setPlayerClikedTeamA(() => [0, 0]);
          setPlayerClikedTeamB(() => [0, 0]);
        }
      }
    }

    if (teamNumber != 0) {
      let shooter = match.getShooter();

      if (shooter) {
        if (
          shooter.ubicationX === thisUbication[0] &&
          shooter.ubicationY === thisUbication[1]
        ) {
          return "shooter-tile";
        }
      }

      if (
        (playerClikedTeamA[0] === col && playerClikedTeamA[1] === row) ||
        (playerClikedTeamB[0] === col && playerClikedTeamB[1] === row)
      ) {
        return "selected-tile";
      }

      if (teamA.teamTurn && teamNumber === 1) {
        if (teamAAnySelected) {
          paintPlayerOnThisTileAsSelected(teamA, thisUbication);
        } else if (teamA.playerOnThisTileHaveTurnLeft(thisUbication)) {
          return "highlighted-tile";
        }
      } else if (teamB.teamTurn && teamNumber === 2) {
        if (teamBAnySelected) {
          paintPlayerOnThisTileAsSelected(teamB, thisUbication);
        } else if (teamB.playerOnThisTileHaveTurnLeft(thisUbication)) {
          return "highlighted-tile";
        }
      }

      let teamAActivePlayer = teamA.returnActivePlayer();
      let teamBActivePlayer = teamB.returnActivePlayer();

      let teamAActivePlayerUbication = teamAActivePlayer && [
        teamAActivePlayer.ubicationX,
        teamAActivePlayer.ubicationY,
      ];
      let teamBActivePlayerUbication = teamBActivePlayer && [
        teamBActivePlayer.ubicationX,
        teamBActivePlayer.ubicationY,
      ];

      if (
        teamAActivePlayerUbication &&
        teamAActivePlayerUbication[0] === thisUbication[0] &&
        teamAActivePlayerUbication[1] === thisUbication[1]
      ) {
        return "active-tile";
      } else if (
        teamBActivePlayerUbication &&
        teamBActivePlayerUbication[0] === thisUbication[0] &&
        teamBActivePlayerUbication[1] === thisUbication[1]
      ) {
        return "active-tile";
      }

      return "not-highlighted";
    }
  }

  function clickTileHandler(
    teamNumber: number,
    col: number,
    row: number,
  ): () => void {
    if (actionConfirmed === "move" || actionConfirmed === "dribbling") {
      return () => {
        let thisUbication = [col, row];

        if (activePlayer) {
          for (let dx = -1; dx < 2; dx++) {
            for (let dy = -1; dy < 2; dy++) {
              //Don't add class to player tile

              if (!(dx === 0 && dy === 0)) {
                //If the scanned ubication is around the active player
                if (
                  activePlayer.ubicationX &&
                  activePlayer.ubicationX + dx === thisUbication[0] &&
                  activePlayer.ubicationY &&
                  activePlayer.ubicationY + dy === thisUbication[1]
                ) {
                  //The player have more than 1.5 action points and the tile is in the diagonal or less than 1.5 points and the sile is next to the player
                  if (
                    (activePlayer.actionPoints >= 1.5 &&
                      Math.pow(dx, 2) + Math.pow(dy, 2) === 2) ||
                    (activePlayer.actionPoints >= 1 && (dx === 0 || dy === 0))
                  ) {
                    if (teamNumber === 0) {
                      setTileClicked(() => thisUbication);
                      setFinalisingAction(() => false);

                      setConfirmButtonHandler(() => {
                        return () => {
                          actions.movePlayer(
                            activePlayer.team,
                            actionConfirmed,
                            dx,
                            dy,
                          );

                          setActionConfirmed(() => "");

                          setActivateConfirmButton(() => false);
                        };
                      });
                    }

                    setActivateConfirmButton(() => true);
                  }
                }
              }
            }
          }
        } else {
          console.error(
            "Active player not found while clicking tile",
            matchHistoryRef.current,
          );
          toast.error("Error: Active player not found while clicking tile");
        }
      };
    } else if (actionConfirmed === "pass") {
      return () => {
        let thisUbication = [col, row] as Coordinate;

        if (teamNumber === (activePlayer?.team === "TeamA" ? 1 : 2)) {
          let setPlayerClicked =
            teamNumber === 1 ? setPlayerClikedTeamA : setPlayerClikedTeamB;

          setPlayerClicked(() => thisUbication);

          setFinalisingAction(() => false);

          setConfirmButtonHandler(() => {
            return makePass(thisUbication);
          });

          setActivateConfirmButton(() => true);
        }
      };
    } else {
      return () => {
        let thisUbication = [col, row];
        let bothTeams = [teamA, teamB];

        if (teamNumber != 0) {
          bothTeams.forEach((team, index) => {
            let isTeamA = team.name === "TeamA";
            if (teamNumber === index + 1) {
              if (team.teamTurn) {
                let teamPlayerInThisUbication = team.players.find(
                  (p) => p.ubicationX === col && p.ubicationY === row,
                );

                if (teamPlayerInThisUbication) {
                  let clickedPlayerHaveTurnLeft =
                    teamPlayerInThisUbication.playerHaveTurn;

                  if (clickedPlayerHaveTurnLeft) {
                    if (isTeamA) {
                      setPlayerClikedTeamA(() => [col, row]);
                    } else {
                      setPlayerClikedTeamB(() => [col, row]);
                    }

                    if (
                      (isTeamA && !teamAAnySelected) ||
                      (!isTeamA && !teamBAnySelected)
                    ) {
                      setConfirmButtonHandler(
                        () => () =>
                          confirmPlayerSelection(
                            isTeamA ? teamA : teamB,
                            thisUbication,
                            // setActivateConfirmButton,
                            // isTeamA ? teamB : teamA,
                          ),
                      );
                    }

                    setActivateConfirmButton(() => true);
                  }
                } else {
                  console.error(
                    "In clickTileHandler it should find teamPlayerInThisUbication but it doesn't",
                    matchHistoryRef.current,
                  );
                  toast(
                    "Error: In clickTileHandler it should find teamPlayerInThisUbication but it doesn't",
                  );
                }
              }
            }
          });
        }
      };
    }
  }

  function makePass(receiverUbication: Coordinate): () => void {
    return () => {
      const passerSide = match.getActivePlayer()?.team;

      if (!passerSide) {
        toast.error("Error: there is no active player to make the pass");
        return;
      }

      runCommand(
        () => actions.passBall(passerSide, receiverUbication),
        `while handling pass`,
      );

      setPlayerClikedTeamA(() => [0, 0]);
      setPlayerClikedTeamB(() => [0, 0]);

      setActionConfirmed(() => "");

      setMatchState(match, "Make pass");

      setActivateConfirmButton(() => false);
    };
  }

  // function confirmPlayerSelection(
  //   team: Team,
  //   ubicationScaned: number[],
  //   // otherTeam: Team,
  //   setActivateConfirmButton: React.Dispatch<React.SetStateAction<boolean>>,
  // ): void {
  //   let teamStillHaveTurnLeft = false;
  //   team.players.forEach((player) => {
  //     if (!teamStillHaveTurnLeft && player.playerHaveTurn) {
  //       teamStillHaveTurnLeft = player.playerHaveTurn;
  //     }

  //     let playerUbication = [player.ubicationX, player.ubicationY];

  //     if (
  //       playerUbication[0] === ubicationScaned[0] &&
  //       playerUbication[1] === ubicationScaned[1]
  //     ) {
  //       player.setPlayerSelected(true);
  //     }
  //   });

  //   // team.setTeamTurn(false);
  //   // team.setTeamTurnLeft(false);

  //   // let newActivePlayer: Player;

  //   // if (otherTeam.teamTurnLeft) {
  //   //   otherTeam.setTeamTurn(true);
  //   // } else {
  //   //   let teamASelectedPlayer = teamA.returnSelectedPlayer();
  //   //   let teamBSelectedPlayer = teamB.returnSelectedPlayer();

  //   //   if (teamASelectedPlayer && teamBSelectedPlayer) {
  //   //     try {
  //   //       newActivePlayer = compareIniciatives(
  //   //         teamASelectedPlayer,
  //   //         teamBSelectedPlayer,
  //   //         !!teamA.getPlayerWithBall(),
  //   //       );
  //   //       setActivePlayer(() => newActivePlayer);
  //   //       newActivePlayer.setActivePlayer(true);
  //   //       newActivePlayer.setPlayerSelected(false);

  //   //       if (newActivePlayer.team === "TeamA") {
  //   //         setPlayerClikedTeamA(() => [0, 0]);
  //   //       } else {
  //   //         setPlayerClikedTeamB(() => [0, 0]);
  //   //       }
  //   //     } catch (err) {
  //   //       console.error(err, matchHistoryRef.current);
  //   //       toast.error(`${err} in confirmPlayerSelection`);
  //   //     }
  //   //   } else {
  //   //     console.error(
  //   //       "At least 1 selected player was not found while confirming player selection",
  //   //       matchHistoryRef.current,
  //   //     );
  //   //     toast.error(
  //   //       "Error: At least 1 selected player was not found while confirming player selection",
  //   //     );
  //   //   }
  //   // }

  //   setActivateConfirmButton(() => false);
  // }

  function confirmPlayerSelection(team: Team, ubicationScaned: number[]): void {
    const player = team.players.find(
      (p) =>
        p.ubicationX === ubicationScaned[0] &&
        p.ubicationY === ubicationScaned[1],
    );

    if (!player) {
      toast.error(
        "Error: selected player not found while confirming selection",
      );
      return;
    }

    runCommand(
      () => actions.selectPlayer(team.name, player.position),
      "select player",
    );

    const active = match.getActivePlayer();

    if (active) {
      if (active.team === "TeamA") {
        setPlayerClikedTeamA(() => [0, 0]);
      } else {
        setPlayerClikedTeamB(() => [0, 0]);
      }
    }

    setActivateConfirmButton(() => false);
    setMatchState(match, "Select player");
  }

  return (
    <div id="gameboard-container">
      <div id="gameboard">
        {match.gameboard.map((rowContent, rowIndex) => {
          return rowContent.map((player, colIndex) => {
            return (
              <div
                key={`tile-${colIndex + 1}-${rowIndex + 1}`}
                className={`tile ROW${rowIndex + 1} COL${
                  colIndex + 1
                } ${addClassToTileIfNeeded(
                  player,
                  colIndex + 1,
                  rowIndex + 1,
                )}`}
                onClick={clickTileHandler(player, colIndex + 1, rowIndex + 1)}
              >
                {player === 0 ? (
                  <></>
                ) : player === 1 ? (
                  <PlayerImgContainer
                    team={teamA}
                    col={colIndex + 1}
                    row={rowIndex + 1}
                    teamLetterProps={"a"}
                  />
                ) : (
                  <PlayerImgContainer
                    team={teamB}
                    col={colIndex + 1}
                    row={rowIndex + 1}
                    teamLetterProps={"b"}
                  />
                )}
              </div>
            );
          });
        })}
      </div>
    </div>
  );
}

export default Gameboard;
