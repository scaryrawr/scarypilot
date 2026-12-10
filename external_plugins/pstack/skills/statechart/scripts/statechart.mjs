#!/usr/bin/env node
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// skills/statechart/scripts/statechart.ts
import { spawn as spawn2 } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

// skills/statechart/scripts/kill.ts
import { spawn } from "node:child_process";
var killGroup = (pid) => new Promise((resolve) => {
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore" }).on("error", () => resolve()).on("exit", () => resolve());
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
  }
  resolve();
});

// skills/statechart/scripts/lean/ir.ts
var STANDARD_AXIOMS = ["propext", "Classical.choice", "Quot.sound"];
var COMPILER_AXIOMS = [
  "Lean.ofReduceBool",
  "Lean.ofReduceNat",
  "Lean.trustCompiler"
];
var STANDARD_SET = new Set(STANDARD_AXIOMS);
var COMPILER_SET = new Set(COMPILER_AXIOMS);
var shortName = (name) => {
  const parts = name.split(".");
  return parts[parts.length - 1] ?? name;
};

// skills/statechart/scripts/run.ts
import { inspect } from "node:util";

// skills/statechart/scripts/ir.ts
var EC = {
  TLC_INVARIANT_VIOLATED_INITIAL: 2107,
  TLC_PROPERTY_VIOLATED_INITIAL: 2108,
  TLC_INVARIANT_VIOLATED_BEHAVIOR: 2110,
  TLC_ACTION_PROPERTY_VIOLATED_BEHAVIOR: 2112,
  TLC_DEADLOCK_REACHED: 2114,
  TLC_TEMPORAL_PROPERTY_VIOLATED: 2116,
  TLC_BACK_TO_STATE: 2122,
  TLC_FINISHED: 2186,
  TLC_INIT_GENERATED1: 2190,
  TLC_INIT_GENERATED2: 2191,
  TLC_STATS: 2199,
  TLC_PROGRESS_STATS: 2200,
  TLC_STATE_PRINT2: 2217,
  TLC_STATE_PRINT3: 2218,
  TLC_SANY_END: 2219,
  TLC_SANY_START: 2220
};
var LEVEL = { NONE: 0, ERROR: 1, TLCBUG: 2, WARNING: 3, STATE: 4 };
var PART = 1 << 24;
var CHECK_DEADLOCK = "CHECK_DEADLOCK";

// skills/statechart/scripts/backends/plain-text.ts
var PREFIX = {
  [LEVEL.ERROR]: "Error: ",
  [LEVEL.TLCBUG]: "TLC Bug: ",
  [LEVEL.WARNING]: "Warning: ",
  [LEVEL.STATE]: "State "
};

// skills/statechart/scripts/frontends/config.ts
var SECTIONS = /* @__PURE__ */ new Map();
for (const section of [
  { key: "CONSTANT", plural: "CONSTANTS" },
  { key: CHECK_DEADLOCK, field: "checkDeadlock" },
  { key: "INIT", field: "init", undefinedNoun: "initial predicate" },
  { key: "NEXT", field: "next", undefinedNoun: "next state action" },
  { key: "SPECIFICATION", field: "spec", undefinedNoun: "name" },
  { key: "VIEW", field: "view", undefinedNoun: "view function" },
  { key: "SYMMETRY", field: "symmetry", undefinedNoun: "symmetry function" },
  { key: "TYPE", field: "type" },
  { key: "TYPE_CONSTRAINT", field: "typeConstraint" },
  { key: "INVARIANT", plural: "INVARIANTS", field: "invariants", undefinedNoun: "invariant" },
  { key: "PROPERTY", plural: "PROPERTIES", field: "properties", undefinedNoun: "property" },
  { key: "CONSTRAINT", plural: "CONSTRAINTS", field: "constraints", undefinedNoun: "constraint" },
  {
    key: "ACTION_CONSTRAINT",
    plural: "ACTION_CONSTRAINTS",
    field: "actionConstraints",
    undefinedNoun: "action constraint"
  }
]) {
  SECTIONS.set(section.key, section);
  if (section.plural) SECTIONS.set(section.plural, section);
}

// skills/statechart/scripts/frontends/value.ts
var BRACKET = new Int8Array(128);
for (const c of "<{[(") BRACKET[c.charCodeAt(0)] = 1;
for (const c of ">}])") BRACKET[c.charCodeAt(0)] = -1;

// skills/statechart/scripts/frontends/verdict.ts
var NAMED = /* @__PURE__ */ new Map([
  [EC.TLC_INVARIANT_VIOLATED_INITIAL, ["invariant", /^Invariant (.+) is violated by the initial/]],
  [EC.TLC_INVARIANT_VIOLATED_BEHAVIOR, ["invariant", /^Invariant (.+) is violated\.$/m]],
  [EC.TLC_PROPERTY_VIOLATED_INITIAL, ["property", /^Property (.+) is violated by the initial/]],
  [EC.TLC_ACTION_PROPERTY_VIOLATED_BEHAVIOR, ["property", /^Action property (.+) is violated\.$/m]]
]);
var DISTINCT = /* @__PURE__ */ new Map([
  [EC.TLC_INIT_GENERATED1, /(\d+) distinct states? generated/],
  [EC.TLC_INIT_GENERATED2, /with (\d+) of them distinct/],
  [EC.TLC_STATS, /(\d+) distinct states found/]
]);

// skills/statechart/scripts/run.ts
var messageOf = (error) => typeof error === "object" && error !== null && "message" in error && typeof error.message === "string" ? error.message : inspect(error);
var utf8 = new TextDecoder("utf-8", { ignoreBOM: true });

// skills/statechart/scripts/statechart.ts
var USAGE = `Usage: statechart SPEC.tla [--config FILE] [--view FILE] [--out DIR]
       statechart FILE.lean THEOREM [--view FILE] [--tactics] [--out DIR]

Checks SPEC.tla with TLC and draws its state graph as Mermaid, or elaborates FILE.lean and
compiles THEOREM's lemma dependency graph and proof tree to Mermaid flowcharts.
  --config FILE  TLC config (TLA+ only). Default: SPEC.cfg beside the spec.
  --view FILE    A module supplying plain-English labels, titles, and grouping.
                 TLA+ exports: state(vars), step(action, from, to), group(vars), colors, title.
                 state() returns a string for a flat chart, an array for parent states, or an
                 object for regions. colors gives each group blue, orange, purple, yellow,
                 teal, tan, or pink.
                 Lean exports: title, lemma(info), group(info), branch(info), caseLabel(tag, info).
  --tactics      Show raw Lean tactic lines inside proof-tree boxes (Lean only).
  --out DIR      Output folder (must be new or empty).
                 TLA+ default: SPEC-chart. Lean default: <short-theorem>-proof beside FILE.lean.
Exit code: 0 when every rule holds or the proof is clean, 1 when a rule breaks or the proof has
an audit finding (sorry, error, open goal, native computation, or non-standard axiom), 2 on
tool/check error, 130 or 143 on SIGINT or SIGTERM. Only exits 0 and 1 write output.`;
var stop;
var stopped = new Promise((resolve) => {
  for (const name of ["SIGINT", "SIGTERM"])
    process.on(name, () => {
      stop ??= name;
      resolve();
    });
});
var sanitizeDirName = (name) => name.replace(/[^A-Za-z0-9._-]+/g, "_");
var command;
try {
  const args = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: "string" },
      view: { type: "string" },
      out: { type: "string" },
      tactics: { type: "boolean" }
    }
  });
  const flags = args.values;
  const first = args.positionals[0];
  const isLean = first !== void 0 && first.endsWith(".lean");
  if (isLean) {
    if (flags.config !== void 0) throw new Error("--config applies only to TLA+ specs.");
    if (args.positionals.length !== 2) throw new Error("Give FILE.lean and THEOREM.");
    const [leanFile, theorem] = args.positionals;
    const out = flags.out ?? path.join(path.dirname(leanFile), `${sanitizeDirName(shortName(theorem))}-proof`);
    command = {
      mode: "lean",
      leanFile,
      theorem,
      viewFile: flags.view,
      tactics: flags.tactics === true,
      out
    };
  } else {
    if (flags.tactics === true) throw new Error("--tactics applies only to Lean files.");
    if (args.positionals.length !== 1) throw new Error("Give one SPEC.tla.");
    const [specFile] = args.positionals;
    const configFile = flags.config ?? specFile.replace(/\.tla$/, ".cfg");
    const out = flags.out ?? specFile.replace(/\.tla$/, "-chart");
    command = { mode: "tla", specFile, configFile, viewFile: flags.view, out };
  }
} catch (error) {
  console.error(`${messageOf(error)}

${USAGE}`);
  process.exit(2);
}
var codeOf = (error) => error instanceof Error && "code" in error ? error.code : void 0;
try {
  if (command.mode === "tla" && !fs.existsSync(command.configFile))
    throw new Error(`Cannot find the TLC config ${command.configFile}. Pass --config FILE.`);
  if (command.mode === "lean" && !process.env.STATECHART_LEAN_REPLAY && !fs.existsSync(command.leanFile))
    throw new Error(`Cannot find Lean file ${command.leanFile}.`);
  if (command.mode === "lean" && command.viewFile && !fs.existsSync(command.viewFile))
    throw new Error(`Cannot find the view file ${command.viewFile}.`);
  const { out } = command;
  let entries = [];
  let dest;
  try {
    entries = fs.readdirSync(out);
    dest = fs.realpathSync(out);
  } catch (error) {
    if (codeOf(error) !== "ENOENT")
      throw new Error(
        `${out} cannot be the output folder. ${messageOf(error)}. Pass --out with a new folder.`,
        { cause: error }
      );
    if (fs.lstatSync(out, { throwIfNoEntry: false }))
      throw new Error(
        `${out} cannot be the output folder. It is a broken link. Pass --out with a new folder.`,
        { cause: error }
      );
    dest = path.resolve(out);
  }
  if (entries.length)
    throw new Error(
      `${out} is not empty. It has ${entries.sort()[0]}. The command writes only to a new or empty folder. Pass --out with a new folder.`
    );
  let base = path.dirname(dest);
  while (!fs.existsSync(base)) base = path.dirname(base);
  const stage = fs.mkdtempSync(path.join(base, `.${path.basename(dest)}.statechart-`));
  const done = path.join(stage, "done");
  let tmp;
  let janitor;
  let exitCode;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "statechart-"));
    const runtime = process.versions.deno ? [
      "run",
      "--quiet",
      "--no-prompt",
      "--allow-read",
      "--allow-write",
      "--allow-run",
      "--allow-env"
    ] : process.execArgv;
    const workerArgs = command.mode === "lean" ? [
      "lean",
      stage,
      command.leanFile,
      command.theorem,
      command.tactics ? "1" : "0",
      ...command.viewFile ? [command.viewFile] : []
    ] : [
      "tla",
      stage,
      command.specFile,
      command.configFile,
      ...command.viewFile ? [command.viewFile] : []
    ];
    const worker = spawn2(
      process.execPath,
      [
        ...runtime,
        path.join(
          import.meta.dirname,
          import.meta.url.endsWith(".mjs") ? "worker.mjs" : "worker.ts"
        ),
        ...workerArgs
      ],
      {
        detached: true,
        stdio: ["ignore", "inherit", "inherit"],
        env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp }
      }
    );
    const workerPid = worker.pid;
    if (workerPid === void 0) throw new Error("Cannot start the statechart worker.");
    janitor = spawn2(
      process.execPath,
      [
        ...runtime,
        path.join(
          import.meta.dirname,
          import.meta.url.endsWith(".mjs") ? "janitor.mjs" : "janitor.ts"
        ),
        String(workerPid),
        stage,
        tmp
      ],
      { detached: true, stdio: ["pipe", "ignore", "ignore"] }
    );
    const toJanitor = janitor.stdin;
    toJanitor?.on("error", () => {
    });
    const exited = new Promise(
      (resolve) => worker.on("exit", (code) => {
        toJanitor?.write("exited\n");
        resolve(code ?? 2);
      })
    );
    await Promise.race([stopped, exited]);
    const running = worker.exitCode === null && worker.signalCode === null;
    const groupOutlivesWorker = process.platform !== "win32";
    if (worker.pid !== void 0 && (running || groupOutlivesWorker)) await killGroup(worker.pid);
    const verdict = await exited;
    if (stop) {
      console.error(`${stop} stopped the check, so the command wrote nothing.`);
      exitCode = 128 + os.constants.signals[stop];
    } else if (worker.signalCode) {
      console.error(`${worker.signalCode} killed the check, so the command wrote nothing.`);
      exitCode = 2;
    } else if ((verdict === 0 || verdict === 1) && fs.existsSync(done)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      try {
        fs.renameSync(done, dest);
      } catch (error) {
        if (codeOf(error) !== "ENOTEMPTY" && codeOf(error) !== "EEXIST") throw error;
        throw new Error(
          `${path.join(out, fs.readdirSync(dest).sort()[0])} appeared while the check ran, so the command wrote nothing. Pass --out with a new folder.`,
          { cause: error }
        );
      }
      process.stdout.write(fs.readFileSync(path.join(dest, "report.md")));
      console.log(`
Wrote ${out}`);
      exitCode = verdict;
    } else exitCode = 2;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    janitor?.kill("SIGKILL");
  }
  process.exit(exitCode);
} catch (error) {
  console.error(messageOf(error));
  process.exit(2);
}
