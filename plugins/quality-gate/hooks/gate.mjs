#!/usr/bin/env node
// Thin host adapter for Copilot and Codex stop hooks: read the event on stdin, run the
// portable quality gate, and print that host's stop decision on stdout. Gate errors must
// never trap an agent, so unexpected failures allow the stop and report to stderr.
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { evaluateStop } from "./checks.mjs";

const STOP_EVENTS = new Set(["Stop", "agentStop"]);

// Quiet verdicts are the normal outcome; anything else that allows a stop has to explain
// itself, so a skipped sweep, a missing tool, or a red check that rode out the budget is
// never indistinguishable from a passing one.
const QUIET_NOTES = new Set([
  "all checks passed",
  "checks already passed for these changes",
  "no outstanding changes",
  "no checks apply to the changed files",
]);

export function dataDirectory(env = process.env) {
  if (env.PLUGIN_DATA) return path.resolve(env.PLUGIN_DATA);

  return path.join(
    env.CODEX_HOME || path.join(os.homedir(), ".codex"),
    "cache",
    "scarypilot",
    "quality-gate",
  );
}

export function allowanceNotes(verdict) {
  if (verdict.block || QUIET_NOTES.has(verdict.note)) return [];

  const lines = [`quality-gate allowed the stop: ${verdict.note} (in ${verdict.root})`];

  for (const check of verdict.unavailable ?? [])
    lines.push(`  skipped ${check.name}: tool unavailable (${check.command})`);

  for (const result of verdict.incomplete ?? [])
    lines.push(`  ran before the timeout: ${result.name} (${result.command})`);

  for (const failure of verdict.failures ?? [])
    lines.push(`  still failing: ${failure.name} (${failure.command}) exited ${failure.code}`);

  return lines;
}

export function handleEvent(event, options = {}) {
  const eventName = event?.hook_event_name ?? event?.hookEventName;

  if (eventName && !STOP_EVENTS.has(eventName)) return {};

  // Copilot also reports each subagent's stop. Sibling agents may still be editing then, and the
  // parent that owns their combined work is gated when it stops.
  if (event?.agentId ?? event?.agent_id ?? event?.parentAgentId ?? event?.parent_agent_id)
    return {};

  const env = options.env ?? process.env;

  const cwd =
    typeof event?.cwd === "string" && event.cwd
      ? event.cwd
      : env.COPILOT_PROJECT_DIR || process.cwd();

  const verdict = evaluateStop(
    { ...event, cwd },
    {
      dataRoot: options.dataRoot ?? dataDirectory(env),
      env,
      spawn: options.spawn,
      now: options.now,
      platform: options.platform,
      kill: options.kill,
    },
  );

  const notes = allowanceNotes(verdict);

  if (notes.length) (options.stderr ?? process.stderr).write(`${notes.join("\n")}\n`);

  return verdict.block ? { decision: "block", reason: verdict.reason } : {};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  let payload = "";

  for await (const chunk of process.stdin) payload += chunk;

  let output = {};

  try {
    output = handleEvent(JSON.parse(payload || "{}"));
  } catch (error) {
    console.error(`quality-gate hook allowed the stop: ${error.message}`);
  }

  process.stdout.write(`${JSON.stringify(output)}\n`);
}
