# npm staged publishing

The Pi and OpenCode workspace packages can be released from GitHub Actions using
[npm trusted publishing](https://docs.npmjs.com/trusted-publishers). This uses
GitHub OIDC to give npm a short-lived, workflow-specific credential. The workflow
does not use `NPM_TOKEN`, `NODE_AUTH_TOKEN`, or an npm secret.

Releases use `npm stage publish`, not direct `npm publish`. A GitHub environment
approval and a maintainer's npm approval with 2FA are both required before a
version becomes publicly available.

## Packages

The workflow covers these workspace packages:

| Area | Packages |
| --- | --- |
| OpenCode | `@scaryrawr/opencode-anti-slop`, `@scaryrawr/opencode-cua-driver`, `@scaryrawr/opencode-lint`, `@scaryrawr/opencode-local-llm`, `@scaryrawr/opencode-permissions`, `@scaryrawr/opencode-safari` |
| Pi | `@scaryrawr/pi-anti-slop`, `@scaryrawr/pi-local-llm`, `@scaryrawr/pi-mxc`, `@scaryrawr/pi-webfetch` |

Every package manifest has the canonical repository metadata needed for npm
provenance:

```json
"repository": {
  "type": "git",
  "url": "git+https://github.com/scaryrawr/scarypilot.git"
}
```

## One-time npm bootstrap

npm trusted publishing is configured **per package**, and npm requires the
package to exist before a trusted publisher can be attached to it. Ensure your
npm account or organization has publish access to `@scaryrawr`. If a package is
new, a maintainer must first create its npm package record using their own
2FA-authenticated npm login. This is a one-time bootstrap step; do not put an
npm token in the repository or GitHub Actions.

A maintainer can publish the initial version once from a local npm login. The
first manually published version will not have CI provenance; subsequent
releases from the workflow will. Alternatively, create a minimal placeholder
package and then use the staged workflow for the real release. Avoid leaving a
placeholder as the package's `latest` version.

The repository's Bun-only `devEngines` setting can make npm commands fail when
run from the workspace root. Run npm from an empty directory outside the
repository and pass the package directory explicitly, for example:

```sh
npm publish --access public --registry=https://registry.npmjs.org/ /absolute/path/to/package
```

Use the npm website or a local 2FA-authenticated login for this bootstrap step.
Do not create a CI token as a workaround.

## Configure trusted publishing

For each package, open its npm package **Settings → Trusted publishing** and
choose **GitHub Actions**. Use these exact values:

| Field | Value |
| --- | --- |
| Organization or user | `scaryrawr` |
| Repository | `scarypilot` |
| Workflow filename | `npm-publish.yml` |
| Environment | `npm-publish` |
| Allowed actions | `npm stage publish` only |

Do not enable direct `npm publish` for this trusted publisher. The equivalent
npm CLI command is:

```sh
npm trust github @scaryrawr/opencode-local-llm \
  --file npm-publish.yml \
  --repo scaryrawr/scarypilot \
  --env npm-publish \
  --allow-stage-publish
```

Replace the package name for each package. The npm CLI must be recent enough for
trusted publishing and staged publishing (npm 11.15 or newer), and the npm
account must have 2FA enabled. The workflow uses Node.js 24 and its bundled npm.

## Protect the GitHub environment

In GitHub, create the `npm-publish` environment under **Settings → Environments**.
Configure it with:

- **Required reviewers:** at least one trusted maintainer.
- **Deployment branches or tags:** restrict releases to `main` (or your protected
  release branch). The workflow also refuses to stage from any other ref.

The `verify` job has only `contents: read`. The `stage` job alone has
`id-token: write`, runs in `npm-publish`, and is serialized so concurrent release
runs cannot race each other.

## Make a release

1. Bump the affected package's `package.json` version using SemVer.
2. Merge the change to `main` and wait for the normal CI checks.
3. In GitHub Actions, choose **npm staged publishing → Run workflow**, select
   `main`, and choose the package to stage.
4. Review the verification job, including its npm tarball dry run, and approve
   the `npm-publish` environment when prompted.
5. The workflow stages the package with OIDC. A maintainer then reviews the
   staged version on npm and approves it with 2FA.
6. Confirm the package page shows the npm provenance attestation. Trusted
   publishing generates provenance automatically; no `--provenance` flag or
   token is needed.

Pull requests and pushes to `main` only validate package metadata and workflow
choices. They never stage a package. Manual dispatch is the only staging trigger.

## Validation and adding packages

Run the release metadata tests directly with:

```sh
node --test tools/npm-publish.test.mjs
```

A manual release also runs the workspace type checks, build, tests, lint, a
committed-bundle freshness check, and an npm staged-publish dry run. The dry run
inspects the exact tarball without publishing it.

When adding a package, add its manifest, add its choice to
`.github/workflows/npm-publish.yml`, and update `expectedNames` in
`tools/npm-publish.test.mjs`. The tests keep the inventory, scopes, repository
metadata, and dispatch choices aligned.

See the [npm trusted publishing documentation](https://docs.npmjs.com/trusted-publishers)
and [staged publishing documentation](https://docs.npmjs.com/staged-publishing)
for registry-side details.
