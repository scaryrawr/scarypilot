import { runShell } from "./spawn.ts";
import type { JsonlEntry } from "./jsonl.ts";

export interface CommitResult {
  committed: boolean;
  /** New short SHA if a commit was made, HEAD on a clean tree, otherwise null. */
  sha: string | null;
  /** First line of git output for display. */
  message: string;
  error: string | null;
  /** True when there was nothing to commit. */
  clean?: boolean;
}

/**
 * Stage all changes and commit with `<description>\n\nResult: <json>`.
 * If the working tree is clean, returns `committed: false` without error.
 */
export async function gitAutoCommit(
  workDir: string,
  description: string,
  resultData: JsonlEntry,
): Promise<CommitResult> {
  try {
    const add = await runShell("git add -A", { cwd: workDir, timeoutMs: 10_000 });

    if (add.exitCode !== 0) {
      return {
        committed: false,
        sha: null,
        message: "",
        error: `git add failed (exit ${add.exitCode}): ${add.combined.slice(0, 200)}`,
      };
    }

    const diff = await runShell("git diff --cached --quiet", {
      cwd: workDir,
      timeoutMs: 5_000,
    });

    if (diff.exitCode === 0) {
      const head = await resolveHead(workDir);

      return head
        ? { committed: false, sha: head, message: "nothing to commit", error: null, clean: true }
        : {
            committed: false,
            sha: null,
            message: "",
            error: "working tree is clean, but HEAD could not be resolved",
            clean: true,
          };
    }

    const commitMsg = `${description}\n\nResult: ${JSON.stringify(resultData)}`;

    const commit = await runShell(`git commit -m ${shellQuote(commitMsg)}`, {
      cwd: workDir,
      timeoutMs: 10_000,
    });

    if (commit.exitCode !== 0) {
      return {
        committed: false,
        sha: null,
        message: "",
        error: `git commit failed (exit ${commit.exitCode}): ${commit.combined.slice(0, 200)}`,
      };
    }

    const firstLine = commit.combined.split("\n")[0] ?? "";

    return { committed: true, sha: await resolveHead(workDir), message: firstLine, error: null };
  } catch (e) {
    return {
      committed: false,
      sha: null,
      message: "",
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

const SESSION_EXCLUDES =
  "':(exclude,glob)**/.auto' ':(exclude,glob)**/.auto/**' ':(exclude,glob)**/autoresearch.*' ':(exclude,glob)**/autoresearch.*/**'";

/**
 * Report staged changes outside session files. Discard restores the index to
 * HEAD, so automatic mode starts only from an index that matches HEAD.
 */
export async function gitStagedOutsideSession(
  workDir: string,
): Promise<{ staged: boolean; error: string | null }> {
  try {
    // Keep runs `git add -A` over the whole repository, so inspect the index from its root.
    const repoWide = SESSION_EXCLUDES.replaceAll(":(exclude,glob)", ":(top,exclude,glob)");

    const diff = await runShell(`git diff --cached --quiet -- ':(top)' ${repoWide}`, {
      cwd: workDir,
      timeoutMs: 5_000,
    });

    if (diff.exitCode === 0) return { staged: false, error: null };

    if (diff.exitCode === 1) return { staged: true, error: null };

    return {
      staged: false,
      error: `git diff failed (exit ${diff.exitCode}): ${diff.combined.slice(0, 200)}`,
    };
  } catch (e) {
    return { staged: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Revert experiment changes while preserving the current `.auto/` session
 * directory and legacy flat autoresearch files.
 */
export async function gitRevertNonAutoresearch(
  workDir: string,
): Promise<{ ok: boolean; error: string | null }> {
  try {
    const script = `
      set -e
      git restore --source=HEAD --staged --worktree -- . ${SESSION_EXCLUDES}
      git clean -fd -e '.auto' -e '**/.auto/**' -e 'autoresearch.*' -e '**/autoresearch.*/**' >/dev/null
    `;

    const result = await runShell(script, { cwd: workDir, timeoutMs: 10_000 });

    if (result.exitCode !== 0) {
      return {
        ok: false,
        error: `git revert failed (exit ${result.exitCode}): ${result.combined.slice(0, 200)}`,
      };
    }

    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function resolveHead(workDir: string): Promise<string | null> {
  try {
    const rev = await runShell("git rev-parse --verify --short=7 HEAD", {
      cwd: workDir,
      timeoutMs: 5_000,
    });

    const out = rev.stdout.trim();

    return rev.exitCode === 0 && out.length >= 7 ? out : null;
  } catch {
    return null;
  }
}

/** POSIX-shell single-quote a string. */
function shellQuote(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}
