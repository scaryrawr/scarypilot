# pi-copilot

Use your account's GitHub Copilot models in `pi`.

The extension fetches the models available to your account and maps them to Pi's model format. It uses Pi's built-in `github-copilot` provider for [OAuth](https://github.com/earendil-works/pi/blob/main/packages/ai/src/utils/oauth/github-copilot.ts), credential storage, and token refresh. A local cache lets it load models without waiting for a network request. The cache matches the current login and Copilot endpoint using a fingerprint, not a stored token. When scoped discovery data is unavailable, the extension falls back to Pi's built-in catalog.

## Install

[Install workspace dependencies](../README.md#install-from-a-checkout), then install the extension:

```bash
pi install /absolute/path/to/scarypilot/pi-plugins/copilot
```

## Development

Install dependencies with `bun install --frozen-lockfile` from the monorepo root.
Run `bun run check`, `bun run test:run`, or `bun run test` (watch mode) from this directory. From the root, use `bun run --filter @scaryrawr/pi-copilot <script>`. See the [Pi workspace guide](../README.md#development) for formatting and lint.

## Architecture

The modules in `extensions/copilot/` divide the work:

- `api.ts`: Fetches and parses the Copilot models payload.
- `cache.ts`: Manages the on-disk cache of the model list.
- `credentials.ts`: Reads stored authentication credentials.
- `inference.ts`: Infers model capabilities from the API response.
- `mapping.ts`: Maps Copilot API entries to Pi models and preserves curated fields.
- `state.ts`: Updates the provider's models.

## Contributing

Read [AGENTS.md](AGENTS.md) before changing the provider.
