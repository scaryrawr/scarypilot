/**
 * Coverage for resilient updates to the mutable Copilot model state.
 *
 * Network access is stubbed at the global `fetch` seam and the catalog/cache
 * run against a real temporary agent directory instead of module mocks.
 */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ProviderConfig } from "@earendil-works/pi-coding-agent";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ModelResponse } from "./types.js";

// Set before the extension modules compute their on-disk paths.
process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "pi-copilot-state-"));

const { createCopilotState } = await import("./state.js");

const { copilotDiscovery, saveCachedModels } = await import("./cache.js");
const discovery = copilotDiscovery("copilot-token", undefined, "github-token");

const initialPayload = {
  data: [{ id: "initial", model_picker_enabled: true }],
} satisfies ModelResponse;

const refreshedPayload = {
  data: [{ id: "refreshed", model_picker_enabled: true }],
} satisfies ModelResponse;

describe("createCopilotState", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    await saveCachedModels(discovery.cacheKey, initialPayload);
  });

  it("keeps the last usable payload when refreshing the model list fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("nope", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    const providerConfig: ProviderConfig = {};
    const state = createCopilotState(providerConfig);
    await state.update(discovery);

    await expect(state.update(discovery, { force: true })).resolves.toBe(false);

    expect(providerConfig.models?.map((model) => model.id)).toEqual(["initial"]);
  });

  it("reprojects and reports a successful model refresh", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(refreshedPayload)));
    vi.stubGlobal("fetch", fetchMock);

    const providerConfig: ProviderConfig = {};
    const state = createCopilotState(providerConfig);
    await state.update(discovery);

    await expect(state.update(discovery, { force: true })).resolves.toBe(true);

    expect(providerConfig.models?.map((model) => model.id)).toEqual(["refreshed"]);
  });

  it("republishes the fallback if discovery fails after a login change", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 500 })));
    const providerConfig: ProviderConfig = {};
    const state = createCopilotState(providerConfig);
    await state.update(discovery);

    await expect(state.update(copilotDiscovery("new-token"), {})).resolves.toBe(true);
    expect(providerConfig.models?.length).toBeGreaterThan(0);
    expect(providerConfig.models?.map((model) => model.id)).not.toContain("initial");
  });
});
