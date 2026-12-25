import { createHash } from "node:crypto";
import path from "node:path";

const MAX_INSPECTED_TEXT = 8_192;

const CORRECTION_PATTERNS = [
  /\bi already (?:said|told you)\b/iu,
  /\byou (?:ignored|missed|used)\b/iu,
  /\bwhy did you (?:ignore|miss|use|run|change|remove|skip|retry)\b/iu,
  /\bwhy are you (?:still )?(?:ignoring|missing|using|running|changing|removing|skipping|retrying)\b/iu,
  /\byou keep (?:ignoring|missing|using|running|changing|removing|skipping|retrying)\b/iu,
  /(?:^|[.!?]\s+|(?:also|and|but|just|please)\s+)remember(?:\s+(?:how|that|to))?\b/iu,
  /\b(?:can|could|would) you (?:please )?remember\b/iu,
  /\b(?:do not|don't) (?:do|use|run|change|remove|skip|retry) .{0,60}\bagain\b/iu,
  /\bnext time[,;:\s-]+(?:use|run|check|read|follow|keep|avoid|do not|don't)\b/iu,
  /\bfrom now on[,;:\s-]+(?:use|run|check|read|follow|keep|avoid|do not|don't)\b/iu,
  /\bstop (?:using|running|doing|retrying)\b/iu,
  /\b(?:no|wrong|incorrect)[,;:\s-]+(?:use|run|this|that)\b/iu,
  /\b(?:this|the) (?:repo|repository) (?:uses|requires|expects)\b/iu,
  /\bnot .{1,60}\b(?:use|run|uses|requires)\b/iu,
] as const;

const REPO_SURFACE_PATTERN =
  /\b(?:repo(?:sitory)?|agents?\.md|claude\.md|copilot instructions?|skill\.md|readme(?:\.md)?|package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|pyproject\.toml|cargo\.toml|go\.mod|manifest|config(?:uration)? file|setup instructions?|install(?:ation)? instructions?|workflow file|project convention|npm|pnpm|yarn|bun|gradle|maven|cargo|pytest|rspec)\b/iu;

const USAGE_ERROR_PATTERN =
  /\b(?:unknown|unrecognized|invalid|unsupported|unexpected)\s+(?:option|argument|flag|command)|^\s*usage:|\bno such (?:script|command)\b|\bmissing required (?:argument|option)\b/imu;

interface FailedOperation {
  readonly commandDigest: string;
  readonly target: string;
  readonly usageError: boolean;
  readonly validationLike: boolean;
}

interface TurnState {
  reflectionIssued: boolean;
  evidence: Set<EvidenceKind>;
  failures: FailedOperation[];
}

type EvidenceKind = "repo-correction" | "recovered-command-mistake" | "repeated-failure-recovered";

interface CommandOperation {
  readonly command: string;
  readonly target: string;
  readonly validationLike: boolean;
}

/** In-memory detector for strong, repo-specific reflection evidence in one user turn. */
export class TurnMonitor {
  private turn: TurnState | undefined;

  /** Start monitoring a genuine user turn. */
  start(prompt: string): void {
    this.turn = {
      reflectionIssued: false,
      evidence: new Set(),
      failures: [],
    };

    if (isRepositoryCorrection(prompt)) this.turn.evidence.add("repo-correction");
  }

  /** Record a failed local shell operation without retaining its command or output. */
  recordFailure(command: string, error: string, workingDirectory: string): void {
    if (!this.turn) return;

    const operation = normalizeCommandOperation(command, workingDirectory);

    if (!operation) return;

    this.turn.failures.push({
      commandDigest: digest(operation.command),
      target: operation.target,
      usageError: USAGE_ERROR_PATTERN.test(error.slice(0, MAX_INSPECTED_TEXT)),
      validationLike: operation.validationLike,
    });
  }

  /** Correlate a changed successful command with failures against the same target. */
  recordSuccess(command: string, workingDirectory: string): void {
    if (!this.turn) return;

    const operation = normalizeCommandOperation(command, workingDirectory);

    if (!operation || !operation.validationLike) return;

    const commandDigest = digest(operation.command);

    const related = this.turn.failures.filter(
      (failure) => failure.target === operation.target && failure.commandDigest !== commandDigest,
    );

    if (related.some((failure) => failure.usageError && failure.validationLike)) {
      this.turn.evidence.add("recovered-command-mistake");
    } else if (related.filter((failure) => failure.validationLike).length >= 2) {
      this.turn.evidence.add("repeated-failure-recovered");
    }
  }

  /** Claim the turn's one reflection only when qualifying evidence exists. */
  claimReflection(): boolean {
    if (!this.turn || this.turn.reflectionIssued || this.turn.evidence.size === 0) {
      return false;
    }

    this.turn.reflectionIssued = true;

    return true;
  }

  /** Mark this turn handled after a manual reflection. */
  markReflectionIssued(): void {
    if (this.turn) this.turn.reflectionIssued = true;
  }

  /** Whether the current turn has already consumed its reflection opportunity. */
  get reflectionIssued(): boolean {
    return this.turn?.reflectionIssued ?? false;
  }

  /** Whether the current turn currently has qualifying adaptive evidence. */
  get hasEvidence(): boolean {
    return (this.turn?.evidence.size ?? 0) > 0;
  }
}

/** Detect an explicit correction that is also tied to a repository surface or workflow. */
export function isRepositoryCorrection(prompt: string): boolean {
  const inspected = prompt.slice(0, MAX_INSPECTED_TEXT);

  return (
    CORRECTION_PATTERNS.some((pattern) => pattern.test(inspected)) &&
    REPO_SURFACE_PATTERN.test(inspected)
  );
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeCommandOperation(
  command: string,
  workingDirectory: string,
): CommandOperation | undefined {
  const inspected = command.slice(0, MAX_INSPECTED_TEXT);

  if (!inspected.trim()) return undefined;

  const root = path.resolve(workingDirectory);
  const scope = commandScope(inspected, root);

  if (!scope || scope.candidates.some(({ candidate }) => isUrlLike(candidate))) return undefined;

  const operation = (target: string): CommandOperation => ({
    command: normalizeCommand(inspected),
    target: path.relative(root, target).split(path.sep).join("/") || ".",
    validationLike: scope.validationLike,
  });

  for (const { candidate, base } of scope.candidates) {
    const target = confined(candidate, base, root);

    if (target) return operation(target);
  }

  return scope.candidates.length > 0 ? undefined : operation(scope.directory);
}

function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/gu, " ");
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

interface ShellSegment {
  readonly words: string[];
  readonly operator: string;
}

const ESCAPABLE = /[\s"'\\;&|$`()<>]/u;

/**
 * Split a command into words and segments the way a POSIX shell reads them: only unquoted,
 * unescaped `;`, `&&`, `||`, `|`, `&`, and newlines end a segment. A backslash escapes only shell
 * metacharacters so Windows paths keep their separators.
 */
function shellSegments(command: string): ShellSegment[] {
  const segments: ShellSegment[] = [];
  let words: string[] = [];
  let word = "";
  let started = false;
  let quote = "";

  const endWord = (): void => {
    if (started) words.push(word);

    word = "";
    started = false;
  };

  const endSegment = (operator: string): void => {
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

interface PathCandidate {
  readonly candidate: string;
  readonly base: string;
}

interface CommandScope {
  readonly directory: string;
  readonly candidates: PathCandidate[];
  readonly validationLike: boolean;
}

/**
 * Find the first validator segment, the directory it runs from, and the paths it names, so a
 * path elsewhere in the command never becomes its target. Only a
 * `cd <dir>` or `pushd <dir>` chained with `&&`, `;`, or a newline is followed; any other
 * directory change makes the command's targets unknown.
 */
function commandScope(command: string, root: string): CommandScope | undefined {
  let directory = root;
  let validatorDirectory: string | undefined;
  const candidates: PathCandidate[] = [];
  const segments = shellSegments(command);

  if (segments.some(({ words }) => shellPathCandidates(words).some(isUrlLike))) return undefined;

  for (const { words, operator } of segments) {
    const [first = "", target, ...rest] = words;

    if (DIRECTORY_CHANGES.test(first)) {
      const followable =
        /^(?:cd|pushd)$/u.test(first) &&
        target !== undefined &&
        rest.length === 0 &&
        !/^[-~]|\$/u.test(target) &&
        ["&&", ";", "\n"].includes(operator);

      const next = followable ? confined(target, directory, root) : undefined;

      if (!next) return undefined;

      directory = next;
      continue;
    }

    const operands = validatorOperands(words);

    if (operands) {
      validatorDirectory = directory;

      for (const candidate of shellPathCandidates(operands))
        candidates.push({ candidate, base: directory });

      break;
    }
  }

  return {
    directory: validatorDirectory ?? directory,
    candidates,
    validationLike: validatorDirectory !== undefined,
  };
}

/**
 * The operands a segment passes to a validator, after its executable, subcommand, module, or
 * script; none when the segment merely mentions a validation word rather than invoking one.
 */
function validatorOperands(segment: readonly string[]): readonly string[] | undefined {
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
        : undefined;
  }

  return executable.includes("/") && VALIDATION_NAME.test(name) ? args : undefined;
}

function isUrlLike(candidate: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//iu.test(candidate);
}

function shellPathCandidates(words: readonly string[]): string[] {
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

function confined(candidate: string, base: string, root: string): string | undefined {
  if (!candidate || candidate.includes("\0") || isUrlLike(candidate)) return undefined;

  const resolved = path.resolve(base, candidate);
  const relative = path.relative(root, resolved);

  if (relative.startsWith("..") || path.isAbsolute(relative)) return undefined;

  return resolved;
}
