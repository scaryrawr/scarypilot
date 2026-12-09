---
name: create-plugin
description: Scaffold, port, or synchronize ScaryPilot plugins for Pi, OpenCode, Codex, and GitHub Copilot. Use for Pi packages and extensions as well as native marketplace plugins. Use when adding a plugin or host variant, changing shared plugin behavior, or updating manifests, bundles, and versions across hosts.
---

# Create or sync a ScaryPilot plugin

## Identify the publications

1. Read the repo's `AGENTS.md`. Search both marketplace catalogs, `opencode-plugins/`, and `pi-plugins/` for the plugin, including existing aliases. Inspect its manifests, skill tree, portable helpers, adapters, and build scripts before adding a new root.
2. Identify the user-facing behavior, target hosts, and supported host or SDK versions. For a new plugin, plan for Pi, OpenCode, Codex, and Copilot unless the request narrows the targets. For an existing plugin, review every current publication for impact; add new targets only when requested. If a capability is unavailable on a target version, use a supported path with equivalent behavior where possible and document any remaining gap.
3. Use the layouts below to create or update the requested publications. For a sync audit, compare the actual manifests, exported entry points, shipped assets, installation docs, and runtime behavior; repair drift when asked to sync.

## Scaffold each target

| Target | Package and registration |
| --- | --- |
| [Copilot CLI](references/copilot.md) | Use `plugins/<name>/plugin.json` for plugins. Standalone skills may retain `skills/<name>/plugin.json` registering `"skills": ["./"]` alongside their root `SKILL.md`. Register the repo-relative `source` in `.github/plugin/marketplace.json`. Follow this repo's legacy manifest format: omit the Agent Plugins `$schema` and list only the components the plugin ships. |
| [Codex](references/codex.md) | Reuse the Copilot root and `skills/` when both ship the feature. Add `.codex-plugin/plugin.json` and a `source: { "source": "local", "path": "./plugins/<name>" }` entry in `.agents/plugins/marketplace.json`. Use the repo's Codex compatibility manifest: omit the Agent Plugins `$schema`, share the `skills/` tree, and register only Codex components. |
| [OpenCode](references/opencode.md) | Create an npm package under `opencode-plugins/<name>/` with only the needed exports. Keep registration out of the Copilot and Codex catalogs. |
| [Pi](references/pi.md) | Create an npm-compatible package under `pi-plugins/<name>/` with explicit `package.json` `pi` resource paths. Keep Pi packages out of the Copilot and Codex catalogs. |

Keep existing native publications at their current root when adding an adapter. Put individual standalone skills at `skills/<name>/SKILL.md`, not in nested plugin-shaped skill trees. Keep cohesive multi-skill workflows such as Azure DevOps in `plugins/`, even if they ship only skills. Standalone skills can keep colocated compatibility manifests without duplicating content. Other first-party Copilot and Codex publications go under `plugins/`; adapted or external integrations go under `external_plugins/`. Update the root README and the affected plugin README with usage, prerequisites, installation, and host differences. Preserve attribution for adapted standalone skills and packages.

## Keep behavior and releases in sync

- Maintain one source for portable behavior, data contracts, and skill content. Hook payloads, UI, session APIs, approval, and scheduling belong in thin host adapters. Skills should describe actions and discover the capabilities and schemas a host advertises. Where installations use separate roots, package or bundle the shared content into each publication at build time; verify it works without repo-relative imports or workspace links at runtime.
- When changing shared behavior, review every consuming publication in the same change. Update each affected adapter, manifest, and README, and rebuild its shipped assets. For host-only fixes, scope the change to that host and keep a note of intentional differences.
- Track the published name, plugin version, and supported host or SDK range separately. Bump every publication whose shipped behavior or content changes, using SemVer and preserving established version suffixes. Existing aliases and independent release histories can stay distinct. If incompatible host APIs need parallel variants, give each variant a clear package or release target and compatibility range, keep the same portable source, and validate both paths. Preserve existing published IDs when adding compatibility.

## Validate what ships

1. Format touched source and configuration with `bun fmt <paths>` before rebuilding bundles. Run `bun run test` and `bun run lint`, plus the relevant package tests, type checks, and build and bundle-freshness checks from `AGENTS.md`. Include rebuilt artifacts and lockfile changes. Use the same representative input and expected outcome across hosts where behavior is shared.
2. Smoke-test changed publications from a copied, packed, or isolated install. Check discovery and a representative operation, including the host's approval and hook behavior where applicable. Use the repo's `node tools/smoke-codex-plugins.mjs` for offline Codex install and skill discovery; use an isolated Copilot mount, OpenCode config, or Pi agent directory for the others. Follow the skill-eval approval rules in `AGENTS.md` for model-backed tests.
3. Summarize the result per target: published name and version, supported host or SDK versions, parity exceptions, and which checks ran. A successful build alone does not establish that the host loads the publication. Leave publishing and persistent user configuration changes for explicit approval.
