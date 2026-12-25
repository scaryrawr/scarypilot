import assert from "node:assert/strict";
import test from "node:test";
import { importSpecifiers } from "./check-extension-bundles.mjs";

test("bundle import scan finds static, side-effect, and dynamic specifiers", () => {
  const source = [
    'import { a } from "static-pkg";',
    'export * from "./local.mjs";',
    'import "side-effect";',
    "import'minified-side-effect';",
    'const lazy = await import ( "dynamic-pkg" );',
    'import{b}from"node:fs";',
    'const text = "reimport";',
  ].join("\n");

  assert.deepEqual(importSpecifiers(source), [
    "static-pkg",
    "./local.mjs",
    "side-effect",
    "minified-side-effect",
    "dynamic-pkg",
    "node:fs",
  ]);
});

test("bundle import scan ignores imports inside comments, strings, templates, and regexes", () => {
  const source = [
    '// import "line-comment"',
    "/* import 'block-comment' */",
    "const single = 'import \"single-quoted\"';",
    "const double = \"import 'double-quoted' from 'x'\";",
    'const template = `import "template" ${value} from "tail"`;',
    'const nested = `${`import "nested"`}`;',
    'const pattern = /import "regex"[/]/g;',
    "const ratio = a / b; const meta = import.meta.url;",
    'loader.import("method-call");',
    'import "after-tricky-code";',
  ].join("\n");

  assert.deepEqual(importSpecifiers(source), ["after-tricky-code"]);
});
