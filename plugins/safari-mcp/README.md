# Safari MCP

Connect Copilot CLI or Codex to Apple's local Safari MCP server for browser
automation and web development. This plugin registers `/usr/bin/safaridriver --mcp`;
it does not bundle Safari, install a browser extension, or enable remote
automation for you.

## Prerequisites

- macOS with [Safari 27](https://developer.apple.com/safari/resources/) or later.
- In **Safari > Settings > Advanced**, enable **Show features for web developers**.
- In **Safari > Settings > Developer**, enable **Allow remote automation and
  external agents**.
- A Copilot CLI or Codex version supporting plugins with local MCP servers.
  The client and Safari must run on the same Mac.

Check that `/usr/bin/safaridriver --help` lists `--mcp`. An older driver without
that option cannot run this server.

## Installation

### Copilot CLI

```sh
copilot plugin marketplace add scaryrawr/scarypilot
copilot plugin install safari-mcp@scarypilot
```

### Codex

```sh
codex plugin marketplace add scaryrawr/scarypilot
codex plugin add safari-mcp@scarypilot
```

Start a new session after installing and complete any client permission prompts.
The plugin supplies native manifests for both clients in one shared directory.
Copilot reads `.mcp.json` with top-level server names; Codex reads
`.mcp.codex.json` with an `mcpServers` envelope.

## Usage

Ask for the task directly, for example:

- "Open http://localhost:3000 in Safari and investigate the broken layout."
- "Check the console and failed network requests on my site in Safari."
- "Take a screenshot of this page in Safari at a narrow viewport."

The server advertises tools for tabs, navigation, page content, JavaScript,
screenshots, interactions, console messages, network requests, dialogs, viewport
size, and media emulation. The client discovers the available tools and their
schemas from the installed server. No additional skill is required for these
operations; this plugin deliberately contains no skills or hooks.

If a prompt asks the agent to post agent-authored text through a browser form
(such as a comment or message), include the visible suffix
`- Generated with AI 🤖` once at the end of that text. Do not attribute
user-authored or third-party text this way.

### Safari Technology Preview

Apple also supports [Safari Technology Preview 247 or later](https://developer.apple.com/safari/technology-preview/).
Enable its web developer features and remote automation/external agents in its
own settings. This plugin defaults to stable Safari, not Technology Preview.

To use Technology Preview instead, disable or uninstall this plugin and register
the alternative driver directly with your client's MCP configuration:

```json
{
  "mcpServers": {
    "safari-mcp-stp": {
      "command": "/Applications/Safari Technology Preview.app/Contents/MacOS/safaridriver",
      "args": ["--mcp"]
    }
  }
}
```

For Codex, the equivalent command is:

```sh
codex mcp add safari-mcp-stp -- "/Applications/Safari Technology Preview.app/Contents/MacOS/safaridriver" --mcp
```

Avoid registering the same Safari driver twice through both a plugin and a
manual MCP entry. Do not edit an installed plugin copy to change the driver:
updates can overwrite those edits.

## Troubleshooting and data access

- **Unknown `--mcp` option:** update Safari or use the Technology Preview driver.
- **Connection or automation errors:** confirm the selected browser's developer
  settings allow remote automation and external agents, then restart the client.
- **No Safari tools:** confirm the plugin is enabled and inspect the client's MCP
  server status. Installing this plugin on Windows, Linux, or a remote container
  does not provide access to Safari on your Mac.

Apple states that the MCP server runs locally and makes no network calls of its
own. Browser navigation can still load network resources. Captured page content,
screenshots, and console logs go to the connected agent; subsequent handling
depends on the client and model. Installation does not grant blanket approval
for browser actions.

## Resources and attribution

- [Introducing the Safari MCP server for web developers](https://webkit.org/blog/18136/introducing-the-safari-mcp-server-for-web-developers/)
- [Safari resources](https://developer.apple.com/safari/resources/)
- [Safari Technology Preview](https://developer.apple.com/safari/technology-preview/)
- [Feedback Assistant](https://feedbackassistant.apple.com/) for Safari server issues.

Safari and its MCP server are developed and distributed by Apple under Apple's
terms. This independently maintained registration plugin is part of ScaryPilot
and is licensed under the [MIT license](LICENSE). No Apple
implementation code is redistributed.
