/**
 * Coverage for the curated Copilot catalog sources.
 *
 * The persisted overlay lives under the agent directory, which is redirected
 * to a real temporary directory; no module mocks are needed.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ProviderConfig } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";

// Set before the extension modules compute their on-disk paths.
process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "pi-copilot-catalog-"));

const { loadCuratedCopilotModels } = await import("./catalog.js");

const { MODELS_STORE } = await import("./constants.js");
const { createCopilotState } = await import("./state.js");

const storedChatFields = {
  api: "anthropic-messages",
  baseUrl: "https://api.individual.githubcopilot.com",
  reasoning: true,
  input: ["text"],
  cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 100_000,
  maxTokens: 10_000,
};

describe("loadCuratedCopilotModels", () => {
  it("overlays persisted catalog models on top of the built-in catalog", async () => {
    writeFileSync(
      MODELS_STORE,
      JSON.stringify({
        "github-copilot": {
          models: [
            { ...storedChatFields, id: "new-model", name: "New model" },
            { ...storedChatFields, id: "claude-sonnet-5", name: "Overridden" },
            "garbage",
          ],
        },
      }),
    );

    const models = await loadCuratedCopilotModels();
    const ids = models.map((model) => model.id);

    expect(ids).toContain("new-model");
    expect(models.find((model) => model.id === "claude-sonnet-5")?.name).toBe("Overridden");
    expect(models.every((model) => model.provider === "github-copilot")).toBe(true);
    expect(ids).not.toContain("garbage");

    // Without a scoped discovery payload, store-only models are not evidence
    // of what's available to the current account.
    const providerConfig: ProviderConfig = {};
    await createCopilotState(providerConfig).update();
    expect(providerConfig.models?.map((model) => model.id)).not.toContain("new-model");
    expect(providerConfig.models?.find((model) => model.id === "claude-sonnet-5")?.name).not.toBe(
      "Overridden",
    );
  });

  it("does not replace a built-in model with an incomplete persisted record", async () => {
    rmSync(MODELS_STORE, { force: true });
    const builtIns = await loadCuratedCopilotModels();
    expect(builtIns.some((model) => model.id === "claude-sonnet-5")).toBe(true);

    writeFileSync(
      MODELS_STORE,
      JSON.stringify({
        "github-copilot": {
          models: [
            { id: "claude-sonnet-5", name: "Incomplete", api: "anthropic-messages" },
            { ...storedChatFields, id: "invalid-input", name: "Invalid input", input: ["video"] },
            { ...storedChatFields, id: "invalid-limit", name: "Invalid limit", maxTokens: 0 },
          ],
        },
      }),
    );

    await expect(loadCuratedCopilotModels()).resolves.toEqual(builtIns);
  });

  it("returns the built-in catalog when the store is missing or malformed", async () => {
    rmSync(MODELS_STORE, { force: true });
    const builtIns = await loadCuratedCopilotModels();
    expect(builtIns.length).toBeGreaterThan(0);

    writeFileSync(MODELS_STORE, "not json");
    const sameAsBuiltIns = await loadCuratedCopilotModels();
    expect(sameAsBuiltIns.map((model) => model.id)).toEqual(builtIns.map((model) => model.id));
  });
});
