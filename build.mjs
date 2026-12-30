import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const root = process.cwd();
const dist = path.join(root, "dist");

// 1. Run verification tests before building
console.log("Running verification tests...");
execSync("node --test test/*.test.mjs", { stdio: "inherit" });

// 2. Clean and recreate dist/
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const copyTargets = ["index.html", "css", "js", "vendor"];
for (const item of copyTargets) {
  const src = path.join(root, item);
  const dst = path.join(dist, item);
  fs.cpSync(src, dst, { recursive: true });
}

// 3. Copy index.html -> 404.html for clean static fallback
fs.copyFileSync(path.join(dist, "index.html"), path.join(dist, "404.html"));

console.log(`Build complete -> ${dist}`);
