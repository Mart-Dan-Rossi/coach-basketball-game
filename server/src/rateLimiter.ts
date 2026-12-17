// A token bucket: `capacity` messages can go through at once, and the bucket
// is refilled at `perSecond`
export class RateLimiter {
  private tokens: number;
  private last: number;

  constructor(
    private readonly capacity: number,
    private readonly perSecond: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  // True if the message may go on, false if it has to be dropped
  allow(): boolean {
    const time = this.now();
    const elapsed = (time - this.last) / 1000;
    this.last = time;

    this.tokens = Math.min(
      this.capacity,
      this.tokens + elapsed * this.perSecond,
    );
    if (this.tokens < 1) return false;

    this.tokens -= 1;
    return true;
  }
}
