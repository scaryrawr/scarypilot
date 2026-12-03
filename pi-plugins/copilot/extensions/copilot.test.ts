/**
 * Coverage for the provider's authentication lifecycle wiring.
 *
 * The extension's `pi` parameter is narrowed to what it actually consumes, so
 * the stub below implements that interface directly; network access is stubbed
 * at the global `fetch` seam and all file access runs against a real
 * temporary agent directory instead of module mocks.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { OAuthCredential, RefreshModelsContext } from "@earendil-works/pi-ai";
import type { ProviderConfig, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import { beforeEach, expect, it, vi } from "vitest";

import type { CopilotExtensionApi, CopilotSessionContext } from "./copilot.js";

// Set before the extension modules compute their on-disk paths.
process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "pi-copilot-entry-"));

const { default: copilotExtension } = await import("./copilot.js");

const { copilotDiscovery, saveCachedModels } = await import("./copilot/cache.js");
const { AUTH_FILE, MODELS_CACHE } = await import("./copilot/constants.js");

const refreshedCredentials = {
  type: "oauth",
  refresh: "github-token",
  access: "new-copilot-token",
  expires: Date.now() + 60_000,
} satisfies OAuthCredential;

interface PiStub {
  readonly registrations: ProviderConfig[];
  readonly pi: CopilotExtensionApi;
  readonly sessionStartHandler: (ctx: CopilotSessionContext) => Promise<void>;
}

function createPiStub(): PiStub {
  const registrations: ProviderConfig[] = [];

  const sessionStartHandlers: Array<
    (event: SessionStartEvent, ctx: CopilotSessionContext) => Promise<void>
  > = [];

  const pi: CopilotExtensionApi = {
    on(_event, handler) {
      sessionStartHandlers.push(handler);

      return () => {};
    },
    registerProvider(_name, config) {
      registrations.push(config);
    },
  };

  const sessionStartHandler = async (ctx: CopilotSessionContext): Promise<void> => {
    const handler = sessionStartHandlers[0];

    if (handler === undefined) throw new Error("no session_start handler registered");

    await handler({ type: "session_start", reason: "startup" }, ctx);
  };

  return { registrations, pi, sessionStartHandler };
}

beforeEach(() => {
  vi.unstubAllGlobals();
  // Each test starts from an empty on-disk cache.
  rmSync(MODELS_CACHE, { force: true });
  rmSync(AUTH_FILE, { force: true });
});

it("refreshes models through pi's provider refresh lifecycle", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] })));
  vi.stubGlobal("fetch", fetchMock);

  const { registrations, pi } = createPiStub();
  const signal = new AbortController().signal;

  await copilotExtension(pi);

  await registrations[0]?.refreshModels?.({
    credential: refreshedCredentials,
    publish: async () => true,
    allowNetwork: true,
    force: true,
    signal,
  } satisfies RefreshModelsContext);

  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.individual.githubcopilot.com/models",
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer new-copilot-token" }),
    }),
  );
});

it("discovers models with the API key resolved by pi's auth storage", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(
      new Response(
        JSON.stringify({ data: [{ id: "discovered-model", model_picker_enabled: true }] }),
      ),
    );

  vi.stubGlobal("fetch", fetchMock);

  const { pi, registrations, sessionStartHandler } = createPiStub();

  await copilotExtension(pi);

  const ctx: CopilotSessionContext = {
    modelRegistry: { getApiKeyForProvider: async () => "refreshed-copilot-token" },
    signal: undefined,
  };

  await sessionStartHandler(ctx);

  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.individual.githubcopilot.com/models",
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer refreshed-copilot-token" }),
    }),
  );
  expect(registrations).toHaveLength(2);
  expect(registrations[1]?.models?.map((model) => model.id)).toEqual(["discovered-model"]);
});

async function seedWarmCache(): Promise<void> {
  const { access, refresh } = refreshedCredentials;
  writeFileSync(AUTH_FILE, JSON.stringify({ "github-copilot": refreshedCredentials }));
  await saveCachedModels(copilotDiscovery(access, undefined, refresh).cacheKey, {
    data: [{ id: "cached-model", model_picker_enabled: true }],
  });
}

it("serves a warm cache for the stored login before pi starts a session", async () => {
  await seedWarmCache();

  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);

  const { pi, registrations } = createPiStub();
  await copilotExtension(pi);

  expect(fetchMock).not.toHaveBeenCalled();
  expect(registrations[0]?.models?.map((model) => model.id)).toEqual(["cached-model"]);
});

it("ignores a warm cache at startup when the stored login has changed", async () => {
  await seedWarmCache();
  writeFileSync(
    AUTH_FILE,
    JSON.stringify({
      "github-copilot": { ...refreshedCredentials, refresh: "another-login" },
    }),
  );
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);

  const { pi, registrations } = createPiStub();
  await copilotExtension(pi);

  expect(fetchMock).not.toHaveBeenCalled();
  expect(registrations[0]?.models?.length).toBeGreaterThan(0);
  expect(registrations[0]?.models?.map((model) => model.id)).not.toContain("cached-model");
});

it.each([
  { ...refreshedCredentials, refresh: "another-login" },
  { ...refreshedCredentials, enterpriseUrl: "https://example.com" },
  undefined,
])(
  "drops previously published models on an offline scope change or logout (%#)",
  async (credential) => {
    await seedWarmCache();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { pi, registrations } = createPiStub();
    await copilotExtension(pi);
    expect(registrations[0]?.models?.map((model) => model.id)).toEqual(["cached-model"]);

    const context: RefreshModelsContext = {
      publish: async () => true,
      allowNetwork: false,
      force: false,
      signal: new AbortController().signal,
    };

    if (credential) context.credential = credential;

    const models = await registrations[0]?.refreshModels?.(context);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(models?.length).toBeGreaterThan(0);
    expect(models?.map((model) => model.id)).not.toContain("cached-model");
  },
);

it("does not borrow a stored Enterprise identity for a different resolved API key", async () => {
  writeFileSync(
    AUTH_FILE,
    JSON.stringify({
      "github-copilot": { ...refreshedCredentials, enterpriseUrl: "https://example.com" },
    }),
  );

  const fetchMock = vi.fn().mockResolvedValue(new Response("nope", { status: 500 }));
  vi.stubGlobal("fetch", fetchMock);

  const { pi, sessionStartHandler } = createPiStub();
  await copilotExtension(pi);
  await sessionStartHandler({
    modelRegistry: { getApiKeyForProvider: async () => "override-token" },
    signal: undefined,
  });

  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    "https://api.individual.githubcopilot.com/models",
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer override-token" }),
    }),
  );
});

it("never publishes an empty model list to pi", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] }))));

  const { registrations, pi } = createPiStub();

  await copilotExtension(pi);

  // No OAuth credential: the hook must fall back to the curated projection.
  const models = await registrations[0]?.refreshModels?.({
    publish: async () => true,
    allowNetwork: true,
    force: true,
    signal: new AbortController().signal,
  } satisfies RefreshModelsContext);

  expect(models).toBeDefined();
  expect(models?.length).toBeGreaterThan(0);
});

it("does not re-register the provider from inside refreshModels", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [{ id: "fresh", model_picker_enabled: true }] })),
      ),
  );

  const { registrations, pi } = createPiStub();

  await copilotExtension(pi);

  const registrationsBefore = registrations.length;

  await registrations[0]?.refreshModels?.({
    credential: refreshedCredentials,
    publish: async () => true,
    allowNetwork: true,
    force: true,
    signal: new AbortController().signal,
  } satisfies RefreshModelsContext);

  // Re-registering mid-refresh bumps pi's publication generation and drops the
  // models pi is about to publish, so the hook must only return the list.
  expect(registrations).toHaveLength(registrationsBefore);
  expect(registrations[0]?.models?.map((model) => model.id)).toContain("fresh");
});
