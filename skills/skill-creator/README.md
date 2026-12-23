# Skill Creator

Create and revise reusable agent skills, validate and package `.skill` archives,
and prepare task-output and trigger-description evaluations for coding harnesses.
The skill content is portable across hosts that support directory-based Agent
Skills; host-specific discovery and eval behavior are documented separately.

## Prerequisites

- A harness supporting directory-based Agent Skills, such as Codex, OpenCode, Pi,
  or GitHub Copilot.
- [uv](https://docs.astral.sh/uv/) and Python 3.10 or later for bundled helpers.
  Check `uv --version` first; ask before installing missing prerequisites.
- An authenticated CLI and Git for optional model-backed evaluations. Exact
  authentication, permission, and output-format flags vary by harness.
- Validation, packaging, aggregation, and static review generation use only the
  Python standard library and do not require model calls.

## Installation

Install the skill directly with GitHub CLI or the Skills CLI:

```sh
gh skill install scaryrawr/scarypilot skill-creator
npx skills add scaryrawr/scarypilot --skill skill-creator
```

For Codex, OpenCode, and Pi project installations, install the whole skill folder
at `.agents/skills/skill-creator`, including `SKILL.md`, `scripts/`,
`references/`, `assets/`, and other bundled resources. Use the target option
supported by your Skills CLI version, such as `--agent codex`, `--agent opencode`,
or `--agent pi`, when available. Do not install duplicate copies in the same host.

For Copilot, the colocated `plugin.json` remains available as a compatibility
manifest:

```sh
copilot plugin marketplace add scaryrawr/scarypilot
copilot plugin install skill-creator@scarypilot
```

Direct skill installation does not add native tools, agents, hooks, or MCP
servers. The Copilot compatibility manifest does not make this a Codex plugin
publication; use direct installation for `.agents/skills` harnesses unless a
separate Codex manifest is added.

## Usage

Ask any supported harness to create a skill, revise an existing `SKILL.md`,
prepare evaluation cases, or validate and package a skill. The `skill-creator`
skill supplies the workflow and resolves helpers relative to its installed
directory, not the working repository.

For manual, model-free use, replace `<skill-creator-dir>` with the installed
`skills/skill-creator` directory:

```sh
uv run --no-project python "<skill-creator-dir>/scripts/quick_validate.py" /path/to/my-skill
uv run --no-project python "<skill-creator-dir>/scripts/package_skill.py" /path/to/my-skill /path/to/dist
```

Packaging excludes root `evals/`, `__pycache__`, `node_modules`, `.DS_Store`,
and `*.pyc`, and never includes the archive currently being written.
Validation supports top-level scalar frontmatter, including quoted strings and
`|`/`>` blocks; unsupported YAML structures are rejected rather than silently
accepted. Required `name` and `description` values must be strings; quote scalar
values that would otherwise be YAML nulls, booleans, or numbers.

## Harness selection and evaluations

Eval helpers default to `--harness auto`: they prefer the current harness when
its CLI is available, then use an available supported harness. For reproducible
comparisons, pass `--harness <name>` explicitly. Task evals explicitly provide
the skill and test compliance after loading; trigger evals test native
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

Repository contributors must continue using the separately hardened runner in
[`tools/skill-evals`](../../tools/skill-evals/README.md) for this marketplace's
approved pilot. The bundled upstream helpers do not replace that policy or
grant execution approval.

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

ScaryPilot adds plugin registration, uv invocation guidance, explicit evaluation
approval and isolation requirements, and runnable evaluation fixtures. The
skill has since been generalized for portable Agent Skills and `.agents/skills`
harnesses. Local helper fixes cover invocation isolation, trigger scoring,
validation, packaging, benchmark accounting, optimizer inputs and budgets, and
viewer data safety and feedback preservation; see the notice and provenance
manifest for modified files.

Model-free regression checks use the repository's unittest flow:

```sh
PYTHONDONTWRITEBYTECODE=1 uv run --no-project python -m unittest discover -s skills/skill-creator/tests -v
```

Run this command from the marketplace root with Node.js available for the
viewer feedback lifecycle check. It uses a fake agent CLI, not inference.
