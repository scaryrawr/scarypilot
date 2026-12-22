# ScaryPilot Agent Guide

## Project Structure & Module Organization

ScaryPilot publishes Copilot and Codex plugin marketplaces. Treat `.github/plugin/marketplace.json` as the Copilot inventory and `.agents/plugins/marketplace.json` as the Codex inventory when README tables differ. Standalone skills live at `skills/<name>/SKILL.md`; preserve plugin compatibility with a colocated `plugin.json` registering `"skills": ["./"]`. Keep cohesive multi-skill workflows such as Azure DevOps in `plugins/<name>/`, even when they ship only skills. Other first-party plugins also live in `plugins/<name>/`; adapted or external integrations live in `external_plugins/<name>/`. Preserve attribution for adapted standalone skills. Matching publications share one plugin root and skill tree. Codex uses `.codex-plugin/plugin.json`; never register Copilot SDK extensions or Copilot agent manifests there. Shared skills describe actions and require advertised capability/schema discovery rather than hard-coded host tool protocols.

Native publication names may differ for the same root (`decide`/`omlx-decisions`, `autoresearch`/`copilot-autoresearch`). Keep portable operations in shared execution code with thin native-tool and bundled CLI adapters, not duplicate implementations. Host hooks, UI, scheduling and confirmation stay in native adapters; CLI inputs cannot claim native approval.

Use the repo-local [`create-plugin` skill](./.agents/skills/create-plugin/SKILL.md) to create, port, or sync publications across Pi, OpenCode, Codex, and Copilot. Pi packages live under `pi-plugins/<name>/` in the same Bun workspace and declare native resources in `package.json` under `pi`. See [`pi-plugins/README.md`](./pi-plugins/README.md). OpenCode plugins are npm packages under `opencode-plugins/<name>/`; Turborepo runs builds and checks across the Bun workspace. See [`opencode-plugins/README.md`](./opencode-plugins/README.md).

Prefer the repository's declarative plugin patterns: skills in `skills/*/SKILL.md`, MCP configuration in `.mcp.json`, agents in `agents/*.md`, native extensions in `extensions/<name>/extension.mjs`, and optional `lsp.json`. MCP files use top-level server names, not an `mcpServers` envelope. A plugin exposing native extensions must list `extensions/` in `plugin.json`; each immediate child is a separate extension.

These layouts use Copilot's legacy manifest format: omit the Agent Plugins `$schema` declaration. Declaring `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json` or its 1.1.0 equivalent changes component discovery, ignores legacy path fields such as `hooks` and `agents`, and gives `extensions` a different meaning. See the [CLI plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference).

Plugin hook `matcher` values are regular expressions, not exact tool names. Anchor supported tool-name alternatives and test that unrelated tools with overlapping names do not match.

## Build, Test, and Development Commands

There is no broad test suite for the native marketplaces, but the OpenCode workspace has its own typecheck, build, and layout tests.

- `bun install --frozen-lockfile` installs the root dev dependencies and the `opencode-plugins/*`, `pi-plugins/*`, and `plugins/anti-slop` workspaces from `bun.lock`. There is no root `package-lock.json`; extension packages keep their own npm lockfiles and are not workspace members.
- `bun run build` is the workspace build entrypoint: Turborepo runs each workspace's `build` script (`plugins/anti-slop` rule bundles and the OpenCode GUI bundles) with output caching in `.turbo/`. `bun run build -- --filter=<package-name>` targets one package and its dependencies. `turbo.json` declares `dist/**` outputs and includes `tools/oxlint/anti-slop/**` in the Anti-Slop build inputs.
- `bun run check` runs each workspace's `check` script; `bun run test` runs the native manifest and hook tests, the OpenCode layout tests, and `bun run test:pi` (the Pi workspace tests). Pi's `check` scripts type-check without emitting bundles; Pi loads the TypeScript entry points directly. `bun run lint` runs Oxlint (requires Node.js 22.18+ or 24+) with the root `oxlint.config.ts`, which extends `@cloudflare/oxlint-config` and retains the vendored `tools/oxlint/anti-slop` rules for patterns the preset does not cover. Keep `@oxlint/plugins` for those rules and the workspace plugins' Oxlint dependencies for their shipped runtimes.
- Format touched files with `bun fmt <paths>` or `bun fmt --changed=<base-ref>` before rebuilding bundles. CI runs `bun fmt --check --changed=<base-ref>`. `bunfig.toml` excludes prose, generated bundles, fixtures, upstream snapshots, and the `ado-codespaces` extension, which has its own formatter.
- `node tools/smoke-codex-plugins.mjs` checks Codex installation and skill discovery in an isolated temporary home without model calls. Do not smoke-test against the user's installed plugin home.
- `python3 -m json.tool .github/plugin/marketplace.json >/dev/null` validates marketplace edits.
- After editing `external_plugins/pstack/` skills, metadata, provenance, or sync policy, run `node external_plugins/pstack/tools/pstack-sync.mjs check` and `node --test external_plugins/pstack/tools/pstack-sync.test.mjs`.
- In a changed extension package, run its `npm test` and typecheck scripts. For `ado-codespaces`, also run `npm run lint` and `npm run format:check`.
- Native extensions ship checked-in `dist/` bundles. After changing extension source or build inputs, run `npm run build` in its extension package and commit `dist/` and `bundle-manifest.json`; run `node tools/check-extension-bundles.mjs check` to catch stale or unbundled runtime imports.
- For extension-defined workflows, also verify registration and one successful worker run through a live extension host; package tests alone do not prove the host can resolve workflow agents. Register restricted workflow-only agents through the same `joinSession({ customAgents, workflows })` call so execution does not depend on separate agent-discovery timing.
- For `plugins/copilot-autoresearch`, also run `bash plugins/copilot-autoresearch/skills/autoresearch-finalize/tests/finalize-smoke.sh`.
- npm 12 blocks URL dependencies by default. When an existing extension manifest fails with `EALLOWREMOTE`, install with `npm install --allow-remote=all --no-package-lock`; do not treat the security default as a missing-dependency blocker or change registry configuration.
- For skill trigger evals, use the pinned skill-creator helper at `tools/skill-evals/skill-creator/scripts/run_eval.py` with `--num-workers 1`; higher concurrency can starve parallel `copilot` processes and report false failures.
- During skill-related PR work, run `node tools/skill-evals.mjs select --base <intended-PR-base>` before declaring readiness. Repeat after relevant edits. Review affected suites, shared-rule impact, missing cases, and excluded coverage without waiting for an explicit eval request. Obtain approval for the proposed model, calls, and spending before model-backed execution until a standing policy exists. Report unrun or ungraded behavior as `not_run`, never passed. Commands and safety limits are in `tools/skill-evals/README.md`.

## Coding Style, Versioning, and Naming

Each plugin needs a `README.md` covering purpose, prerequisites, installation, usage, and resources. Adding or removing a plugin requires matching updates to the marketplace manifest and root README. External or adapted plugins require attribution and license details.

Bump the affected plugin's native manifest versions for any change to shipped plugin behavior or bundled content so installed users can detect an update. Shared content changes affect both `plugin.json` and `.codex-plugin/plugin.json` when both are published. Use SemVer: patch for fixes, minor for backward-compatible features, and major for breaking changes. Do not bump for repository-only docs, tests, or development tooling. When an extension package mirrors the plugin version, keep its `package.json` version synchronized; independent extension package versions need not match. Preserve upstream-derived version suffixes such as pstack's `-copilot.N`.

Bump an OpenCode plugin's `package.json` version for shipped behavior or bundle changes; do not bump for workspace tooling or docs. Keep its `@opencode/plugin` version compatible with the target OpenCode release and commit rebuilt `dist/gui-experimental.cjs` with the source. JSON Schema RPC values are `unknown` in TypeScript, so export a narrow helper from the RPC contract instead of scattering assertions across parts.

Bump a Pi package's `package.json` version for shipped changes. Keep its dev SDK aligned with the supported Pi host release, treat Pi-provided libraries as peers, and verify discovery and a representative operation in an isolated agent directory without production credentials or configuration.

Bundled Node scripts must use explicit `.mjs` or `.cjs` extensions even though the root package declares ESM, so their module mode remains explicit when copied or invoked outside the root package. Prefer `.mjs`. Use `os.tmpdir()` instead of `/tmp`.

For extension I/O boundaries, prefer TypeBox schemas with `Static`-derived types and `Value.Check` or `Value.Parse`. Parse external payloads once into concrete domain types; do not add one-line type-guard wrappers merely to hide `typeof` checks.

## Testing and Safety

For Markdown or manifest-only changes, validate JSON, linked paths, and inventory consistency. Load the complete plugin environment before smoke-testing shell-dependent skills. Do not run side-effecting Azure DevOps, Git, Codespaces, Worktrunk, or terminal-automation commands without explicit user approval.

When building integrations that publish agent-authored text to external systems (chat messages, forum posts, comments, review replies, PR descriptions, or similar), add the visible suffix `- Generated with AI 🤖` at the write/payload boundary, not just in prompt guidance. Append it once at the end of the authored text; preserve the body and any required template structure. Keep retries idempotent, and test the exact submitted text. For integrations without a controlled write boundary, instruct agents to include the suffix when posting. Do not attribute third-party or user-authored text as agent-authored, and do not add text to non-text mutations.

Keep repository guidance here. Use scoped `.github/instructions/*.instructions.md` only for path-specific Copilot behavior, and keep `CLAUDE.md` exactly `@AGENTS.md`.
