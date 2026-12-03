// Executed by Node inside MXC. Only Node built-ins and TypeBox run here.
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, basename } from "node:path";
import { createInterface } from "node:readline";

import { Type } from "typebox";
import { Value } from "typebox/value";

const SearchSchema = Type.Object({
  action: Type.Union([Type.Literal("find"), Type.Literal("grep")]),
  path: Type.String(),
  binary: Type.String(),
  pattern: Type.String(),
  limit: Type.Number({ minimum: 1 }),
  context: Type.Number({ minimum: 0 }),
  lineLength: Type.Number({ minimum: 1 }),
  ignoreCase: Type.Optional(Type.Boolean()),
  literal: Type.Optional(Type.Boolean()),
  glob: Type.Optional(Type.String()),
});

export const RequestSchema = Type.Union([
  SearchSchema,
  Type.Object({
    action: Type.Union([
      Type.Literal("read"),
      Type.Literal("access"),
      Type.Literal("mkdir"),
      Type.Literal("stat"),
      Type.Literal("list"),
    ]),
    path: Type.String(),
  }),
  Type.Object({ action: Type.Literal("write"), path: Type.String(), content: Type.String() }),
]);

const MatchSchema = Type.Object({
  type: Type.Literal("match"),
  data: Type.Object({
    path: Type.Object({ text: Type.Optional(Type.String()), bytes: Type.Optional(Type.String()) }),
    line_number: Type.Integer({ minimum: 1 }),
    lines: Type.Object({ text: Type.Optional(Type.String()), bytes: Type.Optional(Type.String()) }),
  }),
});

const EventSchema = Type.Object({ type: Type.String() });

/**
 * @param {import("typebox").Static<typeof SearchSchema>} request
 * @param {string} root
 * @param {boolean} grep
 */
async function search(request, root, grep) {
  const { pattern, binary } = request;
  const limit = Math.max(1, request.limit);

  const args = grep
    ? ["--json", "--line-number", "--color=never", "--hidden"]
    : ["--glob", "--color=never", "--hidden", "--max-results", String(limit)];

  let effectivePattern = pattern;

  if (grep) {
    if (request.ignoreCase === true) args.push("--ignore-case");

    if (request.literal === true) args.push("--fixed-strings");

    if (request.glob !== undefined) args.push("--glob", request.glob);
  } else {
    let insideGit = false;

    for (let current = root; ; current = dirname(current)) {
      try {
        await access(join(current, ".git"));
        insideGit = true;
        break;
      } catch {
        if (dirname(current) === current) break;
      }
    }

    if (!insideGit) args.push("--no-require-git");

    if (pattern.includes("/")) {
      args.push("--full-path");

      if (!pattern.startsWith("/") && !pattern.startsWith("**/") && pattern !== "**") {
        effectivePattern = `**/${pattern}`;
      }

      if (process.platform === "win32")
        effectivePattern = effectivePattern.replaceAll("/", String.raw`[/\\]`);
    }
  }

  args.push("--", effectivePattern, root);
  const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });

  const completion = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });

  // Attach rejection handling before consuming stdout.
  const completed = completion.then(
    (code) => ({ code }),
    (/** @type {Error} */ error) => ({ error }),
  );

  let stderr = "";
  child.stderr.on("data", (/** @type {Buffer} */ chunk) => {
    stderr = (stderr + chunk.toString()).slice(-8192);
  });
  /** @type {string[]} */
  const lines = [];
  /** @type {{ path: string; line: number; text: string }[]} */
  const matches = [];
  let stopped = false;

  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (stopped) continue;

      if (!grep) {
        lines.push(line);

        if (lines.length >= limit) {
          stopped = true;
          child.kill();
        }

        continue;
      }

      /** @type {unknown} */
      const event = JSON.parse(line);

      if (!Value.Check(EventSchema, event)) throw new Error("Invalid ripgrep event.");

      if (event.type !== "match") continue;

      if (!Value.Check(MatchSchema, event)) throw new Error("Invalid ripgrep match.");
      const data = event.data;

      if (data.path.text === undefined || data.lines.text === undefined) continue;
      matches.push({ path: data.path.text, line: data.line_number, text: data.lines.text });

      if (matches.length >= limit) {
        stopped = true;
        child.kill();
      }
    }
  } catch (error) {
    child.kill();
    throw error;
  }

  const outcome = await completed;

  if ("error" in outcome) throw outcome.error;

  if (!stopped && outcome.code !== 0 && !(grep && outcome.code === 1)) {
    throw new Error(stderr.trim() || `${binary} exited with code ${outcome.code}`);
  }

  if (!grep) return lines;

  const { context, lineLength } = request;
  const isDirectory = (await stat(root)).isDirectory();
  /** @type {Map<string, string[]>} */
  const cache = new Map();
  let linesTruncated = false;

  for (const match of matches) {
    const display = isDirectory
      ? relative(root, match.path).replaceAll("\\", "/")
      : basename(match.path);

    /** @type {string[]} */
    let block;
    /** @type {number} */
    let start;

    if (context > 0) {
      let contents = cache.get(match.path);

      if (!contents) {
        contents = (await readFile(match.path, "utf8"))
          .replace(/\r\n/g, "\n")
          .replace(/\r/g, "\n")
          .split("\n");
        cache.set(match.path, contents);
      }

      start = Math.max(1, match.line - context);
      block = contents.slice(start - 1, match.line + context);
    } else {
      start = match.line;
      block = [match.text.replace(/\r\n/g, "\n").replace(/\r/g, "").replace(/\n$/, "")];
    }

    for (const [index, raw] of block.entries()) {
      const current = start + index;
      const separator = current === match.line ? ":" : "-";

      if (raw.length > lineLength) linesTruncated = true;
      const text = raw.length > lineLength ? `${raw.slice(0, lineLength)}... [truncated]` : raw;
      lines.push(`${display}${separator}${current}${separator} ${text}`);
    }
  }

  return { lines, matchCount: matches.length, linesTruncated };
}

async function main() {
  /** @type {Buffer[]} */
  const chunks = [];

  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  /** @type {unknown} */
  const request = JSON.parse(Buffer.concat(chunks).toString());

  if (!Value.Check(RequestSchema, request)) throw new Error("Invalid MXC file request.");
  const { path } = request;

  switch (request.action) {
    case "read":
      return (await readFile(path)).toString("base64");
    case "access":
      await access(path, constants.R_OK);

      return null;
    case "write":
      await writeFile(path, request.content, "utf8");

      return null;
    case "mkdir":
      await mkdir(path, { recursive: true });

      return null;
    case "stat":
      return (await stat(path)).isDirectory();
    case "list": {
      const entries = await readdir(path);
      /** @type {{ name: string; directory: boolean }[]} */
      const result = [];

      for (const name of entries) {
        try {
          result.push({ name, directory: (await stat(join(path, name))).isDirectory() });
        } catch {
          /* Match Pi ls: omit entries that cannot be statted. */
        }
      }

      return result;
    }

    case "find":
      return search(request, path, false);
    case "grep":
      return search(request, path, true);
  }
}

try {
  process.stdout.write(JSON.stringify(await main()));
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
