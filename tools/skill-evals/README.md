# Skill evals during PR work

Run affected-skill selection without waiting for a separate eval request.
Selection does not make model calls. It identifies behavioral coverage that
the agent must run after approval or report as unrun.

## Select affected coverage

Use the intended PR base, not a guessed default branch. Local selection includes
committed changes since the merge base, staged and unstaged edits, and untracked
files. It does not fetch or modify Git refs.

```sh
node tools/skill-evals.mjs select --base <intended-PR-base>
node tools/skill-evals.mjs check --base <base-commit> --head <head-commit> --json
```

Explicit `--head` requires that revision to be checked out, with no tracked edits
or untracked eval inputs. Otherwise validation would read different files than
the reported commit.

Use `--output <new-file>` to save the complete JSON report outside the checkout.
The file must not already exist. Repeat selection after relevant edits.
`check` and `select` perform the same structural validation and never execute a
model. The different names distinguish CI checks from ordinary agent work.

The report includes selection reasons, missing evals, excluded cases, and the
maximum proposed calls for one repetition with no baseline. `model: null` and
`monetaryLimit: null` mean unapproved, not unlimited. The report never grants
execution approval.

Skill-local Markdown, scripts, references, and fixtures select that skill.
Plugin-wide inputs select the plugin's skills. Root agent guidance, marketplace
registration, and eval-tooling changes select all skills for a coverage review.
Pstack sibling routing is declared in `policy.json`. Add explicit shared
dependencies when another skill starts relying on shared rules. Selection must
not silently omit consumers of a changed rule. Unsupported cases remain visible
but do not run automatically.

Added skills without cases appear as `missing_evals`. Removed and renamed skill
paths appear in `removedSkills`. Read both sides of a rename when reviewing
coverage. The current inventory validates JSON, skill names, assertions, fixture
existence, and fixture confinement. It rejects symlinks and flattened fixture
name collisions.

## Obtain model execution approval

The Copilot policy admits the pixel-art and skill-creator pilots below. Other
suites need a reviewed execution policy and, where necessary, an independent
grader. This is a restricted pilot, not coverage
for all skills. Anti-Slop's hook-feedback experiment remains its existing
`plugins/anti-slop/evals/run.mjs` command and requires separate approval.

Before model execution, present the selected prompts and fixtures, the model and
provider, the maximum calls, repetitions, baseline arms, timeouts, and the spending
allowance. Approval of a code change does not approve inference spending. Until a
standing policy is configured, ask for approval before the first paid call.
Missing authentication, unsupported CLI features, or unavailable model entitlement
is an execution error, not a negative trigger result.

The checked-in helper subset comes from the locally Copilot-adapted skill-creator.
It does not depend on a developer's installation path. Its provenance manifest,
Apache-2.0 license, and modification notice live in `skill-creator/`. Do not replace
it with stock upstream without checking the Copilot changes.

Run the helper entrypoints with `--help` for their execution and grading options.
Keep the output workspace outside the repository, such as the conversation's
artifact directory. Do not point an agent at a real checkout for these runs.

After explicit model and spending approval, and only inside the isolated
environment described under the pixel-art pilot, example bounded commands are:

```sh
python3 tools/skill-evals/skill-creator/scripts/run_eval.py \
  --eval-set skills/pixel-art/evals/trigger-evals.json \
  --skill-path skills/pixel-art \
  --workspace <private-artifact-directory> \
  --query-index 0 --query-index 5 \
  --model <approved-model> --approved --max-calls 2 --timeout 120 \
  --auth-env <approved-exported-token-variable>

python3 tools/skill-evals/skill-creator/scripts/run_harness_eval.py \
  --evals skills/pixel-art/evals/evals.json \
  --skill-path skills/pixel-art \
  --workspace <private-artifact-directory> \
  --case-id 1 --case-id 4 \
  --model <approved-model> --approved --max-calls 2 --timeout 120 \
  --auth-env <approved-exported-token-variable>
```

Each command above proposes two CLI invocations, not two provider requests.
One agent invocation can make multiple model requests. The CLI token variable
must be chosen explicitly from `COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, or
`GITHUB_TOKEN`. The runners do not copy a stored account, personal CLI
configuration, or arbitrary environment variables into the fresh CLI home.
Omitting `--auth-env` leaves authentication unconfigured. Do not set up new
credentials merely to make an eval run.

### Pixel-art pilot

`skills/pixel-art` has nine description-trigger cases and four task cases.
The task runner pins the complete reviewed task JSON by SHA-256; changing its
prompts, fixtures, or assertions requires a fresh execution-policy review.
Case 1 can write only `outputs/index.html`, `outputs/palette.json`,
`outputs/art-brief.md`, and `outputs/README.md`. The game must be self-contained.
Cases 2-4 are response-only and receive only skill and view tools.
No candidate gets command execution, image generation, network tools, browser
tools, installations, or live MCP servers.

Run this pilot only in a disposable external container/VM with a copied skill
and runner, fresh per-call homes, no host checkout/home/credential-store mounts,
and only the explicitly approved Copilot authentication token. Container
preparation may install its pinned client and evaluator dependencies before
inference; this does not authorize candidate installations or host changes.
Check the real client's version, available flags, and isolation before spending.
Do not silently substitute a different model or provider after an auth or
entitlement error.

Task execution initially writes `grading.json` with every semantic assertion
ungraded (`passed: null`, status `not_run`). Successful process completion and
permitted file writes are not task passes. Review the retained response,
artifacts, and actual tool events against the exact assertions. Execute
agent-authored game code only in a separate disposable sandbox without the
inference credential or other secrets. Use real gameplay and visual evidence
where applicable; document unavailable checks and do not infer them from prose.
Retain independent grades and evidence privately, without committing traces.

Select reviewed case IDs and query indexes with the commands above. Running
every case once with no baseline proposes 13 CLI invocations,
not 13 provider requests. Approval must name the exact model, timeouts, spending
allowance, and authentication source. A per-case subprocess limit does not
replace a cumulative batch budget. Do not retry failed attempts until green.

The task runner rejects task suites outside these two pinned pilots. `scripts/grading.py` only
verifies persisted grades: a run passes only when every assertion and execution
check is explicitly true, so pending pixel-art grades stay `not_run`. Review the
`limitations` and `execution_checks` fields in every `grading.json`.

## Copilot skill-creator task pilot

The approved Luna experiment compares the pre-edit skill against the revised
skill on task IDs 1, 4, and 5, with IDs 2 and 6 reserved for confirmation. Each
arm uses the same pinned `skills/skill-creator/evals/evals.json` and fixtures,
one repetition, `gpt-6-luna`, and a 180-second invocation deadline. Up to two
candidate revisions yield at most 16 invocations across tuning and confirmation.
The spending allowance is $5; invocation limits and timeouts are not a monetary
hard cap. Record actual usage and stop for review if usage is missing or the
remaining allowance cannot cover another run. Never silently substitute models.

Build the disposable image with `tools/skill-evals/skill-creator.Dockerfile`.
It pins the Node image and Copilot 1.0.130-9. Use no host home, checkout,
credential-store or Docker-socket mounts; copy only reviewed runner, skill and
fixture files into the container. Run as the unprivileged `node` user, with
capabilities dropped, no privilege escalation, bounded CPU/memory/PIDs, and
private writable temporary files. Retrieve the existing GitHub CLI OAuth token
in the supervising process without displaying it, supply it as `GH_TOKEN` to
the inference process only, and do not persist it in Docker configuration,
artifacts, or the user's configuration. This is reuse of the existing login,
not approval to create credentials. Delete the container after copying private
artifacts out. Do not execute candidate-authored code.

The runner admits only task IDs 1, 2, 4, 5, and 6. IDs 1 and 2 can write the
eight exact paths under their respective `outputs/csv-normalizer/` and
`outputs/redundant-skill/` trees enumerated in `creator_outputs`; all other
cases are response-only. Candidate tools are skill loading, view, and those
exact file writes. Built-in MCPs, custom instructions, memory, plugins, shell,
network tools, and installations are not enabled. Traces must prove the exact
candidate loaded and the requested model completed without retries. Retain all
attempts. An execution/evidence error stops the batch for diagnosis.

Use the existing task runner with explicit `--case-id`, `--model gpt-6-luna`,
`--approved --max-calls 1 --timeout 180 --auth-env GH_TOKEN`, one invocation at
a time. Compare separately copied baseline and candidate skill paths, not the
runner's no-skill arm. New skill revisions need a new copy, source hashes and
iteration; do not overwrite prior artifacts. Independent review must grade the
exact assertions and execution checks; successful file creation is not a pass.

This establishes file-only authoring and review behavior, **not** native trigger
discovery, helper execution, or an end-to-end nested model-evaluation loop.
Packaging task 3 requires command execution and remains excluded. Nested model
runs remain prohibited even if the candidate skill requests them; prompts in
this pilot explicitly withhold that approval. Keep those limitations in reports.

## Separate Pi skill-creator trigger pilot

`run_pi_skill_creator.py` is a distinct, opt-in native Pi pilot; it does not
change the pinned Copilot runner or the coverage selector's Copilot policy. It
admits exactly trigger indexes 0, 1, 4, and 5 for `skills/skill-creator`, one
repetition, no baseline, and Pi 1.10.0 with local oMLX model
`Qwen4-35B-A3B-oQ6h-ngram-mtp`. The separate pilot policy pins the skill,
trigger set, and both fixtures by SHA-256. The revision case receives the
visible Markdown `SKILL.md` fixture; the CSV near-miss receives the explicitly
reviewed `sample.csv` fixture. The CSV exception applies only to this pilot,
not the pinned Copilot trigger runner's Markdown-only policy.

Each case uses a fresh project, isolated Pi home, no context files, discovered
extensions, MCP, prompt templates, or themes, and only the read and list tools.
One explicit pilot guard extension checks tool paths before execution, rejects
Pi path aliases, and requires existing canonical paths within the project. Its
initialization is verified before the prompt. The Python trace validator applies
the same conservative policy to both live and recorded events. The find
tool is disabled because Pi may try to download its `fd` dependency when absent.
Pi's `--approve` is scoped to the disposable project. A macOS sandbox blocks
project writes, private-home and unrelated temporary reads, and networking
except local oMLX port 8000. System and Homebrew runtime files remain readable;
this is not a claim of zero IPC or a complete operating-system boundary. The
local oMLX key is used only via a scrubbed environment and is not retained.
The host-side idle check disables HTTP proxies and redirects. A durable
per-case marker records a prompt submission before it is sent, so interrupted
invocations remain counted in the summary.
The sandbox grants Pi's executable bundle, not its neighboring documentation
or examples; a control verifies that those files are blocked.
Candidate discovery, description, and selected model must be acknowledged
before each prompt. Model-free controls check private reads, symlink escapes,
candidate and fixture writes, and local-network restrictions. Raw native
traces and stderr remain in the private artifact directory.

Run model-free preflight in a new private workspace first. After explicit
approval of this policy, prompts, model, fixture files, and four invocations,
run the same command with a *new* workspace and replace `--preflight-only` with
`--approved --max-calls 4`. Each invocation has a 120-second deadline; retries,
compaction, and baselines are disabled. An infrastructure or evidence error
stops the batch. One invocation may make multiple provider requests.
If the first case stopped with an error and the other three never started,
fresh approval may authorize `--remaining-after <prior-summary.json>
--approved --max-calls 3` in a new workspace. This only runs indexes 1, 4,
and 5, never retries the first case, and records the combined invocation count.
The runner records an exclusive claim beside the prior report so the same
remaining cases cannot be resumed twice from that report.

```sh
python3 tools/skill-evals/run_pi_skill_creator.py \
  --preflight-only --workspace <new-private-artifact-directory> \
  --work-root <private-disposable-work-directory>
```

Only a completed successful read of the exact candidate counts as a trigger.
Incomplete traces, unexpected tools, outside-project access attempts, and
provider errors are errors, not passing negatives. One run is a smoke test;
it does not establish trigger stability or prove task compliance. The pilot
records Pi's configured model identity, not independent server-side attribution.

## Interpret the evidence

Trigger cases use natural requests and test whether the candidate skill is
loaded. They do not prove that the skill's body is correct. Task cases explicitly
instruct the model to use the skill. They test compliance after loading and do not
prove discovery. Report the two results separately.

Task outputs use the existing skill-creator layout with `eval_metadata.json`,
per-run transcripts and timing, `outputs/`, and `grading.json`. Assertions need
evidence in actual outputs or tool events. A claimed action in a final answer is
not evidence that the action occurred. No grade or an incomplete grade means the
behavior has not passed. Do not treat a successful subprocess exit or a generated
file's existence as the behavioral verdict.

Use these statuses consistently:

| Status | Meaning |
| --- | --- |
| `passed` | The intended execution and every required assertion completed successfully. |
| `failed` | Complete evidence contradicts a required behavioral assertion. |
| `error` | Execution, evidence parsing, isolation, or grading was invalid or incomplete. |
| `not_run` | Approval, supported tools, reviewed cases, or grading is still missing. |
| `not_applicable` | The diff selected no applicable behavioral work. |

Do not retry until green. Keep every attempt. One run is a smoke check, not a
stability guarantee. Repetitions expose variance and consume additional calls.
For a base-versus-head claim, hold prompts, fixtures, assertions, CLI, model, and
tool policy constant. Record their hashes and actual model identity. A no-skill
baseline measures a different question and can be contaminated by personal
skills unless discovery is isolated.

The current helpers are not blinded organic-workflow experiments. Explicit-load
task prompts reveal the requested skill. Do not expose grader assertions to the
candidate or optimize descriptions against the same cases during a regression
check. Description optimization remains separate.

Trigger prompts that refer to existing guidance must declare that input with
`files`, using the task format's skill-relative `evals/files/` paths. The trigger
runner accepts only visible Markdown files and copies them to the scratch root
under their basenames, without changing the query or adding a skill-load hint.
Fixtures are checked before any inference, hashed, retained, and read-only.
Missing fixtures or failed reads remain execution errors, not passing negatives.

## Keep Copilot execution restricted

These are trusted, offline file-oriented runs. A disposable directory is not a
credential or network sandbox. `--allow-all` is not containment.

Only reviewed file tools and skill loading belong in this pilot. Do not enable
shells, network tools, personal plugins, live MCP servers, remote exports, screen
capture, installs, uploads, ADO writes, or merge tools to make an excluded case
pass. Fixture MCP configuration is input data, not configuration to activate.
Skills requiring sibling skills or native extensions remain unrun until those
dependencies have a reviewed execution policy.

The runner places the model's actual working directory in a separate temporary
tree, outside the artifact directory's ancestors. Merely changing `HOME` does
not prevent ancestor `.agents/skills` discovery. The trace must show only the
candidate and CLI built-in skills, with every MCP server disabled. Built-in
skill descriptions remain visible, so this is not a zero-other-skills baseline.
Loading any skill other than the staged candidate invalidates the evidence.
The scratch tree is copied into the private run snapshot and then removed.

Task cases allow only the output paths listed in the pixel-art policy above.
CLI versions
using `apply_patch` and versions using `create` or `edit` are admitted. Patch
events are checked for the same exact paths. Deletion and move operations are
not supported. Unsupported CLI flags, tools, event types, or missing discovery
events are errors, not negative trigger results.

Preserve raw traces and stderr privately for diagnosis. Traces can contain
prompts, generated code, reasoning, or sensitive content. Never commit them.
Obtain approval before uploading model evidence externally. Missing usage is
unknown, not zero. Output character counts are not token counts. Call limits and
timeouts do not establish a monetary hard cap.

## Run credential-free checks

```sh
node --test tools/skill-evals.test.mjs
python3 -m unittest discover -s tools/skill-evals/skill-creator/tests -v
```

The PR workflow runs these contracts with fake model results and validates the
inventory at the PR head against its explicit base. It uploads only a coverage
report. It receives no model credential and makes no inference calls.

A green `Skill eval coverage` check proves structural checks passed. It does not
prove skill behavior passed. Hosted model execution and behavioral branch
protection are deferred. Do not add `pull_request_target` checkout of PR code
beside credentials as a shortcut.
