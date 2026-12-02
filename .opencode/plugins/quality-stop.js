import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const id = "scarypilot.repository-quality";
const run = promisify(execFile);
const runner = fileURLToPath(new URL("../../tools/repository-quality.mjs", import.meta.url));

export default {
  id,
  async setup(ctx) {
    const hook = await ctx.session.hook("experimental.idle", async ({ sessionID }) => {
      const session = await ctx.session.get({ sessionID });

      if (session.parentID) return;

      let reason;

      try {
        const { stdout } = await run("node", [runner, "format", "lint"]);
        reason = JSON.parse(stdout).reason;
      } catch (error) {
        const detail = error.stderr?.trim() || error.message;
        reason = `Repository quality checks could not run: ${detail}`;
      }

      if (!reason) return;

      // These timestamps change at execution boundaries, not at compaction or reload.
      const execution = JSON.stringify([session.time.busy, session.time.idle]);

      if ((await ctx.storage.get(sessionID)) === execution) {
        console.warn(`[${id}] ${sessionID} is still failing after a repair attempt:\n${reason}`);
        return;
      }

      await ctx.storage.set(sessionID, execution);
      await ctx.session.synthetic({
        sessionID,
        description: "Repository quality checks failed",
        text: reason,
      });
    });

    return () => hook.dispose();
  },
};
