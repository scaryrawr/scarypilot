import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { affectedPackageDirectories } from "./check-change-files.mjs";

const root = path.resolve(import.meta.dirname, "..");
const config = JSON.parse(readFileSync(path.join(root, ".beachballrc.json"), "utf8"));
const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

const workflow = readFileSync(path.join(root, ".github/workflows/change-files.yml"), "utf8");

test("beachball is limited to local change preparation", () => {
  assert.equal(config.branch, "main");
  assert.equal(config.commit, false);
  assert.equal(config.publish, false);
  assert.equal(config.push, false);
  assert.deepEqual(config.scope, ["opencode-plugins/*", "pi-plugins/*", "!pi-plugins/copilot"]);
  assert.equal(manifest.scripts.change, "beachball change");
  assert.equal(manifest.scripts.checkchange, "node tools/check-change-files.mjs");
  assert.equal(manifest.scripts.bump, "beachball bump");
  assert.equal(manifest.scripts.release, undefined);
});

test("change-file CI uses full history without publishing permissions", () => {
  assert.match(workflow, /fetch-depth: 0/);
  assert.match(workflow, /bun run checkchange/);
  assert.doesNotMatch(workflow, /id-token:\s*write/);
  assert.doesNotMatch(workflow, /beachball publish|npm stage publish/);
});

test("shared sources require change files for every affected package", () => {
  assert.deepEqual(affectedPackageDirectories(["shared/local-llm/omlx.ts"]), [
    "opencode-plugins/local-llm",
    "pi-plugins/local-llm",
  ]);
  assert.deepEqual(
    affectedPackageDirectories([
      "plugins/anti-slop/tools/build.mjs",
      "tools/oxlint/anti-slop/rules.ts",
    ]),
    ["opencode-plugins/anti-slop", "pi-plugins/anti-slop"],
  );
  assert.deepEqual(affectedPackageDirectories(["README.md"]), []);
});
