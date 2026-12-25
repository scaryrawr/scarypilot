import { existsSync } from "node:fs";
import { createRequire } from "node:module";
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

const importKinds = new Set(["import-statement", "dynamic-import"]);

// Package builds install only their own dependencies, so prefer the caller's esbuild over the repository's.
export async function loadEsbuild(directories = [process.cwd(), root]) {
  for (const directory of directories) {
    let resolved;

    try {
      resolved = createRequire(path.join(directory, "package.json")).resolve("esbuild");
    } catch (error) {
      if (error?.code !== "MODULE_NOT_FOUND") throw error;

      continue;
    }

    return import(pathToFileURL(resolved).href);
  }

  throw new Error(
    `esbuild is required to scan bundle imports; install it in ${directories.join(" or ")}`,
  );
}

// Parses with esbuild so comments, strings, templates, and regexes never look like imports.
export async function importSpecifiers(source, esbuild) {
  const { build } = esbuild ?? (await loadEsbuild());

  const result = await build({
    stdin: { contents: source, sourcefile: "bundle.mjs", loader: "js" },
    bundle: true,
    write: false,
    metafile: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
    plugins: [
      {
        name: "external-imports",
        setup(context) {
          context.onResolve({ filter: /.*/ }, ({ kind, path: specifier }) =>
            kind === "entry-point" ? undefined : { path: specifier, external: true },
          );
        },
      },
    ],
  });

  const imports = result.metafile.inputs["bundle.mjs"].imports.filter((entry) =>
    importKinds.has(entry.kind),
  );

  return [...new Set(imports.map((entry) => entry.path))].sort();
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

      for (const specifier of await importSpecifiers(source)) {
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
