import { readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { ToolHooks } from "@opencode/plugin/promise/tool";
import { isDotenv } from "./policy.ts";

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
) {
  if (!input || typeof input !== "object") return [];

  const target = "path" in input && typeof input.path === "string" ? input.path : ".";
  const include = "include" in input && typeof input.include === "string" ? input.include : "";

  const dotenvInclude =
    include.toLowerCase().includes(".env") && path.posix.basename(include) !== ".env.example";

  if (!isDotenv(target) && !dotenvInclude) return [];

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

  const requestedPath = path.resolve(root, expanded);
  const absolute = await realpath(requestedPath);
  const file = (await stat(absolute)).isFile();

  if (path.isAbsolute(resource(root, absolute)))
    await authorizeExternal(file ? path.dirname(absolute) : absolute);

  if (file) {
    const requested = resource(root, requestedPath);
    const canonical = resource(root, absolute);

    return requested === canonical ? [canonical] : [requested, canonical];
  }

  if (!dotenvInclude) return [];

  const pattern = include.replace(/^\.?\//u, "");
  const basenameOnly = !include.includes("/") || /^\*\*\/[^/]+$/u.test(pattern);
  const directories = [absolute];
  const files = [];

  for (const current of directories) {
    if (directories.length > 10000)
      throw new Error("Narrow the dotenv search to a smaller directory.");

    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);

      if (entry.isDirectory() && entry.name !== ".git") directories.push(full);

      if (!entry.isFile() || !isDotenv(entry.name)) continue;

      const candidate = basenameOnly ? entry.name : resource(absolute, full);

      if (path.matchesGlob(candidate, basenameOnly ? path.posix.basename(pattern) : pattern))
        files.push(resource(root, full));
    }
  }

  return files;
}
