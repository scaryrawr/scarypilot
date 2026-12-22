import { realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

const unicodeSpaces = /[\u00a0\u2000-\u200a\u202f\u205f\u3000]/u;

// Pi expands @, ~, file URLs, and several Unicode-space aliases before I/O.
// This pilot rejects those forms and requires an existing canonical path so
// Pi cannot fall back to a differently normalized path after this check.
export function resolvePilotPath(input, project, toolName) {
  const value = input === undefined && toolName === "ls" ? "." : input;

  if (
    typeof value !== "string" ||
    !value ||
    value.startsWith("@") ||
    value.startsWith("~") ||
    /^file:/iu.test(value) ||
    unicodeSpaces.test(value)
  ) {
    return undefined;
  }

  try {
    const root = realpathSync(project);
    const target = realpathSync(resolve(root, value));
    const fromRoot = relative(root, target);

    if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
      return undefined;
    }

    return target;
  } catch {
    return undefined;
  }
}

export function registerPilotGuard(pi, project, readyFile) {
  const root = realpathSync(project);

  pi.on("tool_call", (event, ctx) => {
    // Tool arguments are model-supplied data at the native execution boundary.
    if (
      !["read", "ls"].includes(event.toolName) ||
      typeof event.input !== "object" ||
      event.input === null ||
      Array.isArray(event.input) ||
      realpathSync(ctx.cwd) !== root ||
      !resolvePilotPath(event.input.path, root, event.toolName)
    ) {
      return { block: true, reason: "Path is outside the Pi pilot policy", terminate: true };
    }
  });

  pi.on("session_start", (_event, ctx) => {
    if (realpathSync(ctx.cwd) !== root) throw new Error("Unexpected Pi pilot project");

    writeFileSync(readyFile, "ready\n", { flag: "wx", mode: 0o600 });
  });
}

export default function pilotGuard(pi) {
  const project = process.env.PI_PILOT_PROJECT;
  const readyFile = process.env.PI_PILOT_GUARD_READY;

  if (!project || !readyFile) throw new Error("Pi pilot guard configuration is missing");

  registerPilotGuard(pi, project, readyFile);
}
