# opencode-local-llm

Discover local models in [OpenCode V2](https://opencode.ai/docs/) and use them through OpenCode's normal model picker. The initial provider adapter supports OMLX through its OpenAI-compatible API.

The plugin reads OMLX's `/v1/models/status` catalog when it loads, registers an `omlx` provider, and exposes its `llm` and `vlm` models as `omlx/<model-id>`. Text-only `llm` models advertise text input; `vlm` models also advertise image input. It uses OpenCode's `@opencode/ai/providers/openai-compatible` runtime, so chat requests use the same provider integration as other OpenAI-compatible servers. Discovery shares its timeout, authentication, and OMLX catalog handling with the Pi package through modules bundled into each package.

## Install from a checkout

1. Install OpenCode V2 and start OMLX with at least one model loaded. This plugin does not install OMLX or download models.
2. Add the package directory to `plugins` in your project's `opencode.json` or `opencode.jsonc`:

   ```jsonc
   {
     "$schema": "https://opencode.ai/config.json",
     "plugins": [
       {
         "package": "/absolute/path/to/scarypilot/opencode-plugins/local-llm",
         "options": {
           "providers": {
             "omlx": {
               "enabled": true,
               "baseUrl": "http://localhost:8000",
               "apiKey": "omlx"
             }
           }
         }
       }
     ]
   }
   ```

   For a published package, use `"package": "@scarypilot/opencode-local-llm"` instead of the local path.

3. Run `/reload`, then open `/models` and select an `omlx/<model-id>` entry.

`baseUrl` is the OMLX root URL, without a trailing slash or `/v1`. The default is `http://localhost:8000`; the default placeholder API key is `omlx`. Set `apiKey` when your server requires a bearer token. Providers are enabled unless `enabled` is explicitly `false`.

## Configure and troubleshoot

Plugin options use the same provider-shaped settings as the Pi local-LLM plugin, but they live in OpenCode's `opencode.json(c)` rather than `pi-local-llm.json`:

```jsonc
{
  "plugins": [
    {
      "package": "@scarypilot/opencode-local-llm",
      "options": {
        "providers": {
          "omlx": {
            "enabled": true,
            "baseUrl": "https://models.example.com",
            "apiKey": "your-token"
          }
        }
      }
    }
  ]
}
```

Discovery has a five-second deadline covering response headers and the JSON body. Missing servers, HTTP errors, and malformed catalogs are skipped without preventing OpenCode from starting. Run `/reload` after changing provider options or the models loaded in OMLX. Check that the server is running, the model is loaded, and the configured URL and token are correct if no models appear.

OpenCode and Pi package names and configuration locations are intentionally separate; this package is registered only in the OpenCode workspace, not the Copilot or Codex marketplaces.
