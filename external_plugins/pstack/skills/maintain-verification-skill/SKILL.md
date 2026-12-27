---
name: maintain-verification-skill
description: "Periodic pass that keeps a project's verification skill and feature map honest: source review per feature, one coordinator driving every feature, and at most one authorized PR of proven corrections. Use for /maintain-verification-skill or \"audit the verify skill\"."
---

# Maintain a verification skill

This is Pstack's compatibility entry point for `verification-skill maintain`.
Read [shared rules](../../docs/verification/references/common.md), then follow
the [maintain workflow](../../docs/verification/references/maintain.md). Set
`<verification-resources>` to `docs/verification/references/` inside this installed
plugin. These resources ship with Pstack; no other installed skill is required.

If no project verification skill exists, report the gap and suggest
`/create-verification-skill`; do not create one as an unrequested fallback.
