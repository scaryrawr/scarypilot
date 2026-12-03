/**
 * Mutable lifecycle around account-scoped Copilot discovery and the derived
 * provider configuration. Failed refreshes can retain data for the same login
 * but never for a different login or endpoint.
 */

import type { ProviderConfig } from "@earendil-works/pi-coding-agent";

import { fetchCopilotModels } from "./api.js";
import { type CopilotDiscovery, loadCachedModels } from "./cache.js";
import { loadBuiltinCopilotModels, loadCuratedCopilotModels } from "./catalog.js";
import { INDIVIDUAL_BASE_URL } from "./constants.js";
import { toProviderModelConfigs } from "./mapping.js";
import type { ModelResponse } from "./types.js";

export function createCopilotState(providerConfig: ProviderConfig) {
  let generation = 0;
  let activeKey: string | undefined;
  let payload: ModelResponse | undefined;

  /** With no refresh options, restore only from disk. Returns whether to republish. */
  async function update(
    discovery?: CopilotDiscovery,
    refresh?: { force?: boolean; signal?: AbortSignal },
  ): Promise<boolean> {
    const request = ++generation;
    const cacheKey = discovery?.cacheKey;
    let next: ModelResponse | undefined;

    if (discovery) {
      next = refresh
        ? await fetchCopilotModels(discovery, refresh)
        : (await loadCachedModels(discovery.cacheKey))?.content;
    }

    const sameLogin = cacheKey === activeKey;
    const nextPayload = next ?? (sameLogin ? payload : undefined);
    const builtins = loadBuiltinCopilotModels();
    // Pi's persisted catalog is not account-scoped. It supplies metadata for
    // discovered IDs but must not be used as evidence of account availability.
    const curated = nextPayload ? await loadCuratedCopilotModels(builtins) : builtins;

    if (request !== generation) return false;

    activeKey = cacheKey;
    payload = nextPayload;
    const baseUrl = discovery?.baseUrl ?? INDIVIDUAL_BASE_URL;
    providerConfig.baseUrl = baseUrl;
    providerConfig.models = toProviderModelConfigs(payload, baseUrl, curated, builtins);

    return next !== undefined || !sameLogin;
  }

  return { update };
}
