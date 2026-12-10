### Multi-phase or multi-PR plan

**You own the plan, not the code.** The plan is a checklist an owner runs box by box and the operator audits from the evidence. Do not implement.

1. When the change is one or two files with an obvious approach, skip the plan. Say so and stop.
2. Settle empirical questions by prototype per `playbooks/prototype.md`. Ask the operator only about product or preference calls no run can settle.
3. Write the plan in the operator's chosen location or an approved session artifact. Open with what changes, PR ids in landing order, a dependency graph, and each owner's file boundaries. Independent PRs branch from trunk; dependent PRs wait or target their parent. Give each PR checkboxes for dependencies, files, its one change, the observable result, and verification.
4. Tests alone are not sufficient verification. Check unit, live, and perf boxes with evidence proportionate to the claim. Each live box names a real scenario, how to drive it with supported tools, and its pass predicate. A perf claim names its metric, probe, trunk baseline measured first, and failing threshold; mark genuinely inapplicable perf work explicitly rather than inventing measurements. Interaction changes wait for the operator's review before merge. Record base and head SHAs; base movement requires fresh integration evidence, not an unchanged patch-id. Captures and external writes retain separate approvals.
5. Hand back the plan path and stop. Execution starts only on the operator's explicit go under a named execution playbook and merge authority.

The optional `scripts/check-plan.mjs` retains validation for saved legacy checklist profiles. Its [old skeleton](../../../docs/legacy-plan-template.md) is not required for new plans, and the legacy checker does not validate this shorter format.

**Reply:** the plan path, PR dependencies and review-gated set, and what stays unproven.
