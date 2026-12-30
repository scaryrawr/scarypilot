---
name: skill-creator
description: Create, revise, package, evaluate, and optimize reusable agent skills and SKILL.md-based instructions for coding harnesses. Use whenever the user wants a new agent skill, edits to an existing skill, eval/test prompts, skill benchmarking, skill packaging, trigger-description optimization, or reusable agent instructions.
license: Apache-2.0
---

# Skill Creator

Use this file as the operating checklist after the skill has loaded. Attribution and modification notes are in `LICENSE.txt` and `NOTICE.md`.

ScaryPilot adaptation: require evidence-driven evaluation and hill climbing,
use uv and installed helper paths, and preserve explicit approval and external
isolation for model-backed evaluations. Writing eval files is not running evals.

## Standalone installation and host choice

This entire skill folder is self-contained. Direct skill installation needs no
Copilot plugin, marketplace registration, native extension, or ScaryPilot checkout.
It is distributed only as a standalone skill, not as a marketplace plugin.

Run evals in the harness you're currently using unless the user asks for another.
Use your session identity/context to choose it and pass that choice to the helper;
don't ask the user to identify a host you already know. Installation flags and
model providers do not select the harness. If it cannot run the evals, report the
blocker rather than silently switching hosts.

Runtime helpers and references come from this installed folder, not the
marketplace's development tooling. Follow the target project's execution policy.

## Running bundled helpers

Resolve `<skill-creator-dir>` to the directory where this `SKILL.md` is installed.
Keep the target repository as the working directory; do not copy helpers into it.
Check `uv --version` before relying on uv. These standalone helpers need no
third-party Python dependencies; invoke them with
`uv run --no-project python "<skill-creator-dir>/scripts/<helper>.py" ...`.
For target-project Python work, use its environment through `uv run python ...`
or `uv run pytest`, preserving its dependency conventions. Ask before installing
missing tools or downloading Python/dependencies when approval is required.

## Keep evals simple

Default to **run a small batch → grade outputs → fix failures → confirm**.
Evaluation is part of creating a skill, not a separate infrastructure project.

- Use the existing project eval command or bundled helper, the selected model,
  and an already approved isolated environment. Reuse working setup; do not
  rebuild it for each skill or iteration.
- Start with a few relevant cases, one repetition, and one worker. Review the
  outputs directly against their assertions; add grader agents, dashboards,
  cross-harness comparisons, or larger benchmarks only when they are needed.
- Reuse approvals that still cover the run. Ask one concise question for any
  missing approval or prerequisite, not a new questionnaire at every step.
- Do not create runners, supervisors, Docker images, credential plumbing, or
  execution-policy changes just to start an eval. If the supported safe path is
  blocked, state the specific blocker and ask before expanding into tooling work.
- Keep required isolation, permissions, spending limits, and honest grading.
  Simpler means fewer moving parts, not bypassing safety or skipping execution.

## First principles

A skill is a portable folder with a required `SKILL.md` file and optional bundled
resources:

```text
skill-name/
├── SKILL.md
├── scripts/
├── references/
├── assets/
└── evals/
```

Frontmatter must include `name` and `description`. Keep `name` lowercase
kebab-case and matching the folder. Keep `description` specific because harnesses
use it for discovery and trigger decisions, but behavior varies by harness and
version; do not repeat that description in the body. Quote or block-scalar
descriptions that contain YAML-sensitive punctuation such as `: `.

Use the target harness's documented discovery locations. For a new project skill,
prefer `.agents/skills/<name>/SKILL.md` when the target supports it; this is the
shared compatibility convention for Codex, OpenCode, and Pi. OpenCode also has a
native `.opencode/skills` location, and Copilot commonly uses `.github/skills`
for project skills. Check the host rather than assuming one path works everywhere,
and avoid duplicate copies for another client.

Keep `SKILL.md` lean. Move long explanations to `references/`, deterministic
helpers to `scripts/`, templates or examples to `assets/`, and objective eval
prompts or fixtures to `evals/`. Body and reference files should assume they are
already loaded or intentionally opened: explain how to proceed, not why the skill
or reference should be used.

## Workflow

1. Capture intent from the conversation: task, trigger conditions, expected
   output, dependencies, near misses, and target harnesses. Define observable
   success before editing; for subjective outputs, agree on a review rubric
   instead of skipping evaluation.
2. Design runnable cases and assertions in `evals/evals.json` before tuning the
   skill. Start with at least two representative task cases and an edge/failure
   case. Reserve fresh confirmation cases outside the tuning set. Maintain
   separate positive and near-miss trigger cases for new/changed discovery rules.
   Check that expected outputs, counts, and assertions agree with their fixtures
   and with each other before calling the cases runnable.
3. Use the existing eval path and approved settings. Give a short bounded plan
   covering baseline, candidate, revisions, grading, and confirmation; ask only
   for missing approval. If execution is blocked, state why, continue model-free
   preparation, and report behavioral validation as `not_run`.
4. Run and grade the baseline, then draft or revise `SKILL.md` with concise
   imperatives. For a new skill compare against no skill; for a revision compare
   against the saved pre-edit skill. Keep model, harness, tools, fixtures,
   assertions, and repetitions constant across compared arms.
5. Execute and grade the candidate, inspect failures, revise the general rule or
   helper responsible, and rerun. Follow the bounded hill-climbing protocol in
   `references/workflows.md`; do not stop at an eval plan or generated cases.
   Prefer bundled scripts when transcripts show repeated deterministic work.
6. Confirm the selected version on fresh cases and the regression suite within
   the approved budget. Report actual scores, failures, evidence paths, and
   limits. Only call the skill validated when the completion gate below is met.

End the current task with three short bullets in your reply, not just in the
generated files:

- **Status:** task and trigger verdicts; use `not_run` for missing runs or grades.
  A blocked skill is an **unvalidated draft**.
- **Results:** baseline → candidate scores with evidence paths, or `not_run`.
- **Next:** execute the approved next step, or give a concrete bounded plan and
  ask one question for missing approval. Name the cases/fixtures, comparison arms,
  repetitions, revision limit, invocation cap, timeout, model/provider, spending,
  and permitted tools/isolation. Include grading and a fresh confirmation case;
  budget discovery checks separately when needed. Keep settled values settled.

For example, a small proposed task plan is three cases, baseline versus candidate,
one repetition, up to one revision, then one fresh confirmation case per arm:
at most 11 agent invocations, with outputs graded after each batch. Use the actual
available cases and state missing model, spending, or permissions as pending.
“Approval would be required” or “files created, checks unverified” alone is not
a next-run plan.

## Completion gate

- Task evals must actually execute in the target harness and receive
  evidence-backed grades against the agreed assertions or rubric. Successful
  process exit, structural validation, self-reported compliance, and mocked
  helper tests do not establish skill behavior.
- Required cases and safety assertions must pass, with no critical regression
  against the baseline. Explain wins, ties, losses, and missing evidence; do not
  claim improvement when the baseline ties or beats the candidate.
- New/changed descriptions need separate native-discovery trigger evidence.
  Explicit-load task runs cannot substitute for discovery tests, or vice versa.
- Keep all attempts and use fresh iteration directories. Stop at the approved
  call/spending/time/iteration limit, an execution error, or a plateau; do not
  retry an unchanged candidate until it happens to pass. If the first candidate
  meets every gate, no artificial rewrite is needed, but confirmation still is.
- Missing execution or grades means `not_run`; contradicted assertions mean
  `failed`; invalid execution/evidence means `error`. A blocked run is an
  unvalidated draft, not a finished, proven skill. State the next action needed.
- Package a validated skill after review. If the user explicitly requests
  packaging only or an unvalidated draft, respect that scope, validate the
  archive structurally, and label its behavior unvalidated; packaging never
  supplies behavioral evidence.

## Evals and optimization

- Use `scripts/run_harness_eval.py` for task-output evals with the selected
  harness. Task runs explicitly provide the skill; they do not prove discovery.
- Use `scripts/run_eval.py` for trigger-description evals where the harness
  supports native discovery. Prefer the explicit current host; `--harness auto`
  detects it or uses the only available CLI, and refuses an ambiguous choice.
- Use `scripts/run_loop.py` only after the trigger eval set and optimization
  execution are approved; apply a proposed description only after checking that
  it remains accurate. This optimizes discovery only, not task behavior, and its
  repeatedly scored test split is not untouched confirmation evidence.
- Grade task runs against `eval_metadata.json` assertions. Programmatic checks
  are best when practical; otherwise use `agents/grader.md`.
- If an eval prompt says a file is provided, include that fixture in
  `evals/files/` and list it in `evals/evals.json`; otherwise write the prompt so
  it is runnable without input files.

Read `references/workflows.md` for harness-specific eval commands, output layout,
aggregation, and review-page generation.

## Safety and quality

- Avoid surprising behavior, credential collection, data exfiltration, exploit
  code, or anything inconsistent with the user's stated intent.
- Do not hard-code machine-specific install paths or copy bundled scripts elsewhere.
- Keep baselines honest: personal skills and configuration can contaminate
  results. Isolate home/config directories where the harness supports it and use
  unique working-copy skill names when strict baselines matter; a baseline does
  not prove that every other skill was disabled.
- Before any model-backed helper, obtain approval for prompts/fixtures,
  model/provider, maximum calls, repetitions, baseline arms, timeouts, spending,
  and broad agent permissions. Reuse an existing approval within its scope;
  ask again only when a required value is missing or the scope changes. Approval
  of a trigger set is not execution approval.
- Eval and optimization helpers launch real agents with broad permissions (the
  exact flags vary by harness, such as Copilot `--allow-all` and OpenCode
  `--auto`). A temporary Git working directory is not a security sandbox. Run
  only in a disposable, externally isolated environment without private files or
  unrelated credentials; never use a real checkout as `--project-root`. Use
  `--num-workers 1`. Report unrun or ungraded behavior as `not_run`.
- When a generated skill instructs agents to publish agent-authored text to
  external systems, require the visible suffix `- Generated with AI 🤖` once at
  the end of that text. Put it at the controlled write/payload boundary when one
  exists; do not attribute user/third-party text or alter non-text mutations.

## Packaging

```bash
uv run --no-project python "<skill-creator-dir>/scripts/quick_validate.py" /path/to/my-skill
uv run --no-project python "<skill-creator-dir>/scripts/package_skill.py" /path/to/my-skill /path/to/dist
```

The packager creates a `.skill` zip archive and excludes root `evals/`,
`__pycache__`, `node_modules`, `.DS_Store`, and `*.pyc`.

## Reference files

- `references/workflows.md` — harness-specific commands for task evals, trigger
  evals, description optimization, aggregation, and reports.
- `references/schemas.md` — JSON schemas.
- `agents/grader.md` — grade assertions against outputs.
- `agents/comparator.md` — blind A/B comparison instructions.
- `agents/analyzer.md` — benchmark pattern analysis and post-hoc comparison analysis.
- `eval-viewer/generate_review.py` — static/server review page generator.
