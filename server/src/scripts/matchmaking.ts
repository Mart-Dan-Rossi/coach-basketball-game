import { isDeepStrictEqual } from "node:util";
import { Match, type ServerMessage } from "@basket/shared";
import { Matchmaker, type Connection } from "../matchmaking.js";

class FakeConnection implements Connection {
  match: Match | null = null;
  errors: string[] = [];
  ended: unknown = null;
  you: string | null = null;
  constructor(readonly id: string) {}

  send(message: ServerMessage): void {
    const received = JSON.parse(JSON.stringify(message)) as ServerMessage;
    if (received.type === "error") {
      this.errors.push(received.message);
      return;
    }
    this.match = Match.fromClientView(received.view, this.match?.narration ?? []);
    this.you = received.status.you;
    this.ended = received.status.ended;
  }
}

let total = 0;
let problems = 0;
function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (!condition) problems++;
  console.log(`${condition ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
}

// 1. Two players are matched, the coin decides the sides
{
  const mm = new Matchmaker({ coinFlip: () => true });
  const p1 = new FakeConnection("p1");
  const p2 = new FakeConnection("p2");

  mm.join(p1);
  check("one player waits in the queue", mm.waiting === 1 && p1.match === null);
  mm.join(p2);
  check("the second one starts the match", mm.waiting === 0 && mm.activeRooms === 1);
  check("the coin decides the sides", p1.you === "TeamA" && p2.you === "TeamB");
  check("both received the match", p1.match !== null && p2.match !== null);
}
{
  const mm = new Matchmaker({ coinFlip: () => false });
  const p1 = new FakeConnection("p1");
  const p2 = new FakeConnection("p2");
  mm.join(p1);
  mm.join(p2);
  check("the other side of the coin swaps them", p1.you === "TeamB" && p2.you === "TeamA");
}

// 2. Leaving the queue, repeating the request and disconnecting while waiting
{
  const mm = new Matchmaker();
  const p1 = new FakeConnection("p1");
  const p2 = new FakeConnection("p2");

  mm.join(p1);
  mm.join(p1);
  check("asking twice does not duplicate the player", mm.waiting === 1);
  mm.leaveQueue(p1);
  check("leaving the queue empties it", mm.waiting === 0);

  mm.join(p1);
  mm.disconnect(p1);
  mm.join(p2);
  check("a player that disconnected while waiting is not matched",
    mm.waiting === 1 && mm.activeRooms === 0);
}

// 3. Many players at once: everybody gets a partner and a different room
{
  const mm = new Matchmaker();
  const players = Array.from({ length: 11 }, (_, i) => new FakeConnection(`p${i}`));
  players.forEach((p) => mm.join(p));
  check("11 players make 5 matches and one waits",
    mm.activeRooms === 5 && mm.waiting === 1, `${mm.activeRooms} rooms`);
}

// 4. The team comes from the seat and never from the message
{
  const mm = new Matchmaker({ coinFlip: () => true });
  const a = new FakeConnection("a");
  const b = new FakeConnection("b");
  mm.join(a);
  mm.join(b);

  const pending = a.match!.getPendingTeam()!;
  const [actor, spectator] = pending === "TeamA" ? [a, b] : [b, a];

  mm.command(spectator, { type: "selectPlayer", position: "1", side: pending });
  check("a player can't act for the other team by adding a 'side' to the message",
    spectator.errors.length === 1);

  const before = JSON.stringify(actor.match!.toSnapshot());
  mm.command(actor, { type: "selectPlayer", position: "1" });
  check("the player whose turn it is can act", actor.errors.length === 0);
  check("and the match moved on", JSON.stringify(a.match!.toSnapshot()) !== before);

  const stranger = new FakeConnection("stranger");
  mm.command(stranger, { type: "endTurn" });
  check("somebody who is not in a match is told so",
    stranger.errors[0] === "You are not in a match");
}

// 5. When a match ends, its seats are freed
{
  let ended = 0;
  const clock = {
    time: 0,
    timers: new Map<number, { at: number; fn: () => void }>(),
    next: 1,
    now() { return this.time; },
    setTimeout(fn: () => void, ms: number) {
      const id = this.next++;
      this.timers.set(id, { at: this.time + ms, fn });
      return id;
    },
    clearTimeout(h: unknown) { this.timers.delete(h as number); },
    advance(ms: number) {
      const target = this.time + ms;
      for (;;) {
        let id = -1; let at = Infinity;
        for (const [k, t] of this.timers) if (t.at <= target && t.at < at) { id = k; at = t.at; }
        if (id === -1) break;
        const t = this.timers.get(id)!;
        this.timers.delete(id);
        this.time = t.at;
        t.fn();
      }
      this.time = target;
    },
  };

  const mm = new Matchmaker({ clock, coinFlip: () => true, onMatchEnded: () => ended++ });
  const a = new FakeConnection("a");
  const b = new FakeConnection("b");
  mm.join(a);
  mm.join(b);

  mm.disconnect(a);
  clock.advance(200_000);
  check("200 s disconnected ends the match and frees the seats",
    ended === 1 && mm.activeRooms === 0);
  check("the opponent was told", (b.ended as { reason?: string } | null)?.reason === "forfeit");

  mm.join(a);
  mm.join(b);
  check("both can look for a new match", mm.activeRooms === 1);
}

console.log(`\nMATCHMAKING: ${total} checks, ${problems} problems`);
process.exitCode = problems > 0 ? 1 : 0;