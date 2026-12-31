import type { PluginOptions } from "@opencode/plugin";
import { Type } from "typebox";
import type { Static } from "typebox";
import { Value } from "typebox/value";

const ProviderEntrySchema = Type.Record(Type.String(), Type.Unknown());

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
 * Invalid fields are dropped individually so a bad sibling does not discard
 * valid settings or an explicit opt-out. Unknown fields are ignored so adding
 * a provider never requires rewriting the whole config.
 */
export function parseProviderOptions(options: PluginOptions, name: string): ProviderOptions {
  const parsed = Value.Check(OptionsSchema, options) ? options : {};
  const entry: unknown = parsed.providers?.[name];

  if (!Value.Check(ProviderEntrySchema, entry)) return {};

  const result: ProviderOptions = {};
  const fields = Type.Required(ProviderOptionsSchema).properties;

  if (Value.Check(fields.enabled, entry.enabled)) result.enabled = entry.enabled;

  if (Value.Check(fields.baseUrl, entry.baseUrl)) result.baseUrl = entry.baseUrl;

  if (Value.Check(fields.apiKey, entry.apiKey)) result.apiKey = entry.apiKey;

  return result;
}
