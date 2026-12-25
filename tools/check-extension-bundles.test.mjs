import assert from "node:assert/strict";
import test from "node:test";
import { importSpecifiers } from "./check-extension-bundles.mjs";

test("bundle import scan finds static, side-effect, re-export, and dynamic specifiers", async () => {
  const source = [
    'import "first-side-effect";',
    'import { a } from "static-pkg";',
    'export * from "./local.mjs";',
    'import "side-effect";',
    "import'minified-side-effect';",
    'const lazy = await import ( "dynamic-pkg" );',
    'import{b}from"node:fs";',
    'const text = "reimport";',
  ].join("\n");

  assert.deepEqual(await importSpecifiers(source), [
    "./local.mjs",
    "dynamic-pkg",
    "first-side-effect",
    "minified-side-effect",
    "node:fs",
    "side-effect",
    "static-pkg",
  ]);
  assert.deepEqual(await importSpecifiers('import("first-dynamic");'), ["first-dynamic"]);
});

test("bundle import scan ignores imports inside comments, strings, templates, and regexes", async () => {
  const source = [
    '// import "line-comment"',
    "/* import 'block-comment' */",
    "const single = 'import \"single-quoted\"';",
    "const double = \"import 'double-quoted' from 'x'\";",
    'const template = `import "template" ${value} from "tail"`;',
    'const nested = `${`import "nested"`}`;',
    'const interpolatedRegex = `${/import "interpolated"/.source}`;',
    'const pattern = /import "regex"[/]/g;',
    "const ratio = a / b; const meta = import.meta.url;",
    'loader.import("method-call");',
    'if (ok) /import "phantom"/.test(value);',
    'while (x) /import "loop"/g.exec(y);',
    'for (const item of list) /import "for-body"/.test(item);',
    'import "after-tricky-code";',
    'const postfix = count++ / scale; import "after-postfix";',
    'const fall = items[0]-- / 2; const call = f() / 3; import "after-division";',
    'const member = obj.return / 2; import "after-member"; const optional = obj?.typeof / 2;',
    'import "after-optional-member";',
    'const objectRatio = {} / scale; import "after-object-literal"; const end = 1 / 2;',
  ].join("\n");

  assert.deepEqual(await importSpecifiers(source), [
    "after-division",
    "after-member",
    "after-object-literal",
    "after-optional-member",
    "after-postfix",
    "after-tricky-code",
  ]);
});
