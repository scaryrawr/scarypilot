import { copyRuntime } from "../../../plugins/anti-slop/tools/copy-runtime.mjs";

await copyRuntime(new URL("../dist/", import.meta.url));
