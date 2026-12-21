import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, it } from "node:test";
import hooks from "./copilot.json" with { type: "json" };
import genericBundle from "../dist/anti-slop.mjs";
import effectBundle from "../dist/anti-slop-effect.mjs";
import genericConfig from "../oxlint.config.mjs";
import effectConfig from "../oxlint-effect.config.mjs";
import { reviewEdit as reviewWithLint } from "./post-guard.mjs";
import { lintFile } from "./oxlint-runtime.mjs";

const temporaryDirectories = [];

const script = fileURLToPath(new URL("./post-guard.mjs", import.meta.url));

// Resolve the plugin-local Oxlint pinned to the version the shipped hook
// installs (see ./oxlint-runtime.mjs), not the root repository linting copy.
const localOxlint = fileURLToPath(new URL("../node_modules/oxlint/bin/oxlint", import.meta.url));

function reviewEdit(input) {
  return reviewWithLint(input, { lint: async () => [] });
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function workspace() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "anti-slop-post-"));
  temporaryDirectories.push(directory);

  return directory;
}

function event(cwd, toolName, toolArgs) {
  return {
    cwd,
    toolName,
    toolArgs,
    sessionId: "test",
    timestamp: 0,
    toolResult: { resultType: "success", textResultForLlm: "file written" },
  };
}

async function source(cwd, file, text) {
  const target = path.join(cwd, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, text);
}

describe("anti-slop postToolUse advisory", () => {
  it("flags newly created generic record predicates regardless of helper name", async () => {
    const cwd = await workspace();

    const text = [
      "function isCustomerRecord(value: unknown): value is Record<string, unknown> {",
      '  return typeof value === "object" && value !== null;',
      "}",
    ].join("\n");

    await source(cwd, "src/customer.ts", text);

    const result = await reviewEdit(
      event(cwd, "create", {
        path: "src/customer.ts",
        file_text: text,
      }),
    );

    assert.match(result.additionalContext, /src\/customer\.ts:1/);
    assert.match(result.additionalContext, /generic record type predicate/);
    assert.match(result.additionalContext, /real I\/O boundary/);
    assert.equal(result.permissionDecision, undefined);
    assert.equal(result.modifiedResult, undefined);
  });

  it("recognizes multiline predicates without relying on an isRecord name", async () => {
    const cwd = await workspace();

    const text = [
      "const parsesObject = (value: unknown):",
      "  value is Record<PropertyKey, unknown> =>",
      '  typeof value === "object" && value !== null;',
    ].join("\n");

    await source(cwd, "src/object.ts", text);

    const result = await reviewEdit(
      event(cwd, "create", {
        path: "src/object.ts",
        file_text: text,
      }),
    );

    assert.match(result.additionalContext, /src\/object\.ts:2/);
  });

  it("recognizes an is*Record wrapper with a generic object check in JavaScript", async () => {
    const cwd = await workspace();
    const text = 'const isPayloadRecord = (value) => typeof value === "object" && value !== null;';
    await source(cwd, "src/guard.js", text);

    const result = await reviewEdit(
      event(cwd, "create", {
        path: "src/guard.js",
        content: text,
      }),
    );

    assert.match(result.additionalContext, /generic object guard isPayloadRecord/);
  });

  it("does not repeat advice for existing helpers on unrelated edits", async () => {
    const cwd = await workspace();

    const existing =
      "function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === 'object'; }";

    await source(cwd, "src/index.ts", `${existing}\nconst added = 1;\n`);

    const result = await reviewEdit(
      event(cwd, "edit", {
        path: "src/index.ts",
        old_str: "const added = 0;",
        new_str: "const added = 1;",
      }),
    );

    assert.deepEqual(result, {});
  });

  it("does not flag a duplicate legacy line when only its other occurrence was added", async () => {
    const cwd = await workspace();

    const text = [
      "function first() {",
      "  return result;",
      "}",
      "function second() {",
      "  // marker",
      "  return result;",
      "}",
    ].join("\n");

    await source(cwd, "src/duplicates.ts", text);

    const result = await reviewWithLint(
      event(cwd, "edit", {
        path: "src/duplicates.ts",
        old_str: "  // marker",
        new_str: "  // marker\n  return result;",
      }),
      {
        lint: async () => [
          { code: "anti-slop(test)", message: "legacy", labels: [{ span: { line: 2 } }] },
          { code: "anti-slop(test)", message: "new", labels: [{ span: { line: 6 } }] },
        ],
      },
    );

    assert.match(result.additionalContext, /src\/duplicates\.ts:6 anti-slop\(test\): new/);
    assert.doesNotMatch(result.additionalContext, /legacy|duplicates\.ts:2/);
  });

  it("reports spacing after deleting a blank line without treating old code as added", async () => {
    const cwd = await workspace();
    await source(cwd, "src/spacing.ts", "const result = 1;\nreturn result;\n");

    const result = await reviewWithLint(
      event(cwd, "edit", {
        path: "src/spacing.ts",
        old_str: "const result = 1;\n\nreturn result;",
        new_str: "const result = 1;\nreturn result;",
      }),
      {
        lint: async () => [
          {
            code: "anti-slop(require-readable-spacing)",
            message: "Expected blank line before this statement.",
            labels: [{ span: { line: 2 } }],
          },
          {
            code: "anti-slop(no-unknown-returns)",
            message: "Existing issue unrelated to the deletion",
            labels: [{ span: { line: 2 } }],
          },
        ],
      },
    );

    assert.match(result.additionalContext, /require-readable-spacing/);
    assert.doesNotMatch(result.additionalContext, /no-unknown-returns/);
  });

  it("reports spacing after a removal-only patch hunk", async () => {
    const cwd = await workspace();
    await source(cwd, "src/spacing.ts", "const result = 1;\nreturn result;\n");

    const patch = [
      "*** Begin Patch",
      "*** Update File: src/spacing.ts",
      "@@",
      " const result = 1;",
      "-",
      " return result;",
      "*** End Patch",
    ].join("\n");

    const result = await reviewWithLint(event(cwd, "apply_patch", { patch }), {
      lint: async () => [
        {
          code: "anti-slop(require-readable-spacing)",
          message: "Expected blank line before this statement.",
          labels: [{ span: { line: 2 } }],
        },
      ],
    });

    assert.match(result.additionalContext, /require-readable-spacing/);
  });

  it("does not inspect a source file through a symlinked directory", async () => {
    const cwd = await workspace();
    const outside = await workspace();
    await symlink(outside, path.join(cwd, "link"), "dir");
    await writeFile(
      path.join(outside, "guard.ts"),
      "function isRecord(x: unknown): x is Record<string, unknown> { return true; }",
    );

    assert.deepEqual(
      await reviewEdit(
        event(cwd, "create", {
          path: "link/guard.ts",
          file_text: "function isRecord(x: unknown): x is Record<string, unknown> { return true; }",
        }),
      ),
      {},
    );
    await writeFile(
      path.join(outside, "new.ts"),
      "function isRecord(x: unknown): x is Record<string, unknown> { return true; }",
    );
    assert.deepEqual(
      await reviewEdit(
        event(cwd, "create", {
          path: "link/new.ts",
          file_text: "function isRecord(x: unknown): x is Record<string, unknown> { return true; }",
        }),
      ),
      {},
    );
  });

  it("advises on new helpers in an edited file with surrounding context", async () => {
    const cwd = await workspace();
    const old = "const existing = 1;";

    const added =
      "function isOrderRecord(v: unknown): v is Record<string, unknown> { return typeof v === 'object'; }";

    await source(cwd, "src/orders.ts", `${old}\n${added}\n`);

    const result = await reviewEdit(
      event(cwd, "edit", {
        path: "src/orders.ts",
        old_str: old,
        new_str: `${old}\n${added}`,
      }),
    );

    assert.match(result.additionalContext, /src\/orders\.ts:2/);
    assert.equal((result.additionalContext.match(/src\/orders\.ts:2/g) ?? []).length, 1);
  });

  it("skips editor views and attributes inserted lines without flagging legacy code", async () => {
    const cwd = await workspace();
    const legacy = "function isRecord(v: unknown): v is Record<string, unknown> { return true; }";

    const added =
      "function isOrderRecord(v: unknown): v is Record<string, unknown> { return true; }";

    await source(cwd, "src/orders.ts", `${legacy}\n${added}\n`);

    assert.deepEqual(
      await reviewEdit(
        event(cwd, "str_replace_editor", {
          command: "view",
          path: "src/orders.ts",
        }),
      ),
      {},
    );

    assert.match(
      (
        await reviewEdit(
          event(cwd, "str_replace_editor", {
            command: "undo_edit",
            path: "src/orders.ts",
          }),
        )
      ).additionalContext,
      /could not attribute undo_edit/,
    );

    const result = await reviewEdit(
      event(cwd, "str_replace_editor", {
        command: "insert",
        path: "src/orders.ts",
        insert_line: 1,
        insert_text: added,
      }),
    );

    assert.match(result.additionalContext, /src\/orders\.ts:2/);
    assert.doesNotMatch(result.additionalContext, /src\/orders\.ts:1/);
  });

  it("ignores strings, comments, generated files, and unrelated output", async () => {
    const cwd = await workspace();
    const comment = "// function isRecord(v: unknown): v is Record<string, unknown> {}";
    await source(cwd, "src/comment.ts", comment);
    assert.deepEqual(
      await reviewEdit(
        event(cwd, "create", {
          path: "src/comment.ts",
          file_text: comment,
        }),
      ),
      {},
    );

    const generated =
      "// @generated\nfunction isRecord(v: unknown): v is Record<string, unknown> {}";

    await source(cwd, "src/generated.ts", generated);
    assert.deepEqual(
      await reviewEdit(
        event(cwd, "create", {
          path: "src/generated.ts",
          file_text: generated,
        }),
      ),
      {},
    );

    const guard = "function isRecord(v: unknown): v is Record<string, unknown> {}";
    await source(cwd, "dist/output.ts", guard);
    assert.deepEqual(
      await reviewEdit(
        event(cwd, "create", {
          path: "dist/output.ts",
          file_text: guard,
        }),
      ),
      {},
    );

    const jsx =
      "export const view = <code>function isRecord(v: unknown): v is Record<string, unknown> {}</code>;";

    await source(cwd, "src/view.tsx", jsx);
    assert.deepEqual(
      await reviewEdit(
        event(cwd, "create", {
          path: "src/view.tsx",
          file_text: jsx,
        }),
      ),
      {},
    );
  });

  it("registers every generic and optional Effect rule", () => {
    assert.deepEqual(
      Object.keys(genericConfig.rules).sort(),
      [
        "oxc/no-accumulating-spread",
        ...Object.keys(genericBundle.rules).map((rule) => `anti-slop/${rule}`),
      ].sort(),
    );
    assert.deepEqual(
      Object.keys(effectConfig.rules).sort(),
      [
        ...Object.keys(genericConfig.rules),
        ...Object.keys(effectBundle.rules).map((rule) => `anti-slop-effect/${rule}`),
      ].sort(),
    );
    assert.equal(genericConfig.jsPlugins[0].name, "anti-slop");
    assert.equal(effectConfig.jsPlugins[1].name, "anti-slop-effect");
    assert.equal(hooks.hooks.postToolUse[0].timeoutSec, 120);
  });

  it("runs the bundled Oxlint rules on edited code in an unrelated workspace", async () => {
    const cwd = await workspace();

    const text = [
      "export function parse(value: unknown) {",
      "  const result = value as unknown as string;",
      "  return result;",
      "}",
    ].join("\n");

    await source(cwd, "src/parse.ts", text);

    const result = await reviewWithLint(
      event(cwd, "create", {
        path: "src/parse.ts",
        file_text: text,
      }),
      {
        lint: (file, root, options) =>
          lintFile(file, root, { ...options, executable: localOxlint }),
      },
    );

    assert.match(result.additionalContext, /anti-slop\(no-chained-type-assertions\)/);
    assert.match(result.additionalContext, /anti-slop\(no-unknown-parameters\)/);
    assert.doesNotMatch(result.additionalContext, /eslint\(no-unused-vars\)/);
  });

  it("reports multi-line findings when the new code is inside the diagnostic span", async () => {
    const cwd = await workspace();
    const before = "  .slice()";
    const after = "  .map(x => x * 2)";

    const text = [
      "const values: number[] = [1, 2];",
      "",
      "export const result = values",
      "  .filter(x => x > 0)",
      `${after};`,
    ].join("\n");

    await source(cwd, "src/chain.ts", text);

    const result = await reviewWithLint(
      event(cwd, "edit", {
        path: "src/chain.ts",
        old_str: `${before};`,
        new_str: `${after};`,
      }),
      {
        lint: (file, root, options) =>
          lintFile(file, root, { ...options, executable: localOxlint }),
      },
    );

    assert.match(result.additionalContext, /src\/chain\.ts:5 anti-slop\(no-array-filter-map\)/);
  });

  it("keeps single-line bindings grouped in the shipped bundle at every scope", async () => {
    const cwd = await workspace();
    const file = path.join(cwd, "src", "bindings.ts");

    for (const text of [
      "const a = 1;\nconst b = 2;",
      "export const a = 1;\nexport const b = 2;",
      "const a = 1;\nlet b = 2;\nvar c = 3;",
      "function f() {\nconst a = 1;\nusing b = open();\n\nreturn a;\n}",
      "const a = 1; // trailing\nconst b = 2;",
      "/** Heads a group. */\nconst a = 1;\nconst b = 2;",
      "import { a } from 'a';\n\nconst b = a;\nexport const c = b;",
      "const a = 1;\nconst b = 2;\n\nconst c = 3;",
    ]) {
      await source(cwd, "src/bindings.ts", text);

      const findings = await lintFile(file, cwd, { executable: localOxlint });
      assert.deepEqual(
        findings.filter((finding) => finding.code === "anti-slop(require-readable-spacing)"),
        [],
        text,
      );
    }
  });

  it("preserves spacing around documented and multiline bindings in the shipped bundle", async () => {
    const cwd = await workspace();
    const file = path.join(cwd, "src", "bindings.ts");

    for (const [text, expected] of [
      ["const a = 1;\n/** B docs. */\nconst b = 2;", 1],
      ["const a = 1;\n// b\nconst b = 2;", 1],
      ["const a = 1; // trailing\n// leading\nconst b = 2;", 1],
      ["const a = 1;\nconst b = {\n};\nconst c = 3;", 2],
      ["const a = 1;\nfoo(a);", 1],
    ]) {
      await source(cwd, "src/bindings.ts", text);

      const findings = await lintFile(file, cwd, { executable: localOxlint });
      assert.equal(
        findings.filter((finding) => finding.code === "anti-slop(require-readable-spacing)").length,
        expected,
        text,
      );
    }
  });

  it("reports native and Effect-specific findings only when enabled", async () => {
    const cwd = await workspace();
    const file = path.join(cwd, "src", "effect.ts");
    const text = 'export const tag = error._tag === "Bad";';
    await source(cwd, "src/effect.ts", text);

    const regular = await lintFile(file, cwd, { executable: localOxlint });
    const effect = await lintFile(file, cwd, { effect: true, executable: localOxlint });

    assert.equal(
      regular.some((finding) => finding.code.startsWith("anti-slop-effect(")),
      false,
    );
    assert.equal(
      effect.some((finding) => finding.code === "anti-slop-effect(no-manual-tag-comparison)"),
      true,
    );
  });

  it("includes Oxlint's native accumulating-spread rule", async () => {
    const cwd = await workspace();
    const file = path.join(cwd, "src", "native.ts");
    await source(
      cwd,
      "src/native.ts",
      "export const merged = [1, 2].reduce((acc, x) => ({ ...acc, [x]: x }), {});",
    );

    const findings = await lintFile(file, cwd, { executable: localOxlint });

    assert.equal(
      findings.some((finding) => finding.code === "oxc(no-accumulating-spread)"),
      true,
    );
  });

  it("does not surface legacy diagnostics on an unrelated edit", async () => {
    const cwd = await workspace();
    const old = "const result = value as unknown as string;";
    await source(cwd, "src/legacy.ts", `${old}\n\nexport const added = 1;\n`);

    const result = await reviewWithLint(
      event(cwd, "edit", {
        path: "src/legacy.ts",
        old_str: "export const added = 0;",
        new_str: "export const added = 1;",
      }),
      {
        lint: (file, root, options) =>
          lintFile(file, root, { ...options, executable: localOxlint }),
      },
    );

    assert.deepEqual(result, {});
  });

  it("selects Effect rules from the nearest package manifest", async () => {
    const cwd = await workspace();
    const file = path.join(cwd, "packages", "app", "src", "example.ts");

    await source(
      cwd,
      "packages/app/package.json",
      JSON.stringify({
        dependencies: { effect: "3.0.0" },
      }),
    );
    await source(cwd, "packages/app/src/example.ts", 'export const tag = error._tag === "Bad";');

    const selections = [];
    await reviewWithLint(
      event(cwd, "create", {
        path: file,
        file_text: 'export const tag = error._tag === "Bad";',
      }),
      {
        lint: async (_file, _root, options) => {
          selections.push(options.effect);

          return [];
        },
      },
    );

    assert.deepEqual(selections, [true]);
  });

  it("emits additionalContext from the configured command hook", async () => {
    const cwd = await workspace();
    const text = "function isDataRecord(v: unknown): v is Record<string, unknown> { return true; }";
    await source(cwd, "src/check.ts", text);
    assert.equal(hooks.hooks.postToolUse[0].cwd, "${PLUGIN_ROOT}");
    assert.match(hooks.hooks.postToolUse[0].matcher, /edit/);
    assert.equal(hooks.hooks.postToolUse[0].matcher, hooks.hooks.preToolUse[0].matcher);

    const command = spawnSync(process.execPath, [script], {
      input: JSON.stringify(
        event(cwd, "create", {
          path: "src/check.ts",
          file_text: text,
        }),
      ),
      encoding: "utf8",
      env: {
        ...process.env,
        COPILOT_HOME: path.join(cwd, "home"),
      },
    });

    assert.equal(command.status, 0, command.stderr);
    assert.match(JSON.parse(command.stdout).additionalContext, /src\/check\.ts:1/);
  });

  it("reports bootstrap failures instead of claiming the file is clean", async () => {
    const cwd = await workspace();
    const text = "export const value = 1;";
    await source(cwd, "src/no-npm.ts", text);

    const command = spawnSync(process.execPath, [script], {
      input: JSON.stringify(
        event(cwd, "create", {
          path: "src/no-npm.ts",
          file_text: text,
        }),
      ),
      encoding: "utf8",
      env: {
        ...process.env,
        npm_config_offline: "true",
        npm_config_cache: path.join(cwd, "empty-npm-cache"),
        COPILOT_HOME: path.join(cwd, "home"),
      },
    });

    assert.equal(command.status, 0, command.stderr);
    assert.match(
      JSON.parse(command.stdout).additionalContext,
      /checks could not run.*npm and registry access/,
    );
  });
});
