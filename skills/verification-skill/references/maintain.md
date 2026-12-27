# Maintain a project verification skill

Follow the shared rules in `common.md`. Audit a project-local runtime verification
skill and its feature map; do not maintain product code or substitute formal
verification for real user-path coverage.

## Scope and outcomes

Locate the existing skill by reading its launch/drive instructions and feature
map, not merely matching `verify-*`. If several plausible targets remain, ask a
focused question. If none exists, report the gap and suggest `create`; do not
create one as an unrequested fallback.

Only edit the target verification skill's own directory, feature map, and owned
harness scripts. A product regression is reported, not repaired or hidden by
changing documentation during this pass.

Finish with one accurate outcome:

- **clean:** all mapped features received source and live coverage; no corrections.
- **changed:** proven skill/map/harness corrections, with coverage gaps disclosed.
  Publish at most one PR only if separately authorized.
- **blocked:** required coverage or safe completion is unavailable; name the gap.

## 1. Reconcile the index

Read the feature index and all feature files. Correct missing, extra, duplicate,
or obsolete entries when source evidence supports the change. Do not infer that
a removed navigation link means the underlying feature should be deleted.

## 2. Review every feature against source

Cover each mapped feature's actual entry points and behavior. Record a concise
summary, source citations, likely drift, and a live-verification recipe. Inspect
recent changes for missing user-facing surfaces; require a concrete source path
before adding one.

Use bounded read-only workers only when delegation is authorized and available;
otherwise perform the same source pass sequentially. Workers never edit files
or drive the app. Reconcile overlapping recipes into as few app states as useful,
while preserving every mapped feature's required coverage.

## 3. Run the live pass

When authorized, one coordinator follows the target skill's launch model and
drives every mapped feature. Long-lived apps may share one owned instance;
short-lived CLIs/TUIs use fresh isolated sessions as documented.

Maintain these invariants across successful and failed attempts:

- Doctor before the first drive, on fresh instances, and after surprising behavior.
  A healthy process with a wedged UI needs a reset or relaunch, not hopeful retries.
- Preserve captured evidence across every cleanup and verify it still exists.
- Clean up what the run started when it is no longer useful. For a shared instance,
  remove owned residue without killing the shared process.

A doctor failure caused by skill drift can receive one justified skill/harness
repair and re-drive. Do not retry blindly or repair product code. A genuinely
unreachable feature needs its exact attempted route and prerequisite recorded;
it is not a pass. Missing prerequisites in the map are documentation drift.

If live execution is unavailable or unauthorized, source review alone cannot
yield `clean`: finish `blocked` with live checks `not_run`. Complete cleanup and
retain existing evidence even when a later feature blocks completion.

## 4. Classify and verify corrections

- Wrong or missing user-facing instructions: doc/map drift; correct under scope.
- Working behavior the harness cannot drive: harness gap; repair owned helpers.
- Actual broken product behavior: product regression; report it without changing
  the product or rewriting the map to call it expected.

Re-drive every corrected harness/recipe before calling it proven. A correction
that cannot be exercised remains unverified; report `blocked` when required
coverage is incomplete. Final teardown follows the last verification drive,
including re-proofs, and evidence must survive it.

## 5. Report or publish when authorized

Report the outcome, each feature's source/live coverage, confirmed drift,
unreachable prerequisites, corrections, surviving artifacts, cleanup, and pending
checks. No PR is needed for `clean` or `blocked`. For `changed`, prepare or publish
one focused PR only within authorization; do not merge automatically. Keep raw
run notes outside the repository unless the user requested them as a deliverable.
