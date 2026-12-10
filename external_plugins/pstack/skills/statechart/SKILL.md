---
name: statechart
description: "Check a TLA+ model with TLC or a Lean 4 proof and draw it as Mermaid. Report shortest bug paths for TLA+, and plain-English lemma graphs, proof trees, gaps, failing steps, native code, and custom axioms for Lean 4. Use for /statechart."
---

# Statechart

For host-dependent actions and paths, read [runtime actions](../../docs/runtime-actions.md) first. Discover the host's advertised shell, file, and artifact capabilities and their schemas before invoking them; do not assume a particular editor or tool protocol. Use the host's normal approval flow for commands and writes.

Draw how a TLA+ system moves between states or how a Lean 4 proof works, in the operator's words.

## Run

Use `node <skill dir>/scripts/statechart.mjs` with existing Node 22.18 or later, on POSIX or native Windows. `statechart.mjs`, `worker.mjs`, and `janitor.mjs` are checked-in bundles of the TypeScript compiler; installed users need no npm dependencies or Bun. The TypeScript source and optional POSIX launcher remain available for development. The first positional argument picks TLA+ or Lean 4 mode. `--out DIR` must be new or empty in both modes. Never delete existing output to make room; choose a fresh folder.

### TLA+ models

Work in a user-approved scratch folder outside the repo, write a TLA+ spec and its config there without editing the originals, and run:

```sh
node <skill dir>/scripts/statechart.mjs SPEC.tla [--config FILE] [--view FILE] [--out DIR]
```

Set `TLA2TOOLS` to an existing `tla2tools.jar` (official TLC 1.7.4 recommended), and optionally `JAVA` to an existing Java 11+ binary; otherwise `java` must be on PATH. Nothing is installed automatically. If a runtime, Java, TLC, Lean, or renderer is missing, report the prerequisite and obtain approval before any download or installation. Never silently provision tools with mise, elan, npm, or another manager. `--tactics` applies only to `.lean` files and exits 2 on `.tla` inputs.

Optional earlier `from-spec` and `from-chart` conversion commands remain under `scripts/legacy/`. Read the [helper guide](../../docs/optional-helpers.md#use-retained-conversion-commands) before using them. They do not change this compiler's `report.md` interface or safety contract.

### Lean 4 proofs

Run against a `.lean` file pinned to Lean `v4.34.1`, or a standalone `.lean` file with no `lean-toolchain`:

```sh
node <skill dir>/scripts/statechart.mjs FILE.lean THEOREM [--view FILE] [--tactics] [--out DIR]
```

- `THEOREM` takes a full declaration name or a unique dotted suffix in `FILE.lean`. Unsafe declarations and non-theorem definitions exit 2.
- Point `--out` at a scratch folder outside the repo so charts stay out of your checkout. Without `--out`, output goes to `<short-theorem>-proof` beside `FILE.lean`.
- `--view FILE` applies a plain-English view module to `lemmas.mmd` and `proof.mmd`.
- `--tactics` shows raw Lean tactic lines inside `proof.mmd` boxes.
- `--config` applies only to TLA+ specs and exits 2 on `.lean` inputs.
- Set `LEAN_SYSROOT` to an existing Lean `v4.34.1` installation containing `bin/lean` and `bin/lake` (`.exe` on Windows). The binary must report `v4.34.1`; other pins or versions exit 2. PATH shims and mise are deliberately not invoked, because even a version probe can download a toolchain.
- Elaboration executes package code, and view modules execute arbitrary code at import time. Read and review untrusted files and imports before running them; neither boundary is a sandbox.
- Runs on a Lake package call `lake setup-file` in place. This writes `.lake/` and can create `lake-manifest.json` or build dependencies. Copy the complete package, including already available dependencies, into user-approved scratch space first. Obtain approval before package execution, dependency setup, network access, or writes; if dependencies are missing, stop and report them rather than provision them silently.

## TLA+ workflow

### Write the spec

- Write each rule the operator agrees to as an `INVARIANT`. A rule can check a screen, a result, a stored value, or a message. Add any variable a rule needs, and never weaken a rule to make it hold.
- Write `Next` as a disjunction of actions, such as `YouPressPlay \/ YouPressStop`. Otherwise TLC names every step `Next`.
- A state with no step out breaks `NoDeadlock`, even when it is a valid end state. If an `INVARIANT` or `PROPERTY` already uses `NoDeadlock`, the rule name is `CHECK_DEADLOCK`. Add a no-op end-state action to `Next`, such as `Done == phase \in {"paid", "failed"} /\ UNCHANGED vars`, and label it in `step()`.

### Pick the TLA+ chart

Put the operator's state labels, arrow labels, phases, colors, and title in a `--view FILE` module. Its `state(vars)` export picks the chart shape:

View modules execute arbitrary code, including at import time. Review their code and imports before running, keep them in approved scratch space, and do not treat them as data or a sandbox.

- A string draws a flat chart: `export const state = (v) => (v.paid ? "Paid" : "Paying");`
- An array draws parent states: `export const state = (v) => v.main.split(".");`
- An object draws one parallel region per key: `export const state = (v) => ({ Playback: v.playback, Volume: v.volume });`

Label states with what the operator sees or cares about, such as "Paying" or "Lease held, write pending", without variable names. In `vars`, a TLA+ sequence is an object keyed from 1, so `v.pc[1]` is `pc[1]`. A set is an array.

Export `step(action, from, to)` to label arrows from the TLC action name and the before and after `vars`. Write what the operator sees happen, such as "you press play" or "the connect fails", without code or TLA+ action names. Give two actions the same label when they produce the same chart transition so they share one arrow.

When a step requires a condition, append it in brackets in the operator's words, such as `you press play [while the file loads]`. In a regions chart, omit brackets for other regions. The command adds other-region conditions automatically, such as `[when Offline]`, and custom brackets overwrite them. When an unlabeled value decides the target state, name the outcome in the label, such as "the roster read fails".

The view can also export three optional properties:

- `group(vars)` returns a phase name. A chart state gets no color when its model states belong to different groups.
- `colors` maps each group name to `blue`, `orange`, `purple`, `yellow`, `teal`, `tan`, or `pink`.
- `title` sets the chart heading.

Make `state()`, `group()`, and `step()` depend only on their arguments. The command calls `state()` and `group()` at most once per model state, calls `step()` at most once per step, and reuses those answers for both the chart and `report.md`.

The chart omits steps that stay inside one state label. Split a label when the operator must see such a step.

Aim for 20 arrows or fewer. First coarsen `state()` labels. Merge values that behave alike, and drop details the operator does not need, such as an in-flight call whose return changes nothing. Keep every bug-path state and every mark. Never turn a `breaks` state into `mayBreak` or merge states that break different rules. If the chart is still too busy, return `null` from `step()` for unneeded steps, such as a universal reset or a duplicate arrow. When you hide steps, follow four rules:

- Keep every chart state reachable by arrows from a start state.
- Keep at least one outgoing arrow from every chart state that can step in the model.
- Hide all steps behind an arrow, or none of them, so you do not narrow its condition.
- List the hidden steps in the hand-off.

### Read the TLA+ report

- A state gets `breaks` when every model state behind it breaks a rule, and `mayBreak` when only some do. The Legend lists broken rules per mark and merges multiple rules onto one mark, so state in the hand-off which state breaks which rule. In a regions chart, a state gets a mark when every combination of region states that includes it can break a rule. When a combination can break a rule and none of its states has a mark, every state in that combination gets a mark.
- TLC explores past broken states, so the chart includes post-bug states and an unbounded model can run forever. Keep constants small or add a `CONSTRAINT`.
- With `VIEW` or `SYMMETRY`, TLC collapses equivalent states into one representative. An arrow can point to that representative instead of the state the step reached, and `report.md` notes when it does.
- TLC checks rules on states past a `CONSTRAINT` or `ACTION_CONSTRAINT`, but does not explore them or check them for deadlock. The chart draws a past-bound state only when a shortest bug path ends there, and `report.md` gives that path. TLC also checks rules after steps excluded by `ACTION_CONSTRAINT`, even when another path reaches the next state. The chart draws an excluded step only when a shortest bug path ends with it.
- The command runs TLC with one worker on the config as written. When a rule breaks, it drops that rule and reruns TLC until no rule breaks. Reruns after the first break stop at 100,000 distinct states. If a rerun hits that cap or stops on an error, `report.md` lists skipped rules under "Rules not checked" and the chart leaves them unmarked. Those rules may hold or break. Remove broken rules from the config or shrink the model to check them. Because the cap module changes TLC's variable order, a `PROPERTY` rerun can return a different counterexample.
- `tlc.out` holds TLC's output on the config as written. When the chart omits a broken rule's bug path, `tlc-RULE.out` holds the output of the run that found it. When Java runs with `-XX:+UseParallelGC` and TLC repeats its first warning, `tlc.out` records that warning once because TLC omits the duplicate from `-tool` output.

## Lean 4 workflow

One run elaborates `FILE.lean` once and writes up to four files into `--out`:

- `lemmas.mmd` draws the theorem dependency `flowchart TD`, capped at 60 nodes. Each lemma leads with its docstring summary, clipped on word or clause boundaries, above its short name, and the legend notes `Arrows mean uses`. Solid edges cross compiler auxiliaries only. Dotted `via def` edges cross user definitions, opaques, or inductives. Thick edges trace shortest unproven paths.
- `proof.mmd` draws the proof tree `flowchart TD` when the theorem has tactic steps, capped at 40 blocks. Boxes omit type and binder preambles and strip repeated parent prefixes like `mp.` from nested splits. They translate the standard Lean case tags `mp`, `mpr`, `inl`, `inr`, `zero`, `succ`, `nil`, `cons`, `true`, and `false` into plain English. Without `--tactics`, boxes omit raw tactic scripts and show claims, new local assumptions, invoked lemmas, and outcomes: `Proven`, `Unproven gap (sorry)`, `Failing step`, `Open goal`, or `Depends on unproven gap`.
- `report.md` lists the audit verdict, shortest unproven paths, full axiom list, untruncated hypotheses, goals, and tactic scripts per block, lemma statements, and Lean diagnostics scoped to the target theorem.
- `facts.json` stores `format: 1` JSON from `scripts/lean/Extract.lean`.

### Write a Lean 4 view

Put plain-English titles, claim summaries, group names, and branch descriptions in a `--view FILE` module:

- `title` is a string or `{ lemmas?: string, proof?: string }`.
- `lemma(info)` returns a plain-English string, `{ label, group?, hide? }`, `null` to hide a clean supporting lemma, or `undefined`.
- `group(info)` returns a plain-English subgraph title to replace raw module names, `null`, or `undefined`.
- `branch(info)` returns a plain-English string or `{ label, detail? }` for a proof-tree node. `info` carries stable `id` values like `"root"` and `"root.0"`, plus `goal`, `newHyps`, `tactics`, `lemmas`, `status`, `caseTag`, `rawCaseTag`, `depth`, `isRoot`, `isLeaf`, and `times`. When `times > 1` folds branches with different goals, `info.goal` is `""` and `info.newHyps` is empty.
- `caseLabel(tag, info)` returns a plain-English edge label for a split branch, or `undefined`.

The compiler enforces three soundness rules:

- A view can never hide the target theorem, any node with `sorry` or a failing step, any custom axiom, any native computation node, or any lemma that depends on an unproven gap or axiom. If a view tries to hide one, the command exits 2.
- A view can never change trust classes or turn an unproven branch green. Status classes, red or amber shapes, thick edges, and trust badges always come from Lean facts.
- When a view hides a clean supporting lemma, the compiler bridges transitive dependency edges across it, preserves all axioms so `checkAxioms` still agrees with `Lean.collectAxioms`, and records the hidden count in the chart legend and `report.md`.

### Exit codes and trust boundary

- Exit `0` means a closed proof that uses at most `propext`, `Classical.choice`, and `Quot.sound`.
- Exit `1` means an audit finding: `sorry`, a failing step in the target theorem, an open goal, unchecked native code such as `native_decide` or `Lean.ofReduceBool`, or a custom axiom.
- Exit `2` means invalid arguments, a bad `--view` export or soundness violation, an unsupported Lean pin, a `module`-header file, a missing or ambiguous theorem, or a `checkAxioms` or `checkTree` invariant failure.
- Exit `130` or `143` means `SIGINT` or `SIGTERM` stopped the run, killed the worker process group, and wrote nothing.

Tactic extraction elaborates package code, so Lean charts explain proofs and do not replace a standalone build or axiom verification gate.

## Show the chart

Show `chart.mmd` for TLA+, or `lemmas.mmd` first with `proof.mmd` as an optional drill-down for Lean 4, as `mermaid` code blocks.

For TLA+, the chart budget is 500 states counted by TLC on the config as written. Above 500 states, the command draws only bug paths and writes no `chart.mmd` when no rule breaks. It still checks each rule, and `report.md` gives the state count and each bug path. Shrink the model to draw the whole graph.

Render charts with Pele per `references/render.md` when the operator asks for an image or a chart is too large to read as text. Do not use another renderer unless the operator asks for it.

## Hand off

Give the operator each chart, its Mermaid text, and the command to regenerate the files into a new `--out` folder.

- For TLA+, add one line per bug with the rule, the operator's sentence for that rule, and the numbered path from `report.md`. State what the model leaves out and any steps hidden by `--view`.
- For Lean 4, lead with the plain-English lemma chart `lemmas.mmd` and include `proof.mmd` as an optional drill-down. List each unproven path and the exit verdict from `report.md`, and note any supporting lemmas hidden by `--view`.

When a TLA+ model describes code, replay each bug path against the real code as a test or live repro, one step per action. If a bug does not occur, treat the model as wrong until you prove otherwise.
