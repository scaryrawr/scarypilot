import { execFile } from "node:child_process";
import type { LinterCommand } from "./detect.ts";

const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_DIAGNOSTIC_CHARS = 4000;

export interface ExecResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly unavailable: boolean;
}

export type Exec = (linter: LinterCommand, timeoutMs: number) => Promise<ExecResult>;

export interface LintReport {
  readonly failures: readonly string[];
  readonly warnings: readonly string[];
}

function text(value: string | Buffer | null | undefined) {
  if (value === null || value === undefined) return "";

  if (typeof value === "string") return value;

  return value.toString("utf8");
}

export function execLinter(linter: LinterCommand, timeoutMs: number): Promise<ExecResult> {
  return new Promise((resolve) => {
    execFile(
      linter.command,
      [...linter.args],
      {
        cwd: linter.cwd,
        encoding: "utf8",
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const out = text(stdout);
        const err = text(stderr);

        if (!error) {
          resolve({ code: 0, stdout: out, stderr: err, timedOut: false, unavailable: false });

          return;
        }

        const timedOut =
          error.killed === true ||
          error.code === "ETIMEDOUT" ||
          error.signal === "SIGKILL" ||
          error.signal === "SIGTERM";

        if (timedOut) {
          resolve({
            code: null,
            stdout: out,
            stderr: err,
            timedOut: true,
            unavailable: false,
          });

          return;
        }

        if (error.code === "ENOENT" || error.code === "EACCES") {
          resolve({
            code: null,
            stdout: out,
            stderr: err,
            timedOut: false,
            unavailable: true,
          });

          return;
        }

        resolve({
          code: typeof error.code === "number" ? error.code : 1,
          stdout: out,
          stderr: err || error.message,
          timedOut: false,
          unavailable: false,
        });
      },
    );
  });
}

function quote(value: string) {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/u.test(value)) return value;

  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function formatCommand(linter: Pick<LinterCommand, "command" | "args">) {
  return [linter.command, ...linter.args].map(quote).join(" ");
}

function combineOutput(result: ExecResult) {
  return [result.stdout.trim(), result.stderr.trim()].filter((part) => part.length > 0).join("\n");
}

function outputTail(output: string) {
  if (output.length <= MAX_DIAGNOSTIC_CHARS) return output;

  return `…\n${output.slice(output.length - MAX_DIAGNOSTIC_CHARS)}`;
}

function failureOf(linter: LinterCommand, result: ExecResult) {
  const command = formatCommand(linter);
  const output = outputTail(combineOutput(result));
  const header = `$ ${command} (exit ${result.code ?? 1})`;

  return output ? `${header}\n${output}` : header;
}

export async function runLinters(
  linters: readonly LinterCommand[],
  timeoutMs: number,
  exec: Exec = execLinter,
): Promise<LintReport> {
  const failures: string[] = [];
  const warnings: string[] = [];

  for (const linter of linters) {
    const command = formatCommand(linter);
    let result: ExecResult;

    try {
      result = await exec(linter, timeoutMs);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);

      warnings.push(`${linter.label} could not run (${command}): ${detail}; skipped`);
      continue;
    }

    if (result.unavailable) {
      warnings.push(`${linter.label} command not found (${command}); skipped`);
      continue;
    }

    if (result.timedOut) {
      warnings.push(
        `${linter.label} timed out after ${Math.round(timeoutMs / 1000)}s (${command}); skipped`,
      );
      continue;
    }

    if (result.code === 0) continue;
    failures.push(failureOf(linter, result));
  }

  return { failures, warnings };
}

export function formatLintFailure(failures: readonly string[]) {
  return (
    "Lint failed. Fix the issues caused by your changes, then finish again. " +
    "Do not disable lint rules or change unrelated code. " +
    "If a failure is pre-existing or tooling is unavailable, report the blocker explicitly; " +
    "do not claim lint passed.\n\n" +
    failures.join("\n\n")
  );
}
