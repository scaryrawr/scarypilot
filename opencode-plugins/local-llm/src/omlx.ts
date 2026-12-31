import { Model, Provider } from "@opencode/plugin";

import type { ProviderOptions } from "./options.ts";
import { positiveLength } from "./shared/discovery.ts";
import { fetchOmlxCatalog, isOmlxLlm } from "./shared/omlx.ts";

const DEFAULT_BASE_URL = "http://localhost:8000";
const DEFAULT_API_KEY = "omlx";

const providerID = Provider.ID.make("omlx");

export interface OmlxProviderSource {
  info: Provider.Info;
  models: Model.Info[];
}

/** Discover OMLX chat and vision models and build an OpenCode provider source. */
export async function discoverOmlx(
  options: ProviderOptions,
  fetcher: typeof fetch = fetch,
): Promise<OmlxProviderSource | undefined> {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/u, "");
  const apiKey = options.apiKey ?? DEFAULT_API_KEY;
  const catalog = await fetchOmlxCatalog(baseUrl, apiKey, fetcher);

  if (catalog === undefined) return undefined;

  const models = catalog.models.flatMap((model) => {
    if (!isOmlxLlm(model.model_type) || model.id.length === 0) return [];

    const context = positiveLength(model.max_context_window);
    const output = positiveLength(model.max_tokens);

    if (context === undefined || output === undefined) return [];

    const id = Model.ID.make(model.id);
    const definition = Model.Info.default(providerID, id);

    return [
      {
        ...definition,
        name: model.id,
        capabilities: {
          ...definition.capabilities,
          input: model.model_type === "vlm" ? ["text", "image"] : ["text"],
        },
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
