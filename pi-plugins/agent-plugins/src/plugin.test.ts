import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rename, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterEach, it } from "vitest";

import { loadPlugin } from "./plugin.js";

const roots: string[] = [];

type ManifestFixture =
  string | number | boolean | null | ManifestFixture[] | { [key: string]: ManifestFixture };

afterEach(async () => {
  const { rm } = await import("node:fs/promises");

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function fixture(
  manifest: ManifestFixture = {
    $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    name: "example",
  },
): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "pi-agent-plugins-"));
  roots.push(root);
  await writeFile(path.join(root, "plugin.json"), JSON.stringify(manifest));

  return root;
}

it("discovers only direct valid skills and pi-specific prompts", async () => {
  const root = await fixture();

  for (const name of ["good", "bad", "nested/deep"])
    await mkdir(path.join(root, "skills", name), { recursive: true });
  await writeFile(
    path.join(root, "skills/good/SKILL.md"),
    "---\nname: good\ndescription: A useful skill\n---\n# Good",
  );
  await writeFile(
    path.join(root, "skills/bad/SKILL.md"),
    "---\nname: other\ndescription: Bad name\n---\n",
  );
  await writeFile(
    path.join(root, "skills/nested/deep/SKILL.md"),
    "---\nname: deep\ndescription: Deep\n---\n",
  );
  await mkdir(path.join(root, "com.scaryrawr.pi/prompts"), { recursive: true });
  await writeFile(path.join(root, "com.scaryrawr.pi/prompts/review.md"), "Review this");
  const result = await loadPlugin(root, () => {});
  const canonical = await realpath(root);
  assert.deepEqual(result.skillPaths, [path.join(canonical, "skills/good/SKILL.md")]);
  assert.deepEqual(result.promptPaths, [
    path.join(canonical, "com.scaryrawr.pi/prompts/review.md"),
  ]);
});

it("accepts manifests without $schema and discovers their skills", async () => {
  const root = await fixture({ name: "better-init", skills: ["skills/"], agents: "agents/" });
  await mkdir(path.join(root, "skills/better-init"), { recursive: true });
  await writeFile(
    path.join(root, "skills/better-init/SKILL.md"),
    "---\nname: better-init\ndescription: Bootstrap repository guidance\n---\n# Better Init",
  );
  const warnings: string[] = [];
  const result = await loadPlugin(root, (message) => warnings.push(message));
  assert.deepEqual(result.skillPaths, [
    path.join(await realpath(root), "skills/better-init/SKILL.md"),
  ]);
  assert.deepEqual(warnings, [
    "Ignoring agents component for better-init: Pi does not support custom agents",
  ]);
});

it("honors schema-less Copilot skill directories and deduplicates canonical files", async () => {
  const root = await fixture({ name: "example", skills: ["custom/", "./custom/", "alias/"] });
  await mkdir(path.join(root, "custom/good"), { recursive: true });
  await writeFile(
    path.join(root, "custom/good/SKILL.md"),
    "---\nname: good\ndescription: Custom skill\n---\n",
  );
  await symlink(path.join(root, "custom"), path.join(root, "alias"));
  await mkdir(path.join(root, "skills/unused"), { recursive: true });
  await writeFile(
    path.join(root, "skills/unused/SKILL.md"),
    "---\nname: unused\ndescription: Not selected\n---\n",
  );
  const warnings: string[] = [];
  const result = await loadPlugin(root, (message) => warnings.push(message));
  assert.deepEqual(result.skillPaths, [path.join(await realpath(root), "custom/good/SKILL.md")]);
  assert.deepEqual(warnings, []);
});

it("isolates invalid Copilot skill paths from valid siblings", async () => {
  const outside = await fixture();

  const root = await fixture({
    name: "example",
    skills: ["escape/", "../", outside, "missing/", 1, "custom/"],
  });

  await symlink(outside, path.join(root, "escape"));
  await mkdir(path.join(root, "custom/good"), { recursive: true });
  await writeFile(
    path.join(root, "custom/good/SKILL.md"),
    "---\nname: good\ndescription: Valid\n---\n",
  );
  const warnings: string[] = [];
  const result = await loadPlugin(root, (message) => warnings.push(message));
  assert.deepEqual(result.skillPaths, [path.join(await realpath(root), "custom/good/SKILL.md")]);
  assert.equal(warnings.length, 5);
});

it("keeps portable skill locations fixed even with Copilot component fields", async () => {
  const root = await fixture({
    $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    name: "example",
    skills: "custom/",
  });

  await mkdir(path.join(root, "custom/good"), { recursive: true });
  await writeFile(
    path.join(root, "custom/good/SKILL.md"),
    "---\nname: good\ndescription: Not portable\n---\n",
  );
  const warnings: string[] = [];
  assert.deepEqual((await loadPlugin(root, (message) => warnings.push(message))).skillPaths, []);
  assert.deepEqual(warnings, ["Ignoring unknown plugin.json field: skills"]);
});

it("loads Codex manifests while keeping skills rooted at the plugin directory", async () => {
  const root = await fixture({ name: "decide", skills: "./skills/", interface: {} });
  await mkdir(path.join(root, ".codex-plugin"));
  await rename(path.join(root, "plugin.json"), path.join(root, ".codex-plugin/plugin.json"));
  await mkdir(path.join(root, "skills/decide"), { recursive: true });
  await writeFile(
    path.join(root, "skills/decide/SKILL.md"),
    "---\nname: decide\ndescription: Make a decision\n---\n",
  );
  const plugin = await loadPlugin(root, () => {});
  assert.equal(plugin.name, "decide");
  assert.deepEqual(plugin.skillPaths, [path.join(await realpath(root), "skills/decide/SKILL.md")]);
});

it("rejects escaping Codex manifests and does not bypass invalid root manifests", async () => {
  const root = await fixture();
  const outside = await fixture();
  await mkdir(path.join(root, ".codex-plugin"));
  await rename(path.join(root, "plugin.json"), path.join(root, "original.json"));
  await symlink(path.join(outside, "plugin.json"), path.join(root, ".codex-plugin/plugin.json"));
  await assert.rejects(loadPlugin(root, () => {}));
  const { unlink } = await import("node:fs/promises");
  await unlink(path.join(root, ".codex-plugin/plugin.json"));
  await rename(path.join(root, "original.json"), path.join(root, ".codex-plugin/plugin.json"));
  await writeFile(path.join(root, "plugin.json"), '{"name":"INVALID"}');
  await assert.rejects(loadPlugin(root, () => {}));
});

it("rejects invalid manifests before discovering components", async () => {
  for (const manifest of [
    { description: "Missing name" },
    { $schema: null, name: "example" },
    { $schema: "https://example.com/other-schema", name: "example" },
    { $schema: "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json", name: "example" },
    { $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", name: "Bad-Name" },
    {
      $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
      name: "example",
      author: { extra: 1 },
    },
  ]) {
    await assert.rejects(loadPlugin(await fixture(manifest), () => {}));
  }
});

it("ignores unknown manifest fields and malformed extensions", async () => {
  const root = await fixture({
    $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    name: "example",
    extra: true,
    extensions: 1,
  });

  const warnings: string[] = [];
  assert.equal((await loadPlugin(root, (message) => warnings.push(message))).name, "example");
  assert.equal(warnings.length, 2);
});

it("preserves UTF-16 skill limits and validates every metadata key", async () => {
  const root = await fixture();

  for (const [name, fields] of [
    ["valid", `description: "${"😀".repeat(512)}"`],
    ["description", `description: "${"😀".repeat(513)}"`],
    ["compatibility", `description: Valid\ncompatibility: "${"😀".repeat(251)}"`],
    ["metadata", 'description: Valid\nmetadata:\n  "line\\nbreak": 1'],
  ] satisfies [string, string][]) {
    await mkdir(path.join(root, "skills", name), { recursive: true });
    await writeFile(
      path.join(root, "skills", name, "SKILL.md"),
      `---\nname: ${name}\n${fields}\n---\n`,
    );
  }

  const warnings: string[] = [];
  const result = await loadPlugin(root, (message) => warnings.push(message));
  assert.deepEqual(result.skillPaths, [path.join(await realpath(root), "skills/valid/SKILL.md")]);
  assert.equal(warnings.length, 3);
});

it("rejects an escaping manifest and isolates escaping skill and prompt entries", async () => {
  const root = await fixture();
  const outside = await fixture();
  await mkdir(path.join(root, "skills/good"), { recursive: true });
  await writeFile(
    path.join(root, "skills/good/SKILL.md"),
    "---\nname: good\ndescription: Valid\n---\n",
  );
  await symlink(path.join(outside, "plugin.json"), path.join(root, "skills/good/extra"));
  await mkdir(path.join(root, "skills/escape"));
  await symlink(path.join(outside, "plugin.json"), path.join(root, "skills/escape/SKILL.md"));
  await mkdir(path.join(root, "com.scaryrawr.pi/prompts"), { recursive: true });
  await symlink(
    path.join(outside, "plugin.json"),
    path.join(root, "com.scaryrawr.pi/prompts/outside.md"),
  );
  const result = await loadPlugin(root, () => {});
  assert.equal(result.skillPaths.length, 1);
  assert.equal(result.promptPaths.length, 0);
  await writeFile(
    path.join(outside, "manifest.json"),
    await readFile(path.join(root, "plugin.json")),
  );
  const { unlink } = await import("node:fs/promises");
  await unlink(path.join(root, "plugin.json"));
  await symlink(path.join(outside, "manifest.json"), path.join(root, "plugin.json"));
  await assert.rejects(loadPlugin(root));
});
