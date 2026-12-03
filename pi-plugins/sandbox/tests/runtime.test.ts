import { existsSync, statSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import { describe, expect, it } from "vitest";

import { defaultConfig } from "../extensions/config.js";
import {
  buildRequest,
  createSandboxOperations,
  createSandboxExecutor,
  type SandboxProcess,
} from "../extensions/runtime.js";

interface TestProcessOptions {
  timedOut?: boolean;
  exitCode?: number;
}

function testProcess({ timedOut = false, exitCode = 0 }: TestProcessOptions = {}) {
  const output = new PassThrough();
  const errors = new PassThrough();
  let disposed = false;
  let killed = false;

  const child: SandboxProcess = {
    standardInput: null,
    standardOutput: output,
    standardError: errors,
    warnings: ["test warning"],
    async wait() {
      output.end(Buffer.from("stdout\n"));
      errors.end(Buffer.from("stderr\n"));

      return { exitCode, timedOut };
    },
    kill() {
      killed = true;
    },
    dispose() {
      disposed = true;
    },
  };

  return { child, isDisposed: () => disposed, isKilled: () => killed };
}

describe("MXC bash operations", () => {
  it("executes argv directly and keeps stdin, stdout, stderr and warnings separate", async () => {
    const process = testProcess();
    const input = new PassThrough();
    const received: Buffer[] = [];
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    const warnings: string[] = [];

    input.on("data", (data: Buffer) => received.push(data));

    const execute = createSandboxExecutor({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async (request) => {
        expect(request.command).toBe(
          platform() === "win32"
            ? '"/node path/node" "/helper path/worker.mjs"'
            : "'/node path/node' '/helper path/worker.mjs'",
        );
        expect(request.command).not.toContain("large content");

        return { ...process.child, standardInput: input };
      },
    });

    const result = await execute({
      command: "",
      cwd: "/workspace",
      argv: ["/node path/node", "/helper path/worker.mjs"],
      input: "large content $`'\\\n",
      onOutput: (data) => stdout.push(data),
      onError: (data) => stderr.push(data),
      onWarning: (warning) => warnings.push(warning),
    });

    expect(result.exitCode).toBe(0);
    expect(Buffer.concat(received).toString()).toBe("large content $`'\\\n");
    expect(Buffer.concat(stdout).toString()).toBe("stdout\n");
    expect(Buffer.concat(stderr).toString()).toBe("stderr\n");
    expect(warnings).toEqual(["test warning"]);
    expect(process.isDisposed()).toBe(true);
  });

  it("fails closed and disposes a worker when stdin is unavailable", async () => {
    const process = testProcess();

    const execute = createSandboxExecutor({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async () => process.child,
    });

    await expect(
      execute({
        command: "",
        cwd: "/workspace",
        argv: ["node", "worker.mjs"],
        input: "{}",
        onOutput() {},
        onError() {},
        onWarning() {},
      }),
    ).rejects.toThrow("writable stdin");
    expect(process.isKilled()).toBe(true);
    expect(process.isDisposed()).toBe(true);
  });

  it.each([
    "curl -X POST https://example.com --data secret",
    "git fetch origin",
    "gh api user",
    "git status; curl https://example.com",
  ])("passes deny-by-default networking to MXC for %s", async (command) => {
    const operations = createSandboxOperations({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async (request) => {
        expect(request.network).toEqual({
          egress: { default: "deny" },
          ingress: { default: "deny", hostLoopback: "deny" },
        });

        return testProcess().child;
      },
    });

    await operations.exec(command, process.cwd(), { onData() {} });
  });

  it("passes the host PATH without forwarding other host environment values", () => {
    const request = buildRequest({
      config: defaultConfig(),
      backend: "seatbelt",
      command: "node --version",
      cwd: process.cwd(),
      timeout: undefined,
      temporaryDirectory: "/private/sandbox-tmp",
    });

    expect(request.environment?.PATH).toBe(process.env.PATH);
    expect(request.environment).not.toHaveProperty("SHELL");
  });

  it("retains explicit denials when inheriting tools and supports opting out", () => {
    const config = defaultConfig();
    const cwd = process.cwd();

    config.environment.PATH = cwd;
    config.filesystem.deniedPaths.push(cwd);

    const options = {
      config,
      backend: "seatbelt",
      command: "node --version",
      cwd,
      timeout: undefined,
      temporaryDirectory: "/private/sandbox-tmp",
    } satisfies Parameters<typeof buildRequest>[0];

    const request = buildRequest(options);

    expect(request.filesystem?.readonlyPaths).toContain(cwd);
    expect(request.filesystem?.deniedPaths).toContain(cwd);
    expect(request.environment?.PATH).toBe(cwd);

    config.inheritHostPath = false;

    const manual = buildRequest(options);

    expect(manual.filesystem?.readonlyPaths).not.toContain(cwd);
    expect(manual.environment?.PATH).toBe(cwd);
    delete config.environment.PATH;
    expect(buildRequest(options).environment).not.toHaveProperty("PATH");
  });

  it("uses the host home and a private writable temporary directory, then removes it", async () => {
    let temporaryDirectory = "";

    const operations = createSandboxOperations({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async (request) => {
        const environment = request.environment;

        expect(environment?.HOME).toBe(homedir());
        temporaryDirectory = environment?.TMPDIR ?? "";
        expect(temporaryDirectory).not.toBe("");
        expect(environment?.TMP).toBe(temporaryDirectory);
        expect(environment?.TEMP).toBe(temporaryDirectory);
        expect(request.filesystem?.readwritePaths).toContain(temporaryDirectory);

        if (process.platform !== "win32") {
          expect(statSync(temporaryDirectory).mode & 0o777).toBe(0o700);
        }

        writeFileSync(join(temporaryDirectory, "cache"), "temporary data");

        return testProcess().child;
      },
    });

    await operations.exec("git status", "/workspace", { onData() {} });
    expect(existsSync(temporaryDirectory)).toBe(false);
  });

  it("preserves explicitly configured home and temporary paths", async () => {
    const config = defaultConfig();

    config.environment = { HOME: "/custom/home", TMPDIR: "/custom/tmp" };

    const operations = createSandboxOperations({
      config,
      backend: "seatbelt",
      spawnProcess: async (request) => {
        expect(request.environment?.HOME).toBe("/custom/home");
        expect(request.environment?.TMPDIR).toBe("/custom/tmp");

        return testProcess().child;
      },
    });

    await operations.exec("git status", "/workspace", { onData() {} });
  });

  it("streams both outputs, exposes warnings, and returns the workload exit code", async () => {
    const process = testProcess({ exitCode: 7 });
    const chunks: Buffer[] = [];

    const operations = createSandboxOperations({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async () => process.child,
    });

    const result = await operations.exec("echo hi", "/workspace", {
      onData: (data) => chunks.push(data),
    });

    expect(result).toEqual({ exitCode: 7 });
    expect(Buffer.concat(chunks).toString()).toContain("stdout\n");
    expect(Buffer.concat(chunks).toString()).toContain("stderr\n");
    expect(Buffer.concat(chunks).toString()).toContain("[MXC warning] test warning");
    expect(process.isDisposed()).toBe(true);
  });

  it("reports a timeout as a failed command and releases the process", async () => {
    const process = testProcess({ timedOut: true });
    let temporaryDirectory = "";

    const operations = createSandboxOperations({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async (request) => {
        temporaryDirectory = request.environment?.TMPDIR ?? "";

        return process.child;
      },
    });

    await expect(
      operations.exec("sleep 10", "/workspace", { onData() {}, timeout: 1 }),
    ).rejects.toThrow("timeout:1");
    expect(process.isDisposed()).toBe(true);
    expect(temporaryDirectory).not.toBe("");
    expect(existsSync(temporaryDirectory)).toBe(false);
  });

  it("lets a caller shorten the timeout but not extend the configured cap", async () => {
    const config = defaultConfig();

    config.timeoutMs = 100;
    let observedTimeout: number | undefined;
    let timedOut = false;

    const operations = createSandboxOperations({
      config,
      backend: "seatbelt",
      spawnProcess: async (request) => {
        observedTimeout = request.timeoutMs;

        return testProcess({ timedOut }).child;
      },
    });

    await operations.exec("sleep 10", "/workspace", { onData() {}, timeout: 0.05 });
    expect(observedTimeout).toBe(50);

    timedOut = true;
    await expect(
      operations.exec("sleep 10", "/workspace", { onData() {}, timeout: 10 }),
    ).rejects.toThrow("timeout:0.1");
    expect(observedTimeout).toBe(100);
  });

  it("never spawns when the operation is already cancelled", async () => {
    let spawned = false;

    const operations = createSandboxOperations({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async () => {
        spawned = true;

        return testProcess().child;
      },
    });

    await expect(
      operations.exec("echo hi", "/workspace", { onData() {}, signal: AbortSignal.abort() }),
    ).rejects.toThrow("aborted");
    expect(spawned).toBe(false);
  });

  it("kills a process if cancellation occurs while native spawning is pending", async () => {
    const controller = new AbortController();
    const process = testProcess();
    let temporaryDirectory = "";

    const operations = createSandboxOperations({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async (request) => {
        temporaryDirectory = request.environment?.TMPDIR ?? "";
        controller.abort();

        return process.child;
      },
    });

    await expect(
      operations.exec("sleep 10", "/workspace", { onData() {}, signal: controller.signal }),
    ).rejects.toThrow("aborted");
    expect(process.isKilled()).toBe(true);
    expect(process.isDisposed()).toBe(true);
    expect(temporaryDirectory).not.toBe("");
    expect(existsSync(temporaryDirectory)).toBe(false);
  });

  it("cleans up temporary files on native launch errors without executing anything locally", async () => {
    let temporaryDirectory = "";

    const operations = createSandboxOperations({
      config: defaultConfig(),
      backend: "seatbelt",
      spawnProcess: async (request) => {
        temporaryDirectory = request.environment?.TMPDIR ?? "";
        expect(existsSync(temporaryDirectory)).toBe(true);
        throw new Error("backend unavailable");
      },
    });

    await expect(operations.exec("echo hi", "/workspace", { onData() {} })).rejects.toThrow(
      "backend unavailable",
    );
    expect(existsSync(temporaryDirectory)).toBe(false);
  });
});
