# @scaryrawr/opencode-lint

Runs a repository's linters at the end of an OpenCode agent turn. The plugin is
designed to be enabled once in your global OpenCode config: it inspects only the
session's own directory, silently skips projects with no recognized linter, and
never walks into parent repositories.

## Install

Use OpenCode V2 (tested on 2.7.0) with the V2 server plugin API.

From the ScaryPilot repository root:

```sh
bun install --frozen-lockfile
```

Add the package directory to `plugins` in your global
`~/.config/opencode/opencode.jsonc`. Global config applies to every project:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/scarypilot/opencode-plugins/lint"]
}
```

For an npm release, use `@scaryrawr/opencode-lint@0.2.1` in the same list once
that version is published. Removing the entry disables the plugin everywhere.
A project-local `opencode.json(c)` can also list it if you prefer per-project
enablement.

Repository linters run from the looked-up project directory, so their binaries
must be available on the OpenCode server's `PATH` (or in the project's
`node_modules/.bin` for standalone Oxlint and Biome). The package's runtime
dependencies are `@opencode/plugin`, `@sinclair/typebox`, and `cross-spawn`
(for Windows command shims).

## Detection

Only root files and directories under the session directory are considered.
Parent directories are never searched. Broad locations are skipped entirely: the
filesystem root, the user's home directory and its ancestors, sibling home
directories, and common system or temp roots such as `/etc`, `/usr`, `/var`,
and `/tmp`.

| Linter | Detection | Command |
| --- | --- | --- |
| Bun lint script | Root `package.json` with a non-empty `lint`, `lint:check`, `lint:ci`, or `check:lint` script | `bun run <script>` |
| Oxlint | No package lint script, and a root Oxlint config (`oxlint.config.*`, `.oxlintrc.json`, `.oxlintrc`, `oxlint.json`) or `oxlint` dependency | `oxlint .` (prefers `node_modules/.bin/oxlint`) |
| Biome | No package lint script, and a root `biome.json`/`biome.jsonc` or `biome`/`@biomejs/biome` dependency | `biome lint .` (prefers `node_modules/.bin/biome`) |
| Ruff | Python project (`pyproject.toml`, `uv.lock`, `requirements*.txt`, `setup.py`, `setup.cfg`, `Pipfile`, `Pipfile.lock`, `poetry.lock`, `tox.ini`, or `.py`/`.pyi` files) with Ruff config or dependency, or a Python project where Ruff tooling is available | `ruff check --no-fix .` (via `.venv/bin/ruff`, `ruff`, `uvx ruff`, or `uv tool run ruff`) |
| Go | Root `go.mod` | `golangci-lint run` with a `.golangci.*` or `golangci.*` config and binary on `PATH` or `bin/golangci-lint`; otherwise `go vet ./...` |
| Rust Clippy | Root `Cargo.toml` | `cargo clippy [--locked] --all-targets -- -D warnings` (`--locked` when `Cargo.lock` exists) |
| Blood lint | Root `package.blood` or `workspace.blood` | `blood lint` |
| clang-tidy | Root `.clang-tidy` or `compile_commands.json` (root or `build/`), plus C/C++ files | `clang-tidy --warnings-as-errors=* [-p <database-dir>] <files...>` |
| ShellCheck | Root `.shellcheckrc` plus `.sh`/`.bash`/`.ksh`/`.dash` files | `shellcheck <files...>` |

A package lint script takes precedence over standalone JavaScript linters so a
project that runs `oxlint .`, `biome lint .`, or `eslint .` (for example through
`bun run lint:ci`) does not lint twice. Standalone Oxlint and Biome use
project-local `node_modules/.bin/<tool>` entries when present and otherwise look
for the tool on `PATH`.

Ruff detection prefers a project's `.venv/bin/ruff`, then `ruff` on `PATH`, then
`uvx ruff`, then `uv tool run ruff`. Detection falls back to a bare `ruff`
command only when the project explicitly configures or declares Ruff; if no
tooling is available the runner logs a warning and skips it. Every Ruff command
passes `--no-fix` so `fix = true` configuration cannot rewrite files. `uvx` may
download and cache Ruff on first use, subject to the OpenCode server's network
and permission policy. Plain Python projects without Ruff declarations are only
linted when one of the Ruff commands is available. Ruff dependencies are
recognized in `pyproject.toml` and root `requirements*.txt` files.

For clang-tidy, files from a root or `build/compile_commands.json` are used when
present and valid, with the database directory passed to `-p` only in that
case. Entries outside the session directory and paths that do not exist are
ignored. Without a usable compile database, the plugin scans up to 200 C/C++
files (sources; headers only when no sources exist) within eight directory
levels, skipping common build, dependency, and cache directories. ShellCheck
discovery scans shell files with the same 200-file limit and exclusions.

Polyglot repositories run every matching linter. Malformed, empty, or
all-invalid `package.json` or `compile_commands.json` files are ignored without
disabling the other checks. Detection follows the session's location and
subpath, not just the directory present when the plugin loaded.

Script commands that exit with status 126/127 or report a missing tool (such as
an uninstalled Cargo clippy subcommand) are treated as unavailable tooling and
skipped with a warning instead of triggering a repair turn. Timeouts kill the
linter's whole process tree on POSIX; disposing or reloading the plugin cancels
in-flight lint runs.

## Behavior

- **End of turn:** the plugin listens to OpenCode's `experimental.idle` session
  hook for root sessions. Subagent sessions and idle events with background work
  still running are skipped so the parent turn owns the check.
- **No linter:** detection returning nothing is silent and does not inject a
  message or otherwise interrupt the agent.
- **Permissions:** each detected command is checked through the session's shell
  permission with `permission.assert` before execution. Denied commands are
  skipped with a warning and never run.
- **Failing lint:** the plugin injects a synthetic message with each failing
  command, exit code, and an output tail (up to 4,000 characters) asking the agent
  to fix the issues without disabling rules. Repeating the same failure during
  the same execution logs a warning instead of looping; a new agent turn tries
  again.
- **Fail open on infrastructure:** missing executables, timeouts, and runner
  errors are logged to stderr with `[scarypilot-lint]` and skipped rather than
  interrupting the agent.
- **Sandboxed workspaces:** host commands cannot inspect the active filesystem
  when OpenCode sets a workspace ID (for example experimental Machines mode), so
  the plugin does nothing there.

## Configuration

Options go in the `plugins` entry object, or set environment variables in the
OpenCode server process where noted.

| Option | Environment | Default | Meaning |
| --- | --- | --- | --- |
| `enabled` | `SCARYPILOT_LINT_DISABLE=1` | `true` | Set `false` or the environment variable to disable detection and hooks |
| `timeoutMs` | — | `120000` | Per-linter timeout in milliseconds; valid values are 1,000–600,000, otherwise the default is used |

```jsonc
{
  "plugins": [
    {
      "package": "/absolute/path/to/scarypilot/opencode-plugins/lint",
      "options": { "timeoutMs": 60000 }
    }
  ]
}
```

## Limitations

- Discovery is rooted at the session directory, not the enclosing Git
  repository. If you start OpenCode in a nested package without its own
  manifests, the plugin intentionally finds nothing.
- Blood detection requires `package.blood` or `workspace.blood`; standalone
  `.blood` scripts are not detected.
- ShellCheck runs only when `.shellcheckrc` is present at the root; it is not
  enabled for every repository containing a shell script.
- `golangci-lint` is used only when a `.golangci.*` or `golangci.*` config is
  present and its binary is available; otherwise Go modules use `go vet ./...`.
- The plugin runs read-only lint commands with fixed arguments. It does not pass
  `--fix`, does not inspect a package's `lint` script body, and does not
  auto-fix. If a project script rewrites files, or Cargo updates build artifacts
  under `target/` (and `Cargo.lock` when uncommitted), that is the tool's
  behavior. Formatters, typecheckers, and test runners are outside this plugin's
  scope.
- A compile database with entries that are all missing or outside the root falls
  back to the bounded source scan.

## Verification

Run the package tests offline with Node.js 22.18+ (this checkout uses Node 26):

```sh
cd opencode-plugins/lint
node --test test/*.test.mjs
bun check
```

The tests cover root-only detection, broad-location skipping, each linter
mapping, package-script precedence, Ruff resolution order (`venv`, `ruff`,
`uvx`, `uv`), Go fallback
from `golangci-lint` to `go vet`, Biome and ShellCheck detection, compile
database resolution, real subprocess exit codes, timeouts and pipe cleanup,
missing executables and Clippy components, permission filtering, plugin hook
behavior, repair deduplication, and disabling.

The opt-in host smoke test uses the real `opencode` CLI with an isolated global
config and temporary home:

```sh
node tools/live.mjs
```

It verifies global loading, a failing Bun lint and a failing Ruff lint repaired
across turns, and a project with no linter exiting silently.
