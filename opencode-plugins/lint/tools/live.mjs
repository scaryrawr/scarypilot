// Opt-in host integration test: node tools/live.mjs
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { json } from "node:stream/consumers";
import { test } from "node:test";
import { promisify } from "node:util";

const pluginPath = path.resolve(import.meta.dirname, "..");

async function modelServer(t) {
  const requests = [];

  const server = createServer(async (request, response) => {
    const body = await json(request);

    requests.push({ url: request.url, body });

    response.writeHead(200, { "Content-Type": "text/event-stream" });

    for (const choice of [
      {
        index: 0,
        delta: { role: "assistant", content: "done" },
        finish_reason: null,
      },
      { index: 0, delta: {}, finish_reason: "stop" },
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

  return { baseURL: `http://127.0.0.1:${server.address().port}/v1`, requests };
}

async function workspace(t, { lintScript, pathPrefix } = {}) {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), "lint-live-"));
  const project = path.join(root, "project");
  const configDirectory = path.join(root, "config", "opencode");
  const { baseURL, requests } = await modelServer(t);

  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(project, { recursive: true });
  await mkdir(configDirectory, { recursive: true });

  if (lintScript) {
    await writeFile(
      path.join(project, "package.json"),
      JSON.stringify({ scripts: { lint: lintScript } }),
    );
  }

  const config = {
    plugins: [pluginPath],
    permission: { shell: "allow" },
    provider: {
      fixture: {
        npm: "@ai-sdk/openai-compatible",
        name: "fixture",
        options: { baseURL, apiKey: "fixture" },
        models: { probe: { name: "probe", tool_call: true } },
      },
    },
  };

  await writeFile(path.join(configDirectory, "opencode.jsonc"), JSON.stringify(config));

  async function run() {
    return promisify(execFile)(
      "opencode",
      ["run", "--standalone", "--format", "json", "--model", "fixture/probe", "test"],
      {
        cwd: project,
        timeout: 30000,
        env: {
          HOME: root,
          PATH: pathPrefix ? `${pathPrefix}${path.delimiter}${process.env.PATH}` : process.env.PATH,
          XDG_CONFIG_HOME: path.join(root, "config"),
          XDG_DATA_HOME: path.join(root, "data"),
          XDG_CACHE_HOME: path.join(root, "cache"),
          XDG_STATE_HOME: path.join(root, "state"),
        },
      },
    );
  }

  return { project, requests, run };
}

test("a global config loads the plugin and repairs a failing lint through a synthetic turn", async (t) => {
  const root = await workspace(t, { lintScript: "node lint.cjs" });

  await writeFile(
    path.join(root.project, "lint.cjs"),
    [
      'const { existsSync, readFileSync, writeFileSync } = require("node:fs");',
      'const { join } = require("node:path");',
      'const file = join(__dirname, ".runs");',
      'const runs = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;',
      "writeFileSync(file, String(runs + 1));",
      "if (runs === 0) {",
      '  console.error("synthetic lint failure on first run");',
      "  process.exit(1);",
      "}",
      'console.log("lint clean");',
    ].join("\n"),
  );

  const { stdout, stderr } = await root.run();
  const requests = JSON.stringify(root.requests.map((request) => request.body));
  const runs = await readFile(path.join(root.project, ".runs"), "utf8");

  assert.equal(runs, "2", stderr + stdout);
  assert.match(requests, /Lint failed/);
  assert.match(requests, /synthetic lint failure on first run/);
  assert.ok(root.requests.length >= 2, stderr + stdout);
});

test("a Python project with ruff configured repairs through the real host", async (t) => {
  const bin = await mkdtemp(path.join(await realpath(tmpdir()), "lint-live-bin-"));

  t.after(() => rm(bin, { recursive: true, force: true }));

  const ruff = path.join(bin, "ruff");

  await writeFile(
    ruff,
    [
      "#!/bin/sh",
      "if [ ! -f .ruff-runs ]; then",
      "  echo 1 > .ruff-runs",
      '  echo "synthetic ruff failure on first run" >&2',
      "  exit 1",
      "fi",
      "echo 2 > .ruff-runs",
      "exit 0",
    ].join("\n"),
  );
  await chmod(ruff, 0o755);

  const root = await workspace(t, { pathPrefix: bin });

  await writeFile(path.join(root.project, "pyproject.toml"), "[tool.ruff]\n");
  await writeFile(path.join(root.project, "check.py"), "import os\n");

  const { stdout, stderr } = await root.run();
  const requests = JSON.stringify(root.requests.map((request) => request.body));
  const runs = (await readFile(path.join(root.project, ".ruff-runs"), "utf8")).trim();

  assert.equal(runs, "2", stderr + stdout);
  assert.match(requests, /Lint failed/);
  assert.match(requests, /synthetic ruff failure on first run/);
  assert.ok(root.requests.length >= 2, stderr + stdout);
});

test("a project with no detected linter runs normally without injecting lint feedback", async (t) => {
  const root = await workspace(t);

  const { stdout, stderr } = await root.run();
  const requests = JSON.stringify(root.requests.map((request) => request.body));

  assert.ok(root.requests.length >= 1, stderr + stdout);
  assert.doesNotMatch(requests, /Lint failed/);
  assert.doesNotMatch(stderr, /\[scarypilot-lint\]/);
});
