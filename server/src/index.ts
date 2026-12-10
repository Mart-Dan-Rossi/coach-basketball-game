import { startGameServer } from "./server.js";

const port = Number(process.env.PORT ?? 3001);

// Shorter than the real 60 s, to test the automatic actions by hand.
// Anything that isn't a sensible number is ignored: a NaN would make the
// server act in a loop
const requested = Number(process.env.TURN_TIMEOUT_MS);
const turnTimeoutMs =
  Number.isFinite(requested) && requested >= 1000 ? requested : undefined;

const server = await startGameServer({ port, turnTimeoutMs });
console.log(
  `Server listening on http://localhost:${server.port}` +
    (turnTimeoutMs ? ` (turn timeout ${turnTimeoutMs} ms)` : ""),
);
