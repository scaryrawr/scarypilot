# Pi packages and extensions

Read the [Pi workspace guide](../../../../pi-plugins/README.md) and the target Pi release's [packages](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/packages.md) and [extensions](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md) docs. Consult the examples shipped with that release before choosing APIs; latest docs may describe newer hooks or signatures.

## Scaffold the package

- Use `pi-plugins/<name>/` with an npm-compatible `package.json`, SemVer, the `pi-package` keyword, and a README. List explicit package-relative `pi.extensions` entry points and, when needed, `pi.skills`, `pi.prompts`, and `pi.themes`. Include those resources and any runtime helpers in the packed files. Do not list tests or helper modules as extension entry points. A skill-only package does not need an extension.
- Pi loads TypeScript directly. Default-export a factory receiving `ExtensionAPI` from `@earendil-works/pi-coding-agent`. Use a no-emit `tsconfig.json` and a `check` script, and expose deterministic tests through `test:run` for the workspace. Do not add a bundle just to transpile TypeScript.
- Declare imported Pi host libraries and `typebox` as peers, not runtime dependencies. Use the workspace's pinned host SDK versions in dev dependencies to type-check and run tests. Document the tested host version separately from the peer ranges. Declare other runtime libraries in `dependencies`. The package must work without undeclared workspace dependencies or parent-directory imports.
- A Pi package is not a Copilot or Codex marketplace entry. The optional [Agent Plugins loader](../../../../pi-plugins/agent-plugins/README.md) can adapt portable resources from compatible manifests; it does not make another host's SDK extension native to Pi or provide that host's execution policy.

## Implement the Pi adapter

- Register tools with `pi.registerTool()` and TypeBox parameter schemas, slash commands with `pi.registerCommand()`, and lifecycle handlers with `pi.on()`. Keep the actual operation and contracts portable; the adapter owns Pi's event payloads, tool results, prompts, and approval handling.
- Put session-scoped initialization in `session_start` (or defer to first use), not the extension factory. Close session resources idempotently in `session_shutdown` and test reload/session replacement. Pass abort signals into work that can be cancelled.
- Guard interactive UI with `ctx.hasUI` and check what the target Pi mode supports. An unavailable confirmation is not approval. Extensions run with Pi's OS permissions; neither project trust nor an isolated agent directory is a sandbox.

## Validate

1. Run `bun run --filter <package-name> check` and `bun run --filter <package-name> test:run`. Run the root formatting and lint checks. From the package directory, use `bun pm pack --dry-run` to inspect the shipped resources without publishing.
2. Load the package directory in a temporary project and agent directory with `pi --offline --no-session --no-extensions -e /absolute/path/to/package`. Set `PI_CODING_AGENT_DIR` to the temporary agent directory and isolate user resources and credentials. Use the package root, not just an extension file, when testing resource discovery. Assert an actual registration or local operation, for example through Pi RPC or the SDK. `--offline` does not stop extension-owned networking; stub or disable it explicitly. Obtain approval before any model-backed check.
3. Document install and configuration, platform limits, and supported Pi versions in the package README. For shipped changes bump the Pi package version. Do not publish or persistently install a package as part of verification.
