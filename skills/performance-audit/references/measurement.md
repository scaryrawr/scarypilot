# Runtime and cost measurement

Write the claim before collecting comparison data: metric, unit, workload,
environment, and scope. Profile in separate runs; instrumentation changes timing.
Use production-like builds, flags, pools, transaction settings, and realistic
data. A debug-vs-release comparison is not an algorithm improvement.

Check physical and end-to-end bounds. If a helper accounts for 5% of a request,
making it infinitely fast removes at most 5% of request latency: the maximum
speedup is `1 / 0.95`, approximately 1.053x. A 10x helper speedup gives
`1 / (0.95 + 0.05 / 10)`, approximately 1.047x overall, assuming no other changes.
Verify work happened inside the timed region: awaited calls, consumed lazy
results, correct response status/body, rows/bytes processed, and error counts.

Alternate baseline/candidate runs when practical; report count, median, range,
and warmup/cache conditions. Use enough repetitions for the observed variance
within an approved budget. Compare p95 only with sufficient samples, not five
request timings. Keep latency, throughput, CPU, memory, and successful work
distinct; a change can improve one and worsen another.

For cost, calculate billable operations, bytes, compute time, or capacity at
the provider's actual rates and billing model. Per-request cost reduction may
not lower a fixed-capacity bill. Include cache/storage charges and operational
overhead. Missing rates or invoice access means dollar savings are unknown;
report usage reductions and clearly labeled scenarios instead.

Check equivalence beyond happy paths: cache misses/expiry, tenant boundaries,
large inputs, empty inputs, errors/retries, and concurrency relevant to the fix.
Keep unavailable tests `not_run`; a green benchmark is not proof of application
correctness. If no limiter or trustworthy outputs can be established, the
performance verdict is inconclusive, even when a timer improved.
