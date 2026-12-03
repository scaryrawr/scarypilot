import { lstat, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import {
  createEditTool,
  createWriteTool,
  isToolCallEventType,
  type ExtensionAPI,
  type ToolCallEvent,
} from "@earendil-works/pi-coding-agent";
import { guard } from "../dist/hooks/guard.mjs";
import { lintFile } from "../dist/hooks/oxlint-runtime.mjs";
import { reviewEdit } from "../dist/hooks/post-guard.mjs";
import { isSafeWorkspaceFile } from "../dist/skills/anti-slop/scripts/scan.mjs";

const require = createRequire(import.meta.url);
const maxBytes = 1024 * 1024;
const maxPending = 64;

async function snapshot(file: string, cwd: string, allowMissing: boolean) {
  if (!(await isSafeWorkspaceFile(file, cwd))) return;

  try {
    const info = await lstat(file);

    if (info.isFile() && info.size <= maxBytes) return readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return allowMissing ? "" : undefined;
    }

    throw error;
  }
}

async function project(event: ToolCallEvent, cwd: string, signal?: AbortSignal) {
  let proposal: { path: string; content: string; before: string } | undefined;

  if (isToolCallEventType("write", event)) {
    if (Buffer.byteLength(event.input.content) > maxBytes) return;

    // Use Pi's path resolver without writing to disk.
    const tool = createWriteTool(cwd, {
      operations: {
        mkdir: async () => {},
        writeFile: async (file, content) => {
          const before = await snapshot(file, cwd, true);

          if (before !== undefined) proposal = { path: file, content, before };
        },
      },
    });

    await tool.execute(event.toolCallId, event.input, signal);
  } else if (isToolCallEventType("edit", event)) {
    let before: string | undefined;

    const tool = createEditTool(cwd, {
      operations: {
        access: async (file) => {
          before = await snapshot(file, cwd, false);

          if (before === undefined) throw new Error("Source is unavailable for preview");
        },
        readFile: async () => Buffer.from(before ?? ""),
        writeFile: async (file, content) => {
          if (before !== undefined && Buffer.byteLength(content) <= maxBytes)
            proposal = { path: file, content, before };
        },
      },
    });

    // Let Pi handle invalid or ambiguous edit blocks when the real call runs.
    await tool.execute(event.toolCallId, event.input, signal).catch(() => undefined);
  }

  return proposal;
}

export default function antiSlop(pi: ExtensionAPI) {
  const pending = new Map<string, NonNullable<Awaited<ReturnType<typeof project>>>>();

  pi.on("tool_call", async (event, ctx) => {
    try {
      const proposal = await project(event, ctx.cwd, ctx.signal);

      if (!proposal) return;

      const { path: file, content, before } = proposal;

      const result = await guard(
        { cwd: ctx.cwd, toolName: "write", toolArgs: { path: file, content } },
        { originals: new Map([[file, before]]) },
      );

      if (result.permissionDecisionReason)
        return { block: true, reason: result.permissionDecisionReason };

      const oldest = pending.keys().next().value;

      if (oldest !== undefined && pending.size >= maxPending) pending.delete(oldest);
      pending.set(event.toolCallId, proposal);
    } catch (error) {
      console.warn("Anti-Slop could not check the proposed edit:", error);
    }
  });

  pi.on("tool_result", async (event, ctx) => {
    const proposal = pending.get(event.toolCallId);

    pending.delete(event.toolCallId);

    if (!proposal || event.isError || ctx.signal?.aborted) return;

    const { path: file, content, before } = proposal;
    let advisory: string | undefined;

    try {
      // A concurrent edit can invalidate the preview. Do not attribute its lines to this call.
      if ((await snapshot(file, ctx.cwd, false)) !== content) return;

      const result = await reviewEdit(
        {
          cwd: ctx.cwd,
          toolName: "write",
          toolArgs: { path: file, content },
          toolResult: { resultType: "success" },
        },
        {
          originals: new Map([[file, before]]),
          lint: (file, cwd, options) => {
            const executable = path.join(
              path.dirname(require.resolve("oxlint/package.json")),
              "bin",
              "oxlint",
            );

            return lintFile(file, cwd, { ...options, executable });
          },
        },
      );

      advisory = result.additionalContext;
    } catch (error) {
      advisory = `Anti-Slop full checks could not run: ${error instanceof Error ? error.message : String(error)}`;
    }

    if (advisory && !ctx.signal?.aborted) {
      return {
        content: [...event.content, { type: "text" as const, text: advisory }],
        ...(event.structuredContent !== undefined && {
          structuredContent: event.structuredContent,
        }),
      };
    }
  });

  pi.on("tool_execution_end", (event) => {
    pending.delete(event.toolCallId);
  });
  pi.on("session_shutdown", () => pending.clear());
}
