# Copilot CLI plugins

Read the [plugin creation guide](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/plugins-creating) and [CLI plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference) before choosing components. For distribution, use the [marketplace creation guide](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/create-and-share-plugin-marketplaces). Check the target CLI version and its advertised capabilities; current documentation can describe features unavailable in an older host.

## Manifest and components

Create `plugins/<name>/plugin.json` for first-party plugins or use `external_plugins/<name>/` for adapted integrations. Preserve an existing publication's root and name.

Use this repo's **legacy manifest format**, without an Agent Plugins `$schema`. The canonical Agent Plugins 1.0 and 1.1 schema declarations opt into different discovery rules: legacy fields such as `agents` and `hooks` are ignored, and `extensions` becomes a namespace map rather than native extension paths. Do not copy the schema-bearing example from the creation guide into an existing ScaryPilot layout.

Start with metadata and register only the components being shipped:

```json
{
  "name": "my-plugin",
  "description": "Describe the user-facing capability.",
  "version": "0.1.0",
  "license": "MIT",
  "skills": ["skills/"]
}
```

| Component | Repo layout and manifest registration | Authoring guidance |
| --- | --- | --- |
| Skills | `skills/<name>/SKILL.md`; `"skills": ["skills/"]` | Include matching `name` and a task-specific `description` in YAML frontmatter. Put supporting material in the skill's `references/`, `scripts/`, or `assets/`; resolve bundled helpers relative to the skill while preserving the target project's working directory. |
| Agents | `agents/*.md`; `"agents": "agents/"` | Follow an existing agent in the repo; the official guide uses `*.agent.md`. Declare the role, description, and minimum tools in frontmatter. Use an agent only when a separate context or restricted toolset is needed. |
| Hooks | A JSON file such as `hooks/copilot.json`; `"hooks": "hooks/copilot.json"` | Use the target host's documented event names and payloads, not another host's hook contract. Tool matchers are regexes: anchor alternatives and test overlapping unrelated names. Resolve scripts from the installed plugin or hook directory, not the target project's root. |
| MCP servers | `.mcp.json`; `"mcpServers": ".mcp.json"` | Follow this repo's legacy plugin configuration: top-level server names, not an `mcpServers` envelope. Keep credentials out of the bundle and document required executables or environment variables. Do not copy the schema-bearing Agent Plugins `mcp.json` example. |
| LSP servers | `lsp.json`; `"lspServers": "lsp.json"` | Use a top-level `lspServers` object. Each server needs an executable or platform script and a `fileExtensions` map. Use `${PLUGIN_ROOT}` for bundled paths. |
| Native extensions | `extensions/<name>/extension.mjs`; `"extensions": ["extensions/"]` | Each immediate child is a separate extension. Use this only for capabilities requiring executable tools, session hooks, UI, or workflows rather than declarative content. |

Keep portable skills shared with Codex, but do not register Copilot agents or SDK extensions in `.codex-plugin/plugin.json`. Describe operations in shared skills and discover host-advertised tools and schemas instead of hard-coding one host's tool protocol.

## Native extension authoring

Read the running host's extension authoring guide and inspect a comparable extension package before choosing SDK imports or session APIs. Copilot supplies the runtime SDK; do not assume the package name or API from a different host version. This repo commonly develops extensions in TypeScript and loads checked-in `dist/extension.mjs` through a thin `extension.mjs` entrypoint.

Keep portable execution separate from host approval, UI, scheduling, and session adapters. Follow `AGENTS.md` for TypeBox I/O boundaries, package tests and typechecks, and rebuilding `dist/` plus `bundle-manifest.json`. Register workflow-only agents in the same `joinSession({ customAgents, workflows })` call as their workflows, then verify registration and a successful worker run through a live host.

## Marketplace and release

Add a plugin entry to `.github/plugin/marketplace.json` with the published `name`, description, and a repo-root-relative source such as `"source": "./plugins/my-plugin"`. Keep component configuration in the plugin manifest rather than duplicating it in the catalog.

Update the root README inventory and the plugin README with prerequisites, installation, usage, resources, and host differences. Preserve attribution and license details for adapted integrations. Follow the shared skill's release rules for every affected publication; a repository-only change to this authoring guide does not require plugin version bumps.

## Local verification

Prefer a session-only mount over installing into the user's plugin home:

```sh
copilot --plugin-dir ./plugins/my-plugin
```

Use an isolated test project and Copilot configuration when the plugin has hooks, external integrations, or dependencies on other installed components. A session mount avoids a persistent plugin installation; it does not isolate side effects from the plugin itself.

In that session, inspect `/env` for loaded components, `/agent` for agents, `/skills list` for skills, `/lsp list` for language servers, and `/extensions manage` for native extension status. Test a representative operation and its approval or hook behavior, not just manifest discovery. Session-mounted LSP servers appear in that session's `/lsp list`, not a separate `copilot lsp list` process.

When testing installation itself, set `COPILOT_HOME` to an isolated temporary directory and run `copilot plugin install <absolute-plugin-path>`, then `copilot plugin list`. Direct local-path installs are cached: reinstall after edits before starting the next test session. Leave persistent user configuration changes and publishing for explicit approval.

Run the applicable validation and skill-eval selection from `AGENTS.md`; obtain model and spending approval before model-backed operations. Validate manifest paths and packed or copied runtime assets so loading does not depend on the repository's `node_modules` or unshipped sources.
