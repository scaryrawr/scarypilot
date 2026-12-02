---
name: quality-gate
description: Use when asked to keep checks green before finishing, explain or configure the quality-gate stop hook, add or change repository gate checks, or act on a blocked-stop message that names failing formatting, lint, typecheck, or test commands.
---

# Quality Gate Skill

The bundled stop hook runs the repository's checks against the agent's outstanding changes and blocks the stop until they pass. Use this skill to tune what the gate runs, or to finish work it has blocked.

## Read the verdict

A blocked stop lists each failing check with its command, exit code, and output tail. Work through them in the order given:

1. Reproduce with the exact command shown, from the repository root the message names.
2. Fix the cause rather than suppressing the check. Do not edit tool configuration, ignore comments, or `.quality-gate.json` to hide a real failure.
3. Rerun the same check until it exits clean, then stop.

Formatting failures are usually fixed by the repository's own formatter command; the gate only ever runs check modes.

An allowed stop is not always a green sweep. When the gate cannot judge the work it allows the stop and writes an explanation to stderr: invalid `.quality-gate.json`, a sweep that ran out of time, tools that were unavailable and therefore skipped, a deliberate opt-out, or red checks released by the block budget. Read those lines as unfinished work: reproduce the named command, fix it, and finish again rather than treating the quiet verdict as success.

## Configure checks

Add `.quality-gate.json` at the repository root:

```json
{
  "checks": [
    { "name": "format", "command": "bun fmt --check {files}", "families": ["js"] },
    { "name": "lint", "command": "bun run lint", "families": ["js"] },
    { "name": "test", "command": "bun run test" }
  ],
  "max_blocks": 3,
  "timeout_sec": 100
}
```

- `checks` replaces discovery entirely. Keep every command read-only or check-only; the gate never runs a fixer, and every `ruff check` invocation is given `--no-fix` so a repository's fix configuration cannot rewrite files mid-gate. Commands are split at shell boundaries (`&&`, `||`, `|`, `;`, newlines) with quoting respected, and a command with unbalanced quoting is rejected instead of run.
- `{files}` or `"scope": "files"` passes the changed paths for that check. Omit both to run repository-wide.
- `families` limits a check to `js`, `py`, `rs`, or `go` changes, so docs-only edits finish without waiting on tooling.
- `empty_output_passes: true` treats a zero exit plus non-empty output as a failure, for tools such as `gofmt -l`.
- `suffixes` narrows scoped arguments to file types, for example `["go"]` so a `go.mod` edit does not reach the Go formatter.
- `timeout_sec` bounds the whole sweep (1-100 seconds, default 60), and the hook allows the stop if checks cannot finish in time.

Without the file, the gate discovers checks from the repository's own tooling: `package.json` scripts, Bun or Prettier formatting, `uv`-based Python with ruff, black, mypy, pyright, and pytest, `cargo fmt`/`clippy`/`test`, and `gofmt`/`go vet`/`go test`. A discovered script is skipped unless every invocation of every body it would run - its own body, the scripts it forwards to, and its implicit `pre`/`post` hooks - is read-only, with each shell boundary recognised whether or not it is spaced and unbalanced quoting treated as unjudgeable, and a formatter that is not in its own check mode (`dprint fmt`, `prettier` without `--check`, `ruff check` without `--no-fix`, `cargo fmt` without `--check`, `gofmt` without `-l`) disqualifies it wherever it appears, quoted or written as `--flag=value`. A dprint wrapper is only translated when the script is a single dprint invocation.

## Limits

- Blocked stops are capped so a gate cannot trap a session: every new stop counts, after `max_blocks` the stop is allowed with the failures reported, and `QUALITY_GATE_DISABLE=1` bypasses the gate for one process.
- A green verdict is cached only when every check really ran and passed on fully fingerprinted content. Outside Git, before the first commit, when untracked content overruns the fingerprint budget, or whenever a tool was unavailable, nothing is cached and the next stop re-runs the sweep; a metadata change token still resets the block budget when the work changes.
- Renames are collected on both sides, so renaming a source file keeps its old family in scope and its checks still run.
- Duplicate deliveries of one stop collapse into one block report using the session, the stop identity (a turn id, otherwise the stop timestamp, read the same in epoch or date-string form), and the content fingerprint, measured from the first arrival and widened by the sweep that delivery already paid for, replayed from the recorded failures, so a duplicate queued behind a slow suite neither runs the checks twice nor costs a second attempt. An event naming neither turn id nor timestamp is never deduplicated, so successive stops always spend the budget, and edited content always starts a fresh budget.
- The gate needs a Git repository to scope work. Outside one it runs every discovered check repository-wide, which is slow; prefer installing it in repositories.
- Do not weaken a repository's documented validation commands to satisfy the gate; align the gate with them instead.
