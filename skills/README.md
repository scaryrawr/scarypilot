# Standalone skills

Each directory here is an individual skill with its own `SKILL.md` and bundled
resources, not a plugin package containing another `skills/` tree.
Kokoro retains a small `plugin.json` registering `./` for existing plugin users.
The other standalone skills, including Skill Creator, have no plugin manifests.
The standalone directories are canonical sources, not generated copies or
cross-package symlinks. Plugins may bundle checked copies of their shared
resources, as Pstack does for `verification-skill`.

| Skill | Purpose | Documentation |
| --- | --- | --- |
| `agent-workflow-performance` | Diagnose slow agent tools, repeated work, and compute contention | [Agent workflow performance](agent-workflow-performance/README.md) |
| `ci-performance` | Measure and optimize CI critical paths and runner costs | [CI performance](ci-performance/README.md) |
| `design-mode` | Explore UX one screen at a time with visual takes, then save an approved mockup | [Design mode](design-mode/README.md) |
| `kokoro` | Local speech synthesis | [Kokoro](kokoro/README.md) |
| `performance-audit` | Verify application runtime and operating-cost improvements | [Performance audit](performance-audit/README.md) |
| `pixel-art` | Create and polish playable pixel-art games and assets | [Pixel art](pixel-art/README.md) |
| `skill-creator` | Create, validate, package, and evaluate skills | [Skill Creator](skill-creator/README.md) |
| `tutorial-mode` | Learn libraries, frameworks, tools, and builds through incremental guided steps | [Tutorial mode](tutorial-mode/README.md) |
| `verification-skill` | Create and maintain project-specific runtime verification skills and feature maps | [Verification skill](verification-skill/README.md) |

Install a selected skill by name:

```sh
gh skill install scaryrawr/scarypilot kokoro
gh skill install scaryrawr/scarypilot pixel-art
gh skill install scaryrawr/scarypilot skill-creator --scope user --agent codex
npx skills add scaryrawr/scarypilot --skill kokoro
```

For an exact GitHub CLI path, use
`skills/kokoro`. From a checkout, list these skills without
installing:

```sh
gh skill install ./skills --from-local
bunx skills add ./skills --list
```

The checkout uses Bun; outside this workspace, the equivalent Skills CLI
command is `npx skills add /path/to/scarypilot/skills --list`.

Kokoro's compatibility plugin remains available:

```sh
copilot plugin marketplace add scaryrawr/scarypilot
copilot plugin install kokoro@scarypilot
```

Direct skill installation does not add native tools, agents, hooks, or MCP
servers. Cohesive multi-skill workflows such as
[Azure DevOps](../plugins/azure-devops/README.md) stay as plugins, as do
integrations requiring native components. Skill Creator's imported license,
notice, and provenance remain alongside the skill.
