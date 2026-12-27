# Verification skill evaluation

Six response-only task cases cover concrete creation/draft status, ambiguous mode,
source-only maintenance, product regressions, proof lost in cleanup, and a serial
fallback without automatic publication. Eight trigger cases distinguish these
operations from ordinary check execution, formal proofs, product fixes, and CI
optimization. Inputs are synthetic and inline; no private repository is required.

Model-backed task execution, grading, and native trigger discovery: **not_run**.
The performance-skill evaluation approval does not cover this different prompt
set. Future model execution follows the repository's
[evaluation policy](../../../tools/skill-evals/README.md), with reviewed prompts,
model, call/spending limits, candidate permissions, and external isolation.

Offline validation checks frontmatter, paths, attribution, deterministic resource
sync, stale/foreign-file rejection, and self-contained Pstack adapters. Native
installation smoke checks verify discovery without inference where supported.
They do not establish actual generated-app verification or model compliance.

Pstack's two compatibility entry points each have a focused response-only routing
case in their own `evals/evals.json`. Those model-backed cases are also `not_run`.
The shared resource tests, not duplicate workflow bodies, establish packaging
parity between standalone and installed-plugin paths.

## Recorded offline results

[Validation results](validation-results.json) record 38 passing focused tests,
the full repository test command, targeted and repository lint, Pstack builds and
freshness, upstream sync checks, and isolated OpenCode/Codex discovery without
model calls. The OpenCode smoke copied only the standalone skill and the two
Pstack adapters/resources into a network-disabled container; native built-in
skills were distinguished from the three project skills. Codex installed five
plugins and discovered 64 skills in a temporary home.

These checks establish packaging and discovery, not model compliance or an
executed generated verification journey. All 16 behavioral cases remain `not_run`.

From the repository:

```sh
node --test tools/verification-skill.test.mjs
node external_plugins/pstack/tools/verification-resources.mjs check
node external_plugins/pstack/tools/pstack-sync.mjs check
node tools/skill-evals.mjs select --base main
```
