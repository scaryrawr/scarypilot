import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluate, grepTargets } from "../src/policy.ts";

function check(action, resources, expected, effect = "allow", askManifests = true) {
  const event = { action, resources, effect };

  evaluate(event, askManifests);
  assert.equal(event.effect, expected, `${action}: ${resources.join(", ")}`);

  if (effect !== expected) assert.ok(event.message);
}

test("dotenv reads follow host policy, including explicit grep targets", () => {
  for (const path of [".env", "app/.env.local", "C:\\app\\.ENV.PRODUCTION", ".env.example.bak"]) {
    for (const effect of ["allow", "ask", "deny"]) check("read", [path], effect, effect);
    assert.deepEqual(grepTargets({ path }), [path]);
  }

  assert.deepEqual(grepTargets({ include: "**/.env.*" }), ["**/.env.*"]);
  assert.deepEqual(grepTargets({ pattern: ".env", include: ".env.example" }), []);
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
