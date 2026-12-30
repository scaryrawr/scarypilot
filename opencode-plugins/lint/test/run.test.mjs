import assert from "node:assert/strict";
import { test } from "node:test";
import { formatLintFailure, runLinters } from "../src/run.ts";

function linter(id, command, args = []) {
  return { id, label: id, command, args, cwd: process.cwd() };
}

function result(overrides = {}) {
  return {
    code: 0,
    stdout: "",
    stderr: "",
    timedOut: false,
    unavailable: false,
    ...overrides,
  };
}

test("passing linters produce neither failures nor warnings", async () => {
  const calls = [];

  const report = await runLinters(
    [linter("one", "one"), linter("two", "two")],
    1000,
    (entry, timeoutMs) => {
      calls.push([entry.id, timeoutMs]);

      return Promise.resolve(result({ stdout: "ok" }));
    },
  );

  assert.deepEqual(calls, [
    ["one", 1000],
    ["two", 1000],
  ]);
  assert.deepEqual(report, { failures: [], warnings: [] });
});

test("failures include command, exit code and output, and the continuation asks for a repair", async () => {
  const report = await runLinters(
    [linter("lint", "bun", ["run", "lint"]), linter("clippy", "cargo", ["clippy"])],
    5000,
    (entry) =>
      Promise.resolve(
        entry.id === "lint"
          ? result({ code: 2, stderr: "first problem\n" })
          : result({ code: 101, stdout: "second problem\n" }),
      ),
  );

  assert.deepEqual(report.warnings, []);
  assert.equal(report.failures.length, 2);
  assert.match(report.failures[0], /^\$ bun run lint \(exit 2\)\nfirst problem$/);
  assert.match(report.failures[1], /^\$ cargo clippy \(exit 101\)\nsecond problem$/);

  const message = formatLintFailure(report.failures);

  assert.match(message, /Lint failed\. Fix the issues caused by your changes/);
  assert.match(message, /Do not disable lint rules/);
  assert.match(message, /\$ bun run lint \(exit 2\)/);
  assert.match(message, /second problem/);
});

test("missing tools, timeouts and runner errors warn and fail open", async () => {
  const report = await runLinters(
    [linter("missing", "missing"), linter("slow", "slow"), linter("broken", "broken")],
    50,
    (entry) => {
      if (entry.id === "missing") return Promise.resolve(result({ unavailable: true, code: null }));

      if (entry.id === "slow") return Promise.resolve(result({ timedOut: true, code: null }));

      return Promise.reject(new Error("spawn exploded"));
    },
  );

  assert.deepEqual(report.failures, []);
  assert.equal(report.warnings.length, 3);
  assert.match(report.warnings[0], /missing command not found.*skipped/);
  assert.match(report.warnings[1], /slow timed out after 0s.*skipped/);
  assert.match(report.warnings[2], /broken could not run.*spawn exploded.*skipped/);
});

test("long diagnostics keep only the tail", async () => {
  const report = await runLinters([linter("lint", "lint")], 1000, () =>
    Promise.resolve(result({ code: 1, stdout: `${"x".repeat(5000)}last line\n` })),
  );

  assert.equal(report.failures.length, 1);
  assert.match(report.failures[0], /last line/);
  assert.ok(report.failures[0].length < 4200, `failure was ${report.failures[0].length} chars`);
});

test("default runner executes real commands and handles failures, missing tools and timeouts", async () => {
  const failed = await runLinters(
    [
      {
        id: "bun-lint",
        label: "test lint",
        command: process.execPath,
        args: ["-e", "console.error('bad lint'); process.exit(3)"],
        cwd: process.cwd(),
      },
    ],
    5000,
  );

  assert.equal(failed.failures.length, 1);
  assert.match(failed.failures[0], /\(exit 3\)/);
  assert.match(failed.failures[0], /bad lint/);

  const missing = await runLinters(
    [
      {
        id: "oxlint",
        label: "missing",
        command: "definitely-not-a-real-open-lint-binary",
        args: [],
        cwd: process.cwd(),
      },
    ],
    5000,
  );

  assert.deepEqual(missing.failures, []);
  assert.match(missing.warnings[0], /command not found.*skipped/);

  const timeout = await runLinters(
    [
      {
        id: "oxlint",
        label: "slow",
        command: process.execPath,
        args: ["-e", "setTimeout(() => {}, 5000)"],
        cwd: process.cwd(),
      },
    ],
    50,
  );

  assert.deepEqual(timeout.failures, []);
  assert.match(timeout.warnings[0], /timed out after 0s.*skipped/);
});
