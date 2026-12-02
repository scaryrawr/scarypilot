# Quality Gate Plugin

Quality Gate stops agents from finishing on red checks. Its stop hook runs the repository's own formatting, lint, typecheck, and test commands against the changes the agent still has outstanding, and blocks the stop with the failing commands and their output until the work is clean.

The gate is read-only by design: it runs check modes (`--check`, `lint`, `typecheck`, `pytest`, `cargo fmt --check`, `gofmt -l`) and never invokes a fixer, so it cannot rewrite files behind the agent's back.

## Prerequisites

- GitHub Copilot CLI or Codex with plugin and hook support.
- Node.js 22.18 or newer for the bundled hook helper.
- Git, so the gate can scope checks to the outstanding changes.
- The repository's own tooling on `PATH` (Bun, npm, uv, cargo, or Go, depending on what it declares).

## Installation

```bash
copilot plugin marketplace add scaryrawr/scarypilot
copilot plugin install quality-gate@scarypilot
```

For Codex:

```bash
codex plugin marketplace add scaryrawr/scarypilot
codex plugin add quality-gate@scarypilot
```

Both publications share this root, its skill, and the portable gate in `hooks/checks.mjs`. Only the hook wire format differs: Copilot loads `hooks/copilot.json` (`agentStop` plus the Claude-compatible `Stop` alias) and Codex loads `hooks/codex.json` (`Stop`). Both invoke the same `hooks/gate.mjs` adapter, and duplicate deliveries of one stop are collapsed inside a short window so a single failure is reported once.

Trust the hook definition where the client requires it (`/hooks` in Codex, hook review in Copilot). Installing the plugin does not authorize it to run commands on its own terms; review the definition first.

## How a stop is judged

1. Resolve the repository root from the event's working directory.
2. Collect changed and untracked paths with Git and map them to tool families (`js`, `py`, `rs`, `go`). Nothing changed, or only files outside those families? The stop is allowed immediately.
3. Discover checks from the repository's tooling, or take them from `.quality-gate.json`.
4. Run each check once, scoped to the changed paths when the command supports it, under one shared timeout budget.
5. Cache a green verdict against the exact content fingerprint (HEAD, tracked diff, and untracked content), so finishing twice without new edits does not re-run the suite.

Failures block the stop with a reason listing each check, its command, exit code, and output tail. Missing tools are reported as unavailable and never counted as failures, and checks that cannot finish in time allow the stop rather than trapping the session.

## Configuration

`.quality-gate.json` at the repository root controls the gate. `checks` replaces discovery:

```json
{
  "checks": [
    { "name": "format", "command": "bun fmt --check {files}", "families": ["js"] },
    { "name": "lint", "command": "bun run lint", "families": ["js"] },
    { "name": "typecheck", "command": "bun run typecheck", "families": ["js"] },
    { "name": "test", "command": "bun run test" }
  ],
  "max_blocks": 3,
  "timeout_sec": 100,
  "enabled": true
}
```

| Field | Meaning |
| --- | --- |
| `checks[].name` | Label used in the blocked-stop reason. |
| `checks[].command` | Shell command run from the repository root. Keep it check-only. `{files}` is replaced with the changed paths. |
| `checks[].families` | Optional subset of `js`, `py`, `rs`, `go`; the check is skipped unless one of those families changed. |
| `checks[].scope` | `files` appends the changed paths when the command has no `{files}` placeholder; `repo` (default) runs repository-wide. |
| `checks[].empty_output_passes` | Fail on a zero exit with non-empty output, for tools such as `gofmt -l`. |
| `max_blocks` | Blocked stops allowed for one set of changes before the stop is permitted with failures reported. Defaults to 3. |
| `timeout_sec` | Total budget for one sweep, 1-600. Defaults to 100 seconds; the hook timeout is slightly longer. |
| `enabled` | Set `false` to leave the plugin installed and inactive. |

Discovery without configuration:

- JavaScript and TypeScript: check-only format scripts (`fmt:check`, `format:check`), a `fmt`/`format` script that already passes `--check`, or a `dprint` wrapper run with `check`. A writer-only `fmt` script is skipped rather than executed; with no format script at all, the gate falls back to Bun's formatter from `bunfig.toml` or Prettier as a dependency. Then `lint` or `lint:check` (never a `--fix` variant), `typecheck`/`type-check`, and `test`, falling back to `check` when nothing else is declared. Package manager comes from the lockfile, and Rust or Go checks appear only when `Cargo.toml` or `go.mod` exists.
- Python: `uv run` when `uv.lock` or `[tool.uv]` is present, with ruff format and lint, black, mypy or pyright, and pytest from `pyproject.toml` and test directories.
- Rust: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`.
- Go: `gofmt -l` on the changed files, `go vet ./...`, `go test ./...`.

To bypass the gate for one run, start the client with `QUALITY_GATE_DISABLE=1`. State lives in the plugin data directory (`PLUGIN_DATA`, otherwise `$CODEX_HOME/cache/scarypilot/quality-gate`) and stores only content fingerprints and block counters, never command output.

## Usage

Example prompts:

- "Install quality-gate in this repository and add a `.quality-gate.json` that matches the commands in AGENTS.md."
- "The quality gate blocked your stop; fix the listed checks and finish again."
- "Make the gate skip Python checks when only Markdown changes."

## Limitations

- Outside a Git repository the gate cannot scope changes, so it runs every discovered check repository-wide.
- File-scoped commands receive at most 200 changed paths. Beyond that, the gate runs the command repository-wide instead, so `{files}` should degrade to a whole-repository scan.
- Windows file quoting follows `cmd.exe` rules. Prefer repository-wide commands on Windows.
- Subagent stops are not gated by default. Add a `SubagentStop` entry to `hooks/copilot.json` in a local copy if that is wanted; the adapter already accepts the event.

## Development

```bash
node --test plugins/quality-gate/hooks/gate.test.mjs
node --test tools/plugin-manifests.test.mjs
```

## Resources

- [Copilot CLI plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference)
- [Copilot CLI hooks](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference)
- [Codex hooks](https://learn.chatgpt.com/docs/hooks)
