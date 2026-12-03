import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createEditTool,
  createFindTool,
  createLsTool,
  createReadTool,
  createWriteTool,
} from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { defaultConfig, type SandboxConfig } from "../extensions/config.js";
import { createFileOperations } from "../extensions/files.js";
import { checkBackend } from "../extensions/runtime.js";

let directory: string;
let cwd: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "pi-mxc-file-live-"));
  cwd = join(directory, "workspace");
  mkdirSync(cwd);
  checkBackend(defaultConfig());
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

function operations(config: SandboxConfig = defaultConfig(), signal?: AbortSignal) {
  return createFileOperations({ config, backend: checkBackend(config), cwd, signal });
}

describe("real MXC built-in file tools", () => {
  it("reads, writes, edits and lists the workspace using native confinement", async () => {
    const write = createWriteTool(cwd, { operations: operations().writable });
    const content = "first\nsecond\n" + "large content $`'\\\n".repeat(50000);

    await write.execute("write", { path: "nested/text.txt", content });
    expect(readFileSync(join(cwd, "nested/text.txt"), "utf8")).toBe(content);
    const edit = createEditTool(cwd, { operations: operations().editable });

    await edit.execute("edit", {
      path: "nested/text.txt",
      edits: [{ oldText: "second", newText: "changed" }],
    });
    expect(readFileSync(join(cwd, "nested/text.txt"), "utf8")).toContain("first\nchanged\n");
    const read = createReadTool(cwd, { operations: operations().readable });
    const result = await read.execute("read", { path: "nested/text.txt", offset: 2, limit: 1 });

    expect(result.content[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining("changed"),
    });
    const ls = createLsTool(cwd, { operations: operations().listing });

    expect((await ls.execute("ls", {})).content).toEqual([{ type: "text", text: "nested/" }]);
  }, 20000);

  it("blocks reads, edits and writes outside grants, including through workspace symlinks", async () => {
    const secret = join(directory, "secret.txt");
    const outside = join(directory, "outside");

    writeFileSync(secret, "outside-secret");
    mkdirSync(outside);
    symlinkSync(secret, join(cwd, "link.txt"));
    symlinkSync(outside, join(cwd, "linked-directory"));
    const read = createReadTool(cwd, { operations: operations().readable });
    const edit = createEditTool(cwd, { operations: operations().editable });
    const write = createWriteTool(cwd, { operations: operations().writable });

    for (const path of [secret, "link.txt"]) {
      await expect(read.execute("read", { path })).rejects.toThrow();
      await expect(
        edit.execute("edit", { path, edits: [{ oldText: "outside-secret", newText: "escape" }] }),
      ).rejects.toThrow();
      await expect(write.execute("write", { path, content: "escape" })).rejects.toThrow();
    }

    await expect(
      write.execute("write", { path: "linked-directory/new.txt", content: "escape" }),
    ).rejects.toThrow();
    expect(existsSync(join(outside, "new.txt"))).toBe(false);
    expect(readFileSync(secret, "utf8")).toBe("outside-secret");
  }, 20000);

  it("honors readonly grants and nested denials even inside the writable workspace", async () => {
    const readonly = join(directory, "readonly.txt");
    const denied = join(cwd, "denied.txt");
    const config = defaultConfig();

    writeFileSync(readonly, "readonly-content");
    writeFileSync(denied, "denied-secret");
    config.filesystem.readonlyPaths.push(readonly);
    config.filesystem.deniedPaths.push(denied);
    const read = createReadTool(cwd, { operations: operations(config).readable });
    const write = createWriteTool(cwd, { operations: operations(config).writable });

    expect((await read.execute("read", { path: readonly })).content).toEqual([
      { type: "text", text: "readonly-content" },
    ]);
    await expect(write.execute("write", { path: readonly, content: "escape" })).rejects.toThrow();
    await expect(read.execute("read", { path: denied })).rejects.toThrow();
    await expect(write.execute("write", { path: denied, content: "escape" })).rejects.toThrow();
    expect(readFileSync(readonly, "utf8")).toBe("readonly-content");
    expect(readFileSync(denied, "utf8")).toBe("denied-secret");
  }, 20000);

  it("protects synthetic agent auth and sandbox config through file tools", async () => {
    const agent = join(cwd, "agent");
    const original = process.env.PI_CODING_AGENT_DIR;

    mkdirSync(agent);
    writeFileSync(join(agent, "auth.json"), "synthetic-auth-secret");
    writeFileSync(join(agent, "pi-mxc.json"), "synthetic-policy");
    process.env.PI_CODING_AGENT_DIR = agent;

    try {
      const read = createReadTool(cwd, { operations: operations().readable });
      const write = createWriteTool(cwd, { operations: operations().writable });

      for (const file of ["auth.json", "pi-mxc.json"]) {
        await expect(read.execute("read", { path: join(agent, file) })).rejects.toThrow();
        await expect(
          write.execute("write", { path: join(agent, file), content: "escape" }),
        ).rejects.toThrow();
      }

      expect(readFileSync(join(agent, "auth.json"), "utf8")).toBe("synthetic-auth-secret");
      expect(readFileSync(join(agent, "pi-mxc.json"), "utf8")).toBe("synthetic-policy");
    } finally {
      if (original === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = original;
    }
  }, 20000);

  it("runs fd inside MXC and respects gitignore, path globs and limits", async () => {
    mkdirSync(join(cwd, "src"));
    writeFileSync(join(cwd, "src/a.spec.ts"), "a");
    writeFileSync(join(cwd, "src/b.spec.ts"), "b");
    writeFileSync(join(cwd, ".gitignore"), "src/b.spec.ts\n");
    const find = createFindTool(cwd, { operations: operations().finding });

    expect((await find.execute("find", { pattern: "src/**/*.spec.ts" })).content).toEqual([
      { type: "text", text: "src/a.spec.ts" },
    ]);
    expect(
      (await find.execute("find", { pattern: "*.ts", limit: 1 })).details?.resultLimitReached,
    ).toBe(1);
    await expect(find.execute("find", { pattern: "*", path: directory })).rejects.toThrow();
  });

  it("runs ripgrep inside MXC with literal matching, case, glob, context and limits", async () => {
    mkdirSync(join(cwd, ".git"));
    writeFileSync(join(cwd, "a.txt"), "before\nMATCH.*\nafter\nMATCH.*\n");
    writeFileSync(join(cwd, "ignored.txt"), "MATCH.*\n");
    writeFileSync(join(cwd, ".gitignore"), "ignored.txt\n");

    const result = await operations().grep({
      pattern: "match.*",
      literal: true,
      ignoreCase: true,
      glob: "*.txt",
      context: 1,
      limit: 1,
    });

    expect(result.content[0]?.text).toBe(
      "a.txt-1- before\na.txt:2: MATCH.*\na.txt-3- after\n\n[1 matches limit reached]",
    );
    expect(result.details?.matchLimitReached).toBe(1);
    expect((await operations().grep({ pattern: "not present" })).content[0]?.text).toBe(
      "No matches found",
    );
    await expect(operations().grep({ pattern: "[" })).rejects.toThrow();
  });

  it("does not search or list outside grants or expose denied content through grep", async () => {
    const denied = join(cwd, "denied.txt");
    const config = defaultConfig();

    writeFileSync(denied, "denied-secret");
    writeFileSync(join(directory, "outside.txt"), "outside-secret");
    symlinkSync(join(directory, "outside.txt"), join(cwd, "link.txt"));
    config.filesystem.deniedPaths.push(denied);
    const ls = createLsTool(cwd, { operations: operations(config).listing });

    await expect(ls.execute("ls", { path: directory })).rejects.toThrow();
    await expect(operations(config).grep({ path: directory, pattern: "secret" })).rejects.toThrow();
    await expect(operations(config).grep({ path: denied, pattern: "secret" })).rejects.toThrow();
    await expect(
      operations(config).grep({ path: "link.txt", pattern: "secret" }),
    ).rejects.toThrow();

    // Recursive searches can report permission errors; they must never return protected content.
    try {
      const result = await operations(config).grep({ pattern: "secret" });

      expect(result.content[0]?.text).not.toContain("denied-secret");
      expect(result.content[0]?.text).not.toContain("outside-secret");
    } catch (error) {
      expect(String(error)).not.toContain("denied-secret");
      expect(String(error)).not.toContain("outside-secret");
    }
  });
});
