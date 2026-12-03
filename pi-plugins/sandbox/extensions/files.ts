import { statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_MAX_BYTES,
  formatSize,
  getAgentDir,
  truncateHead,
  type EditOperations,
  type FindOperations,
  type GrepToolDetails,
  type GrepToolInput,
  type LsOperations,
  type ReadOperations,
  type WriteOperations,
} from "@earendil-works/pi-coding-agent";
import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

import type { RequestSchema } from "./file-worker.mjs";
import { createSandboxExecutor, type OperationsOptions } from "./runtime.js";
import { getToolPolicy } from "./tools.js";

type FileRequest = Static<typeof RequestSchema>;

const worker = fileURLToPath(new URL("./file-worker.mjs", import.meta.url));
const MAX_RESPONSE_BYTES = 128 * 1024 * 1024;
const GREP_MAX_LINE_LENGTH = 500;
const ListingSchema = Type.Array(Type.Object({ name: Type.String(), directory: Type.Boolean() }));

const GrepSchema = Type.Object({
  lines: Type.Array(Type.String()),
  matchCount: Type.Integer({ minimum: 0 }),
  linesTruncated: Type.Boolean(),
});

export function fileRuntimePaths(): string[] {
  return [
    worker,
    join(dirname(worker), "../package.json"),
    dirname(dirname(fileURLToPath(import.meta.resolve("typebox")))),
    ...getToolPolicy({
      inheritHostPath: true,
      environment: { PATH: dirname(process.execPath) },
    }).readonlyPaths,
  ];
}

interface FileOptions extends OperationsOptions {
  cwd: string;
  signal?: AbortSignal | undefined;
}

export function createFileOperations(options: FileOptions) {
  const warnings = new Set<string>();
  const runtimePaths = fileRuntimePaths();

  const config = {
    ...options.config,
    filesystem: {
      ...options.config.filesystem,
      readonlyPaths: [...options.config.filesystem.readonlyPaths, ...runtimePaths],
    },
  };

  function searchBinary(tool: "fd" | "rg"): string {
    const names = tool === "fd" ? ["fd", "fdfind"] : ["rg"];
    const suffix = process.platform === "win32" ? ".exe" : "";

    const path =
      config.environment.PATH ?? (config.inheritHostPath === false ? "" : (process.env.PATH ?? ""));

    const candidates = [
      join(getAgentDir(), "bin", `${tool}${suffix}`),
      ...path
        .split(delimiter)
        .filter(isAbsolute)
        .flatMap((entry) => names.map((name) => join(entry, `${name}${suffix}`))),
    ];

    const binary = candidates.find((candidate) =>
      statSync(candidate, { throwIfNoEntry: false })?.isFile(),
    );

    if (!binary)
      throw new Error(
        `${tool} is required for sandboxed search. Install it on PATH or in ${join(getAgentDir(), "bin")}. No local fallback was attempted.`,
      );

    return binary;
  }

  async function call<T extends TSchema>(schema: T, request: FileRequest): Promise<Static<T>> {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let stderr = "";
    let oversized = false;
    const controller = new AbortController();

    const signal = options.signal
      ? AbortSignal.any([options.signal, controller.signal])
      : controller.signal;

    const binary = "binary" in request ? request.binary : undefined;

    const requestConfig = binary
      ? {
          ...config,
          filesystem: {
            ...config.filesystem,
            readonlyPaths: [...config.filesystem.readonlyPaths, binary],
          },
        }
      : config;

    const execute = createSandboxExecutor({ ...options, config: requestConfig });

    try {
      const result = await execute({
        command: "",
        cwd: options.cwd,
        signal,
        argv: [process.execPath, worker],
        input: JSON.stringify(request),
        onOutput(data) {
          bytes += data.length;

          if (bytes > MAX_RESPONSE_BYTES) {
            oversized = true;
            controller.abort();
          } else chunks.push(data);
        },
        onError(data) {
          stderr = (stderr + data.toString()).slice(-8192);
        },
        onWarning(warning) {
          warnings.add(warning);
        },
      });

      if (result.exitCode !== 0)
        throw new Error(stderr || `MXC file worker exited with code ${result.exitCode}.`);
      const value: unknown = JSON.parse(Buffer.concat(chunks).toString());

      if (!Value.Check(schema, value)) throw new Error("Invalid response from MXC file worker.");

      return value;
    } catch (error) {
      if (oversized)
        throw new Error("MXC file response exceeded 128 MiB. Use a smaller file or search limit.");
      throw error;
    }
  }

  const readFile = async (path: string) => {
    const encoded = await call(Type.String(), { action: "read", path });
    const data = Buffer.from(encoded, "base64");

    if (data.toString("base64") !== encoded)
      throw new Error("Invalid base64 response from MXC file worker.");

    return data;
  };

  // Reuse a single sandboxed read for MIME detection and the subsequent read.
  const reads = new Map<string, Promise<Buffer>>();

  const cachedRead = (path: string) => {
    let result = reads.get(path);

    if (!result) {
      result = readFile(path);
      reads.set(path, result);
    }

    return result;
  };

  const readable: ReadOperations = {
    readFile: cachedRead,
    access: async (path) => {
      await call(Type.Null(), { action: "access", path });
    },
    detectImageMimeType: async (path) => {
      const data = await cachedRead(path);

      if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
        return "image/png";

      if (data[0] === 255 && data[1] === 216 && data[2] === 255) return "image/jpeg";

      if (["GIF87a", "GIF89a"].includes(data.subarray(0, 6).toString())) return "image/gif";

      if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP")
        return "image/webp";

      if (data.subarray(0, 2).toString() === "BM") return "image/bmp";

      return null;
    },
  };

  const writable: WriteOperations = {
    writeFile: async (path, content) => {
      await call(Type.Null(), { action: "write", path, content });
      reads.delete(path);
    },
    mkdir: async (path) => {
      await call(Type.Null(), { action: "mkdir", path });
    },
  };

  const editable: EditOperations = {
    readFile,
    access: readable.access,
    writeFile: writable.writeFile,
  };

  const stats = new Map<string, boolean>();

  const listing: LsOperations = {
    exists: async (path) => {
      await call(Type.Boolean(), { action: "stat", path });

      return true;
    },
    stat: async (path) => {
      const directory = stats.get(path) ?? (await call(Type.Boolean(), { action: "stat", path }));

      return { isDirectory: () => directory };
    },
    readdir: async (path) => {
      const entries = await call(ListingSchema, { action: "list", path });

      for (const entry of entries) stats.set(join(path, entry.name), entry.directory);

      return entries.map((entry) => entry.name);
    },
  };

  const finding: FindOperations = {
    exists: listing.exists,
    glob: async (pattern, path, { limit }) =>
      await call(Type.Array(Type.String()), {
        action: "find",
        path,
        pattern,
        limit: Math.max(1, limit),
        binary: searchBinary("fd"),
        context: 0,
        lineLength: GREP_MAX_LINE_LENGTH,
      }),
  };

  async function grep(params: GrepToolInput) {
    let path = params.path ?? ".";

    if (path.startsWith("@")) path = path.slice(1);

    if (path === "~" || path.startsWith("~/") || path.startsWith("~\\")) {
      // Match the built-in tools' host-home path convention.
      path = join(homedir(), path.slice(2));
    }

    path = resolve(options.cwd, path);
    const limit = Math.max(1, params.limit ?? 100);

    const response = await call(GrepSchema, {
      ...params,
      action: "grep",
      path,
      pattern: params.pattern,
      binary: searchBinary("rg"),
      limit,
      context: Math.max(0, params.context ?? 0),
      lineLength: GREP_MAX_LINE_LENGTH,
    });

    const details: GrepToolDetails = {};

    if (response.matchCount === 0)
      return { content: [{ type: "text" as const, text: "No matches found" }], details: undefined };

    const truncation = truncateHead(response.lines.join("\n"), {
      maxLines: Number.MAX_SAFE_INTEGER,
    });

    const notices: string[] = [];

    if (response.matchCount >= limit) {
      details.matchLimitReached = limit;
      notices.push(`${limit} matches limit reached`);
    }

    if (response.linesTruncated) {
      details.linesTruncated = true;
      notices.push(
        `Some lines truncated to ${GREP_MAX_LINE_LENGTH} chars. Use read tool to see full lines`,
      );
    }

    if (truncation.truncated) {
      details.truncation = truncation;
      notices.push(`${formatSize(DEFAULT_MAX_BYTES)} limit reached`);
    }

    const text = truncation.content + (notices.length ? `\n\n[${notices.join(". ")}]` : "");

    return { content: [{ type: "text" as const, text }], details };
  }

  return { readable, writable, editable, listing, finding, grep, warnings };
}
