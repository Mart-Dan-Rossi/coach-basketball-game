import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CLIENT = "coach-basketball-game";
const posix = (p) => p.split(path.sep).join("/");

// What Git tracks, with its exact case: a Linux checkout will have exactly this
const tracked = new Set(
  execFileSync("git", ["ls-files", "-z", CLIENT], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean),
);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const sources = walk(path.join(CLIENT, "src")).filter((file) =>
  /\.(tsx?|jsx?|css)$/.test(file),
);

// The only dynamic part the code uses in an image name
const DYNAMIC = "${teamLetterProps.toUpperCase()}";

let checked = 0;
const missing = [];
const notChecked = [];

function verify(file, repoPath) {
  checked++;
  if (!tracked.has(repoPath)) missing.push(`${posix(file)} -> ${repoPath}`);
}

for (const file of sources) {
  const text = fs.readFileSync(file, "utf8");

  // CSS: url(...) is resolved from the folder of the stylesheet
  if (file.endsWith(".css")) {
    for (const match of text.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/g)) {
      const url = match[1];
      if (/^(https?:|data:|#)/.test(url)) continue;
      verify(
        file,
        path.posix.normalize(
          path.posix.join(path.posix.dirname(posix(file)), url),
        ),
      );
    }
    continue;
  }

  // Code: "./img/..." is served from the public folder. The "i" flag finds
  // "./Img/" too, which is exactly the mistake this check is looking for
  for (const match of text.matchAll(/\.\/img\/[^"'`]+/gi)) {
    const reference = match[0];
    const variants = reference.includes(DYNAMIC)
      ? ["A", "B"].map((letter) => reference.replace(DYNAMIC, letter))
      : [reference];

    for (const variant of variants) {
      if (variant.includes("${")) {
        notChecked.push(`${posix(file)} -> ${variant}`);
        continue;
      }
      verify(file, `${CLIENT}/public/${variant.slice(2)}`);
    }
  }
}

console.log(
  `IMAGES: ${checked} references checked against the files Git tracks, ${missing.length} problems`,
);
missing.forEach((item) => console.log("  MISSING:", item));
notChecked.forEach((item) => console.log("  NOT CHECKED (dynamic):", item));
process.exitCode = missing.length > 0 ? 1 : 0;