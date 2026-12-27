# CI measurement

Use timestamps and the dependency graph to distinguish queueing, execution,
setup, and steps. With unlimited runners, serial job durations sum along each
dependency path; the longest path bounds execution wall time. Real runner limits,
setup, and scheduling may make observed wall time longer. For matrix jobs, expand
the graph rather than treating the matrix as one serial job.

For duration B before and A after:

- Percent reduction: `(B - A) / B * 100`, only when B is positive.
- Speedup: `B / A`, only when A is positive. A 50% reduction is a 2x speedup.
- Execution time saved over 30 days: `(B - A) * comparable_run_count`.
- Runner-minute savings: sum billed job minutes before minus after, multiplied
  by comparable run count. Do not substitute wall-time savings.
- Monetary savings: compute before/after billed usage per runner class using
  actual rates, minimums, rounding, included allowances, and discounts. Include
  storage, transfers, subscriptions, and migration costs where relevant. Label
  projections as estimates, not observed invoice savings.

Example: build 4m, then test 8m and lint 2m in parallel gives an ideal 12m critical
path and 14 total runner minutes. Splitting tests into two 4m shards after build
gives an ideal 8m path but still 14 total runner minutes, before shard overhead.
That is a 33.3% execution reduction, not a runner-cost reduction.

Use several runs per side; do not prescribe ten full suites regardless of cost.
Agree a run budget and alternate sides where practical. Compare identical
workloads, runner classes, dependencies, and cache conditions. Record cache-hit
and cache-miss cohorts separately. A difference smaller than variation is no
measurable improvement. Do not present local timing as a hosted CI result.

When a candidate skips work, verify why the work is unnecessary for each event
and input class. Count executed tests, checks, and generated artifacts. The
fastest run is invalid if required work did not happen.
