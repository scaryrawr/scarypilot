import { lstatSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { braceExpand, minimatch } from "minimatch";
import type { PermissionEvaluation } from "@opencode/plugin/promise/permission";

export function isDotenv(path: string) {
  const name = path.split(/[/\\]/u).at(-1)?.toLowerCase() ?? "";

  return name === ".env" || (name !== ".env.example" && name.startsWith(".env."));
}

// Keep the literal file test separate: glob characters are valid in filenames.
export function targetsDotenv(pattern: string) {
  // A numeric range alone cannot spell a dotenv name. Avoid expanding it
  // even when it appears in an unrelated path or command argument.
  if (!/[env*?\[]/iu.test(pattern) && !/\{[a-z]\.\.[a-z]/iu.test(pattern)) return false;

  if (!pattern.includes("{")) return dotenvPattern(pattern);

  // Never decide from a truncated list of alternatives.
  const alternatives = braceExpand(pattern, { braceExpandMax: 1025 });

  if (alternatives.length > 1024)
    throw new Error("Narrow the brace pattern before checking permissions.");

  return alternatives.some(dotenvPattern);
}

function shellTargetsDotenv(pattern: string) {
  try {
    return targetsDotenv(pattern);
  } catch {
    // An oversized or unsupported glob must not abort shell evaluation.
    // Request review only when it could reference a private file.
    return /\.(?:\{|[e*?\[])/iu.test(pattern) || /\[\.\]/u.test(pattern);
  }
}

function dotenvPattern(pattern: string) {
  const basename = pattern.split(/[/\\]/u).at(-1)?.toLowerCase();

  if (basename && /[\[?*]/u.test(basename) && /[env\[?]/u.test(basename)) {
    const options = { dot: true, noext: true, nobrace: true, nonegate: true };

    if (minimatch(".env", basename, options)) return true;

    // A star can consume any part of `.env.`. Try each token boundary
    // until five non-star characters have consumed the entire prefix.
    let prefix = "";
    let fixed = 0;

    for (const [token] of basename.matchAll(/\[(?:!|\^)?\]?[^\]]+\]|\*+|./gu)) {
      const star = token.startsWith("*");

      prefix += star ? "*" : token;

      if (!star) fixed++;

      if ((fixed >= 2 || /[env]/u.test(prefix)) && minimatch(".env.", prefix, options)) return true;

      if (fixed === 5) break;
    }
  }

  return basename !== ".env.example" && /(?:^|[/\\{,*?])\.env(?:$|[.*?{[},])/iu.test(pattern);
}

const manifests =
  /(?:^|[/\\])(?:package\.json|Cargo\.toml|pyproject\.toml|requirements[^/\\]*\.txt|go\.mod|Gemfile|composer\.json|deno\.jsonc?)$/iu;

// OpenCode supplies a resource per scanned command. Keep flags with their
// values so `npm install --prefix app` remains a restore.
const takesValue = new Set([
  "--prefix",
  "--cwd",
  "--dir",
  "-C",
  "--filter",
  "-F",
  "--registry",
  "--cache",
  "--omit",
  "--include",
  "--config",
  "--manifest-path",
]);

const npmValues = new Set([
  "--logs-max",
  "--replace-registry-host",
  "--noproxy",
  "--umask",
  "--min-release-age",
  "-reg",
  "-c",
  "-m",
  "--loglevel",
  "--userconfig",
  "--globalconfig",
  "--workspace",
  "-w",
  "--tag",
  "--scope",
  "--access",
  "--save-prefix",
  "--install-strategy",
  "--before",
  "--logs-dir",
  "--otp",
  "--script-shell",
  "--fetch-retries",
  "--fetch-retry-factor",
  "--fetch-retry-mintimeout",
  "--fetch-retry-maxtimeout",
  "--maxsockets",
  "--fetch-timeout",
  "--cpu",
  "--os",
  "--libc",
  "--proxy",
  "--https-proxy",
  "--cafile",
  "--node-options",
  "--audit-level",
  "--depth",
]);

const restoreOptions = new Map([
  [
    "pnpm",
    new Set([
      "--store-dir",
      "--virtual-store-dir",
      "--modules-dir",
      "--lockfile-dir",
      "--reporter",
      "--network-concurrency",
      "--child-concurrency",
      "--package-import-method",
      "--filter-prod",
      "--config-dir",
      "--loglevel",
    ]),
  ],
  [
    "bun",
    new Set([
      "--backend",
      "--cache-dir",
      "--linker",
      "--concurrent-scripts",
      "--network-concurrency",
      "--minimum-release-age",
      "--cpu",
      "--os",
      "--cafile",
      "--env-file",
    ]),
  ],
  [
    "yarn",
    new Set([
      "--mode",
      "--cache-folder",
      "--modules-folder",
      "--network-timeout",
      "--network-concurrency",
      "--mutex",
    ]),
  ],
]);

const pipValues = new Set([
  "--python",
  "--log",
  "--proxy",
  "--retries",
  "--timeout",
  "--exists-action",
  "--trusted-host",
  "--cert",
  "--client-cert",
  "--cache-dir",
  "--keyring-provider",
  "--use-feature",
  "--use-deprecated",
  "--resume-retries",
]);

const uvValues = new Set([
  "--project",
  "--directory",
  "--config-file",
  "--cache-dir",
  "--color",
  "--python",
  "--index",
  "--default-index",
  "--managed-python-preference",
]);

// Tokenize only the scanner's individual command, without evaluating expansions.
function shellWords(command: string, shell: "posix" | "windows" | "powershell") {
  const words: string[] = [];
  const targets: string[] = [];
  const redirect = /&>>?|>>|>\||>&|<<<|<<-?|<>|<&|[<>]/uy;
  let redirecting = false;
  let quote = "";
  let word = "";
  let started = false;
  let quoted = false;
  let truncated = false;

  function finish() {
    if (!started) return;

    if (redirecting) targets.push(word);
    else words.push(word);

    word = "";
    quoted = false;
    started = false;
    redirecting = false;
  }

  for (let i = 0; i < command.length; i++) {
    const char = command[i];
    const next = command[i + 1];

    // A continued line neither ends the current word nor starts a new one.
    const powershell = shell === "powershell";
    const escape = char === (powershell ? "`" : "\\") && quote !== "'";
    const crlf = powershell && next === "\r" && command[i + 2] === "\n";

    if (escape && (next === "\n" || crlf)) {
      i += crlf ? 2 : 1;
      continue;
    }

    if (!quote && /\s/u.test(char)) {
      finish();
      continue;
    }

    redirect.lastIndex = i;

    if (!quote && redirect.test(command)) {
      // Only unquoted digits immediately before the operator are a descriptor.
      if (!redirecting && !quoted && /^\d+$/u.test(word)) word = "";

      if (word || quoted) finish();

      started = false;
      redirecting = true;
      i = redirect.lastIndex - 1;
      continue;
    }

    started = true;

    if (shell === "posix" && !quote && char === "$" && (next === "'" || next === '"')) {
      quote = next === "'" ? "$'" : next;
      quoted = true;
      i++;
      continue;
    }

    if (quote === "$'") {
      if (char === "'") {
        quote = "";
        truncated = false;
      } else if (truncated) {
        if (char === "\\" && next) i++;
      } else if (char === "\\" && next) {
        const code =
          /^(?:x([\da-fA-F]{1,2})|([0-7]{1,3})|u([\da-fA-F]{1,4})|U([\da-fA-F]{1,8}))/u.exec(
            command.slice(i + 1),
          );

        if (next === "c" && command[i + 2] && command[i + 2] !== "'") {
          const control = command.charCodeAt(i + 2) % 32;

          if (control === 0) truncated = true;
          else word += String.fromCharCode(control);

          i += 2;
        } else if (code) {
          const value = Number.parseInt(code[1] ?? code[2] ?? code[3] ?? code[4], code[2] ? 8 : 16);

          // Bash terminates only this quoted segment at the first NUL.
          const point = code[2] ? value % 256 : value;

          if (point === 0) truncated = true;
          else word += String.fromCodePoint(Math.min(point, 0x10ffff));
          i += code[0].length;
        } else word += command[++i];
      } else word += char;

      continue;
    }

    if (char === quote) quote = "";
    else if (!quote && (char === "'" || char === '"')) {
      quote = char;
      quoted = true;
    } else if (
      escape &&
      next &&
      (powershell ||
        /["`$\\]/u.test(next) ||
        (!quote && (shell === "posix" || /[\s'<>&]/u.test(next))))
    )
      word += command[++i];
    else word += char;
  }

  finish();

  return { words, targets };
}

const wrapperValues = new Map([
  [
    "sudo",
    new Set([
      "-u",
      "--user",
      "-g",
      "--group",
      "-h",
      "--host",
      "-p",
      "--prompt",
      "-C",
      "--close-from",
      "-D",
      "--chdir",
      "-R",
      "--chroot",
      "-T",
      "--command-timeout",
      "-r",
      "--role",
      "-t",
      "--type",
    ]),
  ],
  ["env", new Set(["-u", "--unset", "-C", "--chdir", "-P", "--argv0", "-a"])],
  ["exec", new Set(["-a"])],
  ["command", new Set<string>()],
]);

function executable(words: string[]) {
  let i = 0;

  while (i < words.length) {
    const word = words[i++];

    if (/^\w+\+?=/u.test(word) || word === "&" || word === ".") continue;

    const name = word
      .replace(/^&/u, "")
      .split(/[/\\]/u)
      .at(-1)
      ?.replace(/\.(?:cmd|exe|ps1|bat)$/iu, "")
      .toLowerCase()
      .replace(/^(python|pip)\d+(?:\.\d+)*$/u, "$1");

    if (!name) return;

    if (name === "python" || name === "py") {
      // Only the interpreter's module argument delegates to pip. Stop at
      // scripts, inline code and other modules before inspecting their args.
      while (words[i]?.startsWith("-")) {
        const flag = words[i++];

        const module = /^-[bBdEhiIOPqRsStuvVx]*m(.*)$/u.exec(flag);

        if (module) {
          const target = module[1] || words[i++];

          if (target === "pip") return { manager: "pip", start: i };

          return;
        }

        if (flag === "--" || flag.startsWith("-c")) return;

        if (flag === "-X" || flag === "-W" || flag === "--check-hash-based-pycs") i++;
      }

      return;
    }

    if (name === "corepack" && words[i] !== "install") continue;

    const values = wrapperValues.get(name);

    if (!values) return { manager: name, start: i };

    while (words[i]?.startsWith("-")) {
      const flag = words[i++];

      if (flag === "--") break;

      if (flag.startsWith("--")) {
        if (values.has(flag)) i++;

        continue;
      }

      // The first value-taking short option consumes the rest of its
      // bundle, or the following word when it ends the bundle.
      for (let j = 1; j < flag.length; j++) {
        if (!values.has(`-${flag[j]}`)) continue;

        if (j === flag.length - 1) i++;

        break;
      }
    }
  }
}

const switches = new Set([
  "--global",
  "-g",
  "--verbose",
  "-v",
  "--silent",
  "--quiet",
  "-q",
  "--offline",
  "--frozen-lockfile",
  "--ignore-scripts",
  "--no-save",
  "--yes",
  "-y",
  "--recursive",
  "-r",
]);

const npmSwitches = new Set([
  "--audit",
  "--fund",
  "--force",
  "-f",
  "--dry-run",
  "--json",
  "--workspaces",
  "--include-workspace-root",
  "--foreground-scripts",
  "--legacy-peer-deps",
  "--strict-peer-deps",
  "--prefer-offline",
  "--prefer-online",
  "--progress",
  "--save",
  "--save-dev",
  "--save-exact",
  "--save-optional",
  "--save-peer",
  "--save-prod",
]);

// npm expands a bundle only when every letter is a known shorthand.
// In particular, -reg is a registry option, not a global install.
const npmShortFlags = /^-[dqsnacfgLlmpCSBDEOP?Hhvwy]+$/u;

function addsPackage(words: string[]) {
  const program = executable(words);

  if (!program) return false;

  const { manager, start } = program;

  const args: string[] = [];
  let globalInstall = false;
  let globalLocation = false;

  if (manager === "npm") {
    for (const assignment of words.slice(0, start - 1)) {
      const option = assignment.toLowerCase();

      if (option.startsWith("npm_config_global=")) globalInstall = !/=(?:false|0|)$/u.test(option);

      if (option.startsWith("npm_config_location="))
        globalLocation = option === "npm_config_location=global";
    }
  }

  let cargoList = false;
  let optionsEnded = false;
  let possibleValues = 0;
  let mayTakeValue = false;

  for (let i = start; i < words.length; i++) {
    const word = words[i];
    const npmBundle = manager === "npm" && npmShortFlags.test(word);

    if (word === "--") optionsEnded = true;

    if (optionsEnded) {
      if (word !== "--") args.push(word);

      continue;
    }

    if (manager === "cargo" && word === "--list") cargoList = true;

    // npm consumes a separate true/false after boolean options. Keep the
    // value out of the positional arguments so it cannot hide the verb.
    const boolean = words[i + 1];

    if (
      manager === "npm" &&
      (boolean === "true" || boolean === "false") &&
      (word === "-g" ||
        word === "--global" ||
        word === "--no-global" ||
        npmSwitches.has(word) ||
        switches.has(word) ||
        word.startsWith("--no-"))
    ) {
      if (word === "-g" || word === "--global" || word === "--no-global")
        globalInstall = (boolean === "true") !== (word === "--no-global");

      mayTakeValue = false;
      i++;
      continue;
    }

    if (manager === "npm" && ["--no-global", "--global=false", "--local"].includes(word))
      globalInstall = false;

    if (manager === "npm" && /^(?:-L|--location)=/u.test(word))
      globalLocation = word.endsWith("=global");

    if (
      word === "-g" ||
      (npmBundle && word.includes("g")) ||
      word === "--global" ||
      word === "--global=true" ||
      (manager !== "npm" && word === "--location=global")
    )
      globalInstall = true;

    if (manager === "npm" && (word === "--location" || (npmBundle && word.endsWith("L")))) {
      mayTakeValue = false;

      globalLocation = words[++i] === "global";

      continue;
    }

    if (word.startsWith("-")) {
      mayTakeValue = false;

      if (
        takesValue.has(word) ||
        restoreOptions.get(manager)?.has(word) ||
        (npmBundle && /[Ccmw]$/u.test(word)) ||
        (manager === "npm" && npmValues.has(word)) ||
        (manager === "pip" && pipValues.has(word)) ||
        (manager === "uv" && uvValues.has(word))
      ) {
        i++;
      } else if (
        word !== "--" &&
        !word.includes("=") &&
        !npmBundle &&
        !switches.has(word) &&
        !(manager === "npm" && (word.startsWith("--no-") || npmSwitches.has(word)))
      ) {
        mayTakeValue = true;
      }
    } else if (manager !== "cargo" || !word.startsWith("+")) {
      // Unknown leading flags may be switches or take one value. Check both
      // interpretations, stopping at the first unambiguous positional word.
      if (mayTakeValue && args.length === possibleValues) possibleValues++;

      mayTakeValue = false;
      args.push(word);
    }
  }

  for (let index = 0; index <= possibleValues; index++) {
    if (cargoList && args[index] === "install") continue;

    if (installVerb(manager, args, index, globalInstall || globalLocation)) return true;
  }

  return false;
}

function installVerb(manager: string, args: string[], index: number, globalInstall: boolean) {
  if (manager === "pnpm" && (args[index] === "recursive" || args[index] === "r")) index++;

  let verb = args[index];
  let next = args[index + 1];

  if (manager === "yarn" && verb === "workspace") [verb, next] = args.slice(index + 2, index + 4);

  if ((manager === "pnpm" || manager === "yarn" || manager === "composer") && verb === "global") {
    globalInstall = true;
    [verb, next] = args.slice(index + 1, index + 3);
  }

  switch (manager) {
    case "bun":
    case "pnpm":
    case "npm":
    case "yarn":
      return (
        verb === "add" ||
        ((globalInstall || next !== undefined) &&
          (/^(?:install|i|in|ins|inst|insta|instal)$/u.test(verb) ||
            (manager === "npm" && /^(?:isnt|isnta|isntal|isntall)$/u.test(verb))))
      );
    case "corepack":
      return verb === "install" && globalInstall;
    case "dotnet":
      return (
        (verb === "tool" && next === "install") ||
        (verb === "package" && next === "add") ||
        (verb === "add" && (next === "package" || args[index + 2] === "package"))
      );
    case "cargo":
      return verb === "add" || verb === "install";
    case "deno":
      return verb === "add" || (verb === "install" && next !== undefined);
    case "composer":
      return verb === "require" || (globalInstall && verb === "install");
    case "brew":
    case "pip":
    case "pipx":
    case "gem":
      return verb === "install";
    case "poetry":
    case "bundle":
      return verb === "add";
    case "uv":
      return verb === "add" || ((verb === "pip" || verb === "tool") && next === "install");
    case "go":
      return verb === "get" || verb === "install";
    default:
      return false;
  }
}

type Evaluation = Pick<PermissionEvaluation, "action" | "resources" | "effect" | "message">;

interface EditPolicy {
  directory: string;
  project: string;
  askManifests?: boolean;
  remote?: boolean;
  machines?: boolean;
}

const temporary = [tmpdir()];

if (process.platform !== "win32") temporary.push("/tmp");

if (process.platform === "darwin") temporary.push("/private/tmp", `/private${tmpdir()}`);

// Resolve existing ancestors of new files. A dangling link or inaccessible
// parent is ambiguous, so leave that edit for the user to review.
function canonical(file: string) {
  let parent = path.resolve(file);

  try {
    while (!lstatSync(parent, { throwIfNoEntry: false })) {
      const next = path.dirname(parent);

      if (next === parent) return;

      parent = next;
    }

    return path.resolve(realpathSync.native(parent), path.relative(parent, path.resolve(file)));
  } catch {
    return;
  }
}

function reviewManifest(file: string, policy: EditPolicy) {
  if (policy.askManifests === false) return false;

  const named = manifests.test(file);

  // Machine-qualified resources cannot be checked against local directories.
  if (/^[^/\\:]+:/u.test(file) && !path.win32.isAbsolute(file)) return named;

  // Workspace paths belong to another filesystem. Only use the location
  // roots supplied by the host; local realpath and tmpdir do not apply.
  if (policy.remote) {
    if (!named || policy.askManifests) return named;

    const paths = /^[A-Za-z]:[/\\]|^\\\\/u.test(policy.directory) ? path.win32 : path.posix;

    if (policy.machines && !paths.isAbsolute(file)) return true;

    if (
      !paths.isAbsolute(policy.directory) ||
      (paths === path.posix && path.win32.isAbsolute(file) && !file.startsWith("/"))
    )
      return true;

    const target = paths.resolve(policy.directory, file);

    return ![policy.directory, policy.project].some((root) => {
      if (!paths.isAbsolute(root) || paths.resolve(root) === paths.parse(root).root) return false;

      const relative = paths.relative(root, target);

      return (
        relative !== ".." && !relative.startsWith(`..${paths.sep}`) && !paths.isAbsolute(relative)
      );
    });
  }

  if (path.win32.isAbsolute(file) && !path.isAbsolute(file)) return named;

  if (policy.machines && !path.isAbsolute(file)) return named;

  const absolute = canonical(path.resolve(policy.directory, file));

  if (!absolute) return named;

  if (!named && !manifests.test(absolute)) return false;

  if (policy.askManifests) return true;

  return ![policy.directory, policy.project, ...temporary].some((directory) => {
    const root = directory && canonical(directory);

    if (!root || root === path.parse(root).root) return false;

    const relative = path.relative(root, absolute);

    return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  });
}

export function evaluate(
  event: Evaluation,
  policy: EditPolicy = { directory: process.cwd(), project: process.cwd() },
) {
  if (event.effect !== "allow") return;

  const { action, resources } = event;

  if (action === "edit" && resources.some((file) => reviewManifest(file, policy))) {
    event.effect = "ask";
    event.message ??= "Review this dependency manifest change.";
  }

  if (action !== "shell") return;

  // Permission resources don't identify the shell. Also check the spelling
  // with Windows path separators when POSIX would consume a backslash.
  const commands = resources.flatMap((command) => {
    const variants = [shellWords(command, "posix")];

    if (command.includes("\\")) variants.push(shellWords(command, "windows"));

    if (command.includes("`")) variants.push(shellWords(command, "powershell"));

    return variants;
  });

  if (
    commands.some(({ words, targets }) =>
      [...words, ...targets].some((word) =>
        word.split(/[\s=@<>|;&()`"']+/u).some(shellTargetsDotenv),
      ),
    )
  ) {
    event.effect = "ask";
    event.message ??= "This command references a private .env file.";
  } else if (commands.some(({ words }) => addsPackage(words))) {
    event.effect = "ask";
    event.message ??= "Review this package installation before it runs.";
  }
}
