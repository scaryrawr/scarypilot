# Performance audit evaluation

Four response-only task cases cover end-to-end speedup bounds, faster errors and
tenant-unsafe caching, fixed-capacity bills, and noisy measurements with an
unbounded-search request. Six trigger cases distinguish runtime work from CI,
agent workflows, and billing administration. All inputs are synthetic and inline.

Task behavior: **4/4 passed**, with **16/16 expectations** manually reviewed.
Native trigger discovery: **6/6 passed**. See the shared [execution configuration
and limitations](../../ci-performance/evals/README.md),
[execution results](../../ci-performance/evals/evaluation-results.json), and
[evaluation policy](../../../tools/skill-evals/README.md).

Grade numeric bounds and usage/cost distinctions against supplied data. Review
correctness, authorization/tenant isolation, limiter evidence, and bounded
execution separately. Retain actual outputs and expectation-level grades; do
not treat successful execution as a passing semantic grade.

Shared offline checks passed: 7 content/link/archive tests and 26 inventory and
manifest tests. Selection reports all ten cases present but excluded by offline
policy. See the [recorded results](../../ci-performance/evals/validation-results.json).
Structural validation alone does not prove an application improvement.

The completed responses calculated the 95.5ms end-to-end bound, rejected fast
403s and tenant-unsafe caching, distinguished a 60% query-count reduction from
an unchanged fixed bill plus cache cost, and declined to claim noisy timings as
a hidden 10x win. All revised explanation-only trigger cases completed with
exact native candidate loads on positives only.

This is a one-run OpenCode smoke evaluation with one candidate advertised per
trigger run. Competing-skill routing, other harnesses, actual runtime benchmarks,
and invoice savings remain **not_run**. No baseline or extra grader-agent calls
were used; complete responses and native traces are retained privately.
