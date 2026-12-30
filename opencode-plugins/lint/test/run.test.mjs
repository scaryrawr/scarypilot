import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { formatLintFailure, runLinters } from "../src/run.ts";

async function waitFor(check, timeoutMs = 2000) {
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    if (await check()) return true;

    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  return false;
}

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

test("missing commands inside wrappers and unavailable cargo clippy fail open", async () => {
  const report = await runLinters(
    [
      {
        id: "bun-lint",
        label: "bun lint",
        command: "bun",
        args: ["run", "lint"],
        cwd: process.cwd(),
      },
      {
        id: "cargo-clippy",
        label: "cargo clippy",
        command: "cargo",
        args: ["clippy"],
        cwd: process.cwd(),
      },
    ],
    1000,
    (entry) =>
      Promise.resolve(
        entry.id === "bun-lint"
          ? result({ code: 127, stderr: "command not found\n" })
          : result({
              code: 1,
              stderr: "error: 'cargo-clippy' is not installed for the toolchain 'stable-x86_64'\n",
            }),
      ),
  );

  assert.deepEqual(report.failures, []);
  assert.equal(report.warnings.length, 2);
  assert.match(report.warnings[0], /bun lint command not found.*skipped/);
  assert.match(report.warnings[1], /cargo clippy unavailable.*not installed.*skipped/);
});

test(
  "timeout settles even when a detached descendant keeps stdio pipes open",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "opencode-lint-detached-"));

    t.after(() => rmSync(root, { recursive: true, force: true }));

    const pidFile = path.join(root, "detached.pid");

    const script = [
      'const { spawn } = require("node:child_process");',
      'const { writeFileSync } = require("node:fs");',
      'const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {',
      "  detached: true,",
      '  stdio: "inherit",',
      "});",
      `writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));`,
      "setTimeout(() => {}, 5000);",
    ].join("\n");

    const started = Date.now();

    const report = await runLinters(
      [
        {
          id: "oxlint",
          label: "slow",
          command: process.execPath,
          args: ["-e", script],
          cwd: root,
        },
      ],
      250,
    );

    assert.deepEqual(report.failures, []);
    assert.match(report.warnings[0], /timed out/);
    assert.ok(Date.now() - started < 2000);

    const pid = Number(readFileSync(pidFile, "utf8"));

    if (pid > 0) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // The descendant already exited.
      }
    }
  },
);

test(
  "timeouts kill descendants and aborts cancel in-flight linters",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "opencode-lint-run-"));

    t.after(() => rmSync(root, { recursive: true, force: true }));

    const pidFile = path.join(root, "child.pid");

    const script = [
      'const { spawn } = require("node:child_process");',
      'const { writeFileSync } = require("node:fs");',
      'const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });',
      `writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));`,
      "setInterval(() => {}, 1000);",
    ].join("\n");

    const started = Date.now();

    const report = await runLinters(
      [
        {
          id: "oxlint",
          label: "slow",
          command: process.execPath,
          args: ["-e", script],
          cwd: root,
        },
      ],
      300,
    );

    assert.deepEqual(report.failures, []);
    assert.match(report.warnings[0], /timed out/);
    assert.ok(Date.now() - started < 2000);
    const childPid = Number(readFileSync(pidFile, "utf8"));

    assert.ok(childPid > 0);

    const gone = await waitFor(() => {
      try {
        process.kill(childPid, 0);

        return false;
      } catch (error) {
        return error.code === "ESRCH";
      }
    });

    assert.ok(gone, `grandchild ${childPid} survived the timeout`);

    const controller = new AbortController();

    const pending = runLinters(
      [
        {
          id: "oxlint",
          label: "slow",
          command: process.execPath,
          args: ["-e", "setInterval(() => {}, 1000)"],
          cwd: root,
        },
      ],
      5000,
      undefined,
      controller.signal,
    );

    setTimeout(() => controller.abort(), 100);
    assert.deepEqual(await pending, { failures: [], warnings: [] });
  },
);
