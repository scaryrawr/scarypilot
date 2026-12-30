# pstack attribution and modifications

This plugin is adapted from
[pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan.
The adaptation originally imported upstream commit
`46125561306434d8a1d7745d540d8932ab0cd2a2` and includes compatible changes
through upstream repository commit
`aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb` (pstack version `0.15.51`).
The latest commit changing the `pstack/` subtree at that boundary is
`aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb`, the content boundary.

The reviewed range starts after
`bb68f2365eceafa0cb2d253112f675acf5f144cc`, the previous reviewed repository
boundary (`0.15.36`, content `c742dd61706fbacc1b95f1a20b7b988cf096ce6c`).
The machine-readable boundary,
ownership rules, and exclusions live in [`upstream-sync.json`](./upstream-sync.json).

The `make-bot-ui` feature remains excluded because it depends on Cursor-only
routines, secret-request cards, and UI behavior. Cursor's `automations/benny`
pack and marketplace logo are also excluded. The upstream
`disable-model-invocation` guard is not carried into Copilot because Copilot
filters guarded skills from its model-facing skill tool.

The original and adapted files are distributed under the MIT License in
[`LICENSE`](./LICENSE).

ScaryPilot changed the integration layer for Copilot and Codex:

- In `4.0.0-copilot.4` and `0.15.51-codex.4`, cleared the remaining repository
  lint warnings in the statechart helpers and tests, restored shorthand `#rgb`
  group-color parsing in legacy chart generation, and rebuilt the bundled
  statechart worker.

- In `4.0.0-copilot.3` and `0.15.51-codex.3`, extracted the runtime verification
  generator and maintenance workflow into the canonical standalone
  `skills/verification-skill/`. Preserved both legacy Pstack entry points as thin
  adapters backed by checked, bundled references and the original MIT notices.
  Runtime installation needs no source checkout or separate skill installation.
  Made delegation optional, retained live evidence and cleanup requirements, and
  separated publication from verification. Upstream changes to these workflows
  must be reviewed into the canonical source rather than overwriting adapters.

- In `4.0.0-copilot.2` and `0.15.51-codex.2`, protected unverified operational,
  risk, and policy guardrails throughout `/no-prose` ablation and pruning,
  including inside documents and skills that lose score comparisons. Added a
  focused eval case and CRLF and native-path regression cases for compiler tests.
- Integrated compatible upstream `0.15.37` through `0.15.51` in
  `4.0.0-copilot.1` and `0.15.51-codex.1`. Added `/reframe` and `/no-prose`,
  Lean 4 proof charts, Windows statechart supervision and CRLF support,
  clearer SANY errors, and hierarchical Mermaid edge fixes. Toolchains stay
  explicit prerequisites, not automatic downloads. The inventory is 61 skills.
  Adopted shorter architect, how, why, reflect, principle, and prose guidance,
  worker.md kickoffs, and controlled eval design. Preserved scoped history,
  real-evidence completion gates, cross-language tests, and source attribution.
  Retired Orchestrate in favor of figure-it-out and removed obsolete prompt
  references and setup roles. Kept the optional ledger, legacy statechart
  conversions, and saved-plan validator. New plans use the shorter format.
  Arena judging now requires a known different vendor and still skips when
  independence cannot be established. Cursor's model defaults, automatic
  model migrations, effort/fast slugs, cloud assumptions, and native
  configuration paths are not copied. Worker instructions cannot override
  repository checks or approval gates. Model-backed evals require explicit
  call/spending approval and external isolation. Retained detailed GitHub
  watcher, gh-stack, freshness, and publication-attribution safeguards where
  upstream's shorter PR playbooks would discard local behavior.
- Added the native Codex manifest in `0.15.36-codex.5` and shared runtime
  adaptation in `3.1.0-copilot.1`. Both manifests discover one `skills/` tree.
  The current Copilot-derived skills and overlapping helpers remain canonical.
  Preserved the Codex-only orchestration store, ledger, and fork-aware frontier
  from the earlier Codex pstack `0.15.36-codex.4` as optional bookkeeping.
  Preserved its legacy statechart conversions under a separate optional
  `skills/statechart/scripts/legacy/` directory, with regression tests and
  mapping-input fingerprints. Neither optional helper replaces the current
  workflow or compiler. Current watcher and compiler sources produce the
  dependency-free Node bundles through the plugin-local build and hash manifest.
  Bundled Commander's license is in `THIRD_PARTY_NOTICES.md`.
  Shared prose describes actions and requires current tool-schema discovery.
  Native model configuration stays host-specific. Agent bodies remain prompt
  references on Codex, not unsupported agent registrations.
  Preserved permission and independent-review gates, isolated writers,
  retained worker identity, scoped history privacy, model-alias omission,
  freshness evidence, and explicit capability gaps. The plan validator accepts
  portable live-worker wording and saved Copilot plans under the same evidence
  rules. This is a local adaptation, not a new upstream provenance boundary.
- Ported compatible upstream `0.15.31`-`0.15.36` in `3.0.0-copilot.1`.
  This is a breaking release. The statechart compiler replaces the old
  `from-spec`/`from-chart` interface with a TLA+ spec, optional view module,
  fresh output directory, Mermaid chart, and report. The old chart-to-spec,
  comparison, PNG flag, and `summary.json` interfaces are removed. Java and
  TLC must already be configured; upstream's automatic mise installation is
  not carried over. POSIX process supervision is explicit, while portable
  compiler/parser tests remain usable on Windows. The separate Pele rendering
  guidance requires existing approved tools, not automatic installation.
  Mechanical spacing follows repository lint. Scoped lint exceptions retain
  upstream's chart-geometry `Shape` names and dynamic decoder lookup tables;
  other compiler rules remain enabled.
- Removed the retired `orch` CLI and its store tests. Orchestrate now uses
  advertised host tools and durable project or session artifacts. Existing
  ledgers are not deleted or rewritten. Retained single-writer isolation,
  verified downstream facts instead of raw report forwarding, explicit
  external-write authority, and current-base integration evidence.
- Added `ketchup-video`, bringing the inventory to 59 skills. Rendering is
  confined to approved scratch storage and does not authorize capture or upload.
  Adopted executable adversarial findings in Interrogate, cross-family-only
  Arena judging with an explicit skip when diversity cannot be established,
  and safe runner fallback. Copilot still supplies default models; no Cursor
  model slugs or host placement fields are assumed.
- Autopilot-stack now means Autopilot-full without merging; only dependent
  PRs stack, and each PR owner remains its only branch writer. Ported proven
  blocking findings, proportionate reverification, goal restatements,
  pre-measurement decision criteria, cache-safe reflection edits, and
  generated TLA+ verification skills' statechart routing.
- Ported fork-aware watcher discovery, deadline-capped polling sleeps, and
  matching inline backtick delimiters in the shared plan validator. The GNU
  transcript-mtime fix does not apply because this adaptation deliberately
  never scans transcripts in its read-only worktree audit. The intermediate
  active-PR orchestration-store fix is superseded by removing that CLI.
- Retained Copilot-owned shell portability, approval gates, current-base CI
  and live/perf receipts, existing contract schemas, and attribution. Did not
  adopt upstream shortcuts that reuse stale integration evidence after base
  movement or assume a cloud runtime, Project store, or Cursor-only tools.
- In `2.2.0-copilot.3`, separated output-folder validation guards to satisfy
  repository lint without changing their behavior.
- Ported upstream `0.15.30` in `2.2.0-copilot.1`, including the statechart
  fixes and helper renames through the content boundary above. Added
  `statechart`, its portable scripts, output-folder model, and upstream
  regression tests. The shipped inventory is now 58 skills. Removed its
  model-invocation guard for Copilot accessibility. Kept the TLA+ and TLC
  workflow, explicit model limits, and real-code replay requirement.
  Adapted scratch paths, artifact replacement, executable mapping review,
  optional image inspection, and permission boundaries. PNG rendering uses
  `npx --no-install` instead of upstream's automatic package installation.
  Java and TLC are optional prerequisites for this skill, not the rest of
  pstack. Repository lint adds mechanical spacing and equivalent collection
  transformations to imported scripts. The existing portable-helper CI job
  provisions Java 21 and checksum-pinned official TLC on Linux and macOS.
  Required model-checking mode fails on missing prerequisites instead of
  silently skipping them. Windows retains the dependency-free subset.
  Accept both legacy and named temporal-property violations from TLC.
  Gate Linux `LD_PRELOAD` fault-injection tests to Linux rather than treating
  successful compilation as evidence that macOS supports the injection.
  Reserve generated state-operator names, decode TLC string escapes, reject
  duplicate parallel captions, and preserve config strings and nested comments.
  Check delegated action guards without treating temporal specs as actions.
  Stories count reported counterexample states rather than claiming exhaustive
  paths. Record generated files in `summary.json` and refuse nested foreign
  entries or symlinks before replacing output. Top-level generated-looking files
  also require inventory membership; older output needs a fresh folder.
  Preserve second-model-only step labels, guards and attribution even when
  their screen endpoints also occur in the current model.
- Added a short Copilot-owned practical guide with generic task prompts,
  scope-preserving follow-ups, and explicit agent-cost tradeoffs. Personal
  history and source quotations are not part of the shipped guide.
- Added evidence-by-default guidance in `2.1.1-copilot.1` as an intentional
  Copilot adaptation, without changing the reviewed upstream boundary.
  Broadened the existing proof principle's description for ordinary code-change
  requests and shared its proportionate completion gate with Feature, Bug fix
  and Refactoring. Added consent-gated runtime replay guidance, independent
  persistence readback, current-build evidence checks, and focused synthetic
  discovery/task evals. This adds no enforcement runtime, automatic capture,
  upload dependency or implicit full poteto-mode workflow.
- Ported compatible `0.15.26`-`0.15.29` changes in `2.1.0-copilot.1`.
  Added `create-formal-verification-skill` and
  `maintain-formal-verification-skill`, wired them into setup, help, recipes,
  and the guide, and increased the shipped inventory to 57 skills. Generated
  skills live under `.github/skills/`. Verifier installation and mutation
  checks respect host approvals and isolated scratch work. Generated-input
  testing is not described as exhaustive proof; maintenance records dirty
  covered code separately from its sync commit.
- Adopted upstream's `/sharpen` prompt-rewrite behavior. It names the expert
  approach, raw sources, methods, and outside check, then returns a prompt
  without executing the task. Retained explicit scope and approval limits;
  unlike upstream, it remains model-callable in Copilot.
- Ported `/ketchup`'s complete waiting-item inventory with per-item evidence,
  recommendation, and risk, without a reply-wide word cap. Retained read-only
  catch-up, scoped history, supported host visuals, and native approval gates.
- Ported premise-testing, legitimate-state root-cause reasoning, idempotent
  reconciliation, and portable instruction trims. Kept the existing
  cross-language test guidance and added the behavior-preserving-refactor
  check. Branded TypeScript values now narrow through a verifying type guard
  instead of a cast. Kept Copilot's explicit swarm sizing, isolation, model
  resolution and evidence acceptance; removed only its redundant report line.
- Updated compatible guide and help content without copying upstream's
  Cursor/Claude installation, Custom Mode, or Origin CLI assumptions.
  Kept stronger local integration and merge-ready verification rather than
  adopting the guide's reduced post-rebase reviewer requirements.
  The new `docs/harness/claude-code.md` and upstream repository's generated
  Claude Code tree are not part of this Copilot package. Existing portable
  skills/scripts packaging and gh-stack safeguards remain unchanged.
- Removed the native extension in `2.0.0-copilot.1` in favor of skills and
  portable scripts. Retired its status/capability tools, receipt/handoff
  services, command, automatic resume injection and journaled pinned swarm.
  Swarms use Task agents without claiming equivalent enforcement. Preserved
  artifact/plan contracts and pure rules, moving the race-resistant confined
  reader into the schema-validation skill's Node scripts. Existing durable
  artifacts are not deleted. This is a local breaking integration change,
  not a new upstream content boundary.
- The remaining native-extension entries below describe prior releases, not
  the current shipped runtime.
- Ported compatible `0.15.16`-`0.15.25` updates in `1.1.0-copilot.1`.
  Added `ketchup`, `in-your-own-words`, and `sharpen`. Ketchup uses supported
  host presentation and existing evidence rather than a companion visualization
  plugin, and routes real decisions to host approval tools. The receiving chat
  remains the poteto-mode runner; delegates read the parent's absolute skill
  path and resolve bundled leaves relative to it.
- Ported review-thread pagination and Code Review Gate handling for
  `ACTION_REQUIRED`, retaining ordinary action-required failures and Copilot
  review-bot recognition. The final merge assessment distinguishes a blocked
  owner-approval gate from failing CI without granting merge readiness.
  The legacy POSIX worktree audit selects an explicit
  or locally detected default base without fetching. Native inspection's
  existing base selection and no-deletion-permission behavior are unchanged.
- Adapted portable prompt simplifications and verification-readiness guidance.
  Kept host model defaults and explicitly configured settings rather than
  importing Cursor effort/fast model slugs. Kept Copilot session-history,
  native confinement, pinned swarms, evidence checks, and approval boundaries.
  Upstream's fence fix is already covered by the shared CLI/native plan rules.
- Mapped the new upstream Agent Plugins v1 root manifest to the local legacy
  Copilot manifest without its `$schema`. Retained PR #110's gh-stack frontier
  and approved-prefix shipping instead of upstream's gh/origin base-chain
  rewrite. Retained stronger base-freshness verification instead of accepting
  disjoint-path, unchanged-patch, or lockfile shortcuts as integration proof.
- Released the breaking gh-stack dependency migration as `1.0.0-copilot.1`,
  independently of the reviewed upstream `0.15.15` content version. The
  capability key is now `ghStack`. Frontier acquisition uses the public released
  gh-stack JSON contract, authoritative GitHub PR lifecycle, and local Git heads.
  Shipping requires an approved verified prefix rather than merge-when-ready.
- Converted Cursor model, subagent, and background-execution instructions to
  Copilot Task conventions.
- Moved generated project skills under `.github/` and pstack's user-level
  configuration into Copilot home.
- Replaced Cursor transcript paths with scoped Copilot session-history tools.
- Replaced dependencies on Cursor-only built-ins and companion plugins with
  Copilot-native tools or project verification skills.
- Added Copilot review-bot recognition to the PR watcher.
- Removed Cursor transcript scanning from the worktree audit.
- Ported upstream's verified multi-PR checklist and added a Copilot-compatible
  plan checker.
- Added a native Copilot extension with versioned projected status, capability
  reporting, structured verification receipts, durable handoffs, plan
  profiles, and read-only worktree inspection.
- Added versioned JSON contracts and trigger evals for Copilot-specific
  workflow surfaces.
- Bundled the `deslop` skill from
  [cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit).
- Added an executable sync checker that validates upstream provenance,
  exclusions, inventory, links, extension registration, and model-callable
  skill metadata.
- Ported compatible `0.15.6`-`0.15.13` changes. Added `benchmark-checklist`,
  `principle-explain-the-number`, `correct`, and Copilot-adapted `poteto-help`
  with prompting and recipe references. Added agent-resistant architecture
  checks and schema-first cast examples. Updated performance playbooks,
  fresh-agent guidance, early PR snapshots, PR headings, and merge-prep
  base-freshness checks. Preserved Copilot's same-task agent messaging,
  read-only retry boundary, pinned swarm inputs, and final receipt audits.
  Model aliases omit `model` for the host's agent default instead of promising
  parent-model inheritance; rejected models no longer trigger guessed
  family substitutions or a separate configuration PR.
- Adapted hourly autopilot audits to available, approved Copilot scheduling
  tools instead of Cursor's `/loop 1h`. The shared plan rules accept hourly
  audits while retaining existing 30-minute plans. Rebuilt the native bundle
  so CLI and native artifact/plan validation use the same rules.
- Applied review corrections in `0.15.13-copilot.1`. Audit cadence must be on
  the audit-tick or status-message line outside code fences. Swarm dispatches
  and retries consistently omit model aliases. Trunk or intended-parent
  movement invalidates integration receipts even for disjoint paths and an
  unchanged patch-id; landing requires fresh CI and required live/perf proof
  on the combined new base and PR head. This deliberately strengthens
  upstream's path-overlap shortcut without changing the upstream boundary.
- Corrected Markdown fence parsing in `0.15.13-copilot.2`. The shared plan
  rules recognize backtick and tilde fences with up to three leading spaces,
  retain the opening delimiter and length until a valid closing fence, and
  keep fenced examples out of cadence and prose validation. Rebuilt the
  native bundle and expanded CLI and native regression coverage.
- Ported the `0.15.14`-`0.15.15` neutral wording for multi-model panels
  (`several` becomes `different` or `more than one`) in the guide,
  `/architect`, `/blast-radius`, and `/poteto-help`. Excluded the Sol removal,
  Opus `xhigh` default slugs, reasoning-budget defaults in `/setup-pstack`,
  and the Cursor model-rule prompt in `/poteto-help`, because Copilot's model
  roles omit `model` by default and its setup differs from Cursor's.
- Updated the guide for prompting, investigation, prototypes, plans,
  verification infrastructure, benchmark evidence, recurring corrections,
  and trust before unattended work. Excluded Cursor Custom Modes shortcuts,
  `/in-cloud`, Cursor Projects/runtime promises, and the Benny automation
  links. Help links target this Copilot adaptation, not Cursor-only docs.
  Kept technical-writing source attributions rather than carrying upstream's
  cosmetic removal of them.
- Ported the `0.15.5` model-rule resolution wording (missing configuration or
  role line omits `model`, `auto`/`inherit-parent` are aliases, rejected slugs
  fall back to the Task default), the retired-role cleanup in `/setup-pstack`,
  the autopilot owner's babysit and own-branch `--force-with-lease` rules, and
  the decision-log run/`start`-row and supersede-don't-edit audit rules. The
  Cursor model slugs, family-prefix fallbacks, and `swarm workers` lane model
  placeholder are not carried.
- Ported the `0.15.2`-`0.15.4` operator-neutral pronoun fix, the swarm skill's
  requirement that workers record verification SHAs and measurement methods
  with a one-retry rule for missing records and an explicit caller-side
  evidence check before accepting native workflow results, the autopilot
  playbooks' split between a code-ready verification round and a final
  merge-ready receipt audit, and the shipping playbook's noise-vs-signal
  patch-id diff check applied consistently across both autopilot modes.
  Excluded the
  accompanying Grok 4.7/Opus 5.5 model-slug renames, the reasoning-budget
  addition to `/setup-pstack`, and the Opus-5.5-tuned instruction trims,
  because Copilot's model catalog and defaults already differ from Cursor's
  and the trims assume a specific upstream model's behavior.
- Migrated the native swarm to Copilot SDK 1.0.16's dynamic workflow API and
  updated its tool instructions while preserving the v1 swarm contract.
- Added the read-only `pstack_validate_artifact` tool for snapshots, receipts,
  handoffs, and plans. Extracted shared JSON validation rules from the
  Copilot-owned schema-validation CLI and kept the existing shared plan rules.
  Preserved `pstack_validate_plan`, its callers, and the standalone validator's
  positional handling. Confined native reads use
  macOS all-component no-follow opens or Linux pinned directory descriptors.
  Unsupported platforms fail explicitly.
  Updated the Copilot-owned schema-validation skill to prefer the native tool
  with a CLI fallback.
  `contracts`, `extensions`, and `skills/pstack-schema-validate` remain
  Copilot-owned in `upstream-sync.json`.
- Removed the canonical Agent Plugins `$schema` selector from the Copilot
  manifest. Copilot's legacy format supports the existing native extension
  paths and root agent and skill fields. The canonical selector gives
  `extensions` a different namespace-based meaning.
- Added optional `inputFiles` pinning to the existing v1 read-only swarm.
  Journaled snapshots record canonical workspace identity and declared
  file-byte digests. Fresh confined reads reject drift before memoized
  workers or aggregate results can be returned. Legacy unpinned calls retain
  their coverage behavior without a freshness guarantee. This does not
  validate factual evidence or change Phase C acceptance.
  Extracted the existing native confined reader for reuse without adding
  runtime writes, subprocesses, or network access. The swarm skill changes
  are a Copilot adaptation of the upstream-derived skill. The native
  extension remains Copilot-owned.

The upstream guide is included with Copilot-specific installation, agent,
automation, path, and verification instructions. Cursor-only screenshots and
unsupported runtime promises are omitted.
