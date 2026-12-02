import { lstat, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Plugin, Skill } from "@opencode/plugin";
import { Error as ToolError, type ToolHooks } from "@opencode/plugin/promise/tool";
import { Type } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import { guard, proposedChanges } from "../dist/hooks/guard.mjs";
import { lintFile } from "../dist/hooks/oxlint-runtime.mjs";
import { reviewEdit } from "../dist/hooks/post-guard.mjs";
import { isSafeWorkspaceFile } from "../dist/skills/anti-slop/scripts/scan.mjs";

const skillPath = fileURLToPath(new URL("../dist/skills/anti-slop/SKILL.md", import.meta.url));
const require = createRequire(import.meta.url);
const maxPendingCalls = 64;
const maxSourceBytes = 1024 * 1024;

const writeInput = Type.Object({ path: Type.String(), content: Type.String() });

const editInput = Type.Object({
  path: Type.String(),
  oldString: Type.String(),
  newString: Type.String(),
  replaceAll: Type.Optional(Type.Boolean()),
});

const patchInput = Type.Object({ patchText: Type.String() });

function editPayload({ tool, input }: Pick<ToolHooks["execute.before"], "tool" | "input">) {
  switch (tool) {
    case "write":
      if (Value.Check(writeInput, input)) {
        return { toolName: "write", toolArgs: { path: input.path, content: input.content } };
      }

      break;
    case "edit":
      if (Value.Check(editInput, input)) {
        return {
          toolName: "edit",
          toolArgs: {
            path: input.path,
            oldString: input.oldString,
            newString: input.newString,
            replaceAll: input.replaceAll ?? false,
          },
        };
      }

      break;
    case "patch":
      if (Value.Check(patchInput, input)) {
        return { toolName: "apply_patch", toolArgs: { patch: input.patchText } };
      }

      break;
  }
}

async function snapshot(cwd: string, payload: NonNullable<ReturnType<typeof editPayload>>) {
  const originals = new Map<string, string>();
  let remainingBytes = maxSourceBytes;

  for (const change of proposedChanges(payload.toolName, payload.toolArgs)) {
    const source = path.resolve(cwd, change.sourceFile);
    const target = path.resolve(cwd, change.file);

    // Machine-qualified and home-relative paths use a different resolver in OpenCode.
    if (
      [change.sourceFile, change.file].some((file) => !path.isAbsolute(file) && /^~|:/.test(file))
    )
      continue;

    if (!(await isSafeWorkspaceFile(source, cwd)) || !(await isSafeWorkspaceFile(target, cwd)))
      continue;

    if (originals.has(source)) continue;

    const info = await lstat(source, { throwIfNoEntry: false });

    if (!info && change.created) {
      originals.set(source, "");
    } else if (info?.isFile() && info.size <= remainingBytes) {
      originals.set(source, await readFile(source, "utf8"));
      remainingBytes -= info.size;
    }
  }

  return originals;
}

function remember<Value>(entries: Map<string, Value>, key: string, value: Value) {
  // Interrupted calls may never run the matching after hook.
  const oldest = entries.keys().next().value;

  if (oldest !== undefined && entries.size >= maxPendingCalls && !entries.has(key))
    entries.delete(oldest);
  entries.set(key, value);
}

export default Plugin.define({
  id: "scarypilot-anti-slop",
  async setup(ctx) {
    const markdown = await readFile(skillPath, "utf8");

    // The canonical skill has one plain-text description in its front matter.
    const skill = /^---\r?\nname: (.+)\r?\ndescription: (.+)\r?\n---\r?\n\s*([\s\S]+)$/.exec(
      markdown,
    );

    if (!skill) throw new Error("Anti-Slop skill front matter is invalid");
    const [, name, description, content] = skill;
    await ctx.skill.transform((editor) => {
      if (editor.get(name)) return;
      editor.add({
        id: Skill.ID.make(name),
        name: Skill.Name.make(name),
        description,
        path: Skill.Info.fields.path.make(skillPath),
        content,
      });
    });

    if (ctx.location.workspaceID) return;

    const cwd = ctx.location.directory;
    const pending = new Map<string, Map<string, string>>();
    const codeModeFeedback = new Map<string, string>();
    const oxlint = path.join(path.dirname(require.resolve("oxlint/package.json")), "bin", "oxlint");

    await ctx.tool.hook("execute.before", async (event) => {
      const payload = editPayload(event);

      if (!payload) return;

      const call = event.sessionID + ":" + event.id;
      let reason: string | undefined;

      try {
        // Hooks do not expose the active filesystem or working directory in Machines mode.
        if ((await ctx.tool.list()).some((tool) => tool.id === "cd")) return;
        const originals = await snapshot(cwd, payload);

        if (originals.size === 0) return;

        remember(pending, call, originals);
        const result = await guard({ cwd, ...payload }, { originals });
        reason = result.permissionDecisionReason;
      } catch (error) {
        console.warn("Anti-Slop could not check the proposed edit:", error);
      }

      if (reason) {
        pending.delete(call);
        throw new ToolError({ message: reason });
      }
    });

    await ctx.tool.hook("execute.after", async (event) => {
      const call = event.sessionID + ":" + event.id;
      const originals = pending.get(call);
      const message = event.sessionID + ":" + event.messageID;
      let advisory: string | undefined;

      pending.delete(call);

      if (event.tool === "execute" && !event.codemode) {
        advisory = codeModeFeedback.get(message);
        codeModeFeedback.delete(message);
      } else if (originals && event.status === "completed") {
        const payload = editPayload(event);

        if (!payload) return;

        try {
          const result = await reviewEdit(
            {
              cwd,
              ...payload,
              toolResult: { resultType: "success" },
            },
            {
              originals,
              lint: (file, cwd, options) =>
                lintFile(file, cwd, { ...options, executable: oxlint, node: "node" }),
            },
          );

          advisory = result.additionalContext;
        } catch (error) {
          advisory = `Anti-Slop full checks could not run: ${error instanceof Error ? error.message : String(error)}`;
        }

        if (advisory && event.codemode) {
          // Keep the native structured output intact; the outer execute call carries the advisory.
          const feedback = codeModeFeedback.get(message);
          remember(
            codeModeFeedback,
            message,
            (feedback ? feedback + "\n\n" + advisory : advisory).slice(0, 8000),
          );

          return;
        }
      }

      if (!advisory || event.status !== "completed") return;
      const { content, output } = event.result;

      const text =
        typeof content === "string"
          ? content
          : typeof output === "string"
            ? output
            : JSON.stringify(output ?? null);

      const parts = Array.isArray(content) ? content : [{ type: "text" as const, text }];
      event.result = { ...event.result, content: [...parts, { type: "text", text: advisory }] };
    });
  },
});
