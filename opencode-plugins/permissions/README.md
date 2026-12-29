# @scarypilot/opencode-permissions

Use a decision model to flag risky operations that OpenCode would otherwise allow. The plugin can change `allow` to `ask`. Native denials and approval requests always stand and skip inference. OpenCode handles file reads, including `.env`, and edits in the project, working directory, temp directories and elsewhere.

## Install

Use OpenCode V2 (tested on 2.6.7) and run `bun install --frozen-lockfile` at the repository root. Add the following to your global `opencode.jsonc`, using a trusted OpenCode provider with [experimental decision support](https://opencode.ai/docs/build/plugins/server#generate-experimental):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [{
    "package": "/absolute/path/to/scarypilot/opencode-plugins/permissions",
    "options": {
      "decisionProvider": "omlx",
      "decisionModel": "clef-flash-oQ4e",
      "decisionMode": "shadow"
    }
  }]
}
```

For direct SystemOne HTTP, omit `decisionProvider` and set `baseURL` to the API root, such as `http://127.0.0.1:8000/v1`. The plugin posts to `<baseURL>/systemone`. Only loopback permits plain HTTP. Redirects are disabled. Configure the API key in the server environment; a plugin option pointing to a different base cannot reuse that key. Native providers use OpenCode's authentication.

## Behavior

- **Rules:** Without a model, the only extra prompts cover common direct package commands such as `npm install lodash`, `npm install -g`, `pnpm add zod`, `bun add -g demo`, `cargo add serde` and `brew install ffmpeg`. Set `askPackages: false` for model-only review. The small rule deliberately skips parsing wrappers, complex flags, scripts and alternate spellings. It can miss installs or prompt on commands like `cargo install --list`.
- **Shadow:** Rules still apply. For remaining allowed operations, log scores, flagged categories and elapsed time without changing the result. Use this mode first to check accuracy and latency.
- **Assisted:** Ask for confirmation if any score reaches the threshold. Use an interactive client without `--auto`; noninteractive clients may reject prompts. A matching operation may prompt again after **Allow always**.

The model considers new software, system changes, data loss, access to secrets and outbound private data. Routine dependency restores are intended to stay quiet, although they may execute scripts. The plugin uses the [permission events](https://opencode.ai/docs/permissions/) OpenCode emits. By default it reviews only shell commands. Other actions, including grep queries and glob patterns, are opt-in. For opted-in searches it also includes `path` and `include` when supplied. There is no filesystem crawl, command execution or tool argument inspection by the plugin.

Set `decisionActions` to an explicit replacement list such as `["shell", "grep", "glob", "docs_lookup"]`. Some MCP actions expose only a name and `*`; the model cannot infer hidden arguments or review tools that emit no permission event. Native read rules do not necessarily cover grep or shell access. With only rules or shadow mode, the plugin adds no dotenv protection. Use native restrictions and isolation for hard boundaries.

**Privacy:** Both model modes send the action, resource strings and selected search fields to the configured provider. These can contain sensitive text. Prefer local inference. The plugin skips some obvious credentials and requests above 32 KiB. Filtering cannot guarantee secrecy. No session history, file contents fetched by the plugin, or arbitrary metadata are attached. Treat plugin and provider configuration as trusted.

## Configuration

Plugin options override environment variables in the OpenCode server process. Use the prefix `SCARYPILOT_PERMISSIONS_` with each environment suffix below.

| Option | Environment suffix | Default |
| --- | --- | --- |
| `decisionModel` | `MODEL` | Unset; offline rules only |
| `decisionProvider` | `PROVIDER` | `systemone` or supply an OpenCode provider ID |
| `decisionMode` | `MODE` | `shadow` with a model; `assisted` adds prompts; `rules` disables inference |
| `decisionThreshold` | `THRESHOLD` | `0.8` (0–1) |
| `decisionTimeoutMs` | `TIMEOUT_MS` | `3000` (50–10000 ms) |
| `baseURL` | `BASE_URL` | `http://127.0.0.1:8000/v1` |
| `apiKey` | `API_KEY` | Optional SystemOne bearer key |
| `decisionActions` | — | `["shell"]`; other actions are opt-in |
| `askPackages` | — | `true` |

Both modes wait for inference. Timeouts, errors, invalid settings or missing scores preserve the existing decision, which can mean **allow**. After an inference failure the plugin skips model calls for 30 seconds. There is no chat model fallback.

## Verification

Run from this directory:

- `bun run test` runs offline tests with simulated providers.
- `node --test tools/live.mjs` exercises OpenCode's native decision provider for shell and direct SystemOne for explicitly opted-in grep in temporary homes with Machines on and off. The loopback server scripts the scores to test escalation independently of model accuracy. It does not pair a remote worker.
- `node tools/eval.mjs` sends synthetic examples to a real SystemOne decision model (default `clef-flash-oQ4e` on loopback), explicitly enabling shell, grep and glob review for coverage. It never executes the examples. It uses the model, endpoint, key and threshold environment settings above and a 10-second evaluation timeout. Compare the JSON lines for missed risks, extra prompts and latency. This measures the model alone; the package rule is excluded.
