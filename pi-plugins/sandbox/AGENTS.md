# Built-in tool sandbox

`extensions/mxc.ts` replaces Pi's read, write, edit, ls, find, grep, and bash tools and intercepts user bash. PowerShell is blocked while enabled. It does not sandbox the whole agent, resource loading, MCP, custom tools, or extension code. Keep configuration parsing in `extensions/config.ts`, policy resolution in `extensions/policy.ts`, and backend lifecycle in `extensions/runtime.ts`. File adapters live in `extensions/files.ts`; actual filesystem/search access belongs in the MXC-confined `extensions/file-worker.mjs`, never host-side check-then-access code. The worker must remain runnable from installed node_modules, and is type-checked and linted.

## Execution and policy

When sandboxing is enabled, backend initialization or execution failure must not silently fall back to local bash. Preserve timeout, abort, and disposal behavior for active commands.

Keep session-only changes separate from explicit persistent configuration writes. Resolve each command against its policy snapshot; later toggles must not mutate an in-flight command's grants. Preserve anchored filesystem grants, configuration/auth-file denials, and explicit environment grants.

Consult `README.md` and the package's configuration/design documentation when changing policy or backend behavior.

## Validation

The root test flow runs unit tests, not the native MXC or Pi RPC suites. Run focused `tests/policy.test.ts`, `tests/runtime.test.ts`, `tests/config.test.ts`, or `tests/tools.test.ts` through the root guide's package-local Vitest command.

From this directory, `bun run test:integration` requires a usable MXC backend, Unix bash, `/usr/bin/curl`, fd/fdfind, and rg; missing prerequisites fail rather than skip. `tests/files.test.ts` uses a local test spawner to exercise the real worker protocol; it is not enforcement proof. `tests/registration.test.ts` loads the real Pi extension to check replacements and fail-closed behavior. `bun run test:rpc` requires Python 3 and installed `pi`, and uses an isolated offline session without model calls. `bun run test:rpc --commands-only` avoids nested native workloads but still needs Pi and Python.
