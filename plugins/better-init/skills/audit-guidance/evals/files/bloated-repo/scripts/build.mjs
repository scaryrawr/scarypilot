import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));

await mkdir(join(root, "generated"), { recursive: true });

await writeFile(join(root, "generated", "version.txt"), `${manifest.version}
`);
