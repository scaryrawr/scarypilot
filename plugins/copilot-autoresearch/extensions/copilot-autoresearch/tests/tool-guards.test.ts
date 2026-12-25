import { execSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { ToolInvocation } from "@github/copilot-sdk";
import { createCwdRef } from "../src/extension-context.ts";
import { autoresearchConfigPath, autoresearchJsonlPath, ensureParentDir } from "../src/paths.ts";
import {
  defaultRuntimeState,
  loadPersistedRuntime,
  restoredMode,
  savePersistedRuntime,
} from "../src/state.ts";
import { createInitTool } from "../src/tools-init.ts";
import { createLogTool } from "../src/tools-log.ts";
import { createRunTool } from "../src/tools-run.ts";

const invocation: ToolInvocation = {
  sessionId: "test",
  toolCallId: "test",
  toolName: "test",
  arguments: {},
};

function mkTmp(): string {
  return mkdtempSync(path.join(tmpdir(), "autoresearch-tool-test-"));
}

describe("tool mode guards", () => {
  it("rejects all experiment tools while autoresearch mode is off", async () => {
    const cwd = mkTmp();
    const runtime = defaultRuntimeState();
    const cwdRef = createCwdRef(cwd);

    try {
      const init = createInitTool({ cwdRef, runtime, log: () => {} });
      const run = createRunTool({ cwdRef, runtime, log: () => {} });
      const log = createLogTool({ cwdRef, runtime, log: () => {}, onLogged: () => {} });

      if (!init.handler || !run.handler || !log.handler) {
        throw new Error("autoresearch tools must define handlers");
      }

      const results = await Promise.all([
        init.handler({ name: "test", metric_name: "time" }, invocation),
        run.handler({ command: "true" }, invocation),
        log.handler(
          {
            commit: "0000000",
            metric: 1,
            status: "keep",
            description: "test",
            asi: { hypothesis: "test" },
          },
          invocation,
        ),
      ]);

      for (const result of results) {
        expect(result).toContain("Autoresearch mode is off");
      }
    } finally {
      rmSync(cwd, { recursive: true });
    }
  });

  it("blocks a run before spawning once maxIterations is exhausted", async () => {
    const cwd = mkTmp();
    const runtime = defaultRuntimeState();
    runtime.autoresearchMode = true;

    try {
      const configPath = autoresearchConfigPath(cwd);
      ensureParentDir(configPath);
      writeFileSync(configPath, JSON.stringify({ maxIterations: 1 }));
      writeFileSync(
        autoresearchJsonlPath(cwd),
        [
          JSON.stringify({
            type: "config",
            name: "test",
            metricName: "time",
            metricUnit: "ms",
            bestDirection: "lower",
          }),
          JSON.stringify({
            run: 1,
            commit: "0000000",
            metric: 10,
            metrics: {},
            status: "keep",
            description: "baseline",
            segment: 0,
          }),
        ].join("\n"),
      );

      const tool = createRunTool({
        cwdRef: createCwdRef(cwd),
        runtime,
        log: () => {},
      });

      if (!tool.handler) throw new Error("run_experiment must define a handler");

      const result = await tool.handler({ command: "exit 99" }, invocation);

      expect(result).toContain("Maximum experiments reached (1)");
      expect(runtime.autoresearchMode).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true });
    }
  });
});

describe("run_experiment cancellation", () => {
  for (const stage of ["benchmark", "checks"]) {
    it(`stops an aborted ${stage} without publishing late run state`, async () => {
      const cwd = mkTmp();
      const runtime = defaultRuntimeState();
      const controller = new AbortController();
      const measure = path.join(cwd, ".auto", "measure.sh");

      const pausedScript =
        "printf started > started\nwhile [ ! -f release ]; do sleep 0.01; done\nprintf late > late\n";

      let releaseTimer: ReturnType<typeof setTimeout> | undefined;
      runtime.autoresearchMode = true;

      try {
        ensureParentDir(measure);
        writeFileSync(
          measure,
          `${stage === "benchmark" ? pausedScript : ""}printf 'METRIC time=1\\n'\n`,
        );
        writeFileSync(
          path.join(cwd, ".auto", "checks.sh"),
          stage === "checks" ? pausedScript : "printf checks > checks-ran\n",
        );
        runtime.lastRunChecks = {
          pass: false,
          output: "previous failed checks",
          durationSeconds: 10,
        };
        runtime.lastRunDurationSeconds = 10;
        savePersistedRuntime(cwd, invocation.sessionId, runtime);
        const tool = createRunTool({ cwdRef: createCwdRef(cwd), runtime, log: () => {} });

        if (!tool.handler) throw new Error("run_experiment must define a handler");

        const pending = tool.handler(
          { command: "bash .auto/measure.sh", timeout_seconds: 2, checks_timeout_seconds: 2 },
          { ...invocation, signal: controller.signal },
        );

        const deadline = Date.now() + 2_000;

        while (!existsSync(path.join(cwd, "started"))) {
          if (Date.now() > deadline) throw new Error("experiment did not start");

          await new Promise((resolve) => setTimeout(resolve, 5));
        }

        controller.abort();
        releaseTimer = setTimeout(() => writeFileSync(path.join(cwd, "release"), ""), 100);

        const result = await pending;

        expect(result).toContain("Experiment aborted");
        expect(existsSync(path.join(cwd, "late"))).toBe(false);
        expect(existsSync(path.join(cwd, "checks-ran"))).toBe(false);
        expect(runtime.lastRunChecks).toBeNull();
        expect(runtime.lastRunDurationSeconds).toBeNull();
        expect(runtime.lastOutputPath).toBeNull();
        expect(loadPersistedRuntime(cwd, invocation.sessionId)).toEqual({
          autoresearchMode: true,
          lastRunChecks: null,
          lastRunDurationSeconds: null,
        });
      } finally {
        clearTimeout(releaseTimer);
        controller.abort();
        rmSync(cwd, { recursive: true });
      }
    });
  }
});

describe("log_experiment revisits_run", () => {
  it("renders a badge and next-step nudge for a valid earlier run", async () => {
    const cwd = mkTmp();
    const runtime = defaultRuntimeState();
    runtime.autoresearchMode = true;

    try {
      const tool = createLogTool({
        cwdRef: createCwdRef(cwd),
        runtime,
        log: () => {},
        onLogged: () => {},
      });

      if (!tool.handler) throw new Error("log_experiment must define a handler");

      await tool.handler(
        {
          commit: "0000000",
          metric: 10,
          status: "discard",
          description: "first attempt",
          asi: { hypothesis: "test" },
        },
        invocation,
      );

      const result = await tool.handler(
        {
          commit: "0000000",
          metric: 9,
          status: "discard",
          description: "retry after assumption changed",
          asi: { hypothesis: "test", revisits_run: 1 },
        },
        invocation,
      );

      expect(result).toContain("↻ Revisiting #1");
      expect(result).toContain("consider whether this result invalidates a previous discard");
    } finally {
      rmSync(cwd, { recursive: true });
    }
  });

  it("rejects revisit references that do not identify an earlier run", async () => {
    const cwd = mkTmp();
    const runtime = defaultRuntimeState();
    runtime.autoresearchMode = true;

    try {
      const tool = createLogTool({
        cwdRef: createCwdRef(cwd),
        runtime,
        log: () => {},
        onLogged: () => {},
      });

      if (!tool.handler) throw new Error("log_experiment must define a handler");

      for (const revisitsRun of [0, 1, 1.5, "1"]) {
        const result = await tool.handler(
          {
            commit: "0000000",
            metric: 1,
            status: "discard",
            description: "invalid revisit",
            asi: { hypothesis: "test", revisits_run: revisitsRun },
          },
          invocation,
        );

        expect(result).toContain(
          "asi.revisits_run must be a positive integer referencing an earlier run",
        );
      }
    } finally {
      rmSync(cwd, { recursive: true });
    }
  });

  it("rejects a missing run number even when earlier entries exist", async () => {
    const cwd = mkTmp();
    const runtime = defaultRuntimeState();
    runtime.autoresearchMode = true;

    try {
      const logPath = autoresearchJsonlPath(cwd);
      ensureParentDir(logPath);
      writeFileSync(
        logPath,
        JSON.stringify({
          run: 99,
          commit: "0000000",
          metric: 10,
          metrics: {},
          status: "discard",
          description: "non-contiguous imported run",
          segment: 0,
        }),
      );

      const tool = createLogTool({
        cwdRef: createCwdRef(cwd),
        runtime,
        log: () => {},
        onLogged: () => {},
      });

      if (!tool.handler) throw new Error("log_experiment must define a handler");

      const result = await tool.handler(
        {
          commit: "0000000",
          metric: 9,
          status: "discard",
          description: "missing referenced run",
          asi: { hypothesis: "test", revisits_run: 1 },
        },
        invocation,
      );

      expect(result).toContain(
        "asi.revisits_run must be a positive integer referencing an earlier run",
      );
    } finally {
      rmSync(cwd, { recursive: true });
    }
  });
});

describe("restoredMode", () => {
  it("honors explicit persisted decisions", () => {
    expect(restoredMode(false, true, false)).toBe(false);
    expect(restoredMode(true, false, true)).toBe(true);
  });

  it("only infers activation for a log in the session working directory", () => {
    expect(restoredMode(undefined, true, false)).toBe(true);
    expect(restoredMode(undefined, true, true)).toBe(false);
    expect(restoredMode(undefined, false, false)).toBe(false);
  });
});

describe("legacy session layout", () => {
  it("initializes a prepared legacy session without dropping its configuration", async () => {
    const cwd = mkTmp();
    const runtime = defaultRuntimeState();
    runtime.autoresearchMode = true;

    try {
      writeFileSync(path.join(cwd, "autoresearch.sh"), "printf 'METRIC time=1\\n'\n");
      writeFileSync(
        path.join(cwd, "autoresearch.config.json"),
        JSON.stringify({ maxIterations: 2 }),
      );
      const tool = createInitTool({ cwdRef: createCwdRef(cwd), runtime, log: () => {} });

      if (!tool.handler) throw new Error("init_experiment must define a handler");

      const result = await tool.handler({ name: "legacy", metric_name: "time" }, invocation);

      expect(result).toContain("Max iterations: 2");
      expect(existsSync(path.join(cwd, "autoresearch.jsonl"))).toBe(true);
      expect(existsSync(path.join(cwd, ".auto", "log.jsonl"))).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true });
    }
  });
});

describe("run_experiment output handling", () => {
  it("parses early METRIC lines after heavy later output", async () => {
    const cwd = mkTmp();
    const runtime = defaultRuntimeState();
    runtime.autoresearchMode = true;

    try {
      const tool = createRunTool({ cwdRef: createCwdRef(cwd), runtime, log: () => {} });

      if (!tool.handler) throw new Error("run_experiment must define a handler");

      const result = await tool.handler(
        {
          command:
            "printf 'METRIC time=7\\nMETRIC mem=1\\n'; for i in $(seq 1 5000); do echo noise-line-$i; done; echo 'METRIC mem=2'",
        },
        invocation,
      );

      expect(result).toContain("time=7");
      expect(result).toContain('"mem": 2');

      if (runtime.lastOutputPath) rmSync(runtime.lastOutputPath, { force: true });
    } finally {
      rmSync(cwd, { recursive: true });
    }
  });

  it.each(["workspace with spaces", "it's a workspace", "~bench[1] {a,b} RUNNER~1"])(
    "accepts a quoted benchmark path and a suggestion that passes the guard in %s",
    async (directory) => {
      const root = mkTmp();
      const cwd = path.join(root, directory);
      const runtime = defaultRuntimeState();
      runtime.autoresearchMode = true;

      try {
        const measure = path.join(cwd, ".auto", "measure.sh");
        ensureParentDir(measure);
        writeFileSync(measure, "printf 'METRIC time=3\\n'\n");
        const tool = createRunTool({ cwdRef: createCwdRef(cwd), runtime, log: () => {} });

        if (!tool.handler) throw new Error("run_experiment must define a handler");

        const rejected = await tool.handler({ command: "true" }, invocation);
        const suggestion = /run_experiment\(\{ command: "(.*)" \}\)/.exec(String(rejected))?.[1];

        expect(suggestion).toMatch(/^bash '/);

        for (const command of [suggestion!, `bash "${measure}"`]) {
          const result = await tool.handler({ command }, invocation);
          expect(result).toContain("✅ PASSED");
          expect(result).toContain("time=3");
        }
      } finally {
        rmSync(root, { recursive: true });
      }
    },
  );

  it("reports when distinct METRIC names exceed the retained limit", async () => {
    const cwd = mkTmp();
    const runtime = defaultRuntimeState();
    runtime.autoresearchMode = true;

    try {
      const tool = createRunTool({ cwdRef: createCwdRef(cwd), runtime, log: () => {} });

      if (!tool.handler) throw new Error("run_experiment must define a handler");

      const result = await tool.handler(
        {
          command: 'for i in $(seq 1 150); do echo "METRIC m$i=$i"; done; echo "METRIC metric=7"',
        },
        invocation,
      );

      expect(result).toContain("Metric limit reached");
      expect(result).toContain("★ metric=7");
      expect(result).toContain("m99=99");
      expect(result).not.toContain("m100=");

      if (runtime.lastOutputPath) rmSync(runtime.lastOutputPath, { force: true });
    } finally {
      rmSync(cwd, { recursive: true });
    }
  });
});

describe("log_experiment automatic Git", () => {
  function gitRepo(): string {
    const cwd = mkTmp();

    const git = (args: string) =>
      execSync(`git ${args}`, { cwd, stdio: "pipe", encoding: "utf8" }).trim();

    git("init -q");
    git("config core.autocrlf false");
    git("config user.email test@example.com");
    git("config user.name Test");
    git("config commit.gpgsign false");
    writeFileSync(path.join(cwd, ".gitignore"), ".auto/\n");
    writeFileSync(path.join(cwd, "code.txt"), "original\n");
    git("add -A");
    git("commit -q -m initial");

    return cwd;
  }

  function logTool(cwd: string) {
    const runtime = defaultRuntimeState();
    runtime.autoresearchMode = true;

    const tool = createLogTool({
      cwdRef: createCwdRef(cwd),
      runtime,
      log: () => {},
      onLogged: () => {},
    });

    if (!tool.handler) throw new Error("log_experiment must define a handler");

    return tool.handler;
  }

  const head = (cwd: string) =>
    execSync("git rev-parse --short=7 HEAD", { cwd, encoding: "utf8" }).trim();

  it("refuses automatic init while non-session changes are staged, keeping them staged", async () => {
    const cwd = gitRepo();

    try {
      const runtime = defaultRuntimeState();
      runtime.autoresearchMode = true;
      const init = createInitTool({ cwdRef: createCwdRef(cwd), runtime, log: () => {} });

      if (!init.handler) throw new Error("init_experiment must define a handler");
      writeFileSync(path.join(cwd, "code.txt"), "user work\n");
      execSync("git add code.txt", { cwd });

      const result = await init.handler({ name: "x", metric_name: "time" }, invocation);

      expect(result).toContain("Staged changes exist");
      expect(existsSync(autoresearchJsonlPath(cwd))).toBe(false);
      expect(execSync("git diff --cached --name-only", { cwd, encoding: "utf8" })).toBe(
        "code.txt\n",
      );

      execSync("git commit -q -m user", { cwd });
      expect(await init.handler({ name: "x", metric_name: "time" }, invocation)).toContain(
        "✅ Experiment initialized",
      );
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("refuses automatic init from a subdirectory while a sibling change is staged", async () => {
    const root = gitRepo();
    const cwd = path.join(root, "pkg");

    try {
      mkdirSync(cwd);
      const runtime = defaultRuntimeState();
      runtime.autoresearchMode = true;
      const init = createInitTool({ cwdRef: createCwdRef(cwd), runtime, log: () => {} });

      if (!init.handler) throw new Error("init_experiment must define a handler");
      writeFileSync(path.join(root, "code.txt"), "sibling work\n");
      execSync("git add code.txt", { cwd: root });

      expect(await init.handler({ name: "x", metric_name: "time" }, invocation)).toContain(
        "Staged changes exist",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("discards staged candidate changes so the next keep does not commit them", async () => {
    const cwd = gitRepo();

    try {
      const log = logTool(cwd);
      writeFileSync(path.join(cwd, "code.txt"), "candidate\n");
      writeFileSync(path.join(cwd, "added.txt"), "candidate\n");
      execSync("git add code.txt added.txt", { cwd });

      const result = await log(
        { commit: "0000000", metric: 5, status: "discard", description: "staged" },
        invocation,
      );

      expect(result).toContain("reverted changes");
      expect(readFileSync(path.join(cwd, "code.txt"), "utf8")).toBe("original\n");
      expect(existsSync(path.join(cwd, "added.txt"))).toBe(false);
      expect(execSync("git status --porcelain", { cwd, encoding: "utf8" })).toBe("");
      expect(existsSync(autoresearchJsonlPath(cwd))).toBe(true);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("records HEAD for a keep on a clean tree", async () => {
    const cwd = gitRepo();

    try {
      const log = logTool(cwd);
      await log(
        { commit: "0000000", metric: 5, status: "keep", description: "clean keep" },
        invocation,
      );

      const entries = readFileSync(autoresearchJsonlPath(cwd), "utf8").trim().split("\n");
      expect(JSON.parse(entries.at(-1)!).commit).toBe(head(cwd));
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("fails a clean keep when HEAD cannot be confirmed", async () => {
    const cwd = mkTmp();

    try {
      execSync("git init -q", { cwd });
      writeFileSync(path.join(cwd, ".gitignore"), "*\n");

      const result = await logTool(cwd)(
        { commit: "0000000", metric: 5, status: "keep", description: "unborn" },
        invocation,
      );

      expect(result).toContain("HEAD");
      expect(existsSync(autoresearchJsonlPath(cwd))).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("logs a crash without secondary metrics that were never measured", async () => {
    const cwd = mkTmp();

    try {
      const log = logTool(cwd);
      await log(
        {
          commit: "0000000",
          metric: 10,
          status: "keep",
          description: "baseline",
          metrics: { mem: 4 },
        },
        invocation,
      );

      const crash = await log(
        { commit: "0000000", metric: 0, status: "crash", description: "crashed" },
        invocation,
      );

      const discard = await log(
        { commit: "0000000", metric: 9, status: "discard", description: "measured" },
        invocation,
      );

      expect(crash).toContain("Logged #2: crash");
      expect(discard).toContain("Missing secondary metrics: mem");
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
