# Pi packages

ScaryPilot's [Pi](https://pi.dev/) extensions are npm-compatible packages in the root Bun workspace. Pi loads them directly; they are not entries in the Copilot or Codex marketplaces.

| Package | What it does |
| --- | --- |
| [`@scaryrawr/pi-agent-plugins`](agent-plugins/README.md) | Loads compatible marketplace and local plugin skills, MCP definitions, and hooks. |
| [`@scaryrawr/pi-anti-slop`](anti-slop/README.md) | Blocks two high-confidence TypeScript patterns and reports lint findings after edits. |
| [`@scaryrawr/pi-copilot`](copilot/README.md) | Adds account-specific models to Pi's GitHub Copilot provider. |
| [`@scaryrawr/pi-digivolve`](digivolve/README.md) | Runs adaptive background reflection to improve durable repository instructions and skills. |
| [`@scaryrawr/pi-local-llm`](local-llm/README.md) | Discovers models from Ollama, LM Studio, LocalAI, OMLX, Osaurus, and GenieX. |
| [`@scaryrawr/pi-mxc`](sandbox/README.md) | Runs built-in tools through Microsoft MXC; it does not isolate the whole Pi process. |
| [`@scaryrawr/pi-webfetch`](webfetch/README.md) | Adds a tool that converts web pages to Markdown and returns images as image content. |

## Install from a checkout

Use Node.js 24 or newer, the pinned Bun version from the root `package.json`, and an installed Pi host. The workspace tests against the Pi SDK pinned in the package manifests. Check each package README for runtime prerequisites.

From the repository root:

```sh
bun install --frozen-lockfile
pi -e ./pi-plugins/webfetch
```

This loads the package for one invocation. To keep it enabled, install the **package directory**, not the workspace root: `pi install /absolute/path/to/scarypilot/pi-plugins/webfetch`. Read an extension's documentation and source before enabling it; it runs with Pi's OS permissions.

## Development

Follow the [Pi authoring reference](../.agents/skills/create-plugin/references/pi.md). Pi loads the TypeScript entry points in each package's `pi` manifest directly; there is no generated extension bundle to commit. Anti-Slop stages its shared runtime and skill with `bun run build -- --filter=@scaryrawr/pi-anti-slop` before loading from a checkout.

| Command (from repo root) | What it runs |
| --- | --- |
| `bun run check` | Turborepo checks across the workspace, including no-emit type checks for Pi. |
| `bun run test:pi` | The Pi package test suites; also included in `bun run test`. |
| `bun run --filter @scaryrawr/pi-webfetch test:run` | One package's tests. Use `check` for its type check. |
| `bun run lint` | Shared repository lint rules. |
| `bun fmt pi-plugins` | Format Pi source and configuration. |

Tests use Node via Vitest. The MXC native integration and CLI RPC suites require additional prerequisites and are opt-in; see the [MXC guide](sandbox/README.md#develop-and-verify). When packaging, run `bun pm pack --dry-run` in the package directory to inspect shipped files. Do not rely on Bun workspace resolution for production dependencies.

## Migration source

These six packages were imported as a source snapshot from [`scaryrawr/pi-mono@0318d98`](https://github.com/scaryrawr/pi-mono/tree/0318d9821cb3e7e8ee602f29395693d05029face/packages). That repository retains the earlier package history. The packages retain their upstream MIT license declarations. Package names, versions, and native entry points are unchanged by this move; the standalone checkout's workspace tooling and user settings are not part of this workspace.
