/**
 * Curated Copilot catalog access.
 *
 * pi ships a static Copilot catalog and overlays a dynamically fetched one it
 * persists next to `auth.json`. Both carry curated metadata (real cost,
 * thinking levels, compat flags) that we want to keep when re-projecting the
 * account's `/models` payload, so we read both and let the dynamic overlay win.
 */

import { readFile } from "node:fs/promises";

import { type Api, type Model } from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import { Type } from "typebox";
import { Value } from "typebox/value";

import { MODELS_STORE } from "./constants.js";

// Reject partial and non-chat entries before using persisted model metadata.
const StoredModelSchema = Type.Object({
  type: Type.Optional(Type.Literal("chat")),
  id: Type.String({ minLength: 1 }),
  name: Type.String({ minLength: 1 }),
  api: Type.String({ minLength: 1 }),
  baseUrl: Type.String({ minLength: 1 }),
  reasoning: Type.Boolean(),
  input: Type.Array(Type.Union([Type.Literal("text"), Type.Literal("image")]), {
    minItems: 1,
  }),
  cost: Type.Object({
    input: Type.Number({ minimum: 0 }),
    output: Type.Number({ minimum: 0 }),
    cacheRead: Type.Number({ minimum: 0 }),
    cacheWrite: Type.Number({ minimum: 0 }),
  }),
  contextWindow: Type.Integer({ minimum: 1 }),
  maxTokens: Type.Integer({ minimum: 1 }),
});

const CopilotStoreSchema = Type.Object({
  "github-copilot": Type.Optional(
    Type.Object({
      models: Type.Optional(Type.Array(Type.Unknown())),
    }),
  ),
});

/**
 * Read pi's persisted dynamic catalog for Copilot.
 * Returns an empty list on a miss or any parse/IO failure.
 */
async function loadStoredCatalogModels(): Promise<Model<Api>[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(MODELS_STORE, "utf-8"));

    if (!Value.Check(CopilotStoreSchema, parsed)) return [];

    const models = parsed["github-copilot"]?.models ?? [];

    const validated: Model<Api>[] = [];

    for (const model of models) {
      if (Value.Check(StoredModelSchema, model)) {
        validated.push({ ...model, provider: "github-copilot" });
      }
    }

    return validated;
  } catch {
    return [];
  }
}

export function loadBuiltinCopilotModels(): Model<Api>[] {
  try {
    return [...getBuiltinModels("github-copilot")];
  } catch {
    return [];
  }
}

/** Combine built-ins and persisted metadata for use with scoped discovery. */
export async function loadCuratedCopilotModels(
  builtins = loadBuiltinCopilotModels(),
): Promise<Model<Api>[]> {
  const curated = [...builtins];

  for (const model of await loadStoredCatalogModels()) {
    const index = curated.findIndex((entry) => entry.id === model.id);

    if (index >= 0) curated[index] = model;
    else curated.push(model);
  }

  return curated;
}
