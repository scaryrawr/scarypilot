import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig, renderCheck, runChecks } from "../plugins/quality-gate/hooks/checks.mjs";

const root = path.resolve(import.meta.dirname, "..");

export function checkStop(input, run = runChecks) {
  if (
    !input ||
    typeof input !== "object" ||
    (input.stop_hook_active !== undefined && typeof input.stop_hook_active !== "boolean")
  ) {
    throw new Error("Expected an agentStop payload with an optional boolean stop_hook_active");
  }

  const config = loadConfig(root);

  if (!config?.enabled || !config.checks?.length) {
    throw new Error("Repository .quality-gate.json must enable a non-empty list of checks");
  }

  const checks = config.checks.map((check) => ({
    ...check,
    command: renderCheck(check, null),
  }));

  const outcome = run(root, checks, { timeoutSec: config.timeout_sec });

  if (outcome.status === "passed" && outcome.results.every((check) => check.status === "passed")) {
    return {};
  }

  const diagnostics = outcome.failures.map(
    (failure) => `$ ${failure.command} (exit ${failure.code})\n${failure.tail}`,
  );

  for (const check of outcome.results) {
    if (check.status === "unavailable") {
      diagnostics.push(`$ ${check.command}\nTool unavailable; restore the required tooling.`);
    }
  }

  if (outcome.status === "timeout") {
    diagnostics.push(
      `Checks did not finish within ${config.timeout_sec} seconds:\n` +
        checks
          .slice(outcome.results.length)
          .map((check) => `$ ${check.command}`)
          .join("\n"),
    );
  }

  return {
    decision: "block",
    reason:
      "Repository quality checks are not green. Fix the issues caused by your changes, then " +
      "rerun all checks in .quality-gate.json before finishing. Do not disable checks or change unrelated code. " +
      "If tooling is unavailable or a failure is pre-existing, report the blocker explicitly; " +
      "do not claim the checks passed.\n\n" +
      diagnostics.join("\n\n"),
  };
}

async function main() {
  let payload = "";

  for await (const chunk of process.stdin) payload += chunk;

  process.stdout.write(`${JSON.stringify(checkStop(JSON.parse(payload)))}\n`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Copilot stop hook failed: ${message}`);
    process.stdout.write(
      `${JSON.stringify({
        decision: "block",
        reason: `Copilot quality checks could not run: ${message}. Fix the hook failure before finishing.`,
      })}\n`,
    );
  });
}
