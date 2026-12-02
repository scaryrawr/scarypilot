import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

test("the repair limit survives compaction and plugin reload, then resets for the next execution", async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "opencode-quality-"));

  t.after(() => rmSync(root, { force: true, recursive: true }));

  const plugins = path.join(root, ".opencode", "plugins");
  const plugin = pathToFileURL(path.join(plugins, "quality-stop.mjs"));

  mkdirSync(plugins, { recursive: true });
  mkdirSync(path.join(root, "tools"));
  copyFileSync(new URL("../.opencode/plugins/quality-stop.js", import.meta.url), plugin);
  writeFileSync(
    path.join(root, "tools", "repository-quality.mjs"),
    'console.log(JSON.stringify({ reason: "format failed" }));\n',
  );

  const attempts = [];
  const storage = new Map();
  const session = { time: { busy: 1 } };
  const event = { sessionID: "test-session" };
  const warn = t.mock.method(console, "warn", () => {});
  let onIdle;

  const ctx = {
    session: {
      hook(name, callback) {
        assert.equal(name, "experimental.idle");
        onIdle = callback;

        return { dispose() {} };
      },
      get: () => session,
      // The compacted context no longer contains the synthetic repair message.
      context: () => [],
      synthetic: (message) => attempts.push(message),
    },
    storage,
  };

  const first = await import(plugin.href);
  const dispose = await first.default.setup(ctx);

  await onIdle(event);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].text, "format failed");
  await dispose();

  plugin.searchParams.set("reload", "1");
  const reloaded = await import(plugin.href);
  const disposeReloaded = await reloaded.default.setup(ctx);

  t.after(disposeReloaded);
  await onIdle(event);
  assert.equal(attempts.length, 1);
  assert.match(warn.mock.calls[0].arguments[0], /still failing after a repair attempt/);

  session.time = { busy: 3, idle: 2 };
  await onIdle(event);
  assert.equal(attempts.length, 2);
});
