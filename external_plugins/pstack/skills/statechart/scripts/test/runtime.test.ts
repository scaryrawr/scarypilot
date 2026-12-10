import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { check, fileLines } from "../run.ts";

const cli = path.join(import.meta.dirname, "../statechart.ts");
const login = path.join(import.meta.dirname, "corpus/Login/Login.tla");

test("the file line reader strips LF and CRLF terminators", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statechart-lines-"));
  const file = path.join(dir, "lines.txt");

  try {
    fs.writeFileSync(file, "one\r\ntwo\r\nthree");
    assert.deepEqual([...fileLines(file)], ["one", "two", "three"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the native CLI supervises a Lean replay without a POSIX shell", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statechart-native-"));
  const corpus = path.join(import.meta.dirname, "lean-corpus/Clean");

  try {
    const out = path.join(dir, "out");

    const result = spawnSync(
      process.execPath,
      [cli, path.join(corpus, "Clean.lean"), "main", "--out", out],
      {
        encoding: "utf8",
        env: { ...process.env, PATH: "", STATECHART_LEAN_REPLAY: corpus },
      },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(fs.readdirSync(out).sort(), [
      "facts.json",
      "lemmas.mmd",
      "proof.mmd",
      "report.md",
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("missing TLC fails explicitly without invoking a provisioner", async () => {
  const jar = process.env.TLA2TOOLS;
  delete process.env.TLA2TOOLS;

  try {
    await assert.rejects(
      check(login, login.replace(/\.tla$/, ".cfg")),
      /Cannot find TLC.*approval/,
    );
  } finally {
    if (jar === undefined) delete process.env.TLA2TOOLS;
    else process.env.TLA2TOOLS = jar;
  }
});

test("missing Lean fails without probing PATH shims or provisioning a toolchain", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statechart-lean-prerequisites-"));

  try {
    const lean = path.join(dir, "Main.lean");
    fs.writeFileSync(lean, "theorem main : True := trivial\n");
    const out = path.join(dir, "out");

    const result = spawnSync(process.execPath, [cli, lean, "main", "--out", out], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: "",
        LEAN_SYSROOT: "",
        STATECHART_LEAN_REPLAY: "",
        STATECHART_LEAN_EXTRACT_CMD: "",
      },
    });

    assert.equal(result.status, 2);
    assert.match(result.stderr, /Cannot find Lean v4\.34\.1.*LEAN_SYSROOT.*approval/);
    assert.equal(fs.existsSync(out), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test(
  "the CLI keeps existing output and never installs missing TLC or Java",
  {
    skip: process.platform === "win32" && "POSIX runtime only",
  },
  () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statechart-prerequisites-"));

    try {
      const out = path.join(dir, "out");
      const attempted = path.join(dir, "attempted-install");
      const bin = path.join(dir, "bin");
      fs.mkdirSync(bin);

      for (const command of ["mise", "npm", "curl"])
        fs.writeFileSync(path.join(bin, command), `#!/bin/sh\n: > "${attempted}"\nexit 99\n`, {
          mode: 0o755,
        });
      const env = { ...process.env, PATH: bin, TLA2TOOLS: "", JAVA: path.join(dir, "no-java") };

      const missingTlc = spawnSync(process.execPath, [cli, login, "--out", out], {
        encoding: "utf8",
        env,
      });

      assert.equal(missingTlc.status, 2);
      assert.match(missingTlc.stderr, /Cannot find TLC.*approval/);
      assert.equal(fs.existsSync(out), false);

      const missingJava = spawnSync(process.execPath, [cli, login, "--out", out], {
        encoding: "utf8",
        env: { ...env, TLA2TOOLS: path.join(dir, "existing.jar") },
      });

      assert.equal(missingJava.status, 2);
      assert.match(missingJava.stderr, /Cannot start Java.*no-java ENOENT.*approval/);
      assert.equal(fs.existsSync(out), false);

      fs.mkdirSync(out);
      fs.writeFileSync(path.join(out, "keep"), "original output");

      const occupied = spawnSync(process.execPath, [cli, login, "--out", out], {
        encoding: "utf8",
        env,
      });

      assert.equal(occupied.status, 2);
      assert.match(occupied.stderr, /not empty/);
      assert.equal(fs.readFileSync(path.join(out, "keep"), "utf8"), "original output");
      assert.equal(fs.existsSync(attempted), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("required TLC mode cannot silently skip when the jar is missing", () => {
  const result = spawnSync(process.execPath, [path.join(import.meta.dirname, "run-tests.mjs")], {
    encoding: "utf8",
    env: { ...process.env, PSTACK_REQUIRE_TLC: "1", TLA2TOOLS: "" },
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /PSTACK_REQUIRE_TLC=1 requires/);
});
