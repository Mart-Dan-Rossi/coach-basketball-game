import { isDeepStrictEqual } from "node:util";
import {
  createMatch,
  executeCommand,
  getInitialPlayerStatsOnCreation,
  parseCommand,
  createCommandActions,
} from "@basket/shared";

const garbage: unknown[] = [
  null,
  undefined,
  42,
  "endTurn",
  [],
  {},
  { type: 5 },
  { type: "nope" },
  { type: "start" },
  { type: "toSnapshot" },
  { type: "constructor" },
  { type: "__proto__" },
  { type: "selectPlayer" },
  { type: "selectPlayer", position: 3 },
  { type: "selectPlayer", position: "0" },
  { type: "selectPlayer", position: "6" },
  { type: "selectPlayer", position: "1 " },
  { type: "move", mode: "fly", dx: 0, dy: 1 },
  { type: "move", mode: "move", dx: 2, dy: 0 },
  { type: "move", mode: "move", dx: 0.5, dy: 0 },
  { type: "move", mode: "move", dx: "1", dy: 0 },
  { type: "move", mode: "move", dx: NaN, dy: 0 },
  { type: "move", mode: "move", dx: Infinity, dy: 0 },
  { type: "move", mode: "move", dx: null, dy: 0 },
  { type: "move", mode: "move", dx: 0, dy: 0 },
  { type: "move", mode: "move", dx: 1 },
  { type: "pass" },
  { type: "pass", receiver: [1] },
  { type: "pass", receiver: [1, 2, 3] },
  { type: "pass", receiver: [0, 1] },
  { type: "pass", receiver: [29, 1] },
  { type: "pass", receiver: [1, 16] },
  { type: "pass", receiver: [1.5, 2] },
  { type: "pass", receiver: ["1", "2"] },
  { type: "pass", receiver: "1,2" },
  { type: "wait" },
  { type: "wait", waitType: "dance" },
  { type: "wait", waitType: 4 },
];

const valid: [unknown, unknown][] = [
  [
    { type: "selectPlayer", position: "3" },
    { type: "selectPlayer", position: "3" },
  ],
  [
    { type: "move", mode: "dribbling", dx: -1, dy: 1 },
    { type: "move", mode: "dribbling", dx: -1, dy: 1 },
  ],
  [
    { type: "pass", receiver: [28, 15] },
    { type: "pass", receiver: [28, 15] },
  ],
  [
    { type: "wait", waitType: "tripleThreat" },
    { type: "wait", waitType: "tripleThreat" },
  ],
  [{ type: "stealAttempt" }, { type: "stealAttempt" }],
  [{ type: "shoot" }, { type: "shoot" }],
  [
    { type: "endTurn", extra: "dropped", __proto__: { admin: true } },
    { type: "endTurn" },
  ],
];

let problems = 0;

for (const input of garbage) {
  try {
    parseCommand(input);
    console.log("ACCEPTED (should be rejected):", JSON.stringify(input));
    problems++;
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !error.message.startsWith("Invalid command")
    ) {
      console.log("WRONG ERROR for", JSON.stringify(input), error);
      problems++;
    }
  }
}

for (const [input, expected] of valid) {
  try {
    if (!isDeepStrictEqual(parseCommand(input), expected)) {
      console.log("NOT CLEAN:", JSON.stringify(input));
      problems++;
    }
  } catch (error) {
    console.log("REJECTED (should be accepted):", JSON.stringify(input), error);
    problems++;
  }
}

// Garbage must never touch the match
const positions = ["1", "2", "3", "4", "5"];
const stats = () => positions.map((p) => getInitialPlayerStatsOnCreation(p));
const match = createMatch(stats(), stats());
match.start();
const before = JSON.stringify(match.toSnapshot());

for (const input of garbage) {
  for (const side of ["TeamA", "TeamB"] as const) {
    try {
      executeCommand(match, side, input);
      console.log("EXECUTED garbage:", JSON.stringify(input));
      problems++;
    } catch {
      /* expected */
    }
  }
}
if (JSON.stringify(match.toSnapshot()) !== before) {
  console.log("The match changed after garbage commands");
  problems++;
}

// The translator used by the screen: every action becomes a valid message
{
  const sent: unknown[] = [];
  const actions = createCommandActions((command) => sent.push(command));

  actions.selectPlayer("TeamA", "3");
  actions.movePlayer("TeamA", "dribbling", -1, 1);
  actions.passBall("TeamA", [5, 7]);
  actions.stealAttempt("TeamA");
  actions.wait("TeamA", "withCaution");
  actions.shoot("TeamA");
  actions.endTurn("TeamA");

  const expected = [
    { type: "selectPlayer", position: "3" },
    { type: "move", mode: "dribbling", dx: -1, dy: 1 },
    { type: "pass", receiver: [5, 7] },
    { type: "stealAttempt" },
    { type: "wait", waitType: "withCaution" },
    { type: "shoot" },
    { type: "endTurn" },
  ];

  if (!isDeepStrictEqual(sent, expected)) {
    console.log("TRANSLATOR sent something different:", JSON.stringify(sent));
    problems++;
  }
  for (const message of sent) {
    try {
      parseCommand(message);
    } catch (error) {
      console.log(
        "TRANSLATOR message rejected:",
        JSON.stringify(message),
        error,
      );
      problems++;
    }
  }
  if (sent.some((message) => "side" in (message as object))) {
    console.log("TRANSLATOR: a message carries the team");
    problems++;
  }
}

console.log(
  `COMMANDS: ${garbage.length} malformed rejected | ${valid.length} valid accepted | ${problems} problems`,
);
process.exitCode = problems > 0 ? 1 : 0;
