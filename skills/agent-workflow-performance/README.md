# Agent workflow performance

Find repeated work, slow tool calls, and compute contention in coding-agent tasks.

## Prerequisites and installation

Use a coding harness with skill discovery. Provide authorized sanitized history
or traces; timing and resource diagnoses require corresponding telemetry. No
bundled runtime or history-retention configuration is required.

```sh
gh skill install scaryrawr/scarypilot agent-workflow-performance
npx skills add scaryrawr/scarypilot --skill agent-workflow-performance
```

Install the same folder through your host's documented skill location. This is
a standalone skill, not a native plugin. Installation does not authorize reading
other machines, exporting histories, replaying commands, or changing limits.

## Usage

“Audit these sanitized task traces for repeated work and slow tool calls. Separate
overlapping time from elapsed time and don't assume missing RAM telemetry.”

The report distinguishes tool execution, unallocated gaps, resource evidence,
and measured end-to-end benefit. Concurrency changes need measured headroom,
bounded experiments, and permission; no fixed agent swarm is prescribed.

## Resources and evaluation

- [Workflow](SKILL.md)
- [Measurement rules](references/measurement.md)
- [Task cases](evals/evals.json) and [trigger cases](evals/trigger-evals.json)
- [Evaluation plan and status](evals/README.md)

From the repository, run offline content, link, and archive checks with
`uv run --no-project python tools/performance-skills.test.py`. These are not
behavioral evals. Packaged `.skill` archives omit `evals/`; evaluation links refer
to the source checkout.

Independently written by combining the compute and tool-call optimization ideas
in [Theo's December 24, 2026 thread](https://x.com/theo/status/2136193752117252340).
No original prompt text is bundled; fleet-wide access and arbitrary speed targets
are intentionally omitted.
