// Portable quality-gate core: discovers a repository's checks, scopes them to the
// agent's outstanding changes, runs them once per stop, and records verdicts so a
// host stop hook can reuse a fresh green result instead of re-running the suite.
// A green verdict is only ever reused when the fingerprint covers every input, and
// the gate never runs a command that can rewrite files.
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
export const DEFAULT_TIMEOUT_SEC = 60;
export const MAX_TIMEOUT_SEC = 100;
export const DUPLICATE_WINDOW_MS = 5_000;

export const FAMILIES = ["js", "py", "rs", "go"];

const MAX_SCOPED_FILES = 200;
const MAX_STATE_BYTES = 2 * 1024 * 1024;
const MAX_GIT_BYTES = 32 * 1024 * 1024;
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

const WRITE_FLAG =
  /(?:^|[\s&|;()])(?:--fix|--write|--fix-types|--fix-errors|--unsafe|-w)(?:$|[\s&|;)])/;

const FIXER_NAME = /(?:^|[:\-_])fix(?:$|[:\-_])/;

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function git(root, args, encoding = "utf8") {
  const result = spawnSync("git", args, { cwd: root, encoding, maxBuffer: MAX_GIT_BYTES });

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
  const top = git(start, ["rev-parse", "--show-toplevel"]);

  if (top && top.trim()) return path.resolve(top.trim());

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

// Returns null whenever an input cannot be hashed, so a caller must treat the sweep
// as uncached rather than reusing a green verdict over unknown content.
export function fingerprint(root) {
  const digest = createHash("sha256");
  const marker = (value) => digest.update(Buffer.from(`\0${value}\0`, "utf8"));

  const head = git(root, ["rev-parse", "HEAD"]);

  if (head === null) return null;
  marker(`head:${head.trim()}`);

  const diff = git(root, ["diff", "--no-ext-diff", "--binary", "HEAD"], "buffer");

  if (diff === null) return null;
  digest.update(diff);

  const untracked = gitList(root, ["ls-files", "-z", "--others", "--exclude-standard"]);

  if (untracked === null) return null;
  marker(`untracked:${untracked.length}`);

  let budget = MAX_STATE_BYTES;

  for (const relative of untracked.sort()) {
    const file = path.join(root, relative);

    marker(`path:${relative}`);

    let stats = null;

    try {
      stats = statSync(file);
    } catch {
      return null;
    }

    if (!stats.isFile()) {
      marker(`not-a-file:${relative}`);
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
      return null;
    }

    budget -= bytes.length;
    digest.update(bytes);
  }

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
    !(
      Number.isInteger(parsed.timeout_sec) &&
      parsed.timeout_sec > 0 &&
      parsed.timeout_sec <= MAX_TIMEOUT_SEC
    )
  )
    reject(`timeout_sec must be between 1 and ${MAX_TIMEOUT_SEC}`);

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

      if (
        check.suffixes !== undefined &&
        (!Array.isArray(check.suffixes) ||
          !check.suffixes.every(
            (suffix) => typeof suffix === "string" && suffix && !suffix.includes("/"),
          ))
      )
        reject(`${at}.suffixes must list file extensions`);

      if (check.scope !== undefined && check.scope !== "files" && check.scope !== "repo")
        reject(`${at}.scope must be "files" or "repo"`);

      if (check.empty_output_passes !== undefined && typeof check.empty_output_passes !== "boolean")
        reject(`${at}.empty_output_passes must be a boolean`);

      return {
        name: check.name.trim(),
        command: check.command.trim(),
        families: check.families,
        suffixes: check.suffixes?.map((suffix) => suffix.replace(/^\./, "").toLowerCase()),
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

function readPackageJson(root) {
  const file = path.join(root, "package.json");

  if (!existsSync(file)) return {};

  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function packageManager(root) {
  if (existsSync(path.join(root, "bun.lockb")) || existsSync(path.join(root, "bun.lock")))
    return "bun";

  if (existsSync(path.join(root, "pnpm-lock.yaml"))) return "pnpm";

  if (existsSync(path.join(root, "yarn.lock"))) return "yarn";

  if (existsSync(path.join(root, "package-lock.json"))) return "npm";

  return existsSync(path.join(root, "bunfig.toml")) ? "bun" : "npm";
}

function hasDependency(root, name) {
  const manifest = readPackageJson(root);

  return ["dependencies", "devDependencies", "peerDependencies"].some(
    (field) => manifest[field] && Object.hasOwn(manifest[field], name),
  );
}

// `"lint": "npm run lint:fix"` hides its writer behind a second script, so inspect the
// whole chain before treating a script as read-only.
function effectiveScript(scripts, name, depth = 0) {
  const body = typeof scripts[name] === "string" ? scripts[name] : "";

  if (!body || depth >= 4) return body;

  let text = body;

  for (const forwarded of body.matchAll(/(?:npm|bun|pnpm|yarn)\s+run\s+([A-Za-z0-9_.:-]+)/g)) {
    const referenced = effectiveScript(scripts, forwarded[1], depth + 1);

    if (referenced) text += ` ${referenced}`;
  }

  return text;
}

function readChecker(scripts, names) {
  const checker = names.find((name) => {
    const body = scripts[name];

    return (
      typeof body === "string" &&
      body.trim() &&
      !FIXER_NAME.test(name) &&
      !WRITE_FLAG.test(effectiveScript(scripts, name))
    );
  });

  return checker ? { name: checker, body: effectiveScript(scripts, checker) } : null;
}

// dprint writes with `fmt` and checks with `check`, so only a check-mode command ships.
function dprintCheck(body) {
  if (!/\bdprint\b/.test(body)) return null;

  if (/\bcheck\b/.test(body)) return body;

  if (/\bdprint\s+fmt\b/.test(body)) return body.replace(/\bdprint\s+fmt\b/, "dprint check");

  return /\bfmt\b/.test(body) ? null : `${body} check`;
}

function jsChecks(root) {
  const managerName = packageManager(root);
  const manager = PACKAGE_MANAGERS[managerName];
  const declared = readPackageJson(root).scripts;
  const scripts = typeof declared === "object" && declared ? declared : {};
  const checks = [];

  const formatCheck = readChecker(scripts, [
    "fmt:check",
    "format:check",
    "check:fmt",
    "check:format",
  ]);

  const formatWrite = readChecker(scripts, ["fmt", "format"]);

  if (formatCheck) checks.push({ name: "format", command: manager.run(formatCheck.name) });
  else if (formatWrite && /(?:^|[\s&|;])--check(?:$|[\s&|;])/.test(formatWrite.body))
    checks.push({ name: "format", command: manager.run(formatWrite.name) });
  else if (formatWrite && dprintCheck(formatWrite.body))
    checks.push({ name: "format", command: dprintCheck(formatWrite.body) });
  else if (!formatWrite && managerName === "bun" && existsSync(path.join(root, "bunfig.toml")))
    checks.push({ name: "format", command: "bun fmt --check {files}", scope: "files" });
  else if (!formatWrite && hasDependency(root, "prettier"))
    checks.push({
      name: "format",
      command: manager.exec("prettier --check {files}"),
      scope: "files",
    });

  const lint = readChecker(scripts, ["lint", "lint:check", "check:lint"]);

  if (lint) checks.push({ name: "lint", command: manager.run(lint.name) });

  const typecheck = readChecker(scripts, ["typecheck", "type-check"]);

  if (typecheck) checks.push({ name: "typecheck", command: manager.run(typecheck.name) });

  const test = readChecker(scripts, ["test", "test:unit"]);

  if (test) checks.push({ name: "test", command: manager.run(test.name) });
  else if (!lint && !typecheck) {
    const check = readChecker(scripts, ["check"]);

    if (check) checks.push({ name: "check", command: manager.run(check.name) });
  }

  return checks.map((check) => ({ ...check, families: ["js"] }));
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

  return checks.map((check) => ({ ...check, families: ["py"] }));
}

function rustChecks() {
  return [
    { name: "format", command: "cargo fmt --check" },
    { name: "lint", command: "cargo clippy --all-targets -- -D warnings" },
    { name: "test", command: "cargo test" },
  ].map((check) => ({ ...check, families: ["rs"] }));
}

function goChecks() {
  return [
    {
      name: "format",
      command: "gofmt -l {files}",
      scope: "files",
      suffixes: ["go"],
      empty_output_passes: true,
    },
    { name: "lint", command: "go vet ./..." },
    { name: "test", command: "go test ./..." },
  ].map((check) => ({ ...check, families: ["go"] }));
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

// Deleted paths stay in the plan so removals still trigger the repository's checks,
// but a file-scoped command would fail on a path that no longer exists.
function scopedFiles(root, check, source) {
  if (source === null) return null;

  const present = source.filter((relative) => existsSync(path.join(root, relative)));

  if (!check.suffixes?.length) return present;

  return present.filter((relative) =>
    check.suffixes.includes(path.extname(relative).slice(1).toLowerCase()),
  );
}

const repositoryScan = (command) =>
  command.includes("{files}") ? command.replaceAll("{files}", ".").trim() : `${command} .`;

export function renderCheck(check, files) {
  const scoped = check.scope === "files" || check.command.includes("{files}");

  if (!scoped) return check.command;

  // Without an enumerable change list, let the tool scan the repository.
  if (files === null) return repositoryScan(check.command);

  if (files.length > MAX_SCOPED_FILES) return repositoryScan(check.command);

  const selected = files.map(quote).join(" ");

  if (!selected) return null;

  return check.command.includes("{files}")
    ? check.command.replaceAll("{files}", selected)
    : `${check.command} ${selected}`;
}

export function renderPlan(root, checks, { grouped, paths }) {
  const rendered = [];

  for (const check of checks) {
    if (check.families?.length && !check.families.some((family) => grouped.has(family))) continue;

    const source =
      paths === null
        ? null
        : check.families?.length
          ? check.families.flatMap((family) => grouped.get(family) ?? [])
          : paths;

    const command = renderCheck(check, scopedFiles(root, check, source));

    if (command === null) continue;
    rendered.push({ ...check, command });
  }

  return rendered;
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

    if (remaining <= 0) return { status: "timeout", results, failures };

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
    (parsed.green !== null && typeof parsed.green !== "string") ||
    (parsed.delivery !== undefined && typeof parsed.delivery !== "string") ||
    (parsed.blocked_at !== undefined && typeof parsed.blocked_at !== "number")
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
  const watch = print ?? "incomplete";
  const state = dataRoot ? readState(dataRoot, root) : null;

  if (print && state && state.green === print)
    return allow("checks already passed for these changes", {
      cached: true,
      checks: checkNames(state),
    });

  const planned = config?.checks ?? planChecks(root, [...grouped.keys()]);
  const runnable = renderPlan(root, planned, { grouped, paths });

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
  const conclusive = outcome.results.every((result) => result.status === "passed");
  const stamp = { version: 1, watch, checks: checked, blocks: 0, green: null };

  if (outcome.failures.length) {
    const delivery = sha256(
      [
        event?.session_id ?? event?.sessionId ?? "",
        event?.turn_id ?? event?.turnId ?? "",
        JSON.stringify(outcome.failures),
      ].join("\0"),
    );

    // Back-to-back deliveries of one stop (Copilot's native name plus the Claude alias)
    // report once; a later stop is a new attempt even when the failures are identical.
    const duplicate =
      state &&
      state.delivery === delivery &&
      typeof state.blocked_at === "number" &&
      now() - state.blocked_at < DUPLICATE_WINDOW_MS;

    stamp.blocks = duplicate ? state.blocks : (state?.watch === watch ? state.blocks : 0) + 1;
    stamp.delivery = delivery;
    stamp.blocked_at = duplicate ? state.blocked_at : now();
  } else if (conclusive && print) {
    stamp.green = print;
  }

  if (dataRoot) writeState(dataRoot, root, stamp);

  if (outcome.failures.length === 0)
    return allow(conclusive ? "all checks passed" : "checks passed except unavailable tools", {
      checks: checked,
    });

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
