import path from "node:path";

const CORRECTION_PATTERNS = [
  /\bi already (?:said|told you)\b/i,
  /\byou (?:ignored|missed|used)\b/i,
  /\bwhy did you (?:ignore|miss|use|run|change|remove|skip|retry)\b/i,
  /\bwhy are you (?:still )?(?:ignoring|missing|using|running|changing|removing|skipping|retrying)\b/i,
  /\byou keep (?:ignoring|missing|using|running|changing|removing|skipping|retrying)\b/i,
  /(?:^|[.!?]\s+|(?:also|and|but|just|please)\s+)remember(?:\s+(?:how|that|to))?\b/i,
  /\b(?:can|could|would) you (?:please )?remember\b/i,
  /\b(?:do not|don't) (?:do|use|run|change|remove|skip|retry) .{0,60}\bagain\b/i,
  /\bnext time[,;:\s-]+(?:use|run|check|read|follow|keep|avoid|do not|don't)\b/i,
  /\bfrom now on[,;:\s-]+(?:use|run|check|read|follow|keep|avoid|do not|don't)\b/i,
  /\bstop (?:using|running|doing|retrying)\b/i,
  /\b(?:no|wrong|incorrect)[,;:\s-]+(?:use|run|this|that)\b/i,
  /\b(?:this|the) (?:repo|repository) (?:uses|requires|expects)\b/i,
  /\bnot .{1,60}\b(?:use|run|uses|requires)\b/i,
];

const REPO_SURFACE_PATTERN =
  /\b(?:repo(?:sitory)?|agents?\.md|claude\.md|(?:codex|copilot) instructions?|skill\.md|readme(?:\.md)?|package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|pyproject\.toml|cargo\.toml|go\.mod|manifest|config(?:uration)? file|setup instructions?|install(?:ation)? instructions?|workflow file|project convention|npm|pnpm|yarn|bun|gradle|maven|cargo|pytest|rspec)\b/i;

const USAGE_ERROR_PATTERN =
  /\b(?:unknown|unrecognized|invalid|unsupported|unexpected)\s+(?:option|argument|flag|command)|^\s*usage:|\bno such (?:script|command)\b|\bmissing required (?:argument|option)\b/im;

export function isRepositoryCorrection(prompt) {
  const text = prompt.slice(0, 8192);

  return (
    CORRECTION_PATTERNS.some((pattern) => pattern.test(text)) && REPO_SURFACE_PATTERN.test(text)
  );
}

export function isUsageError(text) {
  return USAGE_ERROR_PATTERN.test(text.slice(0, 8192));
}

const VALIDATION_WORD =
  /^(?:test|tests|check|lint|typecheck|build|validate|verify|vet|clippy)(?::[\w:-]+)?$/iu;

const VALIDATION_NAME =
  /(?:^|[-_.])(?:tests?|check|lint|typecheck|build|validate|verify)(?:[-_.]|$)/iu;

const VALIDATOR_TOOLS = new Set([
  "biome",
  "eslint",
  "jest",
  "mypy",
  "oxlint",
  "pyright",
  "pytest",
  "rspec",
  "ruff",
  "shellcheck",
  "tsc",
  "tsrs",
  "vitest",
]);

const SUBCOMMAND_RUNNERS = new Set([
  "bun",
  "cargo",
  "deno",
  "dotnet",
  "go",
  "just",
  "make",
  "mvn",
  "mvnw",
  "npm",
  "pnpm",
  "turbo",
  "yarn",
]);

const INTERPRETERS = new Set([
  "bash",
  "bun",
  "deno",
  "node",
  "python",
  "python3",
  "ruby",
  "sh",
  "zsh",
]);

const WRAPPERS = new Set(["bunx", "command", "env", "exec", "npx", "time", "uvx"]);

const ESCAPABLE = /[\s"'\\;&|$`()<>]/u;

/**
 * Split a command into words and segments the way a POSIX shell reads them: only unquoted,
 * unescaped `;`, `&&`, `||`, `|`, `&`, and newlines end a segment. A backslash escapes only shell
 * metacharacters so Windows paths keep their separators.
 */
function shellSegments(command) {
  const segments = [];
  let words = [];
  let word = "";
  let started = false;
  let quote = "";

  const endWord = () => {
    if (started) words.push(word);

    word = "";
    started = false;
  };

  const endSegment = (operator) => {
    endWord();
    segments.push({ words, operator });
    words = [];
  };

  for (let index = 0; index < command.length; index++) {
    const char = command[index] ?? "";
    const next = command[index + 1] ?? "";

    if (quote) {
      if (char === quote) quote = "";
      else if (quote === '"' && char === "\\" && /["\\$`]/u.test(next)) word += command[++index];
      else word += char;

      continue;
    }

    if (char === "\\" && next === "\n") index++;
    else if (char === "#" && !started) {
      // An unquoted word starting with # comments out the rest of the line.
      const newline = command.indexOf("\n", index);

      index = (newline === -1 ? command.length : newline) - 1;
    } else if (char === "\\" && ESCAPABLE.test(next)) {
      word += command[++index];
      started = true;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if ((char === "&" || char === "|") && next === char) {
      endSegment(char + next);
      index++;
    } else if (char === "&" && (/[<>]$/u.test(word) || next === ">")) {
      word += char;
      started = true;
    } else if (";|&\n".includes(char)) endSegment(char);
    else if (/\s/u.test(char)) endWord();
    else {
      word += char;
      started = true;
    }
  }

  endSegment("");

  return segments;
}

const DIRECTORY_CHANGES = /^(?:cd|chdir|pushd|popd|set-location|sl)$/iu;

function confined(candidate, base, root) {
  if (!candidate || candidate.includes("\0")) return null;

  const resolved = path.resolve(base, candidate);
  const relative = path.relative(root, resolved);

  return relative.startsWith("..") || path.isAbsolute(relative) ? null : resolved;
}

function pathCandidates(words) {
  return words.flatMap((word) => {
    const token = word.replace(/^["'`([{]+|["'`)\]},;:]+$/gu, "");

    return token.startsWith("./") ||
      token.startsWith("../") ||
      token.includes("/") ||
      /^[\w.-]+\.(?:json|ya?ml|toml|md|js|mjs|cjs|ts|tsx|py|rb|rs|go|java|sh)$/iu.test(token)
      ? [token]
      : [];
  });
}

/**
 * Returns the absolute target of the first validator in a command: the first repo-local path
 * that segment names, otherwise the directory it runs from. Returns null when no segment invokes
 * a validator (rather than merely mentioning a validation word), when the segment only names
 * paths outside `root`, or when a directory change cannot be followed. Only a `cd <dir>` or
 * `pushd <dir>` chained with `&&`, `;`, or a newline is followed, and it must stay inside `root`.
 */
export function validationTarget(command, base, root) {
  let directory = base;

  for (const { words, operator } of shellSegments(command)) {
    const [first = "", target, ...rest] = words;

    if (DIRECTORY_CHANGES.test(first)) {
      const followable =
        /^(?:cd|pushd)$/u.test(first) &&
        target !== undefined &&
        rest.length === 0 &&
        !/^[-~]|\$/u.test(target) &&
        ["&&", ";", "\n"].includes(operator);

      directory = followable ? confined(target, directory, root) : null;

      if (!directory) return null;

      continue;
    }

    const operands = validatorOperands(words);

    if (!operands) continue;

    const candidates = pathCandidates(operands);

    if (candidates.length === 0) return directory;

    for (const candidate of candidates) {
      const resolved = confined(candidate, directory, root);

      if (resolved) return resolved;
    }

    return null;
  }

  return null;
}

/**
 * The operands a segment passes to a validator, after its executable, subcommand, module, or
 * script; null when the segment merely mentions a validation word rather than invoking one.
 */
function validatorOperands(segment) {
  const words = segment.filter(Boolean);

  while (words.length > 0) {
    const [first = "", second = ""] = words;

    if (/^\w+=/u.test(first) || WRAPPERS.has(first)) words.shift();
    else if (
      (first === "uv" && second === "run") ||
      (/^(?:pnpm|yarn)$/u.test(first) && /^(?:exec|dlx)$/u.test(second))
    )
      words.splice(0, 2);
    else break;
  }

  const [executable = "", ...args] = words;
  const name = path.posix.basename(executable.replaceAll("\\", "/")).toLowerCase();

  if (VALIDATOR_TOOLS.has(name)) return args;

  if (SUBCOMMAND_RUNNERS.has(name) || name.startsWith("gradle")) {
    const subcommand = args.findIndex((arg) => !arg.startsWith("-") && arg !== "run");

    if (subcommand !== -1 && VALIDATION_WORD.test(args[subcommand] ?? ""))
      return args.slice(subcommand + 1);
  }

  if (INTERPRETERS.has(name)) {
    if (args.includes("--test")) return args;

    const flag = args.indexOf("-m");
    const module = args[flag + 1];

    if (flag !== -1 && module && /^(?:pytest|unittest|mypy|json\.tool)$/u.test(module))
      return args.slice(flag + 2);

    const script = args.findIndex((arg) => !arg.startsWith("-"));

    if (script !== -1 && !args.includes("-m") && !args.includes("-c") && !args.includes("-e"))
      return VALIDATION_NAME.test(path.posix.basename(args[script] ?? ""))
        ? args.slice(script + 1)
        : null;
  }

  return executable.includes("/") && VALIDATION_NAME.test(name) ? args : null;
}
