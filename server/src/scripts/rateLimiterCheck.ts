import { RateLimiter } from "../rateLimiter.js";

let total = 0;
let problems = 0;
function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (!condition) problems++;
  console.log(
    `${condition ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`,
  );
}

let time = 0;
const limiter = new RateLimiter(5, 2, () => time);

const burst = Array.from({ length: 7 }, () => limiter.allow()).filter(
  Boolean,
).length;
check(
  "5 messages go through at once and the rest don't",
  burst === 5,
  `${burst}`,
);

time += 500; // 2 per second: one more token
check(
  "half a second later exactly one more goes through",
  limiter.allow() && !limiter.allow(),
);

time += 60_000;
const afterSilence = Array.from({ length: 7 }, () => limiter.allow()).filter(
  Boolean,
).length;
check(
  "a long silence doesn't store more than the burst",
  afterSilence === 5,
  `${afterSilence}`,
);

console.log(`\nLIMITER: ${total} checks, ${problems} problems`);
process.exitCode = problems > 0 ? 1 : 0;
