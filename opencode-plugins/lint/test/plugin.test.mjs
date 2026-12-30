import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import plugin from "../src/index.ts";

async function waitForFile(file, timeoutMs = 2000) {
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    if (existsSync(file)) return true;

    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  return false;
}

function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "opencode-lint-plugin-"));

  t.after(() => rmSync(root, { force: true, recursive: true }));

  return root;
}

function write(root, relative, contents) {
  const file = path.join(root, relative);

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

function mockContext(t, root, overrides = {}) {
  let onIdle;
  let disposed = false;
  const synthetic = [];
  const storage = new Map();
  const sessions = new Map();
  const permissions = [];

  const ctx = {
    location: { directory: root, ...overrides.location },
    options: overrides.options ?? {},
    permission: {
      async assert(input) {
        permissions.push(input);

        if (overrides.permission) await overrides.permission(input);
      },
    },
    session: {
      async hook(name, callback) {
        assert.equal(name, "experimental.idle");
        onIdle = callback;

        return {
          dispose() {
            disposed = true;
          },
        };
      },
      async get({ sessionID }) {
        const session = sessions.get(sessionID);

        if (!session) throw new Error(`missing session ${sessionID}`);

        return session;
      },
      async synthetic(input) {
        synthetic.push(input);

        if (overrides.synthetic) await overrides.synthetic(input);
      },
    },
    storage: {
      async get(key) {
        return storage.get(key);
      },
      async set(key, value) {
        storage.set(key, value);
      },
    },
  };

  function addSession(sessionID, session = {}) {
    const value = {
      location: { directory: root },
      time: { busy: 1, idle: 1 },
      ...session,
    };

    sessions.set(sessionID, value);

    return value;
  }

  return {
    ctx,
    addSession,
    synthetic,
    permissions,
    storage,
    isDisposed: () => disposed,
    fire: (event) => onIdle(event),
    hasHook: () => onIdle !== undefined,
  };
}

function lintScript(root, source) {
  write(root, "package.json", JSON.stringify({ scripts: { lint: source } }));
}

test("empty projects and repositories with markers only in parent directories stay silent", async (t) => {
  const parent = fixture(t);

  lintScript(parent, 'node -e "process.exit(1)"');

  const root = path.join(parent, "nested", "project");

  mkdirSync(root, { recursive: true });

  const mock = mockContext(t, root);
  const warn = t.mock.method(console, "warn", () => {});

  mock.addSession("session");

  const dispose = await plugin.setup(mock.ctx);

  await mock.fire({ sessionID: "session", background: [] });

  assert.deepEqual(mock.synthetic, []);
  assert.equal(mock.storage.size, 0);
  assert.equal(warn.mock.callCount(), 0);

  await dispose();
  assert.equal(mock.isDisposed(), true);
});

test("failing lint asks the agent once per execution, then warns without looping", async (t) => {
  const root = fixture(t);

  lintScript(root, "node -e \"console.error('lint failure from fixture'); process.exit(2)\"");

  const mock = mockContext(t, root);
  const warn = t.mock.method(console, "warn", () => {});
  const session = mock.addSession("session");

  await plugin.setup(mock.ctx);
  await mock.fire({ sessionID: "session", background: [] });

  assert.equal(mock.synthetic.length, 1);
  assert.equal(mock.synthetic[0].sessionID, "session");
  assert.equal(mock.synthetic[0].description, "Lint checks failed");
  assert.match(mock.synthetic[0].text, /Lint failed/);
  assert.match(mock.synthetic[0].text, /\$ bun run lint \(exit 2\)/);
  assert.match(mock.synthetic[0].text, /lint failure from fixture/);
  assert.deepEqual(mock.permissions, [
    { sessionID: "session", action: "shell", resources: ["bun run lint"] },
  ]);
  assert.equal(mock.storage.get("session"), JSON.stringify([1, 1]));

  await mock.fire({ sessionID: "session", background: [] });

  assert.equal(mock.synthetic.length, 1);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /still failing lint after a repair attempt/);

  session.time = { busy: 2, idle: 2 };
  await mock.fire({ sessionID: "session", background: [] });

  assert.equal(mock.synthetic.length, 2);
  assert.equal(mock.storage.get("session"), JSON.stringify([2, 2]));
});

test("passing lint, subagents, background work and sandboxed locations do not interrupt", async (t) => {
  const passing = fixture(t);

  lintScript(passing, 'node -e "process.exit(0)"');

  const mock = mockContext(t, passing);
  const warn = t.mock.method(console, "warn", () => {});

  mock.addSession("root");
  await plugin.setup(mock.ctx);
  await mock.fire({ sessionID: "root", background: [] });

  assert.deepEqual(mock.synthetic, []);
  assert.equal(warn.mock.callCount(), 0);

  const failing = fixture(t);

  lintScript(failing, 'node -e "process.exit(1)"');

  const child = mockContext(t, failing);

  child.addSession("child", { parentID: "parent" });
  await plugin.setup(child.ctx);
  await child.fire({ sessionID: "child", background: [] });
  assert.deepEqual(child.synthetic, []);

  const background = mockContext(t, failing);

  background.addSession("busy");
  await plugin.setup(background.ctx);
  await background.fire({
    sessionID: "busy",
    background: [{ kind: "shell", sessionID: "busy", shellID: "sh", command: "sleep 1" }],
  });
  assert.deepEqual(background.synthetic, []);

  const sandboxed = mockContext(t, failing, { location: { workspaceID: "workspace" } });

  sandboxed.addSession("sandbox");
  const cleanup = await plugin.setup(sandboxed.ctx);

  assert.equal(cleanup, undefined);
  assert.equal(sandboxed.hasHook(), false);
});

test("a failed synthetic delivery leaves the execution eligible for retry", async (t) => {
  const root = fixture(t);
  let attempts = 0;

  lintScript(root, 'node -e "process.exit(1)"');

  const mock = mockContext(t, root, {
    synthetic: async () => {
      attempts++;

      if (attempts === 1) throw new Error("delivery unavailable");
    },
  });

  const warn = t.mock.method(console, "warn", () => {});

  mock.addSession("session");
  await plugin.setup(mock.ctx);
  await mock.fire({ sessionID: "session", background: [] });

  assert.equal(attempts, 1);
  assert.equal(mock.storage.size, 0);
  assert.match(warn.mock.calls[0].arguments[0], /lint check failed: delivery unavailable/);

  await mock.fire({ sessionID: "session", background: [] });

  assert.equal(attempts, 2);
  assert.equal(mock.storage.get("session"), JSON.stringify([1, 1]));
});

test("detection follows the session location and subpath", async (t) => {
  const setupRoot = fixture(t);
  const sessionRoot = fixture(t);

  lintScript(sessionRoot, "node -e \"console.error('session location lint'); process.exit(1)\"");

  const mock = mockContext(t, setupRoot);

  mock.addSession("moved", { location: { directory: sessionRoot } });
  await plugin.setup(mock.ctx);
  await mock.fire({ sessionID: "moved", background: [] });

  assert.equal(mock.synthetic.length, 1);
  assert.match(mock.synthetic[0].text, /session location lint/);

  const subpathParent = fixture(t);
  const subpathRoot = path.join(subpathParent, "packages", "app");

  mkdirSync(subpathRoot, { recursive: true });
  lintScript(subpathRoot, "node -e \"console.error('subpath lint'); process.exit(1)\"");

  const withSubpath = mockContext(t, setupRoot);

  withSubpath.addSession("subpath", {
    location: { directory: subpathParent },
    subpath: "packages/app",
  });
  await plugin.setup(withSubpath.ctx);
  await withSubpath.fire({ sessionID: "subpath", background: [] });

  assert.equal(withSubpath.synthetic.length, 1);
  assert.match(withSubpath.synthetic[0].text, /subpath lint/);
});

test("denied shell permissions skip commands before running them", async (t) => {
  const root = fixture(t);
  const marker = path.join(root, "ran");

  write(root, "lint.cjs", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran");`);
  lintScript(root, "node lint.cjs");
  write(root, ".shellcheckrc", "disable=SC2034\n");
  write(root, "check.sh", "#!/bin/sh\necho ok\n");

  const mock = mockContext(t, root, {
    permission: async (input) => {
      if (input.resources[0] === "shellcheck check.sh") throw new Error("permission denied");
    },
  });

  const warn = t.mock.method(console, "warn", () => {});

  mock.addSession("session");
  await plugin.setup(mock.ctx);
  await mock.fire({ sessionID: "session", background: [] });

  assert.equal(existsSync(marker), true);
  assert.deepEqual(
    mock.permissions.map((input) => input.resources[0]),
    ["bun run lint", "shellcheck check.sh"],
  );
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /shellcheck skipped: permission denied/);

  const denied = fixture(t);
  const deniedMarker = path.join(denied, "ran");

  write(
    denied,
    "lint.cjs",
    `require("node:fs").writeFileSync(${JSON.stringify(deniedMarker)}, "ran");`,
  );
  lintScript(denied, "node lint.cjs");

  const blocked = mockContext(t, denied, {
    permission: async () => {
      throw new Error("blocked");
    },
  });

  blocked.addSession("session");
  await plugin.setup(blocked.ctx);
  await blocked.fire({ sessionID: "session", background: [] });

  assert.equal(existsSync(deniedMarker), false);
  assert.deepEqual(blocked.synthetic, []);
});

test("disposal cancels an in-flight lint without injecting a message", async (t) => {
  const root = fixture(t);
  const marker = path.join(root, "started");

  write(
    root,
    "lint.cjs",
    `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "started"); setTimeout(() => {}, 5000);`,
  );
  lintScript(root, "node lint.cjs");

  const mock = mockContext(t, root);
  const warn = t.mock.method(console, "warn", () => {});

  mock.addSession("session");
  const dispose = await plugin.setup(mock.ctx);
  const pending = mock.fire({ sessionID: "session", background: [] });

  assert.equal(await waitForFile(marker), true);
  const started = Date.now();

  await dispose();
  await pending;

  assert.ok(Date.now() - started < 2000);
  assert.deepEqual(mock.synthetic, []);
  assert.equal(mock.storage.size, 0);
  assert.equal(warn.mock.callCount(), 0);
});

test("missing linter executables warn without injecting a repair message", async (t) => {
  const root = fixture(t);
  const emptyBin = fixture(t);
  const originalPath = process.env.PATH;

  write(root, ".oxlintrc.json", "{}");

  const mock = mockContext(t, root);
  const warn = t.mock.method(console, "warn", () => {});

  mock.addSession("session");
  process.env.PATH = emptyBin;

  try {
    await plugin.setup(mock.ctx);
    await mock.fire({ sessionID: "session", background: [] });
  } finally {
    process.env.PATH = originalPath;
  }

  assert.deepEqual(mock.synthetic, []);
  assert.equal(mock.storage.size, 0);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /oxlint command not found.*skipped/);
});

test("the plugin can be disabled by option or environment variable", async (t) => {
  const root = fixture(t);

  lintScript(root, 'node -e "process.exit(1)"');

  const disabled = mockContext(t, root, { options: { enabled: false } });

  disabled.addSession("session");
  assert.equal(await plugin.setup(disabled.ctx), undefined);
  assert.equal(disabled.hasHook(), false);

  const env = mockContext(t, root);
  const previous = process.env.SCARYPILOT_LINT_DISABLE;

  env.addSession("session");
  process.env.SCARYPILOT_LINT_DISABLE = "1";

  try {
    assert.equal(await plugin.setup(env.ctx), undefined);
  } finally {
    if (previous === undefined) delete process.env.SCARYPILOT_LINT_DISABLE;
    else process.env.SCARYPILOT_LINT_DISABLE = previous;
  }

  assert.equal(env.hasHook(), false);
});
