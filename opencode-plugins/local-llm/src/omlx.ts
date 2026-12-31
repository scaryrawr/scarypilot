import { Model, Provider } from "@opencode/plugin";
import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import type { ProviderOptions } from "./options.ts";

const DEFAULT_BASE_URL = "http://localhost:8000";
const DEFAULT_API_KEY = "omlx";
const DISCOVERY_TIMEOUT_MS = 5_000;

const providerID = Provider.ID.make("omlx");

const OmlxModelsSchema = Type.Object({
  models: Type.Array(
    Type.Object({
      id: Type.String(),
      max_context_window: Type.Number(),
      max_tokens: Type.Number(),
      model_type: Type.String(),
    }),
  ),
});

type OmlxModels = Static<typeof OmlxModelsSchema>;

export interface OmlxProviderSource {
  info: Provider.Info;
  models: Model.Info[];
}

function isLLM(modelType: string): boolean {
  return modelType === "llm" || modelType === "vlm";
}

function positiveLength(value: number): number | undefined {
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : undefined;
}

async function fetchModels(
  url: string,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<OmlxModels | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);

  try {
    const response = await fetcher(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });

    if (!response.ok) {
      await response.body?.cancel();

      return undefined;
    }

    const payload: unknown = await response.json();

    return Value.Check(OmlxModelsSchema, payload) ? payload : undefined;
  } catch {
    // An unavailable provider must not prevent OpenCode from starting.
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Discover OMLX chat and vision models and build an OpenCode provider source. */
export async function discoverOmlx(
  options: ProviderOptions,
  fetcher: typeof fetch = fetch,
): Promise<OmlxProviderSource | undefined> {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/u, "");
  const apiKey = options.apiKey ?? DEFAULT_API_KEY;
  const payload = await fetchModels(`${baseUrl}/v1/models/status`, apiKey, fetcher);

  if (payload === undefined) return undefined;

  const models = payload.models.flatMap((model) => {
    if (!isLLM(model.model_type) || model.id.length === 0) return [];

    const context = positiveLength(model.max_context_window);
    const output = positiveLength(model.max_tokens);

    if (context === undefined || output === undefined) return [];

    const id = Model.ID.make(model.id);

    return [
      {
        ...Model.Info.default(providerID, id),
        name: model.id,
        limit: { context, output },
      },
    ];
  });

  return {
    info: {
      ...Provider.Info.empty(providerID),
      name: "OMLX",
      activation: "enabled",
      package: "@opencode/ai/providers/openai-compatible",
      settings: {
        baseURL: `${baseUrl}/v1`,
        apiKey,
      },
    },
    models,
  };
}
