# Widget Repository

## Commands

Install dependencies with `npm install`. Build with `npm run build`, which
regenerates `generated/version.txt` from `package.json`. Lint the repository
with `npm run lint`, which runs oxlint. Run the test suite with `npm test`,
which uses `node --test`.

## Rules

- Never edit files under `generated/` by hand. They are build artifacts and
  the build overwrites them.
- The greeting output format must stay exactly as API clients expect.
- Always run `npm test` before opening a pull request.
- Use Node 16 for local development. Newer Node versions are not supported.
- Keep modules focused and prefer small functions over large ones.
- The greeting format is a public client contract. Coordinate any format
  change with the mobile team before merging.

## Architecture

`src/index.js` is the entrypoint and exports a single `greet(name)` function
that returns `Hello, <name>!`. The `test/` directory holds the suite.
`generated/version.txt` records the packaged version and is produced by the
build.
