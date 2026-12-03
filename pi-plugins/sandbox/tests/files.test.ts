import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  createEditTool,
  createFindTool,
  createLsTool,
  createReadTool,
  createWriteTool,
} from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { defaultConfig } from "../extensions/config.js";
import { createFileOperations, fileRuntimePaths } from "../extensions/files.js";
import type { SandboxSpawner } from "../extensions/runtime.js";

// Exercise the real worker and stdio protocol without claiming native enforcement.
const localWorker: SandboxSpawner = async (request) => {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("../extensions/file-worker.mjs", import.meta.url))],
    {
      cwd: request.workingDirectory,
      env: { ...process.env, ...request.environment },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );

  const result = new Promise<{ exitCode: number; timedOut: boolean }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve({ exitCode: code ?? 1, timedOut: false }));
  });

  return {
    standardInput: child.stdin,
    standardOutput: child.stdout,
    standardError: child.stderr,
    warnings: [],
    wait: () => result,
    kill: () => {
      child.kill();
    },
    dispose: () => {
      child.kill();
    },
  };
};

let cwd: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "pi-mxc-files-"));
});

afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function operations(signal?: AbortSignal, spawnProcess = localWorker) {
  return createFileOperations({
    config: defaultConfig(),
    backend: "seatbelt",
    cwd,
    signal,
    spawnProcess,
  });
}

// These tests launch real Node workers; cold startup on a shared CI runner can exceed 5 seconds.
describe("sandboxed file tool adapters and worker protocol", { timeout: 15_000 }, () => {
  it("preserves text offsets, limits and structured read results", async () => {
    writeFileSync(join(cwd, "text.txt"), "first\nsecond\nthird\nfourth");
    const ops = operations();
    const tool = createReadTool(cwd, { operations: ops.readable });
    const result = await tool.execute("read", { path: "text.txt", offset: 2, limit: 1 });

    expect(result.content).toEqual([
      { type: "text", text: "second\n\n[2 more lines in file. Use offset=3 to continue.]" },
    ]);
    expect(result.structuredContent).toBe(
      "second\n\n[2 more lines in file. Use offset=3 to continue.]",
    );
  });

  it.each(["lines", "bytes"] as const)(
    "preserves the built-in read %s truncation and continuation notice",
    async (kind) => {
      const content =
        kind === "lines"
          ? Array.from({ length: DEFAULT_MAX_LINES + 100 }, (_, index) => `line ${index}`).join(
              "\n",
            )
          : Array.from({ length: 100 }, () => "界".repeat(400)).join("\n");

      const path = join(cwd, "large.txt");

      writeFileSync(path, content);
      const sandboxed = createReadTool(cwd, { operations: operations().readable });
      const original = createReadTool(cwd);
      const result = await sandboxed.execute("read", { path });
      const expected = await original.execute("read", { path });

      expect(result).toEqual(expected);
      expect(result.details?.truncation?.truncated).toBe(true);
      expect(result.details?.truncation?.truncatedBy).toBe(kind);
      expect(result.details?.truncation?.outputBytes).toBeLessThanOrEqual(DEFAULT_MAX_BYTES);
      expect(result.details?.truncation?.outputLines).toBeLessThanOrEqual(DEFAULT_MAX_LINES);
      expect(result.content[0]).toMatchObject({
        type: "text",
        text: expect.stringContaining("to continue"),
      });
    },
  );

  it("supports binary image reads without relying on filename extensions", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1cAAAAASUVORK5CYII=",
      "base64",
    );

    writeFileSync(join(cwd, "image"), png);
    const ops = operations();
    const tool = createReadTool(cwd, { operations: ops.readable, autoResizeImages: false });
    const result = await tool.execute("read", { path: "image" });

    expect(result.content).toContainEqual({
      type: "image",
      mimeType: "image/png",
      data: png.toString("base64"),
    });
  });

  it("writes large content through stdin and preserves literal path and content characters", async () => {
    const path = "nested/quote' dollar$ backtick` space.txt";
    const content = "'\"$`\\\n".repeat(200000);
    const ops = operations();
    const tool = createWriteTool(cwd, { operations: ops.writable });

    await tool.execute("write", { path, content });
    expect(readFileSync(join(cwd, path), "utf8")).toBe(content);
  });

  it("preserves edit matching, diffs and rejection without modifying ambiguous files", async () => {
    writeFileSync(join(cwd, "edit.txt"), "first\nsecond\n");
    const tool = createEditTool(cwd, { operations: operations().editable });

    const result = await tool.execute("edit", {
      path: "edit.txt",
      edits: [{ oldText: "second", newText: "changed" }],
    });

    expect(readFileSync(join(cwd, "edit.txt"), "utf8")).toBe("first\nchanged\n");
    expect(result.details.diff).toContain("changed");
    await expect(
      tool.execute("edit", { path: "edit.txt", edits: [{ oldText: "absent", newText: "bad" }] }),
    ).rejects.toThrow();
    expect(readFileSync(join(cwd, "edit.txt"), "utf8")).toBe("first\nchanged\n");
  });

  it("lists sorted dotfiles and directories, with the built-in result limit", async () => {
    mkdirSync(join(cwd, "Directory"));
    writeFileSync(join(cwd, ".hidden"), "hidden");
    writeFileSync(join(cwd, "z.txt"), "z");
    const tool = createLsTool(cwd, { operations: operations().listing });
    const result = await tool.execute("ls", { limit: 2 });

    expect(result.content).toEqual([
      {
        type: "text",
        text: ".hidden\nDirectory/\n\n[2 entries limit reached. Use limit=4 for more]",
      },
    ]);
    expect(result.details?.entryLimitReached).toBe(2);
  });

  it.runIf(process.platform !== "win32")(
    "formats sandboxed grep matches, context and limits from a search-process fixture",
    async () => {
      const bin = join(cwd, "bin");
      const path = join(cwd, "match.txt");
      const original = process.env.PI_CODING_AGENT_DIR;
      const config = defaultConfig();

      const event = {
        type: "match",
        data: { path: { text: path }, line_number: 2, lines: { text: "MATCH.*\n" } },
      };

      mkdirSync(bin);
      writeFileSync(path, "before\nMATCH.*\nafter\n");
      writeFileSync(
        join(bin, "rg"),
        `#!${process.execPath}\nconst args = process.argv.slice(2);\nif (!args.includes('--json') || !args.includes('--fixed-strings') || !args.includes('--ignore-case') || !args.includes('--glob')) process.exit(2);\nprocess.stdout.write(${JSON.stringify(JSON.stringify(event) + "\n")});\n`,
        { mode: 0o755 },
      );
      config.environment.PATH = bin;
      process.env.PI_CODING_AGENT_DIR = join(cwd, "agent");

      try {
        const ops = createFileOperations({
          config,
          backend: "seatbelt",
          cwd,
          spawnProcess: localWorker,
        });

        const result = await ops.grep({
          pattern: "match.*",
          literal: true,
          ignoreCase: true,
          glob: "*.txt",
          context: 1,
          limit: 1,
        });

        expect(result.content[0]?.text).toBe(
          "match.txt-1- before\nmatch.txt:2: MATCH.*\nmatch.txt-3- after\n\n[1 matches limit reached]",
        );
        expect(result.details?.matchLimitReached).toBe(1);
      } finally {
        if (original === undefined) delete process.env.PI_CODING_AGENT_DIR;
        else process.env.PI_CODING_AGENT_DIR = original;
      }
    },
  );

  it.runIf(process.platform !== "win32")(
    "relativizes sandboxed find results from a search-process fixture",
    async () => {
      const bin = join(cwd, "bin");
      const original = process.env.PI_CODING_AGENT_DIR;
      const config = defaultConfig();

      mkdirSync(bin);
      writeFileSync(
        join(bin, "fd"),
        `#!${process.execPath}\nconst args = process.argv.slice(2);\nif (!args.includes('--glob') || !args.includes('--full-path') || !args.includes('--no-require-git') || !args.includes('**/src/**/*.ts')) process.exit(2);\nprocess.stdout.write(${JSON.stringify(join(cwd, "src/file.ts") + "\n")});\n`,
        { mode: 0o755 },
      );
      config.environment.PATH = bin;
      process.env.PI_CODING_AGENT_DIR = join(cwd, "agent");

      try {
        const ops = createFileOperations({
          config,
          backend: "seatbelt",
          cwd,
          spawnProcess: localWorker,
        });

        const tool = createFindTool(cwd, { operations: ops.finding });
        const result = await tool.execute("find", { pattern: "src/**/*.ts" });

        expect(result.content).toEqual([{ type: "text", text: "src/file.ts" }]);
      } finally {
        if (original === undefined) delete process.env.PI_CODING_AGENT_DIR;
        else process.env.PI_CODING_AGENT_DIR = original;
      }
    },
  );

  it("rejects malformed worker responses and native launch failures without local reads", async () => {
    writeFileSync(join(cwd, "secret"), "must not be read locally");

    const badResponse: SandboxSpawner = async () => {
      const output = new PassThrough();
      const input = new PassThrough();

      input.resume();

      return {
        standardInput: input,
        standardOutput: output,
        standardError: null,
        warnings: [],
        async wait() {
          output.end("false");

          return { exitCode: 0, timedOut: false };
        },
        kill() {},
        dispose() {},
      };
    };

    await expect(
      operations(undefined, badResponse).readable.readFile(join(cwd, "secret")),
    ).rejects.toThrow("Invalid response");
    await expect(
      operations(undefined, async () => {
        throw new Error("native launch blocked");
      }).readable.readFile(join(cwd, "secret")),
    ).rejects.toThrow("native launch blocked");
  });

  it("never grants writes to its runtime or removes explicit denials", async () => {
    const config = defaultConfig();
    const path = join(cwd, "file");

    config.filesystem.deniedPaths.push(path, ...fileRuntimePaths());

    const ops = createFileOperations({
      config,
      backend: "seatbelt",
      cwd,
      spawnProcess: async (request) => {
        expect(request.filesystem?.deniedPaths).toContain(path);

        for (const runtime of fileRuntimePaths()) {
          expect(request.filesystem?.readonlyPaths).toContain(runtime);
          expect(request.filesystem?.deniedPaths).toContain(runtime);
          expect(request.filesystem?.readwritePaths).not.toContain(runtime);
        }

        expect(request.network?.egress?.default).toBe("deny");

        return localWorker(request);
      },
    });

    await ops.writable.writeFile(path, "data");
  });

  it("does not start a worker when already cancelled", async () => {
    let spawned = false;

    await expect(
      operations(AbortSignal.abort(), async () => {
        spawned = true;
        throw new Error("unexpected spawn");
      }).readable.readFile(join(cwd, "file")),
    ).rejects.toThrow("aborted");
    expect(spawned).toBe(false);
  });
});
