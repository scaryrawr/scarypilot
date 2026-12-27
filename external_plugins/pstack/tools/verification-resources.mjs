#!/usr/bin/env node

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pluginDirectory = fileURLToPath(new URL("../", import.meta.url));
const canonicalDirectory = fileURLToPath(new URL("../../../skills/verification-skill/", import.meta.url));
const destination = "docs/verification";
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const normalizedText = (bytes) => decoder.decode(bytes).replace(/\r\n/g, "\n");
const digest = (bytes) => createHash("sha256").update(normalizedText(bytes)).digest("hex");

async function listFiles(directory, prefix = "") {
  const files = [];

  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    assert(!entry.isSymbolicLink(), `Symlinked verification resource: ${relative}`);

    if (entry.isDirectory()) files.push(...await listFiles(join(directory, entry.name), relative));
    else {
      assert(entry.isFile(), `Non-file verification resource: ${relative}`);

      files.push(relative);
    }
  }

  return files.sort();
}

async function checkDirectories(root, components) {
  root = resolve(root);
  const rootEntry = await lstat(root);
  assert(rootEntry.isDirectory() && !rootEntry.isSymbolicLink(), `Expected real directory: ${root}`);
  let directory = root;

  for (const component of components) {
    directory = join(directory, component);
    let entry;

    try {
      entry = await lstat(directory);
    } catch (error) {
      if (error.code === "ENOENT") return;

      throw error;
    }

    assert(entry.isDirectory() && !entry.isSymbolicLink(), `Unsafe resource directory: ${directory}`);
  }
}

export async function verificationResources({ sourceRoot = canonicalDirectory } = {}) {
  await checkDirectories(sourceRoot, ["references"]);
  const files = new Map();

  for (const path of ["LICENSE", "NOTICE.md", ...await listFiles(join(sourceRoot, "references"), "references")]) {
    const source = join(sourceRoot, path);
    const entry = await lstat(source);
    assert(entry.isFile() && !entry.isSymbolicLink(), `Unsafe canonical resource: ${path}`);

    files.set(path, await readFile(source));
  }

  files.set("README.md", Buffer.from([
    "# Bundled verification workflows", "",
    "Generated from the canonical `skills/verification-skill/` source by",
    "`tools/verification-resources.mjs`. Do not edit these copies.", "",
    "- [Shared rules](references/common.md)",
    "- [Create](references/create.md)",
    "- [Maintain](references/maintain.md)",
    "- [Feature-map example](references/feature-map-example/README.md)",
    "- [Attribution](NOTICE.md) and [license](LICENSE)", "",
    "Pstack's legacy skill entry points use these resources without a separate",
    "installation or repository checkout.", "",
    "Text hashes and freshness comparisons normalize CRLF for portable checkouts.", "",
  ].join("\n")));

  const manifest = {
    version: 1,
    source: "skills/verification-skill",
    files: Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b)).map(([path, bytes]) => [path, digest(bytes)])),
  };

  files.set("resource-manifest.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));

  return files;
}

export async function syncVerificationResources({ sourceRoot = canonicalDirectory, pluginRoot = pluginDirectory, check = false } = {}) {
  await checkDirectories(pluginRoot, ["docs", "verification"]);
  const files = await verificationResources({ sourceRoot });
  const targetRoot = join(pluginRoot, destination);
  let existing = [];

  try {
    existing = await listFiles(targetRoot);
  } catch (error) {
    if (error.code !== "ENOENT" || check) throw error;
  }

  for (const path of existing) assert(files.has(path), `Unexpected bundled resource; refusing to remove it: ${path}`);

  // Validate every expected destination before writing even the first resource.
  // Directory enumeration alone omits empty directories occupying file paths.
  for (const path of files.keys()) {
    await checkDirectories(pluginRoot, ["docs", "verification", ...path.split("/").slice(0, -1)]);
    let entry;

    try {
      entry = await lstat(join(targetRoot, path));
    } catch (error) {
      if (error.code === "ENOENT") continue;

      throw error;
    }

    assert(entry.isFile() && !entry.isSymbolicLink(), `Unsafe destination resource: ${path}`);
  }

  for (const [path, bytes] of files) {
    const target = join(targetRoot, path);

    if (check) assert.equal(normalizedText(await readFile(target)), normalizedText(bytes), `Stale verification resource: ${path}`);
    else {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
  }

  return new Map([...files].map(([path, bytes]) => [`${destination}/${path}`, bytes]));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  assert(mode === "sync" || mode === "check", "Usage: verification-resources.mjs sync|check");

  const files = await syncVerificationResources({ check: mode === "check" });
  console.log(`${mode === "check" ? "Checked" : "Synchronized"} ${files.size} canonical verification resources`);
}
