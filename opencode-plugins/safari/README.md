# Safari MCP for OpenCode

Registers Apple's local Safari MCP server (`safaridriver --mcp`) so OpenCode
exposes Safari page inspection and browser tooling to the agent. This plugin
only declares the server; it does not bundle Safari, which must be installed.

The registered tools match the Copilot/Codex publication, which shares the same
underlying server: [plugins/safari-mcp](../../plugins/safari-mcp/README.md).

## Requirements

- OpenCode 2.4.3 with the V2 server plugin API.
- macOS with Safari 27 or later, remote automation enabled, and Apple's
  `safaridriver` available at `/usr/bin/safaridriver`.

## Install from this checkout

From the ScaryPilot repository root:

```sh
bun install --frozen-lockfile
bun run build -- --filter=@scarypilot/opencode-safari
```

Add the package directory to `plugins` in the target project's
`opencode.json(c)`, or in your global config to use it across projects:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/scarypilot/opencode-plugins/safari"]
}
```

OpenCode registers the `safari-mcp` server (`type: "local"`,
`command: ["/usr/bin/safaridriver", "--mcp"]`). Run `/mcps` to confirm it
connects, and remove the entry to disable the plugin.
