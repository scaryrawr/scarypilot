import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import plugin from "../src/index.ts";

// Register the published entry point against an in-memory host. Capture the
// callbacks so tests can exercise the same sequence as a tool invocation.
async function register(directory, permissionAssert, workspaceID) {
  const hooks = new Map();
  const hook = (name, callback) => hooks.set(name, callback);
  const calls = [];

  await plugin.setup({
    options: { decisionMode: "assisted", decisionModel: "fixture", decisionProvider: "fixture" },
    location: { directory, project: { directory }, workspaceID },
    permission: { hook, assert: permissionAssert },
    tool: { hook, transform: (callback) => hook("transform", callback) },
    experimental: { generate: { decisions: (input) => calls.push(input) } },
  });

  return {
    calls,
    evaluate: hooks.get("evaluate"),
    transform: hooks.get("transform"),
    grep: (input) =>
      hooks.get("execute.before")({
        tool: "grep",
        input,
        sessionID: "session",
        agent: "build",
        messageID: "message",
        id: "call",
      }),
  };
}

test("registered evaluation preserves host decisions and prompts before model review", async () => {
  const host = await register(process.cwd(), assert.fail);

  await host.transform(new Map());

  for (const effect of ["deny", "ask"]) {
    const event = { action: "shell", resources: ["npm install demo"], effect, message: "host" };

    await host.evaluate(event);
    assert.equal(event.effect, effect);
    assert.equal(event.message, "host");
  }

  const install = { action: "shell", resources: ["npm install demo"], effect: "allow" };

  await host.evaluate(install);
  assert.equal(install.effect, "ask");
  assert.deepEqual(host.calls, []);
});

test("registered grep propagates a native denial on a resolved absolute alias", async (t) => {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), "permissions-"));
  const denied = path.join(root, "config", ".env");

  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.dirname(denied));
  await writeFile(denied, "");
  await symlink(path.dirname(denied), path.join(root, "alias"), "junction");

  const host = await register(root, async (request) => {
    assert.equal(request.action, "read");
    assert.equal(request.sessionID, "session");
    assert.deepEqual(request.source, { type: "tool", messageID: "message", id: "call" });
    assert.ok(request.resources.includes("alias/.env"));
    assert.ok(request.resources.includes("config/.env"));

    if (request.resources.includes(denied)) throw new Error("native deny");
  });

  await host.transform(new Map());
  await assert.rejects(host.grep({ path: "alias", include: ".env" }), /native deny/u);
});

test("registered Machines and workspace grep cannot inspect the server filesystem", async () => {
  for (const workspace of [undefined, "workspace"]) {
    const host = await register("/nonexistent", assert.fail, workspace);

    await host.transform(workspace ? new Map() : new Map([["cd", {}]]));
    await assert.rejects(host.grep({ include: "**/.env*" }), /native read/u);
    await host.grep({ include: "*.ts" });

    const edit = { action: "edit", resources: ["package.json"], effect: "allow" };

    await host.evaluate(edit);
    assert.equal(edit.effect, workspace ? "allow" : "ask");
  }
});
