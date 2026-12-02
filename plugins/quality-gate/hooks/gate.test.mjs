import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateStop, fingerprint, loadConfig, planChecks, renderCheck } from "./checks.mjs";
import { handleEvent } from "./gate.mjs";

const root = mkdtempSync(path.join(os.tmpdir(), "quality-gate-"));
const gateScript = fileURLToPath(new URL("./gate.mjs", import.meta.url));
const PASS = 'node -e "process.exit(0)"';
const FAIL = "node -e \"console.error('expected one failure'); process.exit(1)\"";
const ENV = { ...process.env, QUALITY_GATE_DISABLE: "" };

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);

  return result.stdout.trim();
}

function repository(name, files) {
  const directory = mkdtempSync(path.join(root, `${name}-`));

  git(directory, "init", "-q", "--initial-branch=main");
  git(directory, "config", "user.email", "gate@example.com");
  git(directory, "config", "user.name", "Quality Gate Tests");

  for (const [relative, contents] of Object.entries(files)) {
    const file = path.join(directory, relative);

    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }

  git(directory, "add", "-A");
  git(directory, "commit", "-qm", "seed");

  return directory;
}

function configure(directory, config) {
  writeFileSync(path.join(directory, ".quality-gate.json"), JSON.stringify(config));
  git(directory, "add", "-A");
  git(directory, "commit", "-qm", "configure");

  return directory;
}

function stop(directory, { now = () => 1_000_000, env = ENV } = {}) {
  const dataRoot = path.join(root, `data-${Math.random().toString(36).slice(2)}`);

  return evaluateStop(
    { hook_event_name: "Stop", session_id: "session-1", cwd: directory },
    { dataRoot, env, now },
  );
}

test("finishing with no outstanding changes runs nothing", () => {
  const directory = configure(repository("clean", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
  });

  assert.deepEqual(stop(directory), {
    block: false,
    note: "no outstanding changes",
    root: directory,
  });
});

test("changes outside known tool families skip the sweep", () => {
  const directory = configure(repository("docs", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
  });

  writeFileSync(path.join(directory, "README.md"), "# Guide\n");

  const verdict = stop(directory);

  assert.equal(verdict.block, false);
  assert.match(verdict.note, /no checks apply/);
});

test("a failing check blocks the stop with its command and output", () => {
  const directory = configure(repository("fail", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL, families: ["js"] }],
  });

  mkdirSync(path.join(directory, "src"), { recursive: true });
  writeFileSync(path.join(directory, "src", "app.ts"), "export const one = 2;\n");

  const verdict = stop(directory);

  assert.equal(verdict.block, true);
  assert.equal(verdict.blocks, 1);
  assert.match(verdict.reason, /lint \(`node -e/);
  assert.match(verdict.reason, /exited 1/);
  assert.match(verdict.reason, /expected one failure/);
  assert.match(verdict.reason, /Blocked stop 1 of 3/);
});

test("a passing sweep allows the stop and caches the verdict for the same content", () => {
  const counter = path.join(root, "cache-count.txt");
  const tick = `node -e 'const fs=require("fs");const f="${counter}";fs.writeFileSync(f,String(Number(fs.readFileSync(f,"utf8"))+1))'`;

  const directory = configure(repository("cache", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "test", command: tick }],
  });

  const dataRoot = path.join(root, "data-cache");

  writeFileSync(counter, "0\n");

  writeFileSync(path.join(directory, "app.ts"), "export const one = 2;\n");

  const counts = () => Number(readFileSync(counter, "utf8"));

  const first = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_000 },
  );

  assert.equal(first.block, false);
  assert.deepEqual(first.checks, ["test"]);
  assert.equal(counts(), 1);

  const second = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_001 },
  );

  assert.equal(second.cached, true);
  assert.equal(counts(), 1);

  writeFileSync(path.join(directory, "app.ts"), "export const one = 3;\n");

  const third = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_002 },
  );

  assert.equal(third.cached, undefined);
  assert.equal(counts(), 2);
});

test("one blocked verdict is reported once and the stop is allowed after the budget", () => {
  const directory = configure(repository("budget", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    max_blocks: 2,
  });

  const dataRoot = path.join(root, "data-budget");
  const event = { hook_event_name: "Stop", session_id: "session-1", cwd: directory };

  writeFileSync(path.join(directory, "app.ts"), "export const one = 2;\n");

  const first = evaluateStop(event, { dataRoot, env: ENV, now: () => 1_000_000 });
  const duplicate = evaluateStop(event, { dataRoot, env: ENV, now: () => 1_020_000 });
  const second = evaluateStop(event, { dataRoot, env: ENV, now: () => 1_061_000 });
  const third = evaluateStop(event, { dataRoot, env: ENV, now: () => 1_122_000 });

  assert.equal(first.blocks, 1);
  assert.equal(duplicate.blocks, 1);
  assert.equal(duplicate.reason, first.reason);
  assert.equal(second.blocks, 2);
  assert.equal(third.block, false);
  assert.equal(third.exhausted, true);
  assert.match(third.note, /allowed after 2 blocked stops/);
});

test("new work resets the blocked-stop budget", () => {
  const directory = configure(repository("reset", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    max_blocks: 1,
  });

  const dataRoot = path.join(root, "data-reset");
  const event = { hook_event_name: "Stop", cwd: directory };

  writeFileSync(path.join(directory, "app.ts"), "export const one = 2;\n");
  evaluateStop(event, { dataRoot, env: ENV, now: () => 1_000_000 });
  const exhausted = evaluateStop(event, { dataRoot, env: ENV, now: () => 1_061_000 });

  assert.equal(exhausted.exhausted, true);

  writeFileSync(path.join(directory, "app.ts"), "export const one = 3;\n");
  const renewed = evaluateStop(event, { dataRoot, env: ENV, now: () => 1_200_000 });

  assert.equal(renewed.block, true);
  assert.equal(renewed.blocks, 1);
});

test("missing tools are unavailable and inconclusive sweeps allow the stop", () => {
  const missing = configure(repository("missing", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: "quality-gate-absent-tool --check" }],
  });

  writeFileSync(path.join(missing, "app.ts"), "export const one = 2;\n");
  const verdict = stop(missing);

  assert.equal(verdict.block, false);
  assert.deepEqual(verdict.checks, ["lint"]);

  const slow = configure(repository("slow", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "test", command: "sleep 3" }],
    timeout_sec: 2,
  });

  writeFileSync(path.join(slow, "app.ts"), "export const one = 2;\n");
  const timeout = stop(slow);

  assert.equal(timeout.block, false);
  assert.match(timeout.note, /did not finish before the timeout/);
});

test("an empty-output check fails on a clean exit with output", () => {
  const directory = configure(repository("empty", { "app.ts": "export const one = 1;\n" }), {
    checks: [
      {
        name: "format",
        command: "node -e \"console.log('src/app.ts')\"",
        empty_output_passes: true,
      },
    ],
  });

  writeFileSync(path.join(directory, "app.ts"), "export const one = 2;\n");
  const verdict = stop(directory);

  assert.equal(verdict.block, true);
  assert.match(verdict.reason, /format .*exited 0/);
});

test("configuration problems and opt-outs allow the stop", () => {
  const broken = configure(repository("broken", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint" }],
  });

  writeFileSync(path.join(broken, "app.ts"), "export const one = 2;\n");
  assert.match(stop(broken).note, /invalid \.quality-gate\.json/);

  const disabled = configure(repository("disabled", { "app.ts": "export const one = 1;\n" }), {
    enabled: false,
    checks: [{ name: "lint", command: FAIL }],
  });

  writeFileSync(path.join(disabled, "app.ts"), "export const one = 2;\n");
  assert.match(stop(disabled).note, /disabled by configuration/);
  assert.match(
    stop(disabled, { env: { ...ENV, QUALITY_GATE_DISABLE: "1" } }).note,
    /QUALITY_GATE_DISABLE/,
  );
});

test("checks are scoped to changed paths and degrade to a repository scan", () => {
  assert.equal(
    renderCheck({ name: "fmt", command: "bun fmt --check {files}", scope: "files" }, [
      "src/a.ts",
      "it's/b.ts",
    ]),
    `bun fmt --check 'src/a.ts' 'it'\\''s/b.ts'`,
  );
  assert.equal(
    renderCheck({ name: "fmt", command: "bun fmt --check {files}", scope: "files" }, []),
    null,
  );
  assert.equal(
    renderCheck({ name: "fmt", command: "bun fmt --check {files}", scope: "files" }, null),
    "bun fmt --check .",
  );
  assert.equal(
    renderCheck({ name: "gofmt", command: "gofmt -l", scope: "files" }, ["main.go"]),
    "gofmt -l 'main.go'",
  );
  assert.equal(renderCheck({ name: "lint", command: "bun run lint" }, ["a.ts"]), "bun run lint");
  assert.equal(
    renderCheck(
      { name: "fmt", command: "bun fmt --check {files}", scope: "files" },
      Array.from({ length: 201 }, (_, index) => `f${index}.ts`),
    ),
    "bun fmt --check .",
  );
});

test("checks are discovered from the repository's own tooling", () => {
  const bun = mkdtempSync(path.join(root, "js-bun-"));

  writeFileSync(
    path.join(bun, "package.json"),
    JSON.stringify({
      scripts: {
        fmt: "bun fmt",
        lint: "oxlint --fix .",
        "lint:check": "oxlint .",
        typecheck: "tsc --noEmit",
        test: "node --test",
      },
    }),
  );
  writeFileSync(path.join(bun, "bun.lock"), "");
  writeFileSync(path.join(bun, "bunfig.toml"), "[fmt]\n");
  assert.deepEqual(
    planChecks(bun, ["js"]).map((check) => check.command),
    ["bun run lint:check", "bun run typecheck", "bun run test"],
  );

  const writer = mkdtempSync(path.join(root, "js-formatter-"));

  writeFileSync(
    path.join(writer, "package.json"),
    JSON.stringify({
      scripts: { fmt: "bun fmt", "fmt:check": "bun fmt --check" },
      devDependencies: { prettier: "^3.0.0" },
    }),
  );
  writeFileSync(path.join(writer, "bun.lock"), "");
  assert.deepEqual(
    planChecks(writer, ["js"]).map((check) => check.command),
    ["bun run fmt:check"],
  );

  const bare = mkdtempSync(path.join(root, "js-bare-"));

  writeFileSync(path.join(bare, "bun.lock"), "");
  writeFileSync(path.join(bare, "bunfig.toml"), "[fmt]\n");
  assert.deepEqual(
    planChecks(bare, ["js"]).map((check) => check.command),
    ["bun fmt --check {files}"],
  );

  const node = mkdtempSync(path.join(root, "js-npm-"));

  writeFileSync(
    path.join(node, "package.json"),
    JSON.stringify({
      scripts: { lint: "eslint .", test: "node --test" },
      devDependencies: { prettier: "^3.0.0" },
    }),
  );
  writeFileSync(path.join(node, "package-lock.json"), "{}\n");
  assert.deepEqual(
    planChecks(node, ["js"]).map((check) => check.command),
    ["npx --no-install prettier --check {files}", "npm run lint", "npm run test"],
  );

  const single = mkdtempSync(path.join(root, "js-check-"));

  writeFileSync(
    path.join(single, "package.json"),
    JSON.stringify({ scripts: { check: "turbo run check" } }),
  );
  assert.deepEqual(
    planChecks(single, ["js"]).map((check) => check.command),
    ["npm run check"],
  );

  const python = mkdtempSync(path.join(root, "py-"));

  writeFileSync(
    path.join(python, "pyproject.toml"),
    "[tool.uv]\n[tool.ruff]\n[tool.mypy]\n[tool.pytest.ini_options]\n",
  );
  writeFileSync(path.join(python, "uv.lock"), "");
  assert.deepEqual(
    planChecks(python, ["py"]).map((check) => check.command),
    ["uv run ruff format --check .", "uv run ruff check .", "uv run mypy .", "uv run pytest"],
  );

  const cargo = mkdtempSync(path.join(root, "rs-"));

  writeFileSync(path.join(cargo, "Cargo.toml"), "[package]\n");
  assert.deepEqual(
    planChecks(cargo, ["rs"]).map((check) => check.command),
    ["cargo fmt --check", "cargo clippy --all-targets -- -D warnings", "cargo test"],
  );

  const golang = mkdtempSync(path.join(root, "go-"));

  writeFileSync(path.join(golang, "go.mod"), "module example\n");
  assert.deepEqual(
    planChecks(golang, ["go"]).map((check) => check.command),
    ["gofmt -l {files}", "go vet ./...", "go test ./..."],
  );
});

test("configuration is validated and defaulted", () => {
  const directory = mkdtempSync(path.join(root, "config-"));

  assert.equal(loadConfig(directory), null);

  writeFileSync(
    path.join(directory, ".quality-gate.json"),
    JSON.stringify({ checks: [{ name: "lint", command: "bun run lint", families: ["js"] }] }),
  );
  assert.deepEqual(loadConfig(directory), {
    enabled: true,
    max_blocks: 3,
    timeout_sec: 100,
    checks: [
      {
        name: "lint",
        command: "bun run lint",
        families: ["js"],
        scope: undefined,
        empty_output_passes: false,
      },
    ],
  });

  for (const config of [
    { checks: {} },
    { checks: [{ command: "x" }] },
    { max_blocks: 0 },
    { timeout_sec: 900 },
    { checks: [{ name: "a", command: "x", scope: "both" }] },
  ]) {
    writeFileSync(path.join(directory, ".quality-gate.json"), JSON.stringify(config));
    assert.throws(() => loadConfig(directory), /\.quality-gate\.json/);
  }
});

test("fingerprints track content, not just file names", () => {
  const directory = repository("fingerprint", { "app.ts": "export const one = 1;\n" });

  const before = fingerprint(directory);

  writeFileSync(path.join(directory, "notes.txt"), "untracked\n");
  const withUntracked = fingerprint(directory);

  writeFileSync(path.join(directory, "notes.txt"), "untracked twice\n");
  const editedUntracked = fingerprint(directory);

  writeFileSync(path.join(directory, "app.ts"), "export const one = 2;\n");
  const tracked = fingerprint(directory);

  assert.notEqual(before, withUntracked);
  assert.notEqual(withUntracked, editedUntracked);
  assert.notEqual(editedUntracked, tracked);
  assert.equal(tracked, fingerprint(directory));
});

test("outside a repository the gate sweeps the declared checks", () => {
  const directory = mkdtempSync(path.join(root, "outside-"));

  writeFileSync(path.join(directory, "package.json"), JSON.stringify({ scripts: { test: PASS } }));
  writeFileSync(path.join(directory, "notes.txt"), "work in progress\n");

  const verdict = stop(directory);

  assert.equal(verdict.block, false);
  assert.deepEqual(verdict.checks, ["test"]);
});

test("the adapter blocks Codex and Copilot stop events and ignores other events", () => {
  const directory = configure(repository("adapter", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
  });

  const dataRoot = path.join(root, "data-adapter");

  writeFileSync(path.join(directory, "app.ts"), "export const one = 2;\n");

  const options = { dataRoot, env: ENV, now: () => 1_000_000 };
  const codex = handleEvent({ hook_event_name: "Stop", session_id: "s", cwd: directory }, options);

  const duplicate = handleEvent(
    { hookEventName: "agentStop", sessionId: "s", cwd: directory },
    { ...options, now: () => 1_005_000 },
  );

  assert.equal(codex.decision, "block");
  assert.match(codex.reason, /lint/);
  assert.equal(duplicate.reason, codex.reason);

  assert.deepEqual(handleEvent({ hook_event_name: "PostToolUse", cwd: directory }, options), {});
  assert.deepEqual(
    handleEvent(
      { hook_event_name: "Stop", cwd: directory },
      { ...options, env: { ...ENV, QUALITY_GATE_DISABLE: "1" } },
    ),
    {},
  );

  const run = spawnSync(process.execPath, [gateScript], {
    input: JSON.stringify({ hook_event_name: "Stop", session_id: "s", cwd: directory }),
    encoding: "utf8",
    env: { ...ENV, PLUGIN_DATA: dataRoot },
  });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).decision, "block");
});
