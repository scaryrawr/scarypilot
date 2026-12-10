---
name: how
description: Use for "how does X work", code walkthroughs before changing something, and placement / ownership / layering questions ("where should this live", "which package owns this", "is this the right layer"). Explains subsystem architecture, runtime flow, onboarding mental models. Use why for motivation.
---

# How

Explore the codebase to answer "how does X work?" questions. If the scope is ambiguous, state your interpretation and explore. The user can redirect.

Read and explain directly for a small lookup or one continuous trace. When substantial separate context warrants delegation, start one read-only exploration worker with the user's question and this brief, using the current host's advertised worker-launch schema:

> Write an architectural explanation for a senior engineer unfamiliar with this area. Explore the codebase and explain the architecture, runtime flow, ownership, and relevant file locations well enough for them to start working confidently. Do not edit files.

Present the explanation. Light edits to delegated output for clarity or conversation context are fine; do not substantially rewrite it.
