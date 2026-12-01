# Codex plugins

Read the [plugin packaging guide](https://developers.openai.com/plugins/build/plugins), the [skills guide](https://developers.openai.com/plugins/build/skills), and the [hooks guide](https://learn.chatgpt.com/docs/hooks) before choosing components. For directory-bound metadata rules, use the [submission reference](https://developers.openai.com/plugins/deploy/submission). Check the target Codex release; current documentation can describe surfaces (public directory, Plugin Extensions, registered MCP apps) that a local repo marketplace does not use.

## Manifest and components

Codex reads `.codex-plugin/plugin.json` inside the plugin root. Reuse the existing Copilot root and `skills/` tree whenever both hosts ship the feature; use `plugins/<name>/` for first-party work and `external_plugins/<name>/` for adapted integrations. Keep the published `name` stable, even when it differs from the directory name (`decide` in `plugins/omlx-decisions`, `autoresearch` in `plugins/copilot-autoresearch`).

This repo ships the **Codex compatibility manifest**, not the portable Agent Plugins package: omit `$schema`. The portable format requires the Agent Plugins `$schema`, discovers `skills/` and root `mcp.json` by fixed paths, and moves OpenAI-specific settings to `extensions.com.openai`, which then replaces this overlay entirely rather than merging with it. Do not add that schema to a shared ScaryPilot root: the Copilot side relies on legacy path fields.

Start with identity plus the components being shipped:

```json
{
  "name": "my-plugin",
  "version": "0.1.0",
  "description": "Describe the user-facing capability.",
  "author": { "name": "Mike Wallio" },
  "repository": "https://github.com/scaryrawr/scarypilot",
  "skills": "./skills/",
  "license": "MIT"
}
```

| Component | Repo layout and manifest registration | Authoring guidance |
| --- | --- | --- |
| Skills | `skills/<name>/SKILL.md`; `"skills": "./skills/"` | One `./`-prefixed directory or an array of directories. Point the field at the same directory the Copilot manifest lists so both hosts read one skill tree. Each skill folder needs frontmatter `name` matching its directory and a task-specific `description`. |
| MCP servers | `.mcp.codex.json`; `"mcpServers": "./.mcp.codex.json"` | Codex requires an `mcpServers` envelope, while Copilot's legacy `.mcp.json` uses top-level server names, so a shared root keeps two files with identical server definitions. Keep credentials out of the bundle and document required executables or environment variables. |
| Hooks | A JSON file such as `hooks/hooks.json`; `"hooks": "./hooks/hooks.json"` | Codex defaults to `hooks/hooks.json` when the manifest omits `hooks`; keep paths `./`-prefixed and inside the plugin root. Use Codex event names and payloads, not the Copilot hook contract. |
| Interface | `"interface": { ... }` in the manifest | Marketplace and directory presentation: `displayName`, `shortDescription`, `developerName`, `category` such as `Developer Tools`. This repo ships text-only interface metadata; add `composerIcon` and `logo` under `./assets/` before any public-directory submission, which requires both. |

Do not register Copilot components in this manifest: no `extensions` (native SDK extensions) and no `agents`. Codex follows the same shared skill without agent registration, so keep agent-only guidance in the Copilot manifest and note the difference in the plugin README. Skills describe actions and discover host-advertised tools rather than hard-coding one host's tool protocol.

Optional per-skill metadata lives in `skills/<name>/agents/openai.yaml`: an `interface` mapping (snake_case `display_name`, `short_description`, `icon_small`, `default_prompt`) and `dependencies.tools` for MCP tools the skill needs. It is separate from the manifest's `interface`, and this repo does not ship it today. It is not a plugin-root `agents/` directory, which stays Copilot-only.

The `apps` field and `.app.json` are only for registered MCP app mappings (`plugin_asdk_app...` IDs) created in ChatGPT; repo publications that bundle local MCP servers do not use them.

## Hook authoring

Plugin hooks use the same event schema as user and project hooks and are reviewed before they run: open `/hooks` in the CLI or **Review hooks** in the desktop app, and a changed bundled script requires a fresh review even when the definition stays the same. Bundled hooks keep a plugin out of the public plugin directory, so treat them as a local-marketplace capability.

Use command handlers that invoke a package-local helper through `PLUGIN_ROOT`, which points at the installed plugin root; `PLUGIN_DATA` gives a writable data directory, and `CODEX_HOME` remains available for cache paths outside the install:

```json
{
  "hooks": {
    "PreToolUse": [{ "matcher": "^apply_patch$", "hooks": [{ "type": "command", "command": "node \"${PLUGIN_ROOT}/hooks/codex.mjs\"", "timeout": 10 }] }]
  }
}
```

`matcher` is a regex, and only some events honor it: `PreToolUse`, `PostToolUse`, and `PermissionRequest` filter tool names, `SessionStart` filters start source, and `UserPromptSubmit`, `Stop`, and `Interrupt` ignore it. Anchor alternatives (`^apply_patch$`) and confirm unrelated overlapping names do not match; `apply_patch` also accepts `Edit` or `Write`. Shell and unified-exec calls match as `Bash`, and MCP tools match their full `mcp__server__tool` name. Resolve scripts from the installed plugin root, never the target project's working directory, and keep handlers idempotent.

In a shared root, a Codex hook file at the auto-discoverable `hooks/hooks.json` can be picked up by a host that ships no hook manifest of its own. Name host-specific hook files distinctly, keep the Copilot contract in `hooks/copilot.json`, and let `node tools/plugin-manifests.test.mjs` arbitrate the layout.

## Marketplace and release

Add one entry per publication to `.agents/plugins/marketplace.json` with a `./`-prefixed path relative to that file's root, and set `interface.displayName` for the marketplace picker:

```json
{ "name": "my-plugin", "source": { "source": "local", "path": "./plugins/my-plugin" } }
```

Repo-scoped catalogs live at `$REPO_ROOT/.agents/plugins/marketplace.json` and personal ones at `~/.agents/plugins/marketplace.json`; the desktop app needs a restart to pick up catalog edits. Keep component configuration in the plugin manifest instead of duplicating it in the catalog.

Update the root README inventory and the plugin README with Codex prerequisites, installation, usage, and host differences from Copilot. Bump `.codex-plugin/plugin.json` for any shipped behavior or bundled-content change using SemVer, preserving upstream suffixes such as pstack's `-codex.N`; shared skill edits usually bump `plugin.json` and `.codex-plugin/plugin.json` together. Repository-only edits to this guide do not require version bumps.

## Local verification

`node tools/smoke-codex-plugins.mjs` installs every catalog publication into a temporary `CODEX_HOME` and asserts skill and MCP discovery through the app server without model requests. Run it after manifest, skill, or marketplace edits, and never smoke-test against the user's installed plugin home.

For a manual check, point Codex at this checkout and install into an isolated home:

```sh
CODEX_HOME=/tmp/codex-home codex plugin marketplace add . --json
CODEX_HOME=/tmp/codex-home codex plugin add my-plugin@scarypilot --json
CODEX_HOME=/tmp/codex-home codex plugin list --json
```

`plugin add --json` returns `pluginId`, `version`, and `installedPath`; confirm installed skills resolve under that path rather than back to the repository's unshipped sources. For discovery detail, `codex app-server --stdio` exposes the experimental `plugin/read` (bundled skills, apps, and MCP server names for one catalog entry) and `skills/list` with `forceReload: true`. Then run one representative operation, including approval and hook behavior, not just manifest discovery. Hooks are trusted per definition and script, so review them in `/hooks` before expecting them to fire.

Run the applicable checks from `AGENTS.md`: `node tools/plugin-manifests.test.mjs`, JSON validation for both catalogs, the workspace test and lint, plus skill-eval selection with model and spending approval before model-backed runs.
