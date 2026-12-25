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
const MAX_FINGERPRINT_BYTES = 2 * 1024 * 1024;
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

const WRITER_FLAGS = new Set([
  "--fix",
  "--fix-only",
  "--write",
  "--fix-types",
  "--fix-errors",
  "--unsafe",
  "-w",
]);

const CHECK_ARGUMENTS = new Set(["--check", "--list-different", "--dry-run", "--no-fix", "-l"]);

const CHECK_SUBCOMMAND =
  /(?:^|\s)(?:dprint|biome|ruff|black|prettier|taplo|deno|bun|cargo)\s+check\b/;

// The shell strips quotes and tools read `--flag=value` as `--flag`, so arguments are read the
// way the tool sees them instead of as bare space-delimited text.
function argumentsOf(text) {
  return (text.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(
    (token) => token.replace(/^(['"])(.*?)\1$/s, "$2").split("=")[0],
  );
}

function passesWriterFlag(text) {
  return argumentsOf(text).some((word) => WRITER_FLAGS.has(word));
}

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
    gitList(root, ["diff", "--no-renames", "--name-only", "HEAD", "-z"]) ??
    gitList(root, ["ls-files", "-z"]);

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

  // Rename detection is off so a rename reports both sides as content, keeping the fingerprint
  // and the changed-path list honest about the file that disappeared.
  const diff = git(root, ["diff", "--no-ext-diff", "--no-renames", "--binary", "HEAD"], "buffer");

  if (diff === null) return null;
  digest.update(diff);

  const untracked = gitList(root, ["ls-files", "-z", "--others", "--exclude-standard"]);

  if (untracked === null) return null;
  marker(`untracked:${untracked.length}`);

  let budget = MAX_FINGERPRINT_BYTES;

  for (const relative of untracked.sort()) {
    const file = path.join(root, relative);

    marker(`path:${relative}`);

    let stats;

    try {
      stats = statSync(file);
    } catch {
      return null;
    }

    if (!stats.isFile()) {
      marker(`not-a-file:${relative}`);
      continue;
    }

    // Size and modification time are not a content hash, so a file that cannot fit the
    // budget makes the whole fingerprint incomplete instead of quietly weakening it.
    if (stats.size > budget) return null;

    let bytes;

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

      if (splitShell(check.command) === null) reject(`${at}.command has unbalanced quoting`);

      const command = forceReadOnly(check.command.trim());

      if (/\bruff\s+check\b/.test(command) && passesWriterFlag(command))
        reject(`${at}.command must not let ruff rewrite files`);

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
        command,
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

// A script body can forward to another script, and npm, pnpm, and Bun also run implicit
// `pre` and `post` hooks around it, so every body that will actually execute must be proven
// read-only before the gate runs it.
const SCRIPT_CALL =
  /\b(npm|npx|bunx|bun|pnpm|yarn)(?:\s+-{1,2}[A-Za-z][A-Za-z0-9-]*(?:[ =]\S+)?)*\s+(?:(run|exec|x|dlx)\s+)?(?:-{1,2}[A-Za-z][A-Za-z0-9-]*(?:[ =]\S+)?\s+)*([A-Za-z][A-Za-z0-9_.:*/-]*)/g;

const EXECUTABLE_CALLS = new Set(["npx", "bunx", "exec", "x", "dlx"]);

// Tools that rewrite files unless their own arguments say otherwise, each paired with the
// argument or subcommand that puts it in check mode: the gate only runs the check half.
const WRITING_TOOLS = [
  [/(\b|\/)dprint\b/, /\bdprint(?:\s+-{1,2}[A-Za-z][A-Za-z0-9-]*)*\s+check\b/],
  [/(\b|\/)prettier\b/, /--(?:check|list-different)\b/],
  [/(\b|\/)black\b/, /--check\b/],
  [/(\b|\/)ruff\s+format\b/, /--check\b/],
  [/(\b|\/)ruff\s+check\b/, /--no-fix\b/],
  [/(\b|\/)(?:gofmt|goimports)\b/, /(?:\s-l\b|\s--list\b)/],
  [/(\b|\/)cargo\s+fmt\b/, /--check\b/],
  [/(\b|\/)(?:bun|deno)\s+fmt\b/, /--check\b/],
];

// Split a command at shell boundaries while respecting quoting, so unspaced operators and
// pipelines are boundaries too. The result alternates text and operator, so joining rebuilds the
// command exactly, and unbalanced quoting returns null because nothing inside it can be judged.
function splitShell(text) {
  const parts = [""];
  let quote = null;
  let index = 0;

  const push = (chunk) => {
    parts[parts.length - 1] += chunk;
  };

  while (index < text.length) {
    const character = text[index];

    if (character === "\\" && index + 1 < text.length) {
      push(character + text[index + 1]);
      index += 2;
      continue;
    }

    if (quote) {
      push(character);

      if (character === quote) quote = null;
      index++;
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      push(character);
      index++;
      continue;
    }

    const operator = /^(?:&&|\|\||[;\n|])/.exec(text.slice(index));

    const background =
      character === "&" && text[index + 1] !== "&" && !parts[parts.length - 1].endsWith(">");

    if (operator || background) {
      const boundary = operator?.[0] ?? "&";

      parts.push(boundary, "");
      index += boundary.length;
      continue;
    }

    push(character);
    index++;
  }

  return quote === null ? parts : null;
}

function invocations(text) {
  const parts = splitShell(text);

  if (parts === null) return null;

  return parts
    .filter((_, index) => index % 2 === 0)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

const TYPESCRIPT_COMPILER = /(?:^|[\s/])(?:tsc|tsgo|vue-tsc)(?:$|\s)/;
const TYPESCRIPT_SOURCE = /\.(?:[cm]?tsx?|vue)$/i;
const CHANGES_DIRECTORY = /^(?:cd|pushd)(?:$|\s)/;

// tsconfig files are JSONC: drop comments and trailing commas outside strings before parsing.
function readJsonc(file) {
  let text;

  try {
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }

  const stripped = text
    .replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (match) =>
      match.startsWith('"') ? match : "",
    )
    .replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (match) => (match.startsWith('"') ? match : ""));

  try {
    const parsed = JSON.parse(stripped);

    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function tsconfigFile(target) {
  if (existsSync(target) && statSync(target).isDirectory())
    return path.join(target, "tsconfig.json");

  return existsSync(target) || target.endsWith(".json") ? target : `${target}.json`;
}

// Returns the effective `noEmit` (`undefined` when no config in the chain sets it), or null
// when the config or an inherited base cannot be read. Only relative `extends` are followed
// because package bases are not resolved here.
function configNoEmit(file, seen = new Set()) {
  if (seen.has(file)) return null;
  seen.add(file);

  const config = readJsonc(file);

  if (!config) return null;

  const own = config.compilerOptions?.noEmit;

  if (typeof own === "boolean") return own;

  const bases = config.extends === undefined ? [] : [config.extends].flat();

  for (const base of bases.toReversed()) {
    if (typeof base !== "string" || !base.startsWith(".")) return null;

    const inherited = configNoEmit(tsconfigFile(path.resolve(path.dirname(file), base)), seen);

    if (inherited !== undefined) return inherited;
  }

  return undefined;
}

// `tsc -b` builds every referenced project as well, so each one must be emit-free too.
function buildEmits(file, seen = new Set()) {
  if (seen.has(file)) return false;
  seen.add(file);

  if (configNoEmit(file) !== true) return true;

  const references = readJsonc(file)?.references ?? [];

  if (!Array.isArray(references)) return true;

  return references.some(
    (reference) =>
      typeof reference?.path !== "string" ||
      buildEmits(tsconfigFile(path.resolve(path.dirname(file), reference.path)), seen),
  );
}

// The TypeScript compiler writes JavaScript and declarations unless `--noEmit` is passed or
// the config it reads sets `noEmit`, so a typecheck script is only run when it cannot emit.
// A preceding `cd` hides which config is read, and named source files bypass the config.
function compilerEmits(call, root, movedDirectory) {
  if (!TYPESCRIPT_COMPILER.test(call)) return false;

  const words = (call.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((word) =>
    word.replace(/^(['"])(.*?)\1$/s, "$2"),
  );

  const lower = words.map((word) => word.toLowerCase());
  const flag = lower.indexOf("--noemit");

  if (flag !== -1) return lower[flag + 1] === "false";

  if (movedDirectory || root === null) return true;

  const compiler = words.findIndex((word) => TYPESCRIPT_COMPILER.test(` ${word}`));
  const rest = words.slice(compiler + 1);
  const build = rest.findIndex((word) => word === "-b" || word === "--build");

  if (build !== -1) {
    const projects = rest.slice(build + 1).filter((word) => !word.startsWith("-"));

    return (projects.length ? projects : ["."]).some((project) =>
      buildEmits(tsconfigFile(path.resolve(root, project))),
    );
  }

  if (rest.some((word) => TYPESCRIPT_SOURCE.test(word))) return true;

  const project = rest.findIndex((word) => word === "-p" || word === "--project");

  if (project !== -1 && !rest[project + 1]) return true;

  const config = tsconfigFile(path.resolve(root, project === -1 ? "." : rest[project + 1]));

  return configNoEmit(config) !== true;
}

function bodyEmits(calls, root) {
  let movedDirectory = false;

  return calls.some((call) => {
    if (CHANGES_DIRECTORY.test(call)) movedDirectory = true;

    return compilerEmits(call, root, movedDirectory);
  });
}

// Every invocation in the chain must stand on its own: a lint script forwarding to
// `dprint fmt .`, or a check script hiding behind `prettier --check .`, is never run.
function checksOnly(bodies, root, requireCheckMode = false) {
  const groups = bodies.map((body) => invocations(body));

  if (groups.some((calls) => calls === null)) return false;

  const calls = groups.flat();

  const safe =
    calls.length > 0 &&
    calls.every((call) => !writesIn(call) && !passesWriterFlag(call)) &&
    !groups.some((group) => bodyEmits(group, root));

  if (!safe) return false;

  return !requireCheckMode || calls.some((call) => inCheckMode(call));
}

function writesIn(call) {
  return WRITING_TOOLS.some(([tool, checkMode]) => tool.test(call) && !checkMode.test(call));
}

function inCheckMode(call) {
  return argumentsOf(call).some((word) => CHECK_ARGUMENTS.has(word)) || CHECK_SUBCOMMAND.test(call);
}

// A flag that points a package manager at another directory makes the referenced script a
// different file than the one being inspected, so the chain cannot be judged from here.
const OTHER_DIRECTORY = /(?:^|[\s&|;])(?:--prefix|-C|--dir|--cwd|--filter)(?:$|[\s=])/;

// `npx <bin>` and the `exec`/`x`/`dlx` forms run an executable whose flags are screened
// below; every other package-manager call, including shorthand such as `yarn lint:fix`, names
// a script whose body has to be inspected. A call that repeats its own script name instead
// names the package manager's built-in subcommand, such as `bun fmt` inside `"fmt"`.
function forwardedScripts(body, self) {
  const names = [];

  for (const [, manager, keyword, name] of body.matchAll(SCRIPT_CALL)) {
    if (EXECUTABLE_CALLS.has(manager) || EXECUTABLE_CALLS.has(keyword) || name === self) continue;

    names.push(name);
  }

  return names;
}

// Returns every body that will run for a script, or null when any part of its chain is
// unknown, cyclic, or scoped to another directory. The result is inspection text that is
// never executed.
function scriptBodies(scripts, name, depth = 0, seen = new Set()) {
  const body = typeof scripts[name] === "string" ? scripts[name].trim() : "";

  if (!body || depth >= 4 || seen.has(name) || OTHER_DIRECTORY.test(body)) return null;

  seen.add(name);

  const bodies = [body];

  for (const referenced of forwardedScripts(body, name)) {
    const nested = scriptBodies(scripts, referenced, depth + 1, new Set(seen));

    if (nested === null) return null;
    bodies.push(...nested);
  }

  for (const hook of [`pre${name}`, `post${name}`]) {
    if (typeof scripts[hook] !== "string") continue;

    const nested = scriptBodies(scripts, hook, depth + 1, new Set(seen));

    if (nested === null) return null;
    bodies.push(...nested);
  }

  return bodies;
}

function readChecker(root, scripts, names) {
  for (const name of names) {
    if (FIXER_NAME.test(name)) continue;

    const bodies = scriptBodies(scripts, name);

    if (bodies === null) continue;

    if (bodies.some((body) => FIXER_NAME.test(body))) continue;

    if (!checksOnly(bodies, root)) continue;

    return { name, bodies };
  }

  return null;
}

// dprint writes with `fmt` and checks with `check`, so a wrapper is usable only when the
// whole script is one dprint invocation. The translated command runs through the package
// manager so a project-local install resolves, and compound or forwarded bodies are skipped
// because assembled inspection text is not executable code.
const DPRINT_CALL =
  /^(?:(?:npm|bun|pnpm|yarn)\s+(?:run\s+|x\s+|exec\s+)|(?:npx|bunx)\s+)?dprint\s+(?:fmt|check)\b(.*)$/;

function dprintCheck(scripts, manager) {
  for (const name of ["fmt", "format"]) {
    const body = typeof scripts[name] === "string" ? scripts[name].trim() : "";

    if (!body || /[&|;`$(]/.test(body)) continue;

    const call = DPRINT_CALL.exec(body);

    if (!call) continue;

    const args = call[1].trim();

    return manager.exec(`dprint check${args ? ` ${args}` : ""}`);
  }

  return null;
}

function jsChecks(root) {
  const managerName = packageManager(root);
  const manager = PACKAGE_MANAGERS[managerName];
  const declared = readPackageJson(root).scripts;
  const scripts = typeof declared === "object" && declared ? declared : {};
  const checks = [];

  const formatCheck = readChecker(root, scripts, [
    "fmt:check",
    "format:check",
    "check:fmt",
    "check:format",
  ]);

  const formatWrite = readChecker(root, scripts, ["fmt", "format"]);
  const wrapper = dprintCheck(scripts, manager);

  if (formatCheck) checks.push({ name: "format", command: manager.run(formatCheck.name) });
  else if (formatWrite && checksOnly(formatWrite.bodies, root, true))
    checks.push({ name: "format", command: manager.run(formatWrite.name) });
  else if (wrapper) checks.push({ name: "format", command: wrapper });
  else if (!formatWrite && managerName === "bun" && existsSync(path.join(root, "bunfig.toml")))
    checks.push({ name: "format", command: "bun fmt --check {files}", scope: "files" });
  else if (!formatWrite && hasDependency(root, "prettier"))
    checks.push({
      name: "format",
      command: manager.exec("prettier --check {files}"),
      scope: "files",
    });

  const lint = readChecker(root, scripts, ["lint", "lint:check", "check:lint"]);

  if (lint) checks.push({ name: "lint", command: manager.run(lint.name) });

  const typecheck = readChecker(root, scripts, ["typecheck", "type-check"]);

  if (typecheck) checks.push({ name: "typecheck", command: manager.run(typecheck.name) });

  const test = readChecker(root, scripts, ["test", "test:unit"]);

  if (test) checks.push({ name: "test", command: manager.run(test.name) });
  else if (!lint && !typecheck) {
    const check = readChecker(root, scripts, ["check"]);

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
    checks.push({ name: "lint", command: `${prefix}ruff check --no-fix .` });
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

  // Quoting does not stop a tool from reading `-example.go` as an option.
  const selected = files.map((file) => quote(file.startsWith("-") ? `./${file}` : file)).join(" ");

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

// `[tool.ruff] fix = true` makes a plain `ruff check` rewrite files without any `--fix`
// flag, so every ruff lint invocation carries its own explicit override; `ruff check src &&
// ruff check tests` cannot leave the second half exposed.
function forceReadOnly(command) {
  return splitShell(command)
    .map((part, index) => {
      if (index % 2 !== 0) return part;

      return /\bruff\s+check\b/.test(part) && !/(?:^|\s)--no-fix(?:$|\s)/.test(part)
        ? part.replace(/\bruff\s+check\b/g, "ruff check --no-fix")
        : part;
    })
    .join("");
}

function outputTail(output) {
  const text = output.length > FAILURE_TAIL_CHARS ? output.slice(-FAILURE_TAIL_CHARS) : output;

  return text.trimEnd().split("\n").slice(-FAILURE_TAIL_LINES).join("\n");
}

// A timeout on a `shell: true` command only stops the shell, leaving its children running,
// so each check leads its own process group and the whole tree is stopped together.
export function stopTree(pid, { platform = process.platform, run = spawnSync } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false;

  if (platform === "win32") {
    run("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });

    return true;
  }

  let stopped = false;

  for (const target of [-pid, pid]) {
    try {
      process.kill(target, "SIGKILL");
      stopped = true;
    } catch {
      // The process or its group already exited.
    }
  }

  return stopped;
}

const MISSING_TOOL_MESSAGE =
  /not recognized as (?:an internal or external command|the name of a cmdlet, function, script file, or executable program)|cannot find the (?:path|file) specified|command not found|ResourceUnavailable/i;

// POSIX shells report an absent command as status 127, while cmd.exe uses 9009 and PowerShell
// uses 1 with a recognizable message, so absent tools are never read as check failures.
export function toolMissing({ status, output, platform = process.platform }) {
  if (platform !== "win32") return status === 127;

  return status === 9009 || (status === 1 && MISSING_TOOL_MESSAGE.test(output));
}

export function runChecks(
  root,
  checks,
  {
    timeoutSec = DEFAULT_TIMEOUT_SEC,
    spawn = spawnSync,
    env = process.env,
    now = Date.now,
    platform = process.platform,
    kill = spawnSync,
  } = {},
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
      detached: platform !== "win32",
      env: { ...env, QUALITY_GATE: "1" },
    });

    const code = outcome.error?.code;

    const interrupted =
      outcome.signal ||
      outcome.status === null ||
      outcome.status === undefined ||
      code === "ETIMEDOUT" ||
      code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";

    if (interrupted) {
      stopTree(outcome.pid, { platform, run: kill });

      return { status: "timeout", results, failures };
    }

    const output = `${outcome.stdout ?? ""}${outcome.stderr ?? ""}`;

    if (toolMissing({ status: outcome.status, output, platform })) {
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
    (parsed.blocked_at !== undefined && typeof parsed.blocked_at !== "number") ||
    (parsed.reported !== undefined &&
      !parsed.reported.every((failure) => failure && typeof failure.name === "string")) ||
    (parsed.reported_at !== undefined && typeof parsed.reported_at !== "number")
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

// A fingerprint that cannot be computed still needs a token that moves when the work changes,
// so a blocked budget resets on new edits. Metadata is enough for that: it is never used to
// reuse or persist a green verdict, which always requires the real fingerprint.
function changeToken(root, paths) {
  if (paths === null) return "incomplete";

  const digest = createHash("sha256");

  for (const relative of [...paths].sort()) {
    let mark = "unreadable";

    try {
      const stats = statSync(path.join(root, relative));

      mark = `${stats.size}:${Math.round(stats.mtimeMs)}`;
    } catch {
      // A path that vanished is still a change worth counting.
    }

    digest.update(`${relative}\0${mark}\n`);
  }

  return `incomplete:${digest.digest("hex")}`;
}

// Hosts name a stop differently: Codex carries a turn id, the native Copilot payload carries a
// session plus a timestamp and no turn id, and the Claude-compatible alias may carry either form.
// Identity is taken in that order, and an event with nothing identifying it is never deduplicated,
// because replaying an old verdict over two different stops would keep the gate blocking without
// ever spending its budget.
function stopIdentity(event) {
  const turn = event?.turn_id ?? event?.turnId ?? "";

  if (typeof turn === "string" && turn.trim()) return `turn:${turn.trim()}`;

  return stopStamp(event?.timestamp ?? event?.hook_event_time ?? event?.hookEventTime);
}

// Timestamps arrive as epoch milliseconds or as an ISO-ish string, and both forms are read as the
// same instant so the alias delivery of one stop keeps the same identity.
function stopStamp(value) {
  if (typeof value === "number" && Number.isFinite(value)) return `stop:${Math.round(value)}`;

  if (typeof value !== "string" || !value.trim()) return null;

  const text = value.trim();
  const parsed = Date.parse(text);
  const millis = Number.isFinite(parsed) ? parsed : Number(text);

  return Number.isFinite(millis) ? `stop:${Math.round(millis)}` : null;
}

function checkNames(state) {
  return Array.isArray(state?.checks)
    ? state.checks.filter((name) => typeof name === "string")
    : [];
}

export function evaluateStop(
  event,
  {
    dataRoot,
    spawn = spawnSync,
    env = process.env,
    now = Date.now,
    platform = process.platform,
    kill = spawnSync,
  } = {},
) {
  const arrival = now();
  const cwd = typeof event?.cwd === "string" && event.cwd ? event.cwd : process.cwd();
  const root = projectRoot(cwd);
  const allow = (note, extra = {}) => ({ block: false, note, root, ...extra });

  if (/^(?:1|true|yes|on)$/i.test(env.QUALITY_GATE_DISABLE ?? ""))
    return allow("disabled by QUALITY_GATE_DISABLE");

  let config;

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
  const watch = print ?? changeToken(root, paths);
  const state = dataRoot ? readState(dataRoot, root) : null;
  const maxBlocks = config?.max_blocks ?? DEFAULT_MAX_BLOCKS;

  const verdictFor = (failures, blocks) =>
    blocks > maxBlocks
      ? allow(`allowed after ${maxBlocks} blocked stops`, { failures, exhausted: true })
      : {
          block: true,
          root,
          failures,
          blocks,
          max_blocks: maxBlocks,
          reason: failureReason(failures, { root, blocks, maxBlocks }),
        };

  if (print && state && state.green === print)
    return allow("checks already passed for these changes", {
      cached: true,
      checks: checkNames(state),
    });

  // Two deliveries of one stop (Copilot's native name plus the Claude-compatible alias) report
  // once. The key pairs the stop's own identity - turn id, otherwise the stop timestamp - with the
  // content fingerprint, and the window is measured from arrival, so a slow suite is neither re-run
  // nor charged a second attempt. Without a fingerprint or without anything naming the stop, every
  // attempt is counted, because nothing proves two events are the same stop.
  const identity = stopIdentity(event);

  const session = event?.session_id ?? event?.sessionId ?? "";

  const delivery =
    print === null || identity === null ? null : sha256([session, identity, print].join("\0"));

  // The window runs from arrival, widened by the sweep the previous attempt already paid for, so
  // a second delivery queued behind a slow suite is still recognized as the same stop instead of
  // a fresh attempt that re-runs the checks and burns another block.
  if (
    delivery !== null &&
    state?.delivery === delivery &&
    Array.isArray(state.reported) &&
    typeof state.blocked_at === "number" &&
    arrival - state.blocked_at <
      DUPLICATE_WINDOW_MS + Math.max(0, (state.reported_at ?? state.blocked_at) - state.blocked_at)
  )
    return verdictFor(state.reported, state.blocks);

  const planned = config?.checks ?? planChecks(root, [...grouped.keys()]);
  const runnable = renderPlan(root, planned, { grouped, paths });

  if (runnable.length === 0)
    return allow("no checks apply to the changed files", { planned: planned.length });

  const outcome = runChecks(root, runnable, {
    timeoutSec: config?.timeout_sec ?? DEFAULT_TIMEOUT_SEC,
    spawn,
    env,
    now,
    platform,
    kill,
  });

  const finished = now();

  if (outcome.status === "timeout")
    return allow("checks did not finish before the timeout", { incomplete: outcome.results });

  const checked = outcome.results.map((result) => result.name);
  const unavailable = outcome.results.filter((result) => result.status === "unavailable");
  const conclusive = outcome.results.every((result) => result.status === "passed");
  const stamp = { version: 1, watch, checks: checked, blocks: 0, green: null };

  if (outcome.failures.length) {
    stamp.blocks = state?.watch === watch ? state.blocks + 1 : 1;
    stamp.reported = outcome.failures;

    if (delivery !== null) stamp.delivery = delivery;
    stamp.blocked_at = arrival;
    stamp.reported_at = finished;
  } else if (conclusive && print) {
    stamp.green = print;
  }

  if (dataRoot) writeState(dataRoot, root, stamp);

  if (outcome.failures.length === 0)
    return allow(conclusive ? "all checks passed" : "checks passed except unavailable tools", {
      checks: checked,
      unavailable: unavailable.map((result) => ({ name: result.name, command: result.command })),
    });

  return verdictFor(outcome.failures, stamp.blocks);
}
