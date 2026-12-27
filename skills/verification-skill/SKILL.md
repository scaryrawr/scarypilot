---
name: verification-skill
description: Create or maintain a project-local verification skill and feature map that launch the real app, exercise user-facing behavior, capture evidence, and clean up safely. Use for /verification-skill create, /verification-skill maintain, generating an app-specific verification skill, or auditing an existing verification harness and map. Do not use for merely running checks, formal verification, or fixing product code.
license: MIT
---

# Verification skill

## Select the mode

- `create`: generate and prove a project-specific `verify-<app>` skill.
- `maintain`: reconcile and exercise an existing verification skill and feature map.

Treat the mode as part of the user's request, not a shell command. Infer it from
clear natural-language intent when no argument is supplied. If intent is ambiguous,
ask one focused question before writing; never silently replace an existing skill.
For an unsupported mode, explain the two supported operations without editing.

Read [shared rules](references/common.md), then only the selected workflow:
[create](references/create.md) or [maintain](references/maintain.md). Set
`<verification-resources>` to this skill's `references/` directory. Resolve the
worked feature-map example from that directory, not from the target repository.

The output is a project-local operational skill, not another copy of this
generator. Keep runtime verification separate from model checking and proofs.
