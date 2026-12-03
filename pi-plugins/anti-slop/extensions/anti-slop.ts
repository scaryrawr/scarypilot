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

type Proposal = { content: string; before: string };

async function snapshot(file: string, allowMissing: boolean) {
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

async function project(
  event: ToolCallEvent,
  cwd: string,
  claim: (file: string) => boolean,
  signal?: AbortSignal,
) {
  let proposal: Proposal | undefined;
  const canPreview = async (file: string) => (await isSafeWorkspaceFile(file, cwd)) && claim(file);

  if (isToolCallEventType("write", event)) {
    // Use Pi's path resolver without writing to disk.
    const tool = createWriteTool(cwd, {
      operations: {
        mkdir: async () => {},
        writeFile: async (file, content) => {
          if (!(await canPreview(file)) || Buffer.byteLength(content) > maxBytes) return;

          const before = await snapshot(file, true);

          if (before !== undefined) proposal = { content, before };
        },
      },
    });

    await tool.execute(event.toolCallId, event.input, signal);
  } else if (isToolCallEventType("edit", event)) {
    let before: string | undefined;

    const tool = createEditTool(cwd, {
      operations: {
        access: async (file) => {
          if (await canPreview(file)) before = await snapshot(file, false);

          if (before === undefined) throw new Error("Source is unavailable for preview");
        },
        readFile: async () => Buffer.from(before ?? ""),
        writeFile: async (_, content) => {
          if (before !== undefined && Buffer.byteLength(content) <= maxBytes)
            proposal = { content, before };
        },
      },
    });

    // Let Pi handle invalid or ambiguous edit blocks when the real call runs.
    await tool.execute(event.toolCallId, event.input, signal).catch(() => undefined);
  }

  return proposal;
}

export default function antiSlop(pi: ExtensionAPI) {
  const pending = new Map<string, { file: string; proposal?: Proposal }>();

  pi.on("tool_call", async (event, ctx) => {
    let conflict = false;

    // Pi preflights siblings before running them. Hold the path even if the preview
    // is invalid or too large: the tool may still change the source seen by a sibling.
    function claim(file: string) {
      for (const entry of pending.values()) {
        if (entry.file === file) {
          conflict = true;

          return false;
        }
      }

      pending.set(event.toolCallId, { file });

      return true;
    }

    try {
      const proposal = await project(event, ctx.cwd, claim, ctx.signal);

      if (conflict) {
        return {
          block: true,
          reason:
            "Anti-Slop: Another edit to this file is in progress. Wait for it to finish, then retry using the current file contents.",
        };
      }

      const entry = pending.get(event.toolCallId);

      if (!entry || !proposal) return;

      const { file } = entry;
      const { content, before } = proposal;

      const result = await guard(
        { cwd: ctx.cwd, toolName: "write", toolArgs: { path: file, content } },
        { originals: new Map([[file, before]]) },
      );

      if (result.permissionDecisionReason)
        return { block: true, reason: result.permissionDecisionReason };

      entry.proposal = proposal;
    } catch (error) {
      console.warn("Anti-Slop could not check the proposed edit:", error);
    }
  });

  pi.on("tool_result", async (event, ctx) => {
    const entry = pending.get(event.toolCallId);

    if (!entry?.proposal || event.isError || ctx.signal?.aborted) return;

    const {
      file,
      proposal: { content, before },
    } = entry;

    let advisory: string | undefined;

    try {
      // A write outside these hooks can still invalidate the preview.
      if (!(await isSafeWorkspaceFile(file, ctx.cwd)) || (await snapshot(file, false)) !== content)
        return;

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
