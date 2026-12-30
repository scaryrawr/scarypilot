# Notices

This `skill-creator` skill is adapted from Anthropic's `skill-creator` skill in the `anthropics/skills` repository:

- Source: https://github.com/anthropics/skills/tree/main/skills/skill-creator
- License: Apache License, Version 2.0
- Upstream copyright notice: Copyright 2026 Anthropic, PBC.

The Apache-2.0 license text is preserved in `LICENSE.txt`.

## Modification notice

This copy has been modified for GitHub Copilot CLI compatibility. Notable changes include:

- Rewrote `SKILL.md` to describe Copilot-focused skill workflows.
- Added `scripts/harnesses.py` for harness detection, command construction, Copilot project-skill staging, and trigger detection.
- Reworked `scripts/run_eval.py` to run trigger evals against Copilot by default, with legacy non-Copilot harnesses available only when explicitly selected.
- Reworked `scripts/improve_description.py` and `scripts/run_loop.py` to use Copilot by default instead of requiring `claude -p`.
- Added `scripts/run_harness_eval.py` to run Copilot task-output evals and produce the workspace layout expected by the viewer/benchmark tools.
- Modified `scripts/utils.py` and `scripts/quick_validate.py` to remove the PyYAML dependency for basic skill validation.

Files copied from the upstream project but not substantively modified remain under the upstream Apache-2.0 license.

## ScaryPilot repository-only helper adaptation

This subset pins the locally installed Copilot adaptation by source SHA-256 in
`provenance.json`. Its adapted source has no known immutable Git revision.
`scripts/utils.py` and `LICENSE.txt` retain the captured bytes.

`parse_evidence` tolerates structured not-found results from admitted read-only
`view` tools so natural exploration of absent paths is not misreported as an
infrastructure error, and records `evidence.views` only on successful
completions so failed reads cannot satisfy inspection gates; every other failed
tool completion still raises `failed_or_unmatched_tool`.

The Copilot paths in `scripts/harnesses.py`, `scripts/run_eval.py`, and
`scripts/run_harness_eval.py` were reduced and hardened for sequential,
approved, file-only experiments. Legacy harnesses, optimization loops,
packaging, unused review pages, and aggregate helpers are not included.
Per-run metadata, output, timing, and grading conventions retain the original
lineage. `scripts/grading.py` and the contract tests are repository additions.

This directory is development tooling, not a published skill or plugin.

The repository-only task runner admits an exact-hash-pinned pixel-art
suite: one self-contained game with four named output paths and three
response-only planning cases. These cases keep semantic grades pending
independent review; `scripts/grading.py` only verifies persisted grades and
never auto-passes. Write permissions and trace checks use the suite's explicit
paths.

It also admits the exact-hash-pinned skill-creator task suite for file-only
authoring (IDs 1 and 2) and response review (IDs 4, 5 and 6). Each authoring
case has eight named output paths. Packaging and nested inference are excluded.
Semantic grades remain pending independent review; final assistant messages
are retained separately from private raw traces for grading.

Copilot 1.0.128 emits `session.indexed_search` lifecycle metadata. This subset
admits only its disabled status and `skipped_no_gitroot` startup records;
enabled or unreviewed indexed-search states still invalidate the evidence.
Model-call failures and assistant retries explicitly invalidate the run, even
when the CLI subsequently recovers and exits successfully.
Copilot 1.0.130-9 may also emit a separate disabled-status update for a built-in
MCP server. Only `disabled` updates for `github-mcp-server` and `githubiq` are
admitted as metadata; other states or server names remain evidence errors.
