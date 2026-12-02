// Portable quality-gate core: discovers a repository's checks, scopes them to the
// agent's outstanding changes, runs them once per stop, and records verdicts so a
// host stop hook can reuse a fresh green result instead of re-running the suite.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

export const CONFIG_FILE = ".quality-gate.json";
export const DEFAULT_MAX_BLOCKS = 3;
export const DEFAULT_TIMEOUT_SEC = 100;
export const DUPLICATE_WINDOW_MS = 60_000;

export const FAMILIES = ["js", "py", "rs", "go"];

const MAX_SCOPED_FILES = 200;
const MAX_STATE_FILES = 200;
const MAX_STATE_BYTES = 2 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const FAILURE_TAIL_CHARS = 4_000;
const FAILURE_TAIL_LINES = 30;

const FAMILY_BY_BASENAME = new Map([
  ["package.json", "js"],
  ["package-lock.json", "js"],
  ["bun.lock", "js"],
  ["bun.lockb", "js"],
  ["bunfig.toml", "js"],
  ["pnpm-lock.yaml", "js"],
  ["yarn.lock", "js"],
  ["deno.json", "js"],
  ["pyproject.toml", "py"],
  ["uv.lock", "py"],
  ["requirements.txt", "py"],
  ["setup.py", "py"],
  ["tox.ini", "py"],
  ["cargo.toml", "rs"],
  ["cargo.lock", "rs"],
  ["go.mod", "go"],
  ["go.sum", "go"],
]);

const FAMILY_BY_EXTENSION = new Map([
  ["ts", "js"],
  ["tsx", "js"],
  ["mts", "js"],
  ["cts", "js"],
  ["js", "js"],
  ["jsx", "js"],
  ["mjs", "js"],
  ["cjs", "js"],
  ["json", "js"],
  ["jsonc", "js"],
  ["css", "js"],
  ["less", "js"],
  ["scss", "js"],
  ["html", "js"],
  ["vue", "js"],
  ["svelte", "js"],
  ["astro", "js"],
  ["graphql", "js"],
  ["py", "py"],
  ["pyi", "py"],
  ["rs", "rs"],
  ["go", "go"],
]);

const ROOT_MARKERS = ["package.json", "pyproject.toml", "Cargo.toml", "go.mod"];

const PACKAGE_MANAGERS = {
  bun: { run: (script) => `bun run ${script}`, exec: (bin) => `bun x ${bin}` },
  npm: { run: (script) => `npm run ${script}`, exec: (bin) => `npx --no-install ${bin}` },
  pnpm: { run: (script) => `pnpm run ${script}`, exec: (bin) => `pnpm exec ${bin}` },
  yarn: { run: (script) => `yarn run ${script}`, exec: (bin) => `yarn ${bin}` },
};

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function git(root, args, encoding = "utf8") {
  const result = spawnSync("git", args, { cwd: root, encoding });

  return result.status === 0 ? result.stdout : null;
}

function gitList(root, args) {
  const output = git(root, args);

  return output === null ? null : output.split("\0").filter(Boolean);
}

export function familyOf(file) {
  const base = path.basename(file).toLowerCase();

  if (FAMILY_BY_BASENAME.has(base)) return FAMILY_BY_BASENAME.get(base);

  return FAMILY_BY_EXTENSION.get(path.extname(base).slice(1)) ?? null;
}

export function projectRoot(cwd) {
  const start = path.resolve(cwd);
  let directory = start;

  for (;;) {
    if (existsSync(path.join(directory, ".git"))) return directory;

    if (ROOT_MARKERS.some((marker) => existsSync(path.join(directory, marker)))) return directory;
    const parent = path.dirname(directory);

    if (parent === directory) return start;
    directory = parent;
  }
}

export function changedPaths(root) {
  const tracked =
    gitList(root, ["diff", "--name-only", "HEAD", "-z"]) ?? gitList(root, ["ls-files", "-z"]);

  const untracked = gitList(root, ["ls-files", "-z", "--others", "--exclude-standard"]);

  if (tracked === null && untracked === null) return null;

  return [...new Set([...(tracked ?? []), ...(untracked ?? [])])];
}

export function groupByFamily(root, paths) {
  const grouped = new Map();

  for (const relative of paths) {
    const family = familyOf(relative);

    if (!family) continue;

    if (!grouped.has(family)) grouped.set(family, []);
    grouped.get(family).push(relative);
  }

  return grouped;
}

export function fingerprint(root) {
  const digest = createHash("sha256");
  const marker = (value) => digest.update(Buffer.from(`\0${value}\0`, "utf8"));

  marker(git(root, ["rev-parse", "HEAD"]) ?? "no-head");
  digest.update(git(root, ["diff", "--no-ext-diff", "HEAD"], "buffer") ?? Buffer.alloc(0));

  const untracked = (
    gitList(root, ["ls-files", "-z", "--others", "--exclude-standard"]) ?? []
  ).sort();

  let budget = MAX_STATE_BYTES;

  for (const relative of untracked.slice(0, MAX_STATE_FILES)) {
    const file = path.join(root, relative);
    let stats = null;

    try {
      stats = statSync(file);
    } catch {
      marker(`unreadable:${relative}`);
      continue;
    }

    if (!stats.isFile()) {
      marker(`missing:${relative}`);
      continue;
    }

    if (stats.size > budget) {
      marker(`meta:${relative}:${stats.size}:${Math.round(stats.mtimeMs)}`);
      continue;
    }

    let bytes = null;

    try {
      bytes = readFileSync(file);
    } catch {
      marker(`unreadable:${relative}`);
      continue;
    }

    budget -= bytes.length;
    marker(relative);
    digest.update(bytes);
  }

  if (untracked.length > MAX_STATE_FILES) marker(`overflow:${untracked.length}`);

  return digest.digest("hex");
}

export function loadConfig(root) {
  const file = path.join(root, CONFIG_FILE);

  if (!existsSync(file)) return null;

  const reject = (message) => {
    throw new Error(`${CONFIG_FILE}: ${message}`);
  };

  const parsed = JSON.parse(readFileSync(file, "utf8"));

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) reject("expected an object");

  if (parsed.enabled !== undefined && typeof parsed.enabled !== "boolean")
    reject("enabled must be a boolean");

  if (
    parsed.max_blocks !== undefined &&
    !(Number.isInteger(parsed.max_blocks) && parsed.max_blocks > 0)
  )
    reject("max_blocks must be a positive integer");

  if (
    parsed.timeout_sec !== undefined &&
    !(Number.isInteger(parsed.timeout_sec) && parsed.timeout_sec > 0 && parsed.timeout_sec <= 600)
  )
    reject("timeout_sec must be between 1 and 600");

  let checks = null;

  if (parsed.checks !== undefined) {
    if (!Array.isArray(parsed.checks)) reject("checks must be an array");

    checks = parsed.checks.map((check, index) => {
      const at = `checks[${index}]`;

      if (!check || typeof check !== "object" || Array.isArray(check))
        reject(`${at} must be an object`);

      if (typeof check.name !== "string" || !check.name.trim())
        reject(`${at}.name must be a non-empty string`);

      if (typeof check.command !== "string" || !check.command.trim())
        reject(`${at}.command must be a non-empty string`);

      if (
        check.families !== undefined &&
        (!Array.isArray(check.families) ||
          !check.families.every((family) => FAMILIES.includes(family)))
      )
        reject(`${at}.families must list ${FAMILIES.join(", ")}`);

      if (check.scope !== undefined && check.scope !== "files" && check.scope !== "repo")
        reject(`${at}.scope must be "files" or "repo"`);

      if (check.empty_output_passes !== undefined && typeof check.empty_output_passes !== "boolean")
        reject(`${at}.empty_output_passes must be a boolean`);

      return {
        name: check.name.trim(),
        command: check.command.trim(),
        families: check.families,
        scope: check.scope,
        empty_output_passes: check.empty_output_passes ?? false,
      };
    });
  }

  return {
    enabled: parsed.enabled ?? true,
    max_blocks: parsed.max_blocks ?? DEFAULT_MAX_BLOCKS,
    timeout_sec: parsed.timeout_sec ?? DEFAULT_TIMEOUT_SEC,
    checks,
  };
}

function packageManager(root) {
  if (existsSync(path.join(root, "bun.lockb")) || existsSync(path.join(root, "bun.lock")))
    return "bun";

  if (existsSync(path.join(root, "pnpm-lock.yaml"))) return "pnpm";

  if (existsSync(path.join(root, "yarn.lock"))) return "yarn";

  if (existsSync(path.join(root, "package-lock.json"))) return "npm";

  return existsSync(path.join(root, "bunfig.toml")) ? "bun" : "npm";
}

function readPackageJson(root) {
  const file = path.join(root, "package.json");

  if (!existsSync(file)) return {};

  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function hasDependency(root, name) {
  const manifest = readPackageJson(root);

  return ["dependencies", "devDependencies", "peerDependencies"].some(
    (field) => manifest[field] && Object.hasOwn(manifest[field], name),
  );
}

function jsChecks(root) {
  const name = packageManager(root);
  const manager = PACKAGE_MANAGERS[name];
  const scripts = readPackageJson(root).scripts;
  const declared = typeof scripts === "object" && scripts ? scripts : {};

  const first = (candidates) =>
    candidates.find((script) => typeof declared[script] === "string" && declared[script].trim());

  const checks = [];
  const formatCheck = first(["fmt:check", "format:check", "check:fmt", "check:format"]);
  const formatWrite = first(["fmt", "format"]);

  // A writer-only format script is never run: rewriting files during a stop is the gate's one hard limit.
  if (formatCheck) checks.push({ name: "format", command: manager.run(formatCheck) });
  else if (formatWrite && /(?:^|\s)--check(?:\s|$)/.test(declared[formatWrite]))
    checks.push({ name: "format", command: manager.run(formatWrite) });
  else if (formatWrite && /(?:^|\s)dprint\b/.test(declared[formatWrite]))
    checks.push({ name: "format", command: `${manager.run(formatWrite)} check` });
  else if (!formatWrite && name === "bun" && existsSync(path.join(root, "bunfig.toml")))
    checks.push({ name: "format", command: "bun fmt --check {files}", scope: "files" });
  else if (!formatWrite && hasDependency(root, "prettier"))
    checks.push({ name: "format", command: manager.exec("prettier --check {files}") });

  const lint = ["lint", "lint:check"].find(
    (script) =>
      typeof declared[script] === "string" &&
      declared[script].trim() &&
      !/--fix\b/.test(declared[script]),
  );

  if (lint) checks.push({ name: "lint", command: manager.run(lint) });

  const typecheck = first(["typecheck", "type-check"]);

  if (typecheck) checks.push({ name: "typecheck", command: manager.run(typecheck) });

  const test = first(["test", "test:unit"]);

  if (test) checks.push({ name: "test", command: manager.run(test) });
  else if (!lint && !typecheck && first(["check"]))
    checks.push({ name: "check", command: manager.run("check") });

  return checks;
}

function pythonChecks(root) {
  const file = path.join(root, "pyproject.toml");
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";

  const prefix =
    existsSync(path.join(root, "uv.lock")) || /\[tool\.uv\b/.test(text) ? "uv run " : "";

  const checks = [];

  if (/\[tool\.ruff\b/.test(text)) {
    checks.push({ name: "format", command: `${prefix}ruff format --check .` });
    checks.push({ name: "lint", command: `${prefix}ruff check .` });
  } else if (/\[tool\.black\b/.test(text)) {
    checks.push({ name: "format", command: `${prefix}black --check .` });
  }

  if (/\[tool\.mypy\b/.test(text)) checks.push({ name: "typecheck", command: `${prefix}mypy .` });
  else if (/\[tool\.pyright\b/.test(text))
    checks.push({ name: "typecheck", command: `${prefix}pyright` });

  const hasTests =
    /\[tool\.pytest/.test(text) ||
    ["tests", "test"].some((directory) => existsSync(path.join(root, directory))) ||
    existsSync(path.join(root, "conftest.py"));

  if (hasTests) checks.push({ name: "test", command: `${prefix}pytest` });

  return checks;
}

function rustChecks() {
  return [
    { name: "format", command: "cargo fmt --check" },
    { name: "lint", command: "cargo clippy --all-targets -- -D warnings" },
    { name: "test", command: "cargo test" },
  ];
}

function goChecks() {
  return [
    { name: "format", command: "gofmt -l {files}", scope: "files", empty_output_passes: true },
    { name: "lint", command: "go vet ./..." },
    { name: "test", command: "go test ./..." },
  ];
}

export function planChecks(root, families) {
  const checks = [];

  if (families.includes("js")) checks.push(...jsChecks(root));

  if (families.includes("py")) checks.push(...pythonChecks(root));

  if (families.includes("rs") && existsSync(path.join(root, "Cargo.toml")))
    checks.push(...rustChecks());

  if (families.includes("go") && existsSync(path.join(root, "go.mod"))) checks.push(...goChecks());

  return checks;
}

function quote(value) {
  if (process.platform === "win32")
    return `"${value.replace(/["%]/g, (match) => (match === "%" ? "%%" : '\\"'))}"`;

  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function renderCheck(check, files) {
  const scoped = check.scope === "files" || check.command.includes("{files}");

  if (!scoped) return check.command;

  // A null list means the gate cannot enumerate changes, so let the tool scan the repository.
  if (files === null) return check.command.replace("{files}", ".").trim();

  const selected = files.slice(0, MAX_SCOPED_FILES);

  if (selected.length === 0) return null;

  if (files.length > MAX_SCOPED_FILES) return check.command.replace("{files}", ".").trim();

  const argument = selected.map(quote).join(" ");

  return check.command.includes("{files}")
    ? check.command.replaceAll("{files}", argument)
    : `${check.command} ${argument}`;
}

function outputTail(output) {
  const text = output.length > FAILURE_TAIL_CHARS ? output.slice(-FAILURE_TAIL_CHARS) : output;

  return text.trimEnd().split("\n").slice(-FAILURE_TAIL_LINES).join("\n");
}

export function runChecks(
  root,
  checks,
  { timeoutSec = DEFAULT_TIMEOUT_SEC, spawn = spawnSync, env = process.env, now = Date.now } = {},
) {
  const deadline = now() + timeoutSec * 1000;
  const results = [];
  const failures = [];

  for (const check of checks) {
    const remaining = deadline - now();

    if (remaining <= 1_000) return { status: "timeout", results, failures };

    const outcome = spawn(check.command, {
      cwd: root,
      encoding: "utf8",
      shell: true,
      timeout: remaining,
      maxBuffer: MAX_OUTPUT_BYTES,
      env: { ...env, QUALITY_GATE: "1" },
    });

    const code = outcome.error?.code;

    if (outcome.signal || code === "ETIMEDOUT" || code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
      return { status: "timeout", results, failures };

    if (outcome.status === null || outcome.status === undefined)
      return { status: "timeout", results, failures };

    const output = `${outcome.stdout ?? ""}${outcome.stderr ?? ""}`;

    if (outcome.status === 127) {
      results.push({ name: check.name, command: check.command, status: "unavailable" });
      continue;
    }

    if (outcome.status !== 0) {
      failures.push({
        name: check.name,
        command: check.command,
        code: outcome.status,
        tail: outputTail(output),
      });
      results.push({ name: check.name, command: check.command, status: "failed" });
      continue;
    }

    if (check.empty_output_passes && output.trim()) {
      failures.push({
        name: check.name,
        command: check.command,
        code: 0,
        tail: outputTail(output),
      });
      results.push({ name: check.name, command: check.command, status: "failed" });
      continue;
    }

    results.push({ name: check.name, command: check.command, status: "passed" });
  }

  return { status: failures.length ? "failed" : "passed", results, failures };
}

export function failureReason(failures, { root, blocks, maxBlocks }) {
  const lines = [
    `Quality gate blocked this stop: ${failures.length} repository check(s) failed in ${root}.`,
    ...failures.map(
      (failure) =>
        `- ${failure.name} (\`${failure.command}\`) exited ${failure.code}${failure.tail ? `:\n${failure.tail}` : "."}`,
    ),
    "Fix these failures and rerun the failing checks until they pass, then finish again.",
    `Repeated blocked stops are allowed through after ${maxBlocks} attempts; set QUALITY_GATE_DISABLE=1 for a deliberate bypass.`,
  ];

  if (blocks < maxBlocks) lines.push(`Blocked stop ${blocks} of ${maxBlocks} for these changes.`);

  return lines.join("\n");
}

function stateFile(dataRoot, root) {
  return path.join(dataRoot, `${sha256(path.resolve(root))}.json`);
}

export function readState(dataRoot, root) {
  let parsed;

  try {
    parsed = JSON.parse(readFileSync(stateFile(dataRoot, root), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }

  if (
    !parsed ||
    parsed.version !== 1 ||
    typeof parsed.watch !== "string" ||
    !Array.isArray(parsed.checks) ||
    typeof parsed.blocks !== "number" ||
    (parsed.green !== null && typeof parsed.green !== "string")
  )
    return null;

  return parsed;
}

export function writeState(dataRoot, root, state) {
  const file = stateFile(dataRoot, root);
  const temp = `${file}.${process.pid}.tmp`;

  mkdirSync(dataRoot, { recursive: true });

  try {
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

function checkNames(state) {
  return Array.isArray(state?.checks)
    ? state.checks.filter((name) => typeof name === "string")
    : [];
}

export function evaluateStop(
  event,
  { dataRoot, spawn = spawnSync, env = process.env, now = Date.now } = {},
) {
  const cwd = typeof event?.cwd === "string" && event.cwd ? event.cwd : process.cwd();
  const root = projectRoot(cwd);
  const allow = (note, extra = {}) => ({ block: false, note, root, ...extra });

  if (/^(?:1|true|yes|on)$/i.test(env.QUALITY_GATE_DISABLE ?? ""))
    return allow("disabled by QUALITY_GATE_DISABLE");

  let config = null;

  try {
    config = loadConfig(root);
  } catch (error) {
    return allow(`invalid ${CONFIG_FILE}: ${error.message}`);
  }

  if (config && config.enabled === false) return allow("disabled by configuration");

  const paths = changedPaths(root);
  const sweep = paths === null;

  if (!sweep && paths.length === 0) return allow("no outstanding changes");

  const grouped = sweep
    ? new Map(FAMILIES.map((family) => [family, null]))
    : groupByFamily(root, paths);

  if (!sweep && grouped.size === 0)
    return allow("no checks apply to the changed files", { changed: paths.length });

  const print = fingerprint(root);
  const state = dataRoot ? readState(dataRoot, root) : null;

  if (state && state.green === print)
    return allow("checks already passed for these changes", {
      cached: true,
      checks: checkNames(state),
    });

  const planned = config?.checks ?? planChecks(root, [...grouped.keys()]);
  const runnable = [];

  for (const check of planned) {
    if (check.families?.length && !check.families.some((family) => grouped.has(family))) continue;

    const files = check.families?.length
      ? sweep
        ? null
        : check.families.flatMap((family) => grouped.get(family) ?? [])
      : sweep
        ? null
        : paths;

    const command = renderCheck(check, files);

    if (command === null) continue;
    runnable.push({ ...check, command });
  }

  if (runnable.length === 0)
    return allow("no checks apply to the changed files", { planned: planned.length });

  const outcome = runChecks(root, runnable, {
    timeoutSec: config?.timeout_sec ?? DEFAULT_TIMEOUT_SEC,
    spawn,
    env,
    now,
  });

  if (outcome.status === "timeout")
    return allow("checks did not finish before the timeout", { incomplete: outcome.results });

  const maxBlocks = config?.max_blocks ?? DEFAULT_MAX_BLOCKS;
  const checked = outcome.results.map((result) => result.name);
  const stamp = { version: 1, watch: print, checks: checked, blocks: 0, green: null };

  if (outcome.failures.length) {
    // Two deliveries of one stop (Copilot's native name plus the Claude alias) report once.
    const duplicate =
      state &&
      state.watch === print &&
      state.green === null &&
      state.block === sha256(JSON.stringify(outcome.failures)) &&
      typeof state.blocked_at === "number" &&
      now() - state.blocked_at < DUPLICATE_WINDOW_MS;

    stamp.blocks = duplicate ? state.blocks : (state?.watch === print ? state.blocks : 0) + 1;
    stamp.block = sha256(JSON.stringify(outcome.failures));
    stamp.blocked_at = duplicate ? state.blocked_at : now();
  } else {
    stamp.green = print;
  }

  if (dataRoot) writeState(dataRoot, root, stamp);

  if (outcome.failures.length === 0) return allow("all checks passed", { checks: checked });

  if (stamp.blocks > maxBlocks)
    return allow(`allowed after ${maxBlocks} blocked stops`, {
      failures: outcome.failures,
      exhausted: true,
    });

  return {
    block: true,
    root,
    failures: outcome.failures,
    blocks: stamp.blocks,
    max_blocks: maxBlocks,
    reason: failureReason(outcome.failures, { root, blocks: stamp.blocks, maxBlocks }),
  };
}
