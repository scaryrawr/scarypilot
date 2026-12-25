import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { checkStop } from "./copilot-stop.mjs";
import { checkRepositoryQuality } from "./repository-quality.mjs";

const root = path.resolve(import.meta.dirname, "..");

function passed(checks) {
  return {
    status: "passed",
    results: checks.map((check) => ({ ...check, status: "passed" })),
    failures: [],
  };
}

function failed(checks) {
  return {
    status: "failed",
    results: checks.map((check) => ({ ...check, status: "failed" })),
    failures: checks.map((check) => ({
      ...check,
      code: 1,
      tail: `${check.name} needs repair`,
    })),
  };
}

test("OpenCode can run just format and lint from the shared configuration", () => {
  const result = checkRepositoryQuality(["format", "lint"], (cwd, checks, options) => {
    assert.equal(cwd, root);
    assert.deepEqual(
      checks.map((check) => check.command),
      ["bun fmt --check --changed=main", "bun run lint"],
    );
    assert.equal(options.timeoutSec, 100);

    return failed(checks);
  });

  assert.equal(result.decision, "block");
  assert.match(result.reason, /format needs repair/);
  assert.match(result.reason, /lint needs repair/);
  assert.doesNotMatch(result.reason, /test needs repair/);
});

test("all failures reach the continuation prompt with their commands and diagnostic tails", () => {
  const result = checkStop({}, (_cwd, checks) => failed(checks));

  assert.equal(result.decision, "block");

  for (const name of ["format", "lint", "test"]) {
    assert.ok(result.reason.includes(`${name} needs repair`));
  }

  assert.match(result.reason, /\$ bun fmt --check --changed=main \(exit 1\)/);
  assert.match(result.reason, /\$ bun run lint \(exit 1\)/);
  assert.match(result.reason, /\$ bun run test \(exit 1\)/);
});

test("missing tools block completion even when the shared runner reports no failing checks", () => {
  const result = checkStop({}, (_cwd, checks) => {
    const outcome = passed(checks);
    outcome.results[1].status = "unavailable";

    return outcome;
  });

  assert.equal(result.decision, "block");
  assert.match(result.reason, /\$ bun run lint\nTool unavailable/);
});

test("timeouts block completion and identify every unfinished check", () => {
  const result = checkStop({}, (_cwd, checks) => ({
    status: "timeout",
    results: [{ ...checks[0], status: "passed" }],
    failures: [],
  }));

  assert.equal(result.decision, "block");
  assert.match(result.reason, /did not finish within 100 seconds/);
  assert.match(result.reason, /\$ bun run lint/);
  assert.match(result.reason, /\$ bun run test/);
});

test("repair turns keep blocking beyond the plugin's retry budget until every check passes", () => {
  for (let attempt = 0; attempt < 10; attempt++) {
    let calls = 0;

    const result = checkStop({ stop_hook_active: true }, (_cwd, checks) => {
      calls++;

      return attempt < 9 ? failed(checks) : passed(checks);
    });

    assert.equal(calls, 1);

    if (attempt < 9) {
      assert.equal(result.decision, "block");
      assert.match(result.reason, /needs repair/);
    } else {
      assert.deepEqual(result, {});
    }
  }
});

test("subagent stops are left to the parent without running checks", () => {
  const result = checkStop(
    { sessionId: "child", agentId: "child", parentAgentId: "parent", stop_hook_active: false },
    () => assert.fail("a subagent stop must not run the repository checks"),
  );

  assert.deepEqual(result, {});
});

test("failures found while changed files are still moving wait for a later stop", () => {
  const tokens = ["before", "after"];

  const result = checkStop(
    {},
    (_cwd, checks) => failed(checks),
    () => tokens.shift(),
  );

  assert.deepEqual(result, {});

  const settled = checkStop(
    {},
    (_cwd, checks) => failed(checks),
    () => "same",
  );

  assert.equal(settled.decision, "block");

  const shared = checkRepositoryQuality(["format"], (_cwd, checks) => failed(checks));

  assert.equal(shared.decision, "block", "the OpenCode runner never defers failures");

  for (const outcome of [
    (checks) => ({ ...passed(checks), results: [{ ...checks[0], status: "unavailable" }] }),
    () => ({ status: "timeout", results: [], failures: [] }),
  ]) {
    const moving = ["before", "after"];

    const blocked = checkStop(
      {},
      (_cwd, checks) => outcome(checks),
      () => moving.shift(),
    );

    assert.equal(blocked.decision, "block", "checks that could not run are never deferred");
  }
});

test("configured command emits blocking JSON for invalid input", () => {
  const config = JSON.parse(readFileSync(path.join(root, ".github/hooks/quality.json"), "utf8"));
  const [hook] = config.hooks.agentStop;

  for (const input of ["not json", '{"stop_hook_active":"false"}', "null"]) {
    const result = spawnSync(hook.command, {
      shell: true,
      cwd: path.resolve(root, hook.cwd),
      input,
      encoding: "utf8",
    });

    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).decision, "block");
    assert.match(result.stderr, /Copilot stop hook failed/);
  }
});
