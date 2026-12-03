import { Plugin } from "@opencode/plugin";

// Registers the local cua-driver MCP server so OpenCode exposes native
// desktop-control tooling (window inspection, screenshots, input events)
// without the user hand-editing `mcp.servers`. The server itself is the
// user's installed `cua-driver` executable (`cua-driver mcp`); this plugin
// only wires up the command.
//
// Set CUA_DRIVER_TEXT_ONLY=1 (or "true") to start the server with
// `--text-only` for models that reject image-bearing requests. Text,
// snapshot_id, and element_token values are unchanged; screenshots are
// replaced with a text note. The flag cannot be combined with
// CUA_DRIVER_MCP_ENVELOPES=1.
export default Plugin.define({
  id: "scarypilot-cua-driver",
  async setup(ctx) {
    const args = ["mcp"];

    const textOnly = process.env.CUA_DRIVER_TEXT_ONLY;

    if (textOnly === "1" || textOnly === "true") {
      args.push("--text-only");
    }

    await ctx.mcp.transform((editor) => {
      if (editor.get("cua-driver")) return;
      editor.set("cua-driver", {
        type: "local",
        command: ["cua-driver", ...args],
      });
    });
  },
});
