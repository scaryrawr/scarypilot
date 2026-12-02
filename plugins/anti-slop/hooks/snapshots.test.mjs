import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { guard } from "./guard.mjs";
import { reviewEdit } from "./post-guard.mjs";

test("an overwrite preserves existing findings and reviews the actual changed lines", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "anti-slop-snapshot-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const file = path.join(cwd, "types.ts");
  const before = "type Legacy = unknown;\n";
  const originals = new Map([[file, before]]);
  const unchanged = { cwd, toolName: "write", toolArgs: { path: "types.ts", content: before } };

  await writeFile(file, before);
  assert.deepEqual(await guard(unchanged, { originals }), {});

  const denied = await guard(
    { ...unchanged, toolArgs: { path: "types.ts", content: before + "type Added = unknown;\n" } },
    { originals },
  );

  assert.equal(denied.permissionDecision, "deny");

  const written =
    before +
    "function isValuesRecord(value: unknown): value is Record<string, unknown> {\n" +
    "  return typeof value === 'object' && value !== null;\n" +
    "}\n";

  await writeFile(file, written);

  const advisory = await reviewEdit(
    { ...unchanged, toolResult: { resultType: "success" } },
    { originals, lint: async () => [] },
  );

  assert.match(advisory.additionalContext, /types\.ts:2 .*record/i);
});

test("pre-edit projection handles replaceAll and LF input for a CRLF file", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "anti-slop-snapshot-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const file = path.join(cwd, "types.ts");
  const oldString = "type Item = string;\nexport type Value = Item;";
  const unchanged = Array.from({ length: 1_100 }, (_, index) => `// unchanged ${index}`);
  const before = [oldString, ...unchanged, oldString].join("\n").replaceAll("\n", "\r\n");
  const originals = new Map([[file, before]]);

  await writeFile(file, before);

  const result = await guard(
    {
      cwd,
      toolName: "edit",
      toolArgs: {
        path: "types.ts",
        oldString,
        newString: oldString.replace("string", "unknown"),
        replaceAll: true,
      },
    },
    { originals },
  );

  assert.equal(result.permissionDecision, "deny");
  assert.equal(result.permissionDecisionReason.match(/\[unknown-type-alias\]/g)?.length, 2);
});

test("post-edit review attributes distant changes without reporting existing findings", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "anti-slop-snapshot-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const file = path.join(cwd, "code.js");
  const unchanged = Array.from({ length: 1_100 }, () => "// unchanged");
  unchanged[500] = "function isOldRecord(value) { return typeof value === 'object'; }";

  const before = ["const first = 1;", ...unchanged, "const last = 1;"].join("\n");

  const after = [
    "function isFirstRecord(value) { return typeof value === 'object'; }",
    ...unchanged,
    "function isLastRecord(value) { return typeof value === 'object'; }",
  ].join("\n");

  await writeFile(file, after);

  const advisory = await reviewEdit(
    {
      cwd,
      toolName: "write",
      toolArgs: { path: "code.js", content: after },
      toolResult: { resultType: "success" },
    },
    { originals: new Map([[file, before]]), lint: async () => [] },
  );

  assert.match(advisory.additionalContext, /code\.js:1 /);
  assert.match(advisory.additionalContext, /code\.js:1102 /);
  assert.doesNotMatch(advisory.additionalContext, /code\.js:502 /);
});
