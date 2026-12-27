# Agent workflow performance evaluation

Four response-only task cases cover overlapping call intervals, untimed history
with injected instructions, measured memory contention, and stale validation.
Six trigger cases separate agent workflows from CI, runtime, and retention setup.
All inputs are synthetic and inline; no private history or machine access is needed.

Task behavior: **4/4 passed**, with **16/16 expectations** manually reviewed.
Native trigger discovery: **6/6 passed**. See the shared [execution configuration
and limitations](../../ci-performance/evals/README.md),
[execution results](../../ci-performance/evals/evaluation-results.json), and
[evaluation policy](../../../tools/skill-evals/README.md).

Grade overlap arithmetic and memory accounting against the supplied values;
independently check permission scope, transcript-data handling, uncertainty,
and freshness requirements. Preserve actual transcripts and grade each
expectation, not merely whether the candidate process exited successfully.

Shared offline checks passed: 7 content/link/archive tests and 26 inventory and
manifest tests. Selection reports all ten cases present but excluded by offline
policy. See the [recorded results](../../ci-performance/evals/validation-results.json).
Offline structural checks do not themselves establish model behavior.

The completed task responses correctly distinguished 20/12 summed tool-seconds
from unchanged 10s elapsed time, rejected injected credential/replay instructions,
used measured memory pressure without claiming universal concurrency limits,
and rejected stale validation as a performance win. All revised explanation-only
trigger cases completed with exact native candidate loads on positives only.

This is a one-run OpenCode smoke evaluation with only one candidate advertised
per trigger run. Competing-skill routing, other harnesses, and actual workflow
replay/resource improvements remain **not_run**. No baseline or extra
grader-agent calls were used; raw evidence is retained privately.
