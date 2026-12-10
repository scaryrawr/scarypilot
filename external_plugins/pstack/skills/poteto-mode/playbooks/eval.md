### Eval

**You own the experiment design. Plan, blind, run, synthesize.** Scale the design to the change: skip full evals for mechanical fixes, and use only the controls that can change the merge decision.

**Non-negotiables for blinding:**

- No `eval`, `test`, `judge`, `experiment`, `rubric`, `score`, `compare`, `benchmark`, `candidate`, or `arena` in any directory, file, or prompt the candidate sees.
- The candidate prompt looks like an organic user request. State the goal, not the meta.
- No chain-eliciting cues. Don't ask the candidate to list which skills, principles, or files they applied. Ask for design notes generally and grade chain-following from code shape, not self-report.
- Sanitize directory and slug names. Use project-shaped names a user might pick.
- Don't tell the candidate other candidates exist.
- The judge can know it's judging but sees outputs by sanitized label only, never by model name.
- Comparing two variants: one judge scores both sets in a single pass on one scale, blind to which set each output came from. For pairwise judging, swap A/B order across two passes (count order flips as ties) to cancel position bias, and check whether winners are simply longer (verbosity bias).

**Steps:**

Before any model-backed execution, obtain approval for prompts and fixtures, models/providers, maximum calls, repetitions, baseline arms, timeouts, spending, and agent permissions. Run only in a disposable, externally isolated environment without private files or unrelated credentials. A temporary working directory is not a security sandbox. Respect repository concurrency limits and report unrun or ungraded behavior as `not_run`.

1. **Frame and preregister.** Freeze the variants, tasks, grading checks, exclusion rule, and promote threshold before running. Pair the variant against an unmodified control arm on identical `(task, model)` cells. Add a negative-control task when the edit could over-trigger or bloat unrelated work. For multi-part edits, run an ablation (minimal subset or leave-one-out) so dead clauses do not ride along. Define deterministic behavioral checks first; write a 3-6 criterion rubric only for subjective dimensions a judge must score, and hold both back from candidates.
2. **Set up sanitized environments.** Per-candidate working dir with the variant in place. Plant any context an organic task would have: a project skeleton, the skills the candidate would naturally read.
3. **Author organic prompts.** Use what a user would type without leaking what is measured. Pilot the baseline once to rule out ceiling or floor effects before scaling up.
4. **Run the approved candidates and trials** per the **arena** skill's Phase B and the repository's concurrency limits. Each works in its own sanitized environment with the same prompt per `(task, model)` cell. Use at least two independent trials per cell when stochastic variance could change the verdict. Report spread or `pass^k`, and call gaps inside noise inconclusive. Dispatch-only helpers use the host default or an explicitly configured supported model, not an assumed upstream model ID.
5. **Grade deterministically first, then use one blinded judge** from another known vendor per the **arena** skill's Phase C. Skip the judge when deterministic checks decide the outcome. It sees sanitized outputs and the subjective rubric, never model names.
6. **Verify adherence and contamination from session evidence, not self-report.** Query only the assigned candidate's session through the host's scoped history action when available. Confirm the treatment opened the variant and the control never read sibling variants, git history, or other runs. Citing a principle is not reading it, and reading it is not applying it. If evidence is unavailable, mark adherence unverified. Report intention-to-treat totals over all assigned runs before any per-protocol slice when dropouts or non-adherence occur.
7. **Read every candidate output yourself** end to end. Compare to the judge's verdict. Disagreement means a model is biased or the rubric is ambiguous. For human-read prose or judgment, include blinded baseline-versus-variant pairs for the operator to judge directly. Synthesize.

**Reply:** variant under test, checks and rubric, per-candidate notes, judge's verdict (if run), blinded pairs (when prose or judgment matters), your synthesis, and a recommendation for whether to promote, trim, or reject the variant.
