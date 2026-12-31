import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { loadProviderConfig } from "./config.ts";
import { fetchOmlxCatalog, isOmlxLlm } from "./shared/omlx.ts";

const DEFAULT_BASE_URL = "http://localhost:8000";

const DEFAULT_API_KEY = "omlx";

const omlx = async function (pi: ExtensionAPI) {
  const config = loadProviderConfig("omlx");

  if (config?.enabled === false) return;

  const baseUrl = config?.baseUrl ?? DEFAULT_BASE_URL;
  const apiKey = config?.apiKey ?? DEFAULT_API_KEY;
  const catalog = await fetchOmlxCatalog(baseUrl, apiKey);

  if (catalog === undefined) return;

  pi.registerProvider("omlx", {
    baseUrl: `${baseUrl}/v1`,
    apiKey,
    api: "openai-completions",
    models: catalog.models.flatMap((model) =>
      isOmlxLlm(model.model_type)
        ? [
            {
              id: model.id,
              name: model.id,
              reasoning: true,
              input: ["text", "image"],
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              contextWindow: model.max_context_window,
              maxTokens: model.max_tokens,
            },
          ]
        : [],
    ),
  });
};

export default omlx;

export { omlx };
