/**
 * Parse `METRIC name=value` lines emitted by `.auto/measure.sh`.
 *
 * Names: word chars, dots, or µ. Values: finite numbers. Duplicates: last wins.
 * Insertion order is preserved per first occurrence.
 * Rejects prototype-pollution keys.
 */
const METRIC_LINE_REGEX = /^METRIC\s+([\w.µ]+)=(\S+)\s*$/gm;

const DENIED_METRIC_NAMES = new Set(["__proto__", "constructor", "prototype"]);

export function parseMetricLines(output: string): Map<string, number> {
  const metrics = new Map<string, number>();
  METRIC_LINE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = METRIC_LINE_REGEX.exec(output)) !== null) {
    const name = match[1];

    if (DENIED_METRIC_NAMES.has(name)) continue;
    const value = Number(match[2]);

    if (Number.isFinite(value)) metrics.set(name, value);
  }

  return metrics;
}

/**
 * Returns true when the command's primary effect is to invoke the current
 * `.auto/measure.sh` or legacy `autoresearch.sh` benchmark.
 *
 * Strips harmless prefixes (env var assignments, env/time/nice/nohup wrappers),
 * then verifies the remaining command starts with the benchmark (optionally
 * via bash/sh/source and an absolute or `./` path) AND that nothing after it
 * chains another command via `;`, `&&`, `||`, `|`, `&`, or backticks/`$(`.
 * Arguments to the benchmark itself are allowed.
 */
export function isAutoresearchShCommand(command: string): boolean {
  let cmd = command.trim();

  // Strip leading env assignments: FOO=bar BAZ="qux" ...
  cmd = cmd.replace(/^(?:\w+=\S*\s+)+/, "");

  // Strip wrappers env/time/nice/nohup with optional flags
  let prev: string;

  do {
    prev = cmd;
    cmd = cmd.replace(/^(?:env|time|nice|nohup)(?:\s+-\S+(?:\s+\d+)?)*\s+/, "");
  } while (cmd !== prev);

  // Only flags that keep the next word a script file: -c/-s/-i/--rcfile would change its meaning.
  const invocation =
    /^(?:source\s+|(?:bash|sh)\s+(?:(?:-[euxv]+|-[euxv]*o\s+(?:pipefail|errexit|nounset|xtrace|verbose))\s+)*)?/.exec(
      cmd,
    )?.[0] ?? "";

  const word = readShellWord(cmd, invocation.length);

  if (!word || !isBenchmarkPath(word.value)) return false;

  // Reject anything after the benchmark path that introduces a second command.
  // Allowed: positional args / flags / quoted strings.
  // Disallowed: ; && || | & ` $( etc.
  const rest = cmd.slice(word.end);

  return (rest === "" || /^\s/.test(rest)) && !/[;&|`]|\$\(/.test(rest);
}

const BENCHMARK_SCRIPTS = ["autoresearch.sh", ".auto/measure.sh", ".auto\\measure.sh"];

function isBenchmarkPath(value: string): boolean {
  return BENCHMARK_SCRIPTS.some(
    (script) => value === script || value.endsWith(`/${script}`) || value.endsWith(`\\${script}`),
  );
}

/**
 * Read one literal shell word starting at `start`, resolving quotes and
 * escapes. Returns null when the word contains unquoted expansions, globs, or operators, so
 * only paths that bash would pass through verbatim are accepted.
 */
function readShellWord(text: string, start: number): { value: string; end: number } | null {
  let value = "";
  let i = start;

  while (i < text.length && !/\s/.test(text[i])) {
    const ch = text[i];

    if (ch === "'") {
      const close = text.indexOf("'", i + 1);

      if (close === -1) return null;
      value += text.slice(i + 1, close);
      i = close + 1;
    } else if (ch === '"') {
      i++;

      for (;;) {
        if (i >= text.length) return null;
        const inner = text[i];

        if (inner === '"') break;

        if (inner === "$" || inner === "`") return null;

        if (inner === "\\" && '"\\$`'.includes(text[i + 1] ?? "")) {
          value += text[i + 1];
          i += 2;
        } else {
          value += inner;
          i++;
        }
      }

      i++;
    } else if (ch === "\\") {
      if (i + 1 >= text.length) return null;
      value += text[i + 1];
      i += 2;
    } else if (";&|<>()$`*?[{".includes(ch) || (i === start && "~#".includes(ch))) {
      // Operators, expansions, globs, braces, and word-initial tilde/comment change what bash runs.
      return null;
    } else {
      value += ch;
      i++;
    }
  }

  return value ? { value, end: i } : null;
}

/** Quote a shell argument only when it contains characters outside a safe set. */
export function shellQuoteArg(arg: string): string {
  return /^[\w./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`;
}
