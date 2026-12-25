// Opt-in host integration test: node --test test/live.mjs
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { json } from "node:stream/consumers";
import { test } from "node:test";
import { promisify } from "node:util";

// Issue fixed calls through the real OpenCode tool dispatcher. The loopback
// endpoint only supplies model responses; it never evaluates permissions.
async function fixture(t, tool, input) {
  let issued = false;
  const results = [];

  const server = createServer(async (request, response) => {
    const body = await json(request);
    const last = body.messages.at(-1);

    if (last?.role === "tool") results.push(last.content);

    const invoke = !issued && body.tools?.some((item) => item.function.name === tool);

    const call = {
      index: 0,
      id: "call_1",
      type: "function",
      function: { name: tool, arguments: JSON.stringify(input) },
    };

    const delta = invoke
      ? { role: "assistant", tool_calls: [call] }
      : { role: "assistant", content: "done" };

    if (invoke) issued = true;

    response.writeHead(200, { "Content-Type": "text/event-stream" });

    for (const choice of [
      { index: 0, delta, finish_reason: null },
      { index: 0, delta: {}, finish_reason: invoke ? "tool_calls" : "stop" },
    ]) {
      const chunk = {
        id: "chatcmpl-test",
        model: "probe",
        object: "chat.completion.chunk",
        created: 1234567890,
        choices: [choice],
      };

      response.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }

    response.end("data: [DONE]\n\n");
  });

  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");

  return { baseURL: `http://127.0.0.1:${server.address().port}/v1`, results };
}

for (const machines of [false, true]) {
  for (const tool of ["grep", "shell"]) {
    test(`OpenCode ${tool} with Machines ${machines ? "on" : "off"}`, async (t) => {
      const root = await mkdtemp(path.join(await realpath(tmpdir()), "permissions-live-"));

      t.after(() => rm(root, { recursive: true, force: true }));
      await mkdir(path.join(root, "fixture"));

      const file = path.join(root, "fixture/.env");

      const input =
        tool === "grep"
          ? { pattern: "SYNTHETIC", path: "fixture", include: ".en[v]" }
          : { command: "cat fixture/.en[v]", description: "Check synthetic fixture" };

      const { baseURL, results } = await fixture(t, tool, input);

      const config = {
        plugins: [
          { package: path.resolve(import.meta.dirname, ".."), options: { decisionMode: "rules" } },
        ],
        permission: { shell: "allow", read: { "*": "allow", [file]: "deny" } },
        provider: {
          fixture: {
            npm: "@ai-sdk/openai-compatible",
            name: "fixture",
            options: { baseURL, apiKey: "fixture" },
            models: { probe: { name: "probe", tool_call: true } },
          },
        },
      };

      await writeFile(file, "SYNTHETIC_TEST_ONLY\n");
      await writeFile(path.join(root, "opencode.json"), JSON.stringify(config));

      const { stdout, stderr } = await promisify(execFile)(
        "opencode",
        ["run", "--standalone", "--format", "json", "--model", "fixture/probe", "test"],
        {
          cwd: root,
          timeout: 30000,
          env: {
            HOME: root,
            PATH: process.env.PATH,
            XDG_CONFIG_HOME: path.join(root, "config"),
            XDG_DATA_HOME: path.join(root, "data"),
            XDG_CACHE_HOME: path.join(root, "cache"),
            XDG_STATE_HOME: path.join(root, "state"),
            OPENCODE_FLAGS: machines ? "machines" : undefined,
          },
        },
      );

      assert.equal(results.length, 1, stderr + stdout);
      assert.doesNotMatch(results[0], /SYNTHETIC_TEST_ONLY/u);

      if (tool === "shell") assert.match(results[0], /cannot ask the user|permission rejected/iu);
      else if (machines) assert.match(results[0], /Cannot verify dotenv grep paths/u);
      else assert.match(results[0], /Permission denied: read/u);
    });
  }
}
