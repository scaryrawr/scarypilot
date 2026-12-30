# Notices

This `skill-creator` skill is adapted from Anthropic's `skill-creator` skill in the `anthropics/skills` repository:

- Source: https://github.com/anthropics/skills/tree/main/skills/skill-creator
- License: Apache License, Version 2.0
- Upstream copyright notice: Copyright 2026 Anthropic, PBC.

The Apache-2.0 license text is preserved in `LICENSE.txt`.

## Modification notice

This copy has been modified for GitHub Copilot CLI compatibility and later
generalized for portable Agent Skills. Notable changes include:

- Rewrote `SKILL.md` to describe harness-neutral skill workflows, preferring
  `.agents/skills` where supported and documenting Copilot's `.github/skills`
  exception.
- Added `scripts/harnesses.py` for current/available harness detection, command
  construction, per-harness project-skill staging, and trigger detection.
- Reworked `scripts/run_eval.py` to use `--harness auto` by default, stage
  Codex/OpenCode/Pi candidates under `.agents/skills`, and retain Copilot's
  historical staging behavior.
- Reworked `scripts/improve_description.py` and `scripts/run_loop.py` to use the
  selected harness instead of requiring Copilot; optimization requires one
  consistent harness. The legacy Claude Code eval adapter was removed.
- Added `scripts/run_harness_eval.py` to run task-output evals with the selected
  harness and produce the workspace layout expected by the viewer/benchmark
  tools. Task prompts use the staged candidate rather than the original absolute
  skill path.
- Modified `scripts/utils.py` and `scripts/quick_validate.py` to remove the
  PyYAML dependency for basic skill validation.

Files copied from the upstream project but not substantively modified remain under the upstream Apache-2.0 license.

## ScaryPilot modification notice

Imported from `scaryrawr/agentic`, revision
`40bf12f0c206d31423733e3fcc54fd8220b69078`, path `skills/skill-creator`.
ScaryPilot initially added plugin packaging and provenance; it now distributes
Skill Creator only as a standalone skill, without a plugin manifest or marketplace
registration. It modifies `SKILL.md` and
`references/workflows.md` for uv, installed-path resolution, and explicit
evaluation approval and external isolation; and updates `evals/evals.json`
with runnable fixtures and adds trigger cases.

The creation/revision workflow now requires graded baseline/candidate execution,
bounded evidence-driven hill climbing, fresh confirmation, and an explicit
completion gate. Blocked model execution remains unvalidated rather than silently
passing. Task evals cover approval blocking, comparison discipline, and avoiding
unsupported claims; the README and workflow reference document these requirements.
The default eval path now explicitly reuses existing runners, selected models,
approved isolation and scoped approvals rather than creating new infrastructure.
Observed Luna eval failures also prompted an explicit three-bullet evidence
summary, concrete next-run plans, and fixture/assertion consistency checks.
Standalone-install fixes support the string-map source metadata injected by
`gh skill install`, resolve printed follow-up commands inside the installed
folder, and refuse silent host switching. Copied-install tests exercise the
OpenCode, Pi and Codex adapters without Copilot plugin metadata or a checkout.
Host-choice guidance uses the agent's existing session identity/context by
default, without redundant user confirmation or additional detection machinery.
Metadata parsing rejects unquoted non-string YAML scalars and null values while
preserving their quoted string equivalents during validation and packaging.

Local helper corrections:

- `eval-viewer/generate_review.py`: escape embedded JSON, display nested output
  paths, find eval-directory metadata, and choose a free port without
  terminating existing listeners.
- `eval-viewer/viewer.html`: preserve completed feedback on dialog dismissal
  and cancel pending autosaves on submission, handle failed HTTP writes, and
  escape benchmark labels and grading evidence attributes. Load current
  feedback independently of embedded previous-iteration context.
- `scripts/aggregate_benchmark.py`: recover token counts independently of duration.
- `scripts/run_loop.py`: reject holdout splits without training queries.
- `scripts/generate_report.py`: accept null test results with holdout disabled.
- `scripts/package_skill.py`: exclude the destination archive.
- `scripts/quick_validate.py` and `scripts/utils.py`: reject empty required
  values, non-string required plain scalars, incomplete closing delimiters,
  and invalid or unsupported frontmatter syntax.
- `scripts/harnesses.py`, `scripts/run_eval.py`, and
  `scripts/run_harness_eval.py`: isolate invocation working copies, count only
  the staged candidate as trigger evidence, and abort trigger scoring on
  execution failures. Refuse existing task iteration/run directories so stale
  outputs and grades cannot be reused. Terminate managed subprocess trees on
  timeout or interruption, re-raise interruption after cleanup, cancel pending
  trigger queries after failure, preserve same-name fixtures, and recognize
  both usage token key spellings.
- `references/workflows.md`: include shortening retries in optimization budgets.
- `scripts/harnesses.py`, `scripts/run_eval.py`, `scripts/run_harness_eval.py`,
  `scripts/run_loop.py`, and `scripts/improve_description.py`: generalize harness
  selection and staging, add OpenCode, recognize exact Codex/OpenCode/Pi load
  evidence, exclude seeded discovery directories, trust disposable Pi eval
  copies, expose Codex descriptions and writable task outputs, and reject
  inconsistent optimizer inputs.
- `scripts/harnesses.py`, `scripts/run_eval.py`, and `scripts/run_harness_eval.py`:
  confine owned staging directories, reject ancestor OpenCode skill sources,
  validate Pi completion, require completed OpenCode evidence, preserve JSONL
  Unicode framing, bound generated names, and copy Codex artifacts without
  following symlinks.
- `scripts/harnesses.py`: recognize Pi file-URL reads and resolve Codex command
  paths against the working directory reported by the completed event.
- `scripts/harnesses.py`: normalize supported Pi file URLs and reject ambiguous
  read evidence when Pi versions would resolve a path to different files.
- `tests/test_helpers.py` and `tests/test_harnesses.py`: retain the Copilot
  regressions and add model-free fake-CLI coverage for `.agents/skills`,
  Codex/OpenCode staging and evidence, isolation, and automatic selection.

Model-free regression tests are added under the plugin's `tests/` directory.
All other imported helpers and assets remain unchanged from that revision.
