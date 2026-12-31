import { copyFile, mkdir, readFile } from "node:fs/promises";

const files = ["discovery.ts", "omlx.ts"];
const source = new URL("../../../shared/local-llm/", import.meta.url);
const target = new URL("../extensions/shared/", import.meta.url);
const check = process.argv.includes("--check");

await mkdir(target, { recursive: true });

for (const file of files) {
  const from = new URL(file, source);
  const to = new URL(file, target);

  if (check) {
    let current;

    try {
      current = await readFile(to, "utf8");
    } catch {
      current = undefined;
    }

    if (current !== (await readFile(from, "utf8"))) {
      throw new Error(
        `Shared local-llm source is stale: ${file}; run bun run build -- --filter=@scaryrawr/pi-local-llm`,
      );
    }
  } else {
    await copyFile(from, to);
  }
}
