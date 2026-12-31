import type { PluginOptions } from "@opencode/plugin";
import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

const ProviderOptionsSchema = Type.Object({
  /** Whether this provider's models should be registered; defaults to enabled. */
  enabled: Type.Optional(Type.Boolean()),
  /** Root URL of the provider server, without a trailing slash or `/v1`. */
  baseUrl: Type.Optional(Type.String({ pattern: "\\S" })),
  /** Bearer token sent with discovery and model requests. */
  apiKey: Type.Optional(Type.String({ minLength: 1 })),
});

export type ProviderOptions = Static<typeof ProviderOptionsSchema>;

const OptionsSchema = Type.Object({
  providers: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});

/**
 * Read one provider's settings from OpenCode plugin options.
 *
 * Invalid or missing values fall back to the provider defaults. Unknown fields
 * are ignored so adding a provider never requires rewriting the whole config.
 */
export function parseProviderOptions(options: PluginOptions, name: string): ProviderOptions {
  const parsed = Value.Check(OptionsSchema, options) ? options : {};
  const entry: unknown = parsed.providers?.[name];

  if (!Value.Check(ProviderOptionsSchema, entry)) return {};

  const result: ProviderOptions = {};
  const fields = Type.Required(ProviderOptionsSchema).properties;

  if (Value.Check(fields.enabled, entry.enabled)) result.enabled = entry.enabled;

  if (Value.Check(fields.baseUrl, entry.baseUrl)) result.baseUrl = entry.baseUrl;

  if (Value.Check(fields.apiKey, entry.apiKey)) result.apiKey = entry.apiKey;

  return result;
}
