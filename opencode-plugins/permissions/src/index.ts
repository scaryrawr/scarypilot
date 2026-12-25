import { Plugin } from "@opencode/plugin";
import { configureReview } from "./decisions.ts";

// Only common direct invocations. Leave wrappers, aliases and option syntax
// to the decision model; OpenCode supplies one resource per scanned command.
const additions = [
  /^(?:npm|pnpm|bun|yarn)\s+(?:add\b|(?:i|install)\s+(?:[^-\s]|-g\b|--global\b))/u,
  /^(?:yarn\s+global\s+add|(?:cargo|uv)\s+add|(?:pip3?|pipx|brew|cargo|uv\s+tool)\s+install)\b/u,
];

export default Plugin.define({
  id: "scarypilot-permissions",
  async setup(ctx) {
    const review = configureReview(ctx.options, process.env, (input, options) =>
      ctx.experimental.generate.decisions(input, options),
    );

    await ctx.permission.hook("evaluate", async (event) => {
      if (event.effect !== "allow") return;

      if (
        ctx.options.askPackages !== false &&
        event.action === "shell" &&
        event.resources.some((command) => additions.some((rule) => rule.test(command.trimStart())))
      ) {
        event.effect = "ask";
        event.message = "Review this package installation.";

        return;
      }

      await review?.(event);
    });
  },
});
