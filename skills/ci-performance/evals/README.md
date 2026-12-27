# CI performance evaluation

Four response-only task cases cover critical-path arithmetic, omitted work,
cache/queue confounders, and a draft report with conflicting time/cost metrics.
Six trigger cases include runtime and agent-workflow near misses. All input data
is synthetic and inline; no repository, credentials, live CI, or bills are needed.

## Results

Task behavior: **4/4 passed**, with **16/16 expectations** manually graded against
complete responses and native traces. Native trigger discovery: **6/6 passed**
on the current self-contained queries. Across all three performance skills,
**12/12 tasks**, **48/48 task expectations**, and **18/18 triggers** passed.
See [execution results and input hashes](evaluation-results.json).

Use the repository's [evaluation policy](../../../tools/skill-evals/README.md).
Selection and offline validation make no model calls. The hardened Copilot runner
currently admits only its pixel-art pilot; these cases need a separately reviewed
execution policy, not reuse of that approval.

## Execution configuration

The completed runs used one repetition, no baseline, one worker, and a 120s
deadline per invocation. Fresh Linux containers contained only the reviewed
candidate skill/reference and configuration, without host mounts, personal
skills, or live MCP servers. Only the active approved Copilot credential was
imported through stdin, and every container was removed afterward.

OpenCode **2.6.7** used `github-copilot/gpt-6.1-sol`, standard offering, with a
$10 cumulative catalog-price cap. Model and rates were checked before each
invocation; every inference request checked model identity, request size and the
4096-token output cap, and reserved a conservative maximum against the durable
ledger. Reservations used $3/M input, above the catalog's $2/M input and $2.50/M
cache-write rates, and $10/M output. Retries, WebSocket inference, compaction,
and auxiliary title inference were disabled.

Only candidate skill loading and reads of that skill/reference were available.
Native traces confirmed completed tool events, exact skill IDs, successful final
responses, and unchanged protected input hashes. Task prompts explicitly loaded
the skill; trigger prompts did not include skill-load hints or assertions.

The parent session reviewed each complete task response against all expectations
and retained supporting excerpts. No additional grader-agent calls were made.
This is a one-run smoke evaluation, not a stability or incremental-benefit claim.
Competing-skill routing with all three candidates advertised, other harnesses,
and actual hosted CI optimization remain **not_run**.

## Offline results

All three skills pass frontmatter validation. The shared content/link/archive
suite passes 7 tests, and the existing inventory/manifest suites pass 26 tests.
Affected-skill selection against `main` reports three skills, zero missing evals,
and all 30 cases excluded by offline policy. Supported JSON formatting and
`git diff --check` pass. See [recorded results](validation-results.json).
None of these results is a semantic task grade or native trigger result.

## Approved execution results and repair

[Execution results](evaluation-results.json) retain all 30 passing current cases
and the invalid original trigger attempt. In total, 31 CLI invocations produced
64 native inference requests; OpenCode reported **$0.2847582** of catalog cost.
The conservative request guard reserved **$6.120817** against the $10 limit.
Neither number is an observed invoice or subscription charge. Raw traces, complete
responses, and per-assertion grades remain in the private evaluation workspace,
not the repository. All disposable containers were removed.

The original trigger error was an eval-design problem: the requests implied a
repository/history/service was available, but the approved environment contained
only the skill. All trigger queries now ask for explanation or planning without
repository inspection or live access. No expected outcome or explicit skill-load
hint is added. The invalid attempt is preserved separately from the evaluated
revised query. Three zero-inference startup preflight errors were also retained;
the controller now consumes the server's native readiness event and keeps its
stdio connection open rather than racing startup.

The corrected 26-case batch completed after the user's instruction to proceed.
The four previously passed CI tasks were retained without rerunning. Missing
repository/history inputs were fixed in the eval design, not by widening tools
or changing the skill bodies to satisfy the tests.
