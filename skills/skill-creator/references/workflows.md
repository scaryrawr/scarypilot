# Skill Creator Workflows

This reference contains command details that are useful during skill evaluation
and packaging but too long for `SKILL.md`.

ScaryPilot adaptation: commands use uv and installed helper paths; model-backed
execution requires explicit approval and external isolation.
Resolve `<skill-creator-dir>` to the directory containing this skill's
`SKILL.md` and check `uv --version` first. All helpers use the standard library.

## Harness compatibility

| Harness | Project skill location | Eval support |
| --- | --- | --- |
| Copilot CLI | `.github/skills/` for project skills (shared `.agents/skills/` is also supported); `~/.copilot/skills/` or `~/.agents/skills/` for personal skills | Native trigger and task evals through `copilot -p ... --output-format json --allow-all` |
| Codex CLI | `.agents/skills/` in the working directory and repository ancestors; user skills in `~/.agents/skills/` | Task and trigger evals through `codex exec --json`; the helper sets `features.omit_skill_descriptions=false`, and trigger evidence requires an exact successful candidate read/tool event |
| OpenCode | `.opencode/skills/` is native; `.agents/skills/` is a project compatibility source | Task and trigger evals through `opencode run --standalone --format json --auto`; skill IDs are path-derived |
| Pi | `.agents/skills/` or an explicit `--skill` path; `--no-skills` disables discovery for baselines | Native discovery trigger evals and explicitly staged task evals through `pi --mode json`; eval-only `--approve` supplies the non-interactive project-trust decision for the disposable copy |

The default is `--harness auto`. It detects the current harness first and then
uses the first available supported harness in sorted order when no current
marker is detectable; use an explicit `--harness` for reproducible comparisons.
`all` remains available for cross-harness trigger/task results, but description
optimization requires one selected harness. Codex CLI 0.176.0 and later omit
skill descriptions from the initial list by default; the helper explicitly
passes `--config features.omit_skill_descriptions=false` so description-driven
trigger evals do not inherit a user's feature default. Check the CLI version,
configuration, and trace behavior before drawing conclusions. OpenCode skill IDs
are derived from paths, so keep the directory name aligned with the frontmatter
`name`.

> **Safety: model-backed helpers execute prompts with broad permissions.**
> `run_eval.py`, `run_harness_eval.py`, `run_loop.py`, and
> `improve_description.py` launch real agents; permission flags vary by harness.
> Temporary working directories are **not security sandboxes** and do not
> prevent access to other files, credentials, or the network. The optimizer
> also uses the caller's working directory for description-improvement calls.
> Obtain explicit approval for prompts/fixtures, model/provider, maximum calls,
> repetitions, baseline arms, timeouts, spending, and broad tool access.
> Run only in a disposable, externally isolated environment without private
> files or unrelated credentials. Never use a real checkout as `--project-root`.
> The scripts do not enforce an approval or total-call budget flag; review
> their actual invocation count before execution. Use `--num-workers 1`.
> Personal skills and configuration can contaminate results. Treat failures,
> unrun cases, and missing grades explicitly, never as passing evidence.

Trigger invocations and task runs each get a fresh Git working copy.
An explicit `--project-root` is seed context copied without `.git` or seeded
skill/command discovery directories (`.agents/skills`, `.github/skills`,
`.opencode/skills`, `.opencode/skill`, `.pi/skills`, `.codex/skills`,
`.claude/skills`, and `.claude/commands`); dependencies are retained and symlink
targets are copied rather than shared. Changes and candidate staging are
discarded after each invocation. Pi's non-interactive eval commands use
`--approve` only for these disposable copies; description-optimization calls do
not silently trust a real checkout. Pi trust also permits project settings,
extensions, and MCP configuration in the copy, not only the staged skill; review
seed context before granting it. Codex task inputs and outputs are staged
inside its writable workspace and copied back to the run directory afterward.
This separation prevents cross-run contamination but does not restrict
broad-permission agents' access outside that copy. Trigger execution failures
abort the batch. OpenCode evals fail before launch if an ancestor directory
contains a project skill source; choose a temporary directory outside other
projects. Global skills and explicitly configured sources can still contaminate
results and need separate isolation.

## Task evals

Use task evals when you need actual outputs from the selected harness:

```bash
uv run --no-project python "<skill-creator-dir>/scripts/run_harness_eval.py" \
  --evals /path/to/my-skill/evals/evals.json \
  --skill-path /path/to/my-skill \
  --workspace /path/to/my-skill-workspace \
  --iteration 1 \
  --harness <approved-harness> \
  --model <approved-model> \
  --runs-per-config 1 --num-workers 1 --timeout 120
```

Useful options:

- `--harness auto` (default), `copilot`, `codex`, `opencode`, or `pi`
- `--model <model-id>`
- `--runs-per-config 3`
- `--no-baseline`
- `--project-root <dir>` — seed fresh working copies from this directory. Use only
  disposable context inside the approved externally isolated environment.

The default includes a with-skill and a baseline run for each case. With one
repetition and one harness, budget `2 * case count` CLI invocations, or
`case count` with `--no-baseline`. Each invocation may make multiple model calls.
Baseline results do not prove that personal skills were disabled. Iteration and
run directories must be new: reruns must choose a new workspace or increment
`--iteration`, rather than retaining stale artifacts or grades.

The script writes:

```text
<workspace>/iteration-N/
└── eval-<id>-<name>/
    ├── eval_metadata.json
    ├── <harness>_with_skill/run-1/
    │   ├── transcript.md
    │   ├── timing.json
    │   └── outputs/
    └── <harness>_without_skill/run-1/
```

For Codex, the prompt uses a temporary `skill-eval-run-*` directory inside the workspace because
`workspace-write` does not include the external run directory. Inputs and
artifacts are copied back to `run-N/inputs` and `run-N/outputs`; the layout above
is unchanged. Output copying rejects symlinks, hardlinks, and non-regular artifacts.
It requires Python/OS support for no-follow directory-descriptor operations;
unsupported platforms fail closed instead of copying potentially unsafe output.

After task runs, grade each run against `eval_metadata.json` assertions, aggregate,
then generate a review page:

```bash
uv run --no-project python "<skill-creator-dir>/scripts/aggregate_benchmark.py" /path/to/workspace/iteration-1 --skill-name my-skill
uv run --no-project python "<skill-creator-dir>/eval-viewer/generate_review.py" \
  /path/to/workspace/iteration-1 \
  --skill-name my-skill \
  --benchmark /path/to/workspace/iteration-1/benchmark.json \
  --static /path/to/workspace/iteration-1/review.html
```

If a desktop browser is available, omit `--static` to start a local server.

## Trigger-description evals

Trigger evals test whether the frontmatter description causes the selected harness
to load the skill for realistic prompts:

```json
[
  {"query": "realistic prompt that should use the skill", "should_trigger": true},
  {"query": "near-miss prompt that should not use it", "should_trigger": false}
]
```

Run:

```bash
uv run --no-project python "<skill-creator-dir>/scripts/run_eval.py" \
  --eval-set /path/to/trigger-evals.json \
  --skill-path /path/to/my-skill \
  --model <approved-model> \
  --harness <approved-harness> \
  --runs-per-query 1 --num-workers 1 --timeout 120 \
  --verbose
```

For one harness, budget `query count * runs-per-query` CLI invocations. Trigger
execution failures abort the batch. The Copilot, Pi, Codex, and OpenCode adapters
look for exact candidate evidence in JSONL output; Copilot and Pi require a
successful completion, and a final-text claim alone is not a load. A successful
invocation with no recognized evidence is scored as not triggered.
Pi runs also require a complete, successful assistant response and a non-aborted
`agent_settled` event; an incomplete or failed OpenCode skill/read event aborts
the batch rather than counting as a negative.
Trace schemas vary and this helper does not retain raw trigger traces. Validate
the adapter and discovery configuration separately in the approved environment;
do not treat an unrecognized trace as proof of a behavioral negative.

## Description optimization

After approval of both the trigger eval set and the optimization execution
budget and isolation policy, run:

```bash
uv run --no-project python "<skill-creator-dir>/scripts/run_loop.py" \
  --eval-set /path/to/trigger-evals.json \
  --skill-path /path/to/my-skill \
  --model <approved-model> \
  --harness <approved-harness> \
  --max-iterations 5 --runs-per-query 1 --num-workers 1 --timeout 120 \
  --verbose \
  --results-dir /path/to/my-skill-workspace/description-runs
```

The loop splits train/test, evaluates current and proposed descriptions, writes a
live HTML report, and prints JSON containing `best_description`. Budget up to
`max-iterations * query count * runs-per-query` evaluation invocations plus up to
`2 * (max-iterations - 1)` description-improvement invocations for one harness.
Each improvement can make a second call to shorten an over-limit description, so
the five-iteration example allows up to eight improvement invocations. Each uses
its own 300-second timeout, not the trigger `--timeout`. Do not apply a proposed
description without checking its accuracy. Repository contributors must use the
separately hardened `tools/skill-evals` pilot and its approval policy instead of
these upstream model-backed commands.

Standalone `improve_description.py` rejects mixed-harness results and a mismatch
with the selected harness. Its `auto` mode uses the harness identified by the
report; supply an explicit harness for legacy reports without harness metadata.

The default holdout requires enough cases to leave training queries after the
stratified split. With the minimal one-positive/one-negative example, use
`--holdout 0` or add examples; an empty training split is rejected before
inference.
