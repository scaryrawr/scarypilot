# OpenCode packages

Read the [OpenCode V2 plugin guide](https://opencode.ai/docs/build/plugins) and the documentation for the required parts. Check the target SDK exports and host version before implementing. If supporting an existing V1 release, use the [migration guide](https://opencode.ai/docs/build/plugins/migrate-v1) to identify incompatible API boundaries.

Create an ESM package under `opencode-plugins/<name>/` named `@scarypilot/opencode-<name>`. Use one compatible `@opencode/plugin` dependency across its parts, and choose a stable namespaced server ID such as `scarypilot-<name>`. Keep the same package name and ID for an existing publication.

| Export | Typical entry | When to use |
| --- | --- | --- |
| `.` or `./server` | `./src/index.ts` | [Server](https://opencode.ai/docs/build/plugins/server) tools, hooks, transforms, skills, or integrations. Default-export `Plugin.define` from `@opencode/plugin`. |
| `./tui` | `./src/tui.ts` or `./src/tui.tsx` | [Terminal UI](https://opencode.ai/docs/build/plugins/cli) commands, slots, or views. Default-export `Plugin.define` from `@opencode/plugin/tui`. Add OpenTUI peers if using JSX. |
| `./gui-experimental` | `./dist/gui-experimental.cjs` | [Desktop UI or main-process integration](https://opencode.ai/docs/build/plugins/gui). Build `src/gui.tsx` with the `gui()` preset from `@opencode/plugin/gui/vite` into one CommonJS file. |
| `./rpc` | `./src/rpc.ts` | [Shared contract](https://opencode.ai/docs/build/plugins/rpc) for clients to call the server part. Define it independently of the server implementation and register it in server setup. |

Add a `check` script for TypeScript and a `build` script when the package produces artifacts. Include exported sources, assets, and required `dist/` files in npm `files`. For a shared skill, use the server's documented skill registration API and package the canonical content alongside the adapter rather than maintaining a second skill body.

Run `bun install` at the repo root to update `bun.lock`. Check with `bun run check -- --filter=<package-name>` and, if buildable, `bun run build -- --filter=<package-name>`. Include the generated artifacts required at load time; CI checks exports before rebuilding and compares the rebuilt bundles. Inspect a dry-run npm pack to verify the contents.

For a local server smoke test, add the package directory to `plugins` in an isolated project's `opencode.json(c)`. A TUI-only package goes in `cli.json`; OpenCode Desktop reads GUI packages from the global `opencode.json(c)`, so use an isolated config for Desktop tests.
