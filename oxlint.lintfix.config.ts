import { defineConfig } from "oxlint";

import base from "./oxlint.config.ts";

// Dedicated config for `bun run lint:fix`. Oxlint 1.99's `--allow all` clears
// built-in rules but leaves the JavaScript plugin rules of the extended preset
// enabled, which would let unrelated `quality/*` and `anti-slop/*` errors fail
// the spacing-only fix run. This config shares the repository ignore patterns
// and the anti-slop plugin with the main config and enables only
// `anti-slop/require-readable-spacing`.
//
// `--config` skips the nested-config loading that the repository lint check
// applies, so subtrees governed by their own config must be ignored here to
// keep the fix run scope-equivalent. The Anti-Slop plugin's own nested config
// enables the same spacing rule and needs no entry.
export default defineConfig({
  ignorePatterns: [
    ...base.ignorePatterns,
    // Governed by the extension's own .oxlintrc.json, which the repository
    // lint check leaves rule-free; keep spacing fixes out of it.
    "plugins/ado-codespaces/extensions/ado-codespaces/**",
  ],
  jsPlugins: base.jsPlugins,
  options: {
    typeAware: false,
    typeCheck: false,
    reportUnusedDisableDirectives: "off",
  },
  rules: {
    "anti-slop/require-readable-spacing": "error",
  },
});
