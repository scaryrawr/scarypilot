# CI performance

Audit CI execution time and runner cost without weakening required work.

## Prerequisites and installation

Use a coding harness with skill discovery and read access to workflow definitions
and invoked scripts. Run history and billing access improve evidence but are
optional; missing evidence is reported. No bundled runtime, paid service, or
native plugin is required.

```sh
gh skill install scaryrawr/scarypilot ci-performance
npx skills add scaryrawr/scarypilot --skill ci-performance
```

Install the same skill folder through your host's documented skill location.
This is a standalone skill, not a Copilot/Codex marketplace or Pi/OpenCode native
plugin. Installation does not grant execution, publishing, or merge permissions.

## Usage

“Audit our CI for speed and runner-cost improvements. Start read-only and rank
the evidence-backed candidates. Do not remove tests or open PRs.”

The report separates queue delay, execution wall time, runner minutes, and
estimated monetary savings. Improvements require comparable runs and unchanged
required coverage; local timings are not hosted CI verification.

## Resources and evaluation

- [Workflow](SKILL.md)
- [Measurement rules](references/measurement.md)
- [Task cases](evals/evals.json) and [trigger cases](evals/trigger-evals.json)
- [Evaluation plan and status](evals/README.md)

From the repository, run offline content, link, and archive checks with
`uv run --no-project python tools/performance-skills.test.py`. These checks do
not exercise model behavior. Packaged `.skill` archives omit `evals/`; evaluation
links above refer to the source checkout.

Independently written from the CI optimization idea in
[Theo's December 24, 2026 thread](https://x.com/theo/status/2136193768747589704).
No original prompt text is bundled; fixed multipliers and vendor endorsements
are intentionally omitted.
