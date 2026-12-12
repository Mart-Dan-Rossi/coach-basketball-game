import { useEffect, useState } from "react";

// Re-renders every `everyMs` while `active`, and returns the current time of
// this browser. It is only used to measure how long ago an update arrived
export function useNow(active: boolean, everyMs: number = 250): number {
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    if (!active) return;
    setNow(performance.now());
    const id = setInterval(() => setNow(performance.now()), everyMs);
    return () => clearInterval(id);
  }, [active, everyMs]);

  return now;
}

// Seconds left until `deadline`. Everything is measured on the server's clock
// except the time elapsed since the update arrived, which is measured here,
// so the clock of the browser (right or wrong) doesn't matter
export function secondsLeft(
  deadline: number | null,
  serverNow: number,
  receivedAt: number,
  now: number,
): number | null {
  if (deadline === null) return null;

  const elapsed = Math.max(0, now - receivedAt);
  const msLeft = deadline - serverNow - elapsed;
  return Math.max(0, Math.ceil(msLeft / 1000));
}
