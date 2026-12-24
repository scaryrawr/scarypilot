import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { grepTargets } from "../src/grep.ts";
import { evaluate } from "../src/policy.ts";

function check(action, resources, expected, effect = "allow", askManifests = true) {
  const event = { action, resources, effect };

  evaluate(event, askManifests);
  assert.equal(event.effect, expected, `${action}: ${resources.join(", ")}`);

  if (effect !== expected) assert.ok(event.message);
}

test("dotenv reads follow host policy", () => {
  for (const file of [".env", "app/.env.local", "C:\\app\\.ENV.PRODUCTION", ".env.example.bak"]) {
    for (const effect of ["allow", "ask", "deny"]) check("read", [file], effect, effect);
  }
});

test("explicit grep includes check concrete paths under the search root", async (t) => {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), "permissions-"));
  const targets = (input) => grepTargets(input, root, assert.fail);

  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "config/sub"), { recursive: true });

  for (const file of [
    ".env.production",
    "config/.env.production",
    "config/.env.example",
    "config/sub/.env.local",
  ])
    await writeFile(path.join(root, file), "");

  assert.deepEqual(await targets({ path: "config", include: ".env.production" }), [
    "config/.env.production",
  ]);
  assert.deepEqual(await targets({ path: "config", include: "**/.env.*" }), [
    "config/.env.production",
    "config/sub/.env.local",
  ]);
  assert.deepEqual(await targets({ path: "config/sub/../.env.production" }), [
    "config/.env.production",
  ]);
  assert.deepEqual(await targets({ include: "config/sub/.env.*" }), ["config/sub/.env.local"]);
  assert.deepEqual(await targets({ pattern: ".env", include: ".env.example" }), []);

  await writeFile(path.join(root, "config/.env"), "");

  for (const include of [".env*", "**/.env*"]) {
    assert.deepEqual((await targets({ path: "config", include })).sort(), [
      "config/.env",
      "config/.env.production",
      "config/sub/.env.local",
    ]);
  }

  assert.deepEqual(
    await grepTargets({ path: "~/.env" }, root, assert.fail, path.join(root, "config")),
    ["config/.env"],
  );
});

test("unverified grep environments reject private targets before touching the host filesystem", async () => {
  await assert.rejects(
    grepTargets({ include: "config/.env.local" }, undefined, assert.fail),
    /native read/u,
  );
  await assert.rejects(
    grepTargets({ path: "remote:~/project", include: "**/.env*" }, ".", assert.fail),
    /native read/u,
  );
  assert.deepEqual(await grepTargets({ include: "*.ts" }, undefined, assert.fail), []);
});

test("explicit shell references to private dotenv files ask", () => {
  for (const command of [
    "cat '.env'",
    "source ./app/.env.local",
    "node --env-file=.env main.js",
    "cat <.env",
  ]) {
    check("shell", ["pwd", command], "ask");
  }

  check("read", ["app/.env.example", ".envrc", "dir.env", "app/.environment"], "allow");
  check("shell", ["cat .env.example", "rg process.env"], "allow");
});

test("package additions prompt across managers and workspace flags", () => {
  for (const command of [
    "bun add -d typescript",
    "bun install foo",
    "npm i @scope/pkg@latest",
    "sudo -H npm install -g typescript",
    "sudo -u root npm install -g typescript",
    "env -i npm install -g typescript",
    "/usr/bin/env -u CI sudo --user root -- npm install -g typescript",
    "npm --loglevel error install lodash",
    "npm --userconfig 'user config' install lodash",
    'npm --prefix "web app" install demo',
    "npm --prefix web\\ app install demo",
    "npm install -g foo",
    "npm -w app install foo",
    "npm install --save-dev foo",
    "pnpm -w add foo",
    "pnpm --filter app add foo",
    "corepack yarn workspace web add foo",
    "yarn global add foo",
    "CI=1 /usr/bin/npm add foo",
    "cargo +nightly add serde",
    "cargo install ripgrep",
    "deno add npm:foo",
    "go get example.org/pkg",
    "python3 -m pip install foo",
    "pip install -r requirements.txt",
    "uv add foo",
    "uv pip install foo",
    "bundle add foo",
    "composer require foo/bar",
  ])
    check("shell", ["cd app", command], "ask");
});

test("global and user-wide installs ask even with manifest checks disabled", () => {
  for (const command of [
    "npm install -g",
    "npm --global i",
    "sudo npm i -g typescript",
    "npm --location global install",
    "npm install --location=global",
    "bun install -g prettier",
    "bun add --global eslint",
    "pnpm install -g",
    "pnpm add --global typescript",
    "yarn global add prettier",
    "corepack install -g pnpm@latest",
    "cargo install ripgrep",
    "pipx install ruff",
    "uv tool install ruff",
    "pip install --user black",
    "go install example.org/tool@latest",
    "deno install -g jsr:@scope/tool",
    "composer global require vendor/tool",
    "dotnet tool install --global dotnet-format",
    "brew install jq",
  ])
    check("shell", [command], "ask", "allow", false);
});

test("restores, tests, and unrelated commands preserve host decisions", () => {
  for (const command of [
    "npm list -g",
    "npm --location project install",
    "npm install --global=false",
    "yarn global list",
    "brew info jq",
    "corepack install",
    "dotnet tool list --global",
    "bun install --frozen-lockfile",
    "pnpm install",
    "npm ci",
    "npm install --prefix app",
    "npm install --loglevel error",
    "npm install --userconfig 'user config'",
    'npm install --prefix "web app"',
    "npm install --prefix web\\ app",
    "sudo -u root env -i npm install",
    "npm i",
    "yarn install --immutable",
    "npm run install",
    "bun test",
    "cargo build",
    "cargo test",
    "uv sync",
    "git add package.json",
    "echo npm install foo",
    "yarn run add",
    "npm view foo",
  ])
    check("shell", [command], "allow");

  check("shell", ["npm ci"], "ask", "ask");
  check("shell", ["bun add demo"], "deny", "deny");
  check("read", [".env.example"], "ask", "ask");
  check("grep", [".env"], "allow");
});

test("manifest approval is optional and independent of shell checks", () => {
  for (const path of [
    "a/package.json",
    "Cargo.toml",
    "pyproject.toml",
    "go.mod",
    "requirements-dev.txt",
  ]) {
    check("edit", ["README.md", path], "ask");
    check("edit", [path], "allow", "allow", false);
    check("read", [path], "allow");
  }

  check("edit", ["bun.lock", "package-lock.json", "notpackage.json"], "allow");
  check("shell", ["bun add demo"], "ask", "allow", false);
});
