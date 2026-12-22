import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { registerPilotGuard, resolvePilotPath } from "./pi-path-guard.mjs";

test("Pi pilot guard blocks aliases before the tool can read outside the project", (t) => {
  const root = mkdtempSync(join(tmpdir(), "pi-pilot-guard-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, "project");
  const agent = join(root, "agent");
  mkdirSync(project);
  mkdirSync(agent);
  const candidate = join(project, "SKILL.md");
  const secret = join(agent, "settings.json");
  writeFileSync(candidate, "candidate");
  writeFileSync(secret, "private");
  symlinkSync(secret, join(project, "escape"));

  const handlers = new Map();
  const readyFile = join(root, "ready");
  registerPilotGuard({ on: (name, handler) => handlers.set(name, handler) }, project, readyFile);
  handlers.get("session_start")({}, { cwd: project });
  assert.equal(readFileSync(readyFile, "utf8"), "ready\n");
  const guard = handlers.get("tool_call");
  assert.equal(
    guard({ toolName: "read", input: { path: candidate } }, { cwd: project }),
    undefined,
  );
  assert.equal(resolvePilotPath(undefined, project, "ls"), realpathSync(project));

  for (const path of [
    pathToFileURL(secret).href,
    pathToFileURL(candidate).href,
    `@${secret}`,
    "~/secret",
    ".\u00a0/secret",
    secret,
    "escape",
    "missing",
  ]) {
    let readAttempted = false;
    const decision = guard({ toolName: "read", input: { path } }, { cwd: project });

    if (!decision?.block) {
      readAttempted = true;
      readFileSync(path);
    }

    assert.equal(decision?.block, true, path);
    assert.equal(readAttempted, false, path);
  }

  assert.equal(guard({ toolName: "bash", input: {} }, { cwd: project }).block, true);
  assert.equal(guard({ toolName: "ls", input: "not-an-object" }, { cwd: project }).block, true);
});
