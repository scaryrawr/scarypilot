import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const area = path.join(root, "opencode-plugins");

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function pluginDirectories() {
  const directories = [];

  for (const entry of readdirSync(area, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    if (existsSync(path.join(area, entry.name, "package.json"))) directories.push(entry.name);
  }

  return directories.sort();
}

test("declared OpenCode parts exist within their packages", () => {
  const areaReal = realpathSync(area);

  for (const directory of pluginDirectories()) {
    const manifest = readJson(path.join(area, directory, "package.json"));
    const base = realpathSync(path.join(area, directory));

    for (const part of [".", "./server", "./tui", "./rpc", "./gui-experimental"]) {
      const target = manifest.exports?.[part];

      if (target === undefined) continue;

      assert.equal(typeof target, "string", `${directory}: ${part} must name a file`);

      if (part === "./gui-experimental") {
        assert.match(target, /\.(?:cjs|js)$/u, `${directory}: GUI bundle must be CommonJS`);
      }

      assert.ok(existsSync(path.resolve(base, target)), `${directory}: missing ${target}`);

      const resolved = realpathSync(path.resolve(base, target));
      const relative = path.relative(base, resolved);

      assert.ok(
        relative &&
          relative !== ".." &&
          !relative.startsWith(`..${path.sep}`) &&
          !path.isAbsolute(relative),
        `${directory}: ${part} leaves its package`,
      );

      const file = statSync(resolved);

      assert.ok(file.isFile() && file.size > 0, `${directory}: ${part} must name a nonempty file`);
    }

    assert.equal(path.dirname(base), areaReal, `${directory}: plugin is not directly in the area`);
  }
});
