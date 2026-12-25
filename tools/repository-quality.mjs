import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  changedPaths,
  changeToken,
  loadConfig,
  renderCheck,
  runChecks,
} from "../plugins/quality-gate/hooks/checks.mjs";

const root = path.resolve(import.meta.dirname, "..");

let watched;

// Watches only the files already changed at the first snapshot; a file that starts changing
// mid-run is not evidence about the files the checks judged.
export function changedFilesSnapshot() {
  watched ??= changedPaths(root);

  return changeToken(root, watched);
}

export function checkRepositoryQuality(names = [], run = runChecks, settle = null) {
  const config = loadConfig(root);

  if (!config?.enabled || !config.checks?.length) {
    throw new Error("Repository .quality-gate.json must enable a non-empty list of checks");
  }

  const selected = names.length
    ? names.map((name) => {
        const check = config.checks.find((entry) => entry.name === name);

        if (!check) throw new Error(`Repository .quality-gate.json must configure ${name}`);

        return check;
      })
    : config.checks;

  const checks = selected.map((check) => ({
    ...check,
    command: renderCheck(check, null),
  }));

  const before = settle?.();
  const outcome = run(root, checks, { timeoutSec: config.timeout_sec });

  if (outcome.status === "passed" && outcome.results.every((check) => check.status === "passed")) {
    return {};
  }

  // Opt-in, by both the host and .quality-gate.json, for read-only checks: changed files that
  // moved during the run mean another writer is still editing. Only ordinary failures wait; a
  // timeout or a missing tool says the checks could not run at all.
  const judged =
    outcome.status !== "timeout" &&
    outcome.results.every((check) => check.status !== "unavailable");

  if (settle && config.defer_on_concurrent_edits && judged && settle() !== before) {
    console.error(
      "Repository checks ran while files were still changing; judging at a later stop.",
    );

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
      "rerun the required checks in .quality-gate.json before finishing. Do not disable checks or change unrelated code. " +
      "If tooling is unavailable or a failure is pre-existing, report the blocker explicitly; " +
      "do not claim the checks passed.\n\n" +
      diagnostics.join("\n\n"),
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.stdout.write(`${JSON.stringify(checkRepositoryQuality(process.argv.slice(2)))}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
