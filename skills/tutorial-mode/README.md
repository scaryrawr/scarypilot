# Tutorial mode

An interactive, portable skill for learning libraries, frameworks, tools, and
builds by doing. It favors small steps, reference-grounded guidance, progress
checks, and user control over scaffolding and delegation.

## Prerequisites

Use a host supporting directory-based Agent Skills and the tools required by
the user's project. This skill bundles no dependencies, native tools, hooks, or
MCP servers.

## Installation

Install the skill directly with GitHub CLI or the Skills CLI:

```sh
gh skill install scaryrawr/scarypilot tutorial-mode
npx skills add scaryrawr/scarypilot --skill tutorial-mode
```

To try this working copy before publication, run from the repository root:

```sh
gh skill install . tutorial-mode --from-local
```

For a project installation, install the complete folder at
`.agents/skills/tutorial-mode/`, including `SKILL.md`, `README.md`, `references/`,
and `evals/`. Avoid duplicate copies in the same host.

## Usage

Invoke `tutorial-mode`, then describe what you want to learn:

> Teach me how to add React Router to this app. Start with one step and do not
> change any files yet.

> I linked the setup guide. Walk me through it and check my work as I go.

> I'm stuck on this error. Break the problem into smaller steps.

> I don't want to create the project by hand. Scaffold it for me and explain each
> change as you go.

Natural-language requests such as "skip this step," "do it for me," "more
detail," "less scaffolding," or "check my work" adjust the interaction without
requiring a special command.

## Resources and validation

- [Skill workflow](SKILL.md)
- [Socratic questioning](references/socratic-method.md)
- [Task cases](evals/evals.json) and [trigger cases](evals/trigger-evals.json)

From a checkout with Skill Creator available, run the deterministic validation:

```sh
uv --version
uv run --no-project python "<skill-creator-dir>/scripts/quick_validate.py" skills/tutorial-mode
```

Replace `<skill-creator-dir>` with the installed Skill Creator directory. The
model-backed task and trigger evals are inventoried but not run by default. They
require separate model, spending, permission, and external-isolation approval
under the repository's eval policy; listed cases are not evidence of executed
or graded behavior.
