# Standalone skills

Each directory here is an individual skill with its own `SKILL.md` and bundled
resources, not a plugin package containing another `skills/` tree.
A small `plugin.json` registers `./` so existing Copilot plugin installs keep
working from the same files. There are no generated copies or cross-package
symlinks.

| Skill | Purpose | Documentation |
| --- | --- | --- |
| `kokoro` | Local speech synthesis | [Kokoro](kokoro/README.md) |
| `skill-creator` | Create, validate, package, and evaluate skills | [Skill Creator](skill-creator/README.md) |

Install a selected skill by name:

```sh
gh skill install scaryrawr/scarypilot kokoro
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

Plugin names and marketplace install commands are unchanged:

```sh
copilot plugin marketplace add scaryrawr/scarypilot
copilot plugin install kokoro@scarypilot
copilot plugin install skill-creator@scarypilot
```

Direct skill installation does not add native tools, agents, hooks, or MCP
servers. Cohesive multi-skill workflows such as
[Azure DevOps](../plugins/azure-devops/README.md) stay as plugins, as do
integrations requiring native components. Skill Creator's imported license,
notice, and provenance remain alongside the skill.
