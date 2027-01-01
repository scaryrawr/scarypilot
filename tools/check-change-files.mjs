import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(import.meta.dirname, "..");

const sharedSourceOwners = [
  {
    prefix: "shared/local-llm/",
    packageDirectories: ["opencode-plugins/local-llm", "pi-plugins/local-llm"],
  },
  {
    prefix: "plugins/anti-slop/",
    packageDirectories: ["opencode-plugins/anti-slop", "pi-plugins/anti-slop"],
  },
  {
    prefix: "tools/oxlint/anti-slop/",
    packageDirectories: ["opencode-plugins/anti-slop", "pi-plugins/anti-slop"],
  },
];

export function affectedPackageDirectories(changedFiles) {
  const directories = new Set();

  for (const file of changedFiles) {
    for (const source of sharedSourceOwners) {
      if (file.startsWith(source.prefix)) {
        for (const directory of source.packageDirectories) {
          directories.add(directory);
        }
      }
    }
  }

  return [...directories].sort();
}

function gitLines(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function targetRef() {
  const base = process.env.GITHUB_BASE_REF;
  const candidates = base ? [`origin/${base}`, base] : ["origin/main", "main"];

  for (const ref of candidates) {
    const result = spawnSync("git", ["rev-parse", "--verify", ref], {
      cwd: root,
      stdio: "ignore",
    });

    if (result.status === 0) return ref;
  }

  throw new Error("Could not find the PR base branch; fetch it first.");
}

function changedFiles() {
  const files = new Set();
  const target = targetRef();

  const commands = [
    ["diff", "--name-only", `${target}...HEAD`],
    ["diff", "--name-only"],
    ["diff", "--cached", "--name-only"],
    ["ls-files", "--others", "--exclude-standard"],
  ];

  for (const command of commands) {
    for (const file of gitLines(command)) {
      files.add(file);
    }
  }

  return [...files];
}

function newChangeFiles() {
  const files = new Set();
  const target = targetRef();

  const commands = [
    ["diff", "--name-only", "--diff-filter=A", `${target}...HEAD`, "--", "change"],
    ["diff", "--cached", "--name-only", "--diff-filter=A", "--", "change"],
    ["ls-files", "--others", "--exclude-standard", "change"],
  ];

  for (const command of commands) {
    for (const file of gitLines(command)) {
      if (file.startsWith("change/") && file.endsWith(".json")) {
        files.add(file);
      }
    }
  }

  return [...files];
}

function changeFilePackageNames(files) {
  const names = new Set();

  for (const file of files) {
    const data = JSON.parse(readFileSync(path.join(root, file), "utf8"));
    const changes = Array.isArray(data.changes) ? data.changes : [data];

    for (const change of changes) {
      if (change.packageName) names.add(change.packageName);
    }
  }

  return names;
}

function packageNames(directories) {
  return directories.map((directory) => {
    const manifestPath = path.join(root, directory, "package.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

    return manifest.name;
  });
}

function runBeachball(args) {
  const result = spawnSync("bunx", ["beachball", ...args], {
    cwd: root,
    stdio: "inherit",
  });

  if (result.error) throw result.error;

  return result.status ?? 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    const forwardedArgs = process.argv.slice(2);
    const branchArgs = ["--branch", targetRef()];
    const directStatus = runBeachball(["check", ...branchArgs, ...forwardedArgs]);

    if (directStatus !== 0) {
      process.exitCode = directStatus;
    } else {
      // Beachball only maps changed files inside package directories. Shared
      // sources need an explicit package check as well.
      const directories = affectedPackageDirectories(changedFiles());

      if (directories.length > 0) {
        const availablePackages = changeFilePackageNames(newChangeFiles());

        const missingPackages = packageNames(directories).filter(
          (name) => !availablePackages.has(name),
        );

        if (missingPackages.length > 0) {
          console.error("Change files are needed for shared source changes:");

          for (const name of missingPackages) {
            console.error(`  • ${name}`);
          }

          console.error('Run "bun run change -- --package <package-name>" for each package.');
          process.exitCode = 1;
        }
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
