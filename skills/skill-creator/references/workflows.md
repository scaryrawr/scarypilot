# Skill Creator Workflows

This reference contains command details that are useful during skill evaluation
and packaging but too long for `SKILL.md`.

ScaryPilot adaptation: commands use uv and installed helper paths; model-backed
execution requires explicit approval and external isolation.
Resolve `<skill-creator-dir>` to the directory containing this skill's
`SKILL.md` and check `uv --version` first. All helpers use the standard library.

## Start with the existing eval path

Use the project's documented eval command when one exists; otherwise use the
bundled task or trigger helper below. Reuse the selected model, working runner,
and approved isolated environment. Do not start by building a new harness,
container image, orchestration layer, approval framework, or dashboard.

The bundled helpers work from a standalone install; no Copilot plugin or source
checkout is required. Follow the current project's own execution policy, but do
not expect ScaryPilot's contributor-only tooling to be installed alongside this
skill. Choose the current harness from your session identity/context and pass it
as `--harness <host>`; don't ask the user to reconfirm a host you already know.
Use another host only when requested. The installer's `--agent` and the model's
provider are not harness selections.

Keep the first batch small: a few relevant cases, one repetition, one worker.
Grade retained outputs directly, make one focused fix for an observed failure,
and rerun within the approved budget. Use a fresh case to confirm the result.
The protocol below describes the evidence to keep, not a requirement to build
new software to collect it. Existing transcripts, grades, and a short summary
are enough when they contain that evidence.

Combine missing approvals into one concise request; do not ask again for values
already approved within the same scope. If the existing safe execution path is
unavailable, report the exact blocker and ask before starting infrastructure
work. Do not substitute unsafe execution or quietly abandon behavioral evals.

## Harness compatibility

| Harness | Project skill location | Eval support |
| --- | --- | --- |
| Copilot CLI | `.github/skills/` for project skills (shared `.agents/skills/` is also supported); `~/.copilot/skills/` or `~/.agents/skills/` for personal skills | Native trigger and task evals through `copilot -p ... --output-format json --allow-all` |
| Codex CLI | `.agents/skills/` in the working directory and repository ancestors; user skills in `~/.agents/skills/` | Task and trigger evals through `codex exec --json`; the helper sets `features.omit_skill_descriptions=false`, and trigger evidence requires an exact successful candidate read/tool event |
| OpenCode | `.opencode/skills/` is native; `.agents/skills/` is a project compatibility source | Task and trigger evals through `opencode run --standalone --format json --auto`; skill IDs are path-derived |
| Pi | `.agents/skills/` or an explicit `--skill` path; `--no-skills` disables discovery for baselines | Native discovery trigger evals and explicitly staged task evals through `pi --mode json`; eval-only `--approve` supplies the non-interactive project-trust decision for the disposable copy |

The agent should normally pass its known host, rather than relying on process
environment detection to rediscover its own identity. For manual invocations,
the helper default is `--harness auto`. It uses the detected current harness and fails
if that CLI is missing instead of switching hosts. Without a current marker it
uses the only available supported CLI; multiple available CLIs require explicit
`--harness`. Use the current host explicitly for reproducible comparisons.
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

## Required evaluate → revise → confirm loop

Apply this protocol to skill creation and behavioral revisions. Eval-only and
packaging-only requests keep their narrower scope; never describe unexecuted
behavior as validated. Follow the target project's execution policy; a standalone
installation has no dependency on the marketplace checkout or its contributor
runner. An unsupported safe execution path is blocked, not exempt from evidence.

### 1. Freeze the experiment before tuning

- Translate user goals into observable assertions or a human-review rubric.
  Include realistic inputs, edge/failure cases, and safety constraints. Fixture
  references must resolve to supplied files. Keep hidden grading criteria out of
  the candidate's task prompt.
- Separate tuning cases from fresh confirmation cases. For discovery, include
  positives, varied wording, and plausible near misses. For task behavior, start
  with two representative cases and an edge/failure case; use a distinct fresh
  confirmation case at minimum and expand coverage for broader claims.
- Agree on required-case pass thresholds, non-regression rules, repetitions,
  and a maximum number of revisions (propose at most two initially). Require
  every safety assertion to pass. A single run is a smoke check, not stability
  evidence; propose repeated final runs when the claim requires reliability.
- Save the pre-edit skill and experiment inputs with hashes or immutable
  snapshots. For a new skill use a no-skill baseline; for a revision use the
  pre-edit version. The bundled task runner's default baseline is **no skill**,
  not the previous version: run saved and candidate skill paths separately with
  `--no-baseline` and distinct workspaces for a version-to-version comparison.
- Obtain approval for the entire bounded plan: exact prompts/fixtures, provider,
  model, harness, tools/isolation, arms, repetitions, maximum iterations,
  invocations, deadlines, grading calls, and spending allowance. No approval
  means no model-backed execution. Do not silently switch model or host.

For `C` tuning cases and `R` repetitions on one harness, a no-skill baseline plus
an initial candidate costs `2 * C * R` agent invocations. Each revised candidate
adds `C * R` if the unchanged baseline is reused. Two confirmation arms add
`2 * H * R` for `H` fresh cases. Budget trigger runs and any model graders or
optimizers separately. An agent invocation may make multiple provider requests;
timeouts and invocation counts alone are not monetary caps.

### 2. Execute, grade, and hill climb

1. Run the baseline and initial candidate on the same tuning cases. Grade actual
   artifacts and tool events against the frozen assertions. Use deterministic
   checks when possible; otherwise use `agents/grader.md` or an approved human
   review. A candidate's claim that it ran a command is not execution evidence.
2. Review every failure and per-case comparison, not just the aggregate score.
   Diagnose instruction gaps, missing resources, trigger errors, and execution
   errors separately. An auth/timeout/isolation error stops the batch; do not
   turn it into a behavioral failure or an excuse for automatic retries.
3. Make one coherent, generalizable change addressing an observed failure.
   Record the hypothesis, parent version, and changed rule/helper. Do not insert
   fixture-specific answers, remove hard cases, weaken assertions, or broaden
   permissions to improve the score. If a case is genuinely invalid, document
   the correction and rerun both arms against the corrected case.
4. Run the revised candidate in a fresh iteration and grade it. Retain the
   incumbent unless the candidate improves the agreed objective without losing
   required behavior or safety. A tie is not an improvement. Save losing runs;
   never overwrite evidence or revert unrelated user work.
5. Repeat within the approved revision/call/time/spending limits. Stop early
   when all tuning gates pass or two consecutive revisions show no gain. If the
   budget or plateau is reached with failures, report them; do not claim success
   or request endless reruns. No revision is required when the first candidate
   already passes: proceed to confirmation instead.

The body/helper loop above is agent-guided; `run_loop.py` only optimizes the
frontmatter description. Discovery optimization cannot prove task compliance.

### 3. Confirm and report

- Freeze the selected skill, then run fresh confirmation cases plus the required
  regression suite. Compare baseline and selected version under identical
  conditions for improvement claims. Grade all required outputs before declaring
  success. Report per-case scores and run counts, not just a headline percentage.
- Do not tune against confirmation results while calling them held out. If a
  confirmation failure informs a revision, it becomes a regression case; obtain
  approval/budget for new confirmation cases. The description optimizer selects
  its best result using its repeatedly evaluated test split, so that split is
  selection evidence, not an untouched final test.
- Keep an evidence ledger outside the skill package: input/skill versions,
  model/provider and CLI/harness versions, tool policy, case IDs, every attempt,
  grades with evidence paths, baseline/candidate deltas, selected version and
  rationale, invocation/usage totals where available, and remaining limitations.
  Never invent missing usage or expose private reasoning in a report.
- Finish with a concise evidence summary: task and trigger results separately,
  baseline → selected scores, revisions tried, fresh confirmation result,
  artifact locations, and blocked/failed/ungraded cases. Use `not_run` for
  missing execution or grading and `error` for invalid execution/evidence.
  Scope any validated claim to the cases, model, tools, and harness actually
  tested. A draft archive or model-free test pass is not behavioral validation.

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
description without checking its accuracy. A project's own reviewed runner or
execution policy takes precedence over these bundled helper examples.

Standalone `improve_description.py` rejects mixed-harness results and a mismatch
with the selected harness. Its `auto` mode uses the harness identified by the
report; supply an explicit harness for legacy reports without harness metadata.

The default holdout requires enough cases to leave training queries after the
stratified split. With the minimal one-positive/one-negative example, use
`--holdout 0` or add examples; an empty training split is rejected before
inference.
