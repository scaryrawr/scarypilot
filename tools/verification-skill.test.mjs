import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  syncVerificationResources,
  verificationResources,
} from "../external_plugins/pstack/tools/verification-resources.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));
const canonical = join(repository, "skills/verification-skill");
const plugin = join(repository, "external_plugins/pstack");

async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), "verification-skill-"));
  t.after(() => rm(directory, { recursive: true, force: true }));

  return directory;
}

test("Pstack resources are current and preserve the canonical MIT notice", async () => {
  const resources = await syncVerificationResources({ check: true });
  assert.equal(resources.size, 10);
  assert.deepEqual(
    await readFile(join(canonical, "LICENSE")),
    await readFile(join(plugin, "docs/verification/LICENSE")),
  );
  assert.match(
    await readFile(join(canonical, "LICENSE"), "utf8"),
    /Copyright \(c\) 2026 Lauren Tan/,
  );
});

test("resource synchronization is deterministic and read-only checking rejects stale content", async (t) => {
  const target = await scratch(t);
  const first = await syncVerificationResources({ pluginRoot: target });
  await syncVerificationResources({ pluginRoot: target, check: true });
  const manifest = await readFile(join(target, "docs/verification/resource-manifest.json"));
  await syncVerificationResources({ pluginRoot: target });
  assert.deepEqual(
    await readFile(join(target, "docs/verification/resource-manifest.json")),
    manifest,
  );

  const path = join(target, "docs/verification/references/create.md");
  await writeFile(path, "stale user-visible content");
  await assert.rejects(
    syncVerificationResources({ pluginRoot: target, check: true }),
    /Stale verification resource/,
  );
  assert.equal(await readFile(path, "utf8"), "stale user-visible content");
  await syncVerificationResources({ pluginRoot: target });
  assert.deepEqual(await readFile(path), first.get("docs/verification/references/create.md"));
});

test("sync refuses foreign files before overwriting any expected resource", async (t) => {
  const target = await scratch(t);
  await syncVerificationResources({ pluginRoot: target });
  const foreign = join(target, "docs/verification/user-notes.md");
  const expected = join(target, "docs/verification/references/create.md");
  await writeFile(foreign, "preserve user work");
  await writeFile(expected, "do not overwrite while scope is uncertain");
  await assert.rejects(syncVerificationResources({ pluginRoot: target }), /refusing to remove/);
  assert.equal(await readFile(foreign, "utf8"), "preserve user work");
  assert.equal(await readFile(expected, "utf8"), "do not overwrite while scope is uncertain");
});

test(
  "source and destination symlink escapes are rejected",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await scratch(t);
    const source = join(root, "source");
    const target = join(root, "target");
    const outside = join(root, "outside");
    await cp(canonical, source, { recursive: true });
    await mkdir(target);
    await mkdir(outside);
    await writeFile(join(outside, "private.md"), "do not read or overwrite");
    await symlink(join(outside, "private.md"), join(source, "references/escape.md"));
    await assert.rejects(
      verificationResources({ sourceRoot: source }),
      /Symlinked verification resource/,
    );
    await symlink(outside, join(target, "docs"), "dir");
    await assert.rejects(
      syncVerificationResources({ pluginRoot: target }),
      /Unsafe resource directory/,
    );
    assert.equal(await readFile(join(outside, "private.md"), "utf8"), "do not read or overwrite");
  },
);

test("installed compatibility adapters resolve only bundled resources without the canonical checkout", async (t) => {
  const installed = await scratch(t);

  for (const name of ["create-verification-skill", "maintain-verification-skill"]) {
    await cp(join(plugin, "skills", name), join(installed, "skills", name), { recursive: true });
  }

  await cp(join(plugin, "docs/verification"), join(installed, "docs/verification"), {
    recursive: true,
  });

  for (const [name, mode] of [
    ["create-verification-skill", "create"],
    ["maintain-verification-skill", "maintain"],
  ]) {
    const path = join(installed, "skills", name, "SKILL.md");
    const body = await readFile(path, "utf8");
    assert(body.includes("compatibility entry point for `verification-skill " + mode + "`"));
    assert(!body.includes("../../../../skills/"));

    for (const match of body.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = resolve(dirname(path), match[1]);
      assert(target.startsWith(`${installed}${sep}`), `Installed link escapes package: ${target}`);
      await readFile(target);
    }

    assert.deepEqual(
      await readFile(join(installed, `docs/verification/references/${mode}.md`)),
      await readFile(join(canonical, `references/${mode}.md`)),
    );
  }
});

test("the resource manifest fingerprints all bundled files except itself", async () => {
  const files = await verificationResources();
  const manifest = JSON.parse(files.get("resource-manifest.json").toString("utf8"));
  assert.equal(manifest.source, "skills/verification-skill");
  assert.equal(Object.keys(manifest.files).length, files.size - 1);

  for (const [path, digest] of Object.entries(manifest.files)) {
    assert.equal(
      createHash("sha256")
        .update(files.get(path).toString("utf8").replace(/\r\n/g, "\n"))
        .digest("hex"),
      digest,
    );
  }
});

test("standalone mode references and worked examples resolve without Pstack", async (t) => {
  const installed = await scratch(t);
  await cp(canonical, join(installed, "verification-skill"), { recursive: true });
  const body = await readFile(join(installed, "verification-skill/SKILL.md"), "utf8");
  assert.match(body, /name: verification-skill/);
  assert.match(body, /unsupported mode/);

  for (const match of body.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    await readFile(join(installed, "verification-skill", match[1]));
  }

  for (const feature of ["create-note.md", "search.md"]) {
    const text = await readFile(
      join(installed, "verification-skill/references/feature-map-example", feature),
      "utf8",
    );

    assert.equal((text.match(/^## /gm) ?? []).length, 4);
  }
});

test("upstream refresh preserves adapters and generated-resource ownership", async () => {
  const policy = JSON.parse(await readFile(join(plugin, "upstream-sync.json"), "utf8"));

  for (const name of ["create-verification-skill", "maintain-verification-skill"]) {
    const path = `skills/${name}`;
    const mapping = policy.mappedUpstreamPaths.find((entry) => entry.path === path);
    assert(mapping, `Missing upstream mapping for ${name}`);
    assert.deepEqual(mapping.localPaths, [path, "docs/verification"]);
    assert(policy.copilotOwnedPaths.includes(path));
  }

  assert(policy.copilotOwnedPaths.includes("docs/verification"));
});

test("freshness checks accept CRLF checkout text without weakening content comparison", async (t) => {
  const target = await scratch(t);
  const resources = await syncVerificationResources({ pluginRoot: target });

  for (const [path, bytes] of resources) {
    await writeFile(join(target, path), bytes.toString("utf8").replace(/\r?\n/g, "\r\n"));
  }

  await syncVerificationResources({ pluginRoot: target, check: true });
  await writeFile(join(target, "docs/verification/references/create.md"), "different content\r\n");
  await assert.rejects(
    syncVerificationResources({ pluginRoot: target, check: true }),
    /Stale verification resource/,
  );
});
