import { secondsLeft } from "./useCountdown";

test("counts down from what the server said", () => {
  // 60 s left according to the server, update received at t = 1000
  expect(secondsLeft(60_000, 0, 1000, 1000)).toBe(60);
  expect(secondsLeft(60_000, 0, 1000, 1000 + 20_000)).toBe(40);
  // It rounds up: with 0.1 s left it still says 1
  expect(secondsLeft(60_000, 0, 1000, 1000 + 59_900)).toBe(1);
  expect(secondsLeft(60_000, 0, 1000, 1000 + 70_000)).toBe(0);
});

test("a server clock far from the browser's makes no difference", () => {
  const serverNow = 1_800_000_000_000;
  expect(secondsLeft(serverNow + 45_000, serverNow, 5, 5)).toBe(45);
});

test("there is nothing to count without a deadline", () => {
  expect(secondsLeft(null, 0, 0, 0)).toBeNull();
});

test("a 'now' older than the update doesn't add time", () => {
  expect(secondsLeft(60_000, 0, 1000, 900)).toBe(60);
});
