import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
  new URL(
    "../../plugins/screen-record/skills/screen-record/scripts/screen-record.mjs",
    import.meta.url,
  ),
);

const roots = [];

after(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

async function scratch() {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "screen-record-cli-")));
  roots.push(root);

  return root;
}

function ffmpeg(args) {
  const result = spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-n", ...args], {
    encoding: "utf8",
    timeout: 20_000,
  });

  assert.equal(result.status, 0, result.stderr);

  return result;
}

function recorder(args, env = process.env) {
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 30_000, env });
}

function durationOf(file) {
  const result = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
    { encoding: "utf8" },
  );

  assert.equal(result.status, 0, result.stderr);

  return Number(result.stdout);
}

test("screen recorder exposes its portable command interface without capturing", () => {
  const help = recorder(["--help"], { ...process.env, PATH: "" });

  assert.equal(help.status, 0, help.stderr);

  for (const command of ["doctor", "start", "stop", "trim", "subtitles", "narrate"])
    assert.ok(help.stdout.includes(command));
});

test("screen recorder refuses malformed invocation before touching devices", () => {
  const invalid = recorder(["unknown"], { ...process.env, PATH: "" });

  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /unknown command: unknown/);
});

test("unknown flags, stray arguments and missing values fail before running FFmpeg", async () => {
  const root = await scratch();
  const input = path.join(root, "input.mp4");
  await writeFile(input, "");
  const environment = { ...process.env, PATH: "" };
  const trim = ["trim", "--input", input, "--output", path.join(root, "out.mp4"), "--start", "0"];

  for (const [args, message] of [
    [[...trim, "--duration"], /--duration requires a value/],
    [[...trim, "--duration", "--copy"], /--duration requires a value/],
    [[...trim, "--duration", "1", "--bogus"], /unknown option for trim: --bogus/],
    [[...trim, "--duration", "1", "extra"], /unexpected argument: extra/],
    [["doctor", "--json"], /unknown option for doctor: --json/],
  ]) {
    const result = recorder(args, environment);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, message);
  }
});

test("dub --mix-original pads mixed audio so -shortest keeps the full video", async () => {
  const root = await scratch();
  const video = path.join(root, "video.mp4");
  const narration = path.join(root, "narration.wav");
  const output = path.join(root, "dubbed.mp4");

  ffmpeg([
    "-f",
    "lavfi",
    "-i",
    "color=c=navy:s=64x64:r=10:d=2",
    "-f",
    "lavfi",
    "-i",
    "sine=d=1",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    video,
  ]);
  ffmpeg(["-f", "lavfi", "-i", "sine=f=440:d=0.5", narration]);

  const dubbed = recorder([
    "dub",
    "--video",
    video,
    "--audio",
    narration,
    "--output",
    output,
    "--mix-original",
  ]);

  assert.equal(dubbed.status, 0, dubbed.stderr);
  assert.ok(durationOf(output) >= 1.9, `dubbed output was ${durationOf(output)}s`);
});

test(
  "subtitle filter paths keep apostrophes, backslashes and graph separators through FFmpeg parsing",
  { skip: process.platform === "win32" && "uses a POSIX FFmpeg shim" },
  async () => {
    const root = await scratch();
    const shim = path.join(root, "bin");
    const captured = path.join(root, "args");
    const source = path.join(root, "it's a \\ [odd], name;x:y.srt");

    await mkdir(shim);
    await writeFile(
      path.join(shim, "ffmpeg"),
      `#!/bin/sh\nprintf '%s\\0' "$@" > "$CAPTURED_ARGS"\n`,
    );
    await chmod(path.join(shim, "ffmpeg"), 0o755);
    ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=16x16:r=1:d=1", "-f", "mp4", source]);

    const subtitled = recorder(
      [
        "subtitles",
        "--input",
        source,
        "--srt",
        source,
        "--output",
        path.join(root, "captioned.mp4"),
      ],
      {
        ...process.env,
        PATH: `${shim}${path.delimiter}${process.env.PATH}`,
        CAPTURED_ARGS: captured,
      },
    );

    assert.equal(subtitled.status, 0, subtitled.stderr);
    const args = (await readFile(captured, "utf8")).split("\0");
    const graph = args[args.indexOf("-vf") + 1];
    assert.match(graph, /^subtitles=filename=/);

    // movie= parses its filename option through the same option and graph layers.
    const parsed = spawnSync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        graph.replace(/^subtitles=/, "movie="),
        "-frames:v",
        "1",
        "-f",
        "null",
        "-",
      ],
      { encoding: "utf8", timeout: 20_000 },
    );

    assert.equal(parsed.status, 0, parsed.stderr);
  },
);
