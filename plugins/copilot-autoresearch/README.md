# copilot-autoresearch

A [Copilot CLI](https://github.com/github/copilot-cli) extension that recreates the
[pi-autoresearch](https://github.com/davebcn87/pi-autoresearch) workflow: an
autonomous experiment loop where the agent tries an idea, benchmarks it, keeps
what works, reverts what doesn't, and repeats — without stopping until you tell
it to.

> _Try an idea, measure it, keep what works, discard what doesn't, repeat forever._

## Prerequisites

The same plugin root also supplies the Codex `autoresearch` skills and a
[bundled Node experiment CLI](docs/cli.md). The CLI and native tools call one
maintained execution implementation. Native Copilot UI and automation remain
native-only. The Copilot plugin name remains `copilot-autoresearch`.

- A current [GitHub Copilot CLI](https://docs.github.com/copilot/how-tos/copilot-cli)
  release with plugin extension support.
- Git, Node.js 22 or later, and Bash available in the repository where experiments run.
  On Windows, install Git for Windows and put its Bash on `PATH`; experiments
  and `.sh` check scripts still run with Bash, not PowerShell or WSL.
  Windows requires Windows 10 / Windows Server 2016 version 1709 or later
  and x64 or ARM64 Node.js. The plugin includes matching offline Node-API 8
  addons with a static C++ runtime; no compiler, download, .NET, or separately
  installed VC++ runtime is needed. Selection follows Node's architecture,
  including x64 Node on Windows ARM64.
  Cancellation and timeouts use an owned Windows kernel job; Unix systems
  signal the Bash process group. Windows job membership is established
  atomically before the experiment can execute, so native descendants remain
  owned across Bash `exec`. Remaining Windows job members are stopped even
  when the root exits normally, without changing its recorded exit status.
  There is no waiting Bash supervisor, ancestry fallback, or PowerShell backend.
  `BASH_ENV` and other shell options reach the experiment Bash unchanged.
  If termination fails, output capture stops and unreturned logs are removed.
  Errors retain ownership/cleanup diagnostics rather than reporting successful
  cancellation. A Windows root PID is diagnostic, not an ancestry recovery
  handle; retain the error and restart the extension host if native cleanup
  remains unconfirmed. Unix signaling failures identify the process group
  requiring manual recovery.

Autoresearch executes benchmark commands and intentionally creates Git
commits or reverts experiment changes in the active repository. Use it only in
a repository whose changes you are prepared to let the agent modify.

## Install

```sh
copilot plugin marketplace add scaryrawr/scarypilot
copilot plugin install copilot-autoresearch@scarypilot
```

Restart Copilot or run `/clear` after installing or updating the plugin.
Approve the extension access prompt the first time it loads.

### Migrating from the standalone extension

Remove any legacy user extension at
`~/.copilot/extensions/copilot-autoresearch` before enabling this plugin, then
restart Copilot or run `/clear`. Loading both copies registers the same three
tool names; the second copy will be rejected by Copilot CLI.

## What it adds

**Tools**
| Tool | Description |
| --- | --- |
| `init_experiment` | One-time session config — name, primary metric, unit, direction. Writes a config header to `.auto/log.jsonl`. With automatic Git, refuses to start while changes outside session files are staged, because discard restores the index to `HEAD`. |
| `run_experiment` | Runs any shell command, times wall-clock duration, captures output, parses `METRIC name=value` lines, retains overflow output in a bounded temporary file until the next run, and runs `.auto/checks.sh` after a passing benchmark when present. |
| `log_experiment` | Records `keep` / `discard` / `crash` / `checks_failed`. On `keep`, auto-runs `git add -A && git commit`. On other statuses, auto-reverts code changes while preserving `.auto/**`. Computes a session confidence score after 3+ runs. |

**Skills**

| Skill | Description |
| --- | --- |
| `autoresearch-create` | Creates `.auto/prompt.md` and `.auto/measure.sh`, establishes the baseline, and starts the loop. |
| `autoresearch-finalize` | Groups kept experiments into clean, independently reviewable branches and verifies their combined tree. |

**Slash command**

```
/autoresearch <text>     enter autoresearch mode and start (or resume) the loop
/autoresearch off        leave autoresearch mode
/autoresearch finalize   stop the loop and load the autoresearch-finalize skill
/autoresearch help       show usage (also --help, -h)
/autoresearch clear      delete current and legacy session logs and turn the mode off
/autoresearch export     open a local live dashboard in your browser
/autoresearch status     print a rehydration summary of current session state
```

`finalize` requires at least one logged experiment. It turns the mode off,
cancels auto-resume, and aborts the active turn before asking the agent to invoke
the finalization skill in the configured working directory. If aborting fails,
the skill is not sent; the warning explains why. The skill presents proposed
branches for approval before creating them.
Benchmark and checks processes receive the SDK cancellation signal when their
turn is aborted, and aborted runs clear persisted per-run gates rather than
publishing late run/checks state. Help remains available even when the configured
working directory is invalid.

**Auto-resume**

When in autoresearch mode and the agent goes idle after logging at least one
new experiment, the extension waits 800 ms then sends a follow-up
`Run the next iteration now…` prompt with a deterministic rehydration summary
attached. It matches upstream's 200-turn safety ceiling and stops after more
than 20 consecutive discards or crashes. On CLI resume, persisted mode is
restored before the extension joins and existing runs become the scheduler
baseline instead of being mistaken for newly logged work.

**Live run status**

While a benchmark is running, the extension shows a transient status message
with elapsed time and the latest non-empty output line. Completed experiment
summaries remain in the session timeline.

**Live browser dashboard**

`/autoresearch export` starts a loopback-only HTTP server, opens the dashboard
in the default browser, and refreshes it through server-sent events as results
are logged. The dashboard includes summary cards, a metric trend, confidence,
and the complete run table.
The server stops when autoresearch is turned off, cleared, or the session ends.

## Project files

New sessions use the same `.auto/` layout as pi-autoresearch. Legacy-only flat
`autoresearch.*` sessions remain readable; once a current `.auto/` session
artifact is introduced, the current layout consistently takes precedence.

| File | Purpose |
| --- | --- |
| `.auto/log.jsonl` | Append-only run log. The source of truth across restarts. |
| `.auto/prompt.md` | Living session document — objective, metrics, files in scope, what's been tried. |
| `.auto/measure.sh` | Optional benchmark script. When present, `run_experiment` rejects commands that don't invoke it. |
| `.auto/checks.sh` | Optional correctness gate (tests, types, lint). Runs after every passing benchmark. |
| `.auto/ideas.md` | Optional ideas backlog for promising deferred optimizations. |
| `.auto/config.json` | Optional workspace-contained `workingDir` and `maxIterations` configuration. |
| `.auto/runtime/<session-id>.json` | Internal per-session sidecar preserving the run/checks boundary and explicit mode state without leaking activation across sessions. |
| `.auto/cli.json` | Durable CLI activation, explicit Git policy, run/check gates, and pending receipt. Not a host session. |
| `.auto/cli.lock` | Exclusive cross-process CLI writer lock. |

## Confidence scoring

After 3+ experiments, the extension computes
`|best_improvement_over_baseline| / MAD(metric_values)`. ≥2.0× is likely real,
1.0–2.0× is above noise but marginal, <1.0× is within noise — re-run to
confirm before keeping. Advisory only; never auto-discards.

## Revisiting discards

After each logged experiment, `log_experiment` reminds the agent to consider
whether the latest result invalidates a previous discard's rollback reason.
When retrying a discarded idea because an assumption changed, the agent sets
`asi.revisits_run` to the earlier run number; the tool result and the live
dashboard then show a `↻ Revisiting #N` badge. Verification reruns to resolve
measurement noise are a separate case and don't set this field.

## Differences vs pi-autoresearch

Parity is tracked against pi-autoresearch 1.9.0. The `.auto/` contract,
experiment lifecycle, benchmark and checks gates, iteration limits,
failure guard, finalization workflow, and live browser reporting are preserved
where Copilot exposes an equivalent extension API.

The Copilot CLI extension surface is narrower than pi's, so a few things are
adapted:

- **No repository-provided iteration hooks.** Executable `.auto/hooks/*.sh`
  files are not loaded or run because a checked-out branch must not gain code
  execution merely by activating autoresearch.
- **No persistent status widget / dashboard expand-collapse / fullscreen
  overlay.** A transient status message updates while an experiment runs;
  `/autoresearch status` prints the full rehydration summary on demand.
- **No fullscreen terminal overlay.** `/autoresearch export` instead opens the
  same experiment data as a live local browser dashboard.
- **No compaction summary injection.** Copilot CLI does not expose a
  `session_before_compact` hook to extensions, so the deterministic rehydration
  summary is included in every auto-resume prompt instead.
- **No configurable keyboard shortcuts.** Copilot CLI extensions can't bind
  keys. Upstream 1.7.0 also makes Pi shortcuts opt-in; use the Copilot slash
  command subcommands instead.
- **No subcommand autocomplete.** Copilot's command API exposes a command name,
  description, and handler, but no argument-completion provider.
- **Tools cannot be removed dynamically from Copilot's model schema.** They
  remain discoverable while mode is off, but reject execution until
  `/autoresearch <goal>` activates the loop.

## Credits

This extension is a port of [pi-autoresearch](https://github.com/davebcn87/pi-autoresearch)
by [@davebcn87](https://github.com/davebcn87) — all credit for the original
autoresearch concept, workflow design, and file format goes to that project.
This is simply a Copilot CLI adaptation of the same idea.

## Develop and test

The bounded, test-only Windows Node-API ownership proof has its own
[builder/native-architecture CI contract](extensions/copilot-autoresearch/native/README.md).
It does not replace the runner or make the existing Windows cancellation gate
green; native x64 and ARM64 evidence is required before integration.

For the native Windows cancellation ownership census, run
`npm test -- tests/windows-process-census.test.ts` from the extension package.
The six live cases cover abort/timeout on both runners plus the benchmark and
checks script launch shapes. They report `OWNED_PROCESS_CENSUS` JSON for only the fixture's
known Bash root, marker parent, and ready grandchild, before and after
cancellation. These test-only probes require PowerShell 7 (`pwsh.exe`), matching
the Windows CI shell, rather than cold-starting legacy Windows PowerShell inside
the timed fixture. They use exact-PID CIM filters and return only native PID,
parent PID, and process name; probe stdout/stderr are capped at 4096 characters
each. Probe evidence includes stderr phase markers and time to first stderr so
shell startup can be distinguished from query execution without changing the
10-second deadline. A gated marker keeps the actors observable until both snapshots
are complete. Existing cancellation assertions and implementation are unchanged;
the census cases also fail if a surviving descendant writes the released marker.
Non-Windows hosts validate probe scope and capture bounds, but do not infer
Windows ancestry or execute the live census.

```bash
cd extensions/copilot-autoresearch
npm install
npm run build
npm run typecheck
npm run test
bash ../../skills/autoresearch-finalize/tests/finalize-smoke.sh
```

Copilot CLI injects its bundled `@github/copilot-sdk` when it loads the
extension. The package dependency pins the SDK version used for local
development and tests. The committed `dist/` bundle includes other runtime
dependencies; plugin users do not need to run `npm install` or build. Build in
a source checkout after changes and commit the bundle and manifest.

`npm run build` also bundles `dist/cli.mjs` and its shared chunks, then writes
the repository-compatible bundle manifest locally. The package can build
without the rest of the marketplace checkout. `npm test` includes installed-copy
CLI cases that copy only the launcher and `dist/` into a path with spaces.
Build before running those tests after source changes.

## Resources

- [Copilot CLI plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference)
- [pi-autoresearch website](https://davebcn87.github.io/pi-autoresearch/)
- [Source migration record](./NOTICE.md)
- [pi-autoresearch MIT license](./LICENSE.pi-autoresearch)

This plugin was migrated from
[`scaryrawr/copilot-autoresearch`](https://github.com/scaryrawr/copilot-autoresearch)
at the revision recorded in `NOTICE.md`.
