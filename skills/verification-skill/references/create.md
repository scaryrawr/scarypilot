# Create a project verification skill

Follow the shared rules in `common.md`. `<verification-resources>` is the
directory containing this workflow and `feature-map-example/`, whether loaded
from the standalone skill or Pstack's bundled compatibility resources.

## 1. Interview the repository

Infer these from source and documentation before asking the user:

- **Surface:** what does the user touch: web, CLI/TUI, desktop, mobile, service,
  or library? Identify the primary surface and other relevant entry points.
- **Run:** the documented launch/build command, dependencies, ports, environment,
  test authentication, migrations, and seed data.
- **Drive:** existing browser tests, PTY helpers, HTTP recipes, debug ports, or
  other harnesses. Prefer existing project tooling over a new generic harness.
- **Observe:** screenshots, accessibility snapshots, transcripts, response bodies,
  logs, exit codes, persisted values, or other observable side effects.
- **Isolate:** whether separate instances can use distinct ports, profiles, and
  data directories without disturbing a user's session.

If the unchanged app cannot build or reach a usable state, report the blocker
before claiming a proven generated skill. Verification scaffolding is allowed
only when authorized, clearly labeled, and removed by cleanup; do not silently
repair product code or install missing dependencies to finish generation.

## 2. Generate concrete instructions

Write `<project-skills>/verify-<app>/SKILL.md` with a matching kebab-case `name`
and a description naming the app, surface, and trigger. Fill instructions from
observed project facts, without unresolved placeholders or fictional helpers.
Include:

- **Launch:** exact build/start/connect commands and a usable-readiness signal,
  including required migrations and seed data. For a short-lived CLI/TUI, build
  once and start each drive in its own isolated session. Include teardown.
- **Doctor:** a read-only check of the instance's identity, revision, owned port,
  data directory, and test authentication. A process answering HTTP is not enough
  while initialization is still running.
- **Drive:** real selectors/commands and entry points. Prefer accessible names,
  stable test handles, routes, and prompt strings over coordinates or tab order.
- **Evidence:** where proof lives, which action/result pair to capture, and how
  to observe relevant side effects and failures. Use mocks only at an explicit
  external boundary, and disclose what remains unverified.
- **Cleanup:** teardown only owned instances and scratch state. Preserve evidence.
- **Helpers:** document invocation and prerequisites for every bundled helper;
  executable scripts must actually be runnable by the documented method.

## 3. Seed the feature map

Create `features/README.md` and one file per identified user-facing feature.
Start with the primary three to five features when that fits the app, and record
the remaining coverage instead of pretending the seed is exhaustive. Consult
`<verification-resources>/feature-map-example/` for structure, not literal app
commands to copy.

Each feature starts with a title and user-visible description, then these four
H2 sections in order:

1. `Sub-features`
2. `How to get to it (user POV)`
3. `Driving it with <harness>` with the actual harness name
4. `Gotchas`

List relevant entry points, preconditions, stable handles, actions, and observable
end states. Missing seed data or prerequisites belong in the map; do not weaken
a journey because it cannot currently run.

## 4. Prove the generated instructions

When execution is authorized, follow the generated skill itself: launch, doctor,
drive one mapped feature through a real entry point, capture its evidence, and
clean up. Confirm the proof artifacts still exist after teardown. Fix defects in
the generated skill/harness and clean up every failed iteration too.

A generated skill that has not completed this run is a **draft**, not a proven
deliverable. If execution is unavailable or unauthorized, report `not_run` and
the precise blocker without claiming success. If a stand-in environment was used,
list its extra setup and which real-target prerequisites remain unverified.

## 5. Hand off

Report the generated location, covered surfaces/features, launch and drive proof,
surviving artifact locations, cleanup, and remaining gaps. Route future upkeep
to `verification-skill maintain` or Pstack's existing maintain entry point when
using that publication. Suggest a cadence only when requested.
