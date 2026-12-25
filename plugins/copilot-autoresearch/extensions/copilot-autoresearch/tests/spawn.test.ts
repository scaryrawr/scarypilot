import { existsSync, rmSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_METRIC_NAMES, runShellStreaming } from "../src/spawn.ts";

describe("runShellStreaming", () => {
  it("retains overflowing output in a temporary file", async () => {
    const result = await runShellStreaming("printf 'line-1\\nline-2\\nline-3\\nline-4\\n'", {
      maxBytes: 12,
      maxLines: 2,
    });

    try {
      expect(result.truncated).toBe(true);
      expect(result.tail).toContain("line-4");
      expect(result.fullOutputPath).toBeTruthy();
      expect(existsSync(result.fullOutputPath!)).toBe(true);
    } finally {
      if (result.fullOutputPath) rmSync(result.fullOutputPath, { force: true });
    }
  });

  it("bounds retained output on disk", async () => {
    const result = await runShellStreaming("printf '12345678901234567890'", {
      maxBytes: 4,
      maxLines: 1,
      maxOutputFileBytes: 10,
    });

    try {
      expect(result.fullOutputTruncated).toBe(true);
      expect(statSync(result.fullOutputPath!).size).toBe(10);
    } finally {
      if (result.fullOutputPath) rmSync(result.fullOutputPath, { force: true });
    }
  });

  it("parses METRIC lines from stderr without mixing partial lines across streams", async () => {
    const result = await runShellStreaming(
      "printf 'METRIC out='; sleep 0.05; printf 'METRIC err=2\\n' >&2; sleep 0.05; printf '1\\n'",
      { maxBytes: 4096, maxLines: 20 },
    );

    expect(Object.fromEntries(result.metrics)).toEqual({ out: 1, err: 2 });
  });

  it("retains the primary metric after the distinct-name limit is reached", async () => {
    const result = await runShellStreaming(
      `for i in $(seq 1 ${MAX_METRIC_NAMES + 20}); do echo "METRIC m$i=$i"; done; echo "METRIC primary=7"; echo "METRIC m1=99"`,
      { maxBytes: 4096, maxLines: 20, primaryMetric: "primary" },
    );

    expect(result.metrics.get("primary")).toBe(7);
    expect(result.metrics.get("m1")).toBe(99);
    expect(result.metrics.size).toBe(MAX_METRIC_NAMES);
    expect(result.metricLimitReached).toBe(true);

    if (result.fullOutputPath) rmSync(result.fullOutputPath, { force: true });
  });
});
