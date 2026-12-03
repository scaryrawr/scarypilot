# Cua Driver MCP for OpenCode

Registers the [cua-driver](https://github.com/trycua/cua/blob/main/libs/cua-driver/README.md)
MCP server (`cua-driver mcp`) so OpenCode exposes native desktop-control
tooling (window inspection, screenshots, input events) without hand-editing
`mcp.servers`. This plugin only declares the server; it does not install or
bundle `cua-driver`.

## Requirements

- OpenCode 2.4.3 with the V2 server plugin API.
- `cua-driver` installed and on `PATH` (macOS, Linux, or Windows):

  ```sh
  /bin/bash -c "$(curl -fsSL https://cua.ai/driver/install.sh)"   # macOS and Linux
  irm https://cua.ai/driver/install.ps1 | iex                       # Windows (PowerShell)
  ```

- macOS: grant Accessibility and Screen Recording to `CuaDriver.app` (or use
  an explicitly supported launch mode such as `--direct`). The driver does
  not render its own authorization modal; see the upstream README's
  "macOS process identity and permissions" section.
- Permission modes: `standard` (promptless default), `bounded`, or
  `unrestricted` (requires `--dangerously-bypass-approvals`). The mode is
  fixed at launch via `CUA_DRIVER_PERMISSION_MODE` /
  `CUA_DRIVER_CAPABILITY_MANIFEST_FILE` / `CUA_DRIVER_CAPABILITY_MANIFEST_APPROVED`
  env vars or the daemon flags; see the upstream permission mode reference.

## Install from this checkout

From the ScaryPilot repository root:

```sh
bun install --frozen-lockfile
bun run build -- --filter=@scarypilot/opencode-cua-driver
```

Add the package directory to `plugins` in the target project's
`opencode.json(c)`, or in your global config to use it across projects:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/scarypilot/opencode-plugins/cua-driver"]
}
```

OpenCode registers the `cua-driver` server (`type: "local"`,
`command: ["cua-driver", "mcp"]`). Run `/mcps` to confirm it connects, and
remove the entry to disable the plugin.

## Options

- `CUA_DRIVER_TEXT_ONLY=1` (or `true`) — starts the server with `--text-only`
  for models that reject image-bearing requests. Text, `snapshot_id`, and
  `element_token` values are unchanged; screenshots are replaced with a text
  note. The flag cannot be combined with `CUA_DRIVER_MCP_ENVELOPES=1`.

## Notes

- The registered server matches the upstream `cua-driver mcp` command. If you
  need a different command line (e.g. a custom permission mode or a specific
  binary path), configure `cua-driver` in `mcp.servers` yourself; the plugin
  leaves an existing `cua-driver` entry untouched.
- Cua Driver drives native apps on your machine, including sending input.
  Review the upstream README before granting permissions or running
  unrestricted automation.
