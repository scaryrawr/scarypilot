/**
 * GitHub Copilot provider extension for pi.
 *
 * Extends pi's built-in GitHub Copilot provider with account-specific model
 * discovery, refreshing through pi's provider lifecycle and the on-disk cache
 * at startup. The heavy lifting lives in `./copilot/*`; this file just composes
 * those modules into a `ProviderConfig` and registers it.
 */

import type { ProviderConfig, SessionStartEvent } from "@earendil-works/pi-coding-agent";

import { copilotDiscovery } from "./copilot/cache.js";
import { getEnterpriseDomain, loadStoredCopilotCredentials } from "./copilot/credentials.js";
import { createCopilotState } from "./copilot/state.js";

/** The subset of pi's extension context used by the `session_start` handler. */
export interface CopilotSessionContext {
  modelRegistry: { getApiKeyForProvider(provider: string): Promise<string | undefined> };
  signal: AbortSignal | undefined;
}

/**
 * The slice of pi's extension API this extension actually consumes.
 * Declaring only what we use keeps the surface small and testable; pi's
 * full `ExtensionAPI` remains structurally assignable to it.
 */
export interface CopilotExtensionApi {
  on(
    event: "session_start",
    handler: (event: SessionStartEvent, ctx: CopilotSessionContext) => Promise<void>,
  ): () => void;
  registerProvider(name: string, config: ProviderConfig): void;
}

export default async function (pi: CopilotExtensionApi) {
  const providerConfig: ProviderConfig = {
    name: "GitHub Copilot",
  };

  const state = createCopilotState(providerConfig);

  // Pi publishes this list itself; re-registering here would invalidate that publication.
  providerConfig.refreshModels = async (context) => {
    const credentials = context.credential;

    if (credentials?.type === "oauth") {
      const discovery = copilotDiscovery(
        credentials.access,
        getEnterpriseDomain(credentials),
        credentials.refresh,
      );

      await state.update(
        discovery,
        context.allowNetwork
          ? { signal: context.signal, force: context.force === true }
          : undefined,
      );
    } else {
      await state.update();
    }

    return providerConfig.models ?? [];
  };

  // Bootstrap from disk only, and only if the cache matches the stored login.
  const stored = await loadStoredCopilotCredentials();
  await state.update(
    stored
      ? copilotDiscovery(stored.access, getEnterpriseDomain(stored), stored.refresh)
      : undefined,
  );

  pi.on("session_start", async (_event, ctx) => {
    const accessToken = await ctx.modelRegistry.getApiKeyForProvider("github-copilot");

    const storedCredentials = accessToken ? await loadStoredCopilotCredentials() : undefined;
    // Pi can resolve an override instead of the stored login. Only use the
    // store's account and enterprise domain if it contains the resolved token.
    const matchingLogin = storedCredentials?.access === accessToken ? storedCredentials : undefined;

    const discovery = accessToken
      ? copilotDiscovery(
          accessToken,
          matchingLogin ? getEnterpriseDomain(matchingLogin) : undefined,
          matchingLogin?.refresh,
        )
      : undefined;

    // Outside the refresh hook, re-register to publish discovery or clear old models.
    if (await state.update(discovery, ctx.signal ? { signal: ctx.signal } : {})) {
      pi.registerProvider("github-copilot", providerConfig);
    }
  });

  pi.registerProvider("github-copilot", providerConfig);
}
