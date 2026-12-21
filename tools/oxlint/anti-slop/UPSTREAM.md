# Upstream provenance

- Source: https://github.com/dmmulroy/anti-slop
- Revision: `13909c9e07590f5a85d93c62712259fe14a883f7`
- Reviewed through: [`63dbb09f73438e550a6991dc6d778f979ffbf183`](https://github.com/dmmulroy/anti-slop/commit/63dbb09f73438e550a6991dc6d778f979ffbf183)
  (recommendation-only update; no rule source changes)
- Installed path: `tools/oxlint/anti-slop/`
- Source assets: `skills/install-anti-slop/assets/anti-slop/`
- Intentional deviations:
  - `shared/dictionary-types.ts` checks mapped-type key constraints before
    classifying them as open dictionaries, avoiding false positives for finite
    key unions.
  - `effect/shared/tagged-values.ts` widens `propertyName` to accept
    `ObjectMethodProperty` in addition to `ObjectProperty`. The ESTree types in
    `@oxlint/plugins` 1.99 split method properties into their own interface,
    and the helper only reads `computed` and `key`, which both share. The
    change is type-only; upstream still pins `@oxlint/plugins` 1.78.

Repository-specific rule enablement and ignore patterns live in the root
`oxlint.config.ts`.
