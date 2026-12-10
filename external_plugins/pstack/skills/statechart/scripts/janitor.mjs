import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// skills/statechart/scripts/janitor.ts
import fs from "node:fs";
import { finished } from "node:stream/promises";

// skills/statechart/scripts/kill.ts
import { spawn } from "node:child_process";
var killGroup = (pid2) => new Promise((resolve) => {
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid2), "/t", "/f"], { stdio: "ignore" }).on("error", () => resolve()).on("exit", () => resolve());
    return;
  }
  try {
    process.kill(-pid2, "SIGKILL");
  } catch {
  }
  resolve();
});

// skills/statechart/scripts/janitor.ts
var [pid, ...dirs] = process.argv.slice(2);
var input = "";
process.stdin.setEncoding("utf8").on("data", (chunk) => input += chunk);
await finished(process.stdin).catch(() => {
});
var running = !input.includes("exited");
var groupOutlivesWorker = process.platform !== "win32";
if (running || groupOutlivesWorker) await killGroup(Number(pid));
for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
