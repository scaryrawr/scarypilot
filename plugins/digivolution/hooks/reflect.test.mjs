import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { handleEvent, REFLECTION_PROMPT } from "./reflect.mjs";

const roots = [];

afterEach(async () => {
  for (const dir of roots.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function session(id = "main", turn = "turn-1") {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "digivolution-"));
  roots.push(dataRoot);

  return {
    dataRoot,
    run: (hook_event_name, extras = {}) =>
      handleEvent(
        { session_id: id, turn_id: turn, cwd: dataRoot, hook_event_name, ...extras },
        { dataRoot },
      ),
  };
}

test("ordinary successful work and one-off failures do not trigger reflection", async () => {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Fix the user interface" });
  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "npm test" },
    tool_response: "Process exited with code 1\nassertion failed",
  });
  assert.deepEqual(await run("Stop", { stop_hook_active: false }), {});
});

test("repository corrections reflect once, without storing prompt text", async () => {
  const { run, dataRoot } = await session();
  await run("UserPromptSubmit", {
    prompt: "Remember that this repository uses bun test. SECRET_TOKEN_123",
  });
  assert.deepEqual(await run("Stop"), { decision: "block", reason: REFLECTION_PROMPT });
  await run("UserPromptSubmit", { prompt: REFLECTION_PROMPT });
  assert.deepEqual(await run("Stop", { stop_hook_active: true }), {});
  assert.deepEqual(await run("Stop"), {});

  for (const file of await readdir(dataRoot))
    assert.doesNotMatch(await readFile(path.join(dataRoot, file), "utf8"), /SECRET_TOKEN|bun test/);
});

test("a recovered validation usage mistake triggers reflection", async () => {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Test the package" });
  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "npm test --wrong" },
    tool_response: "Process exited with code 1\nUnknown option --wrong",
  });
  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "npm test" },
    tool_response: "Process exited with code 0\npassed",
  });
  assert.equal((await run("Stop")).decision, "block");
});

for (const diagnostic of ["Usage: check [options]", "usage:\n  check [options]"]) {
  test(`a recovered usage-only diagnostic triggers reflection: ${JSON.stringify(diagnostic)}`, async () => {
    const { run } = await session();
    await run("UserPromptSubmit", { prompt: "Test the package" });
    await run("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command: "npm test --wrong" },
      tool_response: { exit_code: 1, stderr: diagnostic },
    });
    await run("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command: "npm test" },
      tool_response: { exit_code: 0 },
    });
    assert.equal((await run("Stop")).decision, "block");
  });
}

async function usageRecovery(failed, recovered, diagnostic = "Usage: npm test [options]") {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Test the package" });
  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: failed },
    tool_response: { exit_code: 1, stderr: diagnostic },
  });
  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: recovered },
    tool_response: { exit_code: 0 },
  });

  return (await run("Stop")).decision;
}

test("a usage label in the middle of a line is not a usage diagnostic", async () => {
  assert.equal(
    await usageRecovery("npm test --wrong", "npm test", "expected disk usage: 5 MiB"),
    undefined,
  );
});

test("a validator on a later line is classified before newlines are collapsed", async () => {
  assert.equal(await usageRecovery("cd .\nnpm test --wrong", "npm test"), "block");
});

test("validation targets follow a leading cd", async () => {
  assert.equal(
    await usageRecovery("cd packages/a && npm test --wrong", "cd packages/b && npm test"),
    undefined,
  );
  assert.equal(
    await usageRecovery("cd packages/a && npm test --wrong", "cd packages/a && npm test"),
    "block",
  );
});

test("an explicit validator target is part of the recovery key", async () => {
  assert.equal(
    await usageRecovery("npx vitest run ./a.test.ts --bad", "npx vitest run ./b.test.ts"),
    undefined,
  );
  assert.equal(
    await usageRecovery(
      "cd src && npx vitest run ./a.test.ts --bad",
      "npx vitest run src/a.test.ts",
    ),
    "block",
  );
  assert.equal(
    await usageRecovery(
      "cat ./README.md && cd packages/a && npm test --bad",
      "cat ./README.md && cd packages/b && npm test",
    ),
    undefined,
  );
});

test("the validator script is not the recovery target", async () => {
  assert.equal(
    await usageRecovery("node scripts/check.mjs ./a.json --bad", "node scripts/check.mjs ./b.json"),
    undefined,
  );
  assert.equal(
    await usageRecovery("node scripts/check.mjs ./a.json --bad", "node scripts/check.mjs ./a.json"),
    "block",
  );
});

test("shell comments do not start a validator segment", async () => {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Inspect the notes" });

  for (let attempt = 0; attempt < 2; attempt++) {
    await run("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command: "false # note; pytest ./tests" },
      tool_response: { exit_code: 1, stderr: "failed" },
    });
  }

  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "true # note; pytest ./tests" },
    tool_response: { exit_code: 0 },
  });
  assert.deepEqual(await run("Stop"), {});
});

test("quoted shell operators do not start a validator segment", async () => {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Inspect the notes" });

  for (const command of [
    "printf '%s\\n' 'notes; pytest tests' && false",
    'printf "%s" "a && pytest" && false',
  ]) {
    await run("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command },
      tool_response: { exit_code: 1, stderr: "failed" },
    });
  }

  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "printf '%s\\n' 'notes; pytest tests'" },
    tool_response: { exit_code: 0 },
  });
  assert.deepEqual(await run("Stop"), {});
});

test("a command that only mentions a validation word is not validation", async () => {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Inspect the package" });

  for (const command of [
    "echo test ./package.json && false",
    "echo test ./package.json || false",
  ]) {
    await run("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command },
      tool_response: { exit_code: 1, stderr: "failed" },
    });
  }

  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "echo test ./package.json && true" },
    tool_response: { exit_code: 0 },
  });
  assert.deepEqual(await run("Stop"), {});
});

test("two recovered validation failures trigger reflection but unrelated commands do not", async () => {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Run tests" });

  for (const command of ["npm test --first", "npm test --second"]) {
    await run("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command },
      tool_response: { exit_code: 1, stderr: "failed" },
    });
  }

  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "ls" },
    tool_response: { exit_code: 0 },
  });
  assert.deepEqual(await run("Stop"), {});
  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "npm test" },
    tool_response: { exit_code: 0 },
  });
  assert.equal((await run("Stop")).decision, "block");
});

test("different sessions and turns cannot inherit reflection evidence", async () => {
  const { run, dataRoot } = await session();
  await run("UserPromptSubmit", { prompt: "Remember this repo uses bun" });
  assert.deepEqual(
    await handleEvent(
      { cwd: dataRoot, session_id: "other", turn_id: "turn-1", hook_event_name: "Stop" },
      { dataRoot },
    ),
    {},
  );
  assert.deepEqual(
    await handleEvent(
      { cwd: dataRoot, session_id: "main", turn_id: "other", hook_event_name: "Stop" },
      { dataRoot },
    ),
    {},
  );
  await run("SessionEnd");
  assert.deepEqual(await readdir(dataRoot), []);
});

test("commands outside the repository and unsupported output formats do not become evidence", async () => {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Check the repo" });

  for (const code of [1, 0]) {
    await run("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command: `npm test --${code}`, workdir: ".." },
      tool_response: { exit_code: code, stderr: "unknown option" },
    });
  }

  await run("PostToolUse", {
    tool_name: "Bash",
    tool_input: { command: "npm test" },
    tool_response: "no exit status",
  });
  assert.deepEqual(await run("Stop"), {});
});

test("concurrent Stop hooks issue at most one reflection", async () => {
  const { run } = await session();
  await run("UserPromptSubmit", { prompt: "Remember this repository uses bun" });
  const results = await Promise.all(Array.from({ length: 8 }, () => run("Stop")));
  assert.equal(results.filter((result) => result.decision === "block").length, 1);
});

test("overlapping turns preserve their own reflection evidence and clean up together", async () => {
  const { run, dataRoot } = await session();
  await run("UserPromptSubmit", { prompt: "Run tests" });
  await Promise.all([
    run("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command: "npm test" },
      tool_response: { exit_code: 0 },
    }),
    run("UserPromptSubmit", { turn_id: "next", prompt: "Remember this repository uses bun" }),
  ]);
  assert.equal((await run("Stop", { turn_id: "next" })).decision, "block");
  assert.deepEqual(await run("Stop"), {});
  await run("SessionEnd");
  assert.deepEqual(await readdir(dataRoot), []);
});
