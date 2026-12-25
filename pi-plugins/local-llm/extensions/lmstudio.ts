import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { loadProviderConfig } from "./config.ts";
import { fetchModelCatalog, positiveLength } from "./discovery.ts";

const DEFAULT_BASE_URL = "http://localhost:1234";

const DEFAULT_API_KEY = "lmstudio";

const DEFAULT_CONTEXT_LENGTH = 131_072;

const MAX_TOKENS_CEILING = 32_768;

const LmStudioModelsSchema = Type.Object({
  models: Type.Array(
    Type.Object({
      key: Type.String(),
      type: Type.Optional(Type.String()),
      display_name: Type.Optional(Type.String()),
      max_context_length: Type.Optional(Type.Number()),
    }),
  ),
});

const lmstudio = async function (pi: ExtensionAPI) {
  const config = loadProviderConfig("lmstudio");

  if (config?.enabled === false) return;

  const baseUrl = config?.baseUrl ?? DEFAULT_BASE_URL;
  const apiKey = config?.apiKey ?? DEFAULT_API_KEY;

  const payload = await fetchModelCatalog(`${baseUrl}/api/v1/models`, apiKey, LmStudioModelsSchema);

  if (payload === undefined) return;

  pi.registerProvider("lmstudio", {
    baseUrl: `${baseUrl}/v1`,
    apiKey,
    api: "openai-completions",
    // LM Studio lists embedding models alongside chat models; they cannot serve completions.
    models: payload.models.flatMap((model) => {
      if (model.type === "embedding") return [];

      const contextLength = positiveLength(model.max_context_length) ?? DEFAULT_CONTEXT_LENGTH;

      return [
        {
          id: model.key,
          name: model.display_name ?? model.key,
          reasoning: true,
          input: ["text", "image"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: contextLength,
          maxTokens: Math.max(1, Math.min(MAX_TOKENS_CEILING, Math.floor(contextLength / 4))),
        },
      ];
    }),
  });
};

export default lmstudio;

export { lmstudio };
