/**
 * Coverage for validation and expiration of the model cache.
 *
 * Tests run against a real temporary agent directory; the cache module's
 * file paths derive from `PI_CODING_AGENT_DIR`, so no module mocks are needed.
 */

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Set before the extension modules compute their on-disk paths.
process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "pi-copilot-cache-"));

const { copilotDiscovery, loadCachedModels, saveCachedModels } = await import("./cache.js");

const { MODELS_CACHE } = await import("./constants.js");

const { cacheKey } = copilotDiscovery("access-token", undefined, "refresh-token");

describe("loadCachedModels", () => {
  it("rejects expired cache entries", async () => {
    writeFileSync(
      MODELS_CACHE,
      JSON.stringify({
        cacheKey,
        content: { data: [{ id: "cached-model" }] },
        cachedAt: "2000-01-01T00:00:00.000Z",
      }),
    );

    await expect(loadCachedModels(cacheKey)).resolves.toBeUndefined();
  });

  it("rejects cache entries with an invalid timestamp", async () => {
    writeFileSync(
      MODELS_CACHE,
      JSON.stringify({ cacheKey, content: { data: [] }, cachedAt: "not-a-date" }),
    );

    await expect(loadCachedModels(cacheKey)).resolves.toBeUndefined();
  });

  it("rejects malformed cache files", async () => {
    writeFileSync(MODELS_CACHE, "not json");

    await expect(loadCachedModels(cacheKey)).resolves.toBeUndefined();
  });

  it("ignores legacy entries without a scope", async () => {
    writeFileSync(
      MODELS_CACHE,
      JSON.stringify({
        content: { data: [{ id: "fresh-model" }] },
        cachedAt: new Date().toISOString(),
      }),
    );

    await expect(loadCachedModels(cacheKey)).resolves.toBeUndefined();
  });

  it("reuses a cache across access-token rotation, not across accounts or endpoints", async () => {
    const content = { data: [{ id: "fresh-model" }] };
    await saveCachedModels(cacheKey, content);

    const onDisk = readFileSync(MODELS_CACHE, "utf8");
    expect(onDisk).not.toContain("access-token");
    expect(onDisk).not.toContain("refresh-token");

    const rotated = copilotDiscovery("rotated", undefined, "refresh-token");
    const otherAccount = copilotDiscovery("rotated", undefined, "other-refresh-token");
    const enterprise = copilotDiscovery("rotated", "example.com", "refresh-token");
    await expect(loadCachedModels(rotated.cacheKey)).resolves.toMatchObject({ content });
    await expect(loadCachedModels(otherAccount.cacheKey)).resolves.toBeUndefined();
    await expect(loadCachedModels(enterprise.cacheKey)).resolves.toBeUndefined();
  });
});
