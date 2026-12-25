import { readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { ToolHooks } from "@opencode/plugin/promise/tool";
import { Minimatch } from "minimatch";
import { isDotenv, targetsDotenv } from "./policy.ts";

function resource(root: string, target: string) {
  const relative = path.relative(root, target);

  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    return target;

  return relative.split(path.sep).join("/");
}

// A basename glob in ripgrep applies at every depth. Walk names only, without
// following directory symlinks or using the supplied glob as a filesystem path.
export async function grepTargets(
  input: ToolHooks["execute.before"]["input"],
  directory: string | undefined,
  authorizeExternal: (directory: string) => Promise<void>,
  home = homedir(),
  project = directory,
) {
  if (!input || typeof input !== "object") return [];

  const target = "path" in input && typeof input.path === "string" ? input.path : ".";
  const include = "include" in input && typeof input.include === "string" ? input.include : "";

  // POSIX ripgrep globs use backslash as an escape. Mask escaped glob
  // operators in the precheck so literal stars etc. stay literal. The
  // concrete matcher below still receives the original pattern.
  const pattern = include.replace(/\\./gsu, (escape) => {
    const char = escape.slice(1);

    return "*?[]{}!,\\".includes(char) ? "_" : char;
  });

  const dotenvInclude =
    !include.startsWith("!") &&
    (targetsDotenv(pattern) || (process.platform === "win32" && targetsDotenv(include)));

  // Check lexical normalization before any filesystem access, including for
  // machine paths whose separator may differ from the server's.
  const targetName = path.posix.basename(path.posix.normalize(target.replaceAll("\\", "/")));

  if (!isDotenv(targetName) && !dotenvInclude) return [];

  if (!directory || (/^[^/\\:]+:/u.test(target) && !path.isAbsolute(target))) {
    throw new Error(
      "Cannot verify dotenv grep paths in this environment. Use the native read tool for a specific file.",
    );
  }

  const root = await realpath(directory);

  const expanded =
    target === "~" || target.startsWith("~/") || target.startsWith(`~${path.sep}`)
      ? path.join(home, target.slice(2))
      : target;

  const requestedPath = path.resolve(directory, expanded);
  const absolute = await realpath(requestedPath);
  const file = (await stat(absolute)).isFile();

  const outside = path.isAbsolute(resource(root, absolute));

  if (outside) {
    const projectRoot = project && project !== directory ? await realpath(project) : root;

    if (
      projectRoot === path.parse(projectRoot).root ||
      path.isAbsolute(resource(projectRoot, absolute))
    )
      await authorizeExternal(file ? path.dirname(absolute) : absolute);
  }

  const files = new Set<string>();

  const paths = [
    { base: requestedPath, location: directory },
    { base: absolute, location: root },
  ];

  function authorizeBothPaths(relative: string) {
    for (const { base, location } of paths) {
      const full = path.join(base, relative);

      // Siblings within a worktree can have location-relative deny rules.
      files.add(full);
      files.add(path.relative(location, full).split(path.sep).join("/"));
    }
  }

  if (file) {
    authorizeBothPaths("");

    return [...files];
  }

  if (!dotenvInclude) return [];

  const basenameOnly = !include.includes("/");

  const matcher = new Minimatch(include.replace(/^\.?\//u, ""), {
    dot: true,
    matchBase: basenameOnly,
    noext: true,
    nocomment: true,
    nonegate: true,
    platform: "linux",
  });

  const directories = [absolute];

  for (const current of directories) {
    if (directories.length > 10000)
      throw new Error("Narrow the dotenv search to a smaller directory.");

    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);

      if (entry.isDirectory() && entry.name !== ".git") {
        // Basename filters apply everywhere. For path globs, only descend
        // when the directory matches a possible prefix of the pattern.
        if (basenameOnly || matcher.match(resource(absolute, full), true)) directories.push(full);
      }

      if (!entry.isFile() || !isDotenv(entry.name)) continue;

      const candidate = resource(absolute, full);

      if (matcher.match(candidate)) authorizeBothPaths(candidate);
    }
  }

  return [...files];
}
