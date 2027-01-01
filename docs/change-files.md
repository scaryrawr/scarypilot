# Package change files

Publishable OpenCode and Pi packages use [beachball](https://microsoft.github.io/beachball/)
change files to record the intended semantic-version impact of a change. The
`Package change files` GitHub Actions workflow runs the same check as
`bun run checkchange` on every pull request. The check compares against the
PR's base branch, which is `main` for normal pull requests.

The scope is `opencode-plugins/*` and `pi-plugins/*`, excluding
`pi-plugins/copilot` until its removal is merged. Private build tooling and
unrelated plugins are not included.

## Contributor workflow

After making and committing package changes, run:

```sh
bun run change
```

Choose the change type and description when prompted. For a non-interactive
change, provide both values:

```sh
bun run change -- --type patch --message "Fix package initialization"
```

The configuration sets `commit: false`, so beachball stages the JSON change
files without creating a commit. Review and commit them with the rest of the
change. Use `none` only for changes that do not affect package consumers, such
as documentation or tests; use the appropriate SemVer change type for shipped
behavior.

Run the complete check locally before opening or updating a PR:

```sh
bun run checkchange
```

In addition to beachball's direct package-directory checks, the wrapper maps
these shared source paths to their affected packages:

- `shared/local-llm/` → OpenCode and Pi local LLM packages
- `plugins/anti-slop/` and `tools/oxlint/anti-slop/` → OpenCode and Pi
  Anti-Slop packages

For a shared-source change, run `bun run change -- --package <package-name>`
for each affected package. The check output lists the required package names;
beachball cannot infer them from files outside package directories.

Repository-only root files, such as `package.json`, `bun.lock`, and CI
configuration, do not by themselves require package change files. Review them
separately when they affect published output.

## Preparing a release

After the change files are merged, run the local-only bump command:

```sh
bun run bump
```

This updates package versions and generates changelogs without publishing to
npm or pushing to git. Review and commit the resulting files in a release PR.
Do not use `beachball publish`: this repository configures both `publish` and
`push` to `false`, and the staged npm publishing workflow remains responsible
for OIDC, environment approval, and maintainer approval.
