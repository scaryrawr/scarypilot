import assert from "node:assert/strict";
import { test } from "node:test";

import { setupLocalLlm } from "../src/index.ts";
import { discoverOmlx } from "../src/omlx.ts";
import { parseProviderOptions } from "../src/options.ts";

const catalog = {
  models: [
    { id: "chat", model_type: "llm", max_context_window: 8192, max_tokens: 2048 },
    { id: "vision", model_type: "vlm", max_context_window: 16384, max_tokens: 4096 },
    { id: "embed", model_type: "embedding", max_context_window: 8192, max_tokens: 2048 },
    { id: "bad-limits", model_type: "llm", max_context_window: 0, max_tokens: 2048 },
  ],
};

function catalogFetcher(calls, payload = catalog) {
  return async (url, init) => {
    calls.push({ url, init });

    return Response.json(payload);
  };
}

test("provider options are validated independently and default to enabled", () => {
  assert.deepEqual(parseProviderOptions({}, "omlx"), {});
  assert.deepEqual(
    parseProviderOptions(
      {
        providers: {
          omlx: {
            enabled: false,
            baseUrl: "https://models.example",
            apiKey: "secret",
            extra: true,
          },
        },
      },
      "omlx",
    ),
    { enabled: false, baseUrl: "https://models.example", apiKey: "secret" },
  );
  assert.deepEqual(
    parseProviderOptions({ providers: { omlx: { baseUrl: "", apiKey: "" } } }, "omlx"),
    {},
  );
  assert.deepEqual(
    parseProviderOptions({ providers: { omlx: { enabled: false, apiKey: "" } } }, "omlx"),
    { enabled: false },
  );
  assert.deepEqual(
    parseProviderOptions(
      { providers: { omlx: { baseUrl: "https://models.example", apiKey: "" } } },
      "omlx",
    ),
    { baseUrl: "https://models.example" },
  );
});

test("discovers OMLX chat and vision models with their server limits", async () => {
  const calls = [];

  const source = await discoverOmlx(
    { baseUrl: "https://models.example/", apiKey: "secret" },
    catalogFetcher(calls),
  );

  assert.equal(calls[0]?.url, "https://models.example/v1/models/status");
  assert.deepEqual(calls[0]?.init.headers, { Authorization: "Bearer secret" });
  assert.equal(source?.info.id, "omlx");
  assert.equal(source?.info.name, "OMLX");
  assert.equal(source?.info.package, "@opencode/ai/providers/openai-compatible");
  assert.deepEqual(source?.info.settings, {
    baseURL: "https://models.example/v1",
    apiKey: "secret",
  });
  assert.deepEqual(
    source?.models.map((model) => ({
      id: model.id,
      context: model.limit.context,
      output: model.limit.output,
      input: model.capabilities.input,
      tools: model.capabilities.tools,
    })),
    [
      { id: "chat", context: 8192, output: 2048, input: ["text"], tools: true },
      { id: "vision", context: 16384, output: 4096, input: ["text", "image"], tools: true },
    ],
  );
});

test("setup registers the discovered provider source", async () => {
  const calls = [];
  let added;

  const ctx = {
    options: { providers: { omlx: { baseUrl: "https://models.example", apiKey: "secret" } } },
    provider: {
      transform: async (callback) => {
        callback({ add: (source) => (added = source) });
      },
    },
  };

  await setupLocalLlm(ctx, catalogFetcher(calls));

  assert.equal(calls.length, 1);
  assert.equal(added?.info.id, "omlx");
  assert.equal(added?.models.length, 2);
});

test("disabled or unavailable OMLX does not register a provider", async () => {
  let fetched = false;
  let transformed = false;

  const fetcher = async () => {
    fetched = true;

    return Response.json(catalog);
  };

  const ctx = {
    options: { providers: { omlx: { enabled: false, apiKey: "" } } },
    provider: {
      transform: async () => {
        transformed = true;
      },
    },
  };

  await setupLocalLlm(ctx, fetcher);
  assert.equal(fetched, false);
  assert.equal(transformed, false);

  ctx.options = {};
  await setupLocalLlm(ctx, async () => new Response("unavailable", { status: 503 }));
  assert.equal(transformed, false);
});

test("malformed catalogs are skipped", async () => {
  const source = await discoverOmlx({}, async () => Response.json({ models: [{ id: 1 }] }));

  assert.equal(source, undefined);
});

test("discovery aborts stalled requests after five seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let aborted = false;

  const fetcher = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener(
        "abort",
        () => {
          aborted = true;
          reject(init.signal.reason);
        },
        { once: true },
      );
    });

  const pending = discoverOmlx({}, fetcher);
  t.mock.timers.tick(5000);

  assert.equal(await pending, undefined);
  assert.equal(aborted, true);
});
