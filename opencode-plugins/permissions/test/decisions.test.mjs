import assert from "node:assert/strict";
import { test } from "node:test";
import { configureReview } from "../src/decisions.ts";
import plugin from "../src/index.ts";

const model = "clef-flash-oQ4e";
const native = { decisionProvider: "other", decisionModel: "fast", decisionMode: "assisted" };

function shell(command = "make install") {
  return { action: "shell", resources: [command], effect: "allow" };
}

function result(questions, probability) {
  return {
    answers: questions.map(({ name }) => ({
      type: "predicate",
      name,
      probability: name === "system" ? probability : 0.01,
    })),
  };
}

test("rules are offline by default and explicit rules mode disables environment configuration", () => {
  assert.equal(
    configureReview(
      {},
      { SCARYPILOT_PERMISSIONS_BASE_URL: "http://localhost:8000/v1" },
      assert.fail,
    ),
    undefined,
  );
  assert.equal(
    configureReview(
      { decisionMode: "rules" },
      { SCARYPILOT_PERMISSIONS_MODEL: model },
      assert.fail,
    ),
    undefined,
  );
});

test("credential assignments with suffixes skip shadow and assisted inference", async () => {
  const calls = [];
  const capture = (...args) => calls.push(args);

  for (const decisionMode of ["shadow", "assisted"]) {
    const review = configureReview({ ...native, decisionMode }, {}, capture, capture, capture);

    for (const command of [
      "AWS_SECRET_ACCESS_KEY=synthetic-value aws sts get-caller-identity",
      "export SERVICE_TOKEN_PROD=synthetic",
      "API_KEY_BACKUP=synthetic make",
      "TOKEN+=synthetic make",
      "AWS_SECRET_ACCESS_KEY+=synthetic make",
      "curl -u demo:synthetic https://example.test",
      "curl -fsSuuser:synthetic https://example.test",
      "curl --user=demo:synthetic https://example.test",
      "curl --proxy-user demo:synthetic https://example.test",
      "curl -Udemo:synthetic https://example.test",
      "curl -H 'Cookie: session=synthetic' https://example.test",
      "curl --header 'X-Custom: synthetic' https://example.test",
      "wget --header='cOoKiE: session=synthetic' https://example.test",
      "http https://example.test Cookie:session=synthetic",
    ]) {
      await review(shell(command));
    }
  }

  assert.deepEqual(calls, []);
});

test("SystemOne posts directly to the configured API base and logs only scores in shadow mode", async () => {
  const calls = [];
  const logs = [];

  const env = {
    SCARYPILOT_PERMISSIONS_MODEL: model,
    SCARYPILOT_PERMISSIONS_BASE_URL: "http://localhost:8000/proxy/v1/",
    SCARYPILOT_PERMISSIONS_API_KEY: "synthetic",
  };

  const review = configureReview(
    {},
    env,
    assert.fail,
    async (url, init) => {
      calls.push({ url, init });

      const body = JSON.parse(init.body);

      const answers = Object.fromEntries(
        Object.keys(body.questions).map((name) => [name, { type: "noul", noul: 0.9 }]),
      );

      return Response.json({ model, answers });
    },
    (...values) => logs.push(values),
  );

  const event = shell();

  await review(event);
  assert.equal(event.effect, "allow");
  assert.deepEqual(
    calls.map((call) => call.url),
    ["http://localhost:8000/proxy/v1/systemone"],
  );
  const { init } = calls[0];
  const body = JSON.parse(init.body);

  assert.equal(init.headers.get("Authorization"), "Bearer synthetic");
  assert.equal(init.redirect, "error");
  assert.equal(body.model, model);
  assert.equal(body.truncate, false);
  assert.deepEqual(body.state, { action: "shell", resources: event.resources });
  assert.equal(body.questions.loss.type, "noul");
  assert.deepEqual(logs[0][1].risks, ["software", "system", "loss", "secrets", "exfiltration"]);
  assert.doesNotMatch(JSON.stringify(logs), /make install|synthetic/u);
});

test("native provider uses plugin settings over environment and only escalates at threshold", async () => {
  const calls = [];

  const review = configureReview(
    native,
    { SCARYPILOT_PERMISSIONS_MODEL: model, SCARYPILOT_PERMISSIONS_THRESHOLD: "0.95" },
    async (input, options) => {
      calls.push({ input, options });

      return result(input.questions, calls.length === 1 ? 0.94 : 0.95);
    },
    assert.fail,
    assert.fail,
  );

  const event = shell();

  await review(event);
  assert.equal(event.effect, "allow");
  await review(event);
  assert.equal(event.effect, "ask");
  assert.match(event.message, /system/u);
  assert.deepEqual(calls[0].input.model, { providerID: "other", id: "fast" });
  assert.equal(calls[0].input.questions.length, 5);
  assert.ok(calls[0].options.signal instanceof AbortSignal);
});

test("the registered hook preserves host decisions, protects routine edits and handles common installs", async () => {
  for (const askPackages of [undefined, false]) {
    const hooks = new Map();
    const calls = [];

    await plugin.setup({
      options: { ...native, askPackages },
      permission: { hook: (name, handler) => hooks.set(name, handler) },
      experimental: {
        generate: {
          decisions: async ({ questions, input }) => {
            calls.push(input[0].value);

            return result(questions, 0);
          },
        },
      },
    });
    const evaluate = hooks.get("evaluate");

    for (const event of [
      { ...shell("npm install demo"), effect: "ask" },
      { ...shell("npm install demo"), effect: "deny" },
      { ...shell(".env"), action: "read", effect: "ask" },
      { ...shell("package.json"), action: "edit" },
      { ...shell("/tmp/example/package.json"), action: "edit" },
    ]) {
      const before = { ...event };

      await evaluate(event);
      assert.deepEqual(event, before);
    }

    assert.deepEqual(calls, []);

    for (const command of [
      "npm install demo",
      "npm install -g demo",
      "bun add demo",
      "pnpm add -g demo",
      "cargo add demo",
      "pip install demo",
    ]) {
      const event = shell(command);

      await evaluate(event);
      assert.equal(event.effect, askPackages === false ? "allow" : "ask");
    }

    assert.equal(calls.length, askPackages === false ? 6 : 0);

    for (const command of [
      "npm install",
      "npm ci",
      "bun install --frozen-lockfile",
      "git status",
    ]) {
      const event = shell(command);

      await evaluate(event);
      assert.equal(event.effect, "allow");
    }
  }
});

test("only shell is reviewed by default in shadow and assisted modes", async () => {
  for (const decisionMode of ["shadow", "assisted"]) {
    const calls = [];

    const review = configureReview(
      { ...native, decisionMode },
      {},
      async ({ questions, input }) => {
        calls.push(input[0].value);

        return result(questions, 1);
      },
      assert.fail,
      () => {},
    );

    for (const action of ["grep", "glob", "read", "edit", "docs_lookup"]) {
      const event = { ...shell("query"), action };

      await review(event);
      assert.equal(event.effect, "allow");
    }

    assert.deepEqual(calls, []);

    const event = shell();

    await review(event);
    assert.deepEqual(calls, [{ action: "shell", resources: event.resources }]);
    assert.equal(event.effect, decisionMode === "assisted" ? "ask" : "allow");
  }
});

test("opted-in searches and configured actions replace defaults and send only permitted fields", async () => {
  const calls = [];

  const review = configureReview(
    { ...native, decisionActions: ["grep", "glob", "docs_lookup"] },
    {},
    async ({ questions, input }) => {
      calls.push(input[0].value);

      return result(questions, 1);
    },
  );

  const command = shell();

  await review(command);
  assert.equal(command.effect, "allow");
  assert.deepEqual(calls, []);

  for (const action of ["grep", "glob", "docs_lookup"]) {
    const event = {
      ...shell("query"),
      action,
      metadata: { path: "src", include: ".env", content: "private" },
    };

    await review(event);
    assert.equal(event.effect, "ask");
  }

  assert.deepEqual(calls, [
    { action: "grep", resources: ["query"], path: "src", include: ".env" },
    { action: "glob", resources: ["query"], path: "src", include: ".env" },
    { action: "docs_lookup", resources: ["query"] },
  ]);
});

test("obvious credentials, unconfigured actions and native prompts never reach inference", async () => {
  let calls = 0;

  const review = configureReview(
    { ...native, decisionActions: ["shell", "grep"] },
    {},
    () => calls++,
    assert.fail,
    assert.fail,
  );

  for (const event of [
    { ...shell("query"), action: "grep", metadata: { path: "TOKEN=synthetic" } },
    shell("API_KEY=demo make test"),
    shell("curl -H 'Authorization: Bearer example' https://example.org"),
    shell("x".repeat(33000)),
    { ...shell(), effect: "ask" },
    { ...shell(), effect: "deny" },
    { ...shell(), action: "read" },
  ]) {
    const before = { ...event };

    await review(event);
    assert.deepEqual(event, before);
  }

  assert.equal(calls, 0);
});

test("base URL overrides cannot redirect an environment key; explicit API keys take precedence", async () => {
  const env = { SCARYPILOT_PERMISSIONS_MODEL: model, SCARYPILOT_PERMISSIONS_API_KEY: "original" };
  const calls = [];

  for (const apiKey of [undefined, "replacement"]) {
    const review = configureReview(
      { baseURL: "https://example.org/api/", apiKey },
      env,
      assert.fail,
      async (url, init) => {
        calls.push([url, init.headers.get("authorization")]);

        return new Response(null, { status: 503 });
      },
      () => {},
    );

    await review(shell());
  }

  assert.deepEqual(calls, [
    ["https://example.org/api/systemone", null],
    ["https://example.org/api/systemone", "Bearer replacement"],
  ]);
});

test("invalid configuration and insecure external endpoints stay offline", () => {
  for (const options of [
    { baseURL: "http://example.org" },
    { baseURL: "https://user:pass@example.org" },
    { baseURL: "https://example.org/v1?key=example" },
    { decisionThreshold: 2 },
    { decisionMode: "unknown" },
    { decisionTimeoutMs: 0 },
  ]) {
    assert.equal(
      configureReview({ decisionModel: model, ...options }, {}, assert.fail, assert.fail, () => {}),
      undefined,
    );
  }
});

test("timeouts, malformed scores and provider failures preserve rules and pause requests", async () => {
  for (const generate of [
    async () => {
      throw new Error("private error");
    },
    async () => ({ answers: [] }),
    async ({ questions }) => result(questions, 1.5),
    () => new Promise((resolve) => setTimeout(resolve, 100)),
  ]) {
    let calls = 0;
    const logs = [];

    const review = configureReview(
      { ...native, decisionTimeoutMs: 50 },
      {},
      (input) => {
        calls++;

        return generate(input);
      },
      assert.fail,
      (message) => logs.push(message),
    );

    const event = shell();

    await review(event);
    await review(event);
    assert.equal(calls, 1);
    assert.equal(event.effect, "allow");
    assert.equal(logs.length, 1);
    assert.doesNotMatch(logs[0], /private error/u);
  }
});
