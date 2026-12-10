---
name: arena
description: "Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the losers into it. Use for /arena, 'arena this', 'throw it in the arena', or when one attempt at a non-trivial artifact would lock in the wrong shape."
---

# Arena

For host-dependent actions and paths, read [runtime actions](../../docs/runtime-actions.md) first.

Open a todolist with one entry per phase (Frame, Fan out, Cross-judge, Pick, Graft, Verify) before launching anything.

## Phase A: Frame

Every candidate gets the same prompt, so the prompt is the contract.

1. State the artifact each candidate is producing.
2. Derive the rubric. State what success looks like for *this* task, then turn it into 3-6 concrete gradeable criteria. Concrete: `Adds a --dry-run flag that skips writes`. Vague: `code is correct`. The rubric is the picker's tool in Phase D; candidates only see the task.
3. Pick the runners. Use the `arena runners` line in the pstack model configuration available to this session. If the configuration or that line is missing, spawn three runners and omit explicit model selection. An `auto` or `inherit-parent` entry means to omit explicit model selection and let the host choose the agent's default, not a promise to use the parent model. If the worker-launch action rejects a configured entry before starting, omit explicit model selection for that seat and say so. Never retry a rejected slug or replay a runner that may have written. Drop an unavailable seat and report it. If that leaves fewer than two runners, add default-model runners until there are two, or one when the configured list has one entry. Report replacements and any remaining gap. Spawn more when the arena covers multiple design directions. Same model N times when the work is generation-bound rather than judgment-sensitive.
4. Assign output paths. Each candidate writes to its own location, preferably a git worktree or a candidate-specific directory under the session artifact directory. N candidates writing to the same path is shared mutable state and fails the **separate-before-serializing-shared-state** principle skill test.

## Phase B: Fan out

Spawn all N subagents together using the current host's supported worker-launch action, each with the task, the path to the shared grounding, its own output path, and instructions to produce the artifact and a short rationale naming the alternatives it considered and what it rejected. Use background execution only if the host exposes it.

If a candidate produces no output, proceed with N-1 and note the dropout.

## Phase C: Cross-judge

After all Phase B candidates complete, read the `arena cross-judge pool` line in the pstack model configuration available to this session. Try its concrete, authorized model IDs from a different vendor than the parent's, in pool order. Different families from one vendor do not qualify. Aliases never judge, because the host default does not establish a different vendor. Use only vendor identities the host establishes; never infer the parent model in Auto mode. A rejected slug is not retried. Move to the next eligible entry only after a pre-start model rejection, and surface other errors. If the parent vendor is unknown or no eligible model runs, skip the judge, pick the base alone in Phase D, and report the missing independent judgment. Do not invent a default model pool.

Spawn one general-purpose judge with an explicitly read-only prompt. It sees the rubric and the candidates by path label, scores each criterion, and recommends a base with rationale. Run it alongside the parent's reading in Phase D only when the host supports that. Never spawn it while candidates are still writing.

## Phase D: Pick a base

Read every candidate end to end before picking. Score each against the rubric criterion by criterion, not on holistic feel, and compare with the cross-judge when Phase C ran one. Agreement on the base confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous. Read both rationales before deciding.

Pick the base a future maintainer can extend most easily without breaking invariants. When two feel tied, prefer the cleaner boundary or smaller API, per the Laziness Protocol.

Record the pick and the reason in a short synthesis note alongside the base artifact, including the cross-judge's verdict or why Phase C skipped it.

## Phase E: Graft

Walk each losing candidate once more for what is worth porting into the base, usually one or two things per candidate, not most of it. Fold each graft in by hand, per the **redesign-from-first-principles** principle skill, so the result stays coherent under one mental model. Don't paste mechanically.

Record what was grafted, from which candidate, and what was rejected and why.

If the candidates converge on one shape, that is strong agreement. Note it and ship the consensus shape. No graft is needed. If they wildly diverge, Phase A was under-specified. Reframe and re-run rather than averaging the divergence.

## Phase F: Verify

Verify the synthesized artifact like any other output, per the **prove-it-works** principle skill. If verification finds a problem the arena missed, either Phase A was wrong (re-frame and re-run) or a candidate caught it and you missed the graft (go back to Phase E). Don't paper over it.

## Outputs

One synthesized artifact, with a short synthesis note alongside naming the base and why, the cross-judge's verdict or why Phase C skipped it, each graft with its source candidate, what was rejected and why, any convergence or dropouts, and the verification result.
