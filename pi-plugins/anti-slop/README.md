# Anti-Slop for Pi

`@scaryrawr/pi-anti-slop` brings the [shared Anti-Slop skill and rules](../../plugins/anti-slop/README.md) to Pi. It checks JavaScript and TypeScript edits without adding lint configuration or dependencies to the workspace being edited.

## Install from a checkout

Use Pi 1.7.x (tested with 1.7.0), Node.js 24+, and the repository's pinned Bun version. From the repository root:

```sh
bun install --frozen-lockfile
bun run build -- --filter=@scaryrawr/pi-anti-slop
pi -e ./pi-plugins/anti-slop
```

To keep it enabled, use `pi install /absolute/path/to/scarypilot/pi-plugins/anti-slop`. Install the package directory so Pi loads both the extension and the skill. The build stages the canonical runtime assets; the package uses its own pinned Oxlint dependency and does not download tools at hook time. A packed package includes those assets and can be installed without the source checkout.

## Usage and scope

- Before Pi's built-in `write` or `edit` runs, the extension blocks newly introduced chained assertions (`as unknown as`) and unknown-only type aliases. It previews multi-edit calls using Pi's own matching rules. If two calls target the same workspace source path, retry the later call once the first finishes, or combine the replacements into one `edit` call.
- After a successful call, the shared parser-backed Anti-Slop suite, Oxlint's accumulating-spread rule, and the shared record-guard checks report findings on changed lines (and adjacent spacing). The Effect rules also run when the nearest package declares `effect`. Findings are appended to the tool result for the agent; they do not undo or modify the file.
- Invoke `/skill:anti-slop` explicitly for guidance, including the bundled read-only scanner, or let Pi surface the skill when relevant.

Checks skip generated and ignored paths, symlinks, files outside the workspace, and sources or proposals above 1 MiB. If a write outside these hooks changes the resulting file before review, the extension skips the advisory rather than attributing another call's changes to this one. Shell writes and third-party filesystem tools are not covered. The hooks are editing guardrails, not a sandbox.

## Attribution

This package reuses ScaryPilot's [Anti-Slop runtime](../../plugins/anti-slop/README.md#attribution), adapted from [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop) (MIT). The package ships the upstream notices at `dist/THIRD_PARTY_NOTICES.md`.
