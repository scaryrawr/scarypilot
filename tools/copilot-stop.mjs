import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkRepositoryQuality } from "./repository-quality.mjs";

export function checkStop(input, run) {
  if (
    !input ||
    typeof input !== "object" ||
    (input.stop_hook_active !== undefined && typeof input.stop_hook_active !== "boolean")
  ) {
    throw new Error("Expected an agentStop payload with an optional boolean stop_hook_active");
  }

  return checkRepositoryQuality([], run);
}

async function main() {
  let payload = "";

  for await (const chunk of process.stdin) payload += chunk;

  process.stdout.write(`${JSON.stringify(checkStop(JSON.parse(payload)))}\n`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Copilot stop hook failed: ${message}`);
    process.stdout.write(
      `${JSON.stringify({
        decision: "block",
        reason: `Copilot quality checks could not run: ${message}. Fix the hook failure before finishing.`,
      })}\n`,
    );
  });
}
