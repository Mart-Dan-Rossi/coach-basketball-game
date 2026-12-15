import fs from "node:fs";
import path from "node:path";

// `shared` runs in the server, where there is no browser and no React
const FORBIDDEN = [
  {
    pattern: /from\s+["'](react|react-dom|react-hot-toast|react-router(-dom)?)["']/,
    why: "imports a UI package",
  },
  { pattern: /\bReact\./, why: "uses the React namespace" },
  {
    pattern: /\b(window|document|localStorage|sessionStorage)\./,
    why: "uses a browser global",
  },
];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const problems = [];
for (const file of walk("shared/src").filter((f) => f.endsWith(".ts"))) {
  fs.readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, index) => {
      for (const { pattern, why } of FORBIDDEN) {
        if (pattern.test(line)) {
          problems.push(`${file}:${index + 1} ${why}: ${line.trim()}`);
        }
      }
    });
}

console.log(`SHARED: ${problems.length} problems`);
problems.forEach((problem) => console.log("  ", problem));
process.exitCode = problems.length > 0 ? 1 : 0;