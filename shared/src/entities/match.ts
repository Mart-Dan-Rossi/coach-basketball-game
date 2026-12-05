import React from "react";
import {
  calculateDefenderPointsInDribbling,
  calculateDefenderPointsInStealAttempt,
  calculateOffensivePlayerBallHandlingPoints,
  calculateRebounder,
  checkTilesThatWillInfluenceInTheCalculations,
  compareIniciatives,
  createInitialGameboard,
  defendersPointsToAvoidFoul,
  defensivePointsFoulInStealAttemptMultiplier,
  findNearestPlayerToPoint,
  getClosestBorderToBall,
  getDefensivePlayersInDribblingAction,
  getDistanceToAPoint,
  getInitialBoard,
  getMaxStatPerPosition,
  getNewTeamsPositions,
  getRangeText,
  getReboundLandingTile,
  isInBackHalfCourt,
  isInOffensivePaint,
  isRivalNearby,
  mathChancesMakingShotInBehindHalfCourt,
  mathChancesMakingShotInCloseToThe3PointLine,
  mathChancesMakingShotInCloseToTheOtherRim,
  mathChancesMakingShotInCloseToTheRim,
  mathChancesMakingShotInFreeThrow,
  mathChancesMakingShotInHalfCourt,
  mathChancesMakingShotInLong3Range,
  mathChancesMakingShotInMidRange,
  mathChancesMakingShotInShortRange,
  mathDefensePointsCloseToThe3PointLine,
  mathDefensePointsCloseToTheRim,
  mathDefensePointsHalfCourtAndFartherAway,
  mathDefensePointsInMidRange,
  mathDefensePointsInShortRange,
  mathDefensePointsLong3Range,
  mathShotPointsBehindHalfCourt,
  mathShotPointsCloseToThe3PointLine,
  mathShotPointsCloseToTheOtherRim,
  mathShotPointsCloseToTheRim,
  mathShotPointsInFreeThrow,
  mathShotPointsInHalfCourt,
  mathShotPointsInLong3Range,
  mathShotPointsInMidRange,
  mathShotPointsInShortRange,
  numberEntire,
  playerPositionDetection,
  playerZoneId,
  ranges,
  roll20SidesDice,
  teamADefensiveFTPositions,
  teamAOffensiveFTPositions,
  teamARimUbication,
  teamBDefensiveFTPositions,
  teamBOffensiveFTPositions,
  teamBRimUbication,
} from "../utilities/exportableFunctions.js";
import {
  ActionId,
  Coordinate,
  QuarterTimeLeft,
  WaitType,
} from "./myInterfaces.js";
import { Player } from "./players.js";
import { Team } from "./team.js";
export type PlayerRef = { team: "TeamA" | "TeamB"; position: string };

export type SerializedPlayer = {
  team: "TeamA" | "TeamB";
  position: string;
  [field: string]: unknown;
};

export type SerializedTeam = {
  name: "TeamA" | "TeamB";
  players: SerializedPlayer[];
  [field: string]: unknown;
};

export type SerializedMatch = {
  teamA: SerializedTeam;
  teamB: SerializedTeam;
  waitingPlayers: PlayerRef[];
  narration: string[];
  gameboard: number[][];
  [field: string]: unknown;
};

export type ClientView = {
  // The match as the viewer is allowed to see it (its narration travels apart)
  match: SerializedMatch;
  // Total amount of narration lines the match has
  narrationTotal: number;
  // Lines the client doesn't have yet, newest first
  newNarration: string[];
  // True when newNarration is the whole narration and replaces the old one
  narrationReset: boolean;
};

type Side = "TeamA" | "TeamB";

export class Match {
  teamA: Team;
  teamB: Team;

  //Match status
  teamTurn: string = "";
  shotHasBeenAttempted: boolean = false;
  freeThrowsLeft: number = 0;
  isFreeThrowSerie: boolean = false;
  isFirstFreeThrowInTheSerie: boolean = false;
  waitingPlayers: Player[] = [];
  secondsPassingFromOutbands: number = 0;
  passingFromOutbands: boolean = false;
  haveCrossedHalfCourt: boolean = false;
  secondsCrossingHalfCourt: number = 0;

  //Match basic info
  quarter: number;
  timeLeft: QuarterTimeLeft;
  shotClock: number;
  turnOver: boolean = false;
  gameOver: boolean = false;
  wasFaulInTheLastAction: boolean = false;
  // Increments every time all the players are repositioned (out of bounds
  // or free throws). Lets a running action know that it was interrupted.
  positionResets: number = 0;
  narration: string[];
  gameboard: number[][];
  private started: boolean = false;
  // Consecutive "5 seconds" violations without anybody passing the ball
  consecutiveInboundViolations: number = 0;

  constructor(teamA: Team, teamB: Team) {
    //Change validation
    // if(teams.length != 2) throw new Error(`Match can stast only with 2 teams. You have ${teams.length}`)
    this.teamA = teamA;
    this.teamB = teamB;

    //Match basic info
    this.quarter = 1;
    this.timeLeft = { minutes: 6, seconds: 0 };
    this.shotClock = 24;
    this.narration = [];
    this.gameboard = createInitialGameboard();
  }

  private assertAvailable(action: ActionId): void {
    if (!this.getAvailableActions().includes(action)) {
      throw new Error(`Action "${action}" is not available right now`);
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.jumpBall();
  }

  private getActivePlayerFor(side: Side): Player {
    const player = this.getActivePlayer();
    if (!player) throw new Error("There is no active player");
    if (player.team !== side) throw new Error("It's not your player's turn");
    return player;
  }

  private teamOf(side: Side): Team {
    return side === "TeamA" ? this.teamA : this.teamB;
  }

  // Runs a command and, if it throws, leaves the match exactly as it was
  // before the command started
  runAtomically(command: () => void): void {
    // The narration is only ever added at the front, so it is not copied:
    // the lines added by a failed command are simply removed
    const narration = this.narration;
    const narrationLength = narration.length;

    this.narration = [];
    const backup = this.toSnapshot();
    this.narration = narration;

    try {
      command();
    } catch (error) {
      // In place, because other code holds a reference to this very object
      Object.assign(this, Match.fromSnapshot(backup));
      this.narration = narration;
      narration.splice(0, narration.length - narrationLength);
      throw error;
    }
  }

  // Plain data of the whole match, safe to send over the network
  toSnapshot(includeNarration: boolean = true): SerializedMatch {
    // The narration can be huge, so when it isn't wanted it is not even copied
    const narration = this.narration;
    if (!includeNarration) this.narration = [];

    let snapshot: SerializedMatch;
    try {
      // JSON drops functions, so only data is copied
      snapshot = JSON.parse(JSON.stringify(this)) as SerializedMatch;
    } finally {
      this.narration = narration;
    }

    // The waiting players are the same objects that live in the teams, so
    // they are saved as references instead of copies
    snapshot.waitingPlayers = this.waitingPlayers.map((p) => ({
      team: p.team,
      position: p.position,
    }));

    return snapshot;
  }

  // Builds a real Match (with all its methods) from a snapshot
  static fromSnapshot(snapshot: SerializedMatch): Match {
    // Own copy, so the new match never shares memory with the snapshot
    const data = JSON.parse(JSON.stringify(snapshot)) as SerializedMatch;

    const restoreTeam = (plain: SerializedTeam): Team => {
      const team = Object.assign(Object.create(Team.prototype), plain) as Team;
      team.players = plain.players.map(
        (p) => Object.assign(Object.create(Player.prototype), p) as Player,
      );
      return team;
    };

    const match = Object.assign(Object.create(Match.prototype), data) as Match;
    match.teamA = restoreTeam(data.teamA);
    match.teamB = restoreTeam(data.teamB);

    match.waitingPlayers = data.waitingPlayers.map((ref) => {
      const team = ref.team === "TeamA" ? match.teamA : match.teamB;
      const player = team.players.find((p) => p.position === ref.position);
      if (!player) {
        throw new Error(`Waiting player ${ref.team}-${ref.position} not found`);
      }
      return player;
    });

    return match;
  }

  // What the player of the given team is allowed to know about the match
  toClientView(viewer: Side, knownNarrationCount: number = 0): ClientView {
    // The narration travels apart, so it is not even copied here
    const snapshot = this.toSnapshot(false);

    // Until a player is active, the opponent's selection is secret.
    // Once somebody is acting, the selected players are public.
    if (!this.getActivePlayer()) {
      const opponent = viewer === "TeamA" ? snapshot.teamB : snapshot.teamA;
      for (const player of opponent.players) {
        player.playerSelected = false;
      }
    }

    // The narration is newest first, so what the client is missing is at the start.
    // A negative count means "the client has nothing (or an unknown copy)":
    // the whole narration is sent and it replaces whatever the client had
    const total = this.narration.length;
    const narrationReset =
      knownNarrationCount < 0 || knownNarrationCount > total;
    const known = narrationReset ? 0 : knownNarrationCount;
    const newNarration = this.narration.slice(0, total - known);

    return {
      match: snapshot,
      narrationTotal: total,
      newNarration,
      narrationReset,
    };
  }

  // Rebuilds a playable Match on the client from what the server sent
  static fromClientView(
    view: ClientView,
    previousNarration: string[] = [],
  ): Match {
    const narration = view.narrationReset
      ? view.newNarration
      : [...view.newNarration, ...previousNarration];

    if (narration.length !== view.narrationTotal) {
      throw new Error("Narration out of sync: a full update is needed");
    }

    return Match.fromSnapshot({ ...view.match, narration });
  }

  // The team the match is waiting for: the one with the active player or, when
  // nobody is active, the one that has to select. Null when the match is over.
  getPendingTeam(): "TeamA" | "TeamB" | null {
    if (this.gameOver) return null;

    const active = this.getActivePlayer();
    if (active) return active.team;

    if (this.teamA.teamTurn) return "TeamA";
    if (this.teamB.teamTurn) return "TeamB";
    return null;
  }

  rebuildGameboard(): void {
    for (const row of this.gameboard) row.fill(0);
    for (const team of [this.teamA, this.teamB]) {
      const teamNumber = team.name === "TeamA" ? 1 : 2;
      for (const p of team.players) {
        const row = this.gameboard[p.ubicationY - 1];
        if (!row || p.ubicationX < 1 || p.ubicationX > row.length) {
          throw new Error(
            `Player ${p.team}-${p.position} is out of the board at (${p.ubicationX}, ${p.ubicationY})`,
          );
        }
        row[p.ubicationX - 1] = teamNumber;
      }
    }
  }

  selectPlayer(side: Side, position: string): void {
    const team = this.teamOf(side);
    const otherTeam = this.teamOf(side === "TeamA" ? "TeamB" : "TeamA");

    if (!team.teamTurn) throw new Error("It's not your team's turn to select");
    if (team.isAnyPlayerSelected()) {
      throw new Error("You already selected a player");
    }

    const player = team.players.find((p) => p.position === position);
    if (!player) throw new Error("Player not found");
    if (!player.playerHaveTurn) throw new Error("That player has no turn left");

    let activePlayer: Player | undefined;

    if (!otherTeam.teamTurnLeft) {
      const selectedA =
        side === "TeamA" ? player : this.teamA.returnSelectedPlayer();
      const selectedB =
        side === "TeamB" ? player : this.teamB.returnSelectedPlayer();

      activePlayer =
        selectedA && selectedB
          ? compareIniciatives(
              selectedA,
              selectedB,
              !!this.teamA.getPlayerWithBall(),
            )
          : player;
    }

    player.setPlayerSelected(true);
    team.setTeamTurn(false);
    team.setTeamTurnLeft(false);

    if (!activePlayer) {
      otherTeam.setTeamTurn(true);
      return;
    }

    activePlayer.setActivePlayer(true);
    activePlayer.setPlayerSelected(false);

    if (activePlayer === player && !otherTeam.isAnyPlayerSelected()) {
      this.log(
        `The ${playerPositionDetection(player.position)} of ${player.team} is now the active player.`,
      );
    }
  }

  stealAttempt(side: Side): void {
    this.getActivePlayerFor(side);
    this.assertAvailable("stealAttempt");
    this.handleStealAttempt();
  }

  passBall(side: Side, receiverUbication: Coordinate): void {
    const passer = this.getActivePlayerFor(side);
    this.assertAvailable("pass");

    const receiver = this.teamOf(side).players.find(
      (p) =>
        p.ubicationX === receiverUbication[0] &&
        p.ubicationY === receiverUbication[1],
    );

    if (!receiver) throw new Error("Receiver not found");
    if (receiver === passer) throw new Error("You can't pass to yourself");

    this.handlePassAction(receiver);
  }

  wait(
    side: Side,
    type:
      | "overwhelmingWaiting"
      | "withCaution"
      | "withoutTheBall"
      | "tripleThreat",
  ): void {
    this.getActivePlayerFor(side);
    this.assertAvailable(type); // los ids coinciden con los tipos
    this.handlePlayerWait(type);
  }

  shoot(side: Side): void {
    this.getActivePlayerFor(side);
    this.assertAvailable("shoot");
    this.shotAttemptedStatus();
    this.handleEndTurn();
  }

  endTurn(side: Side): void {
    this.getActivePlayerFor(side);
    this.assertAvailable("endTurn");
    this.handleEndTurn();
  }

  //--------------------------------------START GET INFO METHODS------------------------------------------------------------------------------------------------------------

  getActivePlayer(): Player | undefined {
    return this.teamA.returnActivePlayer() ?? this.teamB.returnActivePlayer();
  }

  getShooter(): Player | undefined {
    return this.teamA.getShooter() ?? this.teamB.getShooter();
  }

  getSelectedPlayers(): (Player | undefined)[] {
    let teamASelectedPlayer: Player | undefined;
    let teamBSelectedPlayer: Player | undefined;

    this.teamA.isAnyPlayerSelected() &&
      (teamASelectedPlayer = this.teamA.getSelectedPlayer());
    this.teamB.isAnyPlayerSelected() &&
      (teamBSelectedPlayer = this.teamB.getSelectedPlayer());

    return [teamASelectedPlayer, teamBSelectedPlayer];
  }

  getClosestDefenderToTheRim(defendingTeam: Team): Player | undefined {
    return defendingTeam.getClosestDefenderToTheRim();
  }

  getRebounder(shooter: Player): Player {
    const landingTile = getReboundLandingTile(shooter);

    const rebounder = calculateRebounder(
      [...this.teamA.players, ...this.teamB.players],
      landingTile,
    );

    if (!rebounder) {
      throw new Error(
        "Error: calculateRebounder didn't return a player in getRebounder",
      );
    }

    return rebounder;
  }

  getPlayerWithBall(functionCalling: string): Player {
    let playerWithBall =
      this.teamA.getPlayerWithBall() ?? this.teamB.getPlayerWithBall();

    if (!playerWithBall) {
      console.error(
        `Player not found in getPlayerWithBall in ${functionCalling}`,
      );
      throw new Error(
        `Error: player not found in getPlayerWithBall in ${functionCalling}`,
      );
    }

    return playerWithBall;
  }

  addWaitingPlayersClose(isOnMove?: boolean): void {
    const activePlayer = this.getActivePlayer();

    if (!activePlayer) {
      throw new Error(
        "Error: activePlayer not found in addWaitingPlayersClose",
      );
    }

    const oppositeTeam =
      activePlayer.team === "TeamA" ? this.teamB : this.teamA;
    this.searchForWaitingPlayersClose(oppositeTeam, !isOnMove);
  }

  searchForWaitingPlayersClose(
    oppositeTeam: Team,
    shouldSetTeamTurn?: boolean,
  ): void {
    const activePlayer = this.getActivePlayer();

    if (!activePlayer) {
      throw new Error(
        "Error: activePlayer not found in searchForWaitingPlayersClose",
      );
    }

    const isSamePlayer = (a: Player, b: Player): boolean =>
      a.team === b.team && a.position === b.position;

    // Players of the opposite team that are close and in a waiting stance
    const closeWaitingPlayers: Player[] = [];

    for (let i = -2; i < 3; i++) {
      for (let j = -2; j < 3; j++) {
        const playerInThisUbication = oppositeTeam.returnPlayerInThisPosition([
          activePlayer.ubicationX + i,
          activePlayer.ubicationY + j,
        ]);

        if (
          playerInThisUbication &&
          (playerInThisUbication.lastAction == "withCaution" ||
            playerInThisUbication.lastAction == "tripleThreat")
        ) {
          closeWaitingPlayers.push(playerInThisUbication);
        }
      }
    }

    // Nobody reacts to this action
    if (closeWaitingPlayers.length === 0) return;

    // The selected player of the opposite team must be the next active player
    // after all the waiting players have acted, so he always goes last
    const oppositeTeamSelectedPlayer = this.getSelectedPlayers().find(
      (p) => p && p.team !== activePlayer.team,
    );

    // Only the ones that are not already in the waiting list are added.
    // The selected player is excluded here because he is added at the end.
    const newWaitingPlayers = closeWaitingPlayers.filter(
      (p) =>
        !this.waitingPlayers.some((w) => isSamePlayer(w, p)) &&
        !(
          oppositeTeamSelectedPlayer &&
          isSamePlayer(p, oppositeTeamSelectedPlayer)
        ),
    );

    if (oppositeTeamSelectedPlayer) {
      this.waitingPlayers = this.waitingPlayers.filter(
        (w) => !isSamePlayer(w, oppositeTeamSelectedPlayer),
      );
    }

    this.waitingPlayers.push(...newWaitingPlayers);

    if (oppositeTeamSelectedPlayer) {
      this.waitingPlayers.push(oppositeTeamSelectedPlayer);
    }

    if (
      shouldSetTeamTurn &&
      (oppositeTeamSelectedPlayer || newWaitingPlayers.length > 0)
    ) {
      oppositeTeam.setTeamTurn(true);
    }
  }

  getAvailableActions(): ActionId[] {
    const player = this.getActivePlayer();
    if (!player) return [];

    // A player with a pending shot can't do anything else: the shot is
    // resolved by runClock when the round ends
    if (this.shotHasBeenAttempted && this.getShooter() === player) {
      return ["endTurn"];
    }

    const team = player.team === "TeamA" ? this.teamA : this.teamB;
    const otherTeam = player.team === "TeamA" ? this.teamB : this.teamA;
    const points = player.actionPoints;
    const actions: ActionId[] = ["endTurn"];

    // While the ball is being inbounded, the player holding it (the passer)
    // can only try to pass: the ball enters play only through a pass
    const isPasser = this.passingFromOutbands && player.haveBall;

    if (team.getPlayerWithBall()) {
      // Attacking team
      if (points >= 0.5 && player.haveBall) {
        if (!isPasser) actions.push("tripleThreat");
        actions.push("pass");
      }
      if (points >= 1 && !isPasser) {
        if (player.haveBall) actions.push("dribbling", "shoot");
        else actions.push("move", "withoutTheBall");
      }
    } else {
      // Defending team
      if (points >= 0.5 && isRivalNearby(this.gameboard, player)) {
        actions.push("withCaution");
      }
      if (points >= 1) {
        if (isRivalNearby(this.gameboard, player, true)) {
          actions.push("overwhelmingWaiting");
        }
        actions.push("move");

        // The thrower can't be stolen from while the ball is being inbounded
        const isCloseToBallHandler = otherTeam.returnPlayerWithBall();
        if (
          !this.passingFromOutbands &&
          isCloseToBallHandler &&
          getDistanceToAPoint(
            [player.ubicationX, player.ubicationY],
            [isCloseToBallHandler.ubicationX, isCloseToBallHandler.ubicationY],
          ) <= 2
        ) {
          actions.push("stealAttempt");
        }
      }
    }
    return actions;
  }

  shotAttemptedStatus(): void {
    let activePlayer = this.getActivePlayer();

    if (activePlayer) {
      this.setShotHasBeenAttempted(true);
      activePlayer.setShotAttempt(true);
      activePlayer.setLastAction("shotAttempt");
    } else {
      console.error("activePlayer not found in shotAttemptedStatus");
      throw new Error("Error: activePlayer not found in shotAttemptedStatus");
    }
  }

  createSnapshot() {
    return {
      teamA: structuredClone(this.teamA),
      teamB: structuredClone(this.teamB),

      //Match status
      teamTurn: structuredClone(this.teamTurn),
      shotHasBeenAttempted: structuredClone(this.shotHasBeenAttempted),
      freeThrowsLeft: structuredClone(this.freeThrowsLeft),
      isFreeThrowSerie: structuredClone(this.isFreeThrowSerie),
      isFirstFreeThrowInTheSerie: structuredClone(
        this.isFirstFreeThrowInTheSerie,
      ),
      waitingPlayers: structuredClone(this.waitingPlayers),
      secondsPassingFromOutbands: structuredClone(
        this.secondsPassingFromOutbands,
      ),
      passingFromOutbands: structuredClone(this.passingFromOutbands),

      //Match basic info
      quarter: structuredClone(this.quarter),
      timeLeft: structuredClone(this.timeLeft),
      shotClock: structuredClone(this.shotClock),
      turnOver: structuredClone(this.turnOver),
      gameOver: structuredClone(this.gameOver),
      gameboard: structuredClone(this.gameboard),
    };
  }

  is3SecsViolation(): boolean {
    let atackingTeam = this.teamA.teamHaveTheBall() ? this.teamA : this.teamB;

    return atackingTeam.players.some((p: Player) => p.secsInOPaint > 3);
  }

  is8SecsViolation(): boolean {
    return this.secondsCrossingHalfCourt >= 8 && !this.haveCrossedHalfCourt;
  }

  log(message: string): void {
    this.narration.unshift(message);
  }

  getPlayerAtPosition(position: Coordinate, functionCalling: string): Player {
    let player = this.teamA.returnPlayerInThisPosition(position);

    if (!player) {
      player = this.teamB.returnPlayerInThisPosition(position);
    }

    if (!player) {
      console.error(
        `Player not found at position ${position} in ${functionCalling}`,
      );
      throw new Error(
        `Error: Player not found at position ${position} in ${functionCalling}`,
      );
    }

    return player;
  }

  //---------------------------------------END GET INFO METHODS-------------------------------------------------------------------------------------------------------------

  //-----------------------------------START PLAYER ACTIONS METHODS---------------------------------------------------------------------------------------------------------

  handlePassAction(receiver: Player): void {
    // Get the passer and receiver
    let passer = this.getPlayerWithBall("handlePassAction");

    // Get what's the defending team
    let teamDefending =
      passer.team == this.teamA.name ? this.teamB.name : this.teamA.name;
    let passerTeam = passer.team == this.teamA.name ? this.teamA : this.teamB;

    let totalDefensivePoints = 0;

    // I'll use this to know who is the most likley defender to steal the ball. It have the player with the highest defensive points and the number of points he got
    let defensorWithTheHighestDefensivePoints: [Player, number][] = [];

    // Then i get the pass points (Balanced playMaking weight to match defensive scaling)
    let passPoints =
      passer.playMaking * 3.5 + passer.height * 2 + roll20SidesDice() * 5;

    // The passer get a boost if he used the tripple threat beffore
    if (passer.lastAction == "tripleThreat") {
      passPoints = passPoints * 1.2;
    }

    // Then i get the ubications that will have inpact in the calculation
    // First returned array contains the tiles where the ball goes over
    // Second returned array contains the tiles where the ball goes close to
    let tilesThatWillInfluenceInCalculations =
      checkTilesThatWillInfluenceInTheCalculations(
        this.gameboard,
        [passer.ubicationX, passer.ubicationY],
        [receiver.ubicationX, receiver.ubicationY],
      ) as Coordinate[][];

    function calculateDefensivePointsOfDefender(
      distanceIndex: number,
      player: Player,
      inPassLine: boolean,
    ): number {
      let points = 0;
      let playerZoneUbicationId = playerZoneId(player, player.team == "TeamB");

      // Do math to calculate points on each sector
      if (playerZoneUbicationId == ranges.closeToTheRim.id) {
        points =
          player.insideDefence * 3 +
          player.atleticism +
          player.height -
          190 +
          roll20SidesDice() * 3;
      } else if (
        playerZoneUbicationId == ranges.inShortRange.id ||
        playerZoneUbicationId == ranges.behindTheBoard.id
      ) {
        points =
          player.insideDefence * 1.5 +
          player.perimeterDefence * 1.5 +
          player.atleticism +
          player.height * 0.5 -
          170 +
          roll20SidesDice() * 3;
      } else if (playerZoneUbicationId == ranges.inMidRange.id) {
        points =
          player.insideDefence +
          player.perimeterDefence * 2 +
          player.atleticism +
          100 / (player.weight - 50) +
          roll20SidesDice() * 3;
      } else if (
        (playerZoneUbicationId as number) >= ranges.outsideThe3PointLine.id
      ) {
        points =
          player.perimeterDefence * 3 +
          player.atleticism +
          100 / player.weight +
          roll20SidesDice() * 3;
      }

      // If the defender is not in the pass line he gets a penalty to his defensive points
      if (!inPassLine) {
        points = points * 0.2;
      }

      // The player gets a bonus considering the distance to the passer
      points = points + distanceIndex * 0.5;

      return points;
    }

    const checkDefensivePlayersPoints = (
      i: number,
      team: Team,
      arrayOfUbications: Coordinate[],
      inPassLine: boolean,
    ): void => {
      // Check every player to know his defensive points for this situation
      team.players.forEach((player) => {
        if (
          player.ubicationX == arrayOfUbications[i][0] &&
          player.ubicationY == arrayOfUbications[i][1]
        ) {
          // Prevent to do operations 2 times on the same player
          if (
            defensorWithTheHighestDefensivePoints.some(
              ([p]) => p.position === player.position,
            )
          ) {
            return;
          }

          let defensivePlayerPoints = calculateDefensivePointsOfDefender(
            i,
            player,
            inPassLine,
          );

          if (player.lastAction == "overwhelmingWaiting") {
            defensivePlayerPoints = defensivePlayerPoints * 1.2;
          }

          this.log(
            `${player.name && player.name.length === 0 ? playerPositionDetection(player.position) : player.name} (Defender) gets ${Number(defensivePlayerPoints).toFixed(2)} defensive points`,
          );

          totalDefensivePoints += defensivePlayerPoints;
          defensorWithTheHighestDefensivePoints.push([
            player,
            defensivePlayerPoints,
          ]);
        }
      });
    };

    // I loop on the tiles where the ball goes over to set the defender team points in this situation
    for (let i = 0; i < tilesThatWillInfluenceInCalculations[0].length; i++) {
      checkDefensivePlayersPoints(
        i,
        teamDefending == this.teamA.name ? this.teamA : this.teamB,
        tilesThatWillInfluenceInCalculations[0],
        true,
      );
    }

    // I loop on the tiles where the ball goes close to it to set the defender team points in this situation
    for (let i = 0; i < tilesThatWillInfluenceInCalculations[1].length; i++) {
      checkDefensivePlayersPoints(
        i,
        teamDefending == this.teamA.name ? this.teamA : this.teamB,
        tilesThatWillInfluenceInCalculations[1],
        false,
      );
    }

    defensorWithTheHighestDefensivePoints = [
      ...defensorWithTheHighestDefensivePoints,
    ].sort((a, b) => b[1] - a[1]);

    this.log(
      `The total defensive points are ${Number(totalDefensivePoints).toFixed(2)}`,
    );
    this.log(
      `${passer.name && passer.name.length === 0 ? playerPositionDetection(passer.position) : passer.name} of team ${passer.team} gets ${Number(passPoints).toFixed(2)} pass points`,
    );

    passer.setLastAction("pass");
    passer.subtractActionPoints(0.5);
    passer.setHaveBall(false);

    // If the pass have more points than the defensive points
    if (passPoints >= totalDefensivePoints) {
      // The receiver gets the ball
      receiver.setHaveBall(true);

      // Handle back court violation
      if (
        this.haveCrossedHalfCourt &&
        isInBackHalfCourt(
          passerTeam.name === "TeamA",
          receiver.team,
          receiver.ubicationX,
        )
      ) {
        this.handleViolation();
      } else if (
        !this.haveCrossedHalfCourt &&
        !isInBackHalfCourt(
          passerTeam.name === "TeamA",
          receiver.team,
          receiver.ubicationX,
        )
      ) {
        this.setCrossedHalfCourt(true);
      }

      this.log(
        `${receiver.name && receiver.name.length === 0 ? playerPositionDetection(receiver.position) : receiver.name} of team ${receiver.team} gets the pass and is the new ball handler`,
      );

      passerTeam.changeLastPasserStatus(passer);

      // If the total defensive points are higher than pass points
    } else {
      if (defensorWithTheHighestDefensivePoints.length === 0) {
        console.error(
          "defensorWithTheHighestDefensivePoints[0][0] undefined in handlePassAction",
        );
        throw new Error(
          "Error: defensorWithTheHighestDefensivePoints[0][0] undefined in handlePassAction",
        );
      }

      // The player with the highest defensive points involved in this situation steal the ball
      defensorWithTheHighestDefensivePoints[0][0].setHaveBall(true);
      this.log(
        `${defensorWithTheHighestDefensivePoints[0][0].name && defensorWithTheHighestDefensivePoints[0][0].name.length === 0 ? playerPositionDetection(defensorWithTheHighestDefensivePoints[0][0].position) : defensorWithTheHighestDefensivePoints[0][0].name} has stolen the ball!`,
      );

      passerTeam.resetLastPasserForAllPlayers();
    }

    this.secondsPassingFromOutbands = 0;
    this.passingFromOutbands = false;

    this.consecutiveInboundViolations = 0;
  }

  handleFoul(
    defender: Player,
    atacker: Player,
    amountOfFreeThrows?: number,
  ): void {
    //TODO think how to handle the situation when a defender fouls a player without the ball while the ball player is shooting
    //This is important because currently the function serch for the last action been shotAttempt to get who shot the FT
    //  and it can happen that 2 players have shotAttempt if the defender is in penalisation

    //Add faul to the defender
    defender.statsAddFoul();
    //Add faul to the team
    let defenderTeam = defender.team == "TeamA" ? this.teamA : this.teamB;
    defenderTeam.statsAddFoul();

    //Hanlde narration
    let newNarrationText = `${isNaN(Number(defender.name)) ? defender.name : defender.position} of team ${defender.team} (Defender) has fouled ${isNaN(Number(atacker.name)) ? atacker.name : atacker.position} of team ${atacker.team} (Atacker)`;

    if (amountOfFreeThrows) {
      newNarrationText += ` during the shot attempt. ${isNaN(Number(atacker.name)) ? atacker.name : atacker.position} of team ${atacker.team} will have ${amountOfFreeThrows} free throws`;
    }
    newNarrationText += ".";

    this.log(newNarrationText);

    //If it was not in shoting action and the defender is in penalty (more than 4 fouls)
    if (amountOfFreeThrows == undefined && defender.stats.fouls > 4) {
      //Must change the last action so the shooting function finds the player
      atacker.setLastAction("shotAttempt");

      newNarrationText = `${isNaN(Number(defender.name)) ? defender.name : defender.position} of team ${defender.team} have more fouls than allowed. ${isNaN(Number(atacker.name)) ? atacker.name : atacker.position} of team ${atacker.team} will have 2 free throws.`;
    } else {
      newNarrationText = `It was the foul N° ${defender.stats.fouls} of ${isNaN(Number(defender.name)) ? defender.name : defender.position} of team ${defender.team}.`;
    }

    this.log(newNarrationText);

    //If it was not in shoting action and the defender is not in penalisation then ask for team penalisation
    if (
      amountOfFreeThrows == undefined &&
      defender.stats.fouls <= 4 &&
      defenderTeam.stats.foulsInQuarter > 4
    ) {
      //Must change the last action so the shooting function finds the player
      atacker.setLastAction("shotAttempt");

      newNarrationText = `${defender.team} is in penalisation. ${isNaN(Number(atacker.name)) ? atacker.name : atacker.position} of team ${atacker.team} will have 2 free throws.`;
    } else {
      newNarrationText = `It was the team foul N° ${defenderTeam.stats.foulsInQuarter} of team ${defender.team}.`;
    }

    this.log(newNarrationText);

    //Set how many FT must be taken if is necesary
    if (
      amountOfFreeThrows != undefined ||
      defender.stats.fouls > 4 ||
      defenderTeam.stats.foulsInQuarter > 4
    ) {
      //Set amount of free throwns
      this.freeThrowsLeft = amountOfFreeThrows ?? 2;
      //Set flags to indicate it is a free throw serie and that it is the first one
      this.isFreeThrowSerie = true;
      this.isFirstFreeThrowInTheSerie = true;
    } else {
      //If there are no FT handle the out of bands
      this.movePlayersToOutOfBandsPositions(defenderTeam);
    }
  }

  movePlayer(
    side: Side,
    mode: "move" | "dribbling",
    dx: number,
    dy: number,
  ): void {
    const player = this.getActivePlayerFor(side);
    this.assertAvailable(mode);
    if (!this.canMoveBy(player, dx, dy)) throw new Error("Invalid move");

    this.gameboard[player.ubicationY - 1][player.ubicationX - 1] = 0;
    try {
      this.handleMovePlayer(player, [dx, dy], mode);
    } finally {
      this.rebuildGameboard();
    }

    if (!this.wasFaulInTheLastAction) this.addWaitingPlayersClose(true);
    this.wasFaulInTheLastAction = false;
  }

  // The free tile closest to the given one, looking in growing squares
  findFreeTileNear(tile: Coordinate): Coordinate {
    const occupied = new Set(
      [...this.teamA.players, ...this.teamB.players].map(
        (p) => `${p.ubicationX},${p.ubicationY}`,
      ),
    );

    for (let radius = 1; radius < 30; radius++) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;

          const x = tile[0] + dx;
          const y = tile[1] + dy;
          if (x < 1 || x > 28 || y < 1 || y > 15) continue;

          if (!occupied.has(`${x},${y}`)) return [x, y];
        }
      }
    }

    throw new Error("No free tile found on the board");
  }

  canMoveBy(player: Player, dx: number, dy: number): boolean {
    if (dx === 0 && dy === 0) return false;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) return false;

    const diagonal = dx !== 0 && dy !== 0;
    const enoughPoints = diagonal
      ? player.actionPoints >= 1.5
      : player.actionPoints >= 1;
    if (!enoughPoints) return false;

    const targetX = player.ubicationX + dx;
    const targetY = player.ubicationY + dy;
    return this.gameboard[targetY - 1]?.[targetX - 1] === 0;
  }

  // Cancels a pending shot (for example, when the shooter loses the ball).
  // Both the match flag and the shooter's own flag must be cleared, otherwise
  // getShooter() keeps returning a player who is not shooting anymore.
  cancelPendingShot(): void {
    this.setShotHasBeenAttempted(false);

    for (const p of [...this.teamA.players, ...this.teamB.players]) {
      if (p.shotAttempt) p.setShotAttempt(false);
    }
  }

  handleShot(forceFoul?: boolean): void {
    //First i get the shooter
    let shooter = this.getShooter();
    if (!shooter) {
      console.error("shooter not found in handleShot");
      throw new Error(
        "Error: shooter not found in handleShot while handling shot",
      );
    }
    let shooterTeam = shooter.team == "TeamA" ? this.teamA : this.teamB;

    //Then i get the ataker and defender team
    let atackingTeam = shooter.team == "TeamA" ? this.teamA : this.teamB;
    let defendingTeam = shooter.team == "TeamA" ? this.teamB : this.teamA;

    //I get in what part of the field is him located to calculate with the propper math
    let shooterZoneUbicationId = playerZoneId(shooter, shooter.team == "TeamA");

    if (!(this.freeThrowsLeft > 0)) {
      this.log(
        `${isNaN(Number(shooter.name)) ? shooter.name : shooter.position} is attempting a shot from ${getRangeText(
          shooterZoneUbicationId,
        )}!`,
      );
    } else {
      this.log(
        `${isNaN(Number(shooter.name)) ? shooter.name : shooter.position} is attempting a shot from the free throw line`,
      );
    }

    const getShooterPointsInShot = (): number => {
      if (!shooter) {
        console.error("shooter not found in getShooterPointsInShot");
        throw new Error(
          "Error: shooter not found in getShooterPointsInShot while handling shot",
        );
      }
      let shooterPointsInShot = 0;

      let multiplier = 1;
      if (shooter.lastAction == "tripleThreat") {
        multiplier = 1.2;
      }

      //Do math to calculate points on each sector

      if (this.freeThrowsLeft > 0) {
        shooterPointsInShot = mathShotPointsInFreeThrow(shooter);
      } else if (shooterZoneUbicationId == ranges.closeToTheRim.id) {
        shooterPointsInShot = mathShotPointsCloseToTheRim(multiplier, shooter);
      } else if (
        shooterZoneUbicationId == ranges.inShortRange.id ||
        shooterZoneUbicationId == ranges.behindTheBoard.id
      ) {
        shooterPointsInShot = mathShotPointsInShortRange(multiplier, shooter);
      } else if (shooterZoneUbicationId == ranges.inMidRange.id) {
        shooterPointsInShot = mathShotPointsInMidRange(multiplier, shooter);
      } else if (shooterZoneUbicationId == ranges.outsideThe3PointLine.id) {
        shooterPointsInShot = mathShotPointsCloseToThe3PointLine(
          multiplier,
          shooter,
        );
      } else if (shooterZoneUbicationId == ranges.long3Range.id) {
        shooterPointsInShot = mathShotPointsInLong3Range(multiplier, shooter);
      } else if (shooterZoneUbicationId == ranges.halfCourt.id) {
        shooterPointsInShot = mathShotPointsInHalfCourt(multiplier, shooter);
      } else if (shooterZoneUbicationId == ranges.behindHalfCourt.id) {
        shooterPointsInShot = mathShotPointsBehindHalfCourt(
          multiplier,
          shooter,
        );
      } else if (shooterZoneUbicationId == ranges.theOtherRim.id) {
        shooterPointsInShot = mathShotPointsCloseToTheOtherRim(
          multiplier,
          shooter,
        );
      }

      return shooterPointsInShot;
    };

    const getDefendersPointsInShot = (): number => {
      if (!shooter) {
        console.error("shooter not found in getDefendersPointsInShot");
        throw new Error(
          "Error: shooter not found in getDefendersPointsInShot while handling shot",
        );
      }
      let totalDefendersPoints = 0;
      if (this.freeThrowsLeft > 0) {
        //If it is a free throw ther's no defenders so totalDefendersPoints is going to be 0
        return totalDefendersPoints;
      } else {
        //If it was a field shot attempt it cheks the tiles around the shooter. To do so we use one loop for the X direction and one for the Y direction
        for (let positionX = -2; positionX < 3; positionX++) {
          for (let positionY = -2; positionY < 3; positionY++) {
            //Then i ckeck if ther's a defender in the scanned ubication using the shooter ubication as center
            let defenderInThisUbication =
              defendingTeam.returnPlayerInThisPosition([
                shooter.ubicationX + positionX,
                shooter.ubicationY + positionY,
              ]);
            let defenderPoints = 0;

            //If there's a player located in this position
            if (defenderInThisUbication != undefined) {
              //I get in what part of the field is him located to calculate with the propper math
              let defenderZoneUbicationId = playerZoneId(
                defenderInThisUbication,
                defenderInThisUbication.team == "TeamB",
              );

              let multiplier = 1;
              if (defenderInThisUbication.lastAction == "overwhelmingWaiting") {
                multiplier = 1.4;
              }
              //Do math to calculate points on each sector
              if (defenderZoneUbicationId == ranges.closeToTheRim.id) {
                defenderPoints = mathDefensePointsCloseToTheRim(
                  multiplier,
                  defenderInThisUbication,
                );
              } else if (
                defenderZoneUbicationId == ranges.inShortRange.id ||
                defenderZoneUbicationId == ranges.behindTheBoard.id
              ) {
                defenderPoints = mathDefensePointsInShortRange(
                  multiplier,
                  defenderInThisUbication,
                );
              } else if (defenderZoneUbicationId == ranges.inMidRange.id) {
                defenderPoints = mathDefensePointsInMidRange(
                  multiplier,
                  defenderInThisUbication,
                );
              } else if (
                defenderZoneUbicationId == ranges.outsideThe3PointLine.id
              ) {
                defenderPoints = mathDefensePointsCloseToThe3PointLine(
                  multiplier,
                  defenderInThisUbication,
                );
              } else if (defenderZoneUbicationId == ranges.long3Range.id) {
                defenderPoints = mathDefensePointsLong3Range(
                  multiplier,
                  defenderInThisUbication,
                );
              } else if (
                defenderZoneUbicationId == ranges.halfCourt.id ||
                defenderZoneUbicationId == ranges.behindHalfCourt.id ||
                defenderZoneUbicationId == ranges.theOtherRim.id
              ) {
                defenderPoints = mathDefensePointsHalfCourtAndFartherAway(
                  multiplier,
                  defenderInThisUbication,
                );
              }

              //If the defender is right next to the shooter he gets a bonus for his defensive points
              if (
                Math.abs(positionX) <= 1 &&
                Math.abs(positionY) <= 1 &&
                (positionX !== 0 || positionY !== 0)
              ) {
                defenderPoints = defenderPoints * 1.5;
              }

              //If defenders get too few points he foul the shooter.
              //Used this.isFreeThrowSerie to avoid loop

              if (
                forceFoul ||
                (defenderPoints < defendersPointsToAvoidFoul &&
                  !this.isFreeThrowSerie)
              ) {
                // Uncomment to test free throws
                // if (true && !this.isFreeThrowSerie) {
                let amountOfFreeThrows;
                if (
                  shooterZoneUbicationId == ranges.closeToTheRim.id ||
                  shooterZoneUbicationId == ranges.inShortRange.id ||
                  shooterZoneUbicationId == ranges.behindTheBoard.id ||
                  shooterZoneUbicationId == ranges.inMidRange.id
                ) {
                  amountOfFreeThrows = 2;
                } else {
                  amountOfFreeThrows = 3;
                }

                this.handleFoul(
                  defenderInThisUbication,
                  shooter,
                  amountOfFreeThrows,
                );
              }
            }

            totalDefendersPoints += defenderPoints;
          }
        }
      }

      return totalDefendersPoints;
    };

    const calculateIfGoesIn = (): boolean => {
      if (!shooter) {
        console.error("shooter not found in calculateIfGoesIn");
        throw new Error(
          "Error: shooter not found in calculateIfGoesIn while handling shot",
        );
      }
      let isItIn = false;

      let shooterPointsInShot = getShooterPointsInShot();
      let maxShooterPoints: number;

      let maxAPlayerAtributes = {
        height: getMaxStatPerPosition("height", shooter.position),
        weight: getMaxStatPerPosition("weight", shooter.position),
        atleticism: 100,
        perimeterDefence: 100,
        insideDefence: 100,
        rebounding: 100,
        perimeterScoring: 100,
        insideScoring: 100,
        playMaking: 100,
        position: shooter.position,
      };

      let maxPosiblePlayerAtributes = {
        height: getMaxStatPerPosition("height", "C"),
        weight: getMaxStatPerPosition("weight", "C"),
        atleticism: 100,
        perimeterDefence: 100,
        insideDefence: 100,
        rebounding: 100,
        perimeterScoring: 100,
        insideScoring: 100,
        playMaking: 100,
        position: "C",
      };

      if (shooterZoneUbicationId == ranges.closeToTheRim.id) {
        maxShooterPoints = mathShotPointsCloseToTheRim(
          1.2,
          maxAPlayerAtributes,
        );
      } else if (
        shooterZoneUbicationId == ranges.inShortRange.id ||
        shooterZoneUbicationId == ranges.behindTheBoard.id
      ) {
        maxShooterPoints = mathShotPointsInShortRange(1.2, maxAPlayerAtributes);
      } else if (shooterZoneUbicationId == ranges.inMidRange.id) {
        maxShooterPoints = mathShotPointsInMidRange(1.2, maxAPlayerAtributes);
      } else if (shooterZoneUbicationId == ranges.outsideThe3PointLine.id) {
        maxShooterPoints = mathShotPointsCloseToThe3PointLine(
          1.2,
          maxAPlayerAtributes,
        );
      } else if (shooterZoneUbicationId == ranges.long3Range.id) {
        maxShooterPoints = mathShotPointsInLong3Range(1.2, maxAPlayerAtributes);
      } else if (shooterZoneUbicationId == ranges.halfCourt.id) {
        maxShooterPoints = mathShotPointsInHalfCourt(1.2, maxAPlayerAtributes);
      } else if (shooterZoneUbicationId == ranges.behindHalfCourt.id) {
        maxShooterPoints = mathShotPointsBehindHalfCourt(
          1.2,
          maxAPlayerAtributes,
        );
      } else if (shooterZoneUbicationId == ranges.theOtherRim.id) {
        maxShooterPoints = mathShotPointsCloseToTheOtherRim(
          1.2,
          maxAPlayerAtributes,
        );
      } else if (this.freeThrowsLeft > 0) {
        maxShooterPoints = mathShotPointsInFreeThrow(maxAPlayerAtributes);
      } else {
        maxShooterPoints = 0;
      }

      let allDefendersPointsInShotSumatory = getDefendersPointsInShot();
      let maxSingleDefenderPoints = 0;

      if (!(this.freeThrowsLeft > 0)) {
        if (shooterZoneUbicationId == ranges.closeToTheRim.id) {
          maxSingleDefenderPoints = mathDefensePointsCloseToTheRim(
            1.4,
            maxPosiblePlayerAtributes,
          );
        } else if (
          shooterZoneUbicationId == ranges.inShortRange.id ||
          shooterZoneUbicationId == ranges.behindTheBoard.id
        ) {
          maxSingleDefenderPoints = mathDefensePointsInShortRange(
            1.4,
            maxPosiblePlayerAtributes,
          );
        } else if (shooterZoneUbicationId == ranges.inMidRange.id) {
          maxSingleDefenderPoints = mathDefensePointsInMidRange(
            1.4,
            maxPosiblePlayerAtributes,
          );
        } else if (shooterZoneUbicationId == ranges.outsideThe3PointLine.id) {
          maxSingleDefenderPoints = mathDefensePointsCloseToThe3PointLine(
            1.4,
            maxPosiblePlayerAtributes,
          );
        } else if (shooterZoneUbicationId == ranges.long3Range.id) {
          maxSingleDefenderPoints = mathDefensePointsLong3Range(
            1.4,
            maxPosiblePlayerAtributes,
          );
        } else if (
          shooterZoneUbicationId == ranges.halfCourt.id ||
          shooterZoneUbicationId == ranges.behindHalfCourt.id ||
          shooterZoneUbicationId == ranges.theOtherRim.id
        ) {
          maxSingleDefenderPoints = mathDefensePointsHalfCourtAndFartherAway(
            1.4,
            maxPosiblePlayerAtributes,
          );
        }
      }

      let dShooterPointsVsMaxPossiblePointsPercentage =
        (shooterPointsInShot * 100) / maxShooterPoints;
      this.log(
        `${isNaN(Number(shooter.name)) ? shooter.name : shooter.position} (Shooter) gets ${dShooterPointsVsMaxPossiblePointsPercentage} points in the shot`,
      );

      let defendersPointsVsSinlgePlayerMaxPossiblePointsPercentage:
        | number
        | undefined;

      let pointsDif: number | undefined;

      if (!(this.freeThrowsLeft > 0)) {
        defendersPointsVsSinlgePlayerMaxPossiblePointsPercentage =
          allDefendersPointsInShotSumatory == 0
            ? 0
            : (allDefendersPointsInShotSumatory * 100) /
              maxSingleDefenderPoints;
        allDefendersPointsInShotSumatory == 0
          ? this.log(`Defenders can do nothing against the shooter`)
          : this.log(
              `The defenders get ${defendersPointsVsSinlgePlayerMaxPossiblePointsPercentage} defensive points in total`,
            );

        pointsDif =
          dShooterPointsVsMaxPossiblePointsPercentage -
          defendersPointsVsSinlgePlayerMaxPossiblePointsPercentage;
      }

      //Use all prev data to calculate if it goes in
      //First get a dice roll
      let shotDiceRoll = roll20SidesDice();

      if (this.freeThrowsLeft > 0) {
        isItIn = mathChancesMakingShotInFreeThrow(
          maxShooterPoints,
          shotDiceRoll,
        );
      } else {
        if (
          defendersPointsVsSinlgePlayerMaxPossiblePointsPercentage === undefined
        ) {
          console.error(
            "defendersPointsVsSinlgePlayerMaxPossiblePointsPercentage not found in calculateIfItGoesIn",
          );
          throw new Error(
            "Error: defendersPointsVsSinlgePlayerMaxPossiblePointsPercentage not found in calculateIfItGoesIn while handling shot",
          );
        }

        if (pointsDif === undefined) {
          console.error("pointsDif is undefined in calculateIfItGoesIn");
          throw new Error(
            "Error: pointsDif is undefined in calculateIfItGoesIn while handling shot",
          );
        }

        if (defendersPointsVsSinlgePlayerMaxPossiblePointsPercentage < 100) {
          if (shooterZoneUbicationId == ranges.closeToTheRim.id) {
            isItIn = mathChancesMakingShotInCloseToTheRim(
              pointsDif,
              shotDiceRoll,
            );
          } else if (
            shooterZoneUbicationId == ranges.inShortRange.id ||
            shooterZoneUbicationId == ranges.behindTheBoard.id
          ) {
            isItIn = mathChancesMakingShotInShortRange(pointsDif, shotDiceRoll);
          } else if (shooterZoneUbicationId == ranges.inMidRange.id) {
            isItIn = mathChancesMakingShotInMidRange(pointsDif, shotDiceRoll);
          } else if (shooterZoneUbicationId == ranges.outsideThe3PointLine.id) {
            isItIn = mathChancesMakingShotInCloseToThe3PointLine(
              pointsDif,
              shotDiceRoll,
            );
          } else if (shooterZoneUbicationId == ranges.long3Range.id) {
            isItIn = mathChancesMakingShotInLong3Range(pointsDif, shotDiceRoll);
          } else if (shooterZoneUbicationId == ranges.halfCourt.id) {
            isItIn = mathChancesMakingShotInHalfCourt(pointsDif, shotDiceRoll);
          } else if (shooterZoneUbicationId == ranges.behindHalfCourt.id) {
            isItIn = mathChancesMakingShotInBehindHalfCourt(
              pointsDif,
              shotDiceRoll,
            );
          } else if (shooterZoneUbicationId == ranges.theOtherRim.id) {
            isItIn = mathChancesMakingShotInCloseToTheOtherRim(
              pointsDif,
              shotDiceRoll,
            );
          }
        }
      }

      return isItIn;
    };

    let pointsToAdd = 0;
    let isItIn = calculateIfGoesIn();
    //Testing value
    // isItIn = true;
    let newPlayerWithBall: Player | undefined;

    let asistant = atackingTeam.players.find((player) => player.lastPasser);

    if (this.isFreeThrowSerie && this.isFirstFreeThrowInTheSerie) {
      this.movePlayersToReboundOnFTPositions(defendingTeam, atackingTeam);

      this.isFirstFreeThrowInTheSerie = false;
    }

    if (isItIn) {
      if (this.freeThrowsLeft > 0) {
        this.log(
          `The ball goes in! The team ${isNaN(Number(atackingTeam.name)) ? atackingTeam.name : "the attacking team"} add 1 point to the scoreboard`,
        );
        pointsToAdd = 1;
      } else {
        if (
          shooterZoneUbicationId == ranges.closeToTheRim.id ||
          shooterZoneUbicationId == ranges.inShortRange.id ||
          shooterZoneUbicationId == ranges.behindTheBoard.id ||
          shooterZoneUbicationId == ranges.inMidRange.id
        ) {
          this.log(
            `The ball goes in! The team ${isNaN(Number(atackingTeam.name)) ? atackingTeam.name : "the attacking team"} add 2 points to the scoreboard`,
          );
          pointsToAdd = 2;
        } else {
          this.log(
            `The ball goes in! The team ${isNaN(Number(atackingTeam.name)) ? atackingTeam.name : "the attacking team"} add 3 points to the scoreboard`,
          );
          pointsToAdd = 3;
        }

        shooter.setShotAttempt(false);

        //After that i handle who get's the ball after the shot
        newPlayerWithBall = findNearestPlayerToPoint(
          defendingTeam.players,
          defendingTeam.name === "TeamA"
            ? teamARimUbication
            : teamBRimUbication,
        );

        // Whoever stands on the tile where the ball is inbounded has to
        // step aside first, otherwise two players end up on the same tile
        const throwInX =
          newPlayerWithBall.team === "TeamA"
            ? teamARimUbication[0] - 1
            : teamBRimUbication[0] + 1;
        const throwInY = teamARimUbication[1];

        const blocker = [...this.teamA.players, ...this.teamB.players].find(
          (p) =>
            p !== newPlayerWithBall &&
            p.ubicationX === throwInX &&
            p.ubicationY === throwInY,
        );

        if (blocker) {
          const freeTile = this.findFreeTileNear([throwInX, throwInY]);
          blocker.ubicationX = freeTile[0];
          blocker.ubicationY = freeTile[1];
        }

        //Move the new player with ball to own rim in player ubication
        newPlayerWithBall.movePlayerToOwnRim();

        this.rebuildGameboard();

        newPlayerWithBall.setHaveBall(true);
        newPlayerWithBall.setLastAction("passingOutbands");

        this.resetShotClockOnDefensiveHalf();

        // let newTeamWithBall =
        //   newPlayerWithBall.team === "TeamA" ? this.teamA : this.teamB;

        this.setCrossedHalfCourt(
          !isInBackHalfCourt(
            newPlayerWithBall.team === "TeamA",
            newPlayerWithBall.team,
            newPlayerWithBall.ubicationX,
          ),
        );

        this.log(
          `${isNaN(Number(newPlayerWithBall.name)) ? newPlayerWithBall.name : newPlayerWithBall.position} get the ball to start theyr posetion`,
        );

        this.passingFromOutbands = true;
      }
    } else {
      //If the shot is off
      if (this.freeThrowsLeft == 0) {
        //If it doesn't goes in handle who get's the rebound
        newPlayerWithBall = this.getRebounder(shooter);

        newPlayerWithBall.statsAddRebound(atackingTeam);

        if (newPlayerWithBall.team == atackingTeam.name) {
          atackingTeam.statsAddRebound(atackingTeam);
          this.resetShotClockOnOfensiveHalf();
        } else {
          defendingTeam.statsAddRebound(atackingTeam);
          this.resetShotClockOnDefensiveHalf();
        }

        newPlayerWithBall.setLastAction(
          newPlayerWithBall.team == atackingTeam.name ? "getOReb" : "getDReb",
        );

        newPlayerWithBall.setHaveBall(true);

        this.log(
          `The shot is off ${
            newPlayerWithBall.team == atackingTeam.name ? "but" : "and"
          } ${isNaN(Number(newPlayerWithBall.name)) ? newPlayerWithBall.name : newPlayerWithBall.position} gets the rebound!`,
        );
        shooterTeam.resetLastPasserForAllPlayers();

        shooter.setShotAttempt(false);
      }
    }

    //Then i handle the players status and stats
    shooter.setHaveBall(false);
    shooter.statsAddShotAttempt(pointsToAdd, isItIn, this.freeThrowsLeft > 0);

    if (asistant) {
      asistant.statsAddAssist();
    }

    //Finally i handle the team stats
    atackingTeam.statsAddShotAttempt(
      pointsToAdd,
      isItIn,
      !!asistant,
      this.freeThrowsLeft > 0,
    );

    if (this.freeThrowsLeft > 0) {
      this.freeThrowsLeft--;

      this.handleShot();

      return;
    }

    if (!!!newPlayerWithBall) {
      console.error("newPlayerWithBall not defined in handle shot");
      throw new Error("Error: newPlayerWithBall not defined in handle shot");
    }
    newPlayerWithBall.setHaveBall(true);

    this.teamA.resetLastPasserForAllPlayers();
    this.teamB.resetLastPasserForAllPlayers();

    this.setShotHasBeenAttempted(false);
    //End free throw series
    this.isFreeThrowSerie = false;
  }

  handlePlayerWait(type: WaitType): void {
    let activePlayer = this.getActivePlayer();

    if (activePlayer) {
      activePlayer.handleWait(type);

      const playerName = `The ${playerPositionDetection(
        activePlayer.position,
      )} of ${activePlayer.team}`;

      const narrationText =
        type == "overwhelmingWaiting"
          ? `${playerName} is now in an overwhelming waiting stance.`
          : type == "withCaution"
            ? `${playerName} is now waiting with caution.`
            : type == "withoutTheBall"
              ? `${playerName} is now waiting without the ball.`
              : `${playerName} is now doing a triple threat.`;

      this.handleEndTurn(
        narrationText,
        // If it's withCaution or tripleTheat return true, otherwise return false
        !!(type == "withCaution" || type == "tripleThreat"),
      );
    } else {
      console.error("activePlayer not found in handlePlayerWait");
      throw new Error("Error: activePlayer not found in handlePlayerWait");
    }
  }

  setShotHasBeenAttempted(value: boolean): void {
    this.shotHasBeenAttempted = value;
  }

  handleMovePlayer(
    player: Player,
    newUbication: Coordinate,
    typeOfMove: "move" | "dribbling",
  ): void {
    let isFoul = false;
    const positionResetsBefore = this.positionResets;

    let defensiveTeam = player.team === "TeamA" ? this.teamB : this.teamA;
    let atackingTeam = player.team === "TeamA" ? this.teamA : this.teamB;

    const evaluateDribblingOutcome = (): [boolean, Player | undefined] => {
      let isBallStolen = false;
      // Local variable to track if a foul occurred during the interaction
      let defenderInteracting: Player | undefined;

      // I only need close to where the ball moves since players can't move over other players
      // Note: ubications are not repeated (done in checkTilesThatWillInfluenceInTheCalculations)

      // newUbication is the movement (dx, dy), not a coordinate, so the
      // destination tile has to be calculated from the old position
      const destination: Coordinate = [
        oldUbication[0] + newUbication[0],
        oldUbication[1] + newUbication[1],
      ];

      let tilesThatWillInfluenceInCalculations =
        checkTilesThatWillInfluenceInTheCalculations(
          this.gameboard,
          oldUbication,
          destination,
        ).flat(); // In this case there will be no defenders in the tile of the ball

      let defensivePlayers = getDefensivePlayersInDribblingAction(
        defensiveTeam,
        tilesThatWillInfluenceInCalculations,
      );
      let totalDefensivePoints = 0;
      let defensivePlayersPoints: [Player, number][] = [];

      // Check the offensive player points on the dribble first to establish dynamic baseline
      let offensivePlayerPoints =
        calculateOffensivePlayerBallHandlingPoints(player);

      // Dynamic foul threshold based on offensive performance (40% of attacker's score)
      let defensivePointsFoulInDribbling = offensivePlayerPoints * 0.4;

      // Loop in the tiles that will influence in the calculations
      // For each defensive player
      defensivePlayers.forEach((defender, index) => {
        // Calculate defender points
        let defenderPoints = calculateDefenderPointsInDribbling(defender);

        if (defenderPoints < defensivePointsFoulInDribbling) {
          // Uncomment to force foul
          // if (0 < defensivePointsFoulInDribbling) {
          isFoul = true;
        }

        // Tactical weighting: Primary defender contributes 100%, help defenders contribute 50%
        let effectiveDefenderPoints =
          index === 0 ? defenderPoints : defenderPoints * 0.5;

        // Add the points to the sumatory of defenders points
        totalDefensivePoints += effectiveDefenderPoints;

        // Save data to check who gets the ball in case it's needed
        defensivePlayersPoints.push([defender, defenderPoints]);
      });

      // If defenders were found close to the attacker
      if (defensivePlayersPoints.length > 0) {
        let sortedPlayersWithPoints = defensivePlayersPoints.sort((a, b) => {
          if (isFoul) {
            // If it's foul I want to get the defender with the least points
            return a[1] - b[1];
          } else {
            // If it's not then order em to get the player who stole it
            return b[1] - a[1];
          }
        });

        // if (true) {
        if (offensivePlayerPoints < totalDefensivePoints && !isFoul) {
          isBallStolen = true;
        }

        defenderInteracting = sortedPlayersWithPoints[0][0];
      }

      return [isBallStolen, defenderInteracting];
    };

    let teamInMatch = player.team == "TeamA" ? this.teamA : this.teamB;
    let playerInMatch = teamInMatch.players.find(
      (p) => p.position === player.position,
    );

    if (!!!playerInMatch) {
      console.error("Active player not found while moving player");
      throw new Error("Error: Active player not found while moving player");
    }

    if (!!!playerInMatch.ubicationY || !!!playerInMatch.ubicationX) {
      console.error("player ubication is undefined while moving player");
      throw new Error(
        "Error: player ubication is undefined while moving player",
      );
    }

    let oldUbication: Coordinate = [
      playerInMatch?.ubicationX,
      playerInMatch?.ubicationY,
    ];

    if (typeOfMove === "dribbling") {
      //Evaluate if the ball gets stolen during the dribbling, is a foul or is succesfull
      let [isBallStolen, defenderInteracting] = evaluateDribblingOutcome();

      if (isFoul || isBallStolen) {
        if (defenderInteracting === undefined) {
          console.error(
            "defenderInteracting was expected to be defined in evaluateDribblingOutcome but it's not",
          );

          throw new Error(
            "Error: defenderInteracting was expected to be defined in evaluateDribblingOutcome but it's not",
          );
        }

        //If it's a foul
        if (isFoul) {
          this.handleFoul(defenderInteracting, player);
          //If the ball gets stolen
        } else if (isBallStolen) {
          defenderInteracting.setHaveBall(true);
          playerInMatch?.setHaveBall(false);

          defenderInteracting.statsAddSteal();
          defensiveTeam.statsAddSteal();

          player.statsAddTurnOver();
          atackingTeam.statsAddTurnOver();

          //Handle back court violation
          if (
            !isInBackHalfCourt(
              atackingTeam.name === "TeamA",
              defenderInteracting.team,
              defenderInteracting.ubicationX,
            )
          ) {
            this.setCrossedHalfCourt(true);
            this.resetShotClockOnOfensiveHalf();
          } else {
            this.resetShotClockOnDefensiveHalf();
          }

          //Handle narration and stats for the ball being stolen
          this.log(
            `${
              (defenderInteracting.name &&
                defenderInteracting.name.length === 0) ||
              !defenderInteracting.name
                ? `The ${playerPositionDetection(defenderInteracting.position)} of team A`
                : defenderInteracting.name
            }, reach for the ball and gets it!`,
          );
        }
      } else {
        if (
          this.haveCrossedHalfCourt &&
          isInBackHalfCourt(
            atackingTeam.name === "TeamA",
            player.team,
            //This is the new ubication of the player after moving, so this is the position to check if it's legal or not
            player.ubicationX + newUbication[0],
          )
        ) {
          this.handleViolation();
        } else if (
          !this.haveCrossedHalfCourt &&
          !isInBackHalfCourt(
            atackingTeam.name === "TeamA",
            player.team,
            //This is the new ubication of the player after moving, so this is the position to check if it's legal or not
            player.ubicationX + newUbication[0],
          )
        ) {
          this.setCrossedHalfCourt(true);
        }
      }
    }

    // A foul or a violation during the move repositions every player.
    // In that case the move is cancelled: applying it would move the player
    // from his new position, and he could end up on top of another player.
    if (this.positionResets !== positionResetsBefore) return;

    this.gameboard[oldUbication[1] - 1][oldUbication[0] - 1] = 0;

    playerInMatch?.movePlayer(newUbication[0], newUbication[1]);

    this.gameboard[playerInMatch?.ubicationY! - 1][
      playerInMatch?.ubicationX! - 1
    ] = playerInMatch?.team == "TeamA" ? 1 : 2;
  }

  handleStealAttempt(): void {
    let playerWithBall = this.getPlayerWithBall("handleStealAttempt");
    let defender = this.getActivePlayer();

    if (!defender) {
      console.error("Defender not found in handleStealAttempt");
      throw new Error("Error: defender not found in handleStealAttempt");
    }

    let atackingPlayerPoints =
      calculateOffensivePlayerBallHandlingPoints(playerWithBall);
    let defendersPointsInStealAttempt =
      calculateDefenderPointsInStealAttempt(defender);

    //If defender doesn't get enough points he commit a foul
    //Comment to force not commiting a foul
    if (
      defendersPointsInStealAttempt <
      atackingPlayerPoints * defensivePointsFoulInStealAttemptMultiplier
    ) {
      //If the atacker is shooting perform the calculations of the shot and handle it
      if (this.shotHasBeenAttempted) {
        this.handleShot(true);
      } else {
        this.handleFoul(defender, playerWithBall);
      }

      //If defender have more points than atacker he steals it
    } else if (defendersPointsInStealAttempt > atackingPlayerPoints) {
      //Uncomment to force a steal
      // if (0 < defendersPointsInStealAttempt) {
      let defensiveTeam = defender.team === "TeamA" ? this.teamA : this.teamB;
      let atackingTeam =
        playerWithBall.team === "TeamA" ? this.teamA : this.teamB;

      // If the ball gets stolen during a shot attempt, the shot is cancelled
      if (this.shotHasBeenAttempted) {
        this.cancelPendingShot();
      }

      defender.setHaveBall(true);
      playerWithBall?.setHaveBall(false);

      defender.statsAddSteal();
      defensiveTeam.statsAddSteal();

      playerWithBall.statsAddTurnOver();
      atackingTeam.statsAddTurnOver();

      //Handle back court violation and shot clock reset
      if (
        !isInBackHalfCourt(
          atackingTeam.name === "TeamA",
          defender.team,
          defender.ubicationX,
        )
      ) {
        this.setCrossedHalfCourt(true);
        this.resetShotClockOnDefensiveHalf();
      } else {
        this.resetShotClockOnOfensiveHalf();
      }

      //Handle narration and stats for the ball being stolen
      this.log(
        `${
          (defender.name && defender.name.length === 0) || !defender.name
            ? `The ${playerPositionDetection(defender.position)} of ${defender.team}`
            : defender.name
        }, reach for the ball and gets it!`,
      );
    } else {
      this.log(
        `${
          (defender.name && defender.name.length === 0) || !defender.name
            ? `The ${playerPositionDetection(defender.position)} of ${defender.team}`
            : defender.name
        }, reach for the ball but he doesn't gets it`,
      );
    }

    defender.actionPoints -= 1;
  }

  //------------------------------------END PLAYER ACTIONS METHODS----------------------------------------------------------------------------------------------------------

  //-----------------------------------START MATCH HANDLER METHODS----------------------------------------------------------------------------------------------------------
  resetShotClockOnDefensiveHalf(): void {
    this.shotClock = 24;
  }

  resetShotClockOnOfensiveHalf(): void {
    this.shotClock = 14;
  }

  handleViolation(): void {
    let defensiveTeam = this.teamA.getPlayerWithBall()
      ? this.teamB
      : this.teamA;

    let teamWithBall = defensiveTeam.name === "TeamA" ? this.teamB : this.teamA;
    teamWithBall.statsAddTurnOver();
    teamWithBall.getPlayerWithBall()?.statsAddTurnOver();

    this.movePlayersToOutOfBandsPositions(defensiveTeam, false);
  }

  jumpBall(): void {
    let pointsObteinedInTheJumpBallA = 0;
    let pointsObteinedInTheJumpBallB = 0;

    //I loop the calculation until ther's a winner
    while (pointsObteinedInTheJumpBallA === pointsObteinedInTheJumpBallB) {
      //Check the centers points in the jump ball
      this.teamA.players.forEach((player) => {
        if (player.position === "5") {
          pointsObteinedInTheJumpBallA = numberEntire(
            roll20SidesDice() + player.height + player.atleticism,
          );

          //Give feedback
          this.log(
            `${
              (player.name && player.name.length === 0) || !player.name
                ? `The ${playerPositionDetection(player.position)} of team A`
                : player.name
            }, get ${pointsObteinedInTheJumpBallA} points in the jump`,
          );
        }
      });

      //Check the centers points in the jump ball
      this.teamB.players.forEach((player) => {
        if (player.position === "5") {
          pointsObteinedInTheJumpBallB = numberEntire(
            roll20SidesDice() + player.height + player.atleticism,
          );

          //Give feedback
          this.log(
            `${
              player.name && player.name.length === 0
                ? `The ${playerPositionDetection(player.position)} of team B`
                : player.name
            }, get ${pointsObteinedInTheJumpBallB} points in the jump`,
          );
        }
      });

      //Check who win the jump ball
      let whoWinTheJump =
        pointsObteinedInTheJumpBallA - pointsObteinedInTheJumpBallB;

      if (whoWinTheJump > 0) {
        //If teamA won the jump ball give it to the PG of that team
        this.teamA.players.forEach((player) => {
          if (player.position === "1") {
            player.setHaveBall(true);

            //Give feedback
            this.log(
              `${this.teamA.name} won the jump. Now ${
                player.name && player.name.length === 0
                  ? `the ${playerPositionDetection(player.position)} of team A`
                  : player.name
              } have the ball.`,
            );

            this.setTeamTurn("TeamB");
          }
        });
      } else if (whoWinTheJump < 0) {
        //If teamB won the jump ball give it to the PG of that team
        this.teamB.players.forEach((player) => {
          if (player.position === "1") {
            player.setHaveBall(true);

            //Give feedback
            this.log(
              `${this.teamB.name} won the jump. Now ${
                player.name && player.name.length === 0
                  ? `the ${playerPositionDetection(player.position)} of team B`
                  : player.name
              } have the ball.`,
            );

            this.setTeamTurn("TeamA");
          }
        });
      } else {
        //Give feedback
        this.log(
          `Both players touch the ball at the same time! The jump ball continues`,
        );
      }
    }

    //Set the team with the ball
    if (this.teamTurn == "TeamA") {
      this.teamA.setTeamTurn(true);
    } else if (this.teamTurn == "TeamB") {
      this.teamB.setTeamTurn(true);
    }

    //Give players action points
    this.teamA.giveActionPointsToTeam();
    this.teamB.giveActionPointsToTeam();

    //Run clock
    this.runClock();
  }

  movePlayersToReboundOnFTPositions(
    defendingTeam: Team,
    atackingTeam: Team,
  ): void {
    this.positionResets++;

    const moveDefendersToReboundPositions = () => {
      defendingTeam.players.forEach((player) => {
        let appropriateDefensivePosition =
          player.team == "TeamA"
            ? teamADefensiveFTPositions
            : teamBDefensiveFTPositions;

        player.ubicationX =
          appropriateDefensivePosition[Number(player.position) - 1][0];
        player.ubicationY =
          appropriateDefensivePosition[Number(player.position) - 1][1];
      });
    };

    const moveAtackersToReboundPositions = (): void => {
      let positionIndex = 1;

      let teamUbications =
        atackingTeam.name == "TeamA"
          ? teamAOffensiveFTPositions
          : teamBOffensiveFTPositions;

      atackingTeam.players.forEach((player) => {
        // If its the shooter he goes to the free throw line
        if (player.lastAction === "shotAttempt") {
          player.ubicationX = teamUbications[0][0];
          player.ubicationY = teamUbications[0][1];
          // If not he goes to the next available rebounding position
        } else {
          player.ubicationX = teamUbications[positionIndex][0];
          player.ubicationY = teamUbications[positionIndex][1];

          positionIndex++;
        }
      });
    };

    // getInitialBoard returns a frozen board (it is also used for a constant).
    // The match needs its own copy that it can modify.
    this.gameboard = getInitialBoard(
      defendingTeam.name == "TeamA" ? "B" : "A",
    ).map((row) => [...row]);

    //Modify the classes of the players
    moveDefendersToReboundPositions();

    moveAtackersToReboundPositions();

    this.rebuildGameboard();
  }

  movePlayersToOutOfBandsPositions(
    defenderTeam: Team,
    atackingTeamKeepsPosetion: boolean = true,
  ): void {
    this.positionResets++;

    let atackingTeam = defenderTeam.name === "TeamA" ? this.teamB : this.teamA;
    let playerWithBall = atackingTeam.players.find((p) => p.haveBall);

    // A new round starts after the repositioning, so every pending selection
    // and reaction of the interrupted round is discarded. All the players are
    // cleaned (not only one per team) because a team can have two players
    // marked as selected at the same time: a waiting player that is acting
    // and the player that was selected for the round.
    [...this.teamA.players, ...this.teamB.players].forEach((p) =>
      p.setPlayerSelected(false),
    );
    this.waitingPlayers = [];

    if (!playerWithBall) {
      throw new Error(
        "Error: Player with ball not found while trying to move players to inbounds position",
      );
    }

    let ballUbication: Coordinate = [
      playerWithBall?.ubicationX,
      playerWithBall?.ubicationY,
    ];

    let closerOutOfBandsCoords = getClosestBorderToBall(ballUbication);

    let newTeamsPositions: Coordinate[][] = getNewTeamsPositions(
      atackingTeamKeepsPosetion,
      defenderTeam,
      closerOutOfBandsCoords,
    );

    let bothTeams = [this.teamA, this.teamB];

    this.secondsPassingFromOutbands = 0;
    this.passingFromOutbands = true;
    this.secondsCrossingHalfCourt = 0;

    playerWithBall.setHaveBall(false);

    bothTeams.forEach((t, tIndex) => {
      t.giveActionPointsToTeam();
      t.giveMovementLeftToAllPlayers();
      t.givePlayerHaveTurnToAllPlayers();
      t.setTeamTurnLeft(true);

      t.players.forEach((p, pIndex) => {
        //Clean previous position
        this.gameboard[p.ubicationY - 1][p.ubicationX - 1] = 0;

        //Move players on the players classes
        p.ubicationX = newTeamsPositions[tIndex][pIndex][0];
        p.ubicationY = newTeamsPositions[tIndex][pIndex][1];

        if (
          p.ubicationX === closerOutOfBandsCoords[0] &&
          p.ubicationY === closerOutOfBandsCoords[1]
        ) {
          //Give ball to new player passing the ball
          p.setLastAction("passingOutbands");
          p.setHaveBall(true);

          if (isInBackHalfCourt(p.team === "TeamA", p.team, p.ubicationX)) {
            this.haveCrossedHalfCourt = false;
          } else {
            this.haveCrossedHalfCourt = true;
          }
        }

        if (p.playerActive) {
          p.setActivePlayer(false);
        }
      });
    });

    // setActivePlayer(() => undefined);
    this.wasFaulInTheLastAction = true;

    newTeamsPositions.forEach((team, i) => {
      //Add new players positions to the gameboard
      team.forEach(([x, y]) => {
        this.gameboard[y - 1][x - 1] = i + 1;
      });
    });

    if (this.teamA.teamHaveTheBall()) {
      this.teamTurn = "TeamA";
      this.teamA.setTeamTurn(true);
      this.teamB.setTeamTurn(false);
    } else {
      this.teamTurn = "TeamB";
      this.teamB.setTeamTurn(true);
      this.teamA.setTeamTurn(false);
    }

    //Handle shot clcok reset
    if (this.haveCrossedHalfCourt) {
      this.resetShotClockOnOfensiveHalf();
    } else {
      this.resetShotClockOnDefensiveHalf();
    }

    this.rebuildGameboard();
  }

  setTeamTurn(team: string): void {
    this.teamTurn = team;
  }

  handleEndTurn(
    currentGameNarration?: string | undefined,
    isWaitingAction?: boolean,
  ): void {
    let activePlayer = this.getActivePlayer();
    let teamAIsAtacking = this.teamA.teamHaveTheBall();

    if (currentGameNarration) {
      this.log(currentGameNarration);
    }
    if (activePlayer) {
      //NOTE: Player is marked as not selected before entering addWaitingPlayersClose().
      activePlayer.setPlayerSelected(false);

      this.addWaitingPlayersClose();

      activePlayer.setActivePlayer(false);

      if (!isWaitingAction) {
        activePlayer.resetActionPoints();
        if (
          activePlayer.lastAction == "tripleThreat" ||
          activePlayer.lastAction == "withCaution"
        ) {
          activePlayer.setLastAction("");
        }
      }

      activePlayer.setMovementLeft(false);
      activePlayer.setPlayerHaveTurn(false);

      if (this.waitingPlayers.length > 0) {
        // Waiting players act right away, so nobody is selecting now. This
        // clears the selection turn that addWaitingPlayersClose may have given
        this.teamA.setTeamTurn(false);
        this.teamB.setTeamTurn(false);
        this.waitingPlayers[0].setActivePlayer(true);
        this.waitingPlayers[0].setPlayerSelected(true);

        this.log(
          `The ${playerPositionDetection(this.waitingPlayers[0].position)} of ${
            this.waitingPlayers[0].team
          } is now the active player.`,
        );

        this.waitingPlayers.shift();
      } else {
        let selectedPlayers = this.getSelectedPlayers();

        if (selectedPlayers[0] || selectedPlayers[1]) {
          if (selectedPlayers[0]) {
            this.teamA.setTeamTurn(false);
            this.teamB.setTeamTurn(false);

            selectedPlayers[0].setActivePlayer(true);
            selectedPlayers[0].setPlayerSelected(false);

            this.log(
              `The ${playerPositionDetection(selectedPlayers[0].position)} of ${
                selectedPlayers[0].team
              } is now the active player.`,
            );
          }

          if (selectedPlayers[1]) {
            selectedPlayers[1].setActivePlayer(true);
            selectedPlayers[1].setPlayerSelected(false);

            this.log(
              `The ${playerPositionDetection(selectedPlayers[1].position)} of ${
                selectedPlayers[1].team
              } is now the active player.`,
            );
          }
        } else if (
          this.teamA.doesPlayersHaveMovement() ||
          this.teamB.doesPlayersHaveMovement()
        ) {
          // A team only keeps its selection turn if it still has players left
          this.teamA.setTeamTurnLeft(this.teamA.doesPlayersHaveMovement());
          this.teamB.setTeamTurnLeft(this.teamB.doesPlayersHaveMovement());

          // The defending team selects first, but only if it has players left.
          // Otherwise the attacking team (which must have some) selects alone.
          const defendingTeam = teamAIsAtacking ? this.teamB : this.teamA;
          const attackingTeam = teamAIsAtacking ? this.teamA : this.teamB;
          const firstToSelect = defendingTeam.doesPlayersHaveMovement()
            ? defendingTeam
            : attackingTeam;

          this.setTeamTurn(firstToSelect.name);
          firstToSelect.setTeamTurn(true);
          this.log(`It's now ${firstToSelect.name} turn.`);
        } else {
          if (this.passingFromOutbands) {
            if (this.secondsPassingFromOutbands >= 5) {
              let atackingTeam = teamAIsAtacking ? this.teamA : this.teamB;

              this.log(
                `5 seconds violation! ${atackingTeam.name} have lost the ball.`,
              );

              this.consecutiveInboundViolations++;

              if (this.consecutiveInboundViolations >= 3) {
                this.log(
                  "Three 5 seconds violations in a row: the match is over.",
                );
                this.gameOver = true;
                return;
              }
              this.handleViolation();
            } else {
              this.secondsPassingFromOutbands++;
              this.log(
                `A second has passed without passing the ball on the inboud.`,
              );
              this.log(`${5 - this.secondsPassingFromOutbands} seconds left`);
            }
          } else {
            this.runClock();
          }

          if (!this.gameOver) {
            //Give players action points and movement left
            this.teamA.giveActionPointsToTeam();
            this.teamA.giveMovementLeftToAllPlayers();
            this.teamA.givePlayerHaveTurnToAllPlayers();
            this.teamA.setTeamTurnLeft(true);

            this.teamB.giveActionPointsToTeam();
            this.teamB.giveMovementLeftToAllPlayers();
            this.teamB.givePlayerHaveTurnToAllPlayers();
            this.teamB.setTeamTurnLeft(true);
          }

          if (
            this.shotClock === 0 ||
            this.is3SecsViolation() ||
            this.is8SecsViolation()
          ) {
            if (this.shotClock === 0) {
              this.log(
                `The buzzer beats! ${teamAIsAtacking ? this.teamA.name : this.teamB.name} have lost the ball!`,
              );
            } else if (this.is3SecsViolation()) {
              this.log(
                `The wisle blows! An atacking player was more than 3 secs on the ofensive paint. ${teamAIsAtacking ? this.teamA.name : this.teamB.name} have lost the ball!`,
              );
            } else if (this.is8SecsViolation()) {
              this.log(
                `The wisle blows! The ball didn't reach the front court in 8 secs! ${teamAIsAtacking ? this.teamA.name : this.teamB.name} have lost the ball!`,
              );
            }

            this.handleViolation();
          } else {
            if (teamAIsAtacking) {
              this.setTeamTurn("TeamA");
              this.teamA.setTeamTurn(true);
              this.teamB.setTeamTurn(false);
            } else {
              this.setTeamTurn("TeamB");
              this.teamB.setTeamTurn(true);
              this.teamA.setTeamTurn(false);
            }
          }
        }
      }
    } else {
      console.error("activePlayer not found in handleEndTurn");
      throw new Error("Error: activePlayer not found in handleEndTurn");
    }
  }

  runClock(): void {
    if (this.timeLeft.seconds == 0) {
      this.timeLeft.minutes--;
      this.timeLeft.seconds = 59;
    } else {
      this.timeLeft.seconds--;
    }

    if (this.timeLeft.minutes == 0 && this.timeLeft.seconds == 0) {
      if (this.quarter < 4) {
        this.quarter++;
        this.timeLeft.minutes = 6;
      } else if (this.teamA.stats.points == this.teamB.stats.points) {
        this.quarter++;
        this.timeLeft.minutes = 3;
      } else {
        this.gameOver = true;
      }
      this.resetShotClockOnDefensiveHalf();
    }

    if (
      this.timeLeft.minutes === 0 &&
      this.timeLeft.seconds < 24 &&
      this.timeLeft.seconds < this.shotClock
    ) {
      this.shotClock = 999;
    } else {
      this.shotClock--;
    }

    let atackingTeam = this.teamA.teamHaveTheBall() ? this.teamA : this.teamB;

    if (!this.haveCrossedHalfCourt) {
      this.secondsCrossingHalfCourt++;
    }

    if (this.shotHasBeenAttempted) {
      this.handleShot();

      //3 secs on paint resets if ther's a shot attempt
      atackingTeam.players.forEach((p: Player) => {
        p.secsInOPaint = 0;
      });
    } else {
      atackingTeam.players.forEach((p: Player) => {
        let playerIsInOPaint = isInOffensivePaint(
          atackingTeam.name === "TeamA",
          p,
        );

        if (playerIsInOPaint) {
          p.secsInOPaint++;
        } else {
          p.secsInOPaint = 0;
        }
      });
    }
  }

  setCrossedHalfCourt(newValue: boolean): void {
    this.haveCrossedHalfCourt = newValue;
  }

  //------------------------------------END MATCH HANDLER METHODS-----------------------------------------------------------------------------------------------------------
}

// Every command that changes the match is atomic
const ATOMIC_COMMANDS = [
  "start",
  "selectPlayer",
  "movePlayer",
  "passBall",
  "stealAttempt",
  "wait",
  "shoot",
  "endTurn",
] as const;

for (const name of ATOMIC_COMMANDS) {
  const original = Match.prototype[name] as unknown as (
    this: Match,
    ...args: unknown[]
  ) => void;

  Object.defineProperty(Match.prototype, name, {
    value: function (this: Match, ...args: unknown[]): void {
      this.runAtomically(() => original.apply(this, args));
    },
    writable: true,
    configurable: true,
  });
}
