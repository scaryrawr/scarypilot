import type { Static, TSchema } from "typebox";
import { Value } from "typebox/value";

const DISCOVERY_TIMEOUT_MS = 5_000;

/** Fetch and validate a model catalog within one deadline for headers and body. */
export async function fetchModelCatalog<Schema extends TSchema>(
  url: string,
  apiKey: string,
  schema: Schema,
  fetcher: typeof fetch = fetch,
): Promise<Static<Schema> | undefined> {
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

    return Value.Check(schema, payload) ? payload : undefined;
  } catch {
    // Unavailable, slow, and malformed providers must not prevent host startup.
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** A server-reported length, or undefined when it is missing, invalid, or non-positive. */
export function positiveLength(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : undefined;
}
