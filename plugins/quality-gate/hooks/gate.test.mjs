import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  changedPaths,
  evaluateStop,
  fingerprint,
  groupByFamily,
  loadConfig,
  planChecks,
  projectRoot,
  readState,
  renderCheck,
  renderPlan,
  runChecks,
  stopTree,
  toolMissing,
} from "./checks.mjs";
import { allowanceNotes, handleEvent } from "./gate.mjs";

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

const NOISY_FAIL = "node -e \"console.error('took ' + Date.now() + 'ms'); process.exit(1)\"";

function clock(values) {
  let index = 0;

  return () => values[Math.min(index++, values.length - 1)];
}

function collector() {
  const lines = [];

  return { lines, write: (text) => lines.push(text) };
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
  assert.deepEqual(first.unavailable, [
    { name: "lint", command: "quality-gate-absent-tool --check" },
  ]);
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
    { name: "format", command: "bun fmt --check {files}", scope: "files", families: ["js"] },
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

test("TypeScript compiler scripts are selected only when they cannot emit", () => {
  const typecheckFor = (name, script, files = {}) => {
    const directory = plain(name);

    write(directory, {
      "package.json": JSON.stringify({ scripts: { typecheck: script } }),
      ...files,
    });

    return planChecks(directory, ["js"]).find((check) => check.name === "typecheck");
  };

  const emitting = { "tsconfig.json": '{ "compilerOptions": { "outDir": "dist" } }' };

  // Comments and trailing commas are valid tsconfig syntax.
  const silent = {
    "tsconfig.json": '{\n  // checked only\n  "compilerOptions": { "noEmit": true, },\n}',
  };

  assert.equal(typecheckFor("tsc-emit", "tsc", emitting), undefined);
  assert.equal(typecheckFor("tsc-missing-config", "tsc"), undefined);
  assert.equal(typecheckFor("tsc-npx-emit", "npx tsc -p tsconfig.json", emitting), undefined);
  assert.equal(typecheckFor("tsc-build-emit", "tsc -b", emitting), undefined);
  assert.equal(typecheckFor("vue-tsc-emit", "vue-tsc", emitting), undefined);
  assert.equal(typecheckFor("tsc-cd", "cd app && tsc", { "app/tsconfig.json": "{}" }), undefined);

  assert.equal(
    typecheckFor("tsc-ref-emit", "tsc -b", {
      "tsconfig.json":
        '{ "compilerOptions": { "noEmit": true }, "references": [{ "path": "./lib" }] }',
      "lib/tsconfig.json": "{}",
    }),
    undefined,
    "a referenced project that emits is built by tsc -b",
  );

  assert.ok(typecheckFor("tsc-flag", "tsc --noEmit", emitting));
  assert.ok(typecheckFor("tsgo-flag", "tsgo --noEmit", emitting));
  assert.ok(typecheckFor("tsc-config", "tsc", silent));
  assert.ok(typecheckFor("tsc-build-config", "tsc -b", silent));

  assert.ok(
    typecheckFor("tsc-extends", "tsc -p tsconfig.check.json", {
      "tsconfig.base.json": '{ "compilerOptions": { "noEmit": true } }',
      "tsconfig.check.json": '{ "extends": "./tsconfig.base.json" }',
    }),
  );
});

test("dprint wrappers are translated into a package-manager check run", () => {
  const wrapper = plain("js-dprint");

  write(wrapper, {
    "package.json": JSON.stringify({ scripts: { fmt: "dprint fmt ." } }),
    "bun.lock": "",
  });
  assert.deepEqual(planChecks(wrapper, ["js"]), [
    { name: "format", command: "bun x dprint check .", families: ["js"] },
  ]);

  const npm = plain("js-dprint-npm");

  write(npm, {
    "package.json": JSON.stringify({ scripts: { fmt: "dprint check ." } }),
    "package-lock.json": "{}\n",
  });
  assert.deepEqual(planChecks(npm, ["js"]), [
    { name: "format", command: "npm run fmt", families: ["js"] },
  ]);

  const writer = plain("js-dprint-writer");

  write(writer, {
    "bun.lock": "",
    "bunfig.toml": "[fmt]\n",
    "package.json": JSON.stringify({ scripts: { fmt: "bun fmt ." } }),
  });
  assert.deepEqual(
    planChecks(writer, ["js"]),
    [{ name: "format", command: "bun fmt --check {files}", scope: "files", families: ["js"] }],
    "a writing formatter is dropped in favour of the repository's check-mode formatter",
  );

  for (const [name, scripts] of [
    ["compound", { fmt: "dprint fmt . && npm run check" }],
    ["forwarded", { fmt: "npm run fmt:all", "fmt:all": "dprint fmt ." }],
    ["bare", { fmt: "dprint" }],
  ]) {
    const directory = plain(`js-dprint-${name}`);

    write(directory, { "package.json": JSON.stringify({ scripts }) });
    assert.deepEqual(
      planChecks(directory, ["js"]),
      [],
      `a ${name} dprint script is skipped, never rewritten into a command`,
    );
  }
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
    renderCheck({ name: "gofmt", command: "gofmt -l {files}", scope: "files" }, [
      "-example.go",
      "--help",
    ]),
    "gofmt -l './-example.go' './--help'",
    "a dash-prefixed path must not be read as an option",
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
    [
      "uv run ruff format --check .",
      "uv run ruff check --no-fix .",
      "uv run mypy .",
      "uv run pytest",
    ],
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

test("content that cannot be hashed leaves no fingerprint", () => {
  const directory = repository("oversized", { "app.ts": "export const one = 1;\n" });

  const settled = fingerprint(directory);

  write(directory, { "extra.bin": "x".repeat(2 * 1024 * 1024 + 8) });
  assert.equal(
    fingerprint(directory),
    null,
    "a file beyond the byte budget must drop the fingerprint rather than fall back to metadata",
  );

  rmSync(path.join(directory, "extra.bin"));
  assert.equal(fingerprint(directory), settled, "the fingerprint returns once content is readable");
});

test("forwarded shorthand and lifecycle hooks are screened before running", () => {
  const shorthand = plain("js-shorthand");

  write(shorthand, {
    "package.json": JSON.stringify({
      scripts: { lint: "yarn lint:fix", "lint:fix": "eslint --fix ." },
    }),
    "yarn.lock": "",
  });
  assert.deepEqual(
    planChecks(shorthand, ["js"]),
    [],
    "a shorthand forward to a fixer must not be run",
  );

  const lifecycle = plain("js-lifecycle");

  write(lifecycle, {
    "package.json": JSON.stringify({
      scripts: { lint: "eslint .", prelint: "prettier --write ." },
    }),
  });
  assert.deepEqual(
    planChecks(lifecycle, ["js"]),
    [],
    "an implicit pre-hook that writes makes the script unsafe",
  );

  const post = plain("js-postlifecycle");

  write(post, {
    "package.json": JSON.stringify({ scripts: { lint: "eslint .", postlint: "npm run format" } }),
  });
  assert.deepEqual(
    planChecks(post, ["js"]),
    [],
    "an implicit post-hook that forwards to an unknown script cannot be proven read-only",
  );

  const quiet = plain("js-quietlifecycle");

  write(quiet, {
    "package.json": JSON.stringify({ scripts: { lint: "eslint .", prelint: "echo checking" } }),
  });
  assert.deepEqual(
    planChecks(quiet, ["js"]),
    [{ name: "lint", command: "npm run lint", families: ["js"] }],
    "a read-only lifecycle hook keeps the check",
  );

  const scoped = plain("js-scopedforward");

  write(scoped, {
    "package.json": JSON.stringify({
      scripts: { lint: "npm --prefix packages/app run lint", "lint:fix": "eslint --fix ." },
    }),
    "package-lock.json": "{}\n",
  });
  assert.deepEqual(
    planChecks(scoped, ["js"]),
    [],
    "a forward into another directory inspects the wrong script",
  );
});

test("declared ruff linting cannot rewrite files", () => {
  const directory = plain("config-ruff");

  write(directory, {
    ".quality-gate.json": JSON.stringify({ checks: [{ name: "lint", command: "ruff check ." }] }),
  });
  assert.deepEqual(
    loadConfig(directory).checks.map((check) => check.command),
    ["ruff check --no-fix ."],
    "a configured fix mode is always overridden",
  );

  write(directory, {
    ".quality-gate.json": JSON.stringify({
      checks: [{ name: "lint", command: "ruff check --fix ." }],
    }),
  });
  assert.throws(() => loadConfig(directory), /rewrite files/);
});

test("a timed-out check stops its whole process tree", () => {
  const killed = [];
  const spawn = () => ({ status: null, signal: "SIGTERM", pid: 4_321 });
  const kill = (command, args) => killed.push([command, ...args]);

  const outcome = runChecks("/repo", [{ name: "test", command: "bun test" }], {
    spawn,
    kill,
    platform: "win32",
    now: () => 1_000,
  });

  assert.equal(outcome.status, "timeout");
  assert.deepEqual(killed, [["taskkill", "/PID", "4321", "/T", "/F"]]);

  const started = [];

  const capture = (command, options) => {
    started.push(options);

    return { status: 0, stdout: "", stderr: "" };
  };

  runChecks("/repo", [{ name: "lint", command: "bun run lint" }], {
    spawn: capture,
    platform: "linux",
    now: () => 1_000,
  });
  assert.equal(
    started[0].detached,
    true,
    "a POSIX check leads its own process group so children can be stopped with it",
  );

  assert.equal(stopTree(undefined, { platform: "linux" }), false);
  assert.equal(stopTree(4_294_967_295, { platform: "linux" }), false);
});

test("a missing tool is unavailable on Windows shells too", () => {
  assert.equal(toolMissing({ status: 127, output: "", platform: "linux" }), true);
  assert.equal(
    toolMissing({
      status: 9009,
      output: "'uv' is not recognized as an internal or external command.",
      platform: "win32",
    }),
    true,
  );
  assert.equal(
    toolMissing({
      status: 1,
      output:
        "uv : The term 'uv' is not recognized as the name of a cmdlet, function, script file, or executable program.",
      platform: "win32",
    }),
    true,
  );
  assert.equal(
    toolMissing({ status: 1, output: "2 tests failed", platform: "win32" }),
    false,
    "an ordinary Windows failure stays a check failure",
  );

  const spawn = () => ({
    status: 1,
    stdout: "",
    stderr: "'cargo' is not recognized as an internal or external command.\r\n",
  });

  const outcome = runChecks("/repo", [{ name: "lint", command: "cargo clippy" }], {
    spawn,
    platform: "win32",
    now: () => 1_000,
  });

  assert.equal(outcome.status, "passed");
  assert.deepEqual(outcome.results, [
    { name: "lint", command: "cargo clippy", status: "unavailable" },
  ]);
});

test("changing failure output cannot split one stop across two attempts", () => {
  const directory = configure(repository("noisy", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: NOISY_FAIL }],
    max_blocks: 2,
  });

  const dataRoot = path.join(workspace, "data-noisy");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const attempt = (now) =>
    evaluateStop(
      { hook_event_name: "Stop", session_id: "session-1", turn_id: "turn-1", cwd: directory },
      { dataRoot, env: ENV, now: () => now },
    );

  const first = attempt(1_000_000);
  const again = attempt(1_002_000);

  assert.equal(first.blocks, 1);
  assert.equal(again.blocks, 1, "a second delivery whose output differs is still the same stop");

  const later = attempt(1_020_000);

  assert.equal(later.blocks, 2, "a later stop is a new attempt");
});

test("new content inside the duplicate window starts a fresh budget", () => {
  const directory = configure(repository("fresh", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    max_blocks: 1,
  });

  const dataRoot = path.join(workspace, "data-fresh");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const attempt = (turn, now) =>
    evaluateStop(
      { hook_event_name: "Stop", session_id: "session-1", turn_id: turn, cwd: directory },
      { dataRoot, env: ENV, now: () => now },
    );

  assert.equal(attempt("turn-1", 1_000_000).block, true);
  assert.equal(attempt("turn-2", 1_001_000).exhausted, true);

  write(directory, { "app.ts": "export const one = 3;\n" });
  const renewed = attempt("turn-2", 1_001_500);

  assert.equal(renewed.block, true, "edited content must not inherit an exhausted budget");
  assert.equal(renewed.blocks, 1);
});

test("fail-open verdicts explain themselves on stderr", () => {
  const broken = configure(repository("stderr-broken", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint" }],
  });

  write(broken, { "app.ts": "export const one = 2;\n" });

  const invalid = collector();

  assert.deepEqual(
    handleEvent(
      { hook_event_name: "Stop", cwd: broken },
      { dataRoot: path.join(workspace, "data-stderr-broken"), env: ENV, stderr: invalid },
    ),
    {},
  );
  assert.match(invalid.lines.join(""), /invalid \.quality-gate\.json/);

  const red = configure(repository("stderr-red", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    max_blocks: 1,
  });

  const dataRoot = path.join(workspace, "data-stderr-red");

  write(red, { "app.ts": "export const one = 2;\n" });

  const exhausted = collector();

  handleEvent(
    { hook_event_name: "Stop", session_id: "s", turn_id: "t", cwd: red },
    {
      dataRoot,
      env: ENV,
      now: () => 1_000_000,
      stderr: collector(),
    },
  );

  handleEvent(
    { hook_event_name: "Stop", session_id: "s", turn_id: "t2", cwd: red },
    {
      dataRoot,
      env: ENV,
      now: () => 1_020_000,
      stderr: exhausted,
    },
  );

  assert.match(exhausted.lines.join(""), /allowed after 1 blocked stop/);
  assert.match(exhausted.lines.join(""), /still failing: lint .*exited 1/);

  const slow = configure(repository("stderr-slow", { "app.ts": "export const one = 1;\n" }), {
    checks: [
      { name: "lint", command: 'node -e "process.exit(0)"' },
      { name: "test", command: "sleep 3" },
    ],
    timeout_sec: 2,
  });

  write(slow, { "app.ts": "export const one = 2;\n" });

  const timedOut = collector();

  handleEvent(
    { hook_event_name: "Stop", cwd: slow },
    {
      dataRoot: path.join(workspace, "data-stderr-slow"),
      env: ENV,
      now: () => 1_000_000,
      stderr: timedOut,
    },
  );

  assert.match(timedOut.lines.join(""), /did not finish before the timeout/);
  assert.match(timedOut.lines.join(""), /ran before the timeout: lint/);

  const missing = configure(repository("stderr-missing", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: "quality-gate-absent-tool --check" }],
  });

  write(missing, { "app.ts": "export const one = 2;\n" });

  const skipped = collector();

  handleEvent(
    { hook_event_name: "Stop", cwd: missing },
    {
      dataRoot: path.join(workspace, "data-stderr-missing"),
      env: ENV,
      now: () => 1_000_000,
      stderr: skipped,
    },
  );

  assert.match(skipped.lines.join(""), /skipped lint: tool unavailable/);

  const quiet = configure(repository("stderr-quiet", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: 'node -e "process.exit(0)"' }],
  });

  write(quiet, { "app.ts": "export const one = 2;\n" });

  const silent = collector();

  handleEvent(
    { hook_event_name: "Stop", cwd: quiet },
    {
      dataRoot: path.join(workspace, "data-stderr-quiet"),
      env: ENV,
      now: () => 1_000_000,
      stderr: silent,
    },
  );
  assert.deepEqual(silent.lines, [], "a green sweep stays quiet");

  assert.deepEqual(
    allowanceNotes({ block: false, note: "no outstanding changes", root: "/repo" }),
    [],
  );
});

test("the command line adapter reports fail-open verdicts too", () => {
  const directory = configure(repository("cli-stderr", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint" }],
  });

  write(directory, { "app.ts": "export const one = 2;\n" });

  const run = spawnSync(process.execPath, [gateScript], {
    input: JSON.stringify({ hook_event_name: "Stop", session_id: "cli", cwd: directory }),
    encoding: "utf8",
    env: { ...ENV, PLUGIN_DATA: path.join(workspace, "data-cli-stderr") },
  });

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), {});
  assert.match(run.stderr, /invalid \.quality-gate\.json/);
});

test("writer flags survive quoting and assignment forms", () => {
  const quoted = plain("js-quoted-writer");

  write(quoted, { "package.json": JSON.stringify({ scripts: { lint: 'eslint "--fix" .' } }) });
  assert.deepEqual(
    planChecks(quoted, ["js"]),
    [],
    "the shell strips the quotes before eslint sees --fix",
  );

  const assigned = plain("js-assigned-writer");

  write(assigned, {
    "package.json": JSON.stringify({ scripts: { lint: "biome check --write=true ." } }),
  });
  assert.deepEqual(
    planChecks(assigned, ["js"]),
    [],
    "an assignment form is the same writer argument",
  );

  const quotedCheck = plain("js-quoted-check");

  write(quotedCheck, {
    "package.json": JSON.stringify({ scripts: { fmt: 'prettier "--check" .' } }),
  });
  assert.deepEqual(
    planChecks(quotedCheck, ["js"]),
    [{ name: "format", command: "npm run fmt", families: ["js"] }],
    "a quoted check flag stays eligible",
  );
});

test("rename detection reports both sides of a rename", () => {
  const directory = repository("rename", {
    "app.py": "x = 1\n",
    "app.ts": "export const one = 1;\n",
  });

  const before = fingerprint(directory);

  git(directory, "mv", "app.py", "app.txt");

  const paths = changedPaths(directory);

  assert.ok(paths.includes("app.py"), "the source of a rename must stay in the change list");
  assert.ok(paths.includes("app.txt"), "the destination of a rename must be in the change list");
  assert.deepEqual([...groupByFamily(directory, paths).keys()], ["py"]);
  assert.notEqual(fingerprint(directory), before, "a rename changes the fingerprint");
});

test("every invocation in a chain is judged on its own", () => {
  const forwarded = plain("js-chain-lint");

  write(forwarded, {
    "package.json": JSON.stringify({ scripts: { lint: "npm run fmt", fmt: "dprint fmt ." } }),
  });
  assert.deepEqual(
    planChecks(forwarded, ["js"]),
    [{ name: "format", command: "npx --no-install dprint check .", families: ["js"] }],
    "the lint script is skipped and only the translated check-mode command is left",
  );

  const compound = plain("js-chain-format");

  write(compound, {
    "package.json": JSON.stringify({ scripts: { fmt: "dprint fmt . && prettier --check ." } }),
  });
  assert.deepEqual(
    planChecks(compound, ["js"]),
    [],
    "a chain cannot borrow the check mode of its safe half",
  );

  const configuredFixer = plain("js-chain-ruff");

  write(configuredFixer, { "package.json": JSON.stringify({ scripts: { lint: "ruff check ." } }) });
  assert.deepEqual(
    planChecks(configuredFixer, ["js"]),
    [],
    "a plain ruff check inherits fix configuration, so it is skipped",
  );

  const overridden = plain("js-chain-ruff-safe");

  write(overridden, {
    "package.json": JSON.stringify({ scripts: { lint: "ruff check --no-fix ." } }),
  });
  assert.deepEqual(
    planChecks(overridden, ["js"]),
    [{ name: "lint", command: "npm run lint", families: ["js"] }],
    "an explicit --no-fix makes the ruff invocation eligible",
  );

  const mixedTest = plain("js-chain-test");

  write(mixedTest, {
    "package.json": JSON.stringify({ scripts: { test: "cargo fmt && cargo test" } }),
  });
  assert.deepEqual(
    planChecks(mixedTest, ["js"]),
    [],
    "a test script that also formats rewrites files",
  );
});

test("each ruff invocation is protected independently", () => {
  const directory = plain("config-ruff-compound");

  write(directory, {
    ".quality-gate.json": JSON.stringify({
      checks: [{ name: "lint", command: "ruff check src && ruff check tests" }],
    }),
  });
  assert.deepEqual(
    loadConfig(directory).checks.map((check) => check.command),
    ["ruff check --no-fix src && ruff check --no-fix tests"],
  );

  write(directory, {
    ".quality-gate.json": JSON.stringify({
      checks: [{ name: "lint", command: "ruff check --no-fix src && ruff check tests" }],
    }),
  });
  assert.deepEqual(
    loadConfig(directory).checks.map((check) => check.command),
    ["ruff check --no-fix src && ruff check --no-fix tests"],
    "an existing override must not shield the other invocation",
  );

  write(directory, {
    ".quality-gate.json": JSON.stringify({
      checks: [{ name: "pipes", command: "ruff check . | tee log.txt; ruff check api" }],
    }),
  });
  assert.deepEqual(
    loadConfig(directory).checks.map((check) => check.command),
    ["ruff check --no-fix . | tee log.txt; ruff check --no-fix api"],
    "shell operators survive normalization",
  );
});

test("an incomplete fingerprint still resets the blocked budget", () => {
  const directory = configure(repository("token", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    max_blocks: 1,
  });

  const dataRoot = path.join(workspace, "data-token");

  const attempt = (turn, now) =>
    evaluateStop(
      { hook_event_name: "Stop", session_id: "session-1", turn_id: turn, cwd: directory },
      { dataRoot, env: ENV, now: () => now },
    );

  write(directory, {
    "extra.bin": "x".repeat(2 * 1024 * 1024 + 8),
    "app.ts": "export const one = 2;\n",
  });

  assert.equal(fingerprint(directory), null);
  assert.equal(attempt("turn-1", 1_000_000).block, true);
  assert.equal(attempt("turn-2", 1_020_000).exhausted, true);

  write(directory, { "app.ts": "export const one = 3;\n" });
  const renewed = attempt("turn-3", 1_040_000);

  assert.equal(renewed.block, true, "new work must not stay allowed on red checks");
  assert.equal(renewed.blocks, 1);
});

test("a duplicate delivery never re-runs the sweep", () => {
  const run = counter("duplicate");

  const directory = configure(repository("duplicate", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "test", command: `${run.command} && node -e "process.exit(1)"` }],
    max_blocks: 2,
  });

  const dataRoot = path.join(workspace, "data-duplicate");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const event = { hook_event_name: "Stop", session_id: "s", turn_id: "t", cwd: directory };

  const first = evaluateStop(event, { dataRoot, env: ENV, now: clock([1_000_000, 1_003_000]) });

  assert.equal(first.blocks, 1);
  assert.equal(run.ticks(), 1);
  assert.equal(
    readState(dataRoot, directory).blocked_at,
    1_000_000,
    "the duplicate window is measured from arrival, not from completion",
  );

  const again = evaluateStop(event, { dataRoot, env: ENV, now: clock([1_004_000, 1_008_000]) });

  assert.equal(again.blocks, 1, "a slow suite must not cost a duplicate delivery an attempt");
  assert.equal(again.reason, first.reason);
  assert.equal(run.ticks(), 1, "the duplicate reuses the recorded verdict instead of re-running");
});

test("unspaced operators and pipelines are judged invocation by invocation", () => {
  const crowded = plain("js-crowded-format");

  write(crowded, {
    "package.json": JSON.stringify({ scripts: { fmt: "black .&&black --check ." } }),
  });
  assert.deepEqual(
    planChecks(crowded, ["js"]),
    [],
    "an unspaced operator cannot hide a rewriting half behind a check-mode half",
  );

  const piped = plain("js-piped-test");

  write(piped, {
    "package.json": JSON.stringify({ scripts: { test: "node --test | tee log.txt && cargo fmt" } }),
  });
  assert.deepEqual(planChecks(piped, ["js"]), [], "every half of a pipeline is judged on its own");

  const unbalanced = plain("js-unbalanced-lint");

  write(unbalanced, { "package.json": JSON.stringify({ scripts: { lint: "eslint '." } }) });
  assert.deepEqual(
    planChecks(unbalanced, ["js"]),
    [],
    "nothing inside unbalanced quoting can be judged, so the script is skipped",
  );
});

test("configured commands split at quoted shell boundaries", () => {
  const directory = plain("config-ruff-pipe");

  write(directory, {
    ".quality-gate.json": JSON.stringify({
      checks: [{ name: "lint", command: 'ruff check "src" | ruff check tests' }],
    }),
  });
  assert.deepEqual(
    loadConfig(directory).checks.map((check) => check.command),
    ['ruff check --no-fix "src" | ruff check --no-fix tests'],
    "a quoted path must not shield the invocation that follows the pipe",
  );

  write(directory, {
    ".quality-gate.json": JSON.stringify({
      checks: [{ name: "lint", command: "ruff check 'src" }],
    }),
  });
  assert.throws(
    () => loadConfig(directory),
    /unbalanced quoting/,
    "unbalanced quoting cannot be judged, so the configuration is rejected",
  );
});

test("a duplicate queued behind a slow sweep is still one attempt", () => {
  const run = counter("slow-duplicate");

  const directory = configure(repository("slow-dup", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "test", command: `${run.command} && node -e "process.exit(1)"` }],
    max_blocks: 2,
  });

  const dataRoot = path.join(workspace, "data-slow-duplicate");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const event = { hook_event_name: "Stop", session_id: "s", turn_id: "t", cwd: directory };

  const first = evaluateStop(event, {
    dataRoot,
    env: ENV,
    now: clock([1_000_000, 1_000_001, 1_000_002, 1_008_000]),
  });

  assert.equal(first.blocks, 1);
  assert.equal(
    readState(dataRoot, directory).reported_at,
    1_008_000,
    "the report timestamp records when the sweep finished",
  );

  const queued = evaluateStop(event, { dataRoot, env: ENV, now: clock([1_008_500]) });

  assert.equal(
    queued.blocks,
    1,
    "a duplicate that arrives after a long sweep is inside the widened window",
  );
  assert.equal(queued.reason, first.reason);
  assert.equal(run.ticks(), 1, "the widened window reuses the verdict instead of re-running");

  const later = evaluateStop(event, { dataRoot, env: ENV, now: clock([1_014_000]) });

  assert.equal(later.blocks, 2, "a stop outside the widened window is a new attempt");
  assert.equal(run.ticks(), 2);
});

test("a stop without a turn id is identified by its timestamp", () => {
  const run = counter("timestamped");

  const directory = configure(repository("timestamped", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "test", command: `${run.command} && node -e "process.exit(1)"` }],
    max_blocks: 2,
  });

  const dataRoot = path.join(workspace, "data-timestamped");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const native = {
    hook_event_name: "agentStop",
    sessionId: "s",
    timestamp: 1_700_000_000_000,
    cwd: directory,
  };

  const alias = {
    hookEventName: "Stop",
    session_id: "s",
    timestamp: "2023-11-14T22:13:20.000Z",
    cwd: directory,
  };

  const first = evaluateStop(native, {
    dataRoot,
    env: ENV,
    now: clock([1_000_000, 1_000_001, 1_000_002, 1_001_000]),
  });

  assert.equal(first.blocks, 1);
  assert.equal(run.ticks(), 1);

  const again = evaluateStop(alias, { dataRoot, env: ENV, now: clock([1_001_500]) });

  assert.equal(
    again.blocks,
    1,
    "the alias delivery of one stop is recognized from the same instant in either timestamp form",
  );
  assert.equal(again.reason, first.reason);
  assert.equal(run.ticks(), 1, "the alias replay does not run the sweep again");

  const retry = evaluateStop(
    { ...native, timestamp: 1_700_000_002_000 },
    {
      dataRoot,
      env: ENV,
      now: clock([1_002_000, 1_002_001, 1_002_002, 1_002_500]),
    },
  );

  assert.equal(
    retry.blocks,
    2,
    "a successive stop on unchanged content is a new attempt, not a replayed verdict",
  );
  assert.equal(run.ticks(), 2);
});

test("an event that names no stop never replays a verdict", () => {
  const directory = configure(repository("nameless", { "app.ts": "export const one = 1;\n" }), {
    checks: [{ name: "lint", command: FAIL }],
    max_blocks: 2,
  });

  const dataRoot = path.join(workspace, "data-nameless");

  write(directory, { "app.ts": "export const one = 2;\n" });

  const attempt = (now) =>
    evaluateStop(
      { hook_event_name: "Stop", session_id: "s", cwd: directory },
      { dataRoot, env: ENV, now: () => now },
    );

  assert.equal(attempt(1_000_000).blocks, 1);
  assert.equal(
    attempt(1_000_500).blocks,
    2,
    "two stops with neither a turn id nor a timestamp are two attempts",
  );
  assert.equal(
    attempt(1_001_000).exhausted,
    true,
    "the budget is spent instead of replaying one block forever",
  );
  assert.equal(readState(dataRoot, directory).delivery, undefined);
});
