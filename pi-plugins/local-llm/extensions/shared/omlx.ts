import { Type } from "typebox";
import type { Static } from "typebox";

import { fetchModelCatalog } from "./discovery.ts";

const OmlxCatalogSchema = Type.Object({
  models: Type.Array(
    Type.Object({
      id: Type.String(),
      max_context_window: Type.Number(),
      max_tokens: Type.Number(),
      model_type: Type.String(),
    }),
  ),
});

export type OmlxCatalog = Static<typeof OmlxCatalogSchema>;

export function isOmlxLlm(modelType: string): boolean {
  return modelType === "llm" || modelType === "vlm";
}

/** Discover OMLX chat and vision models from a provider root URL. */
export async function fetchOmlxCatalog(
  baseUrl: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<OmlxCatalog | undefined> {
  const root = baseUrl.replace(/\/+$/u, "");

  return fetchModelCatalog(`${root}/v1/models/status`, apiKey, OmlxCatalogSchema, fetcher);
}
