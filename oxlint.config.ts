import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    ".agent/**",
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".continue/**",
    ".cursor/**",
    ".gemini/**",
    ".opencode/**",
    ".pi/**",
    ".roo/**",
    ".windsurf/**",
    "**/build/**",
    "**/coverage/**",
    "**/dist/**",
    "**/out/**",
    "external_plugins/pstack/skills/poteto-mode/scripts/orch/orch.mjs",
    "external_plugins/pstack/skills/poteto-mode/scripts/watch-pr/watch-pr.mjs",
    "external_plugins/pstack/skills/statechart/scripts/statechart.mjs",
    "external_plugins/pstack/skills/statechart/scripts/worker.mjs",
    "external_plugins/pstack/skills/statechart/scripts/janitor.mjs",
    "tools/oxlint/anti-slop/**",
  ],
  jsPlugins: [
    {
      name: "anti-slop",
      specifier: "./tools/oxlint/anti-slop/index.ts",
    },
  ],
  rules: {
    "oxc/no-accumulating-spread": "error",

    // Use Cloudflare's maintained quality rules instead of duplicated vendored copies.
    "quality/no-array-filter-map": "error",
    "quality/no-reduce-accumulator-copy": "error",
    "quality/no-chained-type-assertions": "error",
    "quality/no-conditional-empty-object-spread": "error",
    // The port of this rule regressed the vendored finite-key mapped-type fix
    // documented in tools/oxlint/anti-slop/UPSTREAM.md; the vendored rule below
    // stays enabled until the port matches. Cloudflare defaults this rule off.
    "quality/no-known-value-widening": "off",
    "quality/no-object-parameters": "error",
    "quality/no-reflect-apply": "error",
    "quality/no-reflect-get": "error",
    "quality/no-unknown-returns": "error",
    "quality/no-unknown-type-aliases": "error",
    "quality/no-unsafe-dictionary-type": "error",
    "quality/no-widen-then-assert": "error",

    // Retain only the Anti-Slop rules not covered by Cloudflare's preset.
    "anti-slop/no-module-mocking": "error",
    "anti-slop/no-runtime-typeof": "off",
    "anti-slop/no-shape-in-symbol-names": "error",
    // Covered by the preset, but its port regressed the finite-key mapped-type
    // fix documented in tools/oxlint/anti-slop/UPSTREAM.md; keep the vendored
    // rule until the port matches (quality/no-known-value-widening stays off).
    "anti-slop/no-known-value-widening": "error",
    "anti-slop/no-unknown-parameters": "error",
    "anti-slop/require-readable-spacing": "error",
    "anti-slop/require-safety-comment-for-type-assertion": "error",

    // Restored from the previous Bun-lint default coverage (warning-level then,
    // non-blocking now); these reproduce the old warning findings one-for-one.
    // Rules that were only nominally configured before (type-aware rules the
    // old setup never ran) stay deferred in the baseline below.
    "no-caller": "warn",
    "no-iterator": "warn",
    "no-unassigned-vars": "warn",
    // Bun default warning; the preset raises it to error for JS files. The
    // preset's TypeScript override (off) still wins there, per review.
    "no-unreachable": "warn",
    "no-unused-vars": "warn",
    // Bun default warning (dead stores), not a newly introduced rule.
    "no-useless-assignment": "warn",
    "no-useless-escape": "warn",
    "oxc/bad-array-method-on-arguments": "warn",
    "oxc/bad-match-all-arg": "warn",
    "oxc/erasing-op": "warn",
    "oxc/only-used-in-recursion": "warn",
    "typescript/no-implied-eval": "warn",
    "typescript/no-meaningless-void-operator": "warn",
    "typescript/no-redundant-type-constituents": "warn",
    "typescript/no-this-alias": "warn",
    "typescript/no-useless-default-assignment": "warn",
    "typescript/no-useless-empty-export": "warn",
    "unicorn/no-await-in-promise-methods": "warn",
    "unicorn/no-empty-file": "warn",
    "unicorn/no-new-array": "warn",
    "unicorn/no-single-promise-in-promise-methods": "warn",
    "unicorn/no-thenable": "warn",
    "unicorn/no-unnecessary-await": "warn",
    "unicorn/no-useless-fallback-in-spread": "warn",
    "unicorn/no-useless-length-check": "warn",
    "unicorn/no-useless-spread": "warn",
    "unicorn/prefer-string-starts-ends-with": "warn",

    // Migration baseline: enable each newly introduced rule after reviewing its
    // findings. Rules the preset enables through its own overrides cannot be
    // disabled here; they need a matching entry in overrides below instead.
    "@nkzw/no-instanceof": "off",
    curly: "off",
    eqeqeq: "off",
    "import/consistent-type-specifier-style": "off",
    "import/no-namespace": "off",
    "no-console": "off",
    "no-empty": "off",
    "no-new-wrappers": "off",
    "no-promise-executor-return": "off",
    "no-regex-spaces": "off",
    "oxc/bad-bitwise-operator": "off",
    "prefer-const": "off",
    "preserve-caught-error": "off",
    "react/rules-of-hooks": "off",
    "typescript/array-type": "off",
    "typescript/consistent-type-imports": "off",
    // Type-aware rules the previous Bun-lint setup never actually ran (type-aware
    // linting was off), so they were never part of effective coverage. The
    // options.typeAware gate below keeps every type-aware rule inert until the
    // rule-by-rule review enables it.
    "typescript/no-base-to-string": "off",
    "typescript/no-floating-promises": "off",
    "typescript/no-import-type-side-effects": "off",
    "typescript/no-misused-promises": "off",
    "typescript/no-misused-spread": "off",
    "typescript/no-non-null-assertion": "off",
    "typescript/no-require-imports": "off",
    "typescript/no-unsafe-argument": "off",
    "typescript/no-unsafe-assignment": "off",
    "typescript/no-unsafe-call": "off",
    "typescript/no-unsafe-member-access": "off",
    "typescript/no-unsafe-return": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/require-array-sort-compare": "off",
    "typescript/restrict-template-expressions": "off",
    "typescript/return-await": "off",
    "typescript/switch-exhaustiveness-check": "off",
    "typescript/use-unknown-in-catch-callback-variable": "off",
    "unicorn/catch-error-name": "off",
    "unicorn/consistent-function-scoping": "off",
    "unicorn/no-array-fill-with-reference-type": "off",
    "unicorn/no-hex-escape": "off",
    "unicorn/numeric-separators-style": "off",
    "unicorn/prefer-array-some": "off",
    "unicorn/prefer-at": "off",
    "unicorn/prefer-import-meta-properties": "off",
    "unicorn/prefer-number-properties": "off",
    "unicorn/prefer-set-has": "off",
    "unicorn/prefer-single-call": "off",
    "unicorn/prefer-string-raw": "off",
    "unicorn/prefer-string-replace-all": "off",
    "unicorn/prefer-structured-clone": "off",
    "unicorn/text-encoding-identifier-case": "off",
  },
  options: {
    // The inherited preset enables typeAware through its own options, which
    // would run type-aware rules (e.g. await-thenable, only-throw-error) as
    // errors before the rule-by-rule review. Keep every type-aware rule inert
    // until that review enables it individually.
    typeAware: false,
    // Workspace checks remain the compiler gate during this migration.
    typeCheck: false,
    reportUnusedDisableDirectives: "off",
  },
  overrides: [
    {
      files: ["external_plugins/pstack/skills/statechart/scripts/**/*.{ts,mjs}"],
      rules: {
        // Upstream Shape models chart geometry; decoder tables intentionally accept dynamic keys.
        "anti-slop/no-shape-in-symbol-names": "off",
        "anti-slop/no-known-value-widening": "off",
      },
    },
    {
      files: [
        "**/*client.{ts,tsx,js,mjs,cjs}",
        "**/*loader.{ts,tsx,js,mjs,cjs}",
        "**/*reader.{ts,tsx,js,mjs,cjs}",
        "**/*parser.{ts,tsx,js,mjs,cjs}",
        "**/providers/**/*.{ts,tsx,js,mjs,cjs}",
        "**/jsonl.{ts,tsx,js,mjs,cjs}",
        "**/state.{ts,tsx,js,mjs,cjs}",
      ],
      rules: {
        "anti-slop/no-runtime-typeof": ["error", { allowInTypeGuards: true }],
      },
    },
    {
      files: ["**/skills/**/scripts/**/*.{js,mjs,cjs,ts,mts,cts}"],
      rules: {
        "anti-slop/no-runtime-typeof": "off",
        "anti-slop/no-unknown-parameters": "off",
        "quality/no-unknown-returns": "off",
        "quality/no-unsafe-dictionary-type": "off",
      },
    },
    {
      // The preset enables no-floating-promises through an override for these
      // files, which takes precedence over this config's top-level rule. Keep
      // the migration baseline off until the findings are reviewed.
      files: ["**/*.{ts,tsx,mts,cts}"],
      rules: {
        "typescript/no-floating-promises": "off",
      },
    },
  ],
});
