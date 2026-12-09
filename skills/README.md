# Standalone skill packages

These packages ship only skills and their bundled resources. Each keeps its
`plugin.json` and package-local `skills/<name>/SKILL.md` tree so the same files
support direct skill installation and self-contained Copilot plugin installs.
There are no generated copies or cross-package symlinks.

| Package | Skills | Documentation |
| --- | --- | --- |
| `azure-devops` | `azure-devops`, `ado-agent-merge` | [Azure DevOps](azure-devops/README.md) |
| `kokoro` | `kokoro` | [Kokoro](kokoro/README.md) |
| `skill-creator` | `skill-creator` | [Skill Creator](skill-creator/README.md) |

Install a selected skill by name:

```sh
gh skill install scaryrawr/scarypilot kokoro
npx skills add scaryrawr/scarypilot --skill kokoro
```

For an exact GitHub CLI path, use
`skills/kokoro/skills/kokoro`. From a checkout, list these skills without
installing:

```sh
gh skill install ./skills --from-local
bunx skills add ./skills --list
```

The checkout uses Bun; outside this workspace, the equivalent Skills CLI
command is `npx skills add /path/to/scarypilot/skills --list`.

`ado-agent-merge` needs its sibling `azure-devops` skill and helpers. Install
both skills together or use the complete `azure-devops` plugin.

Plugin names and marketplace install commands are unchanged:

```sh
copilot plugin marketplace add scaryrawr/scarypilot
copilot plugin install azure-devops@scarypilot
copilot plugin install kokoro@scarypilot
copilot plugin install skill-creator@scarypilot
```

Direct skill installation does not add native tools, agents, hooks, or MCP
servers. Plugins that require those components stay under `plugins/` or
`external_plugins/`. Skill Creator's imported license, notice, and provenance
remain in its package.
