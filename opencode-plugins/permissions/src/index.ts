import { Plugin } from "@opencode/plugin";
import { configureReview } from "./decisions.ts";
import { grepTargets } from "./grep.ts";
import { evaluate } from "./policy.ts";

export default Plugin.define({
  id: "scarypilot-permissions",
  async setup(ctx) {
    const policy = {
      directory: ctx.location.directory,
      project: ctx.location.project.directory,
      remote: Boolean(ctx.location.workspaceID),
      askManifests:
        typeof ctx.options.askManifests === "boolean" ? ctx.options.askManifests : undefined,
    };

    const review = configureReview(ctx.options, process.env, (input, options) =>
      ctx.experimental.generate.decisions(input, options),
    );

    // Machines can change the tool cwd independently of the plugin location.
    // The server SDK exposes the cd tool but not its per-step working directory.
    let machines = true;

    await ctx.tool.transform((editor) => {
      machines = editor.get("cd") !== undefined;
    });

    await ctx.permission.hook("evaluate", async (event) => {
      evaluate(event, { ...policy, machines });
      await review?.(event);
    });

    // The grep permission resource is the query, not the file being searched.
    await ctx.tool.hook(
      "execute.before",
      async ({ tool, input, sessionID, agent, messageID, id }) => {
        if (tool !== "grep") return;

        const source = { type: "tool" as const, messageID, id };

        const root = machines || ctx.location.workspaceID ? undefined : ctx.location.directory;

        const resources = await grepTargets(
          input,
          root,
          (directory) =>
            ctx.permission.assert({
              action: "external_directory",
              resources: [`${directory}/*`],
              sessionID,
              agent,
              source,
            }),
          undefined,
          policy.project,
        );

        if (!resources.length) return;

        await ctx.permission.assert({
          action: "read",
          resources,
          sessionID,
          agent,
          source,
        });
      },
    );
  },
});
