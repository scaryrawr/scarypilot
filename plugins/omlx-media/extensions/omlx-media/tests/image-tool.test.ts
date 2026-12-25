import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Tool, ToolInvocation } from "@github/copilot-sdk";
import { createOmlxSpeechTool } from "../src/audio-tools.ts";
import { createOmlxImageTool } from "../src/image-tool.ts";

async function assertTypedFailure<T>(tool: Tool<T>, args: T, message: string): Promise<void> {
  assert.ok(tool.handler);

  const invocation: ToolInvocation = {
    sessionId: "test",
    toolCallId: "test",
    toolName: tool.name,
    arguments: args,
  };

  assert.deepEqual(await tool.handler(args, invocation), {
    resultType: "failure",
    error: message,
    textResultForLlm: `❌ ${message}`,
  });
}

describe("image and speech tool handlers", () => {
  it("return typed failures for validation errors", async () => {
    await assertTypedFailure(
      createOmlxImageTool(),
      { prompt: "a fox", output: "fox.png" },
      "ABSOLUTE_PATH_REQUIRED: Path must be absolute: fox.png",
    );
    await assertTypedFailure(
      createOmlxSpeechTool(),
      { input: "hello", output: "voice.wav" },
      "ABSOLUTE_PATH_REQUIRED: Path must be absolute: voice.wav",
    );
  });
});
