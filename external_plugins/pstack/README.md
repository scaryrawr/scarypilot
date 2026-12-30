# pstack for Copilot and Codex

This is a shared Copilot and Codex adaptation of
[pstack](https://github.com/cursor/plugins/tree/main/pstack), Lauren Tan's
workflow toolkit for writing less, higher-quality code through deliberate
planning, delegation, review, and verification.

## What this plugin provides

- 61 Agent Skills, including `poteto-mode`, `poteto-help`, `ketchup`, `ketchup-video`,
  `in-your-own-words`, `sharpen`, `how`, `why`,
  `architect`, `arena`, `swarm`, `interrogate`, `correct`, `benchmark-checklist`,
  `tdd`, `deslop`, `unslop`, `reframe`, `no-prose`, `create-formal-verification-skill`,
  `maintain-formal-verification-skill`, `statechart`, and 24 pstack principles.
- The `poteto-agent` and `comment-sicko` custom agents for Copilot, with the
  same agent bodies available as prompt references on hosts without registration.
- Portable artifact and plan validation using deterministic contract rules and
  workspace-confined file reads.
- PR watching, decision-log, and worktree-audit helpers used by
  advanced playbooks.
- Short multi-phase plans, with legacy checklist validation retained for saved plans.
- Compatible upstream changes through pstack 0.15.51, with client-specific
  Cursor and Claude Code features intentionally excluded.
- User-level model configuration through `/setup-pstack`.

Start with [Use pstack for a focused task](./docs/guide/quick-start.md) for
copy/paste prompts, short follow-ups, and when extra agents are worth the cost.
The adapted [pstack guide](./docs/guide/README.md) walks through the workflow
from setup and code understanding through verification and long-running work.
Ask [`/poteto-help`](./skills/poteto-help/SKILL.md) when you need help choosing
a workflow. It answers the question without starting the suggested task.

## Prerequisites

- GitHub Copilot CLI or Codex with native plugin and Agent Skills support.
- Git and GitHub CLI for GitHub and PR workflows.
- Bun only for development tests of the PR watcher and orchestration sources.
- Node.js 22.18 or later for the bundled watcher, orchestration, statechart, decision-log,
  and validation helpers. Installed users need no npm dependencies. Confined artifact
  validation requires macOS or Linux and fails explicitly on other platforms.
- For `/statechart` only, Node.js 22.18 or later on macOS, Linux, or Windows.
  TLA+ models need Java 11 or later and `tla2tools.jar` configured through
  `JAVA` and `TLA2TOOLS`. Lean 4 proofs need an existing toolchain selected
  through `LEAN_SYSROOT` as described in the skill; PATH shims are not probed.
  Optional images use the separate
  Pele rendering reference and already available approved tools. The skill
  does not install missing tools or packages.
- GitHub CLI with the separately installed [`github/gh-stack`](https://github.com/github/gh-stack)
  extension for stacked-PR playbooks, using the public v0.2.1 JSON contract or
  a compatible release. Capability detection runs `gh stack --version`;
  pstack never installs the extension automatically.

The plugin has no native extension or SDK dependency. Core skills use the
current host's advertised tools; optional capabilities are not assumed.
Read [runtime actions](./docs/runtime-actions.md) for capability discovery,
worker identity, model defaults, scoped history, and permission boundaries.
Action descriptions are search keywords, not tool invocation syntax.
The [optional helper guide](./docs/optional-helpers.md) covers the retained
orchestration ledger, bundled current watcher and compiler, and legacy conversions.

On macOS, install Java for statechart with `brew install openjdk@21`. The
Homebrew Java path is `$(brew --prefix openjdk@21)/bin/java`; using that path
does not require system Java registration. Obtain `tla2tools.jar` from the
[official TLA+ releases](https://github.com/tlaplus/tlaplus/releases), with
approval, and set `TLA2TOOLS` to its absolute path. Homebrew's Toolbox cask is
the GUI, not a required CLI dependency. Do not substitute Node or Python
property-based tests for a TLC model-checking result.

## Installation

For Copilot:

```sh
copilot plugin marketplace add scaryrawr/scarypilot
copilot plugin install pstack@scarypilot
```

For Codex clients with Git marketplace support:

```sh
codex plugin marketplace add scaryrawr/scarypilot
codex plugin add pstack@scarypilot
```

Use the native plugin controls if your client does not expose these CLI commands.
The Copilot `plugin.json` and Codex `.codex-plugin/plugin.json` point to the same
`skills/` directory. Codex does not register Copilot's `.agent.md` files.
[`/setup-pstack`](./skills/setup-pstack/SKILL.md) documents each host's configuration
format. Writing a Copilot instruction file does not configure Codex.

## Usage

### Runtime verification compatibility

`/create-verification-skill` and `/maintain-verification-skill` remain available.
They now use [bundled canonical workflows](./docs/verification/README.md) from
the standalone `skills/verification-skill/` source. Installed Pstack users need
neither a separate skill installation nor a repository checkout. The standalone
interface is `/verification-skill create` or `/verification-skill maintain`.

Copilot publishes `4.0.0-copilot.4`; Codex publishes `0.15.51-codex.4` after the
repository lint cleanup. The verification extraction published
`4.0.0-copilot.3` and `0.15.51-codex.3`. The upstream provenance boundary remains
pstack `0.15.51`.

Developers edit the standalone canonical references, not the bundled copies.
`node build.mjs` synchronizes them before building; `node build.mjs --check`
checks both resource freshness and the existing code bundles. The dedicated
`node tools/verification-resources.mjs sync|check` command handles only these
resources, preserving one authored implementation and both legacy names.

Invoke a focused skill:

```text
/how explain how authentication flows through this repository
/architect design the boundary for this new cache
/interrogate stress-test this diff
/unslop tighten this PR description
/correct prevent the config mistakes agents keep repeating
/benchmark-checklist vet this speedup before it goes in the PR
/in-your-own-words play back the goal and problem before starting
/sharpen rewrite this diagnosis prompt deeper, not bigger
/reframe find the expert terms for this problem before we implement it
/no-prose audit agent instructions and replace enforceable prose with checks
/ketchup catch me up on what changed since my last message
/create-formal-verification-skill the job lease and retry logic
/maintain-formal-verification-skill
/statechart show what the user sees when an upload retries
```

Use the full workflow style:

```text
/poteto-mode implement this feature and prove it works
```

### Upstream refresh in `4.0.0-copilot.2`

The shared tree integrates upstream `0.15.37` through `0.15.51` at
[`aa9d1df`](https://github.com/cursor/plugins/commit/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb).
That refresh originally published `4.0.0-copilot.2` and `0.15.51-codex.2`;
the subsequent verification extraction is described above.
Neither publication requires a native SDK or extension.

New `/reframe` teaches expert terms, checks its sources, and rewrites a problem
description without implementing it. `/no-prose` replaces enforceable agent
instructions with checks and proposes blinded ablation for substantial surviving
prose. It retains operational, risk, and policy guardrails until executable
enforcement is verified, regardless of scores for their enclosing document or skill.
Model-backed evals require approved calls and spending in an externally
isolated environment; unrun behavior is `not_run`.

Statechart gains Lean 4 lemma-dependency and proof charts, native Windows process
supervision, CRLF parsing, clearer SANY diagnostics, and hierarchical-chart fixes.
Toolchains must already exist; the skill never installs them automatically.

**Breaking workflow changes.** Orchestrate is retired in favor of `/figure-it-out`.
Its optional ledger remains available without launching workers. `/architect`
sketches two shapes directly and routes large or contested designs to `/arena`.
`/how`, `/why`, and `/reflect` no longer use multi-stage reviewer pipelines.
New plans use a short checklist instead of the legacy fixed skeleton; saved
plan profiles and their optional validator remain supported. Setup drops the
retired role lines. Every poteto-mode worker kickoff points to `worker.md`.

Arena's judge must now use another known vendor, not merely another family.
Unavailable vendor identity means an explicit skip. Cursor-specific model IDs,
effort variants, native paths, and cloud execution assumptions are not imported.
Host-default models, scoped history, isolated writers, permission gates, and
fresh integration evidence remain local adaptations.

### Shared runtime adaptation in `3.1.0-copilot.1`

The Codex entrypoint has its own version, `0.15.36-codex.5`. Both hosts use the
newer Copilot-derived skill and helper tree for overlapping functionality.
The Codex-only orchestration ledger and legacy conversion commands remain
optional shared helpers. Watcher and compiler bundles are rebuilt from current
sources, not copied from the older port. Workflows describe actions and discover the current tool schema
before invocation. Independent review, explicit permissions, isolated writers,
scoped history, model-alias omission, and current-base evidence remain required.
Static checks validate packaging and prose contracts, not model behavior.

### Breaking upstream refresh in `3.0.0-copilot.1`

This refresh adopts compatible pstack `0.15.31`-`0.15.36` changes. It adds
[`/ketchup-video`](./skills/ketchup-video/SKILL.md), a short subtitled slide
catch-up from existing evidence, with every waiting call still listed as text.
Rendering uses approved scratch storage and existing tools, not screen capture
or automatic uploads.

Statechart now uses a compiler-style CLI:

```sh
node "<statechart-skill>/scripts/statechart.mjs" "/scratch/Flow.tla" \
  --config "/scratch/Flow.cfg" --view "/scratch/view.mjs" --out "/scratch/flow-chart"
```

Resolve the installed skill's absolute path and use approved scratch paths.
Review view modules before executing them. Outputs are `report.md`, `chart.mmd`
when within the chart budget or bugs exist, and TLC output files. The report
gives shortest bug paths; models above 500 states show bug paths only. The
destination must be new or empty, and is never replaced with a generated-file
inventory. The old `from-spec`, `from-chart`, `--against`, `--fixed`, and `--png`
interfaces, chart-to-spec generation, and `summary.json` were removed from the
default compiler interface. Optional legacy conversion commands are now retained
under `scripts/legacy/`, as described in the helper guide.

The `3.0.0` refresh removed the `orch` CLI. The shared adaptation restores the
Codex ledger as optional bookkeeping without changing Orchestrate's host-action
contract. Existing ledgers remain untouched until explicitly selected and
reconciled. A stored claim is not current verification evidence.
Autopilot-stack means Autopilot-full without merging; independent PRs no longer
become an artificial linear chain, and each PR owner is its only branch writer.
Base movement still requires fresh integration evidence.

Interrogate now keeps only findings proven by a run and a lead rerun. Arena's
cross-judge must come from a known different model family; when Auto hides
the parent family or no eligible configured model can run, the coordinator
chooses alone and reports that gap. Reflection copies installed skills to an
approved writable location instead of editing the plugin cache.

### Earlier refresh in `2.2.0-copilot.1`

[`/statechart`](./skills/statechart/SKILL.md) turns a TLA+ model into Mermaid
charts with numbered bug paths. It can also turn an agreed chart into a TLA+
skeleton or compare a code model with an unchanged spec. Model findings need
real-code replay before they count as product bugs. Work stays in approved
scratch storage, and missing Java, TLC, or rendering tools are reported rather
than installed automatically.

The [focused-task guide](./docs/guide/quick-start.md) covers a smaller set of
entry points and follow-up phrases without requiring the full workflow catalog.

### Earlier refresh in `2.1.0-copilot.1`

The refresh adds formal-verification creation and maintenance skills.
[`/create-formal-verification-skill`](./skills/create-formal-verification-skill/SKILL.md)
chooses one costly, hard-to-test property, verifies it with suitable tooling,
and generates `verify-<area>/SKILL.md` under the current host's confirmed
project-skills directory for repeatable checks.
[`/maintain-formal-verification-skill`](./skills/maintain-formal-verification-skill/SKILL.md)
keeps those checks aligned with changed code and separates verification drift
from product bugs. Bounds, assumptions, mutation checks, and sync commits make
the result reviewable; a bounded model pass is not proof of the whole system.
Setup offers formal verification once when none exists, but does not start it
without acceptance.

`/sharpen` now returns a rewritten prompt instead of doing the underlying task.
It names the expert approach, raw material, methods, and outside check while
leaving your choices open. Send the rewrite when you want the work to start.
`/ketchup` lists every item waiting on you, with its recommendation, evidence,
and risk. It stays read-only and never drops items to meet a total word count.

### Migration from the native extension

`2.0.0-copilot.1` removes the Copilot-only extension, its seven tools, the
`/pstack` command, automatic handoff injection on resume, and the journaled
swarm workflow. This is an intentional breaking change, not a transparent
replacement of those services.

Skills, custom agents, contract schemas and useful scripts remain. Existing
receipts, handoffs and orchestration state are not deleted or rewritten.
Read a supplied handoff or scoped session history explicitly during pickup.
The pause playbook writes its existing Markdown resume note. That release used
approved host/project artifacts rather than the removed Bun ledger CLI.
The current release also offers the preserved optional Node ledger described
above; neither approach recreates the removed native services.

Swarms use supported independent workers. Read-only instructions and before/after evidence do not
provide tool-level write prevention, journaled replay or pinned inputs. If a task
requires those guarantees and the current host cannot enforce them, report it
blocked. Writing workers still require isolated workspaces.

The `1.0.0-copilot.1` release changes the stack dependency and capability key to
`ghStack`. It no longer supports the previous stack backend. The reviewed
upstream content version remains recorded separately in `upstream-sync.json`.

The `1.1.0-copilot.1` release added `ketchup`, `in-your-own-words`, and `sharpen`, and refreshed
portable upstream content through `0.15.25`. Ketchup is a read-only catch-up,
using existing evidence and supported host visuals rather than launching apps.
Autopilot audits use it for meaningful updates and stay quiet when nothing
changed. The receiving chat runs poteto-mode; its custom agent is a delegate
that reads the parent's absolute skill path.

The PR watcher now reads all GitHub review-thread pages and treats the named
Code Review Gate's `ACTION_REQUIRED` state as a review gate, while ordinary
action-required checks remain failures. When GitHub blocks merging solely on
that owner-approval gate, the watcher reports an explicit approval blocker,
not failing CI or merge readiness. Genuine failures and rollup errors still
block CI. Legacy POSIX worktree auditing accepts
`--base <local-ref>` or detects the locally recorded default branch without
fetching. Inspection still never grants deletion permission.

The watcher distinguishes fork heads from same-named local branches during
stack discovery, and polling sleeps cannot exceed the configured deadline.
The shared plan validator recognizes matching multi-backtick inline code
without hiding punctuation in adjacent prose.

Stack adoption and publication require the user's relevant scope and approval.
Supported host PR-creation tools remain authoritative; `gh stack submit` is not
a bypass. Shipping is a separate approved operation over a contiguous verified
prefix through an explicit ceiling, not merge-when-ready. Released gh-stack
resolves numeric merge targets as stack numbers before PR numbers, so target
resolution must be proven before any merge. See the
[Shipping playbook](./skills/poteto-mode/playbooks/shipping.md).

### Validate a workspace artifact

Invoke [`/pstack-schema-validate`](./skills/pstack-schema-validate/SKILL.md), or
run its CLI from the approved workspace. Resolve the script from the installed
skill's absolute directory; do not change the working directory to the plugin.

```sh
node "<schema-skill>/scripts/validate.mjs" receipt receipt.json
node "<schema-skill>/scripts/validate.mjs" plan plan.md basic
```

Kinds are `snapshot`, `receipt`, `handoff`, and `plan`. Plans accept `basic` or
`verified-stack`, defaulting to `verified-stack`. The CLI reports all contract
findings and exits `0` for valid input, `1` for contract violations, and `2` for
invocation, access or parse errors. JSON contracts remain in
[`contracts/`](./contracts/). A valid contract is not proof that evidence is true,
fresh, or authorized.

The validator reads only the selected file inside its current workspace.
It rejects outside paths, traversal and symlink escapes; it does not follow
evidence paths or execute artifact contents. Confined reads require macOS or Linux.
macOS rejects symlinks throughout the canonical open path with `O_NOFOLLOW_ANY`.
Linux opens each path component through a pinned directory descriptor in
`/proc/self/fd`, with `O_NOFOLLOW`. A replaced ancestor symlink cannot redirect
the read. Other platforms raise an explicit unsupported-platform error.
There is no unconstrained fallback. The workspace root is the CLI's working
directory, so the caller must retain the approved root; the reader does not
sandbox the caller's other shell commands.

The standalone [`check-plan.mjs`](./skills/poteto-mode/scripts/check-plan.mjs)
keeps its existing human-readable checklist diagnostics. Both entrypoints share
the same pure plan rules for [saved legacy plans](./docs/legacy-plan-template.md).
New plans use the shorter Multi-phase plan playbook instead of that skeleton.

Configure worker models for the current host:

```text
/setup-pstack
```

The [setup skill](./skills/setup-pstack/SKILL.md) documents the distinct native
configuration locations and preserves unrelated instructions. Without a loaded
role mapping, pstack omits explicit model selection and uses the host's default.

## Copilot adaptation

The manifest omits the canonical Agent Plugins `$schema` selector so Copilot
uses its legacy manifest format with the existing root `agents` and `skills`
fields. It does not register an `extensions` directory.
See the [CLI plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference#legacy-manifest-fields).

The upstream skills use the Agent Skills format, but their orchestration layer
assumes Cursor-specific model IDs, cloud-agent parameters, transcript paths,
commands, and companion plugins. The shared adaptation replaces those
assumptions with [runtime action descriptions](./docs/runtime-actions.md),
supported-schema discovery, scoped history, and confirmed native skill paths.

Host-controlled surfaces such as independent workers, dynamic workflows, session history,
browser automation, MCP tools, and App sidebar state remain conditional until
the host proves they are available.
The swarm skill uses supported independent workers and accepts evidence explicitly.
Artifact validation retains the shared
[`artifact-rules.mjs`](./skills/pstack-schema-validate/scripts/artifact-rules.mjs)
and plan rules without a native adapter. Orch, watch-pr, setup and recall keep
their existing portable interfaces.

Autopilot playbooks now use an hourly audit through an available, approved
host scheduling mechanism. They do not assume Cursor's `/loop` or a wake-up
after a session closes. The shared verified-stack plan validator accepts the
hourly cadence and existing 30-minute plans, so saved plans remain valid.
Cadence must appear on the audit-tick or status-message line in plan prose;
an unrelated hourly task or fenced example cannot satisfy it.
Backtick and tilde fences accept up to three leading spaces and stay in code
until a closing fence of the same type with at least the opening length.
Swarm worker dispatches and evidence retries share one resolved model choice,
omitting both aliases instead of sending them as slugs.
Before landing, any trunk or intended-parent movement requires fresh CI
and required live/perf evidence on the combined new base and PR head.
Disjoint paths and unchanged patch-id do not preserve stale integration receipts.

Cursor's `automations/benny` pack is not included because Copilot plugins do
not provide the Cursor Automations runtime. See [`NOTICE.md`](./NOTICE.md) for
the exact upstream revision and modification summary.

Cursor's `disable-model-invocation` skill metadata is also intentionally
removed. Copilot currently filters skills carrying that key from the
model-facing skill tool, which breaks direct invocation and skill-to-skill
orchestration.

Upstream's Claude Code adapter and generated harness tree are not shipped.
This package already maps tools, models, paths, and packaging directly to
Copilot, so a second client's adapter would conflict with those mappings.

## Maintaining the adaptation

The checked-in [`upstream-sync.json`](./upstream-sync.json) records the reviewed
upstream boundary, exclusions, Copilot-owned paths, and skill-accessibility
rules.

```sh
node external_plugins/pstack/tools/pstack-sync.mjs check
node external_plugins/pstack/tools/pstack-sync.mjs plan --upstream /path/to/cursor-plugins
node --test external_plugins/pstack/tools/pstack-sync.test.mjs external_plugins/pstack/tools/pstack-plan.test.mjs
node --test external_plugins/pstack/skills/pstack-schema-validate/tests/validation.test.mjs external_plugins/pstack/skills/pstack-schema-validate/tests/workspace-reader.test.mjs
npm --prefix external_plugins/pstack/skills/statechart/scripts test
```

On a POSIX host, also run
`node --test external_plugins/pstack/tools/worktree-audit.test.mjs` for the
POSIX shell helper. CI runs these regressions on macOS and Linux; portable
core checks also run on Windows, including explicit rejection of unsupported
confined reads.

`check` validates the shipped inventory, provenance, links, extension-free
packaging, and Copilot-compatible skill metadata. `plan` produces a bounded,
fail-closed classification of newer upstream changes.
The plan regressions exercise the retained legacy skeleton and saved plans,
the CLI, and the portable artifact validator. Reader regressions exercise
outside/symlink rejection and ancestor-swap confinement on supported platforms.
No extension bundle, SDK install or live model worker is required.

The existing portable-helper workflow provisions Temurin Java 21 and the
official stable TLC [`v1.7.4`](https://github.com/tlaplus/tlaplus/releases/tag/v1.7.4)
jar on Linux and macOS. The download is pinned by version and SHA-256
`936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
These 2,274,532 bytes (official release asset `184694200`) also match the
release notes' published SHA-1 `bee4a54f3ee3d4afc347c3240ec2d9e93b075104`;
CI enforces the stronger SHA-256 above, not SHA-1. GitHub does not expose a
SHA-256 digest for this older asset. The previous `v1.8.0` URL is a rolling
prerelease: upstream replaces its assets and moves its tag, so it cannot
serve as a fixed version pin. Do not refresh a checksum just to accept
replacement prerelease bytes.
CI sets `PSTACK_REQUIRE_TLC=1`, so a missing jar or unusable Java fails the
suite instead of silently skipping model checking. Windows runs the compiler
and platform-aware process tests without a provisioned TLC jar. Passing fixture
replay does not establish a live Windows TLC run.

For the same required local check, set `TLA2TOOLS` and `JAVA` to approved local
installations and set `PSTACK_REQUIRE_TLC=1` in the host shell before running
the statechart test command. Without that flag, missing TLC produces explicit
skips so Java is not a global requirement for pstack. Install the statechart
package's declared development dependencies before running its tests. Saved
TLC corpus replay exercises compiler behavior without a live model checker;
it is not a substitute for the TLC-backed differential checks. Rendering tests
are not proof of a real visual inspection. A skipped model run is not proof
that model checking works on that host.

## License and resources

- Original author: [Lauren Tan](https://github.com/poteto)
- Upstream source:
  [cursor/plugins/pstack](https://github.com/cursor/plugins/tree/main/pstack)
- License: [MIT](./LICENSE)
- Adaptation notes: [NOTICE.md](./NOTICE.md)
