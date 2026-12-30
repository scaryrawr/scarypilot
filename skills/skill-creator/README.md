# Skill Creator

Create and revise reusable agent skills, validate and package `.skill` archives,
and run graded task-output and trigger-description evaluations for coding harnesses.
The skill content is portable across hosts that support directory-based Agent
Skills; host-specific discovery and eval behavior are documented separately.

## Prerequisites

- A harness supporting directory-based Agent Skills, such as Codex, OpenCode, Pi,
  or GitHub Copilot.
- [uv](https://docs.astral.sh/uv/) and Python 3.10 or later for bundled helpers.
  Check `uv --version` first; ask before installing missing prerequisites.
- An authenticated CLI and Git for model-backed behavioral validation. Exact
  authentication, permission, and output-format flags vary by harness.
- Validation, packaging, aggregation, and static review generation use only the
  Python standard library and do not require model calls.

## Installation

Install the skill directly with GitHub CLI or the Skills CLI:

```sh
gh skill install scaryrawr/scarypilot skill-creator --scope user --agent codex
npx skills add scaryrawr/scarypilot --skill skill-creator
```

That command installs the complete standalone skill folder, not a Copilot plugin.
No ScaryPilot checkout, marketplace, extension, or Copilot CLI is required to use
it in OpenCode, Pi, or Codex. `--agent codex` controls placement, not which harness
runs evals. Use `--agent opencode` or `--agent pi` for those installers' native
user locations when desired; avoid duplicate copies visible to the same host.
GitHub CLI's injected source-tracking `metadata` map is supported by the helpers.

For Codex, OpenCode, and Pi project installations, install the whole skill folder
at `.agents/skills/skill-creator`, including `SKILL.md`, `scripts/`,
`references/`, `assets/`, and other bundled resources. Use the target option
supported by your Skills CLI version, such as `--agent codex`, `--agent opencode`,
or `--agent pi`, when available. Do not install duplicate copies in the same host.

Skill Creator is skill-only; it is not published in the Copilot or Codex plugin
marketplace. Direct installation does not add native tools, agents, hooks, or MCP
servers. If you previously installed its Copilot plugin, migrate to the standalone
skill and remove the old plugin through your host's plugin manager to avoid
duplicate discovery.

## Usage

Ask any supported harness to create a skill, revise an existing `SKILL.md`,
prepare evaluation cases, or validate and package a skill. The `skill-creator`
skill supplies the workflow and resolves helpers relative to its installed
directory, not the working repository.

Creating or behaviorally revising a skill includes a bounded **baseline →
candidate → grade → revise → confirm** loop, not just writing eval JSON. Define
success up front, compare real harness outputs, retain losing attempts, and
confirm the selected version on fresh cases. Stop at approved limits or a
plateau; never retry unchanged candidates until green. The description optimizer
only tunes discovery, not the skill's task behavior.

Keep that loop lightweight: use the existing eval command or bundled helper,
selected model, and approved isolated environment. Start with a few cases and
direct grading. Reuse approvals within their scope. Do not build new runners,
containers, supervisors, or dashboards as a prerequisite to ordinary skill
evaluation; report a concrete blocker and ask before expanding into tooling work.

Model execution still requires the approval and isolation below. If execution
or grading is blocked, the result is an **unvalidated draft** with behavioral
status `not_run`, not a proven skill. Eval-only and packaging-only requests do
not authorize a larger workflow; a structurally valid archive can still be
behaviorally unvalidated. Final reports separate task and trigger evidence,
baseline/candidate scores, revisions, fresh confirmation, and remaining gaps.

For manual, model-free use, replace `<skill-creator-dir>` with the installed
`skills/skill-creator` directory:

```sh
uv run --no-project python "<skill-creator-dir>/scripts/quick_validate.py" /path/to/my-skill
uv run --no-project python "<skill-creator-dir>/scripts/package_skill.py" /path/to/my-skill /path/to/dist
```

Packaging excludes root `evals/`, `__pycache__`, `node_modules`, `.DS_Store`,
and `*.pyc`, and never includes the archive currently being written.
Validation supports top-level scalar frontmatter, including quoted strings and
`|`/`>` blocks, plus a `metadata` string map used by `gh skill install`;
unsupported nested YAML structures are rejected rather than silently
accepted. Required `name` and `description` values must be strings; quote scalar
values that would otherwise be YAML nulls, booleans, or numbers.

## Harness selection and evaluations

Evals should use the same harness as the current agent unless you request
another. The agent can use its session identity/context and pass that host to
the helper, without asking you to identify it again. Installation targets and
model providers do not select the harness; model references must match the
chosen host's advertised IDs.

Eval helpers default to `--harness auto`: they use the detected current harness
and fail if its CLI is missing, rather than switching hosts. If the current host
is unknown, a single installed CLI can be selected; multiple CLIs require an
explicit choice. This fallback is for helpers that lack the agent's context,
not a reason for the agent to disregard its known host. Task evals explicitly
provide the skill and test compliance after loading; trigger evals test native
discovery where the adapter supports it. Inspect transcripts and discovery
evidence before treating a result as a behavioral pass.

See [the workflow reference](references/workflows.md) for supported harnesses,
commands, output layout, and version-specific limitations.

## Evaluation safety

Model-backed helpers launch real agents with broad permissions (Copilot uses
`--allow-all`; OpenCode uses `--auto`) and can spend inference credits, run
commands, access credentials or the network, and change files outside their
working directory. Their default temporary Git working directory is **not a
security sandbox**. Personal skills, plugins, and configuration may also affect
results.

Each trigger invocation and task configuration uses a fresh Git working
directory. `--project-root` supplies seed context copied without `.git` or
seeded skill/command discovery directories; dependencies are retained and
symlinks are copied as their target contents rather than shared writable links.
OpenCode evals reject ancestor project skill sources before launching; place the
temporary working directory outside other projects. Global and explicitly
configured skill sources still require separate isolation.
Failed trigger executions abort the batch instead of counting as negative results.
Queued queries are cancelled after a worker failure;
active queries finish before the error is returned. Timeout and interruption
cleanup target the agent's POSIX process group or Windows task tree, not processes
that escape that managed tree. Interruption is re-raised after cleanup. Only the
uniquely staged candidate counts as trigger evidence.
Pi versions differ in how they resolve Unicode spaces and `@` path prefixes.
If the recorded read could name different candidates under those semantics,
trigger scoring aborts rather than guessing which file was read.
Pi evals explicitly trust the disposable project copy, including its project
settings and extensions. Review seed context and use external isolation.

Task outputs require a new iteration directory: reruns must increment
`--iteration` or choose a new workspace rather than reuse old outputs or grades.
Codex output copying rejects links and fails closed on platforms lacking
no-follow directory-descriptor support.

Obtain explicit approval for prompts, fixtures, model/provider, calls,
repetitions, baselines, timeouts, spending, and broad tool access before
execution. Use a disposable, externally isolated environment without private
files or unrelated credentials. Do not pass a real checkout as `--project-root`.
Run one worker at a time. Optimization helpers also launch agents; approval of
an eval set alone does not approve their execution. See
[the workflow reference](references/workflows.md).

ScaryPilot's contributor-only runners and approval policies are separate from
this standalone skill. When working in any checkout, follow that project's own
agent instructions and execution policy. They do not become runtime dependencies
of a user-installed skill, and the bundled helpers do not grant execution approval.

## Attribution and resources

Imported from
[`scaryrawr/agentic` at `40bf12f`](https://github.com/scaryrawr/agentic/tree/40bf12f0c206d31423733e3fcc54fd8220b69078/skills/skill-creator),
which adapts [Anthropic's skill-creator](https://github.com/anthropics/skills/tree/main/skills/skill-creator)
for Copilot. Copyright 2026 Anthropic, PBC.; distributed under Apache-2.0.
The complete [license](LICENSE.txt) and
[modification notice](NOTICE.md) are preserved.

- [Skill workflow](SKILL.md)
- [Data schemas](references/schemas.md)
- [Import provenance](provenance.json)

ScaryPilot adds uv invocation guidance, explicit evaluation
approval and isolation requirements, and runnable evaluation fixtures. The
skill has since been generalized for portable Agent Skills and `.agents/skills`
harnesses. Local helper fixes cover invocation isolation, trigger scoring,
validation, packaging, benchmark accounting, optimizer inputs and budgets, and
viewer data safety and feedback preservation; see the notice and provenance
manifest for modified files.

Model-free regression checks can run from a standalone folder:

```sh
PYTHONDONTWRITEBYTECODE=1 uv run --no-project python -m unittest discover -s "<skill-creator-dir>/tests" -v
```

Node.js is needed for the viewer feedback lifecycle check. Adapter tests use
fake CLIs, including a copied skill-only install without `plugin.json`, from an
unrelated working directory. They make no inference calls and do not establish
live model compliance on those hosts.
