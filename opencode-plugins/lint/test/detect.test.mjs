import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { detectLinters } from "../src/detect.ts";

function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "opencode-lint-detect-"));

  t.after(() => rmSync(root, { force: true, recursive: true }));

  return root;
}

function write(root, relative, contents = "") {
  const file = path.join(root, relative);

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, contents);

  return file;
}

function executable(root, relative) {
  const file = write(root, relative, "#!/bin/sh\nexit 0\n");

  chmodSync(file, 0o755);

  return file;
}

function envWithPath(binDirectory) {
  return { env: { PATH: binDirectory, PATHEXT: process.env.PATHEXT } };
}

test("no project or linter returns no plans and never walks into parent directories", (t) => {
  const parent = fixture(t);

  write(parent, "package.json", JSON.stringify({ scripts: { lint: "oxlint ." } }));
  write(parent, ".oxlintrc.json", "{}");
  write(parent, "Cargo.toml");
  write(parent, "go.mod");
  write(parent, "pyproject.toml", "[tool.ruff]\n");
  write(parent, "package.blood");
  write(parent, ".clang-tidy");
  write(parent, ".shellcheckrc");
  write(parent, "main.c");
  write(parent, "main.py");
  write(parent, "scripts/check.sh");

  const project = path.join(parent, "sub", "directory");

  mkdirSync(project, { recursive: true });

  assert.deepEqual(detectLinters(project), []);
});

test("package lint scripts use bun and take precedence over standalone oxlint", (t) => {
  const root = fixture(t);

  write(root, "package.json", JSON.stringify({ scripts: { lint: "oxlint ." } }));
  write(root, ".oxlintrc.json", "{}");
  write(root, "node_modules/.bin/oxlint");

  const linters = detectLinters(root);

  assert.equal(linters.length, 1);
  assert.equal(linters[0].id, "bun-lint");
  assert.equal(linters[0].command, "bun");
  assert.deepEqual(linters[0].args, ["run", "lint"]);
  assert.equal(linters[0].cwd, root);
});

test("lint:check and lint:ci are used when the package has no lint script", (t) => {
  for (const name of ["lint:check", "lint:ci"]) {
    const root = fixture(t);

    write(root, "package.json", JSON.stringify({ scripts: { [name]: "eslint ." } }));

    const linters = detectLinters(root);

    assert.equal(linters.length, 1);
    assert.equal(linters[0].id, "bun-lint");
    assert.deepEqual(linters[0].args, ["run", name]);
  }
});

test("standalone oxlint is detected from config or dependency and prefers the local binary", (t) => {
  const configured = fixture(t);

  write(configured, ".oxlintrc.json", "{}");

  assert.deepEqual(
    detectLinters(configured).map((linter) => [linter.id, linter.command, linter.args]),
    [["oxlint", "oxlint", ["."]]],
  );

  const local = executable(configured, "node_modules/.bin/oxlint");

  assert.equal(detectLinters(configured)[0].command, local);

  const nonExecutable = fixture(t);

  write(nonExecutable, ".oxlintrc.json", "{}");
  write(nonExecutable, "node_modules/.bin/oxlint", "#!/bin/sh\n");

  assert.equal(detectLinters(nonExecutable)[0].command, "oxlint");

  const peerOnly = fixture(t);

  write(peerOnly, "package.json", JSON.stringify({ peerDependencies: { oxlint: "1.99.0" } }));
  assert.deepEqual(detectLinters(peerOnly, envWithPath(fixture(t))), []);

  const dependency = fixture(t);

  write(dependency, "package.json", JSON.stringify({ devDependencies: { oxlint: "1.99.0" } }));

  assert.deepEqual(
    detectLinters(dependency).map((linter) => [linter.id, linter.command, linter.args]),
    [["oxlint", "oxlint", ["."]]],
  );
});

test("rust and blood projects are detected from their root manifests", (t) => {
  const rust = fixture(t);

  write(rust, "Cargo.toml");

  assert.deepEqual(detectLinters(rust), [
    {
      id: "cargo-clippy",
      label: "cargo clippy",
      command: "cargo",
      args: ["clippy", "--all-targets", "--", "-D", "warnings"],
      cwd: rust,
    },
  ]);

  const locked = fixture(t);

  write(locked, "Cargo.toml");
  write(locked, "Cargo.lock");

  assert.deepEqual(detectLinters(locked)[0].args, [
    "clippy",
    "--locked",
    "--all-targets",
    "--",
    "-D",
    "warnings",
  ]);

  const blood = fixture(t);
  const workspace = fixture(t);

  write(blood, "package.blood");
  write(workspace, "workspace.blood");

  for (const root of [blood, workspace]) {
    assert.deepEqual(detectLinters(root), [
      {
        id: "blood-lint",
        label: "blood lint",
        command: "blood",
        args: ["lint"],
        cwd: root,
      },
    ]);
  }
});

test("clang-tidy requires a root config or compile database and C/C++ files", (t) => {
  const root = fixture(t);

  write(root, ".clang-tidy");
  assert.deepEqual(detectLinters(root), []);

  write(root, "include/only-header.hpp");
  assert.deepEqual(detectLinters(root), [
    {
      id: "clang-tidy",
      label: "clang-tidy",
      command: "clang-tidy",
      args: ["--warnings-as-errors=*", "include/only-header.hpp"],
      cwd: root,
    },
  ]);

  write(root, "src/main.cpp");
  write(root, "src/helper.h");
  write(root, "node_modules/skipped.cpp");
  write(root, "target/generated.cpp");

  assert.deepEqual(detectLinters(root)[0].args, ["--warnings-as-errors=*", "src/main.cpp"]);

  const sourcesOnly = fixture(t);

  write(sourcesOnly, "main.c");
  assert.deepEqual(detectLinters(sourcesOnly), []);

  const malformed = fixture(t);

  write(malformed, "main.c");
  write(malformed, "compile_commands.json", "{not json");
  assert.deepEqual(detectLinters(malformed), []);

  write(sourcesOnly, ".clang-tidy");
  assert.deepEqual(detectLinters(sourcesOnly)[0].args, ["--warnings-as-errors=*", "main.c"]);

  for (const database of [
    "[]",
    "{not json",
    JSON.stringify([{ directory: sourcesOnly, file: "missing.c" }]),
    JSON.stringify([{ directory: sourcesOnly, file: "../outside.c" }]),
  ]) {
    write(sourcesOnly, "compile_commands.json", database);
    assert.deepEqual(detectLinters(sourcesOnly)[0].args, ["--warnings-as-errors=*", "main.c"]);
  }
});

test("clang-tidy prefers compile database entries and resolves build directories", (t) => {
  const root = fixture(t);

  write(root, "src/main.c");
  write(root, "src/extra.cc");
  write(root, "outside.c");
  write(root, ".clang-tidy");
  write(
    root,
    "compile_commands.json",
    JSON.stringify([
      { directory: root, file: "src/main.c" },
      { directory: root, file: "src/extra.cc" },
      { directory: root, file: "src/main.c" },
      { directory: root, file: "missing.c" },
      { directory: root, file: "../outside.c" },
      { directory: root, file: 42 },
    ]),
  );

  assert.deepEqual(detectLinters(root)[0].args, [
    "--warnings-as-errors=*",
    "-p",
    root,
    "src/extra.cc",
    "src/main.c",
  ]);

  const build = fixture(t);

  write(build, "main.c");
  write(build, "src/other.cpp");
  write(
    build,
    "build/compile_commands.json",
    JSON.stringify([{ directory: build, file: "main.c" }]),
  );

  assert.deepEqual(detectLinters(build)[0].args, [
    "--warnings-as-errors=*",
    "-p",
    path.join(build, "build"),
    "main.c",
  ]);

  const dotted = fixture(t);

  write(dotted, "..generated.c");
  write(
    dotted,
    "compile_commands.json",
    JSON.stringify([{ directory: dotted, file: "..generated.c" }]),
  );

  assert.deepEqual(detectLinters(dotted)[0].args, [
    "--warnings-as-errors=*",
    "-p",
    dotted,
    "..generated.c",
  ]);
});

test("ruff prefers the project venv, PATH, uvx, then uv tool run", (t) => {
  const root = fixture(t);
  const emptyBin = fixture(t);

  write(root, "pyproject.toml", "[tool.ruff]\nline-length = 100\n");
  write(root, "src/main.py", "import os\n");

  assert.deepEqual(detectLinters(root, envWithPath(emptyBin))[0], {
    id: "ruff",
    label: "ruff",
    command: "ruff",
    args: ["check", "--no-fix", "."],
    cwd: root,
  });

  const bin = fixture(t);

  executable(bin, "uv");

  const uvOnly = detectLinters(root, envWithPath(bin))[0];

  assert.equal(uvOnly.command, "uv");
  assert.deepEqual(uvOnly.args, ["tool", "run", "ruff", "check", "--no-fix", "."]);

  executable(bin, "uvx");

  const uvx = detectLinters(root, envWithPath(bin))[0];

  assert.equal(uvx.command, "uvx");
  assert.deepEqual(uvx.args, ["ruff", "check", "--no-fix", "."]);

  executable(bin, "ruff");

  const direct = detectLinters(root, envWithPath(bin))[0];

  assert.equal(direct.command, "ruff");
  assert.deepEqual(direct.args, ["check", "--no-fix", "."]);

  const local = executable(root, ".venv/bin/ruff");
  const venv = detectLinters(root, envWithPath(bin))[0];

  assert.equal(venv.command, local);
  assert.deepEqual(venv.args, ["check", "--no-fix", "."]);
});

test("ruff detection accepts plain Python projects and explicit ruff configuration", (t) => {
  const emptyBin = fixture(t);
  const uvxBin = fixture(t);

  executable(uvxBin, "uvx");

  const pythonOnly = fixture(t);

  write(pythonOnly, "script.py", "print('hello')\n");
  assert.deepEqual(detectLinters(pythonOnly, envWithPath(emptyBin)), []);

  const detected = detectLinters(pythonOnly, envWithPath(uvxBin))[0];

  assert.equal(detected.command, "uvx");
  assert.deepEqual(detected.args, ["ruff", "check", "--no-fix", "."]);

  const manifestOnly = fixture(t);

  write(manifestOnly, "pyproject.toml", '[project]\nname = "demo"\n');

  const manifestDetected = detectLinters(manifestOnly, envWithPath(uvxBin))[0];

  assert.equal(manifestDetected.command, "uvx");
  assert.deepEqual(manifestDetected.args, ["ruff", "check", "--no-fix", "."]);

  const requirementsProject = fixture(t);

  write(requirementsProject, "requirements-dev.txt", "pytest>=8\n");

  const requirementsDetected = detectLinters(requirementsProject, envWithPath(uvxBin))[0];

  assert.equal(requirementsDetected.command, "uvx");
  assert.deepEqual(requirementsDetected.args, ["ruff", "check", "--no-fix", "."]);

  for (const file of ["ruff.toml", ".ruff.toml"]) {
    const configured = fixture(t);

    write(configured, file, "line-length = 100\n");
    write(configured, "main.py");

    const declared = detectLinters(configured, envWithPath(emptyBin))[0];

    assert.equal(declared.command, "ruff");
    assert.deepEqual(declared.args, ["check", "--no-fix", "."]);
  }

  const requirementsDeclaration = fixture(t);

  write(requirementsDeclaration, "requirements-dev.txt", "# lint tools\nruff>=0.14.9\n");

  const requirementsDeclared = detectLinters(requirementsDeclaration, envWithPath(emptyBin))[0];

  assert.equal(requirementsDeclared.command, "ruff");
  assert.deepEqual(requirementsDeclared.args, ["check", "--no-fix", "."]);

  const commentedRequirements = fixture(t);

  write(commentedRequirements, "requirements.txt", "# ruff\n");
  assert.deepEqual(detectLinters(commentedRequirements, envWithPath(emptyBin)), []);

  const commented = fixture(t);

  write(commented, "pyproject.toml", "# ruff is mentioned only in a comment\n");
  write(commented, "main.py");
  assert.deepEqual(detectLinters(commented, envWithPath(emptyBin)), []);

  const dependency = fixture(t);

  write(dependency, "pyproject.toml", '[dependency-groups]\ndev = ["ruff>=0.14.9"]\n');
  write(dependency, "main.py");
  assert.equal(detectLinters(dependency, envWithPath(emptyBin))[0].command, "ruff");
});

test("broad filesystem locations are skipped before lint detection", (t) => {
  const parent = fixture(t);
  const home = path.join(parent, "Users", "mike");
  const siblingHome = path.join(parent, "Users", "other");
  const project = path.join(home, "projects", "app");

  write(home, "package.json", JSON.stringify({ scripts: { lint: "oxlint ." } }));
  write(home, "pyproject.toml", "[tool.ruff]\n");
  write(home, "script.py", "print('hello')\n");
  write(home, ".clang-tidy");
  write(home, "main.c");
  write(siblingHome, ".oxlintrc.json", "{}");
  write(project, ".oxlintrc.json", "{}");

  assert.deepEqual(detectLinters(home, { home }), []);
  assert.deepEqual(detectLinters(path.dirname(home), { home }), []);
  assert.deepEqual(detectLinters(path.parse(home).root, { home }), []);
  assert.deepEqual(detectLinters(siblingHome, { home }), []);
  assert.deepEqual(
    detectLinters(project, { home }).map((linter) => linter.id),
    ["oxlint"],
  );

  if (process.platform !== "win32") {
    assert.deepEqual(detectLinters("/etc", { home }), []);
  }
});

test("go modules use golangci-lint when configured and available, otherwise go vet", (t) => {
  const root = fixture(t);
  const emptyBin = fixture(t);

  write(root, "go.mod", "module example.test/app\n\ngo 1.25\n");
  write(root, "main.go", "package main\n\nfunc main() {}\n");

  assert.deepEqual(detectLinters(root, envWithPath(emptyBin)), [
    {
      id: "go-vet",
      label: "go vet",
      command: "go",
      args: ["vet", "./..."],
      cwd: root,
    },
  ]);

  write(root, ".golangci.yaml", "linters:\n  enable:\n    - govet\n");
  assert.equal(detectLinters(root, envWithPath(emptyBin))[0].id, "go-vet");

  const bin = fixture(t);

  executable(bin, "golangci-lint");

  const configured = detectLinters(root, envWithPath(bin))[0];

  assert.equal(configured.id, "golangci-lint");
  assert.equal(configured.command, "golangci-lint");
  assert.deepEqual(configured.args, ["run"]);

  const local = executable(root, "bin/golangci-lint");
  const localPlan = detectLinters(root, envWithPath(emptyBin))[0];

  assert.equal(localPlan.command, local);
});

test("biome and shellcheck are detected from root configs without breaking script precedence", (t) => {
  const root = fixture(t);

  write(root, "package.json", JSON.stringify({ devDependencies: { "@biomejs/biome": "2.0.0" } }));
  write(root, "biome.json", "{}");

  const local = executable(root, "node_modules/.bin/biome");

  assert.deepEqual(
    detectLinters(root).map((linter) => linter.id),
    ["biome"],
  );
  assert.equal(detectLinters(root)[0].command, local);
  assert.deepEqual(detectLinters(root)[0].args, ["lint", "."]);

  write(root, "package.json", JSON.stringify({ scripts: { lint: "biome lint ." } }));
  assert.deepEqual(
    detectLinters(root).map((linter) => linter.id),
    ["bun-lint"],
  );

  const noBun = fixture(t);

  write(noBun, "package.json", JSON.stringify({ scripts: { lint: "biome lint ." } }));
  write(noBun, "biome.json", "{}");
  executable(noBun, "node_modules/.bin/biome");

  assert.deepEqual(
    detectLinters(noBun, envWithPath(fixture(t))).map((linter) => linter.id),
    ["biome"],
  );

  const shell = fixture(t);

  write(shell, ".shellcheckrc", "disable=SC2034\n");
  write(shell, "scripts/check.sh", "#!/bin/sh\necho ok\n");
  write(shell, "node_modules/ignored.sh", "#!/bin/sh\n");
  write(shell, ".venv/ignored.sh", "#!/bin/sh\n");

  assert.deepEqual(detectLinters(shell), [
    {
      id: "shellcheck",
      label: "shellcheck",
      command: "shellcheck",
      args: ["scripts/check.sh"],
      cwd: shell,
    },
  ]);

  const noShellFiles = fixture(t);

  write(noShellFiles, ".shellcheckrc", "disable=SC2034\n");
  assert.deepEqual(detectLinters(noShellFiles), []);
});

test("polyglot projects run every detected linter and malformed package.json is ignored", (t) => {
  const root = fixture(t);

  write(root, "package.json", "{not json");
  write(root, "Cargo.toml");
  write(root, "package.blood");
  write(root, ".clang-tidy");
  write(root, "main.c");

  assert.deepEqual(
    detectLinters(root).map((linter) => linter.id),
    ["cargo-clippy", "blood-lint", "clang-tidy"],
  );

  write(root, "package.json", JSON.stringify({ scripts: { lint: "oxlint ." } }));
  write(root, ".oxlintrc.json", "{}");

  assert.deepEqual(
    detectLinters(root).map((linter) => linter.id),
    ["bun-lint", "cargo-clippy", "blood-lint", "clang-tidy"],
  );
});
