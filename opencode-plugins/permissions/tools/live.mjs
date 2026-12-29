// Opt-in host integration test: node --test tools/live.mjs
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
  const operations = [];

  const server = createServer(async (request, response) => {
    const body = await json(request);

    if (request.url === "/v1/systemone" || request.url === "/native/systemone") {
      operations.push({ endpoint: request.url, state: body.state });

      const answers = Object.fromEntries(
        Object.keys(body.questions).map((name) => [
          name,
          { type: "noul", noul: name === "secrets" ? 0.99 : 0 },
        ]),
      );

      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ model: body.model, answers }));

      return;
    }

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

  return { baseURL: `http://127.0.0.1:${server.address().port}/v1`, results, operations };
}

for (const machines of [false, true]) {
  for (const tool of ["grep", "shell"]) {
    const native = tool === "shell";

    test(`OpenCode ${tool} via ${native ? "native" : "direct"} with Machines ${machines ? "on" : "off"}`, async (t) => {
      const root = await mkdtemp(path.join(await realpath(tmpdir()), "permissions-live-"));

      t.after(() => rm(root, { recursive: true, force: true }));
      await mkdir(path.join(root, "fixture"));

      const file = path.join(root, "fixture/.env");

      const input =
        tool === "grep"
          ? { pattern: "SYNTHETIC", path: "fixture", include: ".en[v]" }
          : { command: "cat fixture/.en[v]", description: "Check synthetic fixture" };

      const { baseURL, results, operations } = await fixture(t, tool, input);

      const config = {
        plugins: [
          {
            package: path.resolve(import.meta.dirname, ".."),
            options: {
              decisionMode: "assisted",
              decisionModel: "test-model",
              decisionProvider: native ? "local" : "systemone",
              decisionActions: native ? undefined : ["grep"],
              baseURL,
            },
          },
        ],
        permission: { shell: "allow", grep: "allow" },
        providers: {
          local: {
            name: "Local fixture",
            package: "@opencode/ai/providers/openai-compatible",
            settings: { baseURL: new URL("/native", baseURL).href, apiKey: "fixture" },
            models: {
              "test-model": {
                name: "test-model",
                type: "decision",
                package: "@opencode/ai/providers/openai-compatible/decisions",
                capabilities: { input: ["text"], output: ["text"], tools: false },
              },
            },
          },
        },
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

      assert.match(results[0], /cannot ask the user|permission rejected/iu);
      assert.equal(operations.length, 1);
      assert.equal(operations[0].endpoint, native ? "/native/systemone" : "/v1/systemone");
      assert.equal(operations[0].state.action, tool);

      if (tool === "grep") assert.equal(operations[0].state.include, ".en[v]");
    });
  }
}
