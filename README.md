# Basketball Tactics

A turn-based basketball tactics game for two players, playable online in the browser.

**Play it:** https://mart-dan-rossi.github.io/coach-basketball-game/ — choose _Play online_ to join the waiting list or _New game_ and play on the same browser.

> The server runs on a free plan. If nobody has played for a while, the first connection can take up to a minute or two while it wakes up.

![An online match](docs/online-match.png)

## How a match works

- Two teams of five players on a 28 × 15 grid. Four quarters of 6 minutes, with a 3 minute overtime if the score is tied.
- Every round each team selects one of its players that still has a turn. The game compares both players, with a dice roll involved, to decide who acts first.
- A player spends action points to move, dribble, pass, try to steal the ball, take a waiting stance, shoot or end the turn. A waiting stance lets him react when an opponent comes close.
- When every player has acted, one second of game time passes and any pending shot is resolved.
- Fouls with free throws, rebounds and violations (3 seconds in the paint, 5 seconds to inbound, 8 seconds to cross the half court, back court, shot clock).
- Height, weight, athleticism, defence, rebounding, scoring and playmaking change the odds of every dice roll.

## Architecture

```mermaid
flowchart LR
  A[Browser of player A] <-- Socket.IO --> S[Server]
  B[Browser of player B] <-- Socket.IO --> S
  S --> R[Room: one match and its timers]
  R --> E[shared: game engine]
```

| Folder                   | What it is                                                                     |
| ------------------------ | ------------------------------------------------------------------------------ |
| `shared/`                | The game engine: pure TypeScript with no UI, used by the server and the client |
| `server/`                | Express and Socket.IO: matchmaking, one `Room` per match, timers, limits       |
| `coach-basketball-game/` | The React client                                                               |

Decisions worth knowing:

- **The server is the authority.** A client only sends commands ("move by 1,0"), never results. The team that sends a command is decided by the server, never by the message, and every message is validated before it reaches the engine.
- **Every player gets their own view.** The opponent's pending selection is hidden until both have chosen, and the match narration is sent incrementally so a message doesn't grow with the match.
- **Commands are atomic.** If one fails halfway, the match is restored exactly as it was.
- **Timers.** 60 seconds without acting and the server acts for the player. 200 seconds disconnected and the match is lost. Three consecutive 5 second inbound violations close an abandoned match.
- **Identity by token.** A random token kept in the browser identifies the player, so reloading the page returns to the same match. A second tab replaces the first.
- **Limits.** A cap on messages per second per connection, on simultaneous connections and on message size, and a check of the origin of browsers.

## Run it locally

```bash
npm install
npm run build:shared
npm run dev:server    # terminal 1, port 3001
npm run dev:client    # terminal 2, port 3000
```

Open `http://localhost:3000/online` and `http://localhost:3000/online?profile=b` in two tabs: the profile makes each tab a different player. To see the automatic actions quickly, start the server with `TURN_TIMEOUT_MS=5000` (Git Bash, macOS or Linux).

## Tests

![Tests](https://github.com/Mart-Dan-Rossi/coach-basketball-game/actions/workflows/tests.yml/badge.svg?branch=monorepo)

```bash
npm run room -w server          # timers, disconnections, a full match between two clients
npm run matchmaking -w server   # queue, sides, tokens, resigning
npm run network -w server       # real Socket.IO clients over TCP
npm run commands -w server      # malformed messages are rejected
npm run layouts -w server       # every out of bounds position is valid
npm run limiter -w server       # the message limiter
npm test -w coach-basketball-game
```

A bot plays whole matches with random valid commands and checks the rules after every one of them (no two players on a tile, one ball, the board in sync with the players...). The dice are seeded, so every failure can be repeated exactly:

```bash
SEED=1 MAX_STEPS=150000 npm run play -w server
```

## Deployment

The client is built by GitHub Actions and published on GitHub Pages (`.github/workflows/deploy-client.yml`). The server runs on Render (`render.yaml`).
The server is deployed by Render only after every check of the commit has passed.

## Known limitations

- Both teams are generic: custom teams are not available online yet.
- The sides don't switch at half time yet.
- The board can't be played with the keyboard.
- Matches live in the memory of the server, so a restart ends them.
- The client is built with Create React App, which is no longer maintained. `npm audit` reports advisories in its build tooling (none of it is deployed) and in `react-router` 6. Migrating to Vite and to React Router 7 is planned.

## Credits

- vectors created by brgfx, [Freepik](https://www.freepik.es/vectores/fondo).
