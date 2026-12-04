---
name: audit-guidance
description: Audit a repository's existing agent-facing text, convert mechanically enforceable prose into lints, types, schemas, CI checks, and tests, and optionally prove with a blinded ablation eval which remaining guidance earns its context window. Use only when asked to slim, prune, audit, or justify guidance that already exists. Do not use to create new repository instructions, skills, or agents or to refresh guidance, which belongs to better-init, and do not use to read or explain existing guidance without changing it.
---

# Audit Guidance

Unstructured agent-facing text spends context window on every run. Much of it
restates readable code or states rules a machine could enforce. Convert the
enforceable prose into executable checks, keep only the irreducible judgment,
and prove the remainder earns its place.

Inventory every guidance surface present in the repository:

| Surface | Read by |
| --- | --- |
| Root and nested `AGENTS.md` | Copilot, Codex, OpenCode, Pi |
| `AGENTS.override.md` | Codex |
| `.github/copilot-instructions.md` | Copilot |
| `.github/instructions/*.instructions.md` | Copilot, path-scoped |
| `.github/skills/*/SKILL.md` | Copilot project skills |
| `.agents/skills/*/SKILL.md` | Codex and Pi project skills |
| `.pi/SYSTEM.md`, `.pi/APPEND_SYSTEM.md`, `.pi/skills/`, `.pi/prompts/` | Pi |
| `.github/agents/*.agent.md` | Copilot custom agents |
| `CLAUDE.md`, `GEMINI.md`, `.claude/skills` | Compatibility shims, when present |

Treat architecture and spec markdown as agent-facing when agents actually read
it. Human-facing documentation is out of scope unless the repository feeds it
to agents. Preserve other clients' files and user-authored constraints.

## 1. Inventory

List every agent-facing file with its byte size, then classify each claim:

- **Restates code, types, or manifests** — delete it. A verified command list
  may stay, because agents cannot always infer which scripts matter.
- **Mechanically enforceable** — convert it into a linter rule, compiler or
  type check, schema validation, CI job, or test, then delete the prose.
- **Irreducible judgment** — keep it only if concise.

## 2. Prune and enforce

- Land enforcement first. Verify the new check fires on a real violation
  before deleting the prose it replaces.
- Delete prose only after its check exists. Never leave one rule owned by
  both a check and a paragraph.
- Shrink root instructions to what automated checks cannot catch.
- Delete stale or contradicted guidance instead of rewording it; executable
  sources win conflicts.
- Keep each surviving claim in exactly one owning surface.

## 3. Prove it (opt-in)

Run the ablation only with the user's approval for the model, call count, and
spending. Otherwise skip it and report the phase as `not_run`.

Pre-register before any run:

1. One or two representative real tasks from the repository, with an objective
   rubric and stress tests.
2. A prune rule, for example: drop the larger text set unless its median beats
   the smaller set by at least 2 points.

Then run 3 fresh isolated replicates per condition on clean commits that
differ only in the text under test:

- **A**: full current instructions and skills.
- **B**: domain-only instructions.
- **C**: minimal root instructions only.

Audit transcripts for leaks: verify which files were actually opened instead
of merely present in the system prompt. Grade blinded diffs and built
artifacts only — strip branch names, commit SHAs, and notes — with a separate
judge model and automated probe tests.

## 4. Report and cut

- Report the scorecard: which docs and skills were never opened, and where
  extra text helped or hurt.
- Delete everything that fails the pre-registered prune rule.
- Turn recurring failure modes into tests or lints, not new prose.
- Finish with a brief summary of prose deleted, checks added, guidance kept,
  and the eval outcome or `not_run`.
