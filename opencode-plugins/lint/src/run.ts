import { spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { spawn } from "cross-spawn";
import type { LinterCommand } from "./detect.ts";

const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_DIAGNOSTIC_CHARS = 4000;

export interface ExecResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly unavailable: boolean;
  readonly aborted?: boolean;
  readonly detail?: string;
}

export type Exec = (
  linter: LinterCommand,
  timeoutMs: number,
  signal?: AbortSignal,
) => Promise<ExecResult>;

export interface LintReport {
  readonly failures: readonly string[];
  readonly warnings: readonly string[];
}

function killProcessTree(child: ChildProcess) {
  const pid = child.pid;

  if (pid === undefined) return;

  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });

    try {
      child.kill("SIGKILL");
    } catch {
      // The process already exited.
    }

    return;
  }

  try {
    process.kill(-pid, "SIGKILL");

    return;
  } catch {
    // Fall back to the direct child if the process group is already gone.
  }

  try {
    child.kill("SIGKILL");
  } catch {
    // The process already exited.
  }
}

export function execLinter(
  linter: LinterCommand,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<ExecResult> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({
        code: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        unavailable: false,
        aborted: true,
      });

      return;
    }

    let child: ChildProcess;

    try {
      child = spawn(linter.command, [...linter.args], {
        cwd: linter.cwd,
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);

      resolve({
        code: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        unavailable: true,
        detail,
      });

      return;
    }

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let outputBytes = 0;
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let overflow = false;
    let spawnError: null | { readonly code?: string; readonly message: string } = null;
    let timer: NodeJS.Timeout | undefined;

    const stop = () => killProcessTree(child);

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };

    const finish = (result: ExecResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const collected = () => ({
      stdout: Buffer.concat(stdoutChunks).toString("utf8"),
      stderr: Buffer.concat(stderrChunks).toString("utf8"),
    });

    const forceStop = () => {
      stop();
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.unref();
    };

    const onAbort = () => {
      aborted = true;
      forceStop();
      finish({
        code: null,
        ...collected(),
        timedOut: false,
        unavailable: false,
        aborted: true,
      });
    };

    const collect = (chunks: Buffer[], chunk: Buffer) => {
      outputBytes += chunk.length;

      if (outputBytes > MAX_OUTPUT_BYTES) {
        overflow = true;
        forceStop();
        finish({
          code: null,
          ...collected(),
          timedOut: false,
          unavailable: true,
          detail: `output exceeded ${MAX_OUTPUT_BYTES} bytes`,
        });

        return;
      }

      chunks.push(chunk);
    };

    child.stdout?.on("data", (chunk: Buffer) => collect(stdoutChunks, chunk));
    child.stderr?.on("data", (chunk: Buffer) => collect(stderrChunks, chunk));

    child.once("error", (error: NodeJS.ErrnoException) => {
      spawnError = { code: error.code, message: error.message };
      finish({
        code: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        unavailable: true,
        detail: error.code ?? error.message,
      });
    });

    child.once("close", (code, exitSignal) => {
      if (settled || spawnError || overflow || aborted || timedOut) return;

      const { stdout, stderr } = collected();

      if (code === null) {
        finish({
          code: 1,
          stdout,
          stderr: stderr || `Terminated by signal ${exitSignal ?? "unknown"}`,
          timedOut: false,
          unavailable: false,
        });

        return;
      }

      finish({ code, stdout, stderr, timedOut: false, unavailable: false });
    });

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        forceStop();
        finish({
          code: null,
          ...collected(),
          timedOut: true,
          unavailable: false,
        });
      }, timeoutMs);
    }

    if (signal) {
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener("abort", onAbort, { once: true });
      }
    }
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

function unavailableDetail(linter: LinterCommand, result: ExecResult) {
  if (result.detail) return result.detail;

  const output = combineOutput(result);

  if (
    linter.id === "cargo-clippy" &&
    /no such command: [`'"]?clippy|component [`'"]?clippy[`'"]? is not available|['"]?cargo-clippy['"]? is not installed/iu.test(
      output,
    )
  ) {
    return "cargo clippy is not installed";
  }

  return null;
}

function unavailableWarning(linter: LinterCommand, command: string, result: ExecResult) {
  const detail = unavailableDetail(linter, result);

  if (!detail || detail === "ENOENT") {
    return `${linter.label} command not found (${command}); skipped`;
  }

  return `${linter.label} could not run (${command}): ${detail}; skipped`;
}

export async function runLinters(
  linters: readonly LinterCommand[],
  timeoutMs: number,
  exec: Exec = execLinter,
  signal?: AbortSignal,
): Promise<LintReport> {
  const failures: string[] = [];
  const warnings: string[] = [];

  for (const linter of linters) {
    if (signal?.aborted) break;
    const command = formatCommand(linter);
    let result: ExecResult;

    try {
      result = await exec(linter, timeoutMs, signal);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);

      warnings.push(`${linter.label} could not run (${command}): ${detail}; skipped`);
      continue;
    }

    if (result.aborted) break;

    if (result.unavailable) {
      warnings.push(unavailableWarning(linter, command, result));
      continue;
    }

    if (result.timedOut) {
      warnings.push(
        `${linter.label} timed out after ${Math.round(timeoutMs / 1000)}s (${command}); skipped`,
      );
      continue;
    }

    if (result.code === 0) continue;

    if (result.code === 126 || result.code === 127) {
      warnings.push(`${linter.label} command not found (${command}); skipped`);
      continue;
    }

    const detail = unavailableDetail(linter, result);

    if (detail) {
      warnings.push(`${linter.label} unavailable (${command}): ${detail}; skipped`);
      continue;
    }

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
