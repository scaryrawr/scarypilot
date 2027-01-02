# Design mode

An interactive, portable skill for exploring UX before implementation. It maps
the flow first, presents 3-4 distinct visual takes for one screen at a time,
hones the selected direction with the user, saves an approved mockup and handoff
spec, and only then moves into implementation.

The whole app or multi-screen flow is never designed in one pass. Each round is a
small, reviewable decision tied to the user's actual flow order.

## Prerequisites

Use a host supporting directory-based Agent Skills and the tools needed to write
and preview local files. This skill bundles no dependencies, native tools, hooks,
MCP servers, or image generators. Mockups default to self-contained HTML/CSS/SVG,
so a browser opens them without a build step. If preview or capture is
unavailable, the skill creates the files and labels the visual check unverified.

## Installation

Install the skill directly with GitHub CLI or the Skills CLI:

```sh
gh skill install scaryrawr/scarypilot design-mode
npx skills add scaryrawr/scarypilot --skill design-mode
```

To try this working copy before publication, run from the repository root:

```sh
gh skill install . design-mode --from-local
```

For a project installation, install the complete folder at
`.agents/skills/design-mode/`, including `SKILL.md`, `README.md`, `references/`,
and `evals/`. Avoid duplicate copies in the same host.

## Usage

Invoke `design-mode`, then describe the UX you want to explore:

> Use design mode. I want to redesign onboarding for our team-invite app before
> we build it. Help me break down the flows and start with the first screen.

> Show me 3-4 takes for the workspace setup screen. I want concise options with
> clear tradeoffs, not the whole flow at once.

> I like take B. Keep the single-column form, but make the primary action clearer
> and reduce the emphasis on the workspace name.

> The approval flow is approved. Save the mockup and handoff spec, then start
> implementing it in the app.

The agent confirms the flow map, keeps each round to the current screen, stops
where approval is needed, and saves the final project under `design/<flow-slug>/`
unless the project already has a design location. Nothing in production code is
changed until the approved mockup is saved and the user asks to implement.

## Resources and validation

- [Skill workflow](SKILL.md)
- [Facilitation questions and edge cases](references/facilitation.md)
- [Mockup and handoff contract](references/mockup-contract.md)
- [Task cases](evals/evals.json) and [trigger cases](evals/trigger-evals.json)

From a checkout with Skill Creator available, run the deterministic validation:

```sh
uv --version
uv run --no-project python "<skill-creator-dir>/scripts/quick_validate.py" skills/design-mode
```

Replace `<skill-creator-dir>` with the installed Skill Creator directory. The
model-backed task and trigger evals are inventoried but not run by default. They
require separate model, spending, permission, and external-isolation approval
under the repository's eval policy; listed cases are not evidence of executed or
graded behavior.
