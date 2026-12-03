import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createEditTool,
  createWriteTool,
  discoverAndLoadExtensions,
  ExtensionRunner,
  ModelRegistry,
  ModelRuntime,
  SessionManager,
  type ToolCallEvent,
} from "@earendil-works/pi-coding-agent";
import { afterAll, beforeAll, expect, it } from "vitest";

let root: string;
let cwd: string;
let runner: ExtensionRunner;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "pi-anti-slop-")));
  cwd = join(root, "workspace");
  const agentDir = join(root, "agent");

  await mkdir(cwd);
  await mkdir(agentDir);

  const loaded = await discoverAndLoadExtensions(
    [fileURLToPath(new URL("../extensions/anti-slop.ts", import.meta.url))],
    cwd,
    agentDir,
  );

  expect(loaded.errors).toEqual([]);

  const runtime = await ModelRuntime.create({
    authPath: join(agentDir, "auth.json"),
    modelsPath: null,
    refreshOnCreate: false,
  });

  runner = new ExtensionRunner(
    loaded.extensions,
    loaded.runtime,
    cwd,
    SessionManager.inMemory(cwd),
    new ModelRegistry(runtime),
  );
});

afterAll(async () => {
  if (root) await rm(root, { force: true, recursive: true });
});

let sequence = 0;

async function start(input: WriteCall | EditCall) {
  const toolCallId = `call-${++sequence}`;
  const event = { type: "tool_call" as const, toolCallId, ...input };
  const decision = await runner.emitToolCall(event);

  return { event, decision };
}

async function run(input: WriteCall | EditCall) {
  return finish(await start(input));
}

async function finish({ event, decision }: Awaited<ReturnType<typeof start>>) {
  const { toolCallId, toolName } = event;
  const end = { type: "tool_execution_end" as const, toolCallId, toolName };

  if (decision?.block) {
    await runner.emit({ ...end, result: decision.reason, isError: true });

    return { decision };
  }

  const result =
    event.toolName === "write"
      ? await createWriteTool(cwd).execute(toolCallId, event.input)
      : await createEditTool(cwd).execute(toolCallId, event.input);

  const feedback = await runner.emitToolResult({
    type: "tool_result",
    toolName: event.toolName,
    toolCallId,
    input: event.input,
    ...result,
    isError: false,
  });

  await runner.emit({ ...end, result: feedback ?? result, isError: false });

  return { decision, feedback };
}

type WriteCall = Pick<Extract<ToolCallEvent, { toolName: "write" }>, "toolName" | "input">;

type EditCall = Pick<Extract<ToolCallEvent, { toolName: "edit" }>, "toolName" | "input">;

it("blocks a new unknown-only alias before Pi writes the file", async () => {
  const { decision } = await run({
    toolName: "write",
    input: { path: "blocked.ts", content: "export type Json = unknown;\n" },
  });

  expect(decision?.reason).toMatch(/Anti-Slop rejected.*unknown/);
  await expect(readFile(join(cwd, "blocked.ts"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("blocks a chained assertion formed across two Pi edit blocks", async () => {
  const original = "export const value = input as string;\n";

  await writeFile(join(cwd, "batch.ts"), original);

  const { decision } = await run({
    toolName: "edit",
    input: {
      path: "batch.ts",
      edits: [
        { oldText: "input as", newText: "input as unknown" },
        { oldText: " string;", newText: " as string;" },
      ],
    },
  });

  expect(decision?.reason).toMatch(/Anti-Slop rejected.*chained/);
  expect(await readFile(join(cwd, "batch.ts"), "utf8")).toBe(original);
});

it("rejects an overlapping edit and checks the retry against the updated file", async () => {
  await writeFile(join(cwd, "parallel.ts"), "export const value = input;\n");

  const first = await start({
    toolName: "edit",
    input: { path: "parallel.ts", edits: [{ oldText: "input", newText: "input as unknown" }] },
  });

  const second: EditCall = {
    toolName: "edit",
    input: { path: join(cwd, "parallel.ts"), edits: [{ oldText: ";", newText: " as string;" }] },
  };

  const overlap = await run(second);

  expect(overlap.decision).toMatchObject({
    block: true,
    reason: expect.stringContaining("in progress"),
  });
  await finish(first);

  const retry = await run(second);

  expect(retry.decision).toMatchObject({ block: true, reason: expect.stringContaining("chained") });
  expect(await readFile(join(cwd, "parallel.ts"), "utf8")).toBe(
    "export const value = input as unknown;\n",
  );
});

it("reports a new Effect finding without reporting existing violations or undoing the edit", async () => {
  await writeFile(join(cwd, "package.json"), JSON.stringify({ dependencies: { effect: "3.0.0" } }));
  await writeFile(
    join(cwd, "advice.ts"),
    "export type Legacy = unknown;\n\nexport const tag = false;\n",
  );
  const content = 'export const tag = error._tag === "Bad";';

  const { feedback } = await run({
    toolName: "edit",
    input: {
      path: "advice.ts",
      edits: [{ oldText: "export const tag = false;", newText: content }],
    },
  });

  const text = feedback?.content
    ?.flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");

  expect(text).toContain("advice.ts:3 anti-slop-effect(no-manual-tag-comparison)");
  expect(text).not.toContain("no-unknown-type-aliases");
  expect(await readFile(join(cwd, "advice.ts"), "utf8")).toContain(content);
});

it("skips generated files and paths outside the workspace", async () => {
  for (const [file, marker] of [
    ["generated.ts", "// @generated\n"],
    ["../outside.ts", ""],
  ] as const) {
    const { decision, feedback } = await run({
      toolName: "write",
      input: { path: file, content: `${marker}type Json = unknown;\n` },
    });

    expect(decision).toBeUndefined();
    expect(feedback).toBeUndefined();
  }
});

it.skipIf(process.platform === "win32")(
  "does not apply Anti-Slop checks to symlinked paths",
  async () => {
    const target = join(root, "symlink-target.ts");

    await writeFile(target, "export const previous = 1;\n");
    await symlink(target, join(cwd, "symlink.ts"));

    const { decision, feedback } = await run({
      toolName: "write",
      input: { path: "symlink.ts", content: "type Json = unknown;\n" },
    });

    expect(decision).toBeUndefined();
    expect(feedback).toBeUndefined();
  },
);
