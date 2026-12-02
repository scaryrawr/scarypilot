# Anti-Slop for OpenCode

Anti-Slop checks JavaScript and TypeScript changes made through OpenCode's
`write`, `edit`, and `patch` tools. It also registers the shared `anti-slop` skill,
including its read-only scanner. See the [shared Anti-Slop guide](../../plugins/anti-slop/README.md)
for the rules, remediation examples, and upstream attribution. The package ships
the upstream notices in `dist/THIRD_PARTY_NOTICES.md`.

## Requirements

- OpenCode 2.4.3 with the V2 server plugin API.
- Node.js 20.19+ on the 20.x line, or 22.12+, on the OpenCode server's PATH.
- Bun for building from this checkout. Oxlint is installed as a package
  dependency; the edited project needs no tooling or configuration changes.

## Install from this checkout

From the ScaryPilot repository root:

```sh
bun install --frozen-lockfile
bun run build -- --filter=@scarypilot/opencode-anti-slop
```

Add the built package directory to `plugins` in the target project's
`opencode.json(c)`, or in your global config to use it across projects:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/scarypilot/opencode-plugins/anti-slop"]
}
```

For an npm release, use `@scarypilot/opencode-anti-slop@0.1.0` in the same list
once that version is published. Remove the entry to disable the plugin.

## Usage and scope

- Before edits, Anti-Slop blocks newly introduced `as unknown as` chains and
  aliases such as `type Json = unknown` when it can project the change.
- After successful edits, Anti-Slop runs the bundled Oxlint rules and reports
  findings on changed lines. The feedback is advisory and appears alongside
  the tool result, including on foreground Code Mode calls. Rules for Effect
  are enabled when the nearest package declares `effect`.
- Ask OpenCode to use the `anti-slop` skill when writing or reviewing JavaScript
  or TypeScript, or when interpreting a finding.

Checks are limited to local source files in the OpenCode Location. Generated
files, symlinks, shell writes, and edits outside that directory are excluded.
Hooks are skipped in sandboxed workspaces and when OpenCode's experimental
Machines mode is enabled because the tool hooks do not expose the active
filesystem. An edit that OpenCode can only resolve by fuzzy matching may skip
the pre-edit check and still get post-edit feedback. Post-edit review uses a
bounded snapshot (up to 1 MiB per tool call) to attribute the changes.
