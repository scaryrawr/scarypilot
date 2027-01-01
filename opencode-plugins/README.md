# OpenCode plugins

This directory is the Bun workspace for OpenCode plugin packages. Each plugin
lives in `opencode-plugins/<name>/` and is distributed as an npm package.

| Package | Purpose |
| --- | --- |
| [`@scaryrawr/opencode-anti-slop`](./anti-slop/README.md) | JavaScript and TypeScript edit checks and the shared Anti-Slop skill. |
| [`@scaryrawr/opencode-lint`](./lint/README.md) | Detects a project's linters (Bun, Oxlint, Biome, Ruff, Go, Cargo Clippy, Blood, clang-tidy, ShellCheck) and runs them at the end of an agent turn. |
| [`@scaryrawr/opencode-permissions`](./permissions/README.md) | Reviews allowed operations with an optional decision model and prompts for common package additions. |
| [`@scaryrawr/opencode-safari`](./safari/README.md) | Registers Apple's local Safari MCP server (`safaridriver --mcp`) for Safari page inspection and browser automation. |
| [`@scaryrawr/opencode-cua-driver`](./cua-driver/README.md) | Registers the `cua-driver mcp` MCP server for native macOS/Windows/Linux desktop control. |
| [`@scaryrawr/opencode-local-llm`](./local-llm/README.md) | Discovers local models for OpenCode, with OMLX support. |

## Add a plugin

Use the repo-local [`create-plugin` skill](../.agents/skills/create-plugin/SKILL.md).
In OpenCode, mention it and describe the feature you want:

> @create-plugin Add OpenCode support for our workspace summary plugin, reusing the portable helper from its Copilot and Codex publications.

The skill covers shared implementation, host-specific packaging, and version
compatibility. An OpenCode package only needs to export the parts it uses.

## Workspace commands

Run these from the repository root:

```sh
bun install
bun run check
bun run build
bun run test
bun run lint
```

Turborepo caches workspace builds locally. To build or type-check one package,
use `bun run build -- --filter=<package-name>` or
`bun run check -- --filter=<package-name>`. Include generated assets required
at load time, such as Desktop's `dist/gui-experimental.cjs`, with the package.
CI checks declared exports before building and checks for bundle changes after.

See the [OpenCode plugin guide](https://opencode.ai/docs/build/plugins) for
the supported APIs and installation options.

## npm releases

See [npm staged publishing](../docs/npm-publishing.md) for the OIDC trusted
publisher setup, protected release environment, and maintainer approval flow.
