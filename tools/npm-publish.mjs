import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const expectedRepository = {
  type: "git",
  url: "git+https://github.com/scaryrawr/scarypilot.git",
};

const root = path.resolve(import.meta.dirname, "..");
const areas = ["opencode-plugins", "pi-plugins"];

function parseManifest(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- package.json is an external JSON boundary.
  if (manifest === null || typeof manifest !== "object") {
    throw new Error(`${manifestPath}: expected a JSON object`);
  }

  const { name, version } = manifest;

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- validate external fields once at this boundary.
  if (typeof name !== "string" || typeof version !== "string") {
    throw new Error(`${manifestPath}: name and version must be strings`);
  }

  return {
    name,
    version,
    isPrivate: manifest.private === true,
    repository: manifest.repository,
  };
}

export function readPackages(rootDirectory = root) {
  const packages = [];

  for (const area of areas) {
    const areaDirectory = path.join(rootDirectory, area);

    if (!existsSync(areaDirectory)) continue;

    for (const entry of readdirSync(areaDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;

      const packageDirectory = path.join(areaDirectory, entry.name);
      const manifestPath = path.join(packageDirectory, "package.json");

      if (!existsSync(manifestPath)) continue;

      const manifest = parseManifest(manifestPath);
      packages.push({
        ...manifest,
        directory: path.relative(rootDirectory, packageDirectory).split(path.sep).join("/"),
      });
    }
  }

  return packages.sort((a, b) => a.name.localeCompare(b.name));
}

export function validatePackages(packages) {
  const names = new Set();

  for (const pkg of packages) {
    if (names.has(pkg.name)) throw new Error(`${pkg.name}: duplicate package name`);
    names.add(pkg.name);

    const expectedScope = "@scaryrawr/";

    if (!pkg.name.startsWith(expectedScope)) {
      throw new Error(`${pkg.name}: expected the ${expectedScope} scope for ${pkg.directory}`);
    }

    if (pkg.isPrivate) {
      throw new Error(`${pkg.name}: private packages cannot be staged for public release`);
    }

    if (
      pkg.repository?.type !== expectedRepository.type ||
      pkg.repository?.url !== expectedRepository.url
    ) {
      throw new Error(
        `${pkg.name}: repository must be ${expectedRepository.type} ${expectedRepository.url} for npm provenance`,
      );
    }
  }

  return packages;
}

export function selectPackage(packages, name) {
  const pkg = packages.find((candidate) => candidate.name === name);

  if (!pkg) {
    const choices = packages.map((candidate) => candidate.name).join(", ");
    throw new Error(`Unknown npm package "${name}". Choose one of: ${choices}`);
  }

  return pkg;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    const packages = validatePackages(readPackages());
    const [command, name] = process.argv.slice(2);

    if (command === "list") {
      for (const pkg of packages) console.log(`${pkg.name}@${pkg.version} ${pkg.directory}`);
    } else if (command === "directory" && name) {
      console.log(selectPackage(packages, name).directory);
    } else if (command === "validate") {
      const selected = name ? [selectPackage(packages, name)] : packages;

      for (const pkg of selected) console.log(`validated ${pkg.name}@${pkg.version}`);
    } else {
      throw new Error(
        "Usage: node tools/npm-publish.mjs <list|directory <package>|validate [package>]",
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
