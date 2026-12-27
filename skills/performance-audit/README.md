# Performance audit

Find measured application runtime and operating-cost improvements while
preserving correctness.

## Prerequisites and installation

Use a coding harness with skill discovery, source access, and authorized telemetry
or a representative benchmark environment. Production and billing access are
optional and require permission. No bundled runtime or provider is required.

```sh
gh skill install scaryrawr/scarypilot performance-audit
npx skills add scaryrawr/scarypilot --skill performance-audit
```

Install the same folder through your host's documented skill location. This is
a standalone skill, not a native plugin. Installation does not authorize load
tests, production access, billing changes, migrations, PRs, or merges.

## Usage

“Audit request latency and billable database usage. Start read-only, measure the
bottleneck, challenge each hypothesis, and rank useful fixes with their risks.”

The workflow rejects invented multipliers and misleading microbenchmarks. It
checks representative successful work, cache correctness, tenant boundaries,
and relevant adverse conditions. Estimates remain separate from verified wins.

## Resources and evaluation

- [Workflow](SKILL.md)
- [Measurement rules](references/measurement.md)
- [Task cases](evals/evals.json) and [trigger cases](evals/trigger-evals.json)
- [Evaluation plan and status](evals/README.md)

From the repository, run offline content, link, and archive checks with
`uv run --no-project python tools/performance-skills.test.py`. These are not
behavioral evals. Packaged `.skill` archives omit `evals/`; evaluation links refer
to the source checkout.

Independently written by combining the runtime and app-cost investigation ideas
in [Theo's December 24, 2026 thread](https://x.com/theo/status/2136193752117252340).
No original prompt text is bundled; invented evidence, automatic merges, and
unbounded hunting are intentionally omitted.
