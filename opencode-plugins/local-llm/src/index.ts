import { Plugin } from "@opencode/plugin";

import { discoverOmlx } from "./omlx.ts";
import { parseProviderOptions } from "./options.ts";

export async function setupLocalLlm(
  ctx: Plugin.Context,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const options = parseProviderOptions(ctx.options, "omlx");

  if (options.enabled === false) return;

  const source = await discoverOmlx(options, fetcher);

  if (source === undefined) return;

  await ctx.provider.transform((editor) => {
    editor.add(source);
  });
}

export default Plugin.define({
  id: "scarypilot-local-llm",
  setup: (ctx) => setupLocalLlm(ctx),
});
