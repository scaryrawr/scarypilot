---
name: poteto-help
description: "Answer explicitly typed /poteto-help requests or help questions about pstack setup, usage, skills, playbooks, and principles. Recommend a prompt without executing it. Not for generic coding, debugging, design, review, or implementation work."
---

# Poteto help

For host-dependent actions and paths, read [runtime actions](../../docs/runtime-actions.md) first.

Answer the user's pstack question, give them a prompt they can send, and link the source. Do not start the suggested work. Help is not consent to spend tokens on a panel or workflow.

If `/poteto-help` carries an implementation request, explain which prompt would start it, then stop. Do not delegate, install or configure anything, mutate files or external systems, schedule work, or invoke an execution workflow. Read relevant skill files as documentation with available read/search tools, not by running their steps. Respect the host's built-in skill and worker tooling; do not substitute another client's tool names or assume unavailable capabilities.

This map routes to files that own the details. Read the relevant file before recommending or quoting it, and prefer its actual instructions over this summary. For user-facing source links, use `https://github.com/scaryrawr/scarypilot/blob/main/external_plugins/pstack/` followed by the path relative to the plugin root. Link the adapted file you read, not upstream client-specific docs. If its public availability is unconfirmed, say so rather than inventing a link.

## Find out what they need

Infer the need from the message and conversation. A named situation goes straight to its section. If unclear and the host supports questions, ask one focused choice:

- Get set up
- Start a task with `/poteto-mode`
- Pick a skill for a situation
- Fix a run that went wrong
- Make pstack my own

In a non-interactive host, state the likely interpretation and answer it without starting work.

Inspect state only when it changes the answer:

- Read only the current host's model mapping as described in setup. If it or a role line is absent, omit explicit model selection and let the host select its default. A missing file does not prove setup never ran.
- For questions about proving app behavior, look for a skill or equivalent runtime harness that launches or connects to the real app, drives user-facing behavior, and checks the result. Read its launch/drive instructions or harness commands rather than trusting a `verify-*` name. A formal-only model-checking, proof, or code-verification skill does not satisfy this runtime check. If that runtime capability is missing, suggest `/create-verification-skill`.
- If no project skill checks a formal property, mention `/create-formal-verification-skill` for a race, invariant, or other case tests rarely reach. If one exists and its covered code changed after its recorded sync commit, mention `/maintain-formal-verification-skill` when the question touches that code. A runtime harness alone is not a formal verification skill.
- Use the current host's advertised tools and the required helper runtimes as authoritative. Unknown is not permission to assume support.

## Get set up

Read the [installation instructions](../../README.md#installation) for the current host. Give instructions, not actions to execute during help. Both native entrypoints use the same skills tree.

Then recommend [`/setup-pstack`](../setup-pstack/SKILL.md) to configure available worker model roles, followed by a small `/poteto-mode` task with a pass/fail check. Setup owns native configuration paths and loading behavior. It configures role models, then offers once each to generate a runtime verification skill and a formal verification skill unless the project already has the corresponding check. Each offer is optional and requires acceptance before starting.

The host may support natural-language skill triggers as well as typed skill names. Setup is not the only naturally invokable skill, and installation is not authorization to execute every workflow. The [README](../../README.md) and [guide page 1](../../docs/guide/01-setup.md) own installation and capability details.

For inventory or version questions, read the current README and [`plugin.json`](../../plugin.json) instead of treating this routing table as the complete inventory.

For cost questions, explain that independent workers and panels add model work. Choose lower-cost available models only where they meet the quality bar, reduce panel entries, and reserve heavy playbooks for work that needs them. `auto` and `inherit-parent` both omit explicit model selection; the host selects its default. Neither guarantees the parent model, fewer tokens, or a cheaper run.

The plugin supplies skills and scripts, not a native command, automatic resume
hook or status service. Read a supplied handoff or scoped session history
explicitly. Running a deterministic helper directly does not require a model;
asking an agent to interpret its output still uses the agent.

## Start a task with `/poteto-mode`

`/poteto-mode` matches a playbook, copies its steps into the supported todo list, and invokes the needed skills. Recommend a goal and a check for done, not a hand-written skill sequence. Read [`references/prompting.md`](references/prompting.md) when wording a prompt. [Guide page 2](../../docs/guide/02-poteto-mode.md) has examples.

Follow-ups can be short while the conversation holds the task and playbook. Do not promise a sticky Custom Mode or a keyboard shortcut. Start each new task with `/poteto-mode`; say "new task" when changing subjects, and invoke the skill again if the workflow drifts.

The playbooks use the `poteto-agent` custom agent only when the current worker-launch action advertises it. Select the exact advertised worker role, which may be plugin-qualified. Otherwise follow the skill's documented supported worker fallback. Do not invent a model ID, agent name, background mode, or cloud parameter the host schema does not support.

## Pick a skill

Default to `/poteto-mode` for non-trivial work that needs its discipline. Name a focused skill when the user wants a narrower outcome or more scrutiny. Read it before recommending it, and give one example prompt.

| The user wants to | Skill |
|---|---|
| Do non-trivial work with rigor | [`/poteto-mode`](../poteto-mode/SKILL.md) |
| Check the goal and underlying problem before starting | [`/in-your-own-words`](../in-your-own-words/SKILL.md) |
| Get a prompt rewritten deeper, not bigger, before sending it; return the prompt without doing the task | [`/sharpen`](../sharpen/SKILL.md) |
| Learn the expert terms and neighboring-field concepts for a problem, with checked sources and a rewritten description | [`/reframe`](../reframe/SKILL.md) |
| Know how code works or where code should live | [`/how`](../how/SKILL.md) |
| Know why code is shaped this way or where a choice came from | [`/why`](../why/SKILL.md) |
| Understand a change or subsystem plainly | [`/teach`](../teach/SKILL.md) |
| Catch up on recent work from available history | [`/recall`](../recall/SKILL.md) |
| Catch up on this chat since their last message, with every waiting item listed and decidable from the reply alone | [`/ketchup`](../ketchup/SKILL.md) |
| Catch up with a short subtitled slide video and waiting calls as text | [`/ketchup-video`](../ketchup-video/SKILL.md) |
| Prove what a small diff could break elsewhere | [`/blast-radius`](../blast-radius/SKILL.md) |
| Settle types and module boundaries before implementation | [`/architect`](../architect/SKILL.md) |
| Compare attempts at one brief and graft the best parts | [`/arena`](../arena/SKILL.md) |
| Cover independent slices or declared race arms | [`/swarm`](../swarm/SKILL.md) |
| Have adversaries break a change or design and retain only rerun-proven findings | [`/interrogate`](../interrogate/SKILL.md) |
| Fix a bug test-first when a cheap local test exists | [`/tdd`](../tdd/SKILL.md) |
| Apply TypeScript rules | [`/typescript-best-practices`](../typescript-best-practices/SKILL.md) |
| Remove AI-generated code slop | [`/deslop`](../deslop/SKILL.md) |
| Strip comments with a reviewer that didn't write them | [`/no-comments`](../no-comments/SKILL.md) |
| Clean AI tells from prose | [`/unslop`](../unslop/SKILL.md) |
| Write docs, RFCs, READMEs, or PR prose to a standard | [`/technical-writing`](../technical-writing/SKILL.md) |
| Hear the last reply in plain words | [`/bro`](../bro/SKILL.md) |
| Give agents a repeatable way to drive the app | [`/create-verification-skill`](../create-verification-skill/SKILL.md) |
| Audit a verification skill and feature map | [`/maintain-verification-skill`](../maintain-verification-skill/SKILL.md) |
| Formally verify a race, invariant, or other property tests rarely reach | [`/create-formal-verification-skill`](../create-formal-verification-skill/SKILL.md) |
| Bring formal verification back in line with changed code and distinguish drift from bugs | [`/maintain-formal-verification-skill`](../maintain-formal-verification-skill/SKILL.md) |
| Chart a TLA+ model's rule breaks or a Lean 4 proof's dependencies, steps, and unproven gaps | [`/statechart`](../statechart/SKILL.md) |
| Vet a measured performance number | [`/benchmark-checklist`](../benchmark-checklist/SKILL.md) |
| Validate a pstack snapshot, receipt, handoff, or plan contract | [`/pstack-schema-validate`](../pstack-schema-validate/SKILL.md) |
| Run a large change or work to review after stepping away | [`/figure-it-out`](../figure-it-out/SKILL.md) |
| Keep and audit a decision trail | [`/show-me-your-work`](../show-me-your-work/SKILL.md) |
| Configure models per worker role | [`/setup-pstack`](../setup-pstack/SKILL.md) |
| Capture personal working habits in a mode skill | [`/automate-me`](../automate-me/SKILL.md) |
| Turn session lessons into approved skill edits | [`/reflect`](../reflect/SKILL.md) |
| Prevent repeated repository mistakes | [`/correct`](../correct/SKILL.md) |
| Replace enforceable agent-facing prose with checks and evaluate the remaining text through approved blinded ablation | [`/no-prose`](../no-prose/SKILL.md) |
| Find their way around pstack | `/poteto-help` |

For a missing table entry, read the installed skill's frontmatter and route by its description. Do not recommend a skill that is not installed. `principle-*` skills are covered below.

Close calls:

- `/how` explains mechanics, `/why` explains reasons, and `/teach` combines and explains the evidence.
- `/arena` repeats one brief and grafts the best parts. `/swarm` partitions coverage or races declared arms and aggregates one report.
- `/architect` sketches two shapes directly; large or contested designs route to `/arena`. Ask explicitly to review the design before implementation.
- `/interrogate` challenges a diff. `/blast-radius` proves a safety assumption outside it.
- `/recall` rebuilds topic context across available history. `/ketchup` covers only this chat since the user's last message. Session pickup resumes one specific branch or session.
- `/in-your-own-words` checks understanding without starting work. `/sharpen` returns a rewritten prompt with an expert approach, raw sources, methods and an outside check; neither executes the task or authorizes implementation.
- `/figure-it-out` designs a rigorous run, including program-scale work formerly handled by Orchestrate. Autonomous run drives one task to a finish condition.

Both `/deslop` and `/pstack-schema-validate` are bundled in this shared pstack adaptation. The validation skill's Node CLI checks one selected workspace artifact without running artifact contents or reading evidence paths. Its confined reader requires macOS or Linux and rejects unsupported platforms rather than falling back to an unconstrained read. Valid structure is not proof of behavior, freshness, or permission to act.

`/statechart` needs Node.js 22.18 or later. TLA+ checking also needs Java 11
or later and the TLC jar selected by `TLA2TOOLS`; Lean proofs need the existing
Lean toolchain selected through `LEAN_SYSROOT` as described in the skill. It writes charts and a report to a
new or empty folder. Images use an already available approved renderer per
the skill's rendering reference. Missing dependencies do not authorize installation. A model finding
needs real-code replay. For a short starting workflow, use
[Use pstack for a focused task](../../docs/guide/quick-start.md).

Swarms use the current host's independent workers, with explicit scope and evidence
checks. Writing workers need separate worktrees. Read-only briefs do not enforce
tool permissions or provide journaled input pinning. If those guarantees are
required and unavailable, report the limit instead of claiming equivalence.
Do not launch workers from help.

## Playbooks and principles

Playbooks are step lists inside `/poteto-mode`, not slash-command skills:

- "babysit this pr" or "check on pr 123" selects Babysit. Status-only requests do not start its fix loop. It stops at merge-ready; merging needs an explicit request and Shipping.
- "land the stack" selects Shipping.
- "take over this branch" selects Session pickup.
- "pause safely" selects Pause safely.
- "full autopilot on this queue" selects Autopilot-full. "autopilot, don't merge" selects Autopilot-stack; only genuinely dependent PRs stack.
- "run the eval playbook" selects Eval.

Read the Playbooks section of [`poteto-mode`](../poteto-mode/SKILL.md) for the full map. [Guide page 6](../../docs/guide/06-verify-and-ship.md) covers PR work. The Orchestrate playbook is retired; use `/figure-it-out` for program-scale work. The optional ledger remains bookkeeping, not a coordinator runtime.

For PR-tool questions, read [Opening a PR](../poteto-mode/playbooks/opening-a-pr.md). Prefer a matching built-in creation or update tool only within its actual repository, branch, base, and PR scope. Do not claim it supports retargeting or readiness changes unless its schema does. Unsupported operations use the available forge workflow under the tool's scope and failure instructions. Open ready unless the user or repository requires a draft, and never change an intentional draft without approval.

pstack has no separate planning skill. Asking `/poteto-mode` for a multi-phase plan selects the [Multi-phase plan playbook](../poteto-mode/playbooks/multi-phase-plan.md), which writes the plan and does not implement it. Prototypes or `/architect` settle empirical design questions first. Host plan modes and approval surfaces are separate capabilities, not plugin promises.

Long program plans retain a persisted decision-trail objective and specify hourly audits. Audits use available approved session automation or a bounded timer while the session is active; neither guarantees a closed session can wake. The shared validator accepts both new hourly and legacy 30-minute audit plans. Explain those limits without configuring a timer, automation, or execution run from help.

Principles are one-rule skills. `/poteto-mode` reads and cites those it applies. Users can steer with a name, such as "apply prove it works. show me the real output", or explicitly invoke `/principle-<name>`. [Guide page 8](../../docs/guide/08-principles.md) lists them.

## Fix a run that went wrong

| Symptom | Advice |
|---|---|
| The style stopped applying | Invoke `/poteto-mode` again with the goal and constraints. Don't promise sticky mode support. |
| A question became the last task's next step | Say "new task" and "don't change any code yet". |
| A model choice had no effect | Check the current host's loaded mapping and supported worker model catalog. Follow setup's native loading instructions. |
| Runs cost more than expected | Reduce panels and review role models. Aliases alone don't guarantee savings. |
| A skill didn't load | Invoke it explicitly, and check its installed frontmatter. The host may also support natural-language triggers; loading is not guaranteed by a path alone. |
| Parallel agents overwrote each other | Give writing workers separate worktrees, ports, and outputs. Use cloud sessions only if this host exposes them. |
| An overnight run moved but finished nothing | Give it a pass/fail predicate, working verification, and an authorized wake mechanism if the host has one. |
| The reply claims success from a green build | Ask for the real command, flow, stored value, or profile. |
| A resumed report may be stale | Read the supplied handoff or scoped prior trail, then verify inherited evidence at the actual revision before acting. |

[`references/prompting.md`](references/prompting.md) has one-line steers. [Guide page 10](../../docs/guide/10-recipes-and-pitfalls.md) has pitfalls and recipes.

## Make pstack my own

- `/automate-me` drafts a personal mode skill from accessible history.
- `/reflect` proposes skill changes from one session for user approval.
- `/correct` changes the repository to prevent repeated mistake classes.
- `/poteto-mode write a skill for <workflow>` selects the authoring playbook; Eval tests the change blind.
- Fix a misbehaving skill in its own PR, not hidden inside feature work.

[Guide page 9](../../docs/guide/09-make-it-yours.md) covers these.

## Reply

Lead with the answer. Give at most one example prompt in a code block, adapted from [`references/recipes.md`](references/recipes.md), then a public link to the adapted source you read. Installation may need its two command lines in one block. Keep it short unless the user asks for the whole map. State unavailable or unconfirmed capabilities plainly, and stop without executing the suggestion.
