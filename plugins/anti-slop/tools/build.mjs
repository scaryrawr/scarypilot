import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const options = {
  absWorkingDir: fileURLToPath(new URL("../../../", import.meta.url)),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  legalComments: "inline",
};

const entries = [
  ["anti-slop", "../../../tools/oxlint/anti-slop/index.ts"],
  ["anti-slop-effect", "../../../tools/oxlint/anti-slop/effect/index.ts"],
];

for (const [name, source] of entries) {
  await build({
    ...options,
    entryPoints: [fileURLToPath(new URL(source, import.meta.url))],
    outfile: fileURLToPath(new URL(`../dist/${name}.mjs`, import.meta.url)),
  });
}

const require = createRequire(import.meta.url);
const diffRoot = path.dirname(require.resolve("diff/package.json"));
const license = await readFile(path.join(diffRoot, "LICENSE"), "utf8");

await build({
  ...options,
  stdin: {
    contents: 'export { diffArrays } from "diff";',
    resolveDir: import.meta.dirname,
    sourcefile: "diff-arrays.mjs",
  },
  outfile: fileURLToPath(new URL("../dist/diff-arrays.mjs", import.meta.url)),
  banner: { js: `/*! jsdiff\n${license.trimEnd()}\n*/` },
});
