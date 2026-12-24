# ScaryPilot plugin marketplace

Plugins for GitHub Copilot, Codex, OpenCode, and Pi, including shared workflow
skills, native integrations, and local media helpers. Copilot and Codex read
their own marketplace entrypoint. Shared plugins use one skill tree and
separate native manifests, not two maintained copies. OpenCode and Pi have
separate npm-compatible packages in the Bun workspace.

## Quick Start

### Copilot

```sh
copilot plugin marketplace add scaryrawr/scarypilot
```

Use the `/plugin` command in copilot or install from the terminal:

```sh
copilot plugin install chrome-devtools@scarypilot
```

### Codex

```sh
codex plugin marketplace add scaryrawr/scarypilot
codex plugin add pstack@scarypilot
```

Codex publishes `pstack`, `anti-slop`, `better-init`, `digivolution`,
`omlx-media`, `screen-record`, `quality-gate`, `decide`, `autoresearch`, and `safari-mcp`. All share their
plugin roots with Copilot; skill-based plugins also share their skill content.
Codex's `decide` is Copilot's `omlx-decisions`; Codex's `autoresearch` is
Copilot's `copilot-autoresearch`. Native names remain compatible while each
pair has one maintained implementation.

Scarydex users can add this repository and reinstall their selected plugins
with `@scarypilot`. Existing `@scarydex` installations do not change automatically.
Keep the old installation until the replacement is verified. Do not enable
duplicate hook plugins in the same session.

Trust native hook definitions separately where the client requires it.
Installation does not authorize capture, inference, external posts, or new
tool access. See [the consolidation notes](docs/scarydex-consolidation.md)
for provenance, runtime differences, and validation.

### OpenCode

OpenCode plugins ship as npm packages from the workspace at
[`opencode-plugins/`](./opencode-plugins/README.md).

| Plugin | Category | Purpose | Docs |
| --- | --- | --- | --- |
| **opencode-anti-slop** | Code Quality | JavaScript and TypeScript edit checks and the shared Anti-Slop skill. | [📖 Docs](./opencode-plugins/anti-slop/README.md) |
| **opencode-permissions** | Permissions | Prompts for package additions, external manifest edits and dotenv shell access, with optional decision model review. | [📖 Docs](./opencode-plugins/permissions/README.md) |
| **opencode-safari** | Browser Automation | Registers Apple's local Safari MCP server (`safaridriver --mcp`) for Safari page inspection and browser automation. | [📖 Docs](./opencode-plugins/safari/README.md) |
| **opencode-cua-driver** | Computer Use | Registers the `cua-driver mcp` MCP server for native macOS/Windows/Linux desktop control. | [📖 Docs](./opencode-plugins/cua-driver/README.md) |

Each package links to its installation guide for loading it from this checkout.

### Pi

The [Pi workspace](./pi-plugins/README.md) contains Agent Plugins, [Anti-Slop](./pi-plugins/anti-slop/README.md), Copilot model discovery, Digivolve, Local LLM, MXC sandbox, and Webfetch. Try a package from an installed checkout without changing Pi settings:

```sh
bun install --frozen-lockfile
pi -e ./pi-plugins/webfetch
```

### Develop plugins

Use the repo-local [`create-plugin` skill](./.agents/skills/create-plugin/SKILL.md)
to scaffold or sync publications for Pi, OpenCode, Codex, and Copilot. Describe the
feature and any host or version requirements. See the
[OpenCode](./opencode-plugins/README.md) and [Pi](./pi-plugins/README.md) workspace guides for npm packages.

### Standalone skills

Standalone skills live at `skills/<name>/SKILL.md` under
[`skills/`](./skills/README.md). Install them directly with GitHub CLI or the
Skills CLI, or keep using the existing Copilot plugin installs:

```sh
gh skill install scaryrawr/scarypilot kokoro
npx skills add scaryrawr/scarypilot --skill kokoro
copilot plugin install kokoro@scarypilot
```

Standalone skills include [pixel-art](./skills/pixel-art/README.md) for complete
pixel-art games, sprites, and animation:

```sh
gh skill install scaryrawr/scarypilot pixel-art
```

[`tutorial-mode`](./skills/tutorial-mode/README.md) provides incremental,
interactive guidance for learning libraries, frameworks, tools, and builds:

```sh
gh skill install scaryrawr/scarypilot tutorial-mode
```

`kokoro` and `skill-creator` also keep a small `plugin.json` that registers the
skill directory itself for existing plugin installs. `pixel-art` and
`tutorial-mode` are skill-only and do not register marketplace plugins.
Cohesive multi-skill packages such as `azure-devops`, and integrations requiring
hooks, agents, MCP servers, or extensions, remain under `plugins/` or
`external_plugins/`.

## Copilot plugins

| Plugin              | Category           | Description                                                                                                                                                            | Docs                                                   |
| ------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| **ado-codespaces**  | DevOps             | Supervise Azure DevOps coding agents that run in GitHub Codespaces.                                                                                                  | [📖 Docs](./plugins/ado-codespaces/README.md)           |
| **anti-slop**       | Code Quality       | Full bundled Anti-Slop checks after edits, plus focused pre-edit guardrails, without repository lint setup.                                                       | [📖 Docs](./plugins/anti-slop/README.md)                |
| **azure-devops**    | DevOps             | Create, inspect, and review Azure DevOps pull requests, drive them through completion, and manage Azure Boards work items.                       | [📖 Docs](./plugins/azure-devops/README.md)             |
| **better-init**      | Workflow           | Create concise repository instructions and a code-review skill by default, with additional Copilot guidance and agents when needed; audit existing guidance into enforceable checks. | [📖 Docs](./plugins/better-init/README.md)              |
| **chrome-devtools** | Browser Automation | Chrome DevTools Protocol integration for automation, debugging, accessibility testing (WCAG), and performance analysis (Core Web Vitals). Includes specialized agents. | [📖 Docs](./external_plugins/chrome-devtools/README.md) |
| **copilot-autoresearch** | Workflow       | Measurable, resumable experiment loops with Copilot CLI tools, commands, skills, Git integration, and live reporting.                                                  | [📖 Docs](./plugins/copilot-autoresearch/README.md)     |
| **digivolution**    | Workflow           | Adaptive post-task reflection that triggers only on strong evidence of durable repository learning.                                                                    | [📖 Docs](./plugins/digivolution/README.md)             |
| **kokoro**         | Media              | Local Kokoro ONNX speech synthesis and WAV narration, with setup and Windows ARM64 CPU/accelerator evidence boundaries. | [📖 Docs](./skills/kokoro/README.md) |
| **omlx-media**      | Media              | Generate or edit images, synthesize speech, transcribe audio, or turn recordings into grounded written content with local OMLX models.                                | [📖 Docs](./plugins/omlx-media/README.md)               |
| **omlx-decisions** | AI Models | Use installed oMLX SystemOne decision models for routing, classification, and rubric evaluation. | [📖 Docs](./plugins/omlx-decisions/README.md) |
| **playwright-ext**  | Browser Automation | Browser automation using Playwright with extension bridge. Testing, web scraping, form automation with logged-in sessions.                                             | [📖 Docs](./external_plugins/playwright-ext/README.md)  |
| **pstack**          | Workflow           | Workflow skills, expert-term reframing, instruction audits, formal verification, TLA+ and Lean proof charts, and portable validation helpers.                                  | [📖 Docs](./external_plugins/pstack/README.md)          |
| **quality-gate**    | Code Quality       | Stop-hook gates that run the repository's formatting, lint, typecheck, and test checks and block a finish until they pass.                                                        | [📖 Docs](./plugins/quality-gate/README.md)             |
| **safari-mcp**      | Browser Automation | Apple's local Safari MCP server for page inspection, browser interactions, screenshots, console logs, and network debugging. Available for Copilot and Codex; no extra skill required. | [📖 Docs](./plugins/safari-mcp/README.md) |
| **screen-record**   | Media              | Record agent-driven demos and edit them with trimming, side-by-side layouts, captions, and local narration.                                                              | [📖 Docs](./plugins/screen-record/README.md)            |
| **skill-creator** | Workflow | Create, revise, validate, package, and evaluate reusable agent skills. | [📖 Docs](./skills/skill-creator/README.md) |
| **smahties**        | Code Search        | Local semantic code-search MCP server from smahtutils with indexing, embeddings, and keyword/hybrid query support. Requires the `smahties` CLI first.                  | [📖 Docs](./plugins/smahties/README.md)                 |
| **uv**              | Python             | Guide Copilot to run Python and manage Python dependencies with uv.                                                                                                   | [📖 Docs](./plugins/uv/README.md)                       |

**Install a Copilot plugin:**

```sh
copilot plugin install <plugin-name>@scarypilot
```

For local models, Copilot CLI supports Ollama discovery and manually configured
OpenAI-compatible providers. See [Adding LLM models to GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-llm-models).
Other local providers and their models must be configured manually.

## Plugin Architecture

This marketplace supports multiple plugin patterns:

- **Skill-Based Plugins**: Install reusable workflows and their bundled helpers
- **MCP-Based Plugins**: Integrate external Model Context Protocol servers
- **Extension-Based Plugins**: Run Copilot CLI extensions that add tools,
  commands, hooks, providers, and other session behavior
- **Agent-Based Plugins**: Define specialized agent behaviors for complex tasks
- **LSP-Based Plugins**: Enable language server integration for code intelligence

Native extensions target `@github/copilot-sdk` 1.0.16 for development.
Copilot supplies its own SDK at runtime. Pstack is skill-based and does not
require native extension support.

OpenCode plugins use a different format: one npm package with server, TUI,
GUI, and RPC parts from `@opencode/plugin`, managed by the Bun workspace in
`opencode-plugins/`. Pi packages in `pi-plugins/` declare their TypeScript
extension entry points and other resources in the `pi` field of `package.json`.
Neither package type is registered in the Copilot or Codex marketplaces.

Copilot reads `.github/plugin/marketplace.json` and each root `plugin.json`.
Codex reads `.agents/plugins/marketplace.json` and `.codex-plugin/plugin.json`.
Codex manifests do not register Copilot extensions or agent files. Shared
workflow instructions describe actions and require discovery of available
capabilities before invocation. Native hook wire formats remain separate.

For portable operations, native tools and bundled CLIs call the same execution
code. Media, recording, decision models, and experiment commands use this
pattern. Session hooks, dashboards, and auto-resume remain native adapters.
Decision CLI inputs can contain text and supplied base64 images, not local
image paths; native file-image uploads retain per-call host approval.

These plugins use Copilot's legacy component layout, without an Agent Plugins
`$schema` declaration. The Agent Plugins format has different discovery rules:
legacy fields such as `hooks` and `agents` are ignored, and `extensions` is not a
list of native extension paths. See the [CLI plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference).
Check published manifests and component paths with
`node --test tools/plugin-manifests.test.mjs`.

## Platform support

Shared plugins target Windows, macOS, and Linux with their documented prerequisites.
Native extensions require Node.js 22.18.0 or later and a Copilot host that supports
extensions. Platform CI runs on Linux and Windows and checks extension startup and
runtime contracts; macOS is not currently covered by CI. These checks do not prove
that an external service, browser bridge, or capture device is available.

| Plugins | Platform requirements |
| --- | --- |
| `pstack` | Core skills target all three platforms. Statechart TLA+ checking requires Java and TLC; Lean proof charts require an existing Lean toolchain. Images need an approved renderer. Stacked PR workflows use the official [`github/gh-stack`](https://github.com/github/gh-stack) extension for GitHub CLI. Confined artifact validation requires macOS or Linux and fails explicitly on unsupported platforms. Apple simulator workflows remain macOS-only. |
| `ado-codespaces`, `azure-devops` | Local clients target all three platforms. Codespaces workloads run in their Linux container. Azure DevOps workflows also need their documented CLI and authentication setup. |
| `anti-slop`, `better-init`, `digivolution` | Target all three platforms with their documented tools. |
| `quality-gate` | Targets all three platforms with Git and the repository's own tooling on `PATH`. File-scoped commands use POSIX quoting; prefer repository-wide checks on Windows. |
| `uv` | Requires Node.js and uv on the Copilot CLI host. |
| `skill-creator` | Requires uv and Python 3.10+. Optional model-backed evals require a supported harness CLI, Git, explicit approval, and an externally isolated disposable environment. |
| `kokoro` | Requires uv, compatible Python/native speech dependencies, and local model/voice assets. Windows ARM64 CPU synthesis has succeeded locally; GPU/NPU acceleration is unverified. |
| `copilot-autoresearch` | Targets all three platforms with Bash installed. Experiment commands and repository-specific tools must match the execution host. |
| `chrome-devtools` | Requires Node.js/npm plus network access for `npx chrome-devtools-mcp@latest`, and Google Chrome (current stable or newer) installed on the host. The server launches its own Chrome session from that installation; it does not download or bundle a browser. Sessions run with `--isolated` temporary profiles, so site state does not persist and concurrent sessions do not contend for one profile. |
| `playwright-ext`, `smahties` | Require the documented external browser bridge or CLI on the host. These integrations are not bundled implementations of those dependencies. |
| `safari-mcp` | macOS with Safari 27 or later and remote automation/external agents enabled. Uses Apple's installed `safaridriver --mcp`; Safari is not bundled. |
| `screen-record` | Has Windows, macOS, and Linux capture backends. FFmpeg, capture permissions, and backend availability are required; Linux capture currently needs X11. |
| `omlx-media`, `omlx-decisions` | Local oMLX inference requires macOS on Apple Silicon. HTTP clients may use an explicitly configured remote oMLX server from other platforms, subject to each tool's transmission-consent rules. |

Do not translate POSIX shell snippets literally into PowerShell or `cmd.exe`.
Use the host shell's quoting and environment syntax, quote absolute helper paths,
and use bundled Node.js helpers where available.

## Contributing

The Code quality workflow runs separate `Formatting` and `Lint` checks on every
pull request. Both are required by the default branch's repository ruleset before
merging. Formatting checks changed files against the pull request's base commit
using `bun fmt --check --changed=<base-sha>`; lint checks the repository with
`bun run lint`, which runs Oxlint and requires Node.js 22.18+ or 24+. Keep these
check names stable when editing the workflow, or update
the required status checks in the repository ruleset to match.

Copilot's repository `agentStop` hook shares `.quality-gate.json` and the portable
runner from the [quality-gate plugin](./plugins/quality-gate/README.md): formatting
against the local `main` branch, repository lint, and tests. The repository adapter
runs every configured check on every stop attempt, including repair turns with
`stop_hook_active` set. Unlike the plugin's bounded, fail-open policy, it blocks on
failures, unavailable tools, invalid or disabled configuration, and timeouts;
`max_blocks` and `QUALITY_GATE_DISABLE` do not bypass this repository hook.
Copilot itself has an eight-continuation safety cap that repository hooks cannot
override.

OpenCode 2.4.3 loads [the repository hook](./.opencode/plugins/quality-stop.js)
automatically. Before a top-level session goes idle, it runs the `format` and
`lint` checks from the same configuration. If either fails, OpenCode sends the
diagnostics to the agent for one repair attempt in the same execution and then
checks again. If the checks still fail, the hook logs the remaining diagnostics
and lets the session go idle.

The checks are read-only and require Bun and workspace dependencies
(`bun install --frozen-lockfile`); the lint check additionally requires Node.js
22.18+ or 24+ for Oxlint. Formatting follows `bunfig.toml` exclusions.
Run `bun fmt --changed=main` to fix formatting and rerun all configured checks
after repairs. The runner shares the configured `timeout_sec` budget across checks.

Interested in adding plugins to this marketplace? Check out the plugin development documentation:

- [Plugin Architecture Guide](./AGENTS.md)
- [Marketplace Configuration](./.github/plugin/marketplace.json)
- [Codex marketplace configuration](./.agents/plugins/marketplace.json)
- [OpenCode plugin workspace](./opencode-plugins/README.md)
- [Pi plugin workspace](./pi-plugins/README.md)
