# Workflow timing and resource evidence

Represent tool calls as intervals. Calculate occupied tool time from their
union, not the sum when calls overlap. Dependency chains and resource limits
determine which improvements can shorten the task. Do not attribute gaps to
model latency unless model timestamps identify them; gaps can include approval,
queueing, user pauses, network, and unrecorded work.

Example: two independent calls both run from second 0 to second 10. They consume
20 summed tool-seconds but occupy 10 wall-seconds. Reducing only one to 2 seconds
leaves that batch at 10 seconds because the other still takes 10 seconds.

State the unit and scope for resource values: per-process peak RSS is not total
machine peak memory, and CPU percentage conventions differ by platform. Measure
available memory, swapping, CPU utilization, I/O wait, and load where supported.
Without these values, propose collection rather than diagnose RAM exhaustion.

Estimate concurrency from the tightest measured CPU, memory, I/O, and provider
constraint. Leave headroom for the host and other workloads; validate with a
small bounded batch. Do not extrapolate per-worker memory linearly when sharing,
cache growth, or task size makes it invalid. Do not change limits or stop other
work without authorization.

Pair before/after tasks with equivalent outputs and validations. Separate cold
and warm runs, successful and failed tasks, and workload sizes. Report median,
range, count, and uncertainty. Faster failures and fewer completed checks are
not valid performance wins. A historical trace can identify a lead; it does not
by itself verify a proposed fix.
