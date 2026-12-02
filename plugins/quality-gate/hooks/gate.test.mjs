import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  evaluateStop,
  fingerprint,
  loadConfig,
  planChecks,
  projectRoot,
  renderCheck,
  renderPlan,
} from "./checks.mjs";
import { handleEvent } from "./gate.mjs";

const workspace = mkdtempSync(path.join(os.tmpdir(), "quality-gate-"));
const gateScript = fileURLToPath(new URL("./gate.mjs", import.meta.url));
const FAIL = "node -e \"console.error('expected one failure'); process.exit(1)\"";
const ENV = { ...process.env, QUALITY_GATE_DISABLE: "" };

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);

  return result.stdout.trim();
}

function repository(name, files) {
  const directory = realpathSync(mkdtempSync(path.join(workspace, `${name}-`)));

  git(directory, "init", "-q", "--initial-branch=main");
  git(directory, "config", "user.email", "gate@example.com");
  git(directory, "config", "user.name", "Quality Gate Tests");

  write(directory, files);
  git(directory, "add", "-A");
  git(directory, "commit", "-qm", "seed");

  return directory;
}

function write(directory, files) {
  for (const [relative, contents] of Object.entries(files)) {
    const file = path.join(directory, relative);

    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
}

function configure(directory, config) {
  write(directory, { ".quality-gate.json": JSON.stringify(config) });
  git(directory, "add", "-A");
  git(directory, "commit", "-qm", "configure");

  return directory;
}

function plain(name) {
  return realpathSync(mkdtempSync(path.join(workspace, `${name}-`)));
}

function stop(
  directory,
  {
    dataRoot = path.join(workspace, `data-${Math.random().toString(36).slice(2)}`),
    now = () => 1_000_000,
    env = ENV,
  } = {},
) {
  return evaluateStop(
    { hook_event_name: "Stop", session_id: "session-1", cwd: directory },
    { dataRoot, env, now },
  );
}

function counter(name) {
  const file = path.join(workspace, `${name}-count.txt`);

  writeFileSync(file, "0\n");

  return {
    file,
    ticks: () => Number(readFileSync(file, "utf8")),
    command: `node -e 'const fs=require("fs");const f="${file}";fs.writeFileSync(f,String(Number(fs.readFileSync(f,"utf8"))+1))'`,
  };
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

test("the Git root wins over a nested package marker", () => {
  const directory = repository("nested", {
    "package.json": '{"name":"root"}\n',
    "packages/app/package.json": '{"name":"app"}\n',
  });

  const nested = path.join(directory, "packages", "app");

  assert.equal(projectRoot(nested), directory);

  const loose = plain("outside-nogit");

  assert.equal(
    projectRoot(path.join(loose, "packages", "app")),
    path.join(loose, "packages", "app"),
    "a lone nested marker wins outside Git",
  );
});

test("changes outside known tool families skip the sweep", () => {
  const directory = configure(repository("docs", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
  });

  write(directory, { "README.md": "# Guide\n" });

  const verdict = stop(directory);

  assert.equal(verdict.block, false);
  assert.match(verdict.note, /no checks apply/);
});

test("a failing check blocks the stop with its command and output", () => {
  const directory = configure(repository("fail", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL, families: ["js"] }],
  });

  write(directory, { "src/app.ts": "export const one = 2;\n" });

  const verdict = stop(directory);

  assert.equal(verdict.block, true);
  assert.equal(verdict.blocks, 1);
  assert.match(verdict.reason, /lint \(`node -e/);
  assert.match(verdict.reason, /exited 1/);
  assert.match(verdict.reason, /expected one failure/);
  assert.match(verdict.reason, /Blocked stop 1 of 3/);
});

test("a passing sweep allows the stop and caches the verdict for the same content", () => {
  const run = counter("green");

  const directory = configure(repository("cache", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "test", command: run.command }],
  });

  const dataRoot = path.join(workspace, "data-cache");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const first = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_000 },
  );

  assert.equal(first.block, false);
  assert.deepEqual(first.checks, ["test"]);
  assert.equal(run.ticks(), 1);

  const second = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_001 },
  );

  assert.equal(second.cached, true);
  assert.equal(run.ticks(), 1);

  write(directory, { "app.ts": "export const one = 3;\n" });

  const third = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_002 },
  );

  assert.equal(third.cached, undefined);
  assert.equal(run.ticks(), 2);
});

test("every stop attempt counts toward the budget and duplicate deliveries collapse", () => {
  const directory = configure(repository("budget", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    max_blocks: 2,
  });

  const dataRoot = path.join(workspace, "data-budget");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const attempt = (turn, now) =>
    evaluateStop(
      { hook_event_name: "Stop", session_id: "session-1", turn_id: turn, cwd: directory },
      { dataRoot, env: ENV, now: () => now },
    );

  const first = attempt("turn-1", 1_000_000);
  const delivery = attempt("turn-1", 1_001_500);
  const second = attempt("turn-2", 1_009_000);
  const third = attempt("turn-3", 1_020_000);

  assert.equal(first.blocks, 1);
  assert.equal(delivery.blocks, 1, "a second delivery of the same stop reports once");
  assert.equal(delivery.reason, first.reason);
  assert.equal(second.blocks, 2, "a new stop counts even when the failures are identical");
  assert.equal(third.block, false);
  assert.equal(third.exhausted, true);
  assert.match(third.note, /allowed after 2 blocked stops/);
});

test("new work resets the blocked-stop budget", () => {
  const directory = configure(repository("reset", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    max_blocks: 1,
  });

  const dataRoot = path.join(workspace, "data-reset");
  const event = { hook_event_name: "Stop", session_id: "session-1", cwd: directory };

  write(directory, { "app.ts": "export const one = 2;\n" });
  evaluateStop(event, { dataRoot, env: ENV, now: () => 1_000_000 });
  const exhausted = evaluateStop(event, { dataRoot, env: ENV, now: () => 1_020_000 });

  assert.equal(exhausted.exhausted, true);

  write(directory, { "app.ts": "export const one = 3;\n" });
  const renewed = evaluateStop(event, { dataRoot, env: ENV, now: () => 1_040_000 });

  assert.equal(renewed.block, true);
  assert.equal(renewed.blocks, 1);
});

test("unavailable tools are never cached as a green verdict", () => {
  const run = counter("unavailable");

  const directory = configure(repository("missing", { "app.ts": "export const one = 1;\n" }), {
    checks: [
      { name: "lint", command: "quality-gate-absent-tool --check" },
      { name: "test", command: run.command },
    ],
  });

  const dataRoot = path.join(workspace, "data-missing");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const first = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_000 },
  );

  const second = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_001 },
  );

  assert.equal(first.block, false);
  assert.equal(first.note, "checks passed except unavailable tools");
  assert.equal(
    second.cached,
    undefined,
    "installing the missing tool must not reuse a green verdict",
  );
  assert.equal(run.ticks(), 2);
});

test("inconclusive sweeps allow the stop", () => {
  const slow = configure(repository("slow", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "test", command: "sleep 3" }],
    timeout_sec: 2,
  });

  write(slow, { "app.ts": "export const one = 2;\n" });
  const timeout = stop(slow);

  assert.equal(timeout.block, false);
  assert.match(timeout.note, /did not finish before the timeout/);
});

test("the full one-second budget still runs checks", () => {
  const directory = configure(repository("budgeted", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    timeout_sec: 1,
  });

  write(directory, { "app.ts": "export const one = 2;\n" });
  const verdict = stop(directory);

  assert.equal(verdict.block, true, "an immediate failure must block rather than report a timeout");
  assert.match(verdict.reason, /exited 1/);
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

  write(directory, { "app.ts": "export const one = 2;\n" });
  const verdict = stop(directory);

  assert.equal(verdict.block, true);
  assert.match(verdict.reason, /format .*exited 0/);
});

test("configuration problems and opt-outs allow the stop", () => {
  const broken = configure(repository("broken", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint" }],
  });

  write(broken, { "app.ts": "export const one = 2;\n" });
  assert.match(stop(broken).note, /invalid \.quality-gate\.json/);

  const disabled = configure(repository("disabled", { "app.ts": "export const one = 1;\n" }), {
    enabled: false,
    checks: [{ name: "lint", command: FAIL }],
  });

  write(disabled, { "app.ts": "export const one = 2;\n" });
  assert.match(stop(disabled).note, /disabled by configuration/);
  assert.match(
    stop(disabled, { env: { ...ENV, QUALITY_GATE_DISABLE: "1" } }).note,
    /QUALITY_GATE_DISABLE/,
  );
});

test("fingerprints cover binary content and every untracked file", () => {
  const directory = repository("binary", {
    "asset.bin": Buffer.from([1, 2, 3, 4]),
    "app.ts": "export const one = 1;\n",
  });

  const before = fingerprint(directory);

  writeFileSync(path.join(directory, "asset.bin"), Buffer.from([9, 8, 7, 6]));
  const after = fingerprint(directory);

  assert.notEqual(before, after, "a same-length binary edit must change the fingerprint");

  const many = repository("many", { "app.ts": "export const one = 1;\n" });

  const untracked = Object.fromEntries(
    Array.from({ length: 210 }, (_, index) => [`notes/note-${index}.md`, `note ${index}\n`]),
  );

  write(many, untracked);
  const settled = fingerprint(many);

  writeFileSync(path.join(many, "notes", "note-209.md"), "note 209 edited\n");
  assert.notEqual(
    settled,
    fingerprint(many),
    "editing the last untracked file must change the fingerprint",
  );
});

test("a fingerprint outside Git is never reusable", () => {
  const directory = plain("outside");
  const run = counter("outside");

  write(directory, { "package.json": JSON.stringify({ scripts: { test: run.command } }) });

  assert.equal(fingerprint(directory), null);

  const dataRoot = path.join(workspace, "data-outside");

  const first = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_000 },
  );

  const second = evaluateStop(
    { hook_event_name: "Stop", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_001 },
  );

  assert.equal(first.block, false);
  assert.equal(second.cached, undefined);
  assert.equal(run.ticks(), 2);
});

test("discovered checks keep their family and file-type limits", () => {
  const bun = plain("js-bun");

  write(bun, {
    "package.json": JSON.stringify({
      scripts: {
        fmt: "bun fmt",
        "lint:fix": "oxlint --fix .",
        lint: "oxlint --fix .",
        "lint:check": "oxlint .",
        typecheck: "tsc --noEmit",
        test: "node --test",
      },
    }),
    "bun.lock": "",
    "bunfig.toml": "[fmt]\n",
  });
  assert.deepEqual(planChecks(bun, ["js"]), [
    { name: "lint", command: "bun run lint:check", families: ["js"] },
    { name: "typecheck", command: "bun run typecheck", families: ["js"] },
    { name: "test", command: "bun run test", families: ["js"] },
  ]);

  const prettier = plain("js-prettier");

  write(prettier, {
    "package.json": JSON.stringify({ scripts: {}, devDependencies: { prettier: "^3.6.0" } }),
    "package-lock.json": "{}\n",
  });
  assert.deepEqual(planChecks(prettier, ["js"]), [
    {
      name: "format",
      command: "npx --no-install prettier --check {files}",
      scope: "files",
      families: ["js"],
    },
  ]);

  const golang = plain("go");

  write(golang, { "go.mod": "module example\n" });
  assert.deepEqual(
    planChecks(golang, ["go"]).map(({ name, command, suffixes }) => ({ name, command, suffixes })),
    [
      { name: "format", command: "gofmt -l {files}", suffixes: ["go"] },
      { name: "lint", command: "go vet ./...", suffixes: undefined },
      { name: "test", command: "go test ./...", suffixes: undefined },
    ],
  );
});

test("writer commands and fixer aliases are never selected", () => {
  const biome = plain("js-biome");

  write(biome, {
    "package.json": JSON.stringify({
      scripts: { lint: "biome check --write .", format: "prettier --write ." },
    }),
  });
  assert.deepEqual(planChecks(biome, ["js"]), []);

  const forwarded = plain("js-forwarded");

  write(forwarded, {
    "package.json": JSON.stringify({
      scripts: { lint: "npm run lint:fix", "lint:fix": "eslint --fix ." },
    }),
  });
  assert.deepEqual(planChecks(forwarded, ["js"]), []);

  const checker = plain("js-checker");

  write(checker, {
    "package.json": JSON.stringify({
      scripts: { lint: "npm run lint:all", "lint:all": "eslint ." },
    }),
  });
  assert.deepEqual(planChecks(checker, ["js"]), [
    { name: "lint", command: "npm run lint", families: ["js"] },
  ]);
});

test("dprint wrappers are translated into check mode", () => {
  const wrapper = plain("js-dprint");

  write(wrapper, { "package.json": JSON.stringify({ scripts: { fmt: "dprint fmt ." } }) });
  assert.deepEqual(planChecks(wrapper, ["js"]), [
    { name: "format", command: "dprint check .", families: ["js"] },
  ]);

  const bare = plain("js-dprint-bare");

  write(bare, { "package.json": JSON.stringify({ scripts: { fmt: "dprint" } }) });
  assert.deepEqual(planChecks(bare, ["js"]), [
    { name: "format", command: "dprint check", families: ["js"] },
  ]);

  const writer = plain("js-dprint-writer");

  write(writer, {
    "bun.lock": "",
    "bunfig.toml": "[fmt]\n",
    "package.json": JSON.stringify({ scripts: { fmt: "bun fmt ." } }),
  });
  assert.deepEqual(
    planChecks(writer, ["js"]),
    [],
    "a writing formatter is skipped rather than rewritten",
  );
});

test("scoped arguments skip deleted paths and stay inside the check's file types", () => {
  const directory = repository("scoped", {
    "main.go": "package main\n",
    "go.mod": "module example\n",
    "app.py": "x = 1\n",
    "app.ts": "export const one = 1;\n",
    "config.ts": "export const two = 2;\n",
  });

  const grouped = new Map([
    ["go", ["main.go", "go.mod"]],
    ["py", ["app.py", "ghost.py"]],
    ["js", ["app.ts", "config.ts"]],
  ]);

  const paths = ["main.go", "go.mod", "app.py", "ghost.py", "app.ts", "config.ts"];

  const rendered = renderPlan(
    directory,
    [
      {
        name: "gofmt",
        command: "gofmt -l {files}",
        scope: "files",
        suffixes: ["go"],
        families: ["go"],
      },
      { name: "ruff", command: "ruff check {files}", scope: "files", families: ["py"] },
      {
        name: "prettier",
        command: "npx --no-install prettier --check {files}",
        scope: "files",
        families: ["js"],
      },
    ],
    { grouped, paths },
  );

  assert.deepEqual(
    rendered.map((check) => check.command),
    [
      "gofmt -l 'main.go'",
      "ruff check 'app.py'",
      "npx --no-install prettier --check 'app.ts' 'config.ts'",
    ],
  );

  rmSync(path.join(directory, "config.ts"));

  const trimmed = renderPlan(
    directory,
    [{ name: "prettier", command: "prettier --check {files}", scope: "files", families: ["js"] }],
    { grouped, paths },
  );

  assert.deepEqual(
    trimmed.map((check) => check.command),
    ["prettier --check 'app.ts'"],
    "a deleted file must not be passed to the formatter",
  );
});

test("scoped commands widen to a repository scan instead of running bare", () => {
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
    renderCheck({ name: "prettier", command: "prettier --check", scope: "files" }, null),
    "prettier --check .",
  );
  assert.equal(
    renderCheck(
      { name: "prettier", command: "prettier --check", scope: "files" },
      Array.from({ length: 201 }, (_, index) => `f${index}.ts`),
    ),
    "prettier --check .",
  );
  assert.equal(renderCheck({ name: "lint", command: "bun run lint" }, ["a.ts"]), "bun run lint");
});

test("checks are discovered from Python, Rust, and Go projects", () => {
  const python = plain("py");

  write(python, {
    "pyproject.toml": "[tool.uv]\n[tool.ruff]\n[tool.mypy]\n[tool.pytest.ini_options]\n",
    "uv.lock": "",
  });
  assert.deepEqual(
    planChecks(python, ["py"]).map((check) => check.command),
    ["uv run ruff format --check .", "uv run ruff check .", "uv run mypy .", "uv run pytest"],
  );

  const cargo = plain("rs");

  write(cargo, { "Cargo.toml": "[package]\n" });
  assert.deepEqual(
    planChecks(cargo, ["rs"]).map((check) => check.command),
    ["cargo fmt --check", "cargo clippy --all-targets -- -D warnings", "cargo test"],
  );

  assert.deepEqual(
    planChecks(plain("rs-none"), ["rs"]),
    [],
    "Rust checks wait for a Cargo manifest",
  );
});

test("configuration is validated and defaulted", () => {
  const directory = plain("config");

  assert.equal(loadConfig(directory), null);

  write(directory, {
    ".quality-gate.json": JSON.stringify({
      checks: [{ name: "lint", command: "bun run lint", families: ["js"], suffixes: [".ts"] }],
    }),
  });
  assert.deepEqual(loadConfig(directory), {
    enabled: true,
    max_blocks: 3,
    timeout_sec: 60,
    checks: [
      {
        name: "lint",
        command: "bun run lint",
        families: ["js"],
        suffixes: ["ts"],
        scope: undefined,
        empty_output_passes: false,
      },
    ],
  });

  for (const config of [
    { checks: {} },
    { checks: [{ command: "x" }] },
    { max_blocks: 0 },
    { timeout_sec: 0 },
    { timeout_sec: 101 },
    { checks: [{ name: "a", command: "x", scope: "both" }] },
    { checks: [{ name: "a", command: "x", suffixes: ["src/index.ts"] }] },
  ]) {
    write(directory, { ".quality-gate.json": JSON.stringify(config) });
    assert.throws(() => loadConfig(directory), /\.quality-gate\.json/);
  }
});

test("the adapter blocks Codex and Copilot stop events and ignores other events", () => {
  const directory = configure(repository("adapter", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
  });

  const dataRoot = path.join(workspace, "data-adapter");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const codex = handleEvent(
    { hook_event_name: "Stop", session_id: "s", turn_id: "t", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_000_000 },
  );

  const duplicate = handleEvent(
    { hookEventName: "agentStop", sessionId: "s", turnId: "t", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_001_000 },
  );

  assert.equal(codex.decision, "block");
  assert.match(codex.reason, /lint/);
  assert.equal(duplicate.reason, codex.reason);

  const next = handleEvent(
    { hook_event_name: "Stop", session_id: "s", turn_id: "t2", cwd: directory },
    { dataRoot, env: ENV, now: () => 1_002_000 },
  );

  assert.match(
    next.reason,
    /Blocked stop 2 of 3/,
    "a new stop attempt counts even with identical failures",
  );

  assert.deepEqual(
    handleEvent({ hook_event_name: "PostToolUse", cwd: directory }, { dataRoot, env: ENV }),
    {},
  );
  assert.deepEqual(
    handleEvent(
      { hook_event_name: "Stop", cwd: directory },
      { dataRoot, env: { ...ENV, QUALITY_GATE_DISABLE: "1" } },
    ),
    {},
  );

  const run = spawnSync(process.execPath, [gateScript], {
    input: JSON.stringify({
      hook_event_name: "Stop",
      session_id: "s",
      turn_id: "t3",
      cwd: directory,
    }),
    encoding: "utf8",
    env: { ...ENV, PLUGIN_DATA: dataRoot },
  });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).decision, "block");
});
