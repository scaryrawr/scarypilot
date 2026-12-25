import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { grepTargets } from "../src/grep.ts";
import { evaluate } from "../src/policy.ts";

function check(action, resources, expected, effect = "allow", askManifests) {
  const event = { action, resources, effect };

  evaluate(event, {
    directory: path.resolve("/workspace/repo/app"),
    project: path.resolve("/workspace/repo"),
    askManifests,
  });
  assert.equal(event.effect, expected, `${action}: ${resources.join(", ")}`);

  if (effect !== expected) assert.ok(event.message);
}

test("dotenv reads follow host policy", () => {
  for (const file of [".env", "app/.env.local", "C:\\app\\.ENV.PRODUCTION", ".env.example.bak"]) {
    for (const effect of ["allow", "ask", "deny"]) check("read", [file], effect, effect);
  }
});

function aliases(root, ...names) {
  return names.flatMap((name) => [path.join(root, name), name]);
}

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

  const production = "config/.env.production";
  const local = "config/sub/.env.local";

  assert.deepEqual(
    await targets({ path: "config", include: ".env.production" }),
    aliases(root, production),
  );
  assert.deepEqual(
    await targets({ path: "config", include: "**/.env.*" }),
    aliases(root, production, local),
  );
  assert.deepEqual(
    await targets({ path: "config/sub/../.env.production" }),
    aliases(root, production),
  );
  assert.deepEqual(await targets({ include: "config/sub/.env.*" }), aliases(root, local));
  assert.deepEqual(await targets({ include: "{config,other}/sub/.env.*" }), aliases(root, local));
  assert.deepEqual(await targets({ pattern: ".env", include: ".env.example" }), []);

  await writeFile(path.join(root, "config/.env"), "");

  for (const include of [".en[v]", ".[e]nv", "[.]env", ".e[n-o]v", ".en?", ".e*nv"]) {
    assert.deepEqual(await targets({ include }), aliases(root, "config/.env"));
    await assert.rejects(grepTargets({ include }, undefined, assert.fail), /native read/u);
  }

  assert.deepEqual(await targets({ include: ".e*nv.local" }), aliases(root, local));
  assert.deepEqual(
    (await targets({ include: ".en*" })).sort(),
    aliases(root, "config/.env", production, local, ".env.production").sort(),
  );

  assert.deepEqual(
    await targets({ include: "**/.{env,env.local}" }),
    aliases(root, "config/.env", local),
  );

  for (const include of [".en\\v", "\\.env", ".\\env"]) {
    assert.deepEqual(await targets({ include }), aliases(root, "config/.env"));
    await assert.rejects(grepTargets({ include }, undefined, assert.fail), /native read/u);
  }

  for (const include of [".en\\*", ".env\\*", ".en\\?"]) {
    assert.deepEqual(await targets({ include }), []);
    assert.deepEqual(await grepTargets({ include }, undefined, assert.fail), []);
  }

  const denied = path.join(root, "config/.env");
  const resources = await targets({ include: "config/.env" });

  assert.ok(resources.includes(denied), "absolute read deny must match an in-project grep");

  for (const suffix of ["/", "/.", "/nested/..", "//./"]) {
    const input = { path: `config/.env${suffix}` };

    assert.deepEqual(await targets(input), aliases(root, "config/.env"));
    await assert.rejects(grepTargets(input, undefined, assert.fail), /native read/u);
  }

  for (const include of [".env*", "**/.env*"]) {
    assert.deepEqual(
      (await targets({ path: "config", include })).sort(),
      aliases(root, "config/.env", production, local).sort(),
    );
  }

  assert.deepEqual(
    await grepTargets({ path: "~/.env" }, root, assert.fail, path.join(root, "config")),
    aliases(root, "config/.env"),
  );
});

test("grep checks hidden paths under both the directory alias and its destination", async (t) => {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), "permissions-"));
  const shared = path.join(root, "shared");

  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(shared, "config/.hidden"), { recursive: true });
  await writeFile(path.join(shared, "config/.hidden/.env.local"), "");
  await writeFile(path.join(shared, ".env"), "");
  await symlink(shared, path.join(root, "private"), "junction");
  assert.deepEqual(
    await grepTargets({ path: "private", include: ".env" }, root, assert.fail),
    aliases(root, "private/.env", "shared/.env"),
  );
  assert.deepEqual(
    await grepTargets({ path: "private", include: "config/**/.env*" }, root, assert.fail),
    aliases(root, "private/config/.hidden/.env.local", "shared/config/.hidden/.env.local"),
  );
});

test("sibling grep paths retain relative deny resources and external authorization", async (t) => {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), "permissions-"));
  const app = path.join(root, "app");
  const shared = path.join(root, "shared");
  const boundaries = [];

  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(app);
  await mkdir(shared);
  await writeFile(path.join(shared, ".env"), "");
  await symlink(shared, path.join(root, "private"), "junction");

  const files = await grepTargets({ path: "../private/.env" }, app, async (dir) => {
    boundaries.push(dir);
  });

  assert.deepEqual(boundaries, [shared]);
  assert.deepEqual(
    await grepTargets({ path: "../private/.env" }, app, assert.fail, undefined, root),
    files,
  );
  assert.deepEqual(files, [
    path.join(root, "private/.env"),
    "../private/.env",
    path.join(shared, ".env"),
    "../shared/.env",
  ]);
});

test("unverified grep environments reject private targets before touching the host filesystem", async () => {
  await assert.rejects(
    grepTargets({ include: "**/.{env,env.local}" }, undefined, assert.fail),
    /native read/u,
  );
  assert.deepEqual(await grepTargets({ include: "**/*.{ts,js}" }, undefined, assert.fail), []);
  await assert.rejects(
    grepTargets({ include: "config/.env.local" }, undefined, assert.fail),
    /native read/u,
  );
  await assert.rejects(
    grepTargets({ path: "remote:~/project", include: "**/.env*" }, ".", assert.fail),
    /native read/u,
  );

  for (const include of [
    "*",
    "**/*",
    ".*",
    "*.ts",
    ".envrc",
    "vite.env.d.ts",
    "config/.env.example",
    "**/.envrc",
  ]) {
    assert.deepEqual(await grepTargets({ include }, undefined, assert.fail), []);
  }
});

test("explicit shell references to private dotenv files ask", () => {
  const continuation = "\\\n";

  check("shell", [`cat .e${continuation}nv`], "ask");
  check("shell", [`cat ".e${continuation}nv.local"`], "ask");
  check("shell", [`cat '.e${continuation}nv'`], "allow");

  for (const command of [
    "cat '.env'",
    "cat $'.env'",
    "cat $'.env\\0ignored'",
    "cat $'.env\\c@ignored'",
    "cat $'.e\\c@ignored'nv",
    "cat $'.env\\x00ignored'",
    "cat $'.e\\000ignored'nv",
    'cat $".env"',
    "cat $'\\x2eenv'",
    "cat $'\\056env'",
    "source ./app/.env.local",
    "node --env-file=.env main.js",
    "cat <.env",
    "cat .e\\nv",
    "type C:\\app\\.env.local",
    "cat .env*",
    "cat ./.env*",
    "cat app/.env[.]local",
    "cat .env{,.local}",
    "cat .env.{1..1025}",
    "cat {1..1025}/.env",
    "cat .{env,env.local}",
    "cat .en[v]",
    "cat .en*",
    "cat .e*nv",
    "cat .e*nv.local",
    "cat .[e]nv",
    "cat .e[n-o]v.local",
    "cat .e?v.production",
    "cat <config/.env?prod",
    "@.env",
    "-d@.env.local",
    "-F file=@.env.production",
    "npm install > '.env.local'",
    "2>>.env.test npm ci",
  ]) {
    check("shell", ["pwd", command], "ask");
  }

  check("read", ["app/.env.example", ".envrc", "dir.env", "app/.environment"], "allow");
  check(
    "shell",
    ["cat .env.example", "rg process.env", "@.env.example", "cat .envrc", "cat vite.env.d.ts"],
    "allow",
  );
});

test("package additions prompt across managers and workspace flags", () => {
  const continuation = "\\\n";

  check("shell", [`npm ${continuation}  install lodash`], "ask");
  check("shell", [`np${continuation}m ins${continuation}tall lodash`], "ask");
  check("shell", [`npm install ${continuation} --frozen-lockfile`], "allow");

  for (const command of [
    "bun add -d typescript",
    "bun install foo",
    "npm i @scope/pkg@latest",
    "npm in\\stall demo",
    "C:\\tools\\npm.cmd install demo",
    "& npm.cmd install demo",
    "npm `\n install lodash",
    "npm `\r\n install lodash",
    'npm "in`\r\nstall" lodash',
    "& 'C:\\Program Files\\nodejs\\npm.ps1' install demo",
    '&"npm.cmd" install demo',
    ". ./npm.ps1 install demo",
    "2>/dev/null npm install -g typescript",
    '2> "build log" npm --prefix "web app" install demo 2>&1',
    "npm install demo>>install.log",
    "uv --project app add requests",
    "uv --project=app add requests",
    "sudo -H npm install -g typescript",
    "sudo -Hu root npm install -g typescript",
    "sudo -Huroot npm install -g typescript",
    "sudo -nEg staff npm install -g typescript",
    "sudo -u root npm install -g typescript",
    "env -i npm install -g typescript",
    "/usr/bin/env -u CI sudo --user root -- npm install -g typescript",
    "npm --loglevel error install lodash",
    "npm --fetch-retry-factor 2 install lodash",
    "bun --backend copyfile add demo",
    "uv --link-mode copy --resolution lowest add demo",
    "cargo --color always add serde",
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
    "dotnet add package Example",
    "dotnet add src/App.csproj package Example",
    "dotnet package add Example --project src/App.csproj",
    "cargo install --path .",
    "cargo install demo -- --list",
    "cargo install ripgrep",
    "deno add npm:foo",
    "go get example.org/pkg",
    "python3 -m pip install foo",
    "python3 -m pip --cache-dir /var/cache/pip install demo",
    "python3 -m pip --log /var/log/pip.log install demo",
    "python -X dev -m pip --timeout 10 --proxy localhost install demo",
    "python -mpip --log output install demo",
    "python -Im pip install demo",
    "pip --log output --cache-dir cache install demo",
    "python3.12 -m pip install demo",
    "py -3.12 -m pip install demo",
    "& python3.13.exe -m pip install demo",
    "pip3.12 install demo",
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
    "npm install -gf",
    "npm $'install\\0ignored' demo",
    "npm $'install\\c@ignored' demo",
    "npm $'install\\c`ignored' demo",
    "npm isnt demo",
    "npm isnta demo",
    "npm isntal demo",
    "npm isntall -g",
    "PATH+=:bin npm install demo",
    "npm --global true install",
    "npm --audit false install demo",
    "npm --ignore-scripts true install demo",
    "pnpm recursive add demo",
    "pnpm install --store-dir cache demo",
    "bun install --backend copyfile demo",
    "yarn install --mode skip-build demo",
    "pnpm r install demo",
    "pnpm -r add demo",
    "npm_config_global=true npm install",
    "env NPM_CONFIG_GLOBAL=true npm install",
    "npm_config_location=global npm install",
    "npm_config_global=false npm install -g",
    "npm -fg install",
    "npm i -sgf",
    "npm install -L global",
    "npm install -L=global",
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
    "npm list -gf",
    "npm install -sf",
    "npm isntall",
    "npm $'install\\cAignored' demo",
    "npm --global false install",
    "npm install --audit false",
    "pnpm recursive install",
    "pnpm install --store-dir cache --reporter append-only",
    "bun install --backend copyfile",
    "yarn install --mode skip-build",
    "pnpm r run add",
    "npm_config_global=true npm install --no-global",
    "npm_config_global=true npm install --global=false",
    "npm_config_location=global npm install --location=project",
    "npm_config_global=true npm list",
    "npm install -reg https://registry.npmjs.org",
    "npm install -fC app",
    "npm -sf run add",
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
    "npm install > install.log",
    'npm install 2>>"log file" 1>&2',
    "npm install &>/dev/null",
    'npm --prefix "a>b" install >out',
    "npm --prefix a\\>b install",
    "uv --project app sync",
    "npm install --loglevel error",
    "npm install --fetch-retry-factor 2",
    "npm --silent run install demo",
    "& npm.ps1 list",
    "npm 'in`\nstall' lodash",
    "python3.12 -m pip list",
    "python -m pip --log install list",
    "python script.py -m pip install demo",
    "python -m pip --cache-dir cache show install",
    "pip3.12 show demo",
    "npm --no-audit run add",
    "npm --no-fund run add",
    "npm --no-audit --no-fund run install demo",
    'npm "in\\stall" demo',
    "npm 'in\\stall' demo",
    "npm install --userconfig 'user config'",
    'npm install --prefix "web app"',
    "npm install --prefix web\\ app",
    "sudo -u root env -i npm install",
    "sudo -Hu root npm install",
    "sudo -Huroot npm list -g",
    "npm i",
    "yarn install --immutable",
    "npm run install",
    "bun test",
    "cargo build",
    "dotnet add reference Library.csproj",
    "dotnet package list",
    "dotnet restore",
    "cargo install --list",
    "cargo +stable install --root tools --list",
    "cargo test",
    "uv sync",
    "git add package.json",
    "echo npm install foo",
    "echo {1..1025}",
    "echo file{1..1025}.txt",
    "yarn run add",
    "npm view foo",
  ])
    check("shell", [command], "allow");

  check("shell", ["npm ci"], "ask", "ask");
  check("shell", ["bun add demo"], "deny", "deny");
  check("read", [".env.example"], "ask", "ask");
  check("grep", [".env"], "allow");
});

test("manifest review recognizes a local file alias with a different name", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "permissions-"));

  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "package.json"), "{}");
  await symlink("package.json", path.join(root, "alias"));

  const event = { action: "edit", resources: ["alias"], effect: "allow" };

  evaluate(event, { directory: root, project: root });
  assert.equal(event.effect, "allow");
  evaluate(event, { directory: root, project: root, askManifests: true });
  assert.equal(event.effect, "ask");
});

test("manifest checks resolve symlinks before allowing new files", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "permissions-"));

  t.after(() => rm(root, { recursive: true, force: true }));
  await symlink(path.parse(root).root, path.join(root, "linked"), "junction");

  const event = {
    action: "edit",
    resources: ["linked/new-directory/package.json"],
    effect: "allow",
  };

  evaluate(event, { directory: root, project: root });
  assert.equal(event.effect, "ask");
});

test("workspace manifests use the workspace roots without local filesystem access", () => {
  for (const project of ["/repo", "C:/repo"]) {
    const policy = { project, directory: `${project}/app`, remote: true };

    for (const [file, expected] of [
      ["package.json", "allow"],
      ["../package.json", "allow"],
      ["../../other/package.json", "ask"],
      ["gpu:/repo/package.json", "ask"],
    ]) {
      const event = { action: "edit", resources: [file], effect: "allow" };

      evaluate(event, policy);
      assert.equal(event.effect, expected, file);
    }
  }
});

test("Machines asks for relative manifests when the active directory is unknown", () => {
  const policy = { directory: process.cwd(), project: process.cwd(), machines: true };

  for (const [file, expected] of [
    ["linked/package.json", "ask"],
    ["README.md", "allow"],
    [path.resolve("package.json"), "allow"],
    [path.join(tmpdir(), "package.json"), "allow"],
  ]) {
    const event = { action: "edit", resources: [file], effect: "allow" };

    evaluate(event, policy);
    assert.equal(event.effect, expected, file);
  }
});

test("manifest approval is optional and independent of shell checks", () => {
  for (const path of [
    "a/package.json",
    "Cargo.toml",
    "pyproject.toml",
    "go.mod",
    "requirements-dev.txt",
    "requirements_dev.txt",
    "requirements.prod.txt",
    "requirements.txt",
  ]) {
    check("edit", [`/external/${path}`], "ask");
    check("edit", ["README.md", path], "allow");
    check("edit", [path], "ask", "allow", true);
    check("edit", [path], "allow", "allow", false);
    check("read", [path], "allow");
  }

  check("edit", ["bun.lock", "package-lock.json", "notpackage.json"], "allow");
  check(
    "edit",
    ["../package.json", "/workspace/repo/sub/Cargo.toml", path.join(tmpdir(), "app/package.json")],
    "allow",
  );
  check("edit", ["../package.json", "/workspace/repo-other/package.json"], "ask");
  check("edit", ["../../other/Cargo.toml"], "ask");

  for (const file of ["gpu:/etc/service/package.json", "wrk_demo:~/app/Cargo.toml"]) {
    check("edit", [file], "ask");
    check("edit", [file], "allow", "allow", false);
    check("edit", [file], "ask", "allow", true);
  }

  check("edit", ["../../other/Cargo.toml"], "allow", "allow", false);
  check("edit", ["package.json"], "ask", "ask");
  check("edit", ["package.json"], "deny", "deny");
  check("shell", ["bun add demo"], "ask", "allow", false);
});
