import { Plugin } from "@opencode/plugin";

// Registers Apple's local Safari MCP server so OpenCode exposes Safari tooling
// (page inspection, browser interactions, screenshots, console and network
// logs) without the user hand-editing `mcp.servers`. The server itself is
// Apple's `safaridriver --mcp`; this plugin only wires up the command.
export default Plugin.define({
  id: "scarypilot-safari",
  async setup(ctx) {
    await ctx.mcp.transform((editor) => {
      if (editor.get("safari-mcp")) return;
      editor.set("safari-mcp", {
        type: "local",
        command: ["/usr/bin/safaridriver", "--mcp"],
      });
    });
  },
});
