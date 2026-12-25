import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, it } from "node:test";
import { guard, projectedEdit } from "./guard.mjs";
import hooks from "./copilot.json" with { type: "json" };

const temporaryDirectories = [];

const hookScript = fileURLToPath(new URL("./guard.mjs", import.meta.url));

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function workspace() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "anti-slop-hook-"));
  temporaryDirectories.push(directory);

  return directory;
}

function event(cwd, toolName, toolArgs) {
  return { cwd, toolName, toolArgs, sessionId: "test", timestamp: 0 };
}

describe("anti-slop preToolUse guard", () => {
  it("blocks new assertion chains and unknown aliases with remediation", async () => {
    const cwd = await workspace();

    const result = await guard(
      event(cwd, "create", {
        path: "src/types.ts",
        file_text: "type Json = unknown;\nconst value = input as unknown as Result;\n",
      }),
    );

    assert.equal(result.permissionDecision, "deny");
    assert.match(result.permissionDecisionReason, /src\/types\.ts \[unknown-type-alias\]/);
    assert.match(result.permissionDecisionReason, /src\/types\.ts \[chained-assertion\]/);
    assert.match(result.permissionDecisionReason, /Parse the boundary value/);
    assert.match(result.permissionDecisionReason, /anti-slop skill/);
  });

  it("does not block legitimate unknowns, strings, or comments", async () => {
    const cwd = await workspace();

    const content = [
      "function parse(input: unknown): unknown {",
      "  // Avoid input as unknown as Result",
      "  const message = 'type Json = unknown';",
      "  /* type Json = unknown; */",
      "  return input;",
      "}",
    ].join("\n");

    assert.deepEqual(await guard(event(cwd, "create", { path: "src/parse.ts", content })), {});
  });

  it("checks only newly introduced lines in patch updates and ignores deleted files", async () => {
    const cwd = await workspace();
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(
      path.join(cwd, "src/old.ts"),
      "const existing = data as unknown as Existing;\nconst removed = data as unknown as Old;\n",
    );

    const patch = [
      "*** Begin Patch",
      "*** Update File: src/old.ts",
      "@@",
      " const existing = data as unknown as Existing;",
      "-const removed = data as unknown as Old;",
      "+const revised = data;",
      "*** Delete File: src/deleted.ts",
      "-const deleted = data as unknown as Old;",
      "*** Add File: src/new.ts",
      "+const fresh = data as unknown as Fresh;",
      "*** End Patch",
    ].join("\n");

    const result = await guard(event(cwd, "apply_patch", { patch }));

    assert.equal(result.permissionDecision, "deny");
    assert.match(result.permissionDecisionReason, /src\/new\.ts \[chained-assertion\]/);
    assert.doesNotMatch(result.permissionDecisionReason, /src\/old\.ts|deleted\.ts/);
  });

  it("accepts patches that only remove slop", async () => {
    const cwd = await workspace();

    const patch =
      "*** Begin Patch\n*** Update File: src/old.ts\n@@\n-const x = value as unknown as Result;\n+const x = parse(value);\n*** End Patch";

    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src/old.ts"), "const x = value as unknown as Result;\n");

    assert.deepEqual(await guard(event(cwd, "apply_patch", patch)), {});
  });

  it("allows whitespace-only patch edits of existing findings", async () => {
    const cwd = await workspace();
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src/old.ts"), "const x = value as unknown as Result;\n");

    const patch = [
      "*** Begin Patch",
      "*** Update File: src/old.ts",
      "@@",
      "-const x = value as unknown as Result;",
      "+  const x = value as unknown as Result;",
      "*** End Patch",
    ].join("\n");

    assert.deepEqual(await guard(event(cwd, "apply_patch", { patch })), {});
  });

  it("checks only added replacement lines, not existing or moved lines", async () => {
    const cwd = await workspace();
    const oldString = "const old = x as unknown as Old;\nconst safe = 1;";
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src/old.ts"), oldString);

    assert.deepEqual(
      await guard(
        event(cwd, "edit", {
          filePath: "src/old.ts",
          oldString,
          newString: "const safe = 1;\n  const old = x as unknown as Old;",
        }),
      ),
      {},
    );

    const result = await guard(
      event(cwd, "str_replace_editor", {
        command: "str_replace",
        file_path: "src/old.ts",
        old_str: oldString,
        new_str: `${oldString}\nconst added = x as unknown as New;`,
      }),
    );

    assert.equal(result.permissionDecision, "deny");
  });

  it("dispatches str_replace_editor views, creates, replacements, and inserts", async () => {
    const cwd = await workspace();
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src/existing.ts"), "const safe = 1;\n");

    assert.deepEqual(await guard(event(cwd, "str_replace_editor", { command: "view" })), {});
    assert.deepEqual(await guard(event(cwd, "str_replace_editor", { command: "undo_edit" })), {});

    const created = await guard(
      event(cwd, "str_replace_editor", {
        command: "create",
        path: "src/new.ts",
        file_text: "type Json = unknown;",
      }),
    );

    assert.match(created.permissionDecisionReason, /unknown-type-alias/);

    const inserted = await guard(
      event(cwd, "str_replace_editor", {
        command: "insert",
        path: "src/existing.ts",
        insert_line: 1,
        insert_text: "const added = value as unknown as Result;",
      }),
    );

    assert.match(inserted.permissionDecisionReason, /chained-assertion/);

    const replaced = await guard(
      event(cwd, "str_replace_editor", {
        command: "str_replace",
        path: "src/existing.ts",
        old_str: "const safe = 1;",
        new_str: "const added = value as unknown as Result;",
      }),
    );

    assert.match(replaced.permissionDecisionReason, /chained-assertion/);

    await assert.rejects(
      guard(event(cwd, "str_replace_editor", { command: "unsupported", path: "src/existing.ts" })),
      /unsupported str_replace_editor command/,
    );
  });

  it("skips generated files, ignored directories, and non-source paths", async () => {
    const cwd = await workspace();
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src", "generated.ts"), "// @generated\nexport const v = 1;");
    await writeFile(
      path.join(cwd, "src", "moved-generated.ts"),
      "// @generated\nexport const v = 1;",
    );
    const bad = "const x = value as unknown as Result;";

    const patch = [
      "*** Begin Patch",
      "*** Add File: dist/bundle.ts",
      `+${bad}`,
      "*** Add File: README.md",
      `+${bad}`,
      "*** Add File: src/new-generated.ts",
      "+// @generated",
      `+${bad}`,
      "*** Update File: src/generated.ts",
      "@@",
      `+${bad}`,
      "*** Update File: src/moved-generated.ts",
      "*** Move to: src/moved.ts",
      "@@",
      `+${bad}`,
      "*** End Patch",
    ].join("\n");

    assert.deepEqual(await guard(event(cwd, "apply_patch", { patch })), {});
    assert.deepEqual(
      await guard(
        event(cwd, "create", {
          path: path.join(cwd, "..", "outside.ts"),
          content: bad,
        }),
      ),
      {},
    );
  });

  it("uses surrounding lexical context, masking regex literals and scanning template expressions", async () => {
    const cwd = await workspace();
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src/comment.ts"), "/* start\n");
    await writeFile(path.join(cwd, "src/regex.ts"), "const matcher = /old/;\n");
    await writeFile(path.join(cwd, "src/template.ts"), "const text = `${old}`;\n");

    assert.deepEqual(
      await guard(
        event(cwd, "edit", {
          path: "src/comment.ts",
          old_str: "/* start\n",
          new_str: "/* start\ntype Json = unknown;\n",
        }),
      ),
      {},
    );

    assert.deepEqual(
      await guard(
        event(cwd, "edit", {
          path: "src/regex.ts",
          old_str: "/old/",
          new_str: "/as unknown as Result/",
        }),
      ),
      {},
    );

    assert.deepEqual(
      await guard(
        event(cwd, "create", {
          path: "src/mixed.ts",
          content: "const emoji = '🎃';\nconst regex = /[as unknown as Result]/;\n",
        }),
      ),
      {},
    );

    assert.deepEqual(
      await guard(
        event(cwd, "create", {
          path: "src/control.ts",
          content: [
            'if (ready) /as unknown as User/.test("x");',
            'while (next()) /type Json = unknown;/.exec("x");',
            "for (const item of items) /as unknown as Item/.test(item);",
          ].join("\n"),
        }),
      ),
      {},
      "a regex after a control-flow header is not division",
    );

    assert.equal(
      (
        await guard(
          event(cwd, "create", {
            path: "src/division.ts",
            content: "const half = (total) / 2 / (value as unknown as number);\n",
          }),
        )
      ).permissionDecision,
      "deny",
      "division after a parenthesized expression still scans its operands",
    );

    assert.equal(
      (
        await guard(
          event(cwd, "create", {
            path: "src/member.ts",
            content: "const ratio = checks.if(ok) / (value as unknown as number) / total;\n",
          }),
        )
      ).permissionDecision,
      "deny",
      "a member named like a keyword is not a control-flow header",
    );

    const result = await guard(
      event(cwd, "edit", {
        path: "src/template.ts",
        old_str: "${old}",
        new_str: "${value as unknown as Result}",
      }),
    );

    assert.equal(result.permissionDecision, "deny");
  });

  it("ignores JSX text and attributes while checking expressions and multiline syntax", async () => {
    const cwd = await workspace();

    const display = [
      "export const view = <section>",
      "  <code title='value as unknown as Result'>",
      "    type Json = unknown;",
      "    <span>value as unknown as Result</span>",
      "  </code>",
      "</section>;",
    ].join("\n");

    assert.deepEqual(
      await guard(
        event(cwd, "create", {
          path: "src/view.tsx",
          content: display,
        }),
      ),
      {},
    );

    const expression = await guard(
      event(cwd, "create", {
        path: "src/view.tsx",
        content: `${display}\nexport const bad = <code>{value as unknown\n  as Result}</code>;`,
      }),
    );

    assert.match(expression.permissionDecisionReason, /chained-assertion/);

    const multiline = await guard(
      event(cwd, "create", {
        path: "src/types.ts",
        content: "type Json =\n  unknown;\nconst value = input as unknown\n  as Result;",
      }),
    );

    assert.match(multiline.permissionDecisionReason, /unknown-type-alias/);
    assert.match(multiline.permissionDecisionReason, /chained-assertion/);

    const generic = await guard(
      event(cwd, "create", {
        path: "src/generic.tsx",
        content: "export const adapt = <T,>(value: T) => value as unknown as Result;",
      }),
    );

    assert.match(generic.permissionDecisionReason, /chained-assertion/);
  });

  it("does not mistake a newly added assertion for an existing one elsewhere", async () => {
    const cwd = await workspace();
    const original = "const old = input as unknown as Old;\n";
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src/types.ts"), original);

    const result = await guard(
      event(cwd, "edit", {
        path: "src/types.ts",
        old_str: original,
        new_str: `${original}const fresh = input as unknown as Fresh;\n`,
      }),
    );

    assert.match(result.permissionDecisionReason, /chained-assertion/);
  });

  it("blocks executable code even when the same line already exists inside a comment", async () => {
    const cwd = await workspace();
    const before = "/*\ntype Json = unknown;\n*/";
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src/types.ts"), `${before}\n`);

    const result = await guard(
      event(cwd, "edit", {
        path: "src/types.ts",
        old_str: before,
        new_str: `${before}\ntype Json = unknown;`,
      }),
    );

    assert.equal(result.permissionDecision, "deny");
    assert.match(result.permissionDecisionReason, /unknown-type-alias/);

    const moved = await guard(
      event(cwd, "edit", {
        path: "src/types.ts",
        old_str: before,
        new_str: "type Json = unknown;",
      }),
    );

    assert.equal(moved.permissionDecision, "deny");
  });

  it("does not inspect files through directory symlinks", async () => {
    const cwd = await workspace();
    const outside = await workspace();
    await symlink(outside, path.join(cwd, "link"), "dir");
    await writeFile(path.join(outside, "file.ts"), "const value = 1;");

    assert.deepEqual(
      await guard(
        event(cwd, "edit", {
          path: "link/file.ts",
          old_str: "const value = 1;",
          new_str: "const value = x as unknown as Result;",
        }),
      ),
      {},
    );
    assert.deepEqual(
      await guard(
        event(cwd, "create", {
          path: "link/new.ts",
          file_text: "const value = x as unknown as Result;",
        }),
      ),
      {},
    );
  });

  it("keeps every earlier patch line when a later hunk shifts them onto each other", () => {
    const text = Array.from({ length: 15 }, (_, index) => `line ${index + 1}`).join("\n");

    const change = {
      hunks: [
        {
          rows: [
            { kind: "-", text: "line 10" },
            { kind: "+", text: "ten" },
            { kind: " ", text: "line 11" },
            { kind: "-", text: "line 12" },
            { kind: "+", text: "twelve" },
          ],
        },
        {
          rows: [
            { kind: " ", text: "line 1" },
            { kind: "+", text: "first" },
            { kind: "+", text: "second" },
          ],
        },
      ],
    };

    const { text: projected, touched } = projectedEdit(change, text, "pre", false);
    const lines = projected.split("\n");

    assert.deepEqual(
      [...touched].sort((a, b) => a - b),
      [2, 3, 12, 14],
    );
    assert.deepEqual(
      [2, 3, 12, 14].map((line) => lines[line - 1]),
      ["first", "second", "ten", "twelve"],
    );
  });

  it("searches each patch hunk after the previous one", () => {
    const text = ["function a() {", "  run();", "}", "function a() {", "  run();", "}"].join("\n");

    const hunk = {
      anchors: ["function a() {"],
      rows: [
        { kind: " ", text: "  run();" },
        { kind: "+", text: "  done();" },
      ],
    };

    const { text: projected, touched } = projectedEdit({ hunks: [hunk, hunk] }, text, "pre", false);

    assert.deepEqual([...touched], [3, 7]);
    assert.deepEqual(projected.split("\n"), [
      "function a() {",
      "  run();",
      "  done();",
      "}",
      "function a() {",
      "  run();",
      "  done();",
      "}",
    ]);
  });

  it("appends add-only patch hunks at the end of the file like apply_patch", async () => {
    const appended = (text, rows) =>
      projectedEdit(
        { hunks: [{ rows: rows.map((line) => ({ kind: "+", text: line })) }] },
        text,
        "pre",
        false,
      );

    const newline = appended("const a = 1;\n", ["const b = 2;"]);

    assert.equal(newline.text, "const a = 1;\nconst b = 2;\n");
    assert.deepEqual([...newline.touched], [2]);
    assert.equal(appended("const a = 1;", ["const b = 2;"]).text, "const a = 1;\nconst b = 2;");

    const cwd = await workspace();
    await mkdir(path.join(cwd, "src"), { recursive: true });
    await writeFile(path.join(cwd, "src/append.ts"), "export const a = 1;\n");

    for (const footer of [[], ["*** End of File"]]) {
      const result = await guard(
        event(cwd, "apply_patch", {
          input: [
            "*** Begin Patch",
            "*** Update File: src/append.ts",
            "@@",
            "+export const b = input as unknown as number;",
            ...footer,
            "*** End Patch",
          ].join("\n"),
        }),
      );

      assert.equal(result.permissionDecision, "deny");
      assert.match(result.permissionDecisionReason, /chained-assertion/);
    }
  });

  it("resolves repeated patch context with @@ anchors and end-of-file markers", async () => {
    const cwd = await workspace();
    await mkdir(path.join(cwd, "src"), { recursive: true });

    await writeFile(
      path.join(cwd, "src/repeat.ts"),
      [
        "function first() {",
        "  return 1;",
        "}",
        "function second() {",
        "  return 1;",
        "}",
        "",
      ].join("\n"),
    );

    const patch = (header, footer = "") =>
      [
        "*** Begin Patch",
        "*** Update File: src/repeat.ts",
        header,
        "-  return 1;",
        "+  return value as unknown as number;",
        "+}",
        ...(footer ? [footer] : []),
        "*** End Patch",
      ].join("\n");

    const anchored = await guard(
      event(cwd, "apply_patch", { input: patch("@@ function second() {") }),
    );

    assert.equal(anchored.permissionDecision, "deny");
    assert.match(anchored.permissionDecisionReason, /chained-assertion/);

    await writeFile(path.join(cwd, "src/tail.ts"), "const a = 1;\nconst a = 1;");

    const tail = await guard(
      event(cwd, "apply_patch", {
        input: [
          "*** Begin Patch",
          "*** Update File: src/tail.ts",
          "@@",
          "-const a = 1;",
          "+const a = input as unknown as number;",
          "*** End of File",
          "*** End Patch",
        ].join("\n"),
      }),
    );

    assert.equal(tail.permissionDecision, "deny");

    await assert.rejects(
      guard(event(cwd, "apply_patch", { input: patch("@@") })),
      /matched 2 locations/,
      "unanchored ambiguous context still fails explicitly",
    );
  });

  it("emits CLI decision JSON and fails explicitly on unsupported payloads", async () => {
    const cwd = await workspace();
    const matcher = new RegExp(hooks.hooks.preToolUse[0].matcher);
    assert.deepEqual(
      ["apply_patch", "create", "edit", "str_replace_editor"].map((name) => matcher.test(name)),
      [true, true, true, true],
    );
    assert.deepEqual(
      ["edit_issue", "create_pull_request", "batch_edit", "my_apply_patch"].map((name) =>
        matcher.test(name),
      ),
      [false, false, false, false],
    );

    const denied = spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify(
        event(cwd, "create", {
          path: "src/test.ts",
          content: "const x = value as unknown as Result;",
        }),
      ),
      encoding: "utf8",
    });

    assert.equal(denied.status, 0, denied.stderr);
    assert.equal(JSON.parse(denied.stdout).permissionDecision, "deny");

    const unsupported = spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify(event(cwd, "edit", { path: "src/test.ts" })),
      encoding: "utf8",
    });

    assert.equal(unsupported.status, 1);
    assert.match(unsupported.stderr, /no readable replacement text/);
  });
});
