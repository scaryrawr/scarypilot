import path from "node:path";
import { Plugin } from "@opencode/plugin";
import type { PluginOptions } from "@opencode/plugin";
import type { LinterCommand } from "./detect.ts";
import { detectLinters } from "./detect.ts";
import { execLinter, formatCommand, formatLintFailure, runLinters } from "./run.ts";

const id = "scarypilot-lint";
const DEFAULT_TIMEOUT_MS = 120_000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 600_000;

function configuredTimeout(options: PluginOptions) {
  const value = options.timeoutMs;

  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_TIMEOUT_MS &&
    value <= MAX_TIMEOUT_MS
  ) {
    return Math.floor(value);
  }

  return DEFAULT_TIMEOUT_MS;
}

function isDisabled(options: PluginOptions) {
  if (options.enabled === false) return true;
  const flag = process.env.SCARYPILOT_LINT_DISABLE;

  return flag === "1" || flag === "true";
}

function resolveSessionRoot(directory: string, subpath: string | undefined) {
  if (!subpath || subpath === ".") return directory;

  const resolved = path.resolve(directory, subpath);
  const relative = path.relative(directory, resolved);

  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return directory;
  }

  return resolved;
}

export default Plugin.define({
  id,
  async setup(ctx) {
    if (isDisabled(ctx.options)) return;

    // Tool hooks and host commands cannot inspect the active sandbox filesystem.
    if (ctx.location.workspaceID) return;

    const timeoutMs = configuredTimeout(ctx.options);
    const controller = new AbortController();

    const hook = await ctx.session.hook("experimental.idle", async (event) => {
      try {
        if (event.background?.length) return;
        const session = await ctx.session.get({ sessionID: event.sessionID });

        // Let the parent that owns the combined work run the repository checks.
        if (session.parentID) return;

        const directory = session.location?.directory ?? ctx.location.directory;
        const root = resolveSessionRoot(directory, session.subpath);
        const linters = detectLinters(root);

        // A globally enabled plugin must stay silent in projects with no linter.
        if (linters.length === 0) return;

        const allowed: LinterCommand[] = [];

        for (const linter of linters) {
          if (controller.signal.aborted) return;

          try {
            await ctx.permission.assert({
              sessionID: event.sessionID,
              action: "shell",
              resources: [formatCommand(linter)],
            });
            allowed.push(linter);
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);

            console.warn(`[${id}] ${linter.label} skipped: ${detail}`);
          }
        }

        if (allowed.length === 0) return;

        const report = await runLinters(allowed, timeoutMs, execLinter, controller.signal);

        if (controller.signal.aborted) return;

        for (const warning of report.warnings) console.warn(`[${id}] ${warning}`);

        if (report.failures.length === 0) return;
        const reason = formatLintFailure(report.failures);

        // Execution timestamps move on a new agent turn, not on compaction or reload.
        // A repair turn shares the execution, so one failing lint asks once and then warns.
        const execution = JSON.stringify([session.time.busy, session.time.idle]);
        const stored = await ctx.storage.get(event.sessionID);

        if (stored === execution) {
          console.warn(
            `[${id}] ${event.sessionID} is still failing lint after a repair attempt:\n${reason}`,
          );

          return;
        }

        await ctx.session.synthetic({
          sessionID: event.sessionID,
          description: "Lint checks failed",
          text: reason,
        });

        if (controller.signal.aborted) return;
        await ctx.storage.set(event.sessionID, execution);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);

        console.warn(`[${id}] lint check failed: ${detail}`);
      }
    });

    return () => {
      controller.abort();
      hook.dispose();
    };
  },
});
