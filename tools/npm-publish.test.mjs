import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  expectedRepository,
  readPackages,
  selectPackage,
  validatePackages,
} from "./npm-publish.mjs";

const root = path.resolve(import.meta.dirname, "..");
const packages = validatePackages(readPackages(root));

const expectedNames = [
  "@scaryrawr/opencode-anti-slop",
  "@scaryrawr/opencode-cua-driver",
  "@scaryrawr/opencode-lint",
  "@scaryrawr/opencode-local-llm",
  "@scaryrawr/opencode-permissions",
  "@scaryrawr/opencode-safari",
  "@scaryrawr/pi-anti-slop",
  "@scaryrawr/pi-local-llm",
  "@scaryrawr/pi-mxc",
  "@scaryrawr/pi-webfetch",
];

test("discovers the complete npm package inventory", () => {
  assert.deepEqual(
    packages.map((pkg) => pkg.name),
    expectedNames,
  );
});

test("package metadata supports public staged publishing and provenance", () => {
  for (const pkg of packages) {
    assert.equal(pkg.isPrivate, false, `${pkg.name} must be public`);
    assert.deepEqual(pkg.repository, expectedRepository, pkg.name);
    assert.match(pkg.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, pkg.name);
  }
});

test("the dispatch workflow offers every package exactly once", () => {
  const workflow = readFileSync(path.join(root, ".github/workflows/npm-publish.yml"), "utf8");

  for (const pkg of packages) {
    const option = `- "${pkg.name}"`;
    assert.equal(workflow.split(option).length - 1, 1, `${pkg.name} must have one choice`);
  }
});

test("release selection rejects unknown packages", () => {
  assert.throws(() => selectPackage(packages, "@scaryrawr/not-a-plugin"), /Unknown npm package/);
});
