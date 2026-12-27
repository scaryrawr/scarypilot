---
name: create-verification-skill
description: "Generate a project-local verification skill that drives your app the way a user does — any language, framework, or platform. Use for /create-verification-skill, \"make a control skill for this repo\", or when a project has no scripted way to prove UI/CLI/service behavior."
---

# Create a verification skill

This is Pstack's compatibility entry point for `verification-skill create`.
The complete workflow is bundled inside this plugin; no standalone installation
or repository checkout is required.

Read [shared rules](../../docs/verification/references/common.md), then follow
the [create workflow](../../docs/verification/references/create.md). Set
`<verification-resources>` to `docs/verification/references/` inside this installed
plugin. The [feature-map example](../../docs/verification/references/feature-map-example/README.md)
is a structure reference, not an executable harness to assume exists.

For subsequent upkeep in Pstack, use `/maintain-verification-skill`.
