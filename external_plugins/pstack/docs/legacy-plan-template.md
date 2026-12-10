# Legacy verified-stack plan template

Reference for saved plans using the optional `verified-stack` validator profile.
New plans follow the shorter [Multi-phase plan playbook](../skills/poteto-mode/playbooks/multi-phase-plan.md).
This template retains the existing evidence and cadence contract; it does not authorize execution.

````markdown
# <Program> plan

<Under ten lines. What changes, for whom, the rule the program enforces, and the PR ids in order.>

## How to read this

One box is one unit of work. Every box names the evidence that checks it. A nested box is a sub-step of the box above it. Check a box only when its evidence exists, a file, a log line, a screenshot, a recording, a test run, or a SHA. The body is a how-to. The appendices explain and record.

The program runs `pstack/skills/poteto-mode/playbooks/<execution playbook>.md`. <Who merges, and which PR ids are the operator's items that stop at merge-ready.>

Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

## Program checklist

### Arm the program

- [ ] State the protocol and this plan to the operator, then stop. Start execution only on the operator's explicit go.
- [ ] On the operator's go, persist a decision-trail entry with this exact text. "<The plan path, the PR ids in order, the verification rule, who merges, and the done condition.>"
- [ ] Read these from the installed pstack plugin at program start. Re-read them at every tick.
  - [ ] `pstack/skills/poteto-mode/playbooks/<execution playbook>.md`
  - [ ] `pstack/skills/swarm/SKILL.md`
  - [ ] `<project verification skill path or available control tool>`
  - [ ] `pstack/skills/poteto-mode/playbooks/opening-a-pr.md`
  - [ ] `pstack/skills/<each other leaf skill the program uses>`
- [ ] On the operator's go, arm the hourly audit tick with an available and approved session automation, or a bounded timer while the session remains active. Record any inability to wake a closed session. Never leave the cadence to memory.
- [ ] Use this tick prompt, verbatim. "Re-read the execution playbook and the decision-trail objective. Audit the operation against both and fix drift in this tick. Probe every active lane and judge progress by side effects only. Stand down a stuck lane and dispatch its replacement now. Then post a short status message to the operator in chat only when the audit found a tracked change that no earlier status message reported, such as a PR opened, a merge-ready head, a verdict, a merge, a stuck agent and the action taken, a blocker added or cleared, or a decision only the operator can make. Name every such change and nothing else. Do not repeat a table, the merged list, or an unchanged blocker. If the audit found none, end the turn with no reply text. Either way, log this tick's row in the decision trail. The row names the items reported, or none."
- [ ] On the operator's hold or stand-down, send every owner a zero-writes order at once.

### Spawn owners

- [ ] Spawn one owner per PR with the full lifecycle the execution playbook names.
- [ ] Follow this dependency graph. Start dependent work only after its parent merges, or base it on the parent branch when the execution playbook stacks.
  - [ ] <PR id> and <PR id> are independent and first. Both branch from `main`.
  - [ ] <PR id> after <PR id>.
- [ ] Hold the file boundaries. <PR id or class> touches only `<glob>`.
- [ ] Hold the review gate. <PR ids> change an interaction. They wait for the operator's review in chat with screenshots or a recording before merge.

### PR mechanics, for every PR

- [ ] Open the PR ready per **Opening a PR**, unless the user or repository workflow requires a draft. Use the host's built-in PR tool when it supports the exact operation, otherwise the repository's forge workflow. A stack child targets its parent branch.
- [ ] Run the repo's lint and typecheck once before the PR-facing push. Push with hooks on.
- [ ] Run `/deslop` before each commit and `/no-comments` before review.
- [ ] Triage every Bugbot and security-reviewer comment per `../references/bugbot-triage.md`.
- [ ] Rebase onto current trunk, or the intended parent branch for a dependent PR, before the code-ready report and babysit. Keep that merge base in fix rounds. Rebase again only at merge prep, on a merge conflict, on a CI failure from a base change, or when a known concurrent change lands in the same files.

### Verdict and merge, for every PR

- [ ] Run a full swarm once at the code-ready head per `pstack/skills/swarm/SKILL.md`. Repeat it for new behavior, a redesign, or a large new diff. A rebase, conflict resolution, or minor fix gets a single verifier at the new head. A wording-only edit with no changed behavior or executable guidance gets no extra verifier. Include required gate, live, perf, and diff-audit lanes, and keep results provisional until the final receipt audit passes.
- [ ] After the owner reports merge-ready, the root separately audits that report and its final self-proof, CI, and babysit receipts against the reported head SHA and required pass predicates. Missing, stale, or failed evidence blocks acceptance. Repeat this audit for every updated ready report after a rewritten head.
- [ ] Judge every finding by the execution playbook's blocking rule. Clean means every required lane is PASS and the final receipt audit passes, with no demonstrated blocking defect. Record existing base failures separately unless the PR copies or newly reaches them. Park nonblocking follow-ups. A new head needs current evidence under `playbooks/shipping.md`.
- [ ] Record the tested base and head SHAs. Any trunk or intended-parent movement requires fresh CI and required live/perf evidence on the combined new base and head per the base-freshness rule in `playbooks/shipping.md`. A clean merge or unchanged patch-id cannot preserve stale integration receipts.
- [ ] <The merge or handoff rule from the execution playbook, with the patch-id rule from `playbooks/shipping.md`.>

### Boot recipe, for every live lane

Each live lane runs in an isolated worktree or session at the PR head. Drive through the matching project verification skill or available CLI and UI tools.

- [ ] `git fetch origin <head-branch> && git checkout <head SHA>`.
- [ ] <Start the backend and the surface. Wait for ready.>
- [ ] <Deliver input only through the control skill's commands. Name the read-only diagnostics.>
- [ ] Save every evidence artifact to `<evidence path>/<pr-id>/worker-<n>/<slug>`.

## <Task as a verb phrase> (<PR id>)

**Depends on.** <PR id, or None.>

**Files.**

- [ ] Edit `<path>`.
- [ ] Create `<path>`.
- [ ] Delete `<path>`.

**Build.**

- [ ] <One change. Name the symbol and the file.>

**You see.**

- [ ] <One observable result, with the exact log line or screen state.>

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] <Test file and the case it gains.> Run `<command>`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Parallel independent workers at the PR head, per the boot recipe.

- [ ] Lane 1. Regression lane against trunk. Run <the same load-bearing scenario> at trunk and head. If trunk lacks the feature, record that and gate <the behavior the diff adds plus the end state the user waits for>. Save `<evidence artifact>`. Pass when <predicate>.
- [ ] Lane 2. <Scenario.> Save `<evidence artifact>`. Pass when <predicate>.

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. <What is measured at both trunk and head. If trunk lacks the feature, also name the diff-added work and the end-to-end state the user waits for.>
- [ ] Probe. <The command or procedure, run at trunk and at the head, interleaved. Both sides must produce the metric.>
- [ ] Baseline. Record the trunk <value> first.
- [ ] Rule. <Head against trunk, with the number that fails. If the scenarios differ, add absolute budgets for the diff-added work and the user-visible end state instead of an invalid ratio.>

**Review gate.** The operator reviews before merge.

- [ ] Copy lane <n> screenshots or recordings into `<media path>/<pr-id>-review-<slug>`.
- [ ] Post the evidence in chat. Stop at merge-ready. Wait for the operator's click.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] Root's audit of the final merge-ready receipts passes for that head.
- [ ] Bugbot triage done.
- [ ] Rebased onto the current trunk or intended stack parent per the execution playbook. Revalidate lane results under `playbooks/shipping.md` step 3, rerun invalidated lanes, and refresh mergeability, CI, and the final receipt audit before accepting the verdict for the rewritten head.
- [ ] <The owner merges its own PR, or the root appends the PR to the stack and the operator lands it.>

## Close the program

- [ ] Every box above is checked with its evidence.
- [ ] Reply to the operator with the report the execution playbook names.

## Appendix A. Prototype evidence

<Each open question a prototype answered, with the branch, the SHA, and the artifact links. Each question that stays unproven.>

## Appendix B. Alternatives rejected

<Each approach weighed and why it lost.>

## Appendix C. Risks

<Each risk with the PR it lands in and what the owner watches.>

## Appendix D. Links and reading list

<Docs to read before editing. Which PRs get `pstack/skills/how/SKILL.md` and `pstack/skills/interrogate/SKILL.md`. The trail per `pstack/skills/show-me-your-work/SKILL.md`.>
````
