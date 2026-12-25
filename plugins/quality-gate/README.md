# Quality Gate Plugin

Quality Gate stops agents from finishing on red checks. Its stop hook runs the repository's own formatting, lint, typecheck, and test commands against the changes the agent still has outstanding, and blocks the stop with the failing commands and their output until the work is clean.

The gate is read-only by design: it runs check modes (`--check`, `lint`, `typecheck`, `pytest`, `cargo fmt --check`, `gofmt -l`) and never invokes a fixer, so it cannot rewrite files behind the agent's back. Anything it cannot prove read-only is skipped rather than run.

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

Both publications share this root, its skill, and the portable gate in `hooks/checks.mjs`. Only the hook wire format differs: Copilot loads `hooks/copilot.json` (`agentStop`) and Codex loads `hooks/codex.json` (`Stop`). Both invoke the same `hooks/gate.mjs` adapter.

Trust the hook definition where the client requires it (`/hooks` in Codex, hook review in Copilot). Installing the plugin does not authorize it to run commands on its own terms; review the definition first.

## How a stop is judged

1. Resolve the repository root from the event's working directory.
2. Collect changed and untracked paths with Git, with rename detection off so both sides of a rename stay in the list, and map them to tool families (`js`, `py`, `rs`, `go`). Nothing changed, or only files outside those families? The stop is allowed immediately.
3. Discover checks from the repository's tooling, or take them from `.quality-gate.json`.
4. Run each check once, scoped to the changed paths when the command supports it, under one shared timeout budget.
5. Cache a green verdict against the exact content fingerprint (HEAD, the tracked diff in binary form with rename detection off, and the actual content of every untracked path), so finishing twice without new edits does not re-run the suite. Whenever an input cannot be hashed - outside Git, before the first commit, when a read fails, or when untracked content overruns the 2 MiB byte budget - the fingerprint is dropped and nothing is cached, because file size and modification time are not a content hash. A dropped fingerprint still leaves a change token, built from path metadata, that moves when the work changes so a blocked budget resets on new edits; that token is never used to reuse or persist a green verdict.

Failures block the stop with a reason listing each check, its command, exit code, and output tail. Missing tools are reported as unavailable - status 127 on POSIX shells, `9009` or a "not recognized" message with status 1 on Windows - never counted as failures, and they block a green verdict from being cached, so installing a missing tool re-runs the sweep. A check runs as its own process-group leader, so a timeout stops the shell together with its children instead of leaving test workers running behind an allowed stop.

Failures block the stop, and every other outcome allows it while explaining itself on stderr: invalid configuration, a sweep that ran out of time, skipped tools, a deliberate opt-out, and red checks released by the block budget are all reported instead of being hidden behind an empty `{}` verdict. Every stop attempt counts toward `max_blocks`, and edited content starts a fresh budget.

The gate re-reads the size and modification time of the already-changed files after discovered checks finish. Discovery never selects checks that write files, so a change during the run means another writer is still editing, such as a background agent. That stop is allowed with the failures reported on stderr. It neither spends the block budget nor caches a verdict. Configured checks are not trusted the same way, because the change could be their own write: their failures block regardless unless `defer_on_concurrent_edits` is `true`.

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
| `checks[].command` | Shell command run from the repository root. Keep it check-only. `{files}` is replaced with the changed paths. Every `ruff check` invocation in the command gains `--no-fix`, so `[tool.ruff] fix = true` cannot rewrite files even in `ruff check src && ruff check tests` or `ruff check "src" | ruff check tests`, and a declared ruff command that asks for fixes is rejected. The command is split at shell boundaries with quoting respected, and a command whose quoting is unbalanced is rejected because nothing inside it can be judged. |
| `checks[].families` | Optional subset of `js`, `py`, `rs`, `go`; the check is skipped unless one of those families changed. |
| `checks[].scope` | `files` appends the changed paths when the command has no `{files}` placeholder; `repo` (default) runs repository-wide. A scoped command widens to `.` instead of running bare when there are no usable paths or more than 200.
| `checks[].suffixes` | Optional file extensions, without a leading dot, that narrow scoped arguments, for example `["go"]` for `gofmt -l`. |
| `checks[].empty_output_passes` | Fail on a zero exit with non-empty output, for tools such as `gofmt -l`. |
| `max_blocks` | Blocked stops allowed for one set of changes before the stop is permitted with failures reported. Defaults to 3. |
| `timeout_sec` | Total budget for one sweep, 1-100 seconds, default 60. The bundled host timeouts are 120 (Codex) and 130 (Copilot) seconds, so the configured budget always leaves room to return a verdict. |
| `defer_on_concurrent_edits` | Set `true` only when every configured check is read-only, so a changed file moving during the sweep is treated as another writer's edit and the stop is allowed without charging the budget. Defaults to `false`, which blocks configured failures even when the files moved. |
| `enabled` | Set `false` to leave the plugin installed and inactive. |

Discovery without configuration:

- JavaScript and TypeScript: check-only format scripts (`fmt:check`, `format:check`), a `fmt`/`format` script that already passes `--check`, or a dprint wrapper translated into a package-manager check run (`bun x dprint check .`, `npx --no-install dprint check .`) so a project-local install resolves. Only a script that is nothing but one dprint invocation is translated: a compound body (`dprint fmt . && npm run check`), a forwarded wrapper (`"fmt": "npm run fmt:all"`), or a bare `dprint` - which defaults to writing - is skipped rather than rewritten, and text assembled for inspection is never executed. With no format script at all, the gate falls back to Bun's formatter from `bunfig.toml` or Prettier as a dependency. Then `lint`/`lint:check`, `typecheck`/`type-check`, and `test`, falling back to `check` when nothing else is declared.

  A script is only eligible when every invocation of every body that would actually run is provably read-only: its own body, the bodies it forwards to (`npm run lint:fix` and shorthand such as `yarn lint:fix`), and its implicit `pre`/`post` lifecycle hooks. Each invocation is judged on its own, so `dprint fmt . && prettier --check .` borrows nothing from its safe half. Boundaries are read the way a shell reads them - `&&`, `||`, `|`, `;`, and newlines, spaced or not - so `black .&&black --check .` and `ruff check src | ruff check tests` cannot slip a rewriting half past the screen, and a body whose quoting is unbalanced is unknown rather than safe, so it is skipped. Writer arguments are read the way the tool sees them, including `eslint "--fix" .` and `--write=true`; `--fix`, `--fix-only`, `--write`, `--fix-types`, `--fix-errors`, `--unsafe`, and `-w` all disqualify a script. So does any formatter that is not in its check mode - `dprint fmt`, a bare `dprint`, `prettier` without `--check` or `--list-different`, `black` without `--check`, `cargo fmt` without `--check`, `bun fmt`/`deno fmt` without `--check`, `gofmt` without `-l`, or `ruff check` without `--no-fix`. TypeScript compilers (`tsc`, `tsgo`, `vue-tsc`, quoted or not, including Windows shims such as `tsc.cmd` and JS entry points run through `node`, such as `node node_modules/typescript/lib/tsc.js`) emit unless told not to, so they run only when `noEmit` is in effect - the last `--noEmit` flag on the command line, otherwise the tsconfig they read (following relative `extends`) - and neither `incremental` nor `composite` is on, since those write `.tsbuildinfo` even without emitting. Build mode (`-b`/`--build`), `--init`, trace or profile output, response files (`@args.txt`), and arguments built by shell substitution (`$TSC_FLAGS`, `${...}`, `$(...)`, backticks, `%VAR%`) are always skipped, source files named on the command line need an explicit `--noEmit` because they bypass the tsconfig, and a compiler after a `cd` or reading a config that cannot be resolved is skipped. Forwards that resolve to no known script, forwards aimed at another directory (`--prefix`, `-C`, `--cwd`, `--filter`), and cyclic chains are rejected as well. Package manager comes from the lockfile, and Rust or Go checks appear only when `Cargo.toml` or `go.mod` exists.
- Python: `uv run` when `uv.lock` or `[tool.uv]` is present, with `ruff format --check` and `ruff check --no-fix`, black, mypy or pyright, and pytest from `pyproject.toml` and test directories.
- Rust: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`.
- Go: `gofmt -l` on the changed `.go` files, `go vet ./...`, `go test ./...`.

To bypass the gate for one run, start the client with `QUALITY_GATE_DISABLE=1`. State lives in the plugin data directory (`PLUGIN_DATA`, otherwise `$CODEX_HOME/cache/scarypilot/quality-gate`) and stores content fingerprints, block counters, and the failures behind the last blocked delivery so a duplicate delivery can be answered without re-running the suite. It is written `0600` and holds no data for changes you have not made.

## Usage

Example prompts:

- "Install quality-gate in this repository and add a `.quality-gate.json` that matches the commands in AGENTS.md."
- "The quality gate blocked your stop; fix the listed checks and finish again."
- "Make the gate skip Python checks when only Markdown changes."

## Limitations

- Outside a Git repository the gate cannot scope changes or fingerprint content, so it runs every discovered check repository-wide on every stop and caches nothing.
- Each discovered family keeps its own commands, so mixed JavaScript and Python edits never pass `.py` files to Prettier. Scoped arguments skip deleted paths, so removing a file does not fail a formatter, and `go.mod` edits still trigger `go vet` and `go test` without reaching `gofmt`.
- File-scoped commands receive at most 200 changed paths. Beyond that, the gate widens to a repository scan, so `{files}` should degrade to a whole-repository run.
- Windows file quoting follows `cmd.exe` rules, and absent tools are recognised from `cmd.exe` and PowerShell output rather than only the POSIX 127 status. Prefer repository-wide commands on Windows.
- Gate diagnostics for fail-open verdicts go to stderr, which hosts show in their tool output rather than in the agent's context; a stop allowed on a timeout or a skipped tool is not a green sweep.
- Subagent stops are not gated. Copilot reports a stop for each subagent, and sibling agents may still be editing. The parent agent that owns their combined work is gated when it stops.

## Development

```bash
node --test plugins/quality-gate/hooks/gate.test.mjs
node --test tools/plugin-manifests.test.mjs
```

## Resources

- [Copilot CLI plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference)
- [Copilot CLI hooks](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference)
- [Codex hooks](https://learn.chatgpt.com/docs/hooks)
