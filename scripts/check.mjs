#!/usr/bin/env node
// Pre-flight check for `make dev`: fail fast with a clear message instead of
// a half-running app (e.g. the site up but the Go data service missing).
// Usage: node scripts/check.mjs [webPort]
import { execFileSync } from "node:child_process";
import net from "node:net";

const webPort = Number(process.argv[2] ?? 3003);
const problems = [];

// Node 22.6+ (the TS unit tests use --experimental-strip-types).
const [nMaj, nMin] = process.versions.node.split(".").map(Number);
if (nMaj < 22 || (nMaj === 22 && nMin < 6)) {
  problems.push(`Node 22.6+ is required, found ${process.versions.node}. Run: brew upgrade node`);
}

// Go 1.22+ (the data service uses Go 1.22 routing patterns).
try {
  const out = execFileSync("go", ["version"], { encoding: "utf8" }); // "go version go1.24.7 darwin/arm64"
  const m = out.match(/go(\d+)\.(\d+)/);
  if (!m || Number(m[1]) < 1 || (Number(m[1]) === 1 && Number(m[2]) < 22)) {
    problems.push(`Go 1.22+ is required, found: ${out.trim()}. Run: brew upgrade go`);
  }
} catch {
  problems.push("Go is not installed. The data service needs it. Run: brew install go");
}

// Ports: try to bind them exactly as the servers will.
function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, () => s.close(() => resolve(true)));
  });
}
if (!(await portFree(8080))) {
  problems.push("Port 8080 is in use; the data service needs it. See what holds it: lsof -nP -iTCP:8080 -sTCP:LISTEN");
}
if (!(await portFree(webPort))) {
  problems.push(`Port ${webPort} is in use. Pick another: make dev WEB_PORT=3010`);
}

if (problems.length) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
console.log(`✓ Go, Node, port 8080 and port ${webPort} look good`);
