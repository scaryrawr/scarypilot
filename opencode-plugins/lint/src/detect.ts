import { accessSync, constants, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

export type LinterId =
  | "biome"
  | "blood-lint"
  | "bun-lint"
  | "cargo-clippy"
  | "clang-tidy"
  | "go-vet"
  | "golangci-lint"
  | "oxlint"
  | "ruff"
  | "shellcheck";

export interface LinterCommand {
  readonly id: LinterId;
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

export interface DetectionContext {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly home?: string;
}

const PackageManifestSchema = Type.Object(
  {
    scripts: Type.Optional(Type.Record(Type.String(), Type.String())),
    dependencies: Type.Optional(Type.Record(Type.String(), Type.String())),
    devDependencies: Type.Optional(Type.Record(Type.String(), Type.String())),
    optionalDependencies: Type.Optional(Type.Record(Type.String(), Type.String())),
    peerDependencies: Type.Optional(Type.Record(Type.String(), Type.String())),
  },
  { additionalProperties: true },
);

type PackageManifest = Static<typeof PackageManifestSchema>;

const CompileCommandSchema = Type.Object(
  {
    file: Type.String({ minLength: 1 }),
    directory: Type.Optional(Type.String()),
  },
  { additionalProperties: true },
);

const OXLINT_CONFIG_FILES = [
  ".oxlintrc",
  ".oxlintrc.json",
  "oxlint.json",
  "oxlint.config.cjs",
  "oxlint.config.cts",
  "oxlint.config.js",
  "oxlint.config.json",
  "oxlint.config.mjs",
  "oxlint.config.mts",
  "oxlint.config.ts",
];

const BIOME_CONFIG_FILES = ["biome.json", "biome.jsonc"];

const RUFF_CONFIG_FILES = [".ruff.toml", "ruff.toml"];

const GOLANGCI_CONFIG_FILES = [
  ".golangci.json",
  ".golangci.toml",
  ".golangci.yaml",
  ".golangci.yml",
  "golangci.json",
  "golangci.toml",
  "golangci.yaml",
  "golangci.yml",
];

const LINT_SCRIPT_NAMES = ["lint", "lint:check", "lint:ci", "check:lint"];

const PYTHON_PROJECT_FILES = [
  "Pipfile",
  "Pipfile.lock",
  "poetry.lock",
  "pyproject.toml",
  "setup.cfg",
  "setup.py",
  "tox.ini",
  "uv.lock",
];

const PYTHON_EXTENSIONS = new Set([".py", ".pyi"]);
const SHELL_EXTENSIONS = new Set([".bash", ".dash", ".ksh", ".sh"]);
const CPP_SOURCE_EXTENSIONS = new Set([".c", ".cc", ".cpp", ".cxx", ".c++", ".m", ".mm"]);
const CPP_HEADER_EXTENSIONS = new Set([".h", ".hh", ".hpp", ".hxx"]);

const IGNORED_DIRECTORIES = new Set([
  ".cache",
  ".eggs",
  ".git",
  ".mypy_cache",
  ".next",
  ".nox",
  ".nuxt",
  ".pytest_cache",
  ".ruff_cache",
  ".tox",
  ".turbo",
  ".venv",
  "__pycache__",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "target",
  "third_party",
  "vendor",
  "venv",
]);

const MAX_PROJECT_FILES = 200;
const MAX_SCAN_DEPTH = 8;
const MAX_SCAN_DIRECTORIES = 2000;

const SKIPPED_DIRECTORIES = new Set(
  [
    "/Applications",
    "/Library",
    "/System",
    "/bin",
    "/boot",
    "/dev",
    "/etc",
    "/home",
    "/lib",
    "/lib64",
    "/media",
    "/mnt",
    "/opt",
    "/private",
    "/private/etc",
    "/private/tmp",
    "/private/var",
    "/proc",
    "/root",
    "/run",
    "/sbin",
    "/srv",
    "/sys",
    "/tmp",
    "/usr",
    "/var",
    "/Volumes",
    "/Users",
    path.resolve(tmpdir()),
  ].map((directory) => path.resolve(directory)),
);

function readPackageManifest(root: string): PackageManifest | null {
  const file = path.join(root, "package.json");

  if (!existsSync(file)) return null;

  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));

    return Value.Check(PackageManifestSchema, parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readOptionalText(file: string): string | null {
  if (!existsSync(file)) return null;

  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function readScripts(manifest: PackageManifest | null) {
  return manifest?.scripts ?? {};
}

function hasDependency(manifest: PackageManifest, name: string) {
  for (const group of [
    manifest.dependencies,
    manifest.devDependencies,
    manifest.optionalDependencies,
  ]) {
    if (group && Object.hasOwn(group, name)) return true;
  }

  return false;
}

function isExecutableFile(file: string) {
  try {
    if (!statSync(file).isFile()) return false;

    if (process.platform !== "win32") accessSync(file, constants.X_OK);

    return true;
  } catch {
    return false;
  }
}

function environmentPath(env: Readonly<Record<string, string | undefined>>) {
  return env.PATH ?? env.Path ?? env.path ?? "";
}

function findExecutable(
  name: string,
  env: Readonly<Record<string, string | undefined>>,
): string | null {
  if (name.includes("/") || name.includes("\\")) {
    return isExecutableFile(name) ? name : null;
  }

  const extensions =
    process.platform === "win32"
      ? (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM")
          .split(";")
          .filter((extension) => extension.length > 0)
          .map((extension) => extension.toLowerCase())
      : [""];

  for (const directory of environmentPath(env).split(path.delimiter)) {
    if (!directory) continue;

    for (const extension of extensions) {
      const filename =
        extension && !name.toLowerCase().endsWith(extension) ? `${name}${extension}` : name;

      const candidate = path.join(directory, filename);

      if (isExecutableFile(candidate)) return candidate;
    }
  }

  return null;
}

function resolveLocalBinary(root: string, name: string) {
  const binaries = process.platform === "win32" ? [`${name}.cmd`, `${name}.exe`, name] : [name];

  for (const binary of binaries) {
    const candidate = path.join(root, "node_modules", ".bin", binary);

    if (isExecutableFile(candidate)) return candidate;
  }

  return name;
}

function localVenvBinary(root: string, name: string) {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(root, ".venv", "Scripts", `${name}.exe`),
          path.join(root, ".venv", "Scripts", `${name}.cmd`),
        ]
      : [path.join(root, ".venv", "bin", name)];

  for (const candidate of candidates) {
    if (isExecutableFile(candidate)) return candidate;
  }

  return null;
}

function findProjectFiles(
  root: string,
  extensions: ReadonlySet<string>,
  maxFiles: number,
): string[] {
  const files: string[] = [];
  const pending = [{ directory: root, depth: 0 }];
  let visited = 0;

  while (pending.length > 0 && visited < MAX_SCAN_DIRECTORIES && files.length < maxFiles) {
    const current = pending.shift();

    if (!current) break;

    visited++;

    let entries;

    try {
      entries = readdirSync(current.directory, { withFileTypes: true });
    } catch {
      continue;
    }

    entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      const absolute = path.join(current.directory, entry.name);

      if (entry.isDirectory()) {
        if (
          current.depth >= MAX_SCAN_DEPTH ||
          entry.name.startsWith(".") ||
          IGNORED_DIRECTORIES.has(entry.name)
        ) {
          continue;
        }

        pending.push({ directory: absolute, depth: current.depth + 1 });
        continue;
      }

      if (!entry.isFile()) continue;

      if (!extensions.has(path.extname(entry.name).toLowerCase())) continue;
      files.push(absolute);

      if (files.length >= maxFiles) break;
    }
  }

  return files.sort();
}

function hasProjectFile(root: string, extensions: ReadonlySet<string>) {
  return findProjectFiles(root, extensions, 1).length > 0;
}

function hasOxlintConfig(root: string) {
  return OXLINT_CONFIG_FILES.some((file) => existsSync(path.join(root, file)));
}

function hasBiomeConfig(root: string) {
  return BIOME_CONFIG_FILES.some((file) => existsSync(path.join(root, file)));
}

function hasGolangciConfig(root: string) {
  return GOLANGCI_CONFIG_FILES.some((file) => existsSync(path.join(root, file)));
}

function javascriptLinters(
  root: string,
  manifest: PackageManifest | null,
  context: DetectionContext,
): LinterCommand[] {
  let scriptPlan: LinterCommand | null = null;

  if (manifest) {
    const scripts = readScripts(manifest);

    const script = LINT_SCRIPT_NAMES.find((name) => {
      const body: string | undefined = scripts[name];

      return body !== undefined && body.trim().length > 0;
    });

    if (script) {
      scriptPlan = {
        id: "bun-lint",
        label: `bun lint (${script})`,
        command: "bun",
        args: ["run", script],
        cwd: root,
      };

      if (findExecutable("bun", context.env ?? process.env)) return [scriptPlan];
    }
  }

  const linters: LinterCommand[] = [];

  if (hasOxlintConfig(root) || (manifest && hasDependency(manifest, "oxlint"))) {
    linters.push({
      id: "oxlint",
      label: "oxlint",
      command: resolveLocalBinary(root, "oxlint"),
      args: ["."],
      cwd: root,
    });
  }

  if (
    hasBiomeConfig(root) ||
    (manifest && (hasDependency(manifest, "@biomejs/biome") || hasDependency(manifest, "biome")))
  ) {
    linters.push({
      id: "biome",
      label: "biome",
      command: resolveLocalBinary(root, "biome"),
      args: ["lint", "."],
      cwd: root,
    });
  }

  if (linters.length > 0) return linters;

  return scriptPlan ? [scriptPlan] : [];
}

function pythonRequirementFiles(root: string) {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^requirements.*\.txt$/iu.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch {
    // The directory may have disappeared or be unreadable.
    return [];
  }
}

function hasPythonProject(root: string) {
  if (PYTHON_PROJECT_FILES.some((file) => existsSync(path.join(root, file)))) return true;

  if (pythonRequirementFiles(root).length > 0) return true;

  return hasProjectFile(root, PYTHON_EXTENSIONS);
}

function requirementsDeclareRuff(root: string) {
  for (const file of pythonRequirementFiles(root)) {
    const contents = readOptionalText(path.join(root, file));

    if (contents === null) continue;

    for (const line of contents.split(/\r?\n/u)) {
      const requirement = line.replace(/#.*$/u, "").trim();

      if (/^ruff(?:\s*\[[^\]]*\])?\s*(?:$|[<>=!~;@])/iu.test(requirement)) return true;
    }
  }

  return false;
}

function hasRuffDeclaration(root: string, pyproject: string | null) {
  if (RUFF_CONFIG_FILES.some((file) => existsSync(path.join(root, file)))) return true;

  if (requirementsDeclareRuff(root)) return true;

  if (pyproject === null) return false;
  const stripped = pyproject.replace(/#.*$/gmu, "");

  if (/^\s*\[tool\.ruff(?:\]|\.)/mu.test(stripped)) return true;

  return (
    /^\s*\[(?:project(?:\.optional-dependencies)?|dependency-groups|tool\.uv)\]/mu.test(stripped) &&
    /(?:^|[\s[,])["']?ruff(?:["']|[<>=!~[\s,]|$)/mu.test(stripped)
  );
}

function ruffLinter(root: string, context: DetectionContext): LinterCommand | null {
  const pyproject = readOptionalText(path.join(root, "pyproject.toml"));
  const declared = hasRuffDeclaration(root, pyproject);

  if (!declared && !hasPythonProject(root)) return null;

  const args = ["check", "--no-fix", "."];
  const local = localVenvBinary(root, "ruff");

  if (local) {
    return { id: "ruff", label: "ruff", command: local, args, cwd: root };
  }

  const env = context.env ?? process.env;

  if (findExecutable("ruff", env)) {
    return { id: "ruff", label: "ruff", command: "ruff", args, cwd: root };
  }

  if (findExecutable("uvx", env)) {
    return {
      id: "ruff",
      label: "ruff",
      command: "uvx",
      args: ["ruff", ...args],
      cwd: root,
    };
  }

  if (findExecutable("uv", env)) {
    return {
      id: "ruff",
      label: "ruff",
      command: "uv",
      args: ["tool", "run", "ruff", ...args],
      cwd: root,
    };
  }

  if (declared) {
    return { id: "ruff", label: "ruff", command: "ruff", args, cwd: root };
  }

  return null;
}

function golangciBinary(root: string, env: Readonly<Record<string, string | undefined>>) {
  const local = path.join(root, "bin", "golangci-lint");

  if (isExecutableFile(local)) return local;

  if (findExecutable("golangci-lint", env)) return "golangci-lint";

  return null;
}

function goLinter(root: string, context: DetectionContext): LinterCommand | null {
  if (!existsSync(path.join(root, "go.mod"))) return null;

  if (hasGolangciConfig(root)) {
    const binary = golangciBinary(root, context.env ?? process.env);

    if (binary) {
      return {
        id: "golangci-lint",
        label: "golangci-lint",
        command: binary,
        args: ["run"],
        cwd: root,
      };
    }
  }

  return {
    id: "go-vet",
    label: "go vet",
    command: "go",
    args: ["vet", "./..."],
    cwd: root,
  };
}

function isInside(root: string, file: string) {
  const relative = path.relative(root, file);

  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

interface CompileDatabase {
  readonly directory: string;
  readonly files: readonly string[];
}

function parseCompileCommands(
  root: string,
  databaseDirectory: string,
  file: string,
): string[] | null {
  let parsed: unknown;

  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }

  if (!Array.isArray(parsed)) return null;

  const files = new Set<string>();

  for (const entry of parsed) {
    if (!Value.Check(CompileCommandSchema, entry)) continue;
    const sourceFile = entry.file;
    const directory = entry.directory;

    const base =
      directory !== undefined && path.isAbsolute(directory) ? directory : databaseDirectory;

    const absolute = path.resolve(base, sourceFile);

    if (!isInside(root, absolute) || !existsSync(absolute)) continue;
    files.add(absolute);
  }

  return [...files].sort();
}

function findCompileDatabase(root: string): CompileDatabase | null {
  const candidates = [
    { directory: root, file: path.join(root, "compile_commands.json") },
    {
      directory: path.join(root, "build"),
      file: path.join(root, "build", "compile_commands.json"),
    },
  ];

  for (const candidate of candidates) {
    if (!existsSync(candidate.file)) continue;
    const files = parseCompileCommands(root, candidate.directory, candidate.file);

    if (files && files.length > 0) return { directory: candidate.directory, files };
  }

  return null;
}

function scanCppFiles(root: string) {
  const sources = findProjectFiles(root, CPP_SOURCE_EXTENSIONS, MAX_PROJECT_FILES);

  if (sources.length > 0) return sources;

  return findProjectFiles(root, CPP_HEADER_EXTENSIONS, MAX_PROJECT_FILES);
}

function displayRelative(root: string, file: string) {
  const relative = path.relative(root, file).split(path.sep).join("/");

  return relative.startsWith("-") ? `./${relative}` : relative;
}

function clangTidyLinter(root: string): LinterCommand | null {
  const database = findCompileDatabase(root);
  const hasConfig = existsSync(path.join(root, ".clang-tidy"));

  if (!database && !hasConfig) return null;

  const files = database ? database.files : scanCppFiles(root);

  if (files.length === 0) return null;

  const args = ["--warnings-as-errors=*"];

  if (database) args.push("-p", database.directory);

  for (const file of files) args.push(displayRelative(root, file));

  return {
    id: "clang-tidy",
    label: "clang-tidy",
    command: "clang-tidy",
    args,
    cwd: root,
  };
}

function cargoLinter(root: string): LinterCommand | null {
  if (!existsSync(path.join(root, "Cargo.toml"))) return null;

  const args = ["clippy"];

  if (existsSync(path.join(root, "Cargo.lock"))) args.push("--locked");
  args.push("--all-targets", "--", "-D", "warnings");

  return {
    id: "cargo-clippy",
    label: "cargo clippy",
    command: "cargo",
    args,
    cwd: root,
  };
}

function bloodLinter(root: string): LinterCommand | null {
  if (
    !existsSync(path.join(root, "package.blood")) &&
    !existsSync(path.join(root, "workspace.blood"))
  ) {
    return null;
  }

  return {
    id: "blood-lint",
    label: "blood lint",
    command: "blood",
    args: ["lint"],
    cwd: root,
  };
}

function shellcheckLinter(root: string): LinterCommand | null {
  if (!existsSync(path.join(root, ".shellcheckrc"))) return null;

  const files = findProjectFiles(root, SHELL_EXTENSIONS, MAX_PROJECT_FILES);

  if (files.length === 0) return null;

  return {
    id: "shellcheck",
    label: "shellcheck",
    command: "shellcheck",
    args: files.map((file) => displayRelative(root, file)),
    cwd: root,
  };
}

function isBroadDirectory(directory: string, home: string) {
  if (path.dirname(directory) === directory) return true;

  const normalizedHome = path.resolve(home);

  const relativeToHome = path.relative(directory, normalizedHome);

  // path.relative yields "" when home is the directory itself, an absolute
  // path when it sits on a different drive, and a ".."-prefixed path when home
  // lies outside the directory; any other result means home is contained.
  const containsHome =
    relativeToHome !== ".." &&
    !relativeToHome.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativeToHome);

  if (containsHome) return true;

  const homeParent = path.dirname(normalizedHome);

  if (path.dirname(homeParent) !== homeParent && path.dirname(directory) === homeParent) {
    return true;
  }

  return SKIPPED_DIRECTORIES.has(directory);
}

// Detection is intentionally rooted at the session directory. Walking into parent
// repositories makes a globally enabled plugin run the wrong project's linters.
export function detectLinters(root: string, context: DetectionContext = {}): LinterCommand[] {
  const project = path.resolve(root);

  if (isBroadDirectory(project, context.home ?? homedir())) return [];

  const manifest = readPackageManifest(project);

  const linters = [
    ...javascriptLinters(project, manifest, context),
    ruffLinter(project, context),
    goLinter(project, context),
    cargoLinter(project),
    bloodLinter(project),
    clangTidyLinter(project),
    shellcheckLinter(project),
  ];

  return linters.filter((linter): linter is LinterCommand => linter !== null);
}
