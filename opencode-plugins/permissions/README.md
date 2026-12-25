# @scarypilot/opencode-permissions

Adds native OpenCode approval prompts for package additions, external dependency manifest edits and explicit shell references to private dotenv files. Routine project and temporary file edits keep their existing permissions.

## Install

Use OpenCode V2 with the server permission evaluation hook (tested on 2.6.7, built against `@opencode/plugin` 2.4.3). Run `bun install --frozen-lockfile` from the ScaryPilot root using Bun 1.5.0. Add the package directory to `plugins` in your global or project `opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/scarypilot/opencode-plugins/permissions"]
}
```

Use an interactive client without `--auto` if you want to review prompts yourself. Non-interactive `opencode run` can reject pending requests automatically.

## What prompts

When Machines exposes `cd`, the plugin cannot verify the active directory for relative manifest edits. Those edits prompt by default. Absolute paths still use the directory exemptions below.

| Operation | Behavior |
| --- | --- |
| `bun add -d typescript`, `npm i lodash`, `pnpm --filter app add zod`, `yarn workspace web add react`, `cargo add serde` | Ask before execution. |
| `npm install -g` (including the current project), `bun add -g`, `pnpm add --global`, `yarn global add`, `corepack install -g`, `pipx install`, `uv tool install`, `composer global require`, `dotnet tool install`, `brew install` | Ask for global and user-wide installs even when `askManifests` is off. Listing installed packages stays quiet. |
| `cargo install`, `pip install`, `uv add`, `go get`, `deno add`, `composer require`, `bundle add` | Ask, including installs that could already be present. |
| `npm ci`, `npm install` without a package, `bun install --frozen-lockfile`, `pnpm install`, `yarn install`, `cargo build`, `bun test` | Keep existing permissions. Restores can still download packages and run scripts. |
| Direct edits to `package.json`, `Cargo.toml`, `pyproject.toml`, `requirements*.txt`, `go.mod`, `Gemfile`, `composer.json` or `deno.json(c)` | Ask only outside the project, working directory and temporary directories. Lockfiles alone do not trigger this check. |
| Read `.env` or `.env.local` | Keep OpenCode’s native read policy (normally ask). `.env.example` is normally allowed. Explicit private dotenv `grep` paths and include patterns are checked against the same read policy. |
| `cat .env`, `source app/.env.local` | Ask. Shell permissions are separate from file reads. |

Local manifest checks follow symlinks and exempt the project, working directory and system temp directory. In a remote workspace the plugin compares paths against the reported project and working directories without resolving symlinks or assuming a remote temp directory. Machine-qualified manifest paths prompt by default. A direct manifest edit in an exempt directory followed by a restore can add dependencies without a plugin prompt. Unrecognized restore options with separate values may prompt if the value looks like a package. Set `askManifests` to `true` to review every manifest edit or `false` to disable even external manifest prompts:

```jsonc
{
  "package": "/absolute/path/to/scarypilot/opencode-plugins/permissions",
  "options": { "askManifests": true }
}
```

The plugin only changes `allow` to `ask`. Existing asks and denials stand. Because the hook sees effective permissions, a matching operation can prompt again after **Allow always**. Choose **Allow once** to avoid saving broad shell prefixes.

## Optional decision model

Without a model ID, only the rules above run. No provider discovery, model requests or downloads occur. To try a local Clef checkpoint, replace the plugin entry in your global `opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [{
    "package": "/absolute/path/to/scarypilot/opencode-plugins/permissions",
    "options": {
      "decisionModel": "clef-flash-oQ4e",
      "baseURL": "http://127.0.0.1:8000/v1",
      "decisionMode": "shadow"
    }
  }]
}
```

Alternatively, keep the original plugin string and set environment variables in the **OpenCode server process**. For an isolated CLI invocation:

```sh
SCARYPILOT_PERMISSIONS_MODEL=clef-flash-oQ4e \
SCARYPILOT_PERMISSIONS_BASE_URL=http://127.0.0.1:8000/v1 \
SCARYPILOT_PERMISSIONS_MODE=shadow opencode --standalone
```

An existing background service may have a different environment from your terminal. Plugin options take precedence over individual environment variables. Keep secrets out of project configuration.

| Plugin option | Environment variable | Default |
| --- | --- | --- |
| `decisionModel` | `SCARYPILOT_PERMISSIONS_MODEL` | Unset: rules only |
| `decisionProvider` | `SCARYPILOT_PERMISSIONS_PROVIDER` | `systemone` for direct HTTP; any other value is an OpenCode provider ID |
| `decisionMode` | `SCARYPILOT_PERMISSIONS_MODE` | `shadow` with a model; `rules` explicitly disables it; `assisted` can add prompts |
| `decisionThreshold` | `SCARYPILOT_PERMISSIONS_THRESHOLD` | `0.8` (0–1, inclusive) |
| `decisionTimeoutMs` | `SCARYPILOT_PERMISSIONS_TIMEOUT_MS` | `1500` (50–10000 ms for the whole review) |
| `baseURL` | `SCARYPILOT_PERMISSIONS_BASE_URL` | `http://127.0.0.1:8000/v1` including the API version prefix |
| `apiKey` | `SCARYPILOT_PERMISSIONS_API_KEY` | Optional bearer key. Prefer the environment variable. |

**SystemOne HTTP:** Use a decision model ID on any compatible server, including local oMLX. The plugin posts to `<baseURL>/systemone` without a discovery request. Include `/v1` in the base URL if your server uses it. HTTPS is required outside loopback; redirects are disabled. An option that changes the base URL cannot forward the environment key to a different endpoint. Set `SCARYPILOT_PERMISSIONS_BASE_URL` alongside `SCARYPILOT_PERMISSIONS_API_KEY` for an authenticated endpoint.

**Other providers:** Set `decisionProvider` to your configured OpenCode provider ID and `decisionModel` to the ID within that provider. The provider must support [OpenCode’s experimental decisions API](https://opencode.ai/docs/build/plugins/server#generate-experimental) with predicate questions. OpenCode handles authentication. Chat-only providers cannot answer these requests.

### What the model can change

Only shell checks that still resolve to `allow` reach review. Each request asks about software installation, system changes, data loss and secret access. **Shadow** logs `[permissions] shadow` with scores, flagged categories and elapsed time in the server console. **Assisted** asks the user when any score reaches the threshold. Neither mode grants permission or weakens an existing prompt. The threshold is a starting point; evaluate it on your workload.

Both modes wait up to the configured timeout. Invalid settings, missing models, errors and invalid answers preserve the deterministic decision, which **can mean allow**. After an inference failure the plugin skips review for 30 seconds. It never retries the current command or falls back to a chat model.

**Privacy:** Both modes send scanned command strings to the selected provider, which may be remote. The plugin skips obvious inline credentials and command lists over 32 KiB, but command text can still contain sensitive data. Use only trusted providers. The plugin does not attach session history, file contents or environment snapshots, and its own logs omit commands and server error bodies.

## Scope

OpenCode supplies scanned shell commands and file paths. Matching is best effort: scripts, computed paths, aliases, indirect searches, package runners such as `npx`, and tools that bypass those checks can escape detection. A quoted mention of `.env` can also trigger a prompt. Use OS isolation for untrusted code.

For explicit dotenv includes such as `**/.env*`, the plugin enumerates filenames under the requested grep directory and checks concrete paths together. It skips `.git` and directory symlinks, stops at 10,000 directories, and can include ignored files. Broad searches without an explicit dotenv target keep the host’s grep policy. When the Machines `cd` tool is registered, in workspace locations, or for machine-prefixed paths, the plugin cannot verify which filesystem grep will use. It rejects targeted dotenv searches there; use native `read` on a specific file instead.

See [OpenCode permissions](https://opencode.ai/docs/permissions/) and [server hooks](https://opencode.ai/docs/build/plugins/server). Run `bun run test` inside this package to check the policy offline.

With OpenCode 2.6.7 on your PATH, run `node --test test/live.mjs` from this package to exercise real shell and grep tool calls with Machines off and on. The test uses a temporary home, a synthetic dotenv file and a loopback server that returns scripted tool calls. It does not pair a remote worker or verify a separate remote workspace.
