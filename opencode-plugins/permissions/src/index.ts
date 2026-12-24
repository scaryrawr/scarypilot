import { Plugin } from "@opencode/plugin";
import { configureReview } from "./decisions.ts";
import { evaluate, grepTargets } from "./policy.ts";

export default Plugin.define({
  id: "scarypilot-permissions",
  async setup(ctx) {
    const askManifests = ctx.options.askManifests !== false;

    const review = configureReview(ctx.options, process.env, (input, options) =>
      ctx.experimental.generate.decisions(input, options),
    );

    await ctx.permission.hook("evaluate", async (event) => {
      evaluate(event, askManifests);
      await review?.(event);
    });

    // The grep permission resource is the query, not the file being searched.
    await ctx.tool.hook(
      "execute.before",
      async ({ tool, input, sessionID, agent, messageID, id }) => {
        if (tool !== "grep") return;

        const resources = grepTargets(input);

        if (!resources.length) return;

        await ctx.permission.assert({
          action: "read",
          resources,
          sessionID,
          agent,
          source: { type: "tool", messageID, id },
        });
      },
    );
  },
});
