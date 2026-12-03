import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  discoverAndLoadExtensions,
  createAgentSession,
  DefaultResourceLoader,
  SettingsManager,
  createReadToolDefinition,
  createWriteToolDefinition,
  createEditToolDefinition,
  createLsToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  initTheme,
  ExtensionRunner,
  ModelRegistry,
  ModelRuntime,
  SessionManager,
  keyText,
  keyHint,
  type CreateAgentSessionOptions,
  type ToolRenderers,
  type ToolExecutionComponent,
} from "@earendil-works/pi-coding-agent";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { defaultConfig, getConfigPath, writeConfig } from "../extensions/config.js";

let directory: string;
let cwd: string;
let runner: ExtensionRunner;
let runtime: ModelRuntime;
const originalAgentDir = process.env.PI_CODING_AGENT_DIR;

beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), "pi-mxc-registration-"));
  cwd = join(directory, "workspace");
  const agentDir = join(directory, "agent");

  mkdirSync(cwd);
  mkdirSync(agentDir);
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const loaded = await discoverAndLoadExtensions(
    [fileURLToPath(new URL("../extensions/mxc.ts", import.meta.url))],
    cwd,
    agentDir,
  );

  expect(loaded.errors).toEqual([]);

  runtime = await ModelRuntime.create({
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

async function command(args: string) {
  const sandbox = runner.getCommand("sandbox");

  if (!sandbox) throw new Error("Missing sandbox command.");
  await sandbox.handler(args, runner.createCommandContext());
}

beforeEach(async () => {
  writeConfig(defaultConfig());
  writeFileSync(join(cwd, "local.txt"), "changed");
  await command("reset");
});

afterAll(() => {
  if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
  rmSync(directory, { recursive: true, force: true });
});

async function execute(
  name: string,
  params: {
    path?: string;
    content?: string;
    command?: string;
    pattern?: string;
    edits?: readonly { oldText: string; newText: string }[];
  },
) {
  const tool = runner.getToolDefinition(name);

  if (!tool) throw new Error(`Missing registered tool: ${name}`);

  return tool.execute(
    "test",
    params,
    undefined,
    undefined,
    runner.createToolContext("test", undefined),
  );
}

describe("actual Pi extension registration", () => {
  it("replaces all built-in filesystem and execution tools", () => {
    expect(
      runner
        .getAllRegisteredTools()
        .map((tool) => tool.definition.name)
        .sort(),
    ).toEqual(["bash", "edit", "find", "grep", "ls", "powershell", "read", "write"]);
  });

  it.each([
    {
      name: "Pi defaults",
      options: {},
      defaults: undefined,
      expected: ["bash", "edit", "read", "write"],
    },
    {
      name: "configured defaults",
      options: {},
      defaults: ["grep", "ls"],
      expected: ["grep", "ls"],
    },
    {
      name: "default modifiers",
      options: { tools: ["+find", "-write"] },
      defaults: undefined,
      expected: ["bash", "edit", "find", "read"],
    },
    {
      name: "explicit selection",
      options: { tools: ["find", "powershell"] },
      defaults: undefined,
      expected: ["find", "powershell"],
    },
    {
      name: "disabled built-ins",
      options: { noTools: "builtin" },
      defaults: undefined,
      expected: [],
    },
    {
      name: "excluded tools",
      options: { excludeTools: ["edit"] },
      defaults: undefined,
      expected: ["bash", "read", "write"],
    },
  ] satisfies {
    name: string;
    options: Pick<CreateAgentSessionOptions, "tools" | "noTools" | "excludeTools">;
    defaults: string[] | undefined;
    expected: string[];
  }[])(
    "preserves active tools for $name, including after reload and opt-out",
    async ({ options, defaults, expected }) => {
      const agentDir = join(directory, "agent");

      const settingsManager = defaults
        ? SettingsManager.inMemory({ defaultTools: defaults })
        : SettingsManager.inMemory();

      const resourceLoader = new DefaultResourceLoader({
        cwd,
        agentDir,
        settingsManager,
        additionalExtensionPaths: [fileURLToPath(new URL("../extensions/mxc.ts", import.meta.url))],
        noSkills: true,
        noPromptTemplates: true,
        noThemes: true,
        noContextFiles: true,
      });

      await resourceLoader.reload();
      expect(resourceLoader.getExtensions().errors).toEqual([]);

      const { session } = await createAgentSession({
        ...options,
        cwd,
        agentDir,
        modelRuntime: runtime,
        settingsManager,
        resourceLoader,
        sessionManager: SessionManager.inMemory(cwd),
      });

      try {
        expect(session.getActiveToolNames().sort()).toEqual(expected);
        await session.reload();
        expect(session.getActiveToolNames().sort()).toEqual(expected);
        await session.prompt("/sandbox off");
        expect(session.getActiveToolNames().sort()).toEqual(expected);
      } finally {
        session.dispose();
      }
    },
  );

  it("matches the built-in collapsed and expanded rendering for large results", () => {
    initTheme("dark", false);

    const output = Array.from(
      { length: 100 },
      (_, index) => `line ${index} ${"x".repeat(150)}`,
    ).join("\n");

    const theme = runner.getUIContext().theme;

    const render = (
      definition: NonNullable<ConstructorParameters<typeof ToolExecutionComponent>[4]>,
      expanded: boolean,
    ) => {
      const args = { path: "large.txt", content: output, command: "printf many" };

      const context: Parameters<NonNullable<ToolRenderers["renderCall"]>>[2] = {
        args,
        toolCallId: "render-test",
        invalidate() {},
        lastComponent: undefined,
        state: {},
        cwd,
        executionStarted: true,
        argsComplete: false,
        isPartial: false,
        expanded,
        showImages: false,
        isError: false,
        durationMs: undefined,
        outputPad: 1,
        keyText,
        keyHint,
      };

      const call = definition.renderCall?.(args, theme, context).render(80) ?? [];

      const result =
        definition
          .renderResult?.(
            { content: [{ type: "text", text: output }], details: undefined },
            { expanded, isPartial: false },
            theme,
            context,
          )
          .render(80) ?? [];

      return [...call, ...result];
    };

    for (const factory of [
      createReadToolDefinition,
      createWriteToolDefinition,
      createEditToolDefinition,
      createLsToolDefinition,
      createFindToolDefinition,
      createGrepToolDefinition,
    ]) {
      const original = factory(cwd);
      const registered = runner.getToolDefinition(original.name);

      if (!registered) throw new Error(`Missing registered tool: ${original.name}`);
      expect(registered.renderCall).toBeDefined();
      expect(registered.renderResult).toBeDefined();
      expect(registered.renderShell).toBe(original.renderShell);

      for (const expanded of [false, true]) {
        expect(render(registered, expanded)).toEqual(render(original, expanded));
      }

      if (original.name !== "edit") {
        expect(render(registered, false).length).toBeLessThan(render(registered, true).length);
      }
    }
  });

  it("explicit opt-out restores built-in local file behavior", async () => {
    await command("off");
    await execute("write", { path: "local.txt", content: "original" });
    await execute("edit", {
      path: "local.txt",
      edits: [{ oldText: "original", newText: "changed" }],
    });
    expect(readFileSync(join(cwd, "local.txt"), "utf8")).toBe("changed");
    expect((await execute("read", { path: "local.txt" })).content).toEqual([
      { type: "text", text: "changed" },
    ]);
    expect((await execute("ls", {})).content).toEqual([{ type: "text", text: "local.txt" }]);
  });

  it("malformed policy blocks every replacement even after an explicit opt-out", async () => {
    await command("off");
    writeFileSync(getConfigPath(), "{");

    for (const [name, params] of [
      ["read", { path: "local.txt" }],
      ["write", { path: "local.txt", content: "escape" }],
      ["edit", { path: "local.txt", edits: [{ oldText: "changed", newText: "escape" }] }],
      ["ls", {}],
      ["find", { pattern: "*" }],
      ["grep", { pattern: "changed" }],
      ["bash", { command: "echo escape" }],
      ["powershell", { command: "echo escape" }],
    ] as const) {
      await expect(execute(name, params)).rejects.toThrow("blocked");
    }

    expect(readFileSync(join(cwd, "local.txt"), "utf8")).toBe("changed");
  });

  it("blocks PowerShell while sandboxing is enabled rather than executing locally", async () => {
    writeConfig(defaultConfig());
    await expect(execute("powershell", { command: "echo escape" })).rejects.toThrow(
      "PowerShell is not supported",
    );
  });
});
