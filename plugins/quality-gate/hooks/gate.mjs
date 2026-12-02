#!/usr/bin/env node
// Thin host adapter for Copilot and Codex stop hooks: read the event on stdin, run the
// portable quality gate, and print that host's stop decision on stdout. Gate errors must
// never trap an agent, so unexpected failures allow the stop and report to stderr.
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { evaluateStop } from "./checks.mjs";

const STOP_EVENTS = new Set(["Stop", "agentStop", "SubagentStop"]);

export function dataDirectory(env = process.env) {
  if (env.PLUGIN_DATA) return path.resolve(env.PLUGIN_DATA);

  return path.join(
    env.CODEX_HOME || path.join(os.homedir(), ".codex"),
    "cache",
    "scarypilot",
    "quality-gate",
  );
}

export function handleEvent(event, options = {}) {
  const eventName = event?.hook_event_name ?? event?.hookEventName;

  if (eventName && !STOP_EVENTS.has(eventName)) return {};

  const env = options.env ?? process.env;

  const cwd =
    typeof event?.cwd === "string" && event.cwd
      ? event.cwd
      : env.COPILOT_PROJECT_DIR || env.CLAUDE_PROJECT_DIR || process.cwd();

  const verdict = evaluateStop(
    { ...event, cwd },
    {
      dataRoot: options.dataRoot ?? dataDirectory(env),
      env,
      spawn: options.spawn,
      now: options.now,
    },
  );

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
