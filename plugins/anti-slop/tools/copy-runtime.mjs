import { copyFile, mkdir } from "node:fs/promises";

const source = new URL("../", import.meta.url);

const assets = [
  "THIRD_PARTY_NOTICES.md",
  "dist/anti-slop.mjs",
  "dist/anti-slop-effect.mjs",
  "dist/diff-arrays.mjs",
  "hooks/guard.mjs",
  "hooks/post-guard.mjs",
  "hooks/oxlint-runtime.mjs",
  "oxlint.config.mjs",
  "oxlint-effect.config.mjs",
  "skills/anti-slop/SKILL.md",
  "skills/anti-slop/scripts/scan.mjs",
];

export async function copyRuntime(target) {
  for (const asset of assets) {
    const destination = new URL(asset, target);
    await mkdir(new URL(".", destination), { recursive: true });
    await copyFile(new URL(asset, source), destination);
  }
}
