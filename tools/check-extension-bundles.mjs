import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { EOL } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hashBundleFile } from "./bundle-hash.mjs";

const root = path.resolve(import.meta.dirname, "..");

const extensions = [
  "plugins/ado-codespaces/extensions/ado-codespaces",
  "plugins/copilot-autoresearch/extensions/copilot-autoresearch",
  "plugins/digivolution/extensions/digivolution",
  "plugins/omlx-media/extensions/omlx-media",
  "plugins/screen-record/extensions/screen-record",
  "plugins/omlx-decisions/extensions/omlx-decisions",
];

const regexKeywords = new Set([
  "await",
  "case",
  "delete",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield",
]);

const controlKeywords = new Set(["for", "if", "while", "with"]);

// Yields code tokens only, so text inside comments, strings, templates, and regexes is never read as an import.
function* tokens(source) {
  const templateDepths = [];
  const parens = [];
  let depth = 0;
  let previous;
  let index = 0;

  const skipQuoted = (quote) => {
    let value = "";

    for (index++; index < source.length && source[index] !== quote; index++) {
      if (source[index] === "\\") index++;

      value += source[index];
    }

    index++;

    return value;
  };

  const skipTemplateText = () => {
    while (index < source.length) {
      const char = source[index];

      if (char === "\\") {
        index += 2;
      } else if (char === "`") {
        index++;

        return;
      } else if (char === "$" && source[index + 1] === "{") {
        index += 2;
        templateDepths.push(depth);
        depth++;

        return;
      } else {
        index++;
      }
    }
  };

  const keyword = (token, words) =>
    token?.type === "word" && !token.member && words.has(token.value);

  const endsOperand = (token) =>
    token !== undefined &&
    (token.type !== "punctuator" ||
      token.value === "]" ||
      (token.value === ")" && !token.controlHeader)) &&
    !keyword(token, regexKeywords);

  const regexAllowed = () => {
    if (previous === undefined) return true;

    if (previous.type === "word") return keyword(previous, regexKeywords);

    if (previous.type !== "punctuator") return false;

    if (previous.value === ")") return previous.controlHeader;

    return previous.value !== "]" && !previous.postfix;
  };

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (/\s/.test(char)) {
      index++;
    } else if (char === "/" && next === "/") {
      index = source.indexOf("\n", index);

      if (index === -1) index = source.length;
    } else if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);

      index = end === -1 ? source.length : end + 2;
    } else if (char === '"' || char === "'") {
      previous = { type: "string", value: skipQuoted(char) };
      yield previous;
    } else if (char === "`") {
      index++;
      skipTemplateText();
      previous = { type: "template" };
    } else if (char === "/" && regexAllowed()) {
      let inClass = false;

      for (index++; index < source.length; index++) {
        const current = source[index];

        if (current === "\\") index++;
        else if (current === "[") inClass = true;
        else if (current === "]") inClass = false;
        else if (current === "/" && !inClass) break;
      }

      index++;

      while (/[\w$]/.test(source[index] ?? "")) index++;

      previous = { type: "regex" };
    } else if (/[\w$]/.test(char)) {
      const start = index;

      while (/[\w$]/.test(source[index] ?? "")) index++;

      previous = {
        type: "word",
        value: source.slice(start, index),
        member: previous?.type === "punctuator" && previous.value === ".",
      };
      yield previous;
    } else if ((char === "+" || char === "-") && next === char) {
      index += 2;
      previous = { type: "punctuator", value: char + char, postfix: endsOperand(previous) };
      yield previous;
    } else {
      index++;

      if (char === "(") {
        parens.push(keyword(previous, controlKeywords));
      } else if (char === ")") {
        previous = { type: "punctuator", value: char, controlHeader: parens.pop() === true };
        yield previous;
        continue;
      } else if (char === "{") {
        depth++;
      } else if (char === "}") {
        depth--;

        if (templateDepths.at(-1) === depth) {
          templateDepths.pop();
          skipTemplateText();
          previous = { type: "template" };
          continue;
        }
      }

      previous = { type: "punctuator", value: char };
      yield previous;
    }
  }
}

export function importSpecifiers(source) {
  const specifiers = [];
  const recent = [];

  for (const token of tokens(source)) {
    if (token.type === "string") {
      const [before, keyword, paren] = recent.slice(-3);
      const afterKeyword = (word, prior) => word?.type === "word" && prior?.value !== ".";

      if (afterKeyword(paren, keyword) && /^(?:from|import)$/.test(paren.value)) {
        specifiers.push(token.value);
      } else if (
        paren?.value === "(" &&
        afterKeyword(keyword, before) &&
        keyword.value === "import"
      ) {
        specifiers.push(token.value);
      }
    }

    recent.push(token);

    if (recent.length > 3) recent.shift();
  }

  return specifiers;
}

async function main() {
  const [mode = "check", selected] = process.argv.slice(2);

  if (!["check", "write"].includes(mode) || (selected && !extensions.includes(selected))) {
    throw new Error("Usage: node tools/check-extension-bundles.mjs <check|write> [extension path]");
  }

  const discovered = [];

  for (const parent of ["plugins", "external_plugins"]) {
    for (const plugin of await readdir(path.join(root, parent), { withFileTypes: true })) {
      if (!plugin.isDirectory()) continue;

      const extensionRoot = path.join(root, parent, plugin.name, "extensions");

      if (!existsSync(extensionRoot)) continue;

      for (const entry of await readdir(extensionRoot, { withFileTypes: true })) {
        if (
          entry.isDirectory() &&
          existsSync(path.join(extensionRoot, entry.name, "extension.mjs"))
        ) {
          discovered.push(relativePath(root, path.join(extensionRoot, entry.name)));
        }
      }
    }
  }

  const expected = [...extensions];

  if (JSON.stringify(discovered.sort()) !== JSON.stringify(expected.sort())) {
    throw new Error(`Extension inventory changed: expected ${expected}, found ${discovered}`);
  }

  for (const extension of selected ? [selected] : expected) {
    const lock = JSON.parse(
      await readFile(path.join(root, extension, "package-lock.json"), "utf8"),
    );

    const sdk = lock.packages["node_modules/@github/copilot-sdk"];

    for (const [name, version] of Object.entries(sdk.optionalDependencies)) {
      const platform = lock.packages[`node_modules/${name}`];

      if (platform?.version !== version || !platform.resolved || !platform.integrity) {
        throw new Error(
          `${extension}: SDK platform package ${name}@${version} is not fully locked`,
        );
      }
    }
  }

  for (const extension of selected ? [selected] : extensions) {
    const directory = path.join(root, extension);

    const inputs = [
      "extension.mjs",
      "package.json",
      "tsdown.config.mjs",
      ...(await walk(path.join(directory, "src"))).map((file) => path.relative(directory, file)),
    ];

    if (existsSync(path.join(directory, "package-lock.json"))) inputs.push("package-lock.json");

    if (extension === "plugins/screen-record/extensions/screen-record") {
      inputs.push(
        "../../skills/screen-record/scripts/screen-record.mjs",
        "../../skills/screen-record/scripts/windows-enumerate.ps1",
        "../../skills/screen-record/scripts/sapi-narrate.ps1",
      );
    }

    if (extension === "plugins/copilot-autoresearch/extensions/copilot-autoresearch") {
      const { resources } = await import(
        pathToFileURL(path.join(directory, "native", "resources.mjs"))
      );

      const { verifyInstalledResources } = await import(
        pathToFileURL(path.join(directory, "native", "assemble.mjs"))
      );

      const native = await resources();

      inputs.push(...native.inputs);

      for (const file of native.outputs) {
        if (!existsSync(path.join(directory, file))) {
          throw new Error(
            `${extension}: missing native resource ${file}; restore verified Windows artifacts and run npm run build`,
          );
        }
      }

      await verifyInstalledResources();
    }

    const outputs = await walk(path.join(directory, "dist"));

    if (!outputs.length || !outputs.includes(path.join(directory, "dist", "extension.mjs"))) {
      throw new Error(`${extension}: missing dist/extension.mjs; run npm run build`);
    }

    for (const file of outputs.filter((entry) => entry.endsWith(".mjs"))) {
      const source = await readFile(file, "utf8");

      for (const specifier of importSpecifiers(source)) {
        if (
          !specifier.startsWith(".") &&
          !specifier.startsWith("node:") &&
          specifier !== "@github/copilot-sdk" &&
          !specifier.startsWith("@github/copilot-sdk/")
        ) {
          throw new Error(
            `${extension}: ${file} imports unbundled runtime dependency ${specifier}`,
          );
        }
      }
    }

    const manifest = {
      version: 1,
      inputs: await digest(
        inputs.map((file) => path.resolve(directory, file)),
        directory,
      ),
      outputs: await digest(outputs, directory),
    };

    const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
    const manifestPath = path.join(directory, "bundle-manifest.json");

    if (mode === "write") {
      await writeManifest(manifestPath, serialized);
    } else if ((await readFile(manifestPath, "utf8")).replace(/\r\n/g, "\n") !== serialized) {
      throw new Error(
        `${extension}: stale bundle; run npm run build and commit dist/ and bundle-manifest.json`,
      );
    }

    console.log(`${extension}: bundle ${mode === "write" ? "recorded" : "verified"}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });

  const children = await Promise.all(
    entries.map((entry) => {
      const file = path.join(directory, entry.name);

      return entry.isDirectory() ? walk(file) : [file];
    }),
  );

  return children.flat().sort();
}

async function digest(files, directory) {
  return Object.fromEntries(
    await Promise.all(
      files.sort().map(async (file) => [relativePath(directory, file), await hashBundleFile(file)]),
    ),
  );
}

async function writeManifest(file, serialized) {
  let current;

  try {
    current = await readFile(file, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const lineEnding = current === undefined ? EOL : current.includes("\r\n") ? "\r\n" : "\n";

  await writeFile(file, serialized.replace(/\n/g, lineEnding));
}

function relativePath(from, to) {
  return path.relative(from, to).split(path.sep).join("/");
}
