/**
 * On-disk cache for Copilot's `/models` response so cold starts stay snappy.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { Value } from "typebox/value";

import { getGitHubCopilotBaseUrl } from "./compat.js";
import { CACHE_EXPIRY_MS, MODELS_CACHE } from "./constants.js";
import { ModelsCached, type CachedModels, type ModelResponse } from "./types.js";

export interface CopilotDiscovery {
  accessToken: string;
  baseUrl: string;
  cacheKey: string;
}

/** Scope discovery to an endpoint and OAuth login, even across access-token refreshes. */
export function copilotDiscovery(
  accessToken: string,
  enterpriseDomain?: string,
  refreshToken?: string,
): CopilotDiscovery {
  const baseUrl = getGitHubCopilotBaseUrl(accessToken, enterpriseDomain);

  const cacheKey = createHash("sha256")
    .update(
      JSON.stringify([
        baseUrl,
        enterpriseDomain ?? null,
        refreshToken ? "oauth" : "access",
        refreshToken || accessToken,
      ]),
    )
    .digest("hex");

  return { accessToken, baseUrl, cacheKey };
}

/**
 * Load the cached `/models` payload if it belongs to this login and is still fresh.
 * Returns `undefined` on a miss, expiry, or any I/O error.
 */
export async function loadCachedModels(cacheKey: string): Promise<CachedModels | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(MODELS_CACHE, "utf-8"));

    if (!Value.Check(ModelsCached, parsed) || parsed.cacheKey !== cacheKey) return undefined;

    const age = Date.now() - new Date(parsed.cachedAt).getTime();

    return age < CACHE_EXPIRY_MS ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Persist the latest `/models` payload to disk. Failures are swallowed. */
export async function saveCachedModels(cacheKey: string, content: ModelResponse): Promise<void> {
  try {
    const entry: CachedModels = { cacheKey, content, cachedAt: new Date().toISOString() };
    await mkdir(dirname(MODELS_CACHE), { recursive: true });
    await writeFile(MODELS_CACHE, JSON.stringify(entry, null, 2));
  } catch {
    // Best-effort cache; failures don't affect correctness.
  }
}
