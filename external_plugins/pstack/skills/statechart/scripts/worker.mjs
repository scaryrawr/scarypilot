import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// skills/statechart/scripts/worker.ts
import { Buffer as Buffer2 } from "node:buffer";
import fs3 from "node:fs";
import path3 from "node:path";
import { pathToFileURL } from "node:url";
import { inspect as inspect2 } from "node:util";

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
var RERUN_STATES = 1e5;
var CHART_STATES = 500;
var checked = /* @__PURE__ */ Symbol("checked");
var isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isStrings = (v) => Array.isArray(v) && v.every((s) => typeof s === "string");
var PART = 1 << 24;
var byText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var list = (items, and = "and") => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`;
var ESCAPES = {
  '"': '\\"',
  "\\": "\\\\",
  "\n": "\\n",
  "	": "\\t",
  "\r": "\\r",
  "\f": "\\f"
};
var quote = (s) => `"${s.replace(/["\\\n\t\r\f]/g, (c) => ESCAPES[c])}"`;
var joined = (items, sep) => {
  let s = "";
  for (let i = 0; i < items.length; i++) s += (i ? sep : "") + show(items[i]);
  return s;
};
var show = (v) => {
  switch (typeof v) {
    case "boolean":
      return v ? "TRUE" : "FALSE";
    case "number":
      return String(v);
    case "string":
      return quote(v);
  }
  switch (v.kind) {
    case "model":
      return v.name;
    case "interval":
      return `${v.lo}..${v.hi}`;
    case "set":
      return `{${joined(v.members, ", ")}}`;
    case "function": {
      if (v.printedAs === "tuple") return `<<${joined(v.values, ", ")}>>`;
      const record = v.printedAs === "record";
      let s = record ? "[" : "(";
      for (let i = 0; i < v.keys.length; i++)
        s += record ? `${i ? ", " : ""}${String(v.keys[i])} |-> ${show(v.values[i])}` : `${i ? " @@ " : ""}${show(v.keys[i])} :> ${show(v.values[i])}`;
      return s + (record ? "]" : ")");
    }
  }
};
var must = (map, key2) => {
  const value = map.get(key2);
  if (value === void 0) throw new Error(`The chart lost track of ${JSON.stringify(key2)}.`);
  return value;
};
var append = (groups, key2, item) => {
  const group = groups.get(key2);
  if (group) group.push(item);
  else groups.set(key2, [item]);
};
var seqOf = (bug, index) => {
  const seq = [must(index, bug.start)];
  for (const p of bug.path) seq.push(must(index, p.state));
  return seq;
};
var loopOf = (bug, index) => new Set(bug.loop === void 0 ? [] : seqOf(bug, index).slice(bug.loop));
var defaultState = (vars) => {
  const entries = Object.entries(vars);
  if (entries.length === 1) return show(entries[0][1]);
  const parts = [];
  for (const [k, v] of entries) parts.push(`${k}=${show(v)}`);
  return parts.join(" ");
};
var stateText = (vars) => {
  const parts = [];
  for (const [k, v] of Object.entries(vars)) parts.push(`${k} = ${show(v)}`);
  return parts.join(" /\\ ");
};
var count = (n) => {
  const items = new Int32Array(n);
  for (let i = 0; i < n; i++) items[i] = i;
  return items;
};
var sortBy = (items, keys2) => {
  for (let k = keys2.length - 1; k >= 0; k--) {
    const key2 = keys2[k];
    let size = 0;
    for (let p = 0; p < items.length; p++) if (key2[items[p]] >= size) size = key2[items[p]] + 1;
    const start = new Int32Array(size + 1);
    for (let p = 0; p < items.length; p++) start[key2[items[p]] + 1]++;
    for (let v = 0; v < size; v++) start[v + 1] += start[v];
    const sorted = new Int32Array(items.length);
    for (let p = 0; p < items.length; p++) sorted[start[key2[items[p]]]++] = items[p];
    items = sorted;
  }
  return items;
};
var tupleKey = (parts) => JSON.stringify(parts);
var unkey = (k) => {
  const parts = JSON.parse(k);
  if (!isStrings(parts)) throw new Error(`The chart cannot read the key ${k}.`);
  return parts;
};
function holds(condition, others) {
  switch (condition.kind) {
    case "and":
      for (let j = 0; j < others.length; j++)
        if (!condition.otherKeys[j].has(others[j])) return false;
      return true;
    case "or":
      for (let j = 0; j < others.length; j++)
        if (condition.otherKeys[j].has(others[j])) return true;
      return false;
    case "tuples":
      return condition.otherTuples.has(tupleKey(others));
  }
}
var ruleKey = (rule) => tupleKey([rule.kind, rule.name]);
var hasRule = (rules, rule) => {
  for (const r of rules) if (r.kind === rule.kind && r.name === rule.name) return true;
  return false;
};
var ascending = (keys2) => {
  for (let i = 1; i < keys2.length; i++) if (keys2[i - 1] > keys2[i]) return false;
  return true;
};
var span = (lo, hi) => hi > lo ? `${lo}..${hi}` : String(lo);
var setKey = (members) => {
  const ints = [];
  let others = [];
  for (const m of members)
    if (typeof m === "number") ints.push(m);
    else others.push(key(m));
  for (let i = 1; i < ints.length; i++)
    if (ints[i - 1] >= ints[i]) {
      ints.sort((a, b) => a - b);
      break;
    }
  if (!ascending(others)) others = others.sort(byText);
  let s = "{";
  for (let i = 0; i < ints.length; ) {
    let j = i;
    while (j + 1 < ints.length && ints[j + 1] - ints[j] <= 1) j++;
    s += `${s.length > 1 ? "," : ""}${span(ints[i], ints[j])}`;
    i = j + 1;
  }
  for (let i = 0; i < others.length; i++)
    if (!i || others[i] !== others[i - 1]) s += (s.length > 1 ? "," : "") + others[i];
  return s + "}";
};
var functionKey = ({ keys: keys2, values }) => {
  const order = [];
  const keyTexts = [];
  let ints = 0;
  for (let i = 0; i < keys2.length; i++) {
    order.push(i);
    keyTexts.push(key(keys2[i]));
    if (typeof keys2[i] === "number") ints++;
  }
  const rank = (i) => {
    const value = keys2[i];
    return typeof value === "number" ? value : Infinity;
  };
  order.sort((a, b) => rank(a) - rank(b) || byText(keyTexts[a], keyTexts[b]) || a - b);
  let tuple = ints === keys2.length;
  for (let i = 0; tuple && i < order.length; i++) tuple = keys2[order[i]] === i + 1;
  let s = tuple ? "<<" : "(";
  for (let i = 0, kept = 0; i < order.length; i++) {
    const k = order[i];
    if (i && keyTexts[k] === keyTexts[order[i - 1]]) continue;
    const v = key(values[k]);
    s += tuple ? `${kept++ ? "," : ""}${v}` : `${kept++ ? "@@" : ""}${keyTexts[k]}:>${v}`;
  }
  return s + (tuple ? ">>" : ")");
};
var keys = /* @__PURE__ */ new WeakMap();
var key = (v) => {
  switch (typeof v) {
    case "boolean":
      return v ? "TRUE" : "FALSE";
    case "number":
      return String(v);
    case "string":
      return JSON.stringify(v);
  }
  if (v.kind === "model") return v.name;
  let k = keys.get(v);
  if (k === void 0) {
    k = v.kind === "interval" ? `{${v.lo > v.hi ? "" : span(v.lo, v.hi)}}` : v.kind === "set" ? setKey(v.members) : functionKey(v);
    keys.set(v, k);
  }
  return k;
};
var stateKey = (values) => {
  let k = "";
  for (let i = 0; i < values.length; i++) k += (i ? "," : "") + key(values[i]);
  return k;
};
var memo = (make, limit = 1 << 16) => {
  const cache = /* @__PURE__ */ new Map();
  return (k) => {
    let v = cache.get(k);
    if (v === void 0) {
      if (cache.size >= limit) cache.clear();
      cache.set(k, v = make(k));
    }
    return v;
  };
};
var valuesOf = (vars, names2) => {
  const values = [];
  for (const n of names2) values.push(vars[n]);
  return values;
};
var findTrace = (counterexample, names2, rule, find) => {
  const trace = [];
  for (const { action, vars } of counterexample) {
    const values = valuesOf(vars, names2);
    trace.push({ action, vars, values, id: find(values) });
  }
  const end = trace.length - 1;
  if (end < 0) throw new Error(`TLC's trace for ${rule.name} has no states.`);
  for (let i = 0; i < end; i++)
    if (trace[i].id === void 0)
      throw new Error(
        `TLC's trace for ${rule.name} has a state before its last that the dump does not list.`
      );
  return trace;
};
var findLoop = ({ seq, loop }, names2, find) => {
  const found = [];
  for (const { action, vars } of seq)
    found.push({ action, id: vars && find(valuesOf(vars, names2)) });
  return { seq: found, loop };
};
var pastState = (vars, start, marked, excluded) => {
  const breaks = [];
  for (const r of marked) if (!hasRule(breaks, r)) breaks.push(r);
  return { vars, start, breaks, ends: [], past: true, excluded };
};
var CHECK_DEADLOCK = "CHECK_DEADLOCK";
var deadlockRule = ({ invariants, properties }) => ({
  kind: "deadlock",
  name: invariants.includes("NoDeadlock") || properties.includes("NoDeadlock") ? CHECK_DEADLOCK : "NoDeadlock"
});
var hasSection = ({ written }, ...keys2) => {
  for (const s of written) if (keys2.includes(s.key)) return true;
  return false;
};
var stateRules = (spec) => {
  const rules = [];
  for (const name of spec.invariants) rules.push({ kind: "invariant", name });
  if (spec.deadlock) rules.push(deadlockRule(spec));
  return rules;
};

// skills/statechart/scripts/frontends/view.ts
var projected = /* @__PURE__ */ new WeakMap();
var json = (v) => {
  if (typeof v !== "object") return v;
  if (v.kind === "model") return v.name;
  let j = projected.get(v);
  if (j === void 0) {
    if (v.kind === "interval") {
      const members = [];
      for (let k = v.lo; k <= v.hi; k++) members.push(k);
      j = members;
    } else if (v.kind === "set") {
      const members = [];
      for (const m of v.members) members.push(json(m));
      j = members;
    } else {
      const fields = [];
      for (let i = 0; i < v.keys.length; i++) {
        const k = json(v.keys[i]);
        fields.push([typeof k === "object" ? JSON.stringify(k) : String(k), json(v.values[i])]);
      }
      j = Object.fromEntries(fields);
    }
    projected.set(v, j);
  }
  return j;
};
var projectedVars = /* @__PURE__ */ new WeakMap();
var jsonVars = (vars) => {
  let j = projectedVars.get(vars);
  if (j === void 0) {
    const fields = [];
    for (const [name, v] of Object.entries(vars)) fields.push([name, json(v)]);
    j = Object.fromEntries(fields);
    projectedVars.set(vars, j);
  }
  return j;
};
var THEME_COLORS = ["blue", "orange", "purple", "yellow", "teal", "tan", "pink"];
var isFunction = (v) => typeof v === "function";
var isPlainObject = (v) => {
  if (typeof v !== "object" || v === null) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
var isString = (v) => typeof v === "string";
var VIEW_EXPORTS = ["state", "step", "group", "colors", "title"];
function checkView(view, inspect3) {
  const literal = (v) => typeof v === "string" ? JSON.stringify(v) : inspect3(v, { breakLength: Infinity });
  const extra = [];
  for (const name of Object.keys(view)) if (!VIEW_EXPORTS.includes(name)) extra.push(name);
  if (extra.length)
    throw new Error(
      `The view exports ${list(extra)}, which the command does not read. Export only ${list(VIEW_EXPORTS)}.`
    );
  const wrong = [];
  const pick = (name, kind, fits) => {
    const v = view[name];
    if (v === void 0 || fits(v)) return v;
    wrong.push(`${name} must be ${kind}`);
    return void 0;
  };
  const state = pick("state", "a function", isFunction);
  const step2 = pick("step", "a function", isFunction);
  const group = pick("group", "a function", isFunction);
  const exported = pick("colors", "a plain object", isPlainObject);
  const title = pick("title", "a string", isString);
  if (wrong.length) throw new Error(`The view's ${list(wrong)}.`);
  if (group !== void 0 && exported === void 0)
    throw new Error("The view exports group() but no colors. Give each group a color in colors.");
  const colors = /* @__PURE__ */ Object.create(null);
  const bad = [];
  for (const [name, color] of Object.entries(exported ?? {})) {
    if (typeof color === "string" && THEME_COLORS.includes(color)) colors[name] = color;
    else bad.push(`${JSON.stringify(name)} the color ${literal(color)}`);
  }
  if (bad.length)
    throw new Error(
      `The view's colors give ${list(bad)}. Give each group ${list(THEME_COLORS, "or")}.`
    );
  const named = group && ((vars) => {
    const g = group(jsonVars(vars));
    if (g !== void 0 && !Object.hasOwn(colors, typeof g === "symbol" ? g : String(g)))
      throw new Error(
        `The view's group() returned ${literal(g)}, which colors does not name. Give each group a color in colors.`
      );
    return g;
  });
  return {
    state: state && ((vars) => state(jsonVars(vars))),
    step: step2 && ((action, from, to) => step2(action, jsonVars(from), jsonVars(to))),
    group: named,
    colors,
    title,
    [checked]: true
  };
}

// skills/statechart/scripts/lean/ir.ts
var FORMAT_VERSION = 1;
var SUPPORTED_LEAN = "v4.34.1";
var STANDARD_AXIOMS = ["propext", "Classical.choice", "Quot.sound"];
var COMPILER_AXIOMS = [
  "Lean.ofReduceBool",
  "Lean.ofReduceNat",
  "Lean.trustCompiler"
];
var LEMMA_NODES = 60;
var PROOF_BLOCKS = 40;
var BLOCK_LINES = 8;
var BLOCK_HYPS = 3;
var LINE_WIDTH = 64;
var DECL_KINDS = [
  "theorem",
  "axiom",
  "def",
  "opaque",
  "inductive",
  "constructor",
  "recursor",
  "quot"
];
var leanViewChecked = /* @__PURE__ */ Symbol("leanViewChecked");
var STANDARD_SET = new Set(STANDARD_AXIOMS);
var COMPILER_SET = new Set(COMPILER_AXIOMS);
var NATIVE_AXIOM_RE = /(?:^|\.)_native\.[^.]+\.ax(?:_\d+)?$/;
var STANDARD_CASE_TAGS = {
  mp: "Forward",
  mpr: "Reverse",
  inl: "Left case",
  inr: "Right case",
  zero: "Base case",
  succ: "Inductive step",
  nil: "Empty list",
  cons: "Non-empty list",
  true: "When true",
  false: "When false"
};
var byText2 = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var list2 = (items, join = "and") => items.length <= 2 ? items.join(` ${join} `) : `${items.slice(0, -1).join(", ")}, ${join} ${items[items.length - 1]}`;
var isStandardAxiom = (name) => STANDARD_SET.has(name);
var isNativeAxiom = (name) => COMPILER_SET.has(name) || NATIVE_AXIOM_RE.test(name);
var isSyntheticNativeAx = (name) => NATIVE_AXIOM_RE.test(name);
var sortUnique = (items) => [...new Set(items)].sort(byText2);
var edgeKey = (edge) => `${edge.from}\0${edge.to}`;
var shortName = (name) => {
  const parts = name.split(".");
  return parts[parts.length - 1] ?? name;
};
var firstSentence = (doc) => {
  const clean = doc.replace(/\s+/g, " ").trim();
  const match = clean.match(/^(.+?[.!?])(?:\s|$)/);
  return match ? match[1] : clean;
};
var clipLine = (text, width = LINE_WIDTH) => {
  const clean = text.replace(/\s+/g, " ").trim();
  const points = Array.from(clean);
  if (points.length <= width) return clean;
  const maxContent = Math.max(1, width - 1);
  if (points[maxContent] === " ") {
    return `${points.slice(0, maxContent).join("").replace(/[,:;([-]+$/, "").trimEnd()}\u2026`;
  }
  const slice = points.slice(0, maxContent);
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > 0) {
    return `${slice.slice(0, lastSpace).join("").replace(/[,:;([-]+$/, "").trimEnd()}\u2026`;
  }
  return `${slice.join("")}\u2026`;
};
var summarizeDoc = (doc, width = LINE_WIDTH) => {
  const clean = firstSentence(doc).replaceAll("`", "").replace(/\s+/g, " ").trim();
  const points = Array.from(clean);
  if (points.length <= width) return clean;
  const colonAt = clean.indexOf(": ");
  if (colonAt >= 0) {
    const prefix = clean.slice(0, colonAt).trimEnd();
    const prefixLen = Array.from(prefix).length;
    if (prefixLen >= 12 && prefixLen <= width) return prefix;
  }
  return clipLine(clean, width);
};
var stripCasePrefix = (input) => {
  let best = input.rawTag;
  let longest = -1;
  for (const anc of input.ancestorTags) {
    if (!anc) continue;
    const prefix = `${anc}.`;
    if (input.rawTag.startsWith(prefix) && prefix.length > longest) {
      longest = prefix.length;
      best = input.rawTag.slice(prefix.length);
    }
  }
  return best;
};
var humanCaseTag = (tag) => tag.split(".").map((segment) => STANDARD_CASE_TAGS[segment] ?? segment).join(" / ");
var placeLeq = (a, b) => a.line < b.line || a.line === b.line && a.column <= b.column;
var spanContainsPlace = (span3, at) => placeLeq({ line: span3.line, column: span3.column }, at) && placeLeq(at, { line: span3.endLine, column: span3.endColumn });
var spanContainsSpan = (outer, inner) => placeLeq(
  { line: outer.line, column: outer.column },
  { line: inner.line, column: inner.column }
) && placeLeq(
  { line: inner.endLine, column: inner.endColumn },
  { line: outer.endLine, column: outer.endColumn }
);
var spanStrictlyInside = (outer, inner) => spanContainsSpan(outer, inner) && (outer.line !== inner.line || outer.column !== inner.column || outer.endLine !== inner.endLine || outer.endColumn !== inner.endColumn);
var spanSize = (span3) => (span3.endLine - span3.line) * 1e4 + (span3.endColumn - span3.column);
var hasSubtreeMark = (block) => {
  if (block.marks.size > 0) return true;
  for (const child2 of block.into) {
    if (hasSubtreeMark(child2)) return true;
  }
  return false;
};
var trustStatusOf = (input) => {
  if (input.own.some((d) => d.kind === "error")) return "error";
  if (input.own.some((d) => d.kind === "sorry")) return "sorry";
  if (input.own.some((d) => d.kind === "native")) return "native";
  if (input.own.some((d) => d.kind === "axiom")) return "axiom";
  if (input.below.length > 0) return "restsOn";
  return "clean";
};
var branchStatusOf = (marks) => {
  if (marks.has("error")) return "error";
  if (marks.has("sorry")) return "sorry";
  if (marks.has("open")) return "open";
  if (marks.has("restsOn")) return "restsOn";
  return "clean";
};
var doubtKey = (d) => {
  switch (d.kind) {
    case "sorry":
    case "error":
      return `${d.kind}\0${d.in}\0${d.at ? `${d.at.line}:${d.at.column}` : ""}`;
    case "axiom":
    case "native":
      return `${d.kind}\0${d.name}`;
    default: {
      const _exhaustive = d;
      return _exhaustive;
    }
  }
};
var formatDoubt = (d) => {
  switch (d.kind) {
    case "sorry":
      return d.at ? `unproven gap (sorry) in ${d.in} (${d.at.line}:${d.at.column})` : `unproven gap (sorry) in ${d.in}`;
    case "error":
      return d.at ? `failing step in ${d.in} (${d.at.line}:${d.at.column})` : `failing step in ${d.in}`;
    case "native":
      return `unchecked native code (${d.name})`;
    case "axiom":
      return `custom axiom ${d.name}`;
    default: {
      const _exhaustive = d;
      return _exhaustive;
    }
  }
};

// skills/statechart/scripts/lean/frontends/view.ts
var VIEW_EXPORTS2 = ["title", "lemma", "group", "branch", "caseLabel"];
var TITLE_KEYS = ["lemmas", "proof"];
var LEMMA_KEYS = ["label", "group", "hide"];
var BRANCH_KEYS = ["label", "detail"];
var isFunction2 = (v) => typeof v === "function";
var isPlainObject2 = (v) => {
  if (typeof v !== "object" || v === null) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
var isValidLabel = (v) => typeof v === "string" && v.trim() !== "" && !/\bundefined\b|\bNaN\b|\[object Object\]/.test(v);
function checkLeanView(view, inspect3) {
  const literal = (v) => typeof v === "string" ? JSON.stringify(v) : inspect3(v, { breakLength: Infinity });
  const extra = Object.keys(view).filter((name) => !VIEW_EXPORTS2.includes(name));
  if (extra.length > 0) {
    throw new Error(
      `The view exports ${list2(extra)}, which the command does not read. Export only ${list2(VIEW_EXPORTS2)}.`
    );
  }
  let title;
  const rawTitle = view.title;
  if (rawTitle !== void 0) {
    if (typeof rawTitle === "string") {
      if (!isValidLabel(rawTitle)) {
        throw new Error(`The view's title must be a non-empty string, got ${literal(rawTitle)}.`);
      }
      title = { lemmas: rawTitle, proof: rawTitle };
    } else if (isPlainObject2(rawTitle)) {
      const badKeys = Object.keys(rawTitle).filter((k) => !TITLE_KEYS.includes(k));
      if (badKeys.length > 0) {
        throw new Error(
          `The view's title has unknown keys ${list2(badKeys)}. Use only ${list2(TITLE_KEYS)}.`
        );
      }
      const lemmas = rawTitle.lemmas;
      const proof = rawTitle.proof;
      if (lemmas !== void 0 && !isValidLabel(lemmas)) {
        throw new Error(
          `The view's title.lemmas must be a non-empty string, got ${literal(lemmas)}.`
        );
      }
      if (proof !== void 0 && !isValidLabel(proof)) {
        throw new Error(
          `The view's title.proof must be a non-empty string, got ${literal(proof)}.`
        );
      }
      title = { lemmas, proof };
    } else {
      throw new Error("The view's title must be a string or a plain object { lemmas?, proof? }.");
    }
  }
  const wrong = [];
  const pickFn = (name) => {
    const v = view[name];
    if (v === void 0 || isFunction2(v)) return v;
    wrong.push(`${name} must be a function`);
    return void 0;
  };
  const rawLemma = pickFn("lemma");
  const rawGroup = pickFn("group");
  const rawBranch = pickFn("branch");
  const rawCaseLabel = pickFn("caseLabel");
  if (wrong.length > 0) throw new Error(`The view's ${list2(wrong)}.`);
  const lemma = rawLemma && ((info) => {
    const res = rawLemma(info);
    if (res === void 0) return void 0;
    if (res === null) return { hide: true };
    if (typeof res === "string") {
      if (!isValidLabel(res)) {
        throw new Error(
          `The view's lemma() returned ${literal(res)} for ${info.userName}. Return a non-empty string, { label, group?, hide? }, null, or undefined.`
        );
      }
      return { hide: false, label: res, group: void 0 };
    }
    if (isPlainObject2(res)) {
      const badKeys = Object.keys(res).filter((k) => !LEMMA_KEYS.includes(k));
      if (badKeys.length > 0) {
        throw new Error(
          `The view's lemma() returned unknown keys ${list2(badKeys)} for ${info.userName}. Use only ${list2(LEMMA_KEYS)}.`
        );
      }
      if (res.hide !== void 0 && typeof res.hide !== "boolean") {
        throw new Error(
          `The view's lemma() returned non-boolean hide ${literal(res.hide)} for ${info.userName}.`
        );
      }
      if (res.hide === true) return { hide: true };
      if (!isValidLabel(res.label)) {
        throw new Error(
          `The view's lemma() returned invalid label ${literal(res.label)} for ${info.userName}.`
        );
      }
      if (res.group !== void 0 && !isValidLabel(res.group)) {
        throw new Error(
          `The view's lemma() returned invalid group ${literal(res.group)} for ${info.userName}.`
        );
      }
      return { hide: false, label: res.label, group: res.group };
    }
    throw new Error(
      `The view's lemma() returned ${literal(res)} for ${info.userName}. Return a non-empty string, { label, group?, hide? }, null, or undefined.`
    );
  });
  const group = rawGroup && ((info) => {
    const res = rawGroup(info);
    if (res === void 0 || res === null) return res;
    if (isValidLabel(res)) return res;
    throw new Error(
      `The view's group() returned ${literal(res)} for ${info.userName}. Return a non-empty string, null, or undefined.`
    );
  });
  const branch = rawBranch && ((info) => {
    const res = rawBranch(info);
    if (res === void 0) return void 0;
    if (typeof res === "string") {
      if (!isValidLabel(res)) {
        throw new Error(
          `The view's branch() returned ${literal(res)} for ${info.id}. Return a non-empty string, { label, detail? }, or undefined.`
        );
      }
      return { label: res, detail: void 0 };
    }
    if (isPlainObject2(res)) {
      const badKeys = Object.keys(res).filter((k) => !BRANCH_KEYS.includes(k));
      if (badKeys.length > 0) {
        throw new Error(
          `The view's branch() returned unknown keys ${list2(badKeys)} for ${info.id}. Use only ${list2(BRANCH_KEYS)}.`
        );
      }
      if (!isValidLabel(res.label)) {
        throw new Error(
          `The view's branch() returned invalid label ${literal(res.label)} for ${info.id}.`
        );
      }
      if (res.detail !== void 0 && !isValidLabel(res.detail)) {
        throw new Error(
          `The view's branch() returned invalid detail ${literal(res.detail)} for ${info.id}.`
        );
      }
      return { label: res.label, detail: res.detail };
    }
    throw new Error(
      `The view's branch() returned ${literal(res)} for ${info.id}. Return a non-empty string, { label, detail? }, or undefined.`
    );
  });
  const caseLabel = rawCaseLabel && ((tag, info) => {
    const res = rawCaseLabel(tag, info);
    if (res === void 0) return void 0;
    if (isValidLabel(res)) return res;
    throw new Error(
      `The view's caseLabel() returned ${literal(res)} for ${tag}. Return a non-empty string or undefined.`
    );
  });
  return {
    [leanViewChecked]: true,
    title,
    lemma,
    group,
    branch,
    caseLabel
  };
}

// skills/statechart/scripts/lean/backends/lemma-chart.ts
function displayNames(target, names2, userNames) {
  const targetUser = userNames.get(target) ?? target;
  const dot = targetUser.indexOf(".");
  const prefix = dot === -1 ? "" : targetUser.slice(0, dot + 1);
  const counts = /* @__PURE__ */ new Map();
  const stripped = /* @__PURE__ */ new Map();
  for (const name of names2) {
    const u = userNames.get(name) ?? name;
    const s = prefix && u.startsWith(prefix) ? u.slice(prefix.length) : u;
    stripped.set(name, s);
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  const out = /* @__PURE__ */ new Map();
  for (const name of names2) {
    const s = stripped.get(name) ?? name;
    out.set(name, (counts.get(s) ?? 0) > 1 ? userNames.get(name) ?? name : s);
  }
  return out;
}
function doubtSummary(doubts, ownerUserName) {
  const tags = [];
  if (doubts.some((d) => d.kind === "error")) tags.push("Failing step");
  const sorryDoubts = doubts.filter(
    (d) => d.kind === "sorry"
  );
  if (sorryDoubts.length > 0) {
    const otherOwners = [
      ...new Set(sorryDoubts.flatMap((d) => d.in !== ownerUserName ? [d.in] : []))
    ].sort(byText2);
    if (otherOwners.length > 0 && sorryDoubts.every((d) => d.in !== ownerUserName)) {
      tags.push(clipLine(`Unproven gap (sorry in ${otherOwners.join(", ")})`, LINE_WIDTH));
    } else {
      tags.push("Unproven gap (sorry)");
    }
  }
  if (doubts.some((d) => d.kind === "native")) tags.push("Unchecked native code");
  if (doubts.some((d) => d.kind === "axiom")) tags.push("Custom axiom");
  return tags.length > 0 ? tags.join(", ") : void 0;
}
function doubtPathLegendLabel(kinds) {
  const parts = [];
  if (kinds.has("sorry")) parts.push("unproven gap");
  if (kinds.has("error")) parts.push("failing step");
  if (kinds.has("axiom")) parts.push("custom axiom");
  if (kinds.has("native")) parts.push("native_decide");
  if (parts.length === 0) return "Depends on unproven gap";
  return `Depends on ${parts.join(" / ")}`;
}
function buildLemmaChart(input) {
  const { budgeted, trust, facts, hiddenByView = 0, view, viewLabels, viewGroups } = input;
  const { graph, kept, hidden } = budgeted;
  const ordered = [graph.target, ...[...kept].filter((n) => n !== graph.target).sort(byText2)];
  const userNames = /* @__PURE__ */ new Map();
  for (const name of ordered) {
    const lemma = graph.lemmas.get(name);
    if (lemma) userNames.set(name, lemma.decl.userName);
  }
  const shortLabels = displayNames(graph.target, ordered, userNames);
  const doubtEdges = /* @__PURE__ */ new Set();
  for (const entry of trust.paths) {
    for (let i = 0; i + 1 < entry.path.length; i++) {
      doubtEdges.add(edgeKey({ from: entry.path[i], to: entry.path[i + 1] }));
    }
  }
  const ids = /* @__PURE__ */ new Map();
  let nextId = 0;
  for (const name of ordered) ids.set(name, `n${nextId++}`);
  const nodes = [];
  const edges = [];
  const usedClasses = /* @__PURE__ */ new Set();
  const doubtPathKinds = /* @__PURE__ */ new Set();
  for (const name of ordered) {
    const lemma = graph.lemmas.get(name);
    if (!lemma) continue;
    const id = ids.get(name);
    const ownDoubts = trust.own.get(name) ?? [];
    const belowDoubts = trust.below.get(name) ?? [];
    const customLabel = viewLabels?.get(name);
    const shortDisplay = shortLabels.get(name) ?? shortName(lemma.decl.userName);
    const lines = [];
    if (customLabel !== void 0) {
      lines.push(clipLine(customLabel, 120));
    } else if (isSyntheticNativeAx(lemma.decl.name)) {
      lines.push("native_decide check");
    } else if (lemma.decl.doc) {
      lines.push(summarizeDoc(lemma.decl.doc, LINE_WIDTH));
      lines.push(clipLine(shortDisplay, LINE_WIDTH));
    } else {
      lines.push(clipLine(shortDisplay, LINE_WIDTH));
    }
    const badge = doubtSummary(ownDoubts, lemma.decl.userName);
    if (badge) lines.push(badge);
    const classes = [];
    if (name === graph.target) classes.push("target");
    if (ownDoubts.some((d) => d.kind === "error")) classes.push("error");
    else if (ownDoubts.some((d) => d.kind === "sorry")) classes.push("sorry");
    else if (ownDoubts.some((d) => d.kind === "native")) classes.push("native");
    else if (ownDoubts.some((d) => d.kind === "axiom")) classes.push("axiom");
    else if (belowDoubts.length > 0 && name !== graph.target) {
      classes.push("doubtPath");
      for (const d of belowDoubts) doubtPathKinds.add(d.kind);
    }
    for (const cls of classes) usedClasses.add(cls);
    const shape = name === graph.target ? "round" : ownDoubts.length > 0 || lemma.decl.kind === "axiom" ? "hexagon" : "box";
    nodes.push({ id, lines, shape, classes });
    for (const edge of lemma.to) {
      if (!kept.has(edge.name)) continue;
      const toId = ids.get(edge.name);
      const thick = doubtEdges.has(edgeKey({ from: name, to: edge.name }));
      const dotted = edge.through === "definition";
      edges.push({
        from: id,
        to: toId,
        label: dotted ? "via def" : void 0,
        dotted,
        thick
      });
    }
    const cutCount = hidden.get(name) ?? 0;
    if (cutCount > 0) {
      const stubId = `n${nextId++}`;
      usedClasses.add("stub");
      nodes.push({
        id: stubId,
        lines: [`+${cutCount} ${cutCount === 1 ? "lemma" : "lemmas"}`],
        shape: "stub",
        classes: ["stub"]
      });
      edges.push({ from: id, to: stubId, label: void 0, dotted: true, thick: false });
    }
  }
  const groups = [];
  const assignedToGroup = /* @__PURE__ */ new Set();
  const hasCustomGroups = viewGroups !== void 0 && viewGroups.size > 0;
  if (hasCustomGroups) {
    const byCustom = /* @__PURE__ */ new Map();
    for (const name of ordered) {
      const custom = viewGroups.get(name);
      if (custom === void 0) continue;
      assignedToGroup.add(name);
      if (custom === null) continue;
      const list3 = byCustom.get(custom);
      if (list3) list3.push(ids.get(name));
      else byCustom.set(custom, [ids.get(name)]);
    }
    for (const [title, members] of byCustom) {
      if (members.length > 0) groups.push({ title, nodes: members });
    }
  }
  const mutualSeen = /* @__PURE__ */ new Set();
  for (const name of ordered) {
    if (assignedToGroup.has(name)) continue;
    const lemma = graph.lemmas.get(name);
    if (!lemma || lemma.decl.group.length <= 1) continue;
    const key2 = [...lemma.decl.group].sort(byText2).join("\0");
    if (mutualSeen.has(key2)) continue;
    mutualSeen.add(key2);
    const members = lemma.decl.group.filter((m) => kept.has(m) && !assignedToGroup.has(m)).map((m) => ids.get(m));
    if (members.length > 1) {
      for (const m of lemma.decl.group) if (kept.has(m)) assignedToGroup.add(m);
      groups.push({ title: "Mutual definitions", nodes: members });
    }
  }
  if (!hasCustomGroups) {
    const byModule = /* @__PURE__ */ new Map();
    for (const name of ordered) {
      if (assignedToGroup.has(name)) continue;
      const lemma = graph.lemmas.get(name);
      if (!lemma) continue;
      const list3 = byModule.get(lemma.decl.module);
      if (list3) list3.push(ids.get(name));
      else byModule.set(lemma.decl.module, [ids.get(name)]);
    }
    if (byModule.size > 1) {
      for (const mod of [...byModule.keys()].sort(byText2)) {
        const members = byModule.get(mod);
        if (members.length > 0) groups.push({ title: mod, nodes: members });
      }
    }
  }
  const legendSpecs = [
    ["Theorem", "target"],
    ["Unproven gap (sorry)", "sorry"],
    ["Failing step", "error"],
    ["Unchecked native code", "native"],
    ["Custom axiom", "axiom"],
    [doubtPathLegendLabel(doubtPathKinds), "doubtPath"],
    ["Hidden details", "stub"]
  ];
  const legend = legendSpecs.flatMap(
    ([text, cls]) => usedClasses.has(cls) ? [{ text, cls }] : []
  );
  if (edges.length > 0) {
    legend.push({ text: "Arrows mean uses", cls: "note" });
  }
  if (hiddenByView > 0) {
    legend.push({
      text: `View hides ${hiddenByView} supporting ${hiddenByView === 1 ? "lemma" : "lemmas"}`,
      cls: "note"
    });
  }
  const defaultTitle = `${shortName(facts.target)} - lemmas`;
  return {
    title: view?.title?.lemmas ?? defaultTitle,
    nodes,
    edges,
    groups,
    legend
  };
}

// skills/statechart/scripts/lean/backends/mermaid.ts
var SAFE_ASCII = /^[A-Za-z0-9 !'()+,\-./=?[\]{}:;_]$/;
var LEAN_MATH = /^[⊢∀∃∈∉∧∨¬→↔←≤≥≠⟨⟩·▸×…′─]$/;
var GREEK = /^[\u0391-\u03A9\u03B1-\u03C9]$/;
var SUB_SUPER = /^[\u2080-\u208E\u2090-\u209C\u1D62-\u1D6A\u2070\u00B9\u00B2\u00B3\u2074-\u2079]$/;
var WHITE = new RegExp("\\p{White_Space}", "u");
var PLACEHOLDER = /[ﬂ°¶ß]/;
var isControl = (code2) => code2 <= 31 || code2 >= 127 && code2 <= 159;
var DIRECTION = /(direction)\s+(?=LR|RL|TB|BT|TD)/gi;
var C4 = /C4(?=Container|Component|Dynamic|Deployment)/g;
function isSafeChar(ch) {
  if (PLACEHOLDER.test(ch)) return false;
  return SAFE_ASCII.test(ch) || LEAN_MATH.test(ch) || GREEK.test(ch) || SUB_SUPER.test(ch);
}
function encodeText(text) {
  let out = "";
  for (let i = 0; i < text.length; ) {
    const code2 = text.codePointAt(i);
    const width = code2 > 65535 ? 2 : 1;
    i += width;
    if (code2 >= 55296 && code2 <= 57343) {
      out += "#65533;";
      continue;
    }
    const ch = String.fromCodePoint(code2);
    if (ch === " ") {
      out += " ";
    } else if (WHITE.test(ch)) {
      out += " ";
    } else if (isControl(code2)) {
      continue;
    } else if (isSafeChar(ch)) {
      out += ch;
    } else {
      out += `#${code2};`;
    }
  }
  const normalized = out.replace(/ +/g, " ").trim();
  if (!normalized) return "#32;";
  return normalized.replace(/\[(?=\[)/g, "#91;").replace(/\](?=\])/g, "#93;").replace(/-(?=-)/g, "#45;").replace(DIRECTION, "$1#32;").replace(C4, "C#52;");
}
function encodeLines(lines) {
  const encoded = lines.flatMap((line) => {
    const text = encodeText(line);
    return text.length > 0 ? [text] : [];
  });
  if (encoded.length === 0) return "#32;";
  return encoded.join("<br/>");
}
function encodeTitle(title) {
  let out = "";
  for (let i = 0; i < title.length; ) {
    const code2 = title.codePointAt(i);
    const width = code2 > 65535 ? 2 : 1;
    i += width;
    if (code2 >= 55296 && code2 <= 57343) continue;
    const ch = String.fromCodePoint(code2);
    if (WHITE.test(ch)) out += " ";
    else if (isControl(code2) || PLACEHOLDER.test(ch)) continue;
    else if (ch === "<" || ch === ">" || ch === "&" || ch === '"' || ch === "\\") out += " ";
    else out += ch;
  }
  return out.replace(/ +/g, " ").trim();
}
function nodeDecl(node) {
  const label = `"${encodeLines(node.lines)}"`;
  const shape = node.shape;
  switch (shape) {
    case "box":
      return `${node.id}[${label}]`;
    case "round":
      return `${node.id}(${label})`;
    case "hexagon":
      return `${node.id}{{${label}}}`;
    case "circle":
      return `${node.id}((${label}))`;
    case "stub":
      return `${node.id}([${label}])`;
    default: {
      const _exhaustive = shape;
      return _exhaustive;
    }
  }
}
function edgeDecl(edge) {
  const arrow = edge.thick ? "==>" : edge.dotted ? "-.->" : "-->";
  if (edge.label === void 0) return `${edge.from} ${arrow} ${edge.to}`;
  return `${edge.from} ${arrow}|"${encodeText(edge.label)}"| ${edge.to}`;
}
var CLASS_STYLES = {
  target: "fill:#e8f2ff,stroke:#1680f3,stroke-width:2.5px,color:#0d4ea6",
  goalRoot: "fill:#e8f2ff,stroke:#1680f3,stroke-width:2px,color:#0d4ea6",
  subRoot: "fill:#eef2ff,stroke:#6366f1,stroke-width:2px,color:#3730a3",
  termRoot: "fill:#f0fdfa,stroke:#0d9488,stroke-width:2px,color:#115e59",
  closed: "fill:#e9f7ef,stroke:#229954,stroke-width:1.5px,color:#145a32",
  sorry: "fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834",
  error: "fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834",
  open: "fill:#fff3e6,stroke:#e8730c,stroke-width:2.5px,color:#b85a06",
  axiom: "fill:#fff3e6,stroke:#e8730c,stroke-width:2.5px,color:#b85a06",
  native: "fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834",
  restsOn: "fill:#fff3e6,stroke:#e8730c,stroke-width:2.5px,color:#b85a06",
  doubtPath: "stroke:#e72e3b,stroke-width:2.5px",
  folded: "fill:#f3ecff,stroke:#8b5cf6,stroke-width:1.5px,color:#5b21b6",
  stub: "fill:#f4f4f5,stroke:#71717a,stroke-width:1.5px,stroke-dasharray:5 3,color:#52525b",
  note: "fill:#fafafa,stroke:#d4d4d8,stroke-width:1px,color:#52525b"
};
function renderFlowLines(flow) {
  const lines = [];
  if (flow.title) {
    const safeTitle = encodeTitle(flow.title);
    if (safeTitle) lines.push("---", `title: ${JSON.stringify(safeTitle)}`, "---");
  }
  lines.push("flowchart TD");
  const grouped = /* @__PURE__ */ new Set();
  const nodeById = /* @__PURE__ */ new Map();
  for (const node of flow.nodes) nodeById.set(node.id, node);
  for (const [i, group] of flow.groups.entries()) {
    const members = group.nodes.filter((id) => nodeById.has(id) && !grouped.has(id));
    if (members.length === 0) continue;
    lines.push(`  subgraph g${i} ["${encodeText(group.title)}"]`);
    for (const id of members) {
      grouped.add(id);
      lines.push(`    ${nodeDecl(nodeById.get(id))}`);
    }
    lines.push("  end");
  }
  for (const node of flow.nodes) {
    if (!grouped.has(node.id)) lines.push(`  ${nodeDecl(node)}`);
  }
  for (const edge of flow.edges) lines.push(`  ${edgeDecl(edge)}`);
  const usedClasses = /* @__PURE__ */ new Set();
  const classAssignments = [];
  for (const node of flow.nodes) {
    for (const cls of node.classes) {
      usedClasses.add(cls);
      classAssignments.push(`  class ${node.id} ${cls}`);
    }
  }
  if (flow.legend.length > 0) {
    lines.push(`  subgraph lg ["Legend"]`);
    for (const [i, entry] of flow.legend.entries()) {
      const lid = `lg${i}`;
      lines.push(`    ${lid}["${encodeText(entry.text)}"]`);
      usedClasses.add(entry.cls);
      classAssignments.push(`  class ${lid} ${entry.cls}`);
    }
    lines.push("  end");
  }
  for (const cls of Object.keys(CLASS_STYLES)) {
    if (usedClasses.has(cls)) lines.push(`  classDef ${cls} ${CLASS_STYLES[cls]}`);
  }
  for (const line of classAssignments) lines.push(line);
  return lines;
}
var renderFlow = (flow) => renderFlowLines(flow).join("\n");

// skills/statechart/scripts/lean/backends/proof-chart.ts
var hypSig = (h) => h.value !== void 0 ? `${h.type} := ${h.value}` : h.type;
var isTypeBinder = (h) => h.type === "Type" || h.type.startsWith("Type ") || h.type === "Sort" || h.type.startsWith("Sort ");
var hypLine = (prefix, h) => {
  const raw = h.value !== void 0 ? `${prefix}${h.name} : ${h.type} := ${h.value}` : `${prefix}${h.name} : ${h.type}`;
  return clipLine(raw, LINE_WIDTH);
};
function newAssumptions(input) {
  const { entryGoal, parentLastGoal, hyps } = input;
  if (!parentLastGoal) return [];
  const parentMap = /* @__PURE__ */ new Map();
  for (const hid of parentLastGoal.hyps) {
    const h = hyps[hid];
    if (h) parentMap.set(h.name, hypSig(h));
  }
  const added = [];
  for (const hid of entryGoal.hyps) {
    const h = hyps[hid];
    if (!h || isTypeBinder(h)) continue;
    const prev = parentMap.get(h.name);
    if (prev === void 0 || prev !== hypSig(h)) added.push(h);
  }
  return added;
}
function orderHypsForDisplay(hyps) {
  const named = [];
  const inaccessible = [];
  for (const h of hyps) {
    if (h.name.includes("\u271D")) inaccessible.push(h);
    else named.push(h);
  }
  return [...named, ...inaccessible];
}
function midBoxAssumptions(input) {
  const { entryGoal, lastGoal, entryAdded, hyps } = input;
  if (!lastGoal || lastGoal.id === entryGoal.id) return [];
  const entryAddedNames = new Set(entryAdded.map((h) => h.name));
  const raw = newAssumptions({ entryGoal: lastGoal, parentLastGoal: entryGoal, hyps });
  return orderHypsForDisplay(raw.filter((h) => !entryAddedNames.has(h.name)));
}
function tacticLines(block, stepById) {
  const raw = [];
  for (const sid of block.steps) {
    const step2 = stepById.get(sid);
    if (!step2) continue;
    const inl = block.inlined.get(sid)?.filter((t) => !step2.text.includes(t));
    const full = inl && inl.length > 0 ? `${step2.text} [${inl.join("; ")}]` : step2.text;
    raw.push(clipLine(full, LINE_WIDTH));
  }
  if (raw.length > BLOCK_LINES) {
    const kept = raw.slice(0, BLOCK_LINES - 1);
    kept.push(`\u2026 +${raw.length - (BLOCK_LINES - 1)} steps`);
    raw.length = 0;
    raw.push(...kept);
  }
  if (block.errorLabel !== void 0) {
    raw.push(clipLine(`error: ${block.errorLabel}`, LINE_WIDTH));
  }
  return raw;
}
function invokedLemmas(input) {
  const targetUser = input.graph.lemmas.get(input.graph.target)?.decl.userName ?? input.graph.target;
  const dot = targetUser.indexOf(".");
  const prefix = dot === -1 ? "" : targetUser.slice(0, dot + 1);
  const collectFromSteps = (steps) => {
    const found = /* @__PURE__ */ new Set();
    for (const sid of steps) {
      const step2 = input.stepById.get(sid);
      if (!step2) continue;
      for (const name of step2.names) {
        if (name === input.graph.target) continue;
        if (isSyntheticNativeAx(name)) continue;
        const lemma = input.graph.lemmas.get(name);
        if (!lemma) continue;
        const u = lemma.decl.userName;
        const display = prefix && u.startsWith(prefix) ? u.slice(prefix.length) : u;
        found.add(display);
      }
    }
    return found;
  };
  if (input.block.differentGoals && input.block.foldedEntries.length > 1) {
    const sets = input.block.foldedEntries.map((e) => collectFromSteps(e.steps));
    const common = [...sets[0]].filter((name) => sets.every((s) => s.has(name)));
    return common.sort(byText2);
  }
  return [...collectFromSteps(input.block.steps)].sort(byText2);
}
function restsOnBadge(kinds) {
  if (!kinds || kinds.size === 0) return "Depends on unproven gap";
  const parts = [];
  if (kinds.has("sorry")) parts.push("unproven gap");
  if (kinds.has("error")) parts.push("failing step");
  if (kinds.has("axiom")) parts.push("custom axiom");
  if (kinds.has("native")) parts.push("native_decide");
  if (parts.length === 0) return "Depends on unproven gap";
  return `Depends on ${parts.join(" / ")}`;
}
function trustBadgeOf(block) {
  if (block.marks.has("error")) {
    return block.errorLabel ? clipLine(`Failing step: ${block.errorLabel}`, LINE_WIDTH) : "Failing step";
  }
  if (block.marks.has("sorry")) return "Unproven gap (sorry)";
  if (block.marks.has("open")) return "Open goal";
  if (block.marks.has("restsOn")) return restsOnBadge(block.restsOnKinds);
  return void 0;
}
function buildProofChart(input) {
  const {
    budgeted,
    script: script2,
    facts,
    graph,
    targetClean = true,
    allowProven = true,
    tactics = false,
    view
  } = input;
  const goalById = /* @__PURE__ */ new Map();
  for (const g of script2.goals) goalById.set(g.id, g);
  const stepById = /* @__PURE__ */ new Map();
  for (const s of script2.steps) stepById.set(s.id, s);
  const isPartial = script2.partial === true || budgeted.roots.some((r) => r.root.where === "term");
  const nodes = [];
  const edges = [];
  const groups = [];
  const usedClasses = /* @__PURE__ */ new Set();
  const usedRestsOnKinds = /* @__PURE__ */ new Set();
  let anyDifferentGoalFold = false;
  let nextId = 0;
  const emitBlock = (ctx) => {
    const {
      block,
      stableId,
      parentId,
      parentLastGoal,
      ancestorRawTags,
      ancestorTainted,
      depth,
      isRoot,
      rootWhere,
      groupNodes
    } = ctx;
    const id = `b${nextId++}`;
    groupNodes.push(id);
    const entryGoal = goalById.get(block.entry);
    const lastGoal = goalById.get(block.last);
    const status = branchStatusOf(block.marks);
    const isLeaf = block.into.length === 0;
    const blockAllowProven = allowProven && !ancestorTainted;
    const rawPrimaryTag = block.tags[0];
    const strippedPrimaryTag = rawPrimaryTag !== void 0 ? stripCasePrefix({ rawTag: rawPrimaryTag, ancestorTags: ancestorRawTags }) : void 0;
    const humanPrimaryTag = strippedPrimaryTag !== void 0 ? humanCaseTag(strippedPrimaryTag) : void 0;
    if (block.times > 1 && block.differentGoals) anyDifferentGoalFold = true;
    if (block.marks.has("restsOn") && block.restsOnKinds) {
      for (const k of block.restsOnKinds) usedRestsOnKinds.add(k);
    }
    const lines = [];
    if (block.hidden) {
      if (block.times > 1) lines.push(`\xD7${block.times}`);
      const suffix = targetClean && blockAllowProven ? ", all proven" : "";
      lines.push(
        `${block.hidden.steps} ${block.hidden.steps === 1 ? "step" : "steps"}, ${block.hidden.cases} ${block.hidden.cases === 1 ? "case" : "cases"}${suffix}`
      );
      usedClasses.add("stub");
      nodes.push({ id, lines, shape: "stub", classes: ["stub"] });
    } else {
      const entryAdded = entryGoal && !block.differentGoals ? orderHypsForDisplay(newAssumptions({ entryGoal, parentLastGoal, hyps: script2.hyps })) : [];
      const midAdded = entryGoal && !block.differentGoals ? midBoxAssumptions({ entryGoal, lastGoal, entryAdded, hyps: script2.hyps }) : [];
      const allAdded = [...entryAdded, ...midAdded];
      const usedLemmas = invokedLemmas({ block, stepById, graph });
      const rawStepTexts = block.steps.map((sid) => stepById.get(sid)?.text).filter((t) => t !== void 0);
      const branchView = view?.branch?.({
        id: stableId,
        goal: block.differentGoals ? "" : entryGoal?.target ?? "",
        newHyps: allAdded.map((h) => ({ ...h })),
        tactics: [...rawStepTexts],
        lemmas: [...usedLemmas],
        status,
        caseTag: humanPrimaryTag,
        rawCaseTag: rawPrimaryTag,
        depth,
        isRoot,
        isLeaf,
        times: block.times
      });
      const badge = trustBadgeOf(block);
      if (branchView !== void 0) {
        if (block.times > 1) lines.push(`\xD7${block.times}`);
        lines.push(clipLine(branchView.label, 120));
        if (branchView.detail !== void 0) {
          lines.push("\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500");
          lines.push(clipLine(branchView.detail, 120));
        }
        if (badge !== void 0) lines.push(badge);
      } else if (tactics) {
        if (block.times > 1) {
          const foldedTags = block.tags.map((t) => humanCaseTag(stripCasePrefix({ rawTag: t, ancestorTags: ancestorRawTags }))).join(", ");
          lines.push(
            clipLine(`\xD7${block.times}${foldedTags ? ` (${foldedTags})` : ""}`, LINE_WIDTH)
          );
        }
        const goalLines = [];
        if (!block.differentGoals) {
          const shownEntry = entryAdded.slice(0, BLOCK_HYPS).map((h) => hypLine("+ ", h));
          const remainingBudget = Math.max(0, BLOCK_HYPS - shownEntry.length);
          const shownMid = midAdded.slice(0, remainingBudget).map((h) => hypLine("+ ", h));
          const omittedHyps = allAdded.length - shownEntry.length - shownMid.length;
          for (const hl of shownEntry) goalLines.push(hl);
          if (entryGoal && (!parentLastGoal || entryGoal.target !== parentLastGoal.target)) {
            goalLines.push(clipLine(`\u22A2 ${entryGoal.target}`, LINE_WIDTH));
          }
          for (const hl of shownMid) goalLines.push(hl);
          if (omittedHyps > 0) {
            goalLines.push(
              `+${omittedHyps} more ${omittedHyps === 1 ? "assumption" : "assumptions"}`
            );
          }
        }
        for (const gl of goalLines) lines.push(gl);
        const tLines = tacticLines(block, stepById);
        if (goalLines.length > 0 && tLines.length > 0) lines.push("\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500");
        for (const tl of tLines) lines.push(tl);
        if (badge !== void 0) lines.push(badge);
        if (lines.length === 0) lines.push("Goal");
      } else {
        if (block.times > 1) {
          const foldedTags = block.tags.map((t) => humanCaseTag(stripCasePrefix({ rawTag: t, ancestorTags: ancestorRawTags }))).join(", ");
          lines.push(
            clipLine(`\xD7${block.times}${foldedTags ? ` (${foldedTags})` : ""}`, LINE_WIDTH)
          );
        }
        const summaryLines = [];
        if (usedLemmas.length > 0) {
          const shown2 = usedLemmas.slice(0, 3).join(", ");
          const extra = usedLemmas.length > 3 ? ` (+${usedLemmas.length - 3})` : "";
          summaryLines.push(clipLine(`uses ${shown2}${extra}`, LINE_WIDTH));
        }
        if (badge !== void 0) {
          summaryLines.push(badge);
        } else if (isLeaf && blockAllowProven) {
          summaryLines.push("Proven");
        }
        const claimLines = [];
        if (!block.differentGoals) {
          const shownEntry = entryAdded.slice(0, BLOCK_HYPS).map((h) => hypLine("+ ", h));
          const remainingBudget = Math.max(0, BLOCK_HYPS - shownEntry.length);
          const shownMid = midAdded.slice(0, remainingBudget).map((h) => hypLine("+ ", h));
          const omittedHyps = allAdded.length - shownEntry.length - shownMid.length;
          for (const hl of shownEntry) claimLines.push(hl);
          if (entryGoal && (isRoot || !parentLastGoal || entryGoal.target !== parentLastGoal.target || shownEntry.length === 0 && shownMid.length === 0 && summaryLines.length === 0)) {
            claimLines.push(clipLine(entryGoal.target, LINE_WIDTH));
          }
          for (const hl of shownMid) claimLines.push(hl);
          if (omittedHyps > 0) {
            claimLines.push(
              `+${omittedHyps} more ${omittedHyps === 1 ? "assumption" : "assumptions"}`
            );
          }
        }
        for (const cl of claimLines) lines.push(cl);
        if ((claimLines.length > 0 || block.times > 1) && summaryLines.length > 0) {
          lines.push("\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500");
        }
        for (const sl of summaryLines) lines.push(sl);
        if (lines.length === 0)
          lines.push(isLeaf ? blockAllowProven ? "Proven" : "Unverified" : "Subcase");
      }
      const classes = [];
      if (isRoot) {
        if (rootWhere === "termination") classes.push("termRoot");
        else classes.push(isPartial || rootWhere === "term" ? "subRoot" : "goalRoot");
      }
      if (block.marks.has("error")) classes.push("error");
      else if (block.marks.has("sorry")) classes.push("sorry");
      else if (block.marks.has("open")) classes.push("open");
      else if (block.marks.has("restsOn")) classes.push("restsOn");
      else if (block.times > 1) classes.push("folded");
      else if (isLeaf && !isRoot && blockAllowProven) classes.push("closed");
      for (const cls of classes) usedClasses.add(cls);
      const shape = block.marks.has("error") || block.marks.has("sorry") || block.marks.has("open") ? "hexagon" : isRoot || isLeaf && block.marks.size === 0 ? "round" : "box";
      nodes.push({ id, lines, shape, classes });
    }
    if (parentId !== void 0) {
      let edgeLabel;
      if (block.tags.length > 0) {
        const rendered = block.tags.map((rawTag) => {
          const stripped = stripCasePrefix({ rawTag, ancestorTags: ancestorRawTags });
          const custom = view?.caseLabel?.(stripped, {
            id: stableId,
            rawTag,
            parentTag: ancestorRawTags[ancestorRawTags.length - 1],
            goal: entryGoal?.target ?? "",
            status,
            isLeaf
          });
          return custom ?? humanCaseTag(stripped);
        });
        const hasCustom = view?.caseLabel !== void 0;
        edgeLabel = clipLine(rendered.join(", "), hasCustom ? 64 : 36);
      }
      const thick = hasSubtreeMark(block) || block.errorLabel !== void 0;
      edges.push({ from: parentId, to: id, label: edgeLabel, dotted: false, thick });
    }
    const nextAncestors = rawPrimaryTag !== void 0 ? [...ancestorRawTags, rawPrimaryTag] : ancestorRawTags;
    const nextAncestorTainted = ancestorTainted || block.marks.size > 0 || block.errorLabel !== void 0;
    for (const [ci, child2] of block.into.entries()) {
      emitBlock({
        block: child2,
        stableId: `${stableId}.${ci}`,
        parentId: id,
        parentLastGoal: lastGoal ?? entryGoal,
        ancestorRawTags: nextAncestors,
        ancestorTainted: nextAncestorTainted,
        depth: depth + 1,
        isRoot: false,
        rootWhere,
        groupNodes
      });
    }
  };
  for (const [i, entry] of budgeted.roots.entries()) {
    const groupNodes = [];
    const rootStableId = budgeted.roots.length === 1 ? "root" : `root${i}`;
    emitBlock({
      block: entry.block,
      stableId: rootStableId,
      parentId: void 0,
      parentLastGoal: void 0,
      ancestorRawTags: [],
      ancestorTainted: false,
      depth: 0,
      isRoot: true,
      rootWhere: entry.root.where,
      groupNodes
    });
    if (budgeted.roots.length > 1) {
      const title = entry.root.where === "termination" ? "Termination proof" : entry.root.where === "term" ? `Sub-proof ${i + 1}` : `Case ${i + 1}`;
      groups.push({ title, nodes: groupNodes });
    }
  }
  const restsOnLegend = restsOnBadge(usedRestsOnKinds);
  const foldedLegend = anyDifferentGoalFold ? "Folded branches (same steps)" : "Repeated identical branches";
  const legendSpecs = [
    ["Theorem", "goalRoot"],
    ["Sub-proof root", "subRoot"],
    ["Termination goal", "termRoot"],
    ["Proven", "closed"],
    ["Unproven gap (sorry)", "sorry"],
    ["Failing step", "error"],
    ["Open goal", "open"],
    [restsOnLegend, "restsOn"],
    [foldedLegend, "folded"],
    ["Hidden details", "stub"]
  ];
  const legend = legendSpecs.flatMap(
    ([text, cls]) => usedClasses.has(cls) ? [{ text, cls }] : []
  );
  if (isPartial) {
    legend.push({ text: "Partial proof: term-mode parts omitted", cls: "note" });
  }
  const defaultTitle = `${shortName(facts.target)} - proof`;
  return {
    title: view?.title?.proof ?? defaultTitle,
    nodes,
    edges,
    groups,
    legend
  };
}

// skills/statechart/scripts/lean/backends/report.ts
function collectAllEntries(block, stableId, ancestorTags, out) {
  const entries = block.foldedEntries.length > 0 ? block.foldedEntries : [
    {
      entry: block.entry,
      last: block.last,
      tag: block.tags[0],
      steps: block.steps,
      inlined: block.inlined,
      errorLabel: block.errorLabel
    }
  ];
  for (const [idx, entry] of entries.entries()) {
    const id = entries.length > 1 ? `${stableId}[${idx + 1}]` : stableId;
    const caseTag = entry.tag !== void 0 ? humanCaseTag(stripCasePrefix({ rawTag: entry.tag, ancestorTags })) : void 0;
    out.push({ id, block, entry, caseTag });
  }
  const primaryTag = block.tags[0];
  const nextAncestors = primaryTag !== void 0 ? [...ancestorTags, primaryTag] : ancestorTags;
  for (const [i, child2] of block.into.entries()) {
    collectAllEntries(child2, `${stableId}.${i}`, nextAncestors, out);
  }
}
function buildReport(input) {
  const {
    facts,
    graph,
    budgetedLemmas,
    trust,
    verdict,
    hiddenByView = 0,
    script: script2,
    tree,
    allBlocks,
    budgetedBlocks
  } = input;
  const lines = [];
  lines.push(`# ${facts.target}`);
  lines.push("");
  const standardAxioms = facts.axioms.filter(isStandardAxiom).sort(byText2);
  const targetMessages = facts.messages.filter((m) => spanContainsPlace(facts.targetSpan, m.at));
  if (verdict.clean) {
    const axNote = standardAxioms.length > 0 ? `standard axioms at most (${standardAxioms.join(", ")})` : "no axioms";
    lines.push(`Clean. Closed proof resting on ${axNote}.`);
  } else {
    lines.push(`Audit findings: ${verdict.reasons.join(", ")}.`);
  }
  lines.push("");
  const metaParts = [
    `File: \`${facts.file}\``,
    `Module: \`${facts.module}\``,
    `Lean: \`${facts.lean}\``
  ];
  if (facts.package) metaParts.splice(2, 0, `Package: \`${facts.package}\``);
  lines.push(metaParts.join(" \xB7 "));
  const lemmaSummary = [
    `Lemmas: ${budgetedLemmas.kept.size} drawn of ${budgetedLemmas.total}`
  ];
  if (hiddenByView > 0) {
    lemmaSummary.push(
      `view hides ${hiddenByView} supporting ${hiddenByView === 1 ? "lemma" : "lemmas"}`
    );
  }
  if (budgetedLemmas.cut > 0) lemmaSummary.push(`${budgetedLemmas.cut} cut by budget`);
  if (graph.reducedEdges > 0)
    lemmaSummary.push(
      `${graph.reducedEdges} transitive ${graph.reducedEdges === 1 ? "edge" : "edges"} reduced`
    );
  if (budgetedBlocks) {
    lemmaSummary.push(
      `Proof blocks: ${budgetedBlocks.shownBlocks} drawn of ${budgetedBlocks.totalBlocks}`
    );
    if (budgetedBlocks.hiddenBlocks > 0)
      lemmaSummary.push(`${budgetedBlocks.hiddenBlocks} summarized by budget`);
  }
  lines.push(`${lemmaSummary.join(" \xB7 ")}.`);
  const isPartial = script2 !== void 0 && (script2.partial === true || budgetedBlocks !== void 0 && budgetedBlocks.roots.some((r) => r.root.where === "term"));
  if (isPartial) {
    lines.push(
      "Note: proof.mmd covers only the tactic sub-proofs; term-mode parts of the theorem are omitted from the proof tree."
    );
  }
  if (trust.paths.length > 0) {
    lines.push("");
    lines.push("## Doubt paths");
    for (const [i, entry] of trust.paths.entries()) {
      const chain = entry.path.map((n) => graph.lemmas.get(n)?.decl.userName ?? n).join(" -> ");
      lines.push(`${i + 1}. ${formatDoubt(entry.doubt)}: ${chain}`);
    }
  }
  lines.push("");
  lines.push("## Axioms");
  if (facts.axioms.length === 0) {
    lines.push("None.");
  } else {
    for (const ax of [...facts.axioms].sort(byText2)) {
      const tag = ax === "sorryAx" ? "unproven gap (sorry)" : isStandardAxiom(ax) ? "standard" : isNativeAxiom(ax) ? "unchecked native code" : "custom axiom";
      lines.push(`- \`${ax}\` (${tag})`);
    }
  }
  const reportRoots = allBlocks ?? budgetedBlocks?.roots;
  if (script2 && reportRoots && reportRoots.length > 0) {
    const goalById = /* @__PURE__ */ new Map();
    for (const g of script2.goals) goalById.set(g.id, g);
    const stepById = /* @__PURE__ */ new Map();
    for (const s of script2.steps) stepById.set(s.id, s);
    const entries = [];
    for (const [i, r] of reportRoots.entries()) {
      const rootId = reportRoots.length === 1 ? "root" : `root${i}`;
      collectAllEntries(r.block, rootId, [], entries);
    }
    if (entries.length > 0) {
      lines.push("");
      lines.push("## Goals");
      for (const item of entries) {
        const g = goalById.get(item.entry.entry);
        if (!g) continue;
        const status = branchStatusOf(item.block.marks);
        const tagPart = item.caseTag ? ` (${item.caseTag})` : "";
        lines.push(
          `- **${item.id}${tagPart}** (${status}, ${g.final}${g.closedBy ? `, ${g.closedBy}` : ""})`
        );
        for (const hid of g.hyps) {
          const h = script2.hyps[hid];
          if (!h) continue;
          const val = h.value !== void 0 ? ` := ${h.value}` : "";
          lines.push(`  \`${h.name} : ${h.type}${val}\``);
        }
        lines.push(`  \`\u22A2 ${g.target}\``);
        if (item.entry.steps.length > 0) {
          const stepTexts = item.entry.steps.map((sid) => {
            const s = stepById.get(sid);
            if (!s) return void 0;
            const inl = item.entry.inlined.get(sid)?.filter((t) => !s.text.includes(t));
            return inl && inl.length > 0 ? `${s.text} [${inl.join("; ")}]` : s.text;
          }).filter((t) => t !== void 0);
          if (stepTexts.length > 0) {
            lines.push(`  Tactics: ${stepTexts.map((t) => `\`${t}\``).join("; ")}`);
          }
        }
        if (item.entry.errorLabel !== void 0) {
          lines.push(`  Failing step: \`${item.entry.errorLabel}\``);
        }
      }
    }
  }
  lines.push("");
  lines.push("## Lemmas");
  const lemmaNames = [
    graph.target,
    ...[...graph.lemmas.keys()].filter((n) => n !== graph.target).sort(byText2)
  ];
  for (const name of lemmaNames) {
    const lemma = graph.lemmas.get(name);
    if (!lemma) continue;
    const loc = lemma.decl.line ? `:${lemma.decl.line}` : "";
    const docPart = lemma.decl.doc ? ` \u2014 ${firstSentence(lemma.decl.doc)}` : "";
    lines.push(
      `- \`${lemma.decl.userName}\` (${lemma.decl.kind}, ${lemma.decl.module}${loc})${docPart}`
    );
    if (lemma.decl.statement)
      lines.push(`  \`${lemma.decl.statement.replace(/\s+/g, " ").trim()}\``);
    if (lemma.library.length > 0) lines.push(`  Library: ${lemma.library.join(", ")}`);
  }
  if (tree && tree.notes.length > 0) {
    lines.push("");
    lines.push("## Notes");
    for (const note of tree.notes) lines.push(`- ${note}`);
  }
  if (targetMessages.length > 0) {
    lines.push("");
    lines.push("## Messages");
    for (const msg of targetMessages) {
      lines.push(`- ${msg.severity} at ${msg.at.line}:${msg.at.column}: ${msg.text}`);
    }
  }
  return lines.join("\n");
}

// skills/statechart/scripts/lean/passes/attribute.ts
var dedupe = (items) => {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const id of items) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
};
function attribute(script2) {
  const goalById = /* @__PURE__ */ new Map();
  for (const g of script2.goals) goalById.set(g.id, g);
  const rootSet = new Set(script2.roots.map((r) => r.goal));
  const closes = /* @__PURE__ */ new Map();
  const notes = [];
  const isGone = (id) => goalById.get(id)?.final === "gone";
  const walk2 = (ev) => {
    const belowClosed = /* @__PURE__ */ new Set();
    const belowOpened = /* @__PURE__ */ new Set();
    const childEnteredRaw = [];
    for (const child2 of ev.children) {
      const sub = walk2(child2);
      for (const g of sub.closed) belowClosed.add(g);
      for (const g of sub.opened) belowOpened.add(g);
      for (const g of sub.entered) childEnteredRaw.push(g);
    }
    const afterSet = new Set(ev.after);
    for (const g of ev.after) {
      if (belowClosed.has(g)) {
        belowClosed.delete(g);
        closes.delete(g);
      }
    }
    const childRoots = dedupe(childEnteredRaw).filter(
      (g) => !belowOpened.has(g) && !isGone(g) && !afterSet.has(g)
    );
    const assignedSet = new Set(ev.assigned);
    const beforeRank = /* @__PURE__ */ new Map();
    for (const [i, g] of ev.before.entries()) {
      if (!beforeRank.has(g)) beforeRank.set(g, i);
    }
    const declaredSet = new Set(ev.declared);
    const reachMap = /* @__PURE__ */ new Map();
    for (const [from, tos] of ev.reach) reachMap.set(from, tos);
    const hasGoneReach = (g) => (reachMap.get(g) ?? []).some(isGone);
    const mine = dedupe(ev.assigned).filter(
      (g) => !declaredSet.has(g) && !belowClosed.has(g) && !afterSet.has(g) && !isGone(g) && !hasGoneReach(g)
    ).sort((a, b) => {
      const ra = beforeRank.get(a) ?? Number.MAX_SAFE_INTEGER;
      const rb = beforeRank.get(b) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
    const mineSet = new Set(mine);
    const openedNow = /* @__PURE__ */ new Set();
    if (mine.length > 0) {
      const poolRaw = [...childRoots, ...ev.after];
      for (const g of mine) {
        const rs = reachMap.get(g);
        if (rs) {
          for (const c of rs) poolRaw.push(c);
        }
      }
      const pool = dedupe(poolRaw).filter(
        (c) => declaredSet.has(c) && !mineSet.has(c) && !rootSet.has(c) && !belowOpened.has(c) && !isGone(c)
      );
      const claimed = /* @__PURE__ */ new Set();
      const opensByGoal = /* @__PURE__ */ new Map();
      for (const g of mine) {
        const reach = reachMap.get(g);
        const opens = [];
        if (reach !== void 0) {
          const reachSet = new Set(reach);
          for (const c of pool) {
            if (reachSet.has(c) && !claimed.has(c) && c !== g) {
              claimed.add(c);
              opens.push(c);
            }
          }
        } else if (mine.length === 1) {
          for (const c of pool) {
            if (!claimed.has(c) && c !== g) {
              claimed.add(c);
              opens.push(c);
            }
          }
        }
        opensByGoal.set(g, opens);
      }
      const unclaimed = pool.filter((c) => !claimed.has(c));
      if (unclaimed.length > 0) {
        const owner = mine[0];
        const list3 = opensByGoal.get(owner) ?? [];
        for (const c of unclaimed) {
          if (c === owner) continue;
          claimed.add(c);
          list3.push(c);
        }
        opensByGoal.set(owner, list3);
        if (reachMap.size > 0 && mine.length > 1) {
          notes.push(
            `Step ${ev.step} attached ${unclaimed.length} subgoal(s) via fallback to goal ${owner}.`
          );
        }
      }
      for (const g of mine) {
        const opens = opensByGoal.get(g) ?? [];
        closes.set(g, { step: ev.step, opens });
        for (const c of opens) openedNow.add(c);
      }
    }
    const closed = new Set(belowClosed);
    for (const g of mine) closed.add(g);
    const opened = new Set(belowOpened);
    for (const g of openedNow) opened.add(g);
    const entered = dedupe([...mine, ...childRoots, ...ev.before]).filter(
      (g) => !opened.has(g) && (assignedSet.has(g) || closed.has(g) || ev.before.includes(g))
    );
    return { closed, opened, entered };
  };
  for (const ev of script2.events) walk2(ev);
  return { roots: script2.roots, closes, notes };
}

// skills/statechart/scripts/lean/passes/blocks.ts
function buildBlocks(tree) {
  const buildFrom = (entry) => {
    const steps = [];
    let cur = entry;
    let into = [];
    for (; ; ) {
      const close = tree.closes.get(cur);
      if (!close) break;
      steps.push(close.step);
      if (close.opens.length === 0) break;
      if (close.opens.length === 1) {
        cur = close.opens[0];
        continue;
      }
      into = close.opens.map((childGoal) => buildFrom(childGoal));
      break;
    }
    return {
      entry,
      steps,
      inlined: /* @__PURE__ */ new Map(),
      errorLabel: void 0,
      last: cur,
      into,
      marks: /* @__PURE__ */ new Set()
    };
  };
  return tree.roots.map((root2) => ({
    root: root2,
    block: buildFrom(root2.goal)
  }));
}

// skills/statechart/scripts/lean/passes/budget.ts
function budgetLemmas(input) {
  const { graph, trust, limit = LEMMA_NODES } = input;
  const kept = /* @__PURE__ */ new Set([graph.target]);
  for (const entry of trust.paths) {
    for (const node of entry.path) kept.add(node);
  }
  const parent = /* @__PURE__ */ new Map([[graph.target, void 0]]);
  const bfsOrder = [graph.target];
  for (let i = 0; i < bfsOrder.length; i++) {
    const cur = bfsOrder[i];
    const lemma = graph.lemmas.get(cur);
    if (!lemma) continue;
    for (const next of lemma.to.map((e) => e.name).sort(byText2)) {
      if (parent.has(next)) continue;
      parent.set(next, cur);
      bfsOrder.push(next);
    }
  }
  for (const [name, ownDoubts] of trust.own) {
    if (ownDoubts.length === 0 || !parent.has(name)) continue;
    let cur = name;
    while (cur !== void 0) {
      kept.add(cur);
      cur = parent.get(cur);
    }
  }
  let frontier = [graph.target];
  const visited = /* @__PURE__ */ new Set([graph.target]);
  while (frontier.length > 0 && kept.size < limit) {
    const nextLevel = /* @__PURE__ */ new Set();
    for (const node of frontier) {
      const lemma = graph.lemmas.get(node);
      if (!lemma) continue;
      for (const edge of lemma.to) {
        if (!visited.has(edge.name)) nextLevel.add(edge.name);
      }
    }
    const sorted = [...nextLevel].sort(byText2);
    for (const node of sorted) {
      visited.add(node);
      if (kept.size < limit) kept.add(node);
    }
    frontier = sorted;
  }
  const hidden = /* @__PURE__ */ new Map();
  for (const node of kept) {
    const lemma = graph.lemmas.get(node);
    if (!lemma) continue;
    let cutChildren = 0;
    for (const edge of lemma.to) {
      if (!kept.has(edge.name)) cutChildren++;
    }
    if (cutChildren > 0) hidden.set(node, cutChildren);
  }
  const total = graph.lemmas.size;
  return {
    graph,
    kept,
    hidden,
    total,
    cut: Math.max(0, total - kept.size)
  };
}
function countBlocks(node) {
  let total = 1;
  for (const child2 of node.into) total += countBlocks(child2);
  return total;
}
function summarizeSubtree(node) {
  if (node.hidden) return { steps: node.hidden.steps, cases: node.hidden.cases };
  if (node.into.length === 0) {
    return { steps: node.steps.length * node.times, cases: node.times };
  }
  let steps = node.steps.length * node.times;
  let cases = 0;
  for (const child2 of node.into) {
    const sub = summarizeSubtree(child2);
    steps += sub.steps * node.times;
    cases += sub.cases * node.times;
  }
  return { steps, cases };
}
function cloneDrawn(node) {
  return {
    ...node,
    steps: [...node.steps],
    inlined: new Map(node.inlined),
    marks: new Set(node.marks),
    restsOnKinds: node.restsOnKinds ? new Set(node.restsOnKinds) : void 0,
    tags: [...node.tags],
    differentGoals: node.differentGoals,
    foldedEntries: node.foldedEntries.map((e) => ({
      ...e,
      steps: [...e.steps],
      inlined: new Map(e.inlined)
    })),
    hidden: node.hidden ? { ...node.hidden } : void 0,
    into: node.into.map(cloneDrawn)
  };
}
function collectCandidates(node, depth, out) {
  for (let i = 0; i < node.into.length; i++) {
    const child2 = node.into[i];
    if (child2.hidden !== void 0) continue;
    if (!hasSubtreeMark(child2) && child2.errorLabel === void 0) {
      const size = countBlocks(child2);
      if (size > 1) {
        out.push({ parent: node, index: i, size, depth: depth + 1 });
      }
    }
    collectCandidates(child2, depth + 1, out);
  }
}
function budgetBlocks(input) {
  const { limit = PROOF_BLOCKS } = input;
  const roots = input.roots.map(({ root: root2, block }) => ({ root: root2, block: cloneDrawn(block) }));
  const totalBlocks = roots.reduce((sum, r) => sum + countBlocks(r.block), 0);
  let shownBlocks = totalBlocks;
  while (shownBlocks > limit) {
    const candidates = [];
    for (const r of roots) collectCandidates(r.block, 0, candidates);
    if (candidates.length === 0) break;
    candidates.sort((a, b) => b.size - a.size || b.depth - a.depth || b.index - a.index);
    const pick = candidates[0];
    const target = pick.parent.into[pick.index];
    const summary = summarizeSubtree(target);
    pick.parent.into[pick.index] = {
      ...target,
      steps: [],
      inlined: /* @__PURE__ */ new Map(),
      into: [],
      hidden: summary
    };
    shownBlocks -= pick.size - 1;
  }
  return {
    roots,
    totalBlocks,
    shownBlocks,
    hiddenBlocks: Math.max(0, totalBlocks - shownBlocks)
  };
}

// skills/statechart/scripts/lean/passes/check.ts
function checkAxioms(input) {
  const { facts, graph } = input;
  const drawn = /* @__PURE__ */ new Set();
  const seen = /* @__PURE__ */ new Set();
  const stack = [graph.target];
  while (stack.length > 0) {
    const name = stack.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    const lemma = graph.lemmas.get(name);
    if (!lemma) continue;
    if (lemma.decl.kind === "axiom") drawn.add(lemma.decl.name);
    for (const ax of lemma.axioms) drawn.add(ax);
    for (const edge of lemma.to) stack.push(edge.name);
  }
  const expected = new Set(facts.axioms);
  const missing = [...expected].filter((ax) => !drawn.has(ax)).sort(byText2);
  const extra = [...drawn].filter((ax) => !expected.has(ax)).sort(byText2);
  if (missing.length > 0 || extra.length > 0) {
    const parts = [];
    if (missing.length > 0) parts.push(`missing [${missing.join(", ")}]`);
    if (extra.length > 0) parts.push(`extra [${extra.join(", ")}]`);
    throw new Error(
      `Axiom check failed for ${facts.target}: drawn lemma graph disagrees with Lean.collectAxioms (${parts.join("; ")}).`
    );
  }
}
function checkTree(input) {
  const { script: script2, tree } = input;
  const goalById = /* @__PURE__ */ new Map();
  for (const g of script2.goals) goalById.set(g.id, g);
  const parentOf = /* @__PURE__ */ new Map();
  const visiting = /* @__PURE__ */ new Set();
  const walk2 = (gid, parent) => {
    const goal2 = goalById.get(gid);
    if (!goal2) throw new Error(`Proof tree check failed: unknown goal ${gid}.`);
    if (goal2.final === "gone") {
      throw new Error(
        `Proof tree check failed: reachable goal ${gid} is gone in the root MetavarContext.`
      );
    }
    if (visiting.has(gid)) {
      throw new Error(`Proof tree check failed: cycle through goal ${gid}.`);
    }
    const existing = parentOf.get(gid);
    if (existing !== void 0) {
      throw new Error(
        `Proof tree check failed: goal ${gid} has multiple parents (${String(existing)} and ${String(parent)}).`
      );
    }
    parentOf.set(gid, parent);
    const close = tree.closes.get(gid);
    if (close) {
      if (goal2.final === "open") {
        throw new Error(
          `Proof tree check failed: goal ${gid} is closed by step ${close.step} but remains open in the root MetavarContext.`
        );
      }
      visiting.add(gid);
      for (const child2 of close.opens) walk2(child2, gid);
      visiting.delete(gid);
    } else if (goal2.final === "assigned" && goal2.closedBy === "proof") {
      throw new Error(
        `Proof tree check failed: leaf goal ${gid} is proved in the root MetavarContext but has no closing step.`
      );
    }
  };
  for (const root2 of tree.roots) walk2(root2.goal, "root");
}

// skills/statechart/scripts/lean/passes/contract.ts
function checkAcyclic(lemmas, start) {
  const state = /* @__PURE__ */ new Map();
  const stack = [];
  const visit = (name) => {
    state.set(name, 1);
    stack.push(name);
    const lemma = lemmas.get(name);
    if (lemma) {
      for (const edge of lemma.to) {
        const mark2 = state.get(edge.name);
        if (mark2 === 1) {
          const at = stack.indexOf(edge.name);
          const cycle = [...stack.slice(at), edge.name].join(" -> ");
          throw new Error(`Cycle in visible lemma graph: ${cycle}.`);
        }
        if (mark2 === void 0) visit(edge.name);
      }
    }
    stack.pop();
    state.set(name, 2);
  };
  visit(start);
}
function contract(facts) {
  const decls = /* @__PURE__ */ new Map();
  for (const d of facts.decls) decls.set(d.name, d);
  const outside2 = /* @__PURE__ */ new Map();
  for (const o of facts.outside) outside2.set(o.name, o);
  const rootDecl = decls.get(facts.target);
  if (!rootDecl) throw new Error(`Target declaration ${facts.target} is missing from decls.`);
  if (!rootDecl.visible)
    throw new Error(`Target declaration ${facts.target} must be visible in decls.`);
  const lemmas = /* @__PURE__ */ new Map();
  const queue = [facts.target];
  const queued = /* @__PURE__ */ new Set([facts.target]);
  while (queue.length > 0) {
    const name = queue.shift();
    const decl2 = decls.get(name);
    if (!decl2) continue;
    const to = /* @__PURE__ */ new Map();
    const library = /* @__PURE__ */ new Set();
    const axioms = /* @__PURE__ */ new Set();
    const sorries = [];
    const seenSorries = /* @__PURE__ */ new Set();
    const pushSorry = (entry, mod) => {
      const key2 = entry.at ? `${mod}\0${entry.in}\0${entry.synthetic}\0${entry.at.line}:${entry.at.column}` : `${mod}\0${entry.in}\0${entry.synthetic}\0`;
      if (seenSorries.has(key2)) return;
      seenSorries.add(key2);
      sorries.push(entry);
    };
    for (const s of decl2.sorries) {
      pushSorry(
        {
          in: s.in ?? decl2.userName,
          synthetic: s.synthetic,
          at: s.at
        },
        decl2.module
      );
    }
    if (decl2.kind === "axiom") axioms.add(decl2.name);
    const hiddenThrough = /* @__PURE__ */ new Map();
    const hiddenSorriesSeen = /* @__PURE__ */ new Set();
    const outsideSorriesSeen = /* @__PURE__ */ new Set();
    const work = decl2.uses.map((ref) => ({
      ref,
      through: "proof"
    }));
    while (work.length > 0) {
      const item = work.shift();
      const sub = decls.get(item.ref);
      if (sub) {
        if (sub.visible) {
          if (sub.name === decl2.name) continue;
          const prev = to.get(sub.name);
          if (prev === void 0 || item.through === "proof") to.set(sub.name, item.through);
          if (!queued.has(sub.name)) {
            queued.add(sub.name);
            queue.push(sub.name);
          }
        } else {
          const nextThrough = item.through === "definition" || sub.isUserDef ? "definition" : "proof";
          if (!hiddenSorriesSeen.has(sub.name)) {
            hiddenSorriesSeen.add(sub.name);
            for (const s of sub.sorries) {
              pushSorry(
                {
                  in: s.in ?? (sub.isUserDef ? sub.userName : decl2.userName),
                  synthetic: s.synthetic,
                  at: s.at
                },
                sub.module
              );
            }
          }
          const prev = hiddenThrough.get(sub.name);
          if (prev === "proof" || prev === nextThrough) continue;
          hiddenThrough.set(sub.name, nextThrough);
          for (const nextRef of sub.uses) work.push({ ref: nextRef, through: nextThrough });
        }
        continue;
      }
      const ext = outside2.get(item.ref);
      if (ext) {
        if (ext.kind === "theorem") library.add(ext.name);
        for (const ax of ext.axioms) axioms.add(ax);
        if (ext.name !== "sorryAx" && ext.axioms.includes("sorryAx") && !outsideSorriesSeen.has(ext.name)) {
          outsideSorriesSeen.add(ext.name);
          pushSorry(
            {
              in: `${ext.name} (${ext.home})`,
              synthetic: false,
              at: void 0
            },
            ext.home
          );
        }
      }
    }
    const edges = [...to.entries()].sort(([a], [b]) => byText2(a, b)).map(([edgeName, through]) => ({ name: edgeName, through }));
    lemmas.set(name, {
      decl: decl2,
      to: edges,
      library: sortUnique(library),
      axioms: sortUnique(axioms),
      sorries
    });
  }
  checkAcyclic(lemmas, facts.target);
  return { target: facts.target, lemmas, reducedEdges: 0 };
}

// skills/statechart/scripts/lean/passes/fold.ts
var hypSig2 = (h) => h.value !== void 0 ? `${h.type} := ${h.value}` : h.type;
var isTypeBinder2 = (h) => h.type === "Type" || h.type.startsWith("Type ") || h.type === "Sort" || h.type.startsWith("Sort ");
function branchGoalSig(input) {
  const { entryGoal, lastGoal, parentLastGoal, hyps } = input;
  if (!entryGoal) return "";
  const added = [];
  if (parentLastGoal) {
    const parentMap = /* @__PURE__ */ new Map();
    for (const hid of parentLastGoal.hyps) {
      const h = hyps[hid];
      if (h) parentMap.set(h.name, hypSig2(h));
    }
    for (const hid of entryGoal.hyps) {
      const h = hyps[hid];
      if (!h || isTypeBinder2(h)) continue;
      const sig = hypSig2(h);
      if (parentMap.get(h.name) !== sig) added.push(`e:${h.name}:${sig}`);
    }
  }
  if (lastGoal && lastGoal.id !== entryGoal.id) {
    const entryMap = /* @__PURE__ */ new Map();
    for (const hid of entryGoal.hyps) {
      const h = hyps[hid];
      if (h) entryMap.set(h.name, hypSig2(h));
    }
    for (const hid of lastGoal.hyps) {
      const h = hyps[hid];
      if (!h || isTypeBinder2(h)) continue;
      const sig = hypSig2(h);
      if (entryMap.get(h.name) !== sig) added.push(`m:${h.name}:${sig}`);
    }
  }
  return `${entryGoal.target}\0${added.join("\n")}`;
}
function foldSiblings(input) {
  const { roots, script: script2 } = input;
  const goalById = /* @__PURE__ */ new Map();
  for (const g of script2.goals) goalById.set(g.id, g);
  const stepById = /* @__PURE__ */ new Map();
  for (const s of script2.steps) stepById.set(s.id, s);
  const stepSignature = (block) => block.steps.map((sid) => {
    const text = stepById.get(sid)?.text ?? `#${sid}`;
    const inl = block.inlined.get(sid);
    return inl && inl.length > 0 ? `${text}[${inl.join(";")}]` : text;
  }).join("\n");
  const subtreeSignature = (block) => {
    const childSigs = block.into.map((c) => `${c.times}:${subtreeSignature(c)}`).join(",");
    return `${stepSignature(block)}|${block.errorLabel ?? ""}|(${childSigs})`;
  };
  const subtreeGoalSig = (block, parentLastGoal) => {
    const own = branchGoalSig({
      entryGoal: goalById.get(block.entry),
      lastGoal: goalById.get(block.last),
      parentLastGoal,
      hyps: script2.hyps
    });
    const ownLast = goalById.get(block.last) ?? goalById.get(block.entry);
    const childSigs = block.into.map((c) => subtreeGoalSig(c, ownLast)).join(",");
    return `${own}|(${childSigs})`;
  };
  const hasErrorInSubtree = (block) => block.errorLabel !== void 0 || block.into.some(hasErrorInSubtree);
  const mergeChildSubtree = (target, extra, targetParentLast, extraParentLast) => {
    const targetSig = branchGoalSig({
      entryGoal: goalById.get(target.entry),
      lastGoal: goalById.get(target.last),
      parentLastGoal: targetParentLast,
      hyps: script2.hyps
    });
    const extraSig = branchGoalSig({
      entryGoal: goalById.get(extra.entry),
      lastGoal: goalById.get(extra.last),
      parentLastGoal: extraParentLast,
      hyps: script2.hyps
    });
    if (extra.differentGoals || targetSig !== extraSig) target.differentGoals = true;
    for (const tag of extra.tags) {
      if (!target.tags.includes(tag)) target.tags.push(tag);
    }
    for (const entry of extra.foldedEntries) target.foldedEntries.push(entry);
    const nextTargetLast = goalById.get(target.last) ?? goalById.get(target.entry);
    const nextExtraLast = goalById.get(extra.last) ?? goalById.get(extra.entry);
    for (let i = 0; i < target.into.length && i < extra.into.length; i++) {
      mergeChildSubtree(target.into[i], extra.into[i], nextTargetLast, nextExtraLast);
    }
  };
  const mergeInto = (target, extra, differentGoals) => {
    target.times += extra.times;
    if (differentGoals || extra.differentGoals) target.differentGoals = true;
    for (const tag of extra.tags) {
      if (!target.tags.includes(tag)) target.tags.push(tag);
    }
    for (const entry of extra.foldedEntries) target.foldedEntries.push(entry);
    const nextTargetLast = goalById.get(target.last) ?? goalById.get(target.entry);
    const nextExtraLast = goalById.get(extra.last) ?? goalById.get(extra.entry);
    for (let i = 0; i < target.into.length && i < extra.into.length; i++) {
      mergeChildSubtree(target.into[i], extra.into[i], nextTargetLast, nextExtraLast);
    }
  };
  const convert = (block) => {
    const parentLastGoal = goalById.get(block.last) ?? goalById.get(block.entry);
    const rawChildren = block.into.map(convert);
    const items = rawChildren.map((drawn) => {
      const foldable = !hasSubtreeMark(drawn) && !hasErrorInSubtree(drawn);
      return {
        drawn,
        foldable,
        tacticSig: foldable ? subtreeSignature(drawn) : "",
        goalSig: foldable ? subtreeGoalSig(drawn, parentLastGoal) : ""
      };
    });
    const exactMerged = [];
    const byExact = /* @__PURE__ */ new Map();
    for (const item of items) {
      if (!item.foldable) {
        exactMerged.push(item);
        continue;
      }
      const key2 = `${item.tacticSig}${item.goalSig}`;
      const existing = byExact.get(key2);
      if (existing) {
        mergeInto(existing.drawn, item.drawn, false);
      } else {
        byExact.set(key2, item);
        exactMerged.push(item);
      }
    }
    const tacticGroupCounts = /* @__PURE__ */ new Map();
    for (const item of exactMerged) {
      if (!item.foldable) continue;
      tacticGroupCounts.set(
        item.tacticSig,
        (tacticGroupCounts.get(item.tacticSig) ?? 0) + item.drawn.times
      );
    }
    const merged = [];
    const byTactic = /* @__PURE__ */ new Map();
    for (const item of exactMerged) {
      if (!item.foldable || (tacticGroupCounts.get(item.tacticSig) ?? 0) < 3) {
        merged.push(item.drawn);
        continue;
      }
      const existing = byTactic.get(item.tacticSig);
      if (existing) {
        mergeInto(existing, item.drawn, true);
      } else {
        byTactic.set(item.tacticSig, item.drawn);
        merged.push(item.drawn);
      }
    }
    const tag = goalById.get(block.entry)?.tag;
    const ownEntry = {
      entry: block.entry,
      last: block.last,
      tag,
      steps: [...block.steps],
      inlined: new Map(block.inlined),
      errorLabel: block.errorLabel
    };
    return {
      ...block,
      into: merged,
      times: 1,
      tags: tag ? [tag] : [],
      differentGoals: false,
      foldedEntries: [ownEntry],
      hidden: void 0
    };
  };
  return roots.map(({ root: root2, block }) => ({ root: root2, block: convert(block) }));
}

// skills/statechart/scripts/lean/passes/inline.ts
function inlineBlocks(input) {
  const { roots, script: script2 } = input;
  const goalById = /* @__PURE__ */ new Map();
  for (const g of script2.goals) goalById.set(g.id, g);
  const stepById = /* @__PURE__ */ new Map();
  for (const s of script2.steps) stepById.set(s.id, s);
  const isSpawnedOneStep = (parentStep, child2) => {
    if (child2.into.length !== 0) return void 0;
    if (child2.steps.length !== 1) return void 0;
    if (child2.marks.size !== 0 || child2.errorLabel !== void 0) return void 0;
    const goal2 = goalById.get(child2.last);
    if (goal2 && goal2.closedBy !== "proof") return void 0;
    const childStep = stepById.get(child2.steps[0]);
    if (!childStep) return void 0;
    if (!spanStrictlyInside(parentStep.span, childStep.span)) return void 0;
    return childStep.text;
  };
  const isInsideParent = (parentStep, child2) => {
    if (child2.steps.length === 0) return false;
    const first = stepById.get(child2.steps[0]);
    return first !== void 0 && spanStrictlyInside(parentStep.span, first.span);
  };
  const transform = (raw) => {
    const block = {
      ...raw,
      steps: [...raw.steps],
      inlined: new Map(raw.inlined),
      marks: new Set(raw.marks),
      restsOnKinds: new Set(raw.restsOnKinds),
      into: raw.into.map(transform)
    };
    while (block.steps.length > 0 && block.into.length > 1) {
      const lastStepId = block.steps[block.steps.length - 1];
      const parentStep = stepById.get(lastStepId);
      if (!parentStep) break;
      const hasExternalContinuation = block.into.some(
        (child2) => !isInsideParent(parentStep, child2)
      );
      if (!hasExternalContinuation) break;
      const remaining = [];
      const foldedTexts = [...block.inlined.get(lastStepId) ?? []];
      let didInline = false;
      for (const child2 of block.into) {
        const text = isSpawnedOneStep(parentStep, child2);
        if (text !== void 0) {
          foldedTexts.push(text);
          didInline = true;
        } else {
          remaining.push(child2);
        }
      }
      if (!didInline) break;
      block.inlined.set(lastStepId, foldedTexts);
      if (remaining.length === 1) {
        const cont = remaining[0];
        for (const s of cont.steps) block.steps.push(s);
        for (const [k, v] of cont.inlined) {
          const prev = block.inlined.get(k);
          block.inlined.set(k, prev ? [...prev, ...v] : [...v]);
        }
        for (const m of cont.marks) block.marks.add(m);
        if (cont.restsOnKinds) {
          block.restsOnKinds ??= /* @__PURE__ */ new Set();
          for (const k of cont.restsOnKinds) block.restsOnKinds.add(k);
        }
        block.errorLabel = cont.errorLabel ?? block.errorLabel;
        block.last = cont.last;
        block.into = cont.into;
      } else {
        block.into = remaining;
        break;
      }
    }
    return block;
  };
  return roots.map(({ root: root2, block }) => ({ root: root2, block: transform(block) }));
}

// skills/statechart/scripts/lean/passes/mark.ts
function innermostStepAt(steps, at) {
  let best;
  let bestSize = Number.MAX_SAFE_INTEGER;
  for (const s of steps) {
    if (!spanContainsPlace(s.span, at)) continue;
    const sz = spanSize(s.span);
    if (sz < bestSize) {
      best = s;
      bestSize = sz;
    }
  }
  return best?.id;
}
function collectEvents(events, out) {
  for (const ev of events) {
    out.push(ev);
    collectEvents(ev.children, out);
  }
}
function addTaintEntry(map, name, kinds, keys2) {
  let entry = map.get(name);
  if (!entry) {
    entry = { kinds: /* @__PURE__ */ new Set(), keys: /* @__PURE__ */ new Set() };
    map.set(name, entry);
  }
  for (const k of kinds) entry.kinds.add(k);
  for (const key2 of keys2) entry.keys.add(key2);
}
function buildAllTaint(facts, trust, targetDoubtKinds, targetDoubtKeys) {
  const declByName = /* @__PURE__ */ new Map();
  for (const d of facts.decls) declByName.set(d.name, d);
  const outsideByName = /* @__PURE__ */ new Map();
  for (const o of facts.outside) outsideByName.set(o.name, o);
  const targetUserName = declByName.get(facts.target)?.userName ?? facts.target;
  const taint = /* @__PURE__ */ new Map();
  for (const [name, doubts] of trust.below) {
    if (doubts.length === 0) continue;
    addTaintEntry(
      taint,
      name,
      doubts.map((d) => d.kind),
      doubts.map((d) => doubtKey(d))
    );
  }
  for (const o of facts.outside) {
    const kinds = /* @__PURE__ */ new Set();
    const keys2 = /* @__PURE__ */ new Set();
    for (const ax of o.axioms) {
      if (ax === "sorryAx") {
        kinds.add("sorry");
        if (o.name !== "sorryAx") {
          keys2.add(doubtKey({ kind: "sorry", in: `${o.name} (${o.home})`, at: void 0 }));
        }
      } else if (isStandardAxiom(ax)) continue;
      else if (isNativeAxiom(ax)) {
        kinds.add("native");
        keys2.add(doubtKey({ kind: "native", name: ax }));
      } else {
        kinds.add("axiom");
        keys2.add(doubtKey({ kind: "axiom", name: ax }));
      }
    }
    if (kinds.size > 0) addTaintEntry(taint, o.name, kinds, keys2);
  }
  const directDeclTaint = (d) => {
    const kinds = /* @__PURE__ */ new Set();
    const keys2 = /* @__PURE__ */ new Set();
    const ownerFallback = d.visible || d.isUserDef ? d.userName : targetUserName;
    for (const s of d.sorries) {
      const kind = s.synthetic ? "error" : "sorry";
      kinds.add(kind);
      keys2.add(doubtKey({ kind, in: s.in ?? ownerFallback, at: s.at }));
    }
    if (d.kind === "axiom") {
      if (d.name === "sorryAx") {
        kinds.add("sorry");
      } else if (!isStandardAxiom(d.name)) {
        const kind = isNativeAxiom(d.name) ? "native" : "axiom";
        kinds.add(kind);
        keys2.add(doubtKey({ kind, name: d.name }));
      }
    }
    return { kinds, keys: keys2 };
  };
  for (const d of facts.decls) {
    if (d.name === facts.target) continue;
    const { kinds, keys: keys2 } = directDeclTaint(d);
    const seen = /* @__PURE__ */ new Set([d.name]);
    const queue = d.uses.map((ref) => ({
      ref,
      fromHasSorries: d.sorries.length > 0
    }));
    while (queue.length > 0) {
      const item = queue.shift();
      const ref = item.ref;
      if (ref === "sorryAx" && item.fromHasSorries) continue;
      if (seen.has(ref) || ref === facts.target) continue;
      seen.add(ref);
      const ext = outsideByName.get(ref);
      if (ext) {
        const extTaint = taint.get(ext.name);
        if (extTaint) {
          for (const k of extTaint.kinds) kinds.add(k);
          for (const key2 of extTaint.keys) keys2.add(key2);
        }
        continue;
      }
      const sub = declByName.get(ref);
      if (sub) {
        const subTaint = directDeclTaint(sub);
        for (const k of subTaint.kinds) kinds.add(k);
        for (const key2 of subTaint.keys) keys2.add(key2);
        const subHasSorries = sub.sorries.length > 0;
        for (const next of sub.uses) {
          if (!seen.has(next)) queue.push({ ref: next, fromHasSorries: subHasSorries });
        }
      }
    }
    if (kinds.size > 0) addTaintEntry(taint, d.name, kinds, keys2);
  }
  if (targetDoubtKinds.size > 0) {
    const targetDecl = declByName.get(facts.target);
    if (targetDecl) {
      for (const member of targetDecl.group) {
        if (member !== facts.target && declByName.has(member)) continue;
        addTaintEntry(taint, member, targetDoubtKinds, targetDoubtKeys);
      }
    }
  }
  return taint;
}
function findMatchingErrorStep(input) {
  const errorMsgs = input.facts.messages.filter(
    (m) => m.severity === "error" && spanContainsPlace(input.facts.targetSpan, m.at)
  );
  let best;
  for (const ev of input.allEvents) {
    if (ev.assigned.length > 0) continue;
    if (!ev.before.includes(input.goalId)) continue;
    const step2 = input.stepById.get(ev.step);
    if (!step2) continue;
    const matchesError = errorMsgs.some((msg) => spanContainsPlace(step2.span, msg.at));
    if (!matchesError) continue;
    const sz = spanSize(step2.span);
    if (!best || sz <= best.size) {
      best = { text: step2.text, size: sz };
    }
  }
  return best?.text;
}
function findFailingStep(input) {
  const matched = findMatchingErrorStep(input);
  if (matched !== void 0) return matched;
  const errorMsgs = input.facts.messages.filter(
    (m) => m.severity === "error" && spanContainsPlace(input.facts.targetSpan, m.at)
  );
  let best;
  for (const ev of input.allEvents) {
    if (ev.assigned.length > 0) continue;
    if (ev.before[0] !== input.goalId) continue;
    const step2 = input.stepById.get(ev.step);
    if (!step2) continue;
    const sz = spanSize(step2.span);
    if (!best || sz <= best.size) {
      best = { text: step2.text, size: sz };
    }
  }
  if (best) return best.text;
  if (errorMsgs.length > 0) {
    const firstLine2 = errorMsgs[0].text.split(/\r?\n/)[0]?.trim();
    if (firstLine2) return firstLine2;
  }
  return void 0;
}
function analyzeProofMarks(input) {
  const { roots, script: script2, tree, facts, trust } = input;
  const goalById = /* @__PURE__ */ new Map();
  for (const g of script2.goals) goalById.set(g.id, g);
  const stepById = /* @__PURE__ */ new Map();
  for (const s of script2.steps) stepById.set(s.id, s);
  const targetErrorMsgs = facts.messages.filter(
    (m) => m.severity === "error" && spanContainsPlace(facts.targetSpan, m.at)
  );
  const targetDoubts = trust.below.get(facts.target) ?? [];
  const targetOwn = trust.own.get(facts.target) ?? [];
  const targetDoubtKinds = /* @__PURE__ */ new Set();
  const targetDoubtKeys = /* @__PURE__ */ new Set();
  const requiredDoubts = [];
  for (const d of targetDoubts) {
    targetDoubtKinds.add(d.kind);
    targetDoubtKeys.add(doubtKey(d));
    requiredDoubts.push(d);
  }
  for (const p of trust.paths) {
    targetDoubtKinds.add(p.doubt.kind);
    targetDoubtKeys.add(doubtKey(p.doubt));
    requiredDoubts.push(p.doubt);
  }
  if (targetErrorMsgs.length > 0) targetDoubtKinds.add("error");
  const allTaint = buildAllTaint(facts, trust, targetDoubtKinds, targetDoubtKeys);
  const allEvents = [];
  collectEvents(script2.events, allEvents);
  const sorrySteps = /* @__PURE__ */ new Set();
  const errorSteps = /* @__PURE__ */ new Set();
  const stepOwnDoubtKeys = /* @__PURE__ */ new Map();
  const recordStepOwnKey = (sid, key2) => {
    const prev = stepOwnDoubtKeys.get(sid);
    if (prev) prev.add(key2);
    else stepOwnDoubtKeys.set(sid, /* @__PURE__ */ new Set([key2]));
  };
  const targetDecl = facts.decls.find((d) => d.name === facts.target);
  if (targetDecl) {
    for (const s of targetDecl.sorries) {
      if (!s.at) continue;
      const sid = innermostStepAt(script2.steps, s.at);
      if (sid === void 0) continue;
      if (s.synthetic) errorSteps.add(sid);
      else sorrySteps.add(sid);
      recordStepOwnKey(
        sid,
        doubtKey({
          kind: s.synthetic ? "error" : "sorry",
          in: s.in ?? targetDecl.userName,
          at: s.at
        })
      );
    }
  }
  for (const d of targetOwn) {
    if ((d.kind === "sorry" || d.kind === "error") && d.at) {
      const sid = innermostStepAt(script2.steps, d.at);
      if (sid !== void 0) recordStepOwnKey(sid, doubtKey(d));
    }
  }
  for (const msg of targetErrorMsgs) {
    const sid = innermostStepAt(script2.steps, msg.at);
    if (sid !== void 0) errorSteps.add(sid);
  }
  const directCoveredKeys = /* @__PURE__ */ new Set();
  const visit = (block) => {
    const marks = new Set(block.marks);
    const restsOnKinds = new Set(block.restsOnKinds);
    let errorLabel = block.errorLabel;
    const visitedInto = block.into.map(visit);
    const childHasError = visitedInto.some((c) => c.marks.has("error"));
    for (const sid of block.steps) {
      if (sorrySteps.has(sid)) marks.add("sorry");
      if (errorSteps.has(sid) && !childHasError) {
        marks.add("error");
        if (errorLabel === void 0) {
          const step2 = stepById.get(sid);
          if (step2) errorLabel = step2.text;
        }
      }
      const ownKeys = stepOwnDoubtKeys.get(sid);
      if (ownKeys) for (const k of ownKeys) directCoveredKeys.add(k);
    }
    const lastGoal = goalById.get(block.last);
    if (block.into.length === 0 && lastGoal) {
      const closedByStep = tree.closes.has(block.last);
      if (!closedByStep) {
        const matchedError = findMatchingErrorStep({
          goalId: lastGoal.id,
          allEvents,
          stepById,
          facts
        });
        if (matchedError !== void 0) {
          marks.add("error");
          errorLabel ??= matchedError;
        } else if (lastGoal.closedBy === "error") {
          marks.add("error");
          errorLabel ??= findFailingStep({
            goalId: lastGoal.id,
            allEvents,
            stepById,
            facts
          });
        } else if (lastGoal.final === "open") {
          marks.add("open");
        } else if (lastGoal.closedBy === "sorry") {
          marks.add("sorry");
        }
      } else {
        if (lastGoal.closedBy === "sorry") marks.add("sorry");
        else if (lastGoal.closedBy === "error") marks.add("error");
      }
    }
    const hasOwnSorryOrError = marks.has("sorry") || marks.has("error");
    for (const sid of block.steps) {
      const step2 = stepById.get(sid);
      if (!step2) continue;
      for (const name of step2.names) {
        if (name === "sorryAx" && hasOwnSorryOrError) continue;
        const entry = allTaint.get(name);
        if (entry && entry.kinds.size > 0) {
          marks.add("restsOn");
          for (const k of entry.kinds) restsOnKinds.add(k);
          for (const key2 of entry.keys) directCoveredKeys.add(key2);
        }
      }
    }
    return {
      ...block,
      errorLabel,
      marks,
      restsOnKinds,
      into: visitedInto
    };
  };
  const directMarked = roots.map(({ root: root2, block }) => ({ root: root2, block: visit(block) }));
  const targetHasDoubt = trust.paths.length > 0 || targetDoubts.length > 0;
  const targetHasError = targetErrorMsgs.length > 0;
  const unattributedErrors = targetErrorMsgs.filter(
    (m) => innermostStepAt(script2.steps, m.at) === void 0
  );
  const anyDirectMark = directMarked.some((r) => hasSubtreeMark(r.block));
  const missingDoubt = requiredDoubts.some((d) => !directCoveredKeys.has(doubtKey(d)));
  const unattributedDoubt = unattributedErrors.length > 0 || (targetHasDoubt || targetHasError) && !anyDirectMark || (targetHasDoubt || targetHasError) && script2.partial === true || missingDoubt;
  if ((targetHasDoubt || targetHasError) && !anyDirectMark) {
    const firstError = unattributedErrors[0]?.text.split(/\r?\n/)[0]?.trim() ?? targetErrorMsgs[0]?.text.split(/\r?\n/)[0]?.trim();
    const outRoots = directMarked.map(({ root: root2, block }) => {
      const marks = new Set(block.marks);
      const restsOnKinds = new Set(block.restsOnKinds);
      let errorLabel = block.errorLabel;
      if (targetHasError || targetOwn.some((d) => d.kind === "error")) {
        marks.add("error");
        errorLabel ??= firstError;
      } else if (targetOwn.some((d) => d.kind === "sorry")) {
        marks.add("sorry");
      } else {
        marks.add("restsOn");
        for (const d of targetDoubts) restsOnKinds.add(d.kind);
        if (restsOnKinds.size === 0) {
          for (const p of trust.paths) restsOnKinds.add(p.doubt.kind);
        }
      }
      return {
        root: root2,
        block: {
          ...block,
          marks,
          restsOnKinds,
          errorLabel
        }
      };
    });
    return { roots: outRoots, unattributedDoubt };
  }
  return { roots: directMarked, unattributedDoubt };
}

// skills/statechart/scripts/lean/passes/reduce.ts
function reachByKind(graph, kind) {
  const memo2 = /* @__PURE__ */ new Map();
  const visit = (name) => {
    const cached = memo2.get(name);
    if (cached) return cached;
    const out = /* @__PURE__ */ new Set();
    const lemma = graph.lemmas.get(name);
    if (lemma) {
      for (const edge of lemma.to) {
        if (edge.through !== kind) continue;
        out.add(edge.name);
        for (const sub of visit(edge.name)) out.add(sub);
      }
    }
    memo2.set(name, out);
    return out;
  };
  for (const name of graph.lemmas.keys()) visit(name);
  return memo2;
}
function reduceLemmas(input) {
  const { graph, trust } = input;
  const protectedEdges = /* @__PURE__ */ new Set();
  for (const entry of trust.paths) {
    for (let i = 0; i + 1 < entry.path.length; i++) {
      protectedEdges.add(edgeKey({ from: entry.path[i], to: entry.path[i + 1] }));
    }
  }
  const reachProof = reachByKind(graph, "proof");
  const reachDef = reachByKind(graph, "definition");
  const lemmas = /* @__PURE__ */ new Map();
  let reducedEdges = graph.reducedEdges;
  for (const [name, lemma] of graph.lemmas) {
    const kept = [];
    for (const edge of lemma.to) {
      if (protectedEdges.has(edgeKey({ from: name, to: edge.name }))) {
        kept.push(edge);
        continue;
      }
      const reach = edge.through === "proof" ? reachProof : reachDef;
      const redundant = lemma.to.some(
        (other) => other.through === edge.through && other.name !== edge.name && (reach.get(other.name)?.has(edge.name) ?? false)
      );
      if (redundant) reducedEdges++;
      else kept.push(edge);
    }
    lemmas.set(name, { ...lemma, to: kept });
  }
  return { target: graph.target, lemmas, reducedEdges };
}

// skills/statechart/scripts/lean/passes/trust.ts
function dedupeDoubts(items) {
  const seen = /* @__PURE__ */ new Map();
  for (const item of items) {
    const key2 = doubtKey(item);
    if (!seen.has(key2)) seen.set(key2, item);
  }
  return [...seen.entries()].sort(([a], [b]) => byText2(a, b)).map(([, d]) => d);
}
function ownDoubtsOf(lemma) {
  const out = [];
  for (const s of lemma.sorries) {
    out.push({
      kind: s.synthetic ? "error" : "sorry",
      in: s.in,
      at: s.at
    });
  }
  for (const ax of lemma.axioms) {
    if (ax === "sorryAx") {
      if (lemma.sorries.length === 0)
        out.push({ kind: "sorry", in: lemma.decl.userName, at: void 0 });
      continue;
    }
    if (isStandardAxiom(ax)) continue;
    if (isNativeAxiom(ax)) out.push({ kind: "native", name: ax });
    else out.push({ kind: "axiom", name: ax });
  }
  return dedupeDoubts(out);
}
function analyzeTrust(graph) {
  const own = /* @__PURE__ */ new Map();
  for (const [name, lemma] of graph.lemmas) own.set(name, ownDoubtsOf(lemma));
  const below = /* @__PURE__ */ new Map();
  const resolveBelow = (name) => {
    const cached = below.get(name);
    if (cached) return cached;
    const acc = [...own.get(name) ?? []];
    const lemma = graph.lemmas.get(name);
    if (lemma) {
      for (const edge of lemma.to) {
        for (const d of resolveBelow(edge.name)) acc.push(d);
      }
    }
    const result = dedupeDoubts(acc);
    below.set(name, result);
    return result;
  };
  for (const name of graph.lemmas.keys()) resolveBelow(name);
  const parent = /* @__PURE__ */ new Map([[graph.target, void 0]]);
  const order = [graph.target];
  let idx = 0;
  while (idx < order.length) {
    const cur = order[idx++];
    const lemma = graph.lemmas.get(cur);
    if (!lemma) continue;
    const nextNames = lemma.to.map((e) => e.name).sort(byText2);
    for (const next of nextNames) {
      if (parent.has(next)) continue;
      parent.set(next, cur);
      order.push(next);
    }
  }
  const pathTo = (node) => {
    const rev = [];
    let cur = node;
    while (cur !== void 0) {
      rev.push(cur);
      cur = parent.get(cur);
    }
    return rev.reverse();
  };
  const seenPath = /* @__PURE__ */ new Set();
  const paths = [];
  for (const node of order) {
    const doubts = own.get(node) ?? [];
    if (doubts.length === 0) continue;
    const path4 = pathTo(node);
    for (const doubt of doubts) {
      const key2 = doubtKey(doubt);
      if (seenPath.has(key2)) continue;
      seenPath.add(key2);
      paths.push({ doubt, path: path4 });
    }
  }
  paths.sort(
    (a, b) => a.path.length - b.path.length || byText2(doubtKey(a.doubt), doubtKey(b.doubt))
  );
  return { own, below, paths };
}

// skills/statechart/scripts/lean/passes/view-lemmas.ts
function unhideableReason(input) {
  if (input.name === input.target) return "is the target theorem";
  const own = input.trust.own.get(input.name) ?? [];
  if (own.some((d) => d.kind === "error")) return "has a failing step";
  if (own.some((d) => d.kind === "sorry")) return "has an unproven gap (sorry)";
  if (own.some((d) => d.kind === "native")) return "uses unchecked native code";
  if (own.some((d) => d.kind === "axiom") || input.lemma.decl.kind === "axiom") {
    return "is or uses a custom axiom";
  }
  const below = input.trust.below.get(input.name) ?? [];
  if (below.length > 0) return "depends on an unproven gap or axiom";
  return void 0;
}
function applyLemmaView(input) {
  const { graph, trust, view } = input;
  const labels = /* @__PURE__ */ new Map();
  const groups = /* @__PURE__ */ new Map();
  if (!view || !view.lemma && !view.group) {
    return { graph, labels, groups, hiddenCount: 0 };
  }
  const hidden = /* @__PURE__ */ new Set();
  const ordered = [
    graph.target,
    ...[...graph.lemmas.keys()].filter((n) => n !== graph.target).sort(byText2)
  ];
  for (const name of ordered) {
    const lemma = graph.lemmas.get(name);
    if (!lemma) continue;
    const info = {
      name,
      userName: lemma.decl.userName,
      shortName: shortName(lemma.decl.userName),
      kind: lemma.decl.kind,
      module: lemma.decl.module,
      line: lemma.decl.line,
      doc: lemma.decl.doc,
      statement: lemma.decl.statement,
      isTarget: name === graph.target,
      status: trustStatusOf({
        own: trust.own.get(name) ?? [],
        below: trust.below.get(name) ?? []
      }),
      axioms: [...lemma.axioms],
      library: [...lemma.library]
    };
    let groupFromLemma;
    if (view.lemma) {
      const answer = view.lemma(info);
      if (answer?.hide) {
        const reason = unhideableReason({ name, lemma, target: graph.target, trust });
        if (reason !== void 0) {
          throw new Error(
            `The view tried to hide ${lemma.decl.userName}, which ${reason}. A view can hide only clean supporting lemmas.`
          );
        }
        hidden.add(name);
        continue;
      }
      if (answer && !answer.hide) {
        labels.set(name, answer.label);
        groupFromLemma = answer.group;
      }
    }
    if (groupFromLemma !== void 0) {
      groups.set(name, groupFromLemma);
    } else if (view.group) {
      const g = view.group(info);
      if (g !== void 0) groups.set(name, g);
    }
  }
  if (hidden.size === 0) {
    return { graph, labels, groups, hiddenCount: 0 };
  }
  const nextLemmas = /* @__PURE__ */ new Map();
  for (const name of ordered) {
    if (hidden.has(name)) continue;
    const lemma = graph.lemmas.get(name);
    if (!lemma) continue;
    const to = /* @__PURE__ */ new Map();
    const axioms = new Set(lemma.axioms);
    const library = new Set(lemma.library);
    const seenHidden = /* @__PURE__ */ new Map();
    const work = lemma.to.map((e) => ({
      ref: e.name,
      through: e.through
    }));
    while (work.length > 0) {
      const item = work.shift();
      if (hidden.has(item.ref)) {
        const prev = seenHidden.get(item.ref);
        if (prev === "proof" || prev === item.through) continue;
        seenHidden.set(item.ref, item.through);
        const sub = graph.lemmas.get(item.ref);
        if (!sub) continue;
        for (const ax of sub.axioms) axioms.add(ax);
        for (const lib of sub.library) library.add(lib);
        for (const edge of sub.to) {
          const nextThrough = item.through === "definition" || edge.through === "definition" ? "definition" : "proof";
          work.push({ ref: edge.name, through: nextThrough });
        }
      } else {
        if (item.ref === name) continue;
        const prev = to.get(item.ref);
        if (prev === void 0 || item.through === "proof") to.set(item.ref, item.through);
      }
    }
    nextLemmas.set(name, {
      ...lemma,
      to: [...to.entries()].sort(([a], [b]) => byText2(a, b)).map(([edgeName, through]) => ({ name: edgeName, through })),
      axioms: sortUnique(axioms),
      library: sortUnique(library)
    });
  }
  return {
    graph: {
      target: graph.target,
      lemmas: nextLemmas,
      reducedEdges: graph.reducedEdges
    },
    labels,
    groups,
    hiddenCount: hidden.size
  };
}

// skills/statechart/scripts/lean/pipeline.ts
function hasMarkInBlock(block, mark2) {
  if (block.marks.has(mark2)) return true;
  return block.into.some((child2) => hasMarkInBlock(child2, mark2));
}
function compileLean(facts, options = {}) {
  const { view, tactics = false } = options;
  const contracted = contract(facts);
  checkAxioms({ facts, graph: contracted });
  const initialTrust = analyzeTrust(contracted);
  const applied = applyLemmaView({ graph: contracted, trust: initialTrust, view });
  if (applied.hiddenCount > 0) checkAxioms({ facts, graph: applied.graph });
  const trust = applied.hiddenCount > 0 ? analyzeTrust(applied.graph) : initialTrust;
  const reduced = reduceLemmas({ graph: applied.graph, trust });
  checkAxioms({ facts, graph: reduced });
  const budgetedLemmas = budgetLemmas({ graph: reduced, trust });
  const lemmaFlow = buildLemmaChart({
    budgeted: budgetedLemmas,
    trust,
    facts,
    hiddenByView: applied.hiddenCount,
    view,
    viewLabels: applied.labels,
    viewGroups: applied.groups
  });
  const lemmasMmd = renderFlow(lemmaFlow);
  let tree;
  let allBlocks;
  let budgetedProof;
  let proofMmd;
  let hasOpenGoals = false;
  let hasProofFindings = false;
  const hasErrors = facts.messages.some(
    (m) => m.severity === "error" && spanContainsPlace(facts.targetSpan, m.at)
  );
  const targetHasDoubt = trust.paths.length > 0 || (trust.below.get(facts.target)?.length ?? 0) > 0;
  if (facts.script && facts.script.roots.length > 0 && facts.script.steps.length > 0) {
    tree = attribute(facts.script);
    checkTree({ script: facts.script, tree });
    const rawBlocks = buildBlocks(tree);
    const { roots: marked, unattributedDoubt } = analyzeProofMarks({
      roots: rawBlocks,
      script: facts.script,
      tree,
      facts,
      trust: initialTrust
    });
    const inlined = inlineBlocks({ roots: marked, script: facts.script });
    allBlocks = foldSiblings({ roots: inlined, script: facts.script });
    budgetedProof = budgetBlocks({ roots: allBlocks });
    hasOpenGoals = budgetedProof.roots.some((r) => hasMarkInBlock(r.block, "open"));
    hasProofFindings = budgetedProof.roots.some(
      (r) => hasMarkInBlock(r.block, "open") || hasMarkInBlock(r.block, "sorry") || hasMarkInBlock(r.block, "error") || hasMarkInBlock(r.block, "restsOn")
    );
    const targetClean = !targetHasDoubt && !hasErrors && !hasOpenGoals && !hasProofFindings;
    const proofFlow = buildProofChart({
      budgeted: budgetedProof,
      script: facts.script,
      facts,
      graph: contracted,
      targetClean,
      allowProven: !unattributedDoubt,
      tactics,
      view
    });
    proofMmd = renderFlow(proofFlow);
  }
  const reasons = [];
  if (trust.paths.length > 0) {
    reasons.push(`${trust.paths.length} unproven ${trust.paths.length === 1 ? "path" : "paths"}`);
  }
  if (hasOpenGoals) reasons.push("open goals");
  if (hasErrors) reasons.push("failing steps");
  if (hasProofFindings && reasons.length === 0) reasons.push("unproven proof steps");
  const verdict = {
    clean: !targetHasDoubt && !hasErrors && !hasOpenGoals && !hasProofFindings,
    reasons
  };
  const report2 = buildReport({
    facts,
    graph: reduced,
    budgetedLemmas,
    trust,
    verdict,
    hiddenByView: applied.hiddenCount,
    script: facts.script,
    tree,
    allBlocks,
    budgetedBlocks: budgetedProof
  });
  const exit = verdict.clean ? 0 : 1;
  const files = /* @__PURE__ */ new Map();
  files.set("report.md", report2);
  files.set("lemmas.mmd", lemmasMmd);
  if (proofMmd !== void 0) files.set("proof.mmd", proofMmd);
  files.set("facts.json", JSON.stringify(facts, null, 2));
  return { report: report2, files, exit };
}

// skills/statechart/scripts/lean/run.ts
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// skills/statechart/scripts/lean/frontends/facts.ts
var KIND_SET = new Set(DECL_KINDS);
var fail = (where, expected) => {
  throw new Error(`Invalid facts JSON at ${where}: expected ${expected}.`);
};
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var obj = (v, where) => isObj(v) ? v : fail(where, "an object");
var str = (v, where) => typeof v === "string" ? v : fail(where, "a string");
var optStr = (v, where) => v === null || v === void 0 ? void 0 : str(v, where);
var bool = (v, where) => typeof v === "boolean" ? v : fail(where, "a boolean");
var int = (v, where) => typeof v === "number" && Number.isInteger(v) ? v : fail(where, "an integer");
var optInt = (v, where) => v === null || v === void 0 ? void 0 : int(v, where);
var arr = (v, where) => Array.isArray(v) ? v : fail(where, "an array");
var strArr = (v, where) => arr(v, where).map((item, i) => str(item, `${where}[${i}]`));
var intArr = (v, where) => arr(v, where).map((item, i) => int(item, `${where}[${i}]`));
var declKind = (v, where) => {
  const s = str(v, where);
  if (!KIND_SET.has(s)) fail(where, `one of ${DECL_KINDS.join(", ")}`);
  switch (s) {
    case "theorem":
    case "axiom":
    case "def":
    case "opaque":
    case "inductive":
    case "constructor":
    case "recursor":
    case "quot":
      return s;
    default:
      return fail(where, `one of ${DECL_KINDS.join(", ")}`);
  }
};
var place = (v, where) => {
  const o = obj(v, where);
  return {
    line: int(o.line, `${where}.line`),
    column: int(o.column, `${where}.column`)
  };
};
var optPlace = (v, where) => v === null || v === void 0 ? void 0 : place(v, where);
var span2 = (v, where) => {
  const o = obj(v, where);
  return {
    line: int(o.line, `${where}.line`),
    column: int(o.column, `${where}.column`),
    endLine: int(o.endLine, `${where}.endLine`),
    endColumn: int(o.endColumn, `${where}.endColumn`)
  };
};
var sorryUse = (v, where) => {
  const o = obj(v, where);
  const owner = optStr(o.in, `${where}.in`);
  const use = {
    synthetic: bool(o.synthetic, `${where}.synthetic`),
    at: optPlace(o.at, `${where}.at`)
  };
  if (owner !== void 0) use.in = owner;
  return use;
};
var decl = (v, where) => {
  const o = obj(v, where);
  return {
    name: str(o.name, `${where}.name`),
    userName: str(o.userName, `${where}.userName`),
    kind: declKind(o.kind, `${where}.kind`),
    visible: bool(o.visible, `${where}.visible`),
    isUserDef: bool(o.isUserDef, `${where}.isUserDef`),
    module: str(o.module, `${where}.module`),
    line: optInt(o.line, `${where}.line`),
    doc: optStr(o.doc, `${where}.doc`),
    statement: str(o.statement, `${where}.statement`),
    group: strArr(o.group, `${where}.group`),
    uses: strArr(o.uses, `${where}.uses`),
    sorries: arr(o.sorries, `${where}.sorries`).map(
      (item, i) => sorryUse(item, `${where}.sorries[${i}]`)
    )
  };
};
var outside = (v, where) => {
  const o = obj(v, where);
  return {
    name: str(o.name, `${where}.name`),
    kind: declKind(o.kind, `${where}.kind`),
    home: str(o.home, `${where}.home`),
    axioms: strArr(o.axioms, `${where}.axioms`)
  };
};
var hyp = (v, where) => {
  const o = obj(v, where);
  return {
    name: str(o.name, `${where}.name`),
    type: str(o.type, `${where}.type`),
    value: optStr(o.value, `${where}.value`)
  };
};
var goalFinal = (v, where) => {
  const s = str(v, where);
  if (s === "assigned" || s === "open" || s === "gone") return s;
  return fail(where, "assigned, open, or gone");
};
var goalClosedBy = (v, where) => {
  if (v === null || v === void 0) return void 0;
  const s = str(v, where);
  if (s === "proof" || s === "sorry" || s === "error") return s;
  return fail(where, "proof, sorry, error, or null");
};
var goal = (v, where) => {
  const o = obj(v, where);
  return {
    id: int(o.id, `${where}.id`),
    tag: optStr(o.tag, `${where}.tag`),
    hyps: intArr(o.hyps, `${where}.hyps`),
    target: str(o.target, `${where}.target`),
    final: goalFinal(o.final, `${where}.final`),
    closedBy: goalClosedBy(o.closedBy, `${where}.closedBy`)
  };
};
var step = (v, where) => {
  const o = obj(v, where);
  return {
    id: int(o.id, `${where}.id`),
    kind: str(o.kind, `${where}.kind`),
    text: str(o.text, `${where}.text`),
    span: span2(o.span, `${where}.span`),
    names: strArr(o.names, `${where}.names`)
  };
};
var reachEntry = (v, where) => {
  const pair = arr(v, where);
  if (pair.length !== 2) fail(where, "a [goalId, goalId[]] pair");
  return [int(pair[0], `${where}[0]`), intArr(pair[1], `${where}[1]`)];
};
var event = (v, where) => {
  const o = obj(v, where);
  return {
    step: int(o.step, `${where}.step`),
    before: intArr(o.before, `${where}.before`),
    after: intArr(o.after, `${where}.after`),
    assigned: intArr(o.assigned, `${where}.assigned`),
    declared: intArr(o.declared, `${where}.declared`),
    reach: arr(o.reach, `${where}.reach`).map(
      (item, i) => reachEntry(item, `${where}.reach[${i}]`)
    ),
    children: arr(o.children, `${where}.children`).map(
      (item, i) => event(item, `${where}.children[${i}]`)
    )
  };
};
var root = (v, where) => {
  const o = obj(v, where);
  const w = str(o.where, `${where}.where`);
  if (w === "body" || w === "term" || w === "termination") {
    return {
      goal: int(o.goal, `${where}.goal`),
      where: w
    };
  }
  return fail(`${where}.where`, "body, term, or termination");
};
var script = (v, where) => {
  const o = obj(v, where);
  const partial = o.partial === void 0 || o.partial === null ? false : bool(o.partial, `${where}.partial`);
  return {
    bodyText: str(o.bodyText, `${where}.bodyText`),
    roots: arr(o.roots, `${where}.roots`).map((item, i) => root(item, `${where}.roots[${i}]`)),
    goals: arr(o.goals, `${where}.goals`).map((item, i) => goal(item, `${where}.goals[${i}]`)),
    hyps: arr(o.hyps, `${where}.hyps`).map((item, i) => hyp(item, `${where}.hyps[${i}]`)),
    steps: arr(o.steps, `${where}.steps`).map((item, i) => step(item, `${where}.steps[${i}]`)),
    events: arr(o.events, `${where}.events`).map((item, i) => event(item, `${where}.events[${i}]`)),
    partial
  };
};
var message = (v, where) => {
  const o = obj(v, where);
  const sev = str(o.severity, `${where}.severity`);
  if (sev === "error" || sev === "warning") {
    return {
      severity: sev,
      at: place(o.at, `${where}.at`),
      text: str(o.text, `${where}.text`)
    };
  }
  return fail(`${where}.severity`, "error or warning");
};
function readFacts(raw) {
  const o = obj(raw, "root");
  if (o.format !== FORMAT_VERSION) fail("format", `${FORMAT_VERSION}`);
  return {
    format: FORMAT_VERSION,
    lean: str(o.lean, "lean"),
    file: str(o.file, "file"),
    module: str(o.module, "module"),
    package: optStr(o.package, "package"),
    target: str(o.target, "target"),
    targetSpan: span2(o.targetSpan, "targetSpan"),
    axioms: strArr(o.axioms, "axioms"),
    decls: arr(o.decls, "decls").map((item, i) => decl(item, `decls[${i}]`)),
    outside: arr(o.outside, "outside").map((item, i) => outside(item, `outside[${i}]`)),
    script: o.script === null || o.script === void 0 ? void 0 : script(o.script, "script"),
    messages: arr(o.messages, "messages").map((item, i) => message(item, `messages[${i}]`))
  };
}
function parseFacts(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Cannot parse facts JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  return readFacts(parsed);
}

// skills/statechart/scripts/lean/toolchain.ts
var SUPPORTED_RELEASES = {
  [SUPPORTED_LEAN]: {
    version: SUPPORTED_LEAN,
    assets: {
      darwin_aarch64: {
        filename: "lean-4.34.1-darwin_aarch64.zip",
        sha256: "9019fcd34e93fddf0ecf9d40d28f05a86ba563ac3b701a9c5116ce1c96379360"
      },
      darwin_x86_64: {
        filename: "lean-4.34.1-darwin.zip",
        sha256: "60b45c76003a4561fb66d7ec2003569006d255d2860179445e56d3e2a029090e"
      },
      linux_x86_64: {
        filename: "lean-4.34.1-linux.zip",
        sha256: "3013aba02bb8bf31b1cf8c9d956d60fb95bb1c10920dfe91abcaa59cb461ddac"
      },
      linux_aarch64: {
        filename: "lean-4.34.1-linux_aarch64.zip",
        sha256: "b4bcf1d79f1b5859c04625058d3707701d87a65815f7f0686a1f14df821954c5"
      }
    }
  }
};
function parseLeanToolchain(raw) {
  const line = raw.split(/\r?\n/).map((entry) => entry.trim()).find((entry) => entry.length > 0 && !entry.startsWith("#"));
  if (!line) throw new Error("lean-toolchain is empty.");
  const colon = line.lastIndexOf(":");
  const tag = colon === -1 ? line : line.slice(colon + 1);
  if (!tag) throw new Error(`Cannot read Lean version from lean-toolchain entry ${line}.`);
  return tag.startsWith("v") ? tag : `v${tag}`;
}
function assertSupportedLean(version) {
  if (!(version in SUPPORTED_RELEASES))
    throw new Error(
      `Unsupported Lean toolchain ${version}. statechart supports only ${SUPPORTED_LEAN}.`
    );
  return version;
}

// skills/statechart/scripts/lean/run.ts
function runChild(input) {
  return new Promise((resolve) => {
    if (input.signal?.aborted) {
      resolve({
        status: null,
        signal: "SIGTERM",
        stdout: "",
        stderr: "",
        error: new Error("aborted")
      });
      return;
    }
    let child2;
    try {
      child2 = spawn(input.file, input.args, {
        cwd: input.cwd,
        env: input.env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      });
    } catch (error2) {
      resolve({
        status: null,
        signal: null,
        stdout: "",
        stderr: "",
        error: error2 instanceof Error ? error2 : new Error(String(error2))
      });
      return;
    }
    const stdoutChunks = [];
    const stderrChunks = [];
    child2.stdout?.setEncoding("utf8");
    child2.stderr?.setEncoding("utf8");
    child2.stdout?.on("data", (chunk) => stdoutChunks.push(chunk));
    child2.stderr?.on("data", (chunk) => stderrChunks.push(chunk));
    let error;
    let settled = false;
    const onAbort = () => {
      try {
        child2.kill("SIGKILL");
      } catch {
      }
    };
    input.signal?.addEventListener("abort", onAbort, { once: true });
    const finish = (status, signal) => {
      if (settled) return;
      settled = true;
      input.signal?.removeEventListener("abort", onAbort);
      resolve({
        status,
        signal,
        stdout: stdoutChunks.join(""),
        stderr: stderrChunks.join(""),
        error
      });
    };
    child2.on("error", (err) => {
      error = err;
      if (child2.pid === void 0) finish(null, null);
    });
    child2.on("close", (code2, sig) => finish(code2, sig));
  });
}
function findPackageRoot(leanFile) {
  const start = path.dirname(path.resolve(leanFile));
  let cur = start;
  let toolchainFile;
  for (; ; ) {
    const tc = path.join(cur, "lean-toolchain");
    if (!toolchainFile && fs.existsSync(tc)) toolchainFile = tc;
    if (fs.existsSync(path.join(cur, "lakefile.lean")) || fs.existsSync(path.join(cur, "lakefile.toml"))) {
      return { dir: cur, hasLakefile: true, toolchainFile };
    }
    const parent = path.dirname(cur);
    if (parent === cur) return { dir: start, hasLakefile: false, toolchainFile };
    cur = parent;
  }
}
function binName(name) {
  return process.platform === "win32" ? `${name}.exe` : name;
}
function withBinDir(binDir, baseEnv) {
  const sep = process.platform === "win32" ? ";" : ":";
  const prev = baseEnv.PATH ?? "";
  return { ...baseEnv, PATH: prev ? `${binDir}${sep}${prev}` : binDir };
}
function parseLeanVersionOutput(text) {
  const m = text.match(/version\s+(\d+\.\d+\.\d+(?:-[A-Za-z0-9._-]+)?)/);
  return m ? `v${m[1]}` : void 0;
}
async function verifyLeanVersion(input) {
  const probe = await runChild({
    file: input.lean,
    args: ["--version"],
    cwd: input.cwd,
    env: input.env,
    signal: input.signal
  });
  if (probe.status !== 0 || probe.error) {
    throw new Error(
      `${input.source} failed \`lean --version\`: ${probe.stderr.trim() || probe.error?.message || `exit ${probe.status}`}`
    );
  }
  const found = parseLeanVersionOutput(probe.stdout);
  if (found !== input.wanted) {
    throw new Error(
      `${input.source} is Lean ${found ?? "unknown"}, but statechart requires ${input.wanted}.`
    );
  }
}
async function resolveToolchain(input) {
  const wanted = input.pinnedVersion ? assertSupportedLean(input.pinnedVersion) : SUPPORTED_LEAN;
  const sysroot = process.env.LEAN_SYSROOT;
  if (sysroot) {
    const binDir = path.join(sysroot, "bin");
    const lean = path.join(binDir, binName("lean"));
    const lake = path.join(binDir, binName("lake"));
    if (!fs.existsSync(lean) || !fs.existsSync(lake)) {
      throw new Error(`LEAN_SYSROOT=${sysroot} is missing bin/lean or bin/lake.`);
    }
    const env = withBinDir(binDir, process.env);
    await verifyLeanVersion({
      lean,
      env,
      cwd: input.pkgDir,
      wanted,
      source: `LEAN_SYSROOT=${sysroot}`,
      signal: input.signal
    });
    return { lean, lake, env };
  }
  throw new Error(
    `Cannot find Lean ${wanted}: set LEAN_SYSROOT to an existing toolchain with bin/lean and bin/lake. PATH shims and mise are not invoked because they can download tools. No tools were installed. Obtain user approval before downloading or installing Lean.`
  );
}
function bareSetup(filePath) {
  const stem = path.basename(filePath, path.extname(filePath));
  return JSON.stringify({
    name: stem,
    isModule: false,
    importArts: {},
    dynlibs: [],
    plugins: [],
    options: {}
  });
}
async function extractFactsBatch(input) {
  if (input.theorems.length === 0) return [];
  const absFile = path.resolve(input.file);
  if (!fs.existsSync(absFile)) throw new Error(`Cannot find Lean file ${input.file}.`);
  const pkg = findPackageRoot(absFile);
  const pinnedVersion = pkg.toolchainFile ? parseLeanToolchain(fs.readFileSync(pkg.toolchainFile, "utf8")) : void 0;
  if (pinnedVersion) assertSupportedLean(pinnedVersion);
  const toolchain = await resolveToolchain({
    pkgDir: pkg.dir,
    pinnedVersion,
    signal: input.signal
  });
  let setupJson;
  if (pkg.hasLakefile) {
    const rel = path.relative(pkg.dir, absFile);
    const setupRes = await runChild({
      file: toolchain.lake,
      args: ["setup-file", rel],
      cwd: pkg.dir,
      env: toolchain.env,
      signal: input.signal
    });
    if (setupRes.status !== 0) {
      const detail = setupRes.stderr.trim() || setupRes.stdout.trim() || setupRes.error?.message;
      throw new Error(`lake setup-file failed for ${rel} (exit ${setupRes.status}):
${detail}`);
    }
    setupJson = setupRes.stdout.trim();
  } else {
    setupJson = bareSetup(absFile);
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "statechart-lean-"));
  try {
    const setupPath = path.join(tmpDir, "setup.json");
    const outPath = path.join(tmpDir, "facts.ndjson");
    fs.writeFileSync(setupPath, setupJson, "utf8");
    const extractor = path.join(
      import.meta.dirname,
      import.meta.url.endsWith(".mjs") ? "lean/Extract.lean" : "Extract.lean"
    );
    const relFile = path.relative(pkg.dir, absFile) || path.basename(absFile);
    const res = await runChild({
      file: toolchain.lean,
      args: ["--run", extractor, setupPath, outPath, relFile, ...input.theorems],
      cwd: pkg.dir,
      env: toolchain.env,
      signal: input.signal
    });
    if (res.status !== 0) {
      const detail = res.stderr.trim() || res.stdout.trim() || res.error?.message;
      throw new Error(detail || `Extract.lean failed with exit ${res.status}.`);
    }
    const rawOut = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : "";
    const lines = rawOut.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
    if (lines.length !== input.theorems.length) {
      throw new Error(
        `Extract.lean returned ${lines.length} results for ${input.theorems.length} theorems in ${relFile}.`
      );
    }
    return lines.map(parseFacts);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
async function extractFacts(input) {
  const replay = process.env.STATECHART_LEAN_REPLAY;
  if (replay) {
    const replayFile = fs.existsSync(replay) && fs.statSync(replay).isDirectory() ? path.join(replay, "facts.json") : replay;
    const facts2 = parseFacts(fs.readFileSync(replayFile, "utf8"));
    const targetMatches = facts2.target === input.theorem || facts2.target.endsWith(`.${input.theorem}`) || shortName(facts2.target) === shortName(input.theorem);
    const fileMatches = path.basename(facts2.file) === path.basename(input.file);
    if (!targetMatches || !fileMatches) {
      throw new Error(
        `STATECHART_LEAN_REPLAY facts (${facts2.file} ${facts2.target}) do not match requested ${path.basename(input.file)} ${input.theorem}.`
      );
    }
    return facts2;
  }
  const absFile = path.resolve(input.file);
  if (!fs.existsSync(absFile)) throw new Error(`Cannot find Lean file ${input.file}.`);
  const pkg = findPackageRoot(absFile);
  const pinnedVersion = pkg.toolchainFile ? parseLeanToolchain(fs.readFileSync(pkg.toolchainFile, "utf8")) : void 0;
  if (pinnedVersion) assertSupportedLean(pinnedVersion);
  const customCmd = process.env.STATECHART_LEAN_EXTRACT_CMD;
  if (customCmd) {
    const res = await runChild({
      file: process.execPath,
      args: [customCmd, absFile, input.theorem],
      cwd: pkg.dir,
      env: process.env,
      signal: input.signal
    });
    if (res.status !== 0) {
      throw new Error(res.stderr.trim() || `Extractor exited ${res.status}.`);
    }
    return parseFacts(res.stdout);
  }
  const [facts] = await extractFactsBatch({
    file: absFile,
    theorems: [input.theorem],
    signal: input.signal
  });
  return facts;
}

// skills/statechart/scripts/backends/mermaid.ts
var BLANK = new RegExp("\\p{White_Space}", "u");
var SAFE = /^[\p{L}\p{N} !'()+,\-./=?[\]"_|@{}:\\^%<>]$/u;
var HAZARD = /:(?=:|$|\S*#)|\\(?=n)|%(?=%)|<(?=[\p{L}/!?])|_(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])_/giu;
var DIRECTION2 = /(direction)\s+(?=LR|RL|TB|BT)/gi;
var DOUBLE_BRACKET = /\[(?=\[)/g;
var C42 = /C4(?=Container|Component|Dynamic|Deployment)/g;
var UNDRAWN = /[\0\x80-\x9f]/;
var REWRITTEN = ["\uFB02\xB0", "\xB6\xDF"];
var MARKER = /(?<=marker-end=)"/g;
var firstOf = /* @__PURE__ */ new Map();
for (const pair of REWRITTEN) {
  const [first, second] = [...pair].map((c) => c.codePointAt(0) ?? 0);
  firstOf.set(second, first);
}
var KEPT = 0;
var BLANKED = 1;
var DROPPED = 2;
var CODED = 3;
var JOINS = 4;
var kindOf = (n) => {
  const c = String.fromCodePoint(n);
  const kind = c === " " ? KEPT : BLANK.test(c) ? BLANKED : UNDRAWN.test(c) ? DROPPED : SAFE.test(c) ? KEPT : CODED;
  return firstOf.has(n) ? kind | JOINS : kind;
};
var ASCII = Uint8Array.from({ length: 128 }, (_, n) => kindOf(n));
var wide = /* @__PURE__ */ new Map();
var kindAt = (n) => {
  if (n < 128) return ASCII[n];
  let kind = wide.get(n);
  if (kind === void 0) wide.set(n, kind = kindOf(n));
  return kind;
};
var encode = (s, ref) => {
  let out = "";
  let run = 0;
  let last = -1;
  for (let i = 0; i < s.length; ) {
    let n = s.charCodeAt(i);
    let width = 1;
    if (n >= 55296 && n <= 57343) {
      const low = s.charCodeAt(i + 1);
      if (n <= 56319 && low >= 56320 && low <= 57343) {
        n = 65536 + (n - 55296 << 10) + (low - 56320);
        width = 2;
      } else n = 65533;
    }
    let kind = kindAt(n);
    if (kind === DROPPED) {
      out += s.slice(run, i);
      run = i + width;
    } else {
      const joined3 = kind >= JOINS && firstOf.get(n) === last;
      kind &= ~JOINS;
      if (joined3 || kind !== KEPT) {
        out += s.slice(run, i);
        if (joined3) out += ref(8288);
        if (kind === KEPT) run = i;
        else {
          out += kind === BLANKED ? " " : ref(n);
          run = i + width;
        }
      }
      last = n;
    }
    i += width;
  }
  return out + s.slice(run);
};
var code = (s, ref) => encode(s, ref).replace(MARKER, `${ref(8288)}"`).replace(HAZARD, (c) => ref(c.charCodeAt(0)));
var esc = (s, quoted = false) => {
  const plain = code(s, (n) => `#${n};`);
  const out = quoted ? plain.replaceAll('"', "#34;") : plain;
  if (!out.trim()) return "#32;";
  const turned = out.replace(DIRECTION2, "$1#32;");
  const opened = turned.includes("[[") ? turned.replace(DOUBLE_BRACKET, "#91;") : turned;
  return opened.includes("C4") ? opened.replace(C42, "C#52;") : opened;
};
var or = (names2) => [...names2].sort(byText).join(" or ");
var within = (parent, path4) => path4.length >= parent.length && parent.every((p, i) => path4[i] === p);
var wayIn = (e) => tupleKey([e.start, e.from]);
function drawnEdges(r) {
  let out = [];
  for (const s of r.states)
    if (s.start) out.push({ from: [], start: true, to: s.path, label: void 0 });
  for (const s of r.steps)
    out.push({
      from: s.from,
      start: false,
      to: s.to,
      label: s.label + (s.when ? ` [${s.when}]` : "")
    });
  const parents = /* @__PURE__ */ new Map();
  for (const s of r.states)
    for (let i = 1; i < s.path.length; i++) {
      const prefix = s.path.slice(0, i);
      parents.set(tupleKey(prefix), prefix);
    }
  for (const parent of [...parents.values()].sort((a, b) => a.length - b.length)) {
    const into = out.filter(
      (e) => e.to.length > parent.length && within(parent, e.to) && !within(parent, e.from)
    );
    if (!into.length || into.some((e) => wayIn(e) !== wayIn(into[0]))) continue;
    const one = into.length === 1;
    const at = out.indexOf(into[0]);
    out = out.filter((e) => !into.includes(e));
    out.splice(
      at,
      0,
      { ...into[0], to: parent, label: one ? into[0].label : void 0 },
      ...into.map((e) => ({
        from: parent,
        start: true,
        to: e.to,
        label: one ? void 0 : e.label
      }))
    );
  }
  return out;
}
var MARK_STYLES = {
  breaks: "fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834",
  mayBreak: "fill:#fff3e6,stroke:#e8730c,stroke-width:2.5px,color:#b85a06"
};
function mermaidLines(chart) {
  let next = 0;
  const marks = [];
  const used = /* @__PURE__ */ new Set();
  const rules = { breaks: /* @__PURE__ */ new Set(), mayBreak: /* @__PURE__ */ new Set() };
  const region = (r) => {
    const out = [];
    const topIds = /* @__PURE__ */ new Map();
    const nestedIds = /* @__PURE__ */ new Map();
    const id = (path4) => {
      const top = path4.length === 1;
      const named = top ? topIds : nestedIds;
      const k = top ? path4[0] : tupleKey(path4);
      let s = named.get(k);
      if (s === void 0) named.set(k, s = `s${next++}`);
      return s;
    };
    const known = /* @__PURE__ */ new Map();
    const idOf = (path4) => {
      let s = known.get(path4);
      if (s === void 0) known.set(path4, s = id(path4));
      return s;
    };
    const drawn = drawnEdges(r);
    const line = (e, indent) => `${indent}${e.start ? "[*]" : idOf(e.from)} --> ${idOf(e.to)}${e.label === void 0 ? "" : `: ${esc(e.label)}`}`;
    const tree = (prefix, indent, below) => {
      const heads = /* @__PURE__ */ new Map();
      for (const s of below) append(heads, s.path[prefix.length], s);
      for (const [head, under] of heads) {
        const path4 = [...prefix, head];
        let leaf;
        const inner = [];
        for (const s of under)
          if (s.path.length > path4.length) inner.push(s);
          else leaf = s;
        if (inner.length) {
          out.push(`${indent}state "${esc(head, true)}" as ${id(path4)} {`);
          tree(path4, indent + "  ", inner);
          const key2 = tupleKey(path4);
          for (const e of drawn)
            if (e.start && tupleKey(e.from) === key2) out.push(line(e, `${indent}  `));
          out.push(`${indent}}`);
        } else if (leaf) {
          const sid = idOf(leaf.path);
          out.push(`${indent}${sid}: ${esc(head)}`);
          let mark2 = leaf.breaks.length && !leaf.works ? "mayBreak" : void 0;
          if (mark2) {
            for (const b of leaf.breaks) if (b.always) mark2 = "breaks";
          }
          if (mark2) for (const b of leaf.breaks) rules[mark2].add(b.rule.name);
          const trail = [leaf.lead && "bugPath", leaf.repeats && "repeats"];
          const color = leaf.group === void 0 ? void 0 : chart.colors[String(leaf.group)];
          for (const cls of [color, mark2, ...trail])
            if (cls) {
              used.add(cls);
              marks.push(`  class ${sid} ${cls}`);
            }
        }
      }
    };
    tree([], "  ", r.states);
    for (const e of drawn) if (!e.start || !e.from.length) out.push(line(e, "  "));
    return out;
  };
  let body;
  if (chart.regions.length > 1) {
    body = [`  state "At the same time" as all {`];
    for (const [i, r] of chart.regions.entries()) {
      if (i) body.push("    --");
      body.push(`    state "${esc(r.name, true)}" as r${i} {`);
      for (const line of region(r)) body.push(`    ${line}`);
      body.push("    }");
    }
    body.push("  }");
  } else body = region(chart.regions[0]);
  const legend = [];
  for (const entry of [
    ...Object.entries(chart.colors),
    [`Breaks ${or(rules.breaks)}`, "breaks"],
    [`Breaks ${or(rules.mayBreak)} in some cases`, "mayBreak"],
    [`Path to the ${or(chart.paths)} bug`, "bugPath"],
    [`Repeats forever, so ${or(chart.loops)} breaks`, "repeats"]
  ])
    if (used.has(entry[1])) legend.push(entry);
  const lines = [];
  const title = chart.title && code(chart.title, (n) => `\uFB02\xB0\xB0${n}\xB6\xDF`).replaceAll("<", "\uFB02\xB0\xB060\xB6\xDF");
  if (title) lines.push("---", `title: ${JSON.stringify(title)}`, "---");
  lines.push("stateDiagram-v2");
  if (chart.regions.length > 1) lines.push("  direction LR");
  if (legend.length) {
    lines.push(`  state "Legend" as legend {`);
    for (const [i, [text]] of legend.entries()) lines.push(`    lg${i}: ${esc(text)}`);
    lines.push("  }");
    for (const [i, [, cls]] of legend.entries()) lines.push(`  class lg${i} ${cls}`);
  }
  for (const line of body) lines.push(line);
  for (const [cls, style] of Object.entries(MARK_STYLES))
    if (used.has(cls)) lines.push(`  classDef ${cls} ${style}`);
  for (const line of marks) lines.push(line);
  return lines;
}

// skills/statechart/scripts/backends/plain-text.ts
var PREFIX = {
  [LEVEL.ERROR]: "Error: ",
  [LEVEL.TLCBUG]: "TLC Bug: ",
  [LEVEL.WARNING]: "Warning: ",
  [LEVEL.STATE]: "State "
};
var MINUTE = 6e4;
var HOUR = 36e5;
var DAY = 864e5;
var pad = (n) => String(n).padStart(2, "0");
function runtime(ms) {
  const t = new Date(ms > DAY ? ms - DAY : ms);
  const [hh, mm, ss] = [t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds()].map(pad);
  if (ms > DAY)
    return `${Math.floor((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / DAY) + 1}d ${hh}h`;
  if (ms > HOUR) return `${hh}h ${mm}min`;
  if (ms > MINUTE) return `${mm}min ${ss}s`;
  return `${ss}s`;
}
var firstLine = ({ code: code2, level }, line) => {
  if (code2 === EC.TLC_BACK_TO_STATE)
    return line.replace(/^(\d+): Back to state: /, "Back to state $1: ");
  if (code2 === EC.TLC_FINISHED)
    return line.replace(
      /^Finished in (\d+)ms/,
      (_, ms) => `Finished in ${runtime(Number(ms))}`
    );
  return (PREFIX[level] ?? "") + line;
};
var render = (m) => (m.beforeMarker ?? "") + firstLine(m, m.body.map((part) => typeof part === "string" ? part : render(part)).join("\n"));
function* printed(parts) {
  let warned = false;
  let progress;
  for (const part of parts) {
    if (progress?.body.length && (typeof part === "string" || part.code !== EC.TLC_STATS))
      yield render(progress);
    progress = void 0;
    if (typeof part === "string") {
      yield part;
      continue;
    }
    if (part.code === EC.TLC_SANY_START || part.code === EC.TLC_SANY_END) continue;
    if (part.code === EC.TLC_PROGRESS_STATS) progress = part;
    else if (part.body.length) yield render(part);
    if (part.level === LEVEL.WARNING && !warned) {
      yield "(Use the -nowarning option to disable this warning.)";
      warned = true;
    }
  }
  if (progress?.body.length) yield render(progress);
}
function* plainText(parts) {
  let chunk = "";
  for (const line of printed(parts)) {
    chunk += `${line}
`;
    if (chunk.length >= PART) {
      yield chunk;
      chunk = "";
    }
  }
  if (chunk) yield chunk;
}

// skills/statechart/scripts/backends/report.ts
var stepsOf = (story) => {
  const path4 = [];
  for (const { step: step2, state } of story) {
    const parts = [];
    for (const [name, names2] of Object.entries(state))
      parts.push((name ? `${name} ` : "") + names2.join(" / "));
    path4.push({ step: step2, state: parts.join(", ") });
  }
  return path4;
};
var forever = (loop, stutters) => {
  const quoted = /* @__PURE__ */ new Set();
  for (const p of loop) quoted.add(`"${p.state}"`);
  const runs = [...quoted];
  if (stutters) return `The run stops in ${runs[0]} forever.`;
  return runs.length === 1 ? `The run stays in ${runs[0]} forever.` : `The run loops through ${list(runs)} forever.`;
};
var fenced = (text) => ["```", text, "```"].join("\n");
function report({
  spec,
  graph,
  paths,
  rules,
  properties,
  stop,
  drawing,
  states
}, found, chart, stories) {
  let size = 0;
  let arrows = 0;
  for (const r of chart?.regions ?? []) {
    size += r.states.length;
    arrows += r.steps.length;
  }
  let past = 0;
  let pastSteps = 0;
  let excluded = 0;
  for (const s of graph.states.values()) {
    if (s.excluded) excluded++;
    else if (s.past) past++;
  }
  for (const t of graph.steps) if (must(graph.states, t.to).past) pastSteps++;
  const includes = (n) => chart ? `, and the chart includes ${n === 1 ? "it" : "them"}` : "";
  const out = [
    `# ${spec.module}`,
    "",
    paths ? `TLC reached ${states.complete && !states.cut && states.distinct > CHART_STATES ? `${states.distinct.toLocaleString("en-US")} states, more than` : "more states than"} the chart budget of ${CHART_STATES}, so ${chart ? `the chart draws only the bug paths: ${size} states and ${arrows} arrows` : "the command wrote no chart.mmd"}.` : `TLC reached ${graph.states.size - past - excluded} states and ${graph.steps.length - pastSteps} steps. The chart draws ${size} states and ${arrows} arrows.`
  ];
  if (drawing)
    out.push(
      `TLC stopped the drawing run with exit ${drawing.status}, so the chart draws only the states that it reached before it stopped.`
    );
  if (!paths && !drawing && graph.states.size === past + excluded)
    out.push(
      states.initial ? "Every initial state is outside the constraints, so TLC explores none of them." : "TLC found no state that satisfies Init, so no state can break a rule."
    );
  if (past)
    out.push(
      `${past === 1 ? "1 state outside the constraints ends" : `${past} states outside the constraints each end`} a rule's path${includes(past)}. TLC checks the rules in a state outside the constraints, but it does not explore past it.`
    );
  if (excluded)
    out.push(
      `${excluded === 1 ? "1 step that the constraints exclude ends" : `${excluded} steps that the constraints exclude each end`} a rule's path${includes(excluded)}. TLC checks the rules after such a step, but it does not take the step.`
    );
  if (chart?.inside)
    out.push(`The chart does not draw ${chart.inside} steps that stay in one chart state.`);
  if (chart?.quiet)
    out.push(`The view hides ${chart.quiet} steps, so the chart does not draw them.`);
  for (const { rule, outcome } of rules)
    if (!paths && rule.kind === "deadlock" && outcome === "broken" && (drawing || hasSection(spec, "CONSTRAINT", "ACTION_CONSTRAINT")))
      out.push(
        drawing ? "The chart marks only the deadlock that TLC reports, because the drawing run stopped before it reached every state." : "The chart marks only the deadlock that TLC reports. Under a CONSTRAINT or an ACTION_CONSTRAINT, a state with no step in the chart can still have steps that the constraints leave out, and TLC does not count it as a deadlock."
      );
  if (chart?.lie) out.push(`${chart.lie} So the chart draws parent states in place of regions.`);
  out.push(...chart?.notes ?? []);
  const merged = [];
  for (const k of ["VIEW", "SYMMETRY"]) if (hasSection(spec, k)) merged.push(k);
  if (chart && merged.length)
    out.push(
      `With ${list(merged)}, TLC keeps one representative for each group of states that it counts as the same. An arrow can lead to the representative rather than to the state that the step reaches.`
    );
  for (const bug of found) {
    const steps = `${bug.path.length} step${bug.path.length === 1 ? "" : "s"}`;
    out.push("", `## ${bug.rule.name} breaks`);
    out.push(
      bug.rule.kind === "property" ? `TLC's counterexample is in tlc-${bug.rule.name}.out. It has ${steps}:` : `The shortest path has ${steps}:`
    );
    const path4 = stepsOf(must(stories, bug));
    for (const [i, p] of path4.entries()) out.push(`${i}. ${p.step ? `${p.step}: ` : ""}${p.state}`);
    if (bug.loop !== void 0) out.push(forever(path4.slice(bug.loop), bug.stutters));
  }
  const drawn = /* @__PURE__ */ new Set();
  for (const b of found) drawn.add(ruleKey(b.rule));
  const holds2 = [];
  const unchecked = [];
  for (const { rule, outcome, messages } of [...rules, ...properties]) {
    if (outcome === "holds") holds2.push(rule.name);
    else if (outcome === "not checked") unchecked.push(rule.name);
    else if (messages && !drawn.has(ruleKey(rule)))
      out.push(
        "",
        `## ${rule.name} breaks`,
        `TLC found a counterexample. It is in tlc-${rule.name}.out.`
      );
  }
  if (holds2.length) out.push("", "## Rules that hold", holds2.join(", "));
  if (unchecked.length) out.push("", "## Rules not checked", unchecked.join(", "));
  if (unchecked.length && states.cut)
    out.push(
      `After the first break, each TLC run stops at ${RERUN_STATES.toLocaleString("en-US")} distinct states. A run reached that bound before it checked ${unchecked.length === 1 ? "this rule" : "these rules"} in every state.`
    );
  if (stop)
    out.push(
      ...unchecked.length ? [
        `TLC stopped with exit ${stop.status} before it checked ${unchecked.length === 1 ? "this rule" : "these rules"}:`
      ] : ["", "## TLC stopped", `TLC stopped with exit ${stop.status}:`],
      fenced(stop.message)
    );
  for (const p of properties)
    if (p.outcome === "holds" && p.initialOnly)
      out.push(
        `TLC checked ${p.rule.name} only in the initial states, because it has no [], <>, or ~>. List it as an INVARIANT to check every state.`
      );
  return out.join("\n");
}

// skills/statechart/scripts/passes/label.ts
var isLabel = (l) => typeof l === "string" && l !== "" && !/\bundefined\b|\bNaN\b|\[object Object\]/.test(l);
var shapeOf = (shape, vars) => {
  function fail2() {
    throw new Error(
      `The view's state() returned ${JSON.stringify(shape) ?? "undefined"} for the state ${stateText(vars)}. Return a string, an array of strings, or an object of those.`
    );
  }
  const path4 = (p) => {
    const labels = [];
    for (const l of [p].flat()) {
      if (!isLabel(l)) fail2();
      labels.push(l);
    }
    if (!labels.length) fail2();
    return labels;
  };
  const regions = isRecord(shape) ? Object.entries(shape) : [["", shape]];
  const pairs = [];
  for (const [k, v] of regions) pairs.push([k, path4(v)]);
  return pairs.length ? Object.fromEntries(pairs) : fail2();
};
var stepOf = (view) => (action, from, to) => {
  const label = (view.step ?? ((a) => a))(action, from, to);
  if (label === null || isLabel(label)) return label;
  throw new Error(
    `The view's step() returned ${JSON.stringify(label) ?? "undefined"} for the step ${action}.`
  );
};
function unlabeled(action, before, after, bug) {
  const changed = [];
  for (const k of Object.keys(after)) if (key(before[k]) !== key(after[k])) changed.push(k);
  throw new Error(
    `The view's step() returned null for the step ${action} that changes ${changed.join(", ") || "nothing"}. It is on the path to the ${bug.rule.name} bug${bug.loop === void 0 ? "" : " or leaves its loop"}, so label it.`
  );
}
function ask(graph, { states: tla, nameOf, from, to }, view) {
  const n = nameOf.length;
  const m = from.length;
  const state = view.state;
  const shapes = Array.from({ length: n });
  for (let i = 0; i < n; i++)
    shapes[i] = shapeOf(state ? state(tla[i].vars) : nameOf[i], tla[i].vars);
  const names2 = Object.keys(shapes[0] ?? { "": [] });
  const regionsKey = tupleKey(names2);
  for (let i = 0; i < n; i++)
    if (tupleKey(Object.keys(shapes[i])) !== regionsKey)
      throw new Error(
        `The view's state() returned the regions ${names2.join(", ")} for one state and ${Object.keys(shapes[i]).join(", ")} for the state ${stateText(tla[i].vars)}. Return the same regions for every state.`
      );
  const step2 = stepOf(view);
  const labels = Array.from({ length: m });
  for (let j = 0; j < m; j++)
    labels[j] = step2(graph.steps[j].action, tla[from[j]].vars, tla[to[j]].vars);
  const groups = Array.from({ length: n });
  const asked = new Uint8Array(n);
  const group = (i) => {
    if (view.group && !asked[i]) {
      groups[i] = view.group(tla[i].vars);
      asked[i] = 1;
    }
    return groups[i];
  };
  return { names: names2, shapes, labels, group };
}
function asParents({ states: tla }, { names: names2, shapes, labels, group }) {
  const parents = Array.from({ length: shapes.length });
  for (let i = 0; i < shapes.length; i++) {
    const path4 = [];
    for (const n of names2) for (const p of shapes[i][n]) path4.push(`${n} ${p}`);
    parents[i] = shapeOf(path4, tla[i].vars);
  }
  return { names: [""], shapes: parents, labels, group };
}
function labelGraph(graph, { index, from, to, action }, answers, rank, found) {
  const { names: names2, shapes, labels: stepLabels } = answers;
  const n = shapes.length;
  const m = stepLabels.length;
  const onPath = /* @__PURE__ */ new Set();
  for (const b of found) for (const p of b.path) onPath.add(p.step);
  const pathStepIndex = /* @__PURE__ */ new Map();
  if (onPath.size) {
    for (let j = 0; j < m; j++)
      if (onPath.has(graph.steps[j])) pathStepIndex.set(graph.steps[j], j);
  }
  const R = names2.length;
  const keys2 = [];
  const kinds = [];
  const sizes = [];
  for (const name of names2) {
    const key2 = Array.from({ length: n });
    const kind = new Int32Array(n);
    const tops = /* @__PURE__ */ new Map();
    const nested = /* @__PURE__ */ new Map();
    const keyOf = [];
    for (let i = 0; i < n; i++) {
      const path4 = shapes[i][name];
      const top = path4.length === 1;
      const seen = top ? tops : nested;
      const k = top ? path4[0] : tupleKey(path4);
      let c = seen.get(k);
      if (c === void 0) {
        seen.set(k, c = keyOf.length);
        keyOf.push(top ? tupleKey(path4) : k);
      }
      key2[i] = keyOf[c];
      kind[i] = c;
    }
    keys2.push(key2);
    kinds.push(kind);
    sizes.push(keyOf.length);
  }
  for (const b of found) {
    let t;
    for (const p of b.path)
      if (stepLabels[must(pathStepIndex, p.step)] === null) {
        t = p.step;
        break;
      }
    if (!t) {
      const inLoop = loopOf(b, index);
      if (inLoop.size) {
        for (let j = 0; j < m; j++)
          if (inLoop.has(from[j]) && !inLoop.has(to[j]) && stepLabels[j] === null) {
            t = graph.steps[j];
            break;
          }
      }
    }
    if (t) unlabeled(t.action, must(graph.states, t.from).vars, must(graph.states, t.to).vars, b);
  }
  const drawn = [];
  const drawnLabels = Array.from({ length: m });
  for (let j = 0; j < m; j++) {
    const label = stepLabels[j];
    if (label === null) continue;
    drawn.push(j);
    drawnLabels[j] = label;
  }
  const fromRank = new Int32Array(m);
  const toRank = new Int32Array(m);
  for (let j = 0; j < m; j++) {
    fromRank[j] = rank[from[j]];
    toRank[j] = rank[to[j]];
  }
  const sorted = sortBy(Int32Array.from(drawn), [fromRank, toRank, action]);
  const pathSteps = new Uint8Array(m);
  for (const j of pathStepIndex.values()) pathSteps[j] = 1;
  const byLabel = /* @__PURE__ */ new Map();
  if (R > 1)
    for (const j of sorted) {
      let entry = byLabel.get(drawnLabels[j]);
      if (!entry)
        byLabel.set(drawnLabels[j], entry = { changed: new Uint8Array(R), sets: /* @__PURE__ */ new Set() });
      const changed = [];
      for (let r = 0; r < R; r++)
        if (kinds[r][from[j]] !== kinds[r][to[j]]) {
          changed.push(names2[r]);
          entry.changed[r] = 1;
        }
      if (changed.length > 1) entry.sets.add(list(changed));
    }
  const together = /* @__PURE__ */ new Set();
  for (const [text, { sets }] of byLabel) if (sets.size) together.add(text);
  const notes = [];
  for (const [text, entry] of byLabel) {
    const changed = [];
    for (let r = 0; r < R; r++) if (entry.changed[r]) changed.push(names2[r]);
    if (changed.length < 2) continue;
    if (!together.has(text)) {
      notes.push(`The step ${text} changes only one of ${list(changed)} at a time.`);
      continue;
    }
    const sets = [...entry.sets];
    notes.push(
      `The step ${text} changes ${sets.length > 1 ? `${sets.join(", or ")},` : sets[0]} at the same time.`
    );
  }
  return {
    ...answers,
    drawnLabels,
    keys: keys2,
    kinds,
    sizes,
    sorted,
    pathStepIndex,
    pathSteps,
    together,
    notes
  };
}
function tell(states, found, shapeAt, labelAt) {
  const vars = (id) => must(states, id).vars;
  const stories = /* @__PURE__ */ new Map();
  for (const bug of found) {
    const story = [{ state: shapeAt(bug.start) }];
    let from = bug.start;
    for (const [k, p] of bug.path.entries()) {
      const step2 = labelAt(bug, k, from);
      if (step2 === null) unlabeled(p.action, vars(from), vars(p.state), bug);
      story.push({ step: step2, state: shapeAt(p.state) });
      from = p.state;
    }
    stories.set(bug, story);
  }
  return stories;
}
var storiesOf = (graph, found, { index }, { shapes, drawnLabels, pathStepIndex }) => tell(
  graph.states,
  found,
  (id) => shapes[must(index, id)],
  (bug, k) => drawnLabels[must(pathStepIndex, bug.path[k].step)]
);

// skills/statechart/scripts/passes/lift.ts
function liftToParents(states, steps) {
  const depths = /* @__PURE__ */ new Map();
  const leaves = /* @__PURE__ */ new Map();
  for (const s of states.values())
    for (let i = 1; i < s.path.length; i++) {
      const prefix = tupleKey(s.path.slice(0, i));
      depths.set(prefix, i);
      leaves.set(prefix, (leaves.get(prefix) ?? 0) + 1);
    }
  if (!depths.size) return steps;
  const leaving = /* @__PURE__ */ new Map();
  for (const s of steps) {
    let same = 0;
    while (same < s.from.length && s.from[same] === s.to[same]) same++;
    for (let i = 1; i < s.from.length; i++) {
      if (i <= same && i < s.to.length) continue;
      const prefix = tupleKey(s.from.slice(0, i));
      if (depths.has(prefix)) append(leaving, prefix, s);
    }
  }
  const removed = /* @__PURE__ */ new Set();
  const lifted = [];
  for (const [prefix] of [...depths].sort((a, b) => a[1] - b[1])) {
    const groups = /* @__PURE__ */ new Map();
    for (const s of leaving.get(prefix) ?? [])
      if (!removed.has(s)) append(groups, tupleKey([s.label, s.when, s.to]), s);
    const under = must(leaves, prefix);
    for (const group of groups.values()) {
      if (under < 2 || group.length < under) continue;
      for (const s of group) removed.add(s);
      lifted.push({ ...group[0], from: unkey(prefix) });
    }
  }
  const kept = [];
  for (const s of steps) if (!removed.has(s)) kept.push(s);
  for (const s of lifted) kept.push(s);
  return kept;
}
function lift(chart) {
  const regions = [];
  for (const r of chart.regions) {
    const known = /* @__PURE__ */ new Map();
    for (const s of r.states) known.set(s.path, known.size);
    let numbers;
    const pathIndex = (path4) => {
      let i = known.get(path4);
      if (i !== void 0) return i;
      if (!numbers) {
        numbers = /* @__PURE__ */ new Map();
        for (const s of r.states) numbers.set(tupleKey(s.path), numbers.size);
      }
      const k = tupleKey(path4);
      i = numbers.get(k);
      if (i === void 0) numbers.set(k, i = numbers.size);
      known.set(path4, i);
      return i;
    };
    const merged = /* @__PURE__ */ new Map();
    for (const s of liftToParents(r.states, r.steps)) {
      const f = pathIndex(s.from);
      const t = pathIndex(s.to);
      const k = s.when === void 0 && f < 2 ** 26 && t < 2 ** 26 ? f * 2 ** 26 + t : `${f},${t}:${s.when}`;
      const prior = merged.get(k);
      if (prior) prior.label += ` or ${s.label}`;
      else merged.set(k, { ...s });
    }
    regions.push({ ...r, steps: [...merged.values()] });
  }
  return { ...chart, regions };
}

// skills/statechart/scripts/passes/loop-check.ts
function loopCheck({ regions, loops }, { names: names2, keys: keys2, drawnLabels, sorted }, { index, from, to }, found) {
  const R = names2.length;
  const combo = (i) => {
    const parts = [];
    for (let r = 0; r < R; r++) parts.push(keys2[r][i]);
    return tupleKey(parts);
  };
  const stepsFrom = /* @__PURE__ */ new Map();
  const arrowsFrom = [];
  if (loops.length) {
    for (const j of sorted) append(stepsFrom, from[j], j);
    for (const { arrows } of regions) {
      const out = /* @__PURE__ */ new Map();
      for (const a of arrows) append(out, a.from, a);
      arrowsFrom.push(out);
    }
  }
  for (const b of found) {
    if (b.loop === void 0) continue;
    const inLoop = /* @__PURE__ */ new Set();
    const twinsOf = /* @__PURE__ */ new Map();
    for (const i of loopOf(b, index)) {
      inLoop.add(combo(i));
      append(twinsOf, combo(i), i);
    }
    for (const i of loopOf(b, index)) {
      const twins = must(twinsOf, combo(i));
      for (const [r, name] of names2.entries()) {
        const takes = (a) => {
          for (const s of twins)
            for (const j of stepsFrom.get(s) ?? [])
              if (drawnLabels[j] === a.label && keys2[r][to[j]] === a.to) return true;
          return false;
        };
        const rest2 = [];
        for (let o = 0; o < R; o++) if (o !== r) rest2.push(keys2[o][i]);
        for (const a of arrowsFrom[r].get(keys2[r][i]) ?? []) {
          if (!holds(a.condition, rest2)) continue;
          const next = [];
          for (let o = 0; o < R; o++) next.push(o === r ? a.to : keys2[o][i]);
          if (!inLoop.has(tupleKey(next)) && !takes(a))
            throw new Error(
              `The chart draws the step ${a.label} out of ${name ? `${name} ` : ""}${unkey(a.from).join(" / ")}, but the ${b.rule.name} loop cannot take it there. Show in a label what stops it.`
            );
        }
      }
    }
  }
}

// skills/statechart/scripts/passes/reach.ts
function walk(graph) {
  const ids = [];
  const states = [];
  const nameOf = [];
  const starts = [];
  const unique = /* @__PURE__ */ new Set();
  for (const [id, s] of graph.states) {
    const name = defaultState(s.vars);
    if (s.start) starts.push(ids.length);
    ids.push(id);
    states.push(s);
    nameOf.push(name);
    unique.add(name);
  }
  const names2 = Array.from(unique).sort(byText);
  const rankOf = /* @__PURE__ */ new Map();
  for (let i = 0; i < names2.length; i++) rankOf.set(names2[i], i);
  const n = ids.length;
  const index = /* @__PURE__ */ new Map();
  const nameRank = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    index.set(ids[i], i);
    nameRank[i] = must(rankOf, nameOf[i]);
  }
  const m = graph.steps.length;
  const from = new Int32Array(m);
  const to = new Int32Array(m);
  const action = new Int32Array(m);
  const actions = /* @__PURE__ */ new Map();
  for (let j = 0; j < m; j++) {
    const t = graph.steps[j];
    from[j] = must(index, t.from);
    to[j] = must(index, t.to);
    let a = actions.get(t.action);
    if (a === void 0) actions.set(t.action, a = actions.size);
    action[j] = a;
  }
  const actionRank = new Int32Array(actions.size);
  for (const [i, a] of [...actions.keys()].sort(byText).entries()) actionRank[must(actions, a)] = i;
  const toName = new Int32Array(m);
  for (let j = 0; j < m; j++) {
    action[j] = actionRank[action[j]];
    toName[j] = nameRank[to[j]];
  }
  const first = new Int32Array(n + 1);
  for (let j = 0; j < m; j++) first[from[j] + 1]++;
  for (let i = 0; i < n; i++) first[i + 1] += first[i];
  const fill = first.slice(0, n);
  const next = new Int32Array(m);
  for (const j of sortBy(count(m), [action, toName])) next[fill[from[j]]++] = j;
  starts.sort((a, b) => nameRank[a] - nameRank[b]);
  const depth = new Int32Array(n).fill(-1);
  const via = new Int32Array(n).fill(-1);
  const reached = new Int32Array(n);
  let size = 0;
  for (const s of starts) {
    depth[s] = 0;
    reached[size++] = s;
  }
  for (let q = 0; q < size; q++) {
    const s = reached[q];
    for (let e = first[s]; e < first[s + 1]; e++) {
      const t = to[next[e]];
      if (depth[t] >= 0) continue;
      depth[t] = depth[s] + 1;
      via[t] = next[e];
      reached[size++] = t;
    }
  }
  return {
    ids,
    states,
    index,
    nameOf,
    nameRank,
    from,
    to,
    action,
    depth,
    via,
    reached: reached.subarray(0, size),
    starts
  };
}
function drawOrder({ depth, nameRank }) {
  const n = depth.length;
  let deepest = 0;
  for (let i = 0; i < n; i++) if (depth[i] > deepest) deepest = depth[i];
  const level = new Int32Array(n);
  for (let i = 0; i < n; i++) level[i] = depth[i] < 0 ? deepest + 1 : depth[i];
  const order = sortBy(count(n), [level, nameRank]);
  const rank = new Int32Array(n);
  for (let p = 0; p < n; p++) rank[order[p]] = p;
  return { order, rank };
}
function bugs(graph, { ids, from, via, reached } = walk(graph)) {
  const ends = /* @__PURE__ */ new Map();
  for (const [id, s] of graph.states) for (const rule of s.ends ?? []) ends.set(ruleKey(rule), id);
  const first = /* @__PURE__ */ new Map();
  for (const i of reached) {
    const s = must(graph.states, ids[i]);
    for (const rule of s.past ? s.ends : s.breaks) {
      const k = ruleKey(rule);
      if (!first.has(k) && (ends.get(k) ?? ids[i]) === ids[i]) first.set(k, { rule, i });
    }
  }
  const found = [];
  for (const { rule, i } of first.values()) {
    const path4 = [];
    let start = i;
    for (let j; (j = via[start]) >= 0; start = from[j]) {
      const step2 = graph.steps[j];
      path4.unshift({ action: step2.action, state: step2.to, step: step2 });
    }
    found.push({ rule, start: ids[start], path: path4 });
  }
  return found;
}

// skills/statechart/scripts/passes/region-check.ts
function regionsLie(regions, { names: names2, keys: keys2, sorted, drawnLabels, together }, { from, to, starts }, order) {
  if (names2.length < 2) return void 0;
  const combo = (i) => {
    const c = [];
    for (let r = 0; r < names2.length; r++) c.push(keys2[r][i]);
    return c;
  };
  const words = (c) => {
    const parts = [];
    for (let i = 0; i < names2.length; i++) parts.push(`${names2[i]} ${unkey(c[i]).join(" / ")}`);
    return parts.join(", ");
  };
  const addMove = (moves, m) => moves.set(tupleKey([m.from, m.text, m.to]), m);
  let product = [[]];
  for (const r of regions) {
    const next = [];
    for (const c of product)
      for (const s of r.states) if (s.start) next.push([...c, tupleKey(s.path)]);
    product = next;
  }
  const realStarts = /* @__PURE__ */ new Set();
  for (const i of starts) realStarts.add(tupleKey(combo(i)));
  for (const c of product)
    if (!realStarts.has(tupleKey(c)))
      return `The regions chart starts at ${words(c)}, where the model never starts.`;
  for (const [i, r] of regions.entries())
    for (const a of r.arrows)
      if (a.condition.kind === "tuples")
        return `In ${names2[i]}, ${a.label} from ${unkey(a.from).join(" / ")} depends on the other regions in a way that one "and" or "or" condition cannot say.`;
  const real = /* @__PURE__ */ new Map();
  for (const j of sorted) {
    const before = combo(from[j]);
    const after = combo(to[j]);
    if (tupleKey(before) !== tupleKey(after))
      addMove(real, { from: before, text: drawnLabels[j], to: after });
  }
  const combos = /* @__PURE__ */ new Map();
  for (const i of order) {
    const c = combo(i);
    combos.set(tupleKey(c), c);
  }
  const drawn = /* @__PURE__ */ new Map();
  for (const c of combos.values()) {
    const enabled = /* @__PURE__ */ new Map();
    for (const [i, r] of regions.entries()) {
      const rest2 = [];
      for (let k = 0; k < c.length; k++) if (k !== i) rest2.push(c[k]);
      for (const a of r.arrows)
        if (a.from === c[i] && holds(a.condition, rest2)) append(enabled, a.label, { i, a });
    }
    for (const [text, list3] of enabled) {
      let groups = [];
      if (together.has(text)) {
        const byRegion = /* @__PURE__ */ new Map();
        for (const m of list3) append(byRegion, m.i, m);
        groups = [[]];
        for (const opts of byRegion.values()) {
          const next = [];
          for (const g of groups) for (const m of opts) next.push([...g, m]);
          groups = next;
        }
      } else for (const m of list3) groups.push([m]);
      for (const group of groups) {
        const to2 = [...c];
        for (const { i, a } of group) to2[i] = a.to;
        addMove(drawn, { from: c, text, to: to2 });
      }
    }
  }
  for (const [k, extra] of drawn)
    if (!real.has(k))
      return `The regions chart lets ${words(extra.from)} go to ${words(extra.to)} by ${extra.text}, which the model never does.`;
  for (const [k, missing] of real)
    if (!drawn.has(k))
      return `The model goes from ${words(missing.from)} to ${words(missing.to)} by ${missing.text}, which the regions chart cannot show.`;
  return void 0;
}

// skills/statechart/scripts/passes/regions.ts
var anyRest = { kind: "and", otherKeys: [] };
function drawRegions({ states: tla, index, from, to }, { names: names2, shapes, drawnLabels, group, keys: keys2, kinds, sizes, sorted, pathSteps, notes }, order, found, view) {
  const n = shapes.length;
  const m = drawnLabels.length;
  const R = names2.length;
  const lead = new Uint8Array(n);
  const looped = new Uint8Array(n);
  for (const b of found) {
    for (const i of seqOf(b, index).slice(0, b.loop)) lead[i] = 1;
    for (const i of loopOf(b, index)) looped[i] = 1;
  }
  const loop = (j) => R === 1 && pathSteps[j] === 1;
  const stays = (j) => {
    for (let r = 0; r < R; r++) if (kinds[r][from[j]] !== kinds[r][to[j]]) return false;
    return true;
  };
  let inside = 0;
  for (const j of sorted) if (stays(j) && !loop(j)) inside++;
  const comboOf = R === 1 ? (i) => kinds[0][i] : (i) => {
    let c = "";
    for (let r = 0; r < R; r++) c += (r ? "," : "") + kinds[r][i];
    return c;
  };
  const dirty = /* @__PURE__ */ new Map();
  for (const i of order)
    if (tla[i].breaks.length) {
      const c = comboOf(i);
      if (!dirty.has(c)) dirty.set(c, i);
    }
  const clean = new Uint8Array(n);
  if (dirty.size) for (let i = 0; i < n; i++) clean[i] = dirty.has(comboOf(i)) ? 0 : 1;
  else clean.fill(1);
  const regions = [];
  const objects = [];
  for (const [r, name] of names2.entries()) {
    const key2 = keys2[r];
    const kind = kinds[r];
    const states = /* @__PURE__ */ new Map();
    const objectOf = Array.from({ length: sizes[r] });
    const keyOf = Array.from({ length: sizes[r] });
    const position = new Int32Array(sizes[r]);
    for (const i of order) {
      const s = tla[i];
      let o = objectOf[kind[i]];
      if (!o) {
        o = {
          path: shapes[i][name],
          start: false,
          members: [],
          works: false,
          lead: false,
          repeats: false,
          breaks: [],
          group: void 0
        };
        objectOf[kind[i]] = o;
        keyOf[kind[i]] = key2[i];
        position[kind[i]] = states.size;
        states.set(key2[i], o);
      }
      o.start ||= s.start;
      o.works ||= clean[i] === 1;
      o.lead ||= lead[i] === 1;
      o.repeats ||= looped[i] === 1;
      o.members.push(i);
    }
    const parents = /* @__PURE__ */ new Set();
    for (const s of states.values())
      for (let i = 1; i < s.path.length; i++) parents.add(tupleKey(s.path.slice(0, i)));
    for (const s of states.values()) {
      if (parents.size && parents.has(tupleKey(s.path)))
        throw new Error(
          `The view's state() returned ${s.path.join(" / ")} both as a state and as a parent state${name ? ` in ${name}` : ""}. Give that state a child name of its own.`
        );
      const rules = /* @__PURE__ */ new Map();
      for (const i of s.members) for (const rule of tla[i].breaks) rules.set(ruleKey(rule), rule);
      s.breaks = [];
      for (const rule of [...rules.values()].sort(
        (a, b) => byText(a.name, b.name) || byText(a.kind, b.kind)
      )) {
        let always = true;
        for (const i of s.members) always &&= hasRule(tla[i].breaks, rule);
        s.breaks.push({ rule, always });
      }
      const groups = /* @__PURE__ */ new Set();
      for (const i of s.members) groups.add(group(i));
      s.group = groups.size === 1 ? [...groups][0] : void 0;
    }
    const others = [];
    for (let o = 0; o < R; o++) if (o !== r) others.push(o);
    const tuple = (i) => {
      const t = [];
      for (const o of others) t.push(keys2[o][i]);
      return t;
    };
    const two = others.length === 1;
    const words = (vs) => {
      const texts = [];
      for (const v of vs) texts.push(unkey(v).join(" / "));
      return texts.sort(byText).join(two ? " or " : ", ");
    };
    const is = (o, vs) => two ? `when ${words(vs)}` : `${names2[o]} is ${vs.size > 1 ? "one of " : ""}${words(vs)}`;
    const isNot = (o, vs) => two ? `unless ${words(vs)}` : `${names2[o]} is ${vs.length > 1 ? "none of" : "not"} ${words(vs)}`;
    const moves = [];
    const pairs = /* @__PURE__ */ new Map();
    const size = sizes[r];
    for (const j of sorted) {
      const f = kind[from[j]];
      const t = kind[to[j]];
      if (f === t && !loop(j)) continue;
      const text = drawnLabels[j];
      const pair = position[f] * size + position[t];
      let move = pairs.get(pair);
      while (move && move.text !== text) move = move.other;
      if (!move) {
        move = { f, t, text, group: [], other: pairs.get(pair) };
        pairs.set(pair, move);
        moves.push(move);
      }
      if (R > 1) move.group.push(j);
    }
    const tuplesAt = /* @__PURE__ */ new Map();
    const seenAt = /* @__PURE__ */ new Map();
    if (R > 1) for (const i of order) append(tuplesAt, kind[i], i);
    const arrows = [];
    for (const move of moves) {
      const fromKey = keyOf[move.f];
      const toKey = keyOf[move.t];
      if (R === 1) {
        arrows.push({
          from: fromKey,
          to: toKey,
          label: move.text,
          condition: anyRest,
          when: void 0
        });
        continue;
      }
      const ok = /* @__PURE__ */ new Set();
      for (const j of move.group) ok.add(tupleKey(tuple(from[j])));
      const takes = (t) => ok.has(tupleKey(t));
      let seen = seenAt.get(move.f);
      if (!seen) {
        seen = [];
        const seenKeys = /* @__PURE__ */ new Set();
        for (const i of must(tuplesAt, move.f)) {
          const t = tuple(i);
          const k = tupleKey(t);
          if (seenKeys.has(k)) continue;
          seenKeys.add(k);
          seen.push(t);
        }
        seenAt.set(move.f, seen);
      }
      const all = [];
      const and = [];
      const or2 = [];
      for (let j = 0; j < others.length; j++) {
        const values = /* @__PURE__ */ new Set();
        const taken = /* @__PURE__ */ new Set();
        const untaken = /* @__PURE__ */ new Set();
        for (const t of seen) {
          values.add(t[j]);
          if (takes(t)) taken.add(t[j]);
          else untaken.add(t[j]);
        }
        const only2 = /* @__PURE__ */ new Set();
        for (const v of values) if (!untaken.has(v)) only2.add(v);
        all.push(values);
        and.push(taken);
        or2.push(only2);
      }
      const fits = (condition) => {
        for (const t of seen) if (holds(condition, t) !== takes(t)) return false;
        return true;
      };
      const andHolds = { kind: "and", otherKeys: and };
      const orHolds = { kind: "or", otherKeys: or2 };
      const text = move.text;
      if (fits(andHolds)) {
        const parts = [];
        for (let j = 0; j < others.length; j++) {
          const no = [];
          for (const v of all[j]) if (!and[j].has(v)) no.push(v);
          if (no.length)
            parts.push(and[j].size <= no.length ? is(others[j], and[j]) : isNot(others[j], no));
        }
        arrows.push({
          from: fromKey,
          to: toKey,
          label: text,
          condition: andHolds,
          when: parts.length ? two ? parts[0] : `when ${parts.join(" and ")}` : void 0
        });
      } else if (fits(orHolds)) {
        const parts = [];
        for (let j = 0; j < others.length; j++) if (or2[j].size) parts.push(is(others[j], or2[j]));
        arrows.push({
          from: fromKey,
          to: toKey,
          label: text,
          condition: orHolds,
          when: `when ${parts.join(" or ")}`
        });
      } else
        arrows.push({
          from: fromKey,
          to: toKey,
          label: text,
          condition: { kind: "tuples", otherTuples: ok }
        });
    }
    const steps = [];
    for (const [k, a] of arrows.entries())
      steps.push({
        from: objectOf[moves[k].f].path,
        to: objectOf[moves[k].t].path,
        label: a.label,
        when: a.label.endsWith("]") ? void 0 : a.when
      });
    regions.push({ name, states: [...states.values()], steps, arrows });
    objects.push(objectOf);
  }
  const hidden = [];
  for (const i of dirty.values()) {
    const ps = [];
    for (let r = 0; r < R; r++) ps.push(objects[r][kinds[r][i]]);
    let works = true;
    for (const s of ps) works &&= s.works;
    if (works) hidden.push(ps);
  }
  for (const ps of hidden) for (const s of ps) s.works = false;
  const paths = [];
  const loops = [];
  for (const b of found) {
    if (b.loop !== 0) paths.push(b.rule.name);
    if (b.loop !== void 0) loops.push(b.rule.name);
  }
  return {
    title: view.title,
    regions,
    notes,
    inside,
    quiet: m - sorted.length,
    colors: view.colors ?? {},
    paths,
    loops
  };
}

// skills/statechart/scripts/pipeline.ts
function* inParts(lines) {
  let start = 0;
  let size = 0;
  for (let i = 0; i < lines.length; i++) {
    size += lines[i].length + 1;
    if (size > PART || i === lines.length - 1) {
      yield (start ? "\n" : "") + lines.slice(start, i + 1).join("\n");
      start = i + 1;
      size = 0;
    }
  }
}
var shortestFirst = (a, b) => a.path.length - b.path.length;
function project(graph, walked, view, found) {
  const { order, rank } = drawOrder(walked);
  const draw = (answers2) => {
    const labels2 = labelGraph(graph, walked, answers2, rank, found);
    return { labels: labels2, chart: drawRegions(walked, labels2, order, found, view) };
  };
  const answers = ask(graph, walked, view);
  const first = draw(answers);
  const lie = regionsLie(first.chart.regions, first.labels, walked, order);
  const { labels, chart } = lie ? draw(asParents(walked, answers)) : first;
  loopCheck(chart, labels, walked, found);
  return {
    chart: lift(lie ? { ...chart, lie } : chart),
    stories: storiesOf(graph, found, walked, first.labels)
  };
}
function compile(result, view) {
  const walked = walk(result.graph);
  const found = [...result.paths ?? bugs(result.graph, walked)].sort(shortestFirst);
  for (const p of result.properties) if (p.bug) found.push({ rule: p.rule, ...p.bug });
  const { chart, stories } = found.length || !result.paths ? project(result.graph, walked, view, found) : { chart: void 0, stories: /* @__PURE__ */ new Map() };
  const text = report(result, found, chart, stories);
  const files = /* @__PURE__ */ new Map();
  if (chart) files.set("chart.mmd", inParts(mermaidLines(chart)));
  files.set("report.md", [text]);
  files.set("tlc.out", plainText(result.messages));
  const drawn = /* @__PURE__ */ new Set();
  for (const b of found) if (b.rule.kind !== "property") drawn.add(ruleKey(b.rule));
  for (const { rule, outcome, messages } of [...result.rules, ...result.properties])
    if (outcome === "broken" && messages && !drawn.has(ruleKey(rule)))
      files.set(`tlc-${rule.name}.out`, plainText(messages));
  return { report: text, files, exit: result.exit };
}

// skills/statechart/scripts/run.ts
import { Buffer } from "node:buffer";
import { spawn as spawn2 } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs2 from "node:fs";
import os2 from "node:os";
import path2 from "node:path";
import { inspect } from "node:util";

// skills/statechart/scripts/backends/cfg.ts
function configText(sections, extra) {
  const lines = [];
  for (const s of sections) lines.push(`${s.key} ${s.tokens.join(" ")}`);
  lines.push(...extra);
  return lines.join("\n");
}
var helperName = (base, used) => {
  let name = base;
  let suffix = 1;
  while (used.has(name)) name = `${base}_${suffix++}`;
  return name;
};
function helperOperators(definitions) {
  const used = new Set(definitions);
  const take = (base) => {
    const name = helperName(base, used);
    used.add(name);
    return name;
  };
  return {
    tlc: take("ChartTLC"),
    naturals: take("ChartNaturals"),
    bound: take("ChartBound"),
    budget: take("ChartBudget"),
    broken: take("ChartBroken"),
    mark: take("ChartMark")
  };
}
var boundRun = (module, name, ops) => [
  `---- MODULE ${name} ----`,
  `EXTENDS ${module}`,
  `${ops.tlc} == INSTANCE TLC`,
  `${ops.naturals} == INSTANCE Naturals`,
  `${ops.bound} == ${ops.naturals}!<(${ops.tlc}!TLCGet("distinct"), ${RERUN_STATES})`,
  `====`
].join("\n");
function chartRun({ module, variables, invariants }, tag, name, ops) {
  const every = [];
  for (const name2 of invariants) every.push(`(IF ~${name2} THEN {"${name2}"} ELSE {}) \\cup `);
  return [
    `---- MODULE ${name} ----`,
    `EXTENDS ${module}`,
    `${ops.tlc} == INSTANCE TLC`,
    `${ops.naturals} == INSTANCE Naturals`,
    `${ops.budget} == ${ops.naturals}!<=(${ops.tlc}!TLCGet("distinct"), ${CHART_STATES})`,
    `${ops.broken} == ${every.join("")}{}`,
    `${ops.mark} == ${ops.broken} = {} \\/ ${ops.tlc}!PrintT(<<"${tag}", <<${variables.join(", ")}>>, ${ops.broken}>>)`,
    `====`
  ].join("\n");
}

// skills/statechart/scripts/frontends/config.ts
var isListField = (field) => field === "invariants" || field === "properties" || field === "constraints" || field === "actionConstraints";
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
var NAME = /^\w*[A-Za-z]\w*$/;
var WORD = /\w+/y;
var CONFIG_HOLDS = "A config can hold only names, numbers, strings, comments, and the symbols { } ( ) [ ] , = ! <-.";
var shown = (c) => {
  const code2 = c.codePointAt(0) ?? 0;
  const hex = `U+${code2.toString(16).toUpperCase().padStart(4, "0")}`;
  if (code2 < 32 || code2 === 127) return hex;
  return code2 < 127 ? `"${c}"` : `"${c}" (${hex})`;
};
function tokenizeConfig(text, cannot) {
  if (text.startsWith("\uFEFF"))
    throw cannot(1, "The file starts with a byte order mark. Save it as UTF-8 without one.");
  const tokens = [];
  let line = 1;
  let last = 1;
  let i = 0;
  const skip = (to) => {
    for (; i < to; i++) {
      last = line;
      if (text[i] === "\n" || text[i] === "\r" && text[i + 1] !== "\n") line++;
    }
  };
  const push = (image) => {
    tokens.push({ image, line });
    skip(i + image.length);
  };
  while (i < text.length) {
    const c = text[i];
    const two = text.slice(i, i + 2);
    const start = line;
    if (c === " " || c === "	" || c === "\n" || c === "\r") skip(i + 1);
    else if (two === "\\*") {
      const end = text.slice(i).search(/[\n\r]/);
      skip(end < 0 ? text.length : i + end);
    } else if (two === "(*") {
      const marks = /\(\*|\*\)/g;
      let depth = 0;
      do {
        marks.lastIndex = i;
        const m = marks.exec(text);
        if (!m) throw cannot(start, "A comment starts here and does not end.");
        depth += m[0] === "(*" ? 1 : -1;
        skip(m.index + 2);
      } while (depth);
    } else if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') {
        const ch = text[j];
        if (ch === void 0) throw cannot(start, "A string starts here and does not end.");
        if (ch === "\n" || ch === "\r")
          throw cannot(
            start,
            "A string starts here and does not end on its line. Write \\n for a line break in a string."
          );
        if (ch === "\0") throw cannot(start, "A string has the character U+0000.");
        if (ch === "\\" && text[j + 1] !== void 0 && !'"\\ntrf'.includes(text[j + 1]))
          throw cannot(
            start,
            `A string has a backslash before ${shown(text[j + 1])}. A string can use only the escapes \\" \\\\ \\n \\t \\r \\f.`
          );
        j += ch === "\\" ? 2 : 1;
      }
      push(text.slice(i, j + 1));
    } else if (/\w/.test(c)) {
      WORD.lastIndex = i;
      const word = WORD.exec(text)?.[0] ?? c;
      if (/^[WS]F_/.test(word))
        throw cannot(
          start,
          `TLC reads ${word.slice(0, 3)} at the start of a word as a TLA+ keyword, so it cannot read ${word} as a name.`
        );
      if (!/[A-Za-z]/.test(word) && word !== "_") {
        if (/\D/.test(word))
          throw cannot(
            start,
            `TLC splits ${word} into ${word.match(/\d+|_/g)?.join(" ")}, because a name needs a letter.`
          );
        if (Number(word) > 2147483647)
          throw cannot(start, `TLC cannot read a number above 2147483647, such as ${word}.`);
      }
      push(word);
    } else if (two === "<-") push(two);
    else if (["[]", "]_", "==", "=<", "!!"].includes(two))
      throw cannot(start, `TLC reads ${two} as one TLA+ symbol, and a config cannot hold it.`);
    else if ("{}()[],=!".includes(c)) push(c);
    else {
      const ch = String.fromCodePoint(text.codePointAt(i) ?? 0);
      const where = ch > "\x7F" ? " outside a string" : "";
      throw cannot(start, `It cannot read the character ${shown(ch)}${where}. ${CONFIG_HOLDS}`);
    }
  }
  return { tokens, end: last };
}
function readConfig({ file, text }) {
  const refuse = (line, words) => new Error(`TLC refuses the config ${file} at line ${line}. ${words}`);
  const cannot = (line, words) => new Error(`The command cannot read the config ${file} at line ${line}. ${words}`);
  const { tokens, end } = tokenizeConfig(text, cannot);
  const eof = { image: "", line: end };
  let at = 0;
  const next = () => tokens[at++] ?? eof;
  let deferred;
  const defer = (error) => deferred ??= error;
  const defined = (t, undefinedNoun) => {
    if (!NAME.test(t.image))
      defer(
        refuse(
          t.line,
          `The ${undefinedNoun} ${t.image} specified in the configuration file is not defined in the specification.`
        )
      );
  };
  const name = (t, what) => {
    if (SECTIONS.has(t.image))
      defer(cannot(t.line, `TLC would read the keyword ${t.image} as ${what}.`));
    else if (!NAME.test(t.image))
      defer(cannot(t.line, `TLC would read ${t.image} as ${what}, and it is not a name.`));
  };
  const value = (t) => {
    if (t === eof) throw refuse(t.line, "It was expecting a value, but did not find it.");
    if (t.image === "{") {
      t = next();
      if (t.image === "}") return;
      value(t);
      while ((t = next()).image === ",") value(next());
      if (t.image !== "}") throw refuse(t.line, "It was expecting }, but did not find it.");
    } else if (SECTIONS.has(t.image))
      defer(cannot(t.line, `TLC would read the keyword ${t.image} as a value.`));
    else if (!NAME.test(t.image) && !/^(\d+|".*")$/.test(t.image))
      defer(
        cannot(
          t.line,
          `TLC would read ${t.image} as a value. A value is a name, a number, a string, or a set in braces.`
        )
      );
  };
  const constant = (t, loc) => {
    name(t, "a constant name");
    for (t = next(); t.image === "!"; t = next()) name(t = next(), "a constant name");
    if (t.image === "<-") {
      t = next();
      if (t.image === "[") {
        t = next();
        if (t === eof) throw refuse(t.line, "Expected an identifier after <-[.");
        name(t, "a module name");
        t = next();
        if (t.image !== "]") throw refuse(t.line, "It was expecting ], but did not find it.");
        t = next();
        if (t === eof) throw refuse(t.line, "Expected an identifier after <-[mod].");
      } else if (t === eof) throw refuse(t.line, "Expected an identifier after <-.");
      name(t, "the name after <-");
      return;
    }
    if (t.image === "(") {
      value(next());
      while ((t = next()).image === ",") value(next());
      if (t.image !== ")")
        throw refuse(
          loc,
          "TLC gives no reason here. An operator's arguments are one or more values in ( ), with commas between them."
        );
      t = next();
    }
    if (t.image !== "=") throw refuse(t.line, "It was expecting = or <-, but did not find it.");
    t = next();
    if (t.image === "[") {
      t = next();
      if (t === eof) throw refuse(t.line, "Expected an identifier after =[.");
      name(t, "a module name");
      t = next();
      if (t.image !== "]") throw refuse(t.line, "It was expecting ], but did not find it.");
      t = next();
    }
    value(t);
  };
  const config = {
    sections: [],
    invariants: [],
    properties: [],
    constraints: [],
    actionConstraints: []
  };
  for (let t = next(); t !== eof; ) {
    const keyword = t;
    const section = SECTIONS.get(keyword.image);
    if (!section) throw refuse(t.line, "It was expecting a keyword, but did not find it.");
    const { key: key2, field, undefinedNoun } = section;
    const begin = at;
    if (field === void 0) {
      for (t = next(); t !== eof && !SECTIONS.has(t.image); t = next()) constant(t, keyword.line);
    } else if (isListField(field)) {
      for (t = next(); t !== eof && !SECTIONS.has(t.image); t = next()) {
        config[field].push(t.image);
        defined(t, undefinedNoun);
      }
    } else {
      t = next();
      if (t === eof)
        throw refuse(
          keyword.line,
          `The keyword ${keyword.image} was not followed by an identifier.`
        );
      if (field === "checkDeadlock" && t.image !== "TRUE" && t.image !== "FALSE")
        throw refuse(t.line, "It was expecting TRUE or FALSE, but did not find it.");
      if (config[field] !== void 0)
        throw refuse(keyword.line, `The keyword ${keyword.image} appeared twice.`);
      if (field === "checkDeadlock") config[field] = t.image === "TRUE";
      else {
        config[field] = t.image;
        if (SECTIONS.has(t.image))
          defer(cannot(t.line, `TLC would read the keyword ${t.image} as the name after ${key2}.`));
        else if (undefinedNoun) defined(t, undefinedNoun);
      }
      t = next();
    }
    const images = [];
    for (let k = begin; k < (t === eof ? tokens.length : at - 1); k++) images.push(tokens[k].image);
    config.sections.push({ key: key2, line: keyword.line, tokens: images });
  }
  if (deferred) throw deferred;
  return config;
}

// skills/statechart/scripts/frontends/value.ts
var BRACKET = new Int8Array(128);
for (const c of "<{[(") BRACKET[c.charCodeAt(0)] = 1;
for (const c of ">}])") BRACKET[c.charCodeAt(0)] = -1;
var PUNCT = /* @__PURE__ */ new Map([
  [60, "<<"],
  [62, ">>"],
  [124, "|->"],
  [58, ":>"],
  [64, "@@"],
  [46, ".."]
]);
var SPACE = /\s/;
var isSpace = (c) => c === 32 || c >= 9 && c <= 13 || c > 127 && SPACE.test(String.fromCharCode(c));
var isDigit = (c) => c >= 48 && c <= 57;
var isWord = (c) => isDigit(c) || c >= 65 && c <= 90 || c >= 97 && c <= 122 || c === 95;
var isLineEnd = (c) => c === 10 || c === 13 || c === 8232 || c === 8233;
var tokenEnd = (s, i) => {
  const c = s.charCodeAt(i);
  if (c === 34) {
    for (let j2 = i + 1; j2 < s.length; j2++) {
      const d = s.charCodeAt(j2);
      if (d === 34) return j2 + 1;
      if (d === 92 && (++j2 >= s.length || isLineEnd(s.charCodeAt(j2)))) return -1;
    }
    return -1;
  }
  const punct = PUNCT.get(c);
  if (punct) return s.startsWith(punct, i) ? i + punct.length : -1;
  if (BRACKET[c] || c === 44) return i + 1;
  let j = i + 1;
  if (c === 45 || isDigit(c)) {
    while (isDigit(s.charCodeAt(j))) j++;
    return c === 45 && j === i + 1 ? -1 : j;
  }
  if (!isWord(c)) return -1;
  while (isWord(s.charCodeAt(j))) j++;
  return j;
};
var unreadable = (text, pos) => new Error(`cannot read TLA+ value at "${text.slice(pos, pos + 20)}"`);
var INT = /^-?\d+$/;
var NAME2 = /^\w*[A-Za-z]\w*$/;
var UNESCAPED = {
  '"': '"',
  "\\": "\\",
  n: "\n",
  t: "	",
  r: "\r",
  f: "\f"
};
var models = /* @__PURE__ */ new Map();
var model = (name) => {
  let v = models.get(name);
  if (v === void 0) models.set(name, v = { kind: "model", name });
  return v;
};
function parseValue(text) {
  const tokens = [];
  const starts = [];
  for (let pos = 0; ; ) {
    while (pos < text.length && isSpace(text.charCodeAt(pos))) pos++;
    if (pos === text.length) break;
    const end = tokenEnd(text, pos);
    if (end === -1) throw unreadable(text, pos);
    tokens.push(text.slice(pos, end));
    starts.push(pos);
    pos = end;
  }
  let i = 0;
  const fail2 = () => {
    throw unreadable(text, i < starts.length ? starts[Math.max(i - 1, 0)] : text.length);
  };
  const next = () => i < tokens.length ? tokens[i++] : fail2();
  const eat = (t) => {
    if (next() !== t) fail2();
  };
  const items = (close, item) => {
    const out2 = [];
    if (tokens[i] === close) {
      i++;
      return out2;
    }
    for (; ; ) {
      out2.push(item());
      const t = next();
      if (t === close) return out2;
      if (t !== ",") fail2();
    }
  };
  const string = (t) => {
    let s = "";
    for (let j = 1, from = 1; ; ) {
      const k = t.indexOf("\\", j);
      if (k === -1 || k >= t.length - 1) return s + t.slice(from, -1);
      const c = UNESCAPED[t[k + 1]];
      if (c === void 0) fail2();
      s += t.slice(from, k) + c;
      j = from = k + 2;
    }
  };
  const value = () => {
    const t = next();
    switch (t) {
      case "TRUE":
        return true;
      case "FALSE":
        return false;
      case "{":
        return { kind: "set", members: items("}", value) };
      case "<<": {
        const values = items(">>", value);
        const keys2 = [];
        for (let k = 1; k <= values.length; k++) keys2.push(k);
        return { kind: "function", printedAs: "tuple", keys: keys2, values };
      }
      case "[": {
        const keys2 = [];
        const values = [];
        items("]", () => {
          const name = next();
          if (!NAME2.test(name)) fail2();
          eat("|->");
          keys2.push(name);
          values.push(value());
        });
        return { kind: "function", printedAs: "record", keys: keys2, values };
      }
      case "(": {
        const keys2 = [];
        const values = [];
        do {
          keys2.push(value());
          eat(":>");
          values.push(value());
        } while (next() === "@@");
        if (tokens[i - 1] !== ")") fail2();
        return { kind: "function", printedAs: "pairs", keys: keys2, values };
      }
    }
    if (t.charCodeAt(0) === 34) return string(t);
    if (INT.test(t)) {
      if (tokens[i] !== "..") return Number(t);
      i++;
      const hi = next();
      if (!INT.test(hi)) fail2();
      return { kind: "interval", lo: Number(t), hi: Number(hi) };
    }
    if (NAME2.test(t)) return model(t);
    return fail2();
  };
  const out = value();
  if (i < tokens.length) {
    i++;
    fail2();
  }
  return out;
}

// skills/statechart/scripts/frontends/dot.ts
var unescapeDot = (s) => {
  let i = s.indexOf("\\");
  if (i === -1) return s;
  let out = "";
  let from = 0;
  for (; i !== -1 && i + 1 < s.length; i = s.indexOf("\\", i)) {
    const c = s[i + 1];
    if (c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029") {
      i++;
      continue;
    }
    out += s.slice(from, i) + (c === "n" ? "\n" : c);
    i += 2;
    from = i;
  }
  return out + s.slice(from);
};
var parseState = (label, parsed = /* @__PURE__ */ new Map()) => {
  const pairs = [];
  for (const part of (label.startsWith("/\\ ") ? label.slice(3) : label).split("\n/\\ ")) {
    let pair = parsed.get(part);
    if (!pair) {
      const [, name, value] = /^(\w+)\s*=\s*([\s\S]*)$/.exec(part) ?? [];
      if (!name) throw new Error(`cannot read the TLC state line "${part}"`);
      parsed.set(part, pair = [name, parseValue(value)]);
    }
    pairs.push(pair);
  }
  return Object.fromEntries(pairs);
};
var splitLines = (text) => (text.endsWith("\r") ? text.slice(0, -1) : text).split(/\r?\n/);
var linesOf = (input) => typeof input === "string" ? splitLines(input) : input;
function parseDot(input) {
  const states = /* @__PURE__ */ new Map();
  const steps = /* @__PURE__ */ new Map();
  const parsed = /* @__PURE__ */ new Map();
  const owned = /* @__PURE__ */ new Map();
  const own = (s) => {
    let copy = owned.get(s);
    if (copy === void 0) owned.set(copy = String(JSON.parse(JSON.stringify(s))), copy);
    return copy;
  };
  for (const line of linesOf(input)) {
    const edge = /^(-?\d+) -> (-?\d+) \[label="([^"]*)"/.exec(line);
    if (edge) {
      steps.set(edge.slice(1).join(" "), {
        from: own(edge[1]),
        to: own(edge[2]),
        action: own(edge[3])
      });
      continue;
    }
    const node = /^(-?\d+) \[label="((?:[^"\\]|\\.)*)"(,style = filled)?/.exec(line);
    if (node)
      states.set(own(node[1]), {
        vars: parseState(unescapeDot(node[2]), parsed),
        start: !!node[3],
        breaks: []
      });
  }
  for (const loose of steps.values())
    if (!states.has(loose.from) || !states.has(loose.to))
      throw new Error(
        `The TLC graph dump has a step ${loose.action} to or from a state that it does not list.`
      );
  return { states, steps: [...steps.values()] };
}

// skills/statechart/scripts/frontends/messages.ts
var START = /@!@!@STARTMSG (\d+):(\d+) @!@!@$/;
var END = /^@!@!@ENDMSG \d+ @!@!@$/;
var isCutMarker = (lastLine) => lastLine.startsWith("@!@!@");
function cutMessage(open) {
  for (let i = open.length - 1; i > 0 && !open[i].body.length; i--) open[i - 1].body.pop();
  return open[0]?.body.length ? open[0] : void 0;
}
function* readMessages(tlcOut) {
  const lines = linesOf(tlcOut)[Symbol.iterator]();
  const open = [];
  try {
    for (let next = lines.next(); !next.done; ) {
      const line = next.value;
      next = lines.next();
      if (next.done && (!line || isCutMarker(line))) break;
      const start = START.exec(line);
      if (start) {
        const message2 = { code: Number(start[1]), level: Number(start[2]), body: [] };
        if (start.index) message2.beforeMarker = line.slice(0, start.index);
        open.at(-1)?.body.push(message2);
        open.push(message2);
      } else if (END.test(line)) {
        const done = open.pop();
        if (done && !open.length) yield done;
      } else if (open.length) open[open.length - 1].body.push(line);
      else yield line;
    }
  } finally {
    lines.return?.();
  }
  const cut = cutMessage(open);
  if (cut) yield cut;
}
var textOf = ({ body }) => body.filter((part) => typeof part === "string").join("\n");
var actionOf = (m) => /^\d+: (?:Back to state: )?<([^\s>]+)/.exec(textOf(m))?.[1];
var messageState = (m) => {
  const lines = textOf(m).split("\n");
  const body = [];
  for (let i = 1; i < lines.length && lines[i].trim(); i++) body.push(lines[i]);
  return parseState(body.join("\n"));
};

// skills/statechart/scripts/frontends/marks.ts
var markTexts = (chunk, top, inner) => {
  if (top.length !== 2) return void 0;
  const [a, b] = top;
  const open = chunk.indexOf("<<", a);
  const close = chunk.lastIndexOf(">>", b);
  const end = chunk.trimEnd().length - 2;
  if (open < 0 || chunk.slice(a + 1, open).trim() || chunk.slice(close + 2, b).trim())
    return void 0;
  if (!chunk.startsWith(">>", end)) return void 0;
  const cuts = [open + 1];
  for (const k of inner) if (k > open && k < close) cuts.push(k);
  cuts.push(close);
  const texts = [];
  for (let k = 1; k < cuts.length; k++) texts.push(chunk.slice(cuts[k - 1] + 1, cuts[k]));
  return { values: texts, rules: chunk.slice(b + 1, end) };
};
var ruleNames = (v) => {
  if (typeof v !== "object" || v.kind !== "set") return void 0;
  const names2 = [];
  for (const m of v.members) {
    if (typeof m !== "string") return void 0;
    names2.push(m);
  }
  return names2;
};
function* readMarks(messages, tag) {
  const read = memo(parseValue);
  const start = `"${tag}",`;
  let chunk = "";
  let depth = 0;
  let top = [];
  let inner = [];
  for (const line of messages) {
    if (typeof line !== "string") continue;
    if (!chunk) {
      if (!line.startsWith("<<") || !line.slice(2).trimStart().startsWith(start)) continue;
      depth = 0;
      top = [];
      inner = [];
    }
    const base = chunk.length;
    chunk += line + "\n";
    let i = 0;
    let last = 0;
    while (i < line.length) {
      const c = line.charCodeAt(i);
      if (isSpace(c)) {
        i++;
        continue;
      }
      const j = tokenEnd(line, i);
      if (j === -1) throw unreadable(line + "\n", last);
      if (c === 44 && depth === 1) top.push(base + i);
      else if (c === 44 && depth === 2) inner.push(base + i);
      depth += BRACKET[c];
      i = last = j;
    }
    if (depth > 0) continue;
    const texts = markTexts(chunk, top, inner);
    const values = [];
    if (texts) for (const v of texts.values) values.push(read(v));
    const broken = texts && ruleNames(read(texts.rules));
    if (!broken)
      throw new Error(`TLC printed a mark that the command cannot read:
${chunk.slice(0, 2e3)}`);
    chunk = "";
    yield { values, broken };
  }
  if (chunk)
    throw new Error(
      `TLC's output ends inside a marked state, so the command cannot tell which rules it breaks:
${chunk.slice(0, 2e3)}`
    );
}
function readCounterexample(messages) {
  const trace = [];
  for (const m of messages) {
    if (typeof m === "string") continue;
    const action = m.code === EC.TLC_STATE_PRINT2 ? actionOf(m) : void 0;
    if (action !== void 0) trace.push({ action, vars: messageState(m) });
    else if (m.code === EC.TLC_INVARIANT_VIOLATED_INITIAL || m.code === EC.TLC_PROPERTY_VIOLATED_INITIAL)
      trace.push({ action: "", vars: messageState(m) });
  }
  return trace;
}

// skills/statechart/scripts/frontends/spec.ts
function readChecks({ configFile, config }) {
  const refuse = (words) => new Error(`TLC refuses the config ${configFile}. ${words}`);
  if (config.spec && (config.init || config.next))
    throw refuse("The configuration file cannot specify both INIT/NEXT and SPECIFICATION fields.");
  if (!config.spec && !config.init)
    throw refuse("The configuration file did not specify the initial state predicate.");
  const written = [];
  for (const s of config.sections)
    if (!["INVARIANT", "PROPERTY", "CHECK_DEADLOCK"].includes(s.key)) written.push(s);
  return {
    invariants: config.invariants,
    properties: config.properties,
    deadlock: config.checkDeadlock !== false,
    written
  };
}
var ENTITIES = { amp: "&", apos: "'", gt: ">", lt: "<", quot: '"' };
var decode = (text) => text.replace(
  /&(#x?)?(\w+);/g,
  (_, number, name) => number ? String.fromCodePoint(Number.parseInt(name, number === "#x" ? 16 : 10)) : ENTITIES[name]
);
function parseXml(xml) {
  const document = { tag: "", text: "", children: [] };
  const open = [document];
  for (const [, close, tag, empty, text] of xml.matchAll(
    /<(\/?)([^\s/>?!]+)[^>]*?(\/?)>|<[?!][^>]*>|([^<]+)/g
  )) {
    const parent = open[open.length - 1];
    if (text !== void 0) parent.text += decode(text);
    else if (close) open.pop();
    else if (tag) {
      const node = { tag, text: "", children: [] };
      parent.children.push(node);
      if (!empty) open.push(node);
    }
  }
  return document;
}
var child = (node, tag) => node?.children.find((c) => c.tag === tag);
var textOf2 = (node, tag) => child(node, tag)?.text ?? "";
var VARIABLE_KIND = "3";
function readSany(xml) {
  const modules = child(parseXml(xml), "modules");
  const symbols = /* @__PURE__ */ new Map();
  for (const entry of child(modules, "context")?.children ?? [])
    symbols.set(textOf2(entry, "UID"), entry.children[1]);
  const root2 = textOf2(modules, "RootModule");
  const moduleNames = /* @__PURE__ */ new Set();
  let module;
  for (const node of symbols.values())
    if (node.tag === "ModuleNode") {
      moduleNames.add(textOf2(node, "uniquename"));
      if (textOf2(node, "uniquename") === root2) module = node;
    }
  const definitions = /* @__PURE__ */ new Map();
  const variables = [];
  for (const ref of module?.children ?? []) {
    if (ref.tag === "InstanceNode") {
      definitions.set(textOf2(ref, "uniquename"), ref);
      continue;
    }
    if (ref.tag !== "OpDeclNodeRef" && ref.tag !== "UserDefinedOpKindRef") continue;
    const uid = textOf2(ref, "UID");
    const node = symbols.get(uid);
    if (!node) continue;
    const name = textOf2(node, "uniquename");
    definitions.set(name, node);
    if (node.tag === "OpDeclNode" && textOf2(node, "kind") === VARIABLE_KIND)
      variables.push({ uid: Number(uid), name });
  }
  variables.sort((a, b) => a.uid - b.uid);
  return { variables: variables.map((v) => v.name), definitions, modules: moduleNames };
}
function readSpec({
  module,
  sany,
  checks
}) {
  return { module, variables: sany.variables, ...checks };
}
var STATE_LEVEL = 1;
function initialOnlyProperties({ definitions }, { written, properties }) {
  const replaced = /* @__PURE__ */ new Map();
  for (const s of written)
    if (s.key === "CONSTANT") {
      for (let i = 1; i + 1 < s.tokens.length; i++)
        if (s.tokens[i] === "<-" && NAME.test(s.tokens[i + 1]))
          replaced.set(s.tokens[i - 1], s.tokens[i + 1]);
    }
  const names2 = /* @__PURE__ */ new Set();
  for (const name of properties) {
    const definition = definitions.get(replaced.get(name) ?? name);
    if (definition && Number(textOf2(definition, "level")) <= STATE_LEVEL) names2.add(name);
  }
  return names2;
}

// skills/statechart/scripts/frontends/trace.ts
function readTrace(messages) {
  const seq = [];
  for (const m of messages) {
    if (typeof m === "string") continue;
    if (m.code === EC.TLC_STATE_PRINT3) return { seq, loop: seq.length - 1 };
    const back = m.code === EC.TLC_BACK_TO_STATE && /^(\d+): Back to state: /.exec(textOf(m));
    if (back) {
      const loop = Number(back[1]) - 1;
      seq.push({ action: actionOf(m) ?? "", vars: seq[loop]?.vars });
      return { seq, loop };
    }
    const action = m.code === EC.TLC_STATE_PRINT2 ? actionOf(m) : void 0;
    if (action !== void 0) seq.push({ action, vars: messageState(m) });
    else if (m.code === EC.TLC_INVARIANT_VIOLATED_INITIAL || m.code === EC.TLC_PROPERTY_VIOLATED_INITIAL)
      seq.push({ action: "", vars: messageState(m) });
  }
  return { seq, loop: void 0 };
}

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
function readVerdict(messages) {
  let broke;
  let distinct = 0;
  let initial = 0;
  for (const m of messages) {
    if (typeof m === "string") continue;
    const count2 = DISTINCT.get(m.code)?.exec(textOf(m));
    if (count2) distinct = Math.max(distinct, Number(count2[1]));
    if (m.code === EC.TLC_INIT_GENERATED1 || m.code === EC.TLC_INIT_GENERATED2)
      initial = Number(/(\d+) (?:distinct )?states? generated/.exec(textOf(m))?.[1] ?? 0);
    if (broke) continue;
    if (m.code === EC.TLC_DEADLOCK_REACHED) broke = { kind: "deadlock" };
    else if (m.code === EC.TLC_TEMPORAL_PROPERTY_VIOLATED) broke = { kind: "temporal" };
    const named = NAMED.get(m.code);
    const name = named?.[1].exec(textOf(m))?.[1];
    if (named && name) broke = { kind: named[0], name };
  }
  return { broke, distinct, initial };
}

// skills/statechart/scripts/passes/annotate.ts
var finder = (graph, names2) => {
  let ids;
  const find = (values) => {
    if (!ids) {
      ids = /* @__PURE__ */ new Map();
      for (const [id, s] of graph.states)
        if (!s.excluded) ids.set(stateKey(valuesOf(s.vars, names2)), id);
    }
    return ids.get(stateKey(values));
  };
  find.add = (id, values) => ids?.set(stateKey(values), id);
  return find;
};
function mark(graph, marks, names2, rules, find = finder(graph, names2)) {
  const byName = /* @__PURE__ */ new Map();
  for (const rule of rules) byName.set(rule.name, rule);
  const past = /* @__PURE__ */ new Map();
  for (const { values, broken } of marks) {
    const id = find(values);
    const state = id === void 0 ? void 0 : graph.states.get(id);
    for (const name of broken) {
      const rule = must(byName, name);
      if (state) state.breaks.push(rule);
      else past.set(stateKey(values), (past.get(stateKey(values)) ?? /* @__PURE__ */ new Set()).add(rule));
    }
  }
  return past;
}
function deadEnds(graph, rule) {
  const from = /* @__PURE__ */ new Set();
  for (const t of graph.steps) from.add(t.from);
  for (const [id, s] of graph.states) if (!s.past && !from.has(id)) s.breaks.push(rule);
}
function addPast(graph, counterexample, names2, rule, past, excludes, find = finder(graph, names2)) {
  const trace = findTrace(counterexample, names2, rule, find);
  const end = trace.length - 1;
  const from = trace[end - 1]?.id;
  const action = trace[end].action;
  const taken = (to2) => {
    for (const t of graph.steps)
      if (t.from === from && t.to === to2 && t.action === action) return true;
    return false;
  };
  let to = trace[end].id;
  const reached = to === void 0 ? void 0 : graph.states.get(to);
  const excluded = excludes && reached !== void 0 && end > 0 && !reached.past && !taken(to);
  if (excluded) to = `past ${to} ${action} ${from}`;
  to ??= `past ${graph.states.size}`;
  let last = graph.states.get(to);
  if (!last) {
    const marked = excluded ? reached.breaks : past.get(stateKey(trace[end].values)) ?? [];
    last = pastState(trace[end].vars, end === 0, marked, excluded);
    graph.states.set(to, last);
    if (!excluded) find.add(to, trace[end].values);
  }
  if (!hasRule(last.breaks, rule)) last.breaks.push(rule);
  (last.ends ??= []).push(rule);
  if (from !== void 0 && last.past && !taken(to)) graph.steps.push({ from, to, action });
}
function lasso(graph, trace, names2, find = finder(graph, names2)) {
  const { seq, loop } = findLoop(trace, names2, find);
  const start = seq[0]?.id;
  if (start === void 0) return void 0;
  const out = /* @__PURE__ */ new Map();
  for (const s of seq) out.set(s.id, []);
  for (const t of graph.steps) out.get(t.from)?.push(t);
  const route = [];
  for (let i = 1; i < seq.length; i++) {
    let step2;
    for (const t of out.get(seq[i - 1].id) ?? [])
      if (t.to === seq[i].id && t.action === seq[i].action) {
        step2 = t;
        break;
      }
    if (!step2) return void 0;
    route.push({ action: step2.action, state: step2.to, step: step2 });
  }
  const stutters = loop === seq.length - 1;
  return {
    start,
    path: route,
    loop,
    stutters
  };
}

// skills/statechart/scripts/passes/paths.ts
function pathGraph(names2) {
  const graph = { states: /* @__PURE__ */ new Map(), steps: [] };
  const ids = /* @__PURE__ */ new Map();
  const taken = /* @__PURE__ */ new Map();
  const idOf = (vars, start) => {
    if (!vars) throw new Error("TLC's trace has a state with no values.");
    const k = stateKey(names2.map((name) => vars[name]));
    let id = ids.get(k);
    if (id === void 0) {
      ids.set(k, id = String(ids.size));
      graph.states.set(id, { vars, start, breaks: [] });
    } else if (start) must(graph.states, id).start = true;
    return id;
  };
  const route = (seq) => {
    const start = idOf(seq[0].vars, true);
    const path4 = [];
    let from = start;
    for (let i = 1; i < seq.length; i++) {
      const { action } = seq[i];
      const to = idOf(seq[i].vars, false);
      const k = `${from} ${to} ${action}`;
      let step2 = taken.get(k);
      if (!step2) {
        taken.set(k, step2 = { from, to, action });
        graph.steps.push(step2);
      }
      path4.push({ action, state: to, step: step2 });
      from = to;
    }
    return { start, path: path4 };
  };
  return {
    graph,
    bug: (rule, trace) => {
      if (!trace.length) throw new Error(`TLC's trace for ${rule.name} has no states.`);
      const bug = { rule, ...route(trace) };
      const end = must(graph.states, bug.path.at(-1)?.state ?? bug.start);
      if (!hasRule(end.breaks, rule)) end.breaks.push(rule);
      return bug;
    },
    lasso: ({ seq, loop }) => seq.length ? { ...route(seq), loop, stutters: loop === seq.length - 1 } : void 0
  };
}

// skills/statechart/scripts/run.ts
function* fileLines(file) {
  const fd = fs2.openSync(file, "r");
  try {
    let buf = Buffer.allocUnsafe(PART);
    let kept = 0;
    for (; ; ) {
      if (kept === buf.length) buf = Buffer.concat([buf], buf.length * 2);
      const n = fs2.readSync(fd, buf, kept, buf.length - kept, null);
      if (!n) break;
      const end = kept + n;
      const cut = buf.lastIndexOf(10, end - 1);
      if (cut === -1) {
        kept = end;
        continue;
      }
      yield* splitLines(buf.toString("utf8", 0, cut));
      kept = buf.copy(buf, 0, cut + 1, end);
    }
    yield* splitLines(buf.toString("utf8", 0, kept));
  } finally {
    fs2.closeSync(fd);
  }
}
var PINNED_FLAGS = ["-workers", "1", "-fp", "0", "-lncheck", "final"];
var SANY_ERRORS = /^\*\*\* ?(?:Errors|Abort messages|Parse Error)/m;
var messageOf = (error) => typeof error === "object" && error !== null && "message" in error && typeof error.message === "string" ? error.message : inspect(error);
var joined2 = (files) => {
  const fds = [];
  const sizes = [];
  for (const f of files) {
    const fd = fs2.openSync(f, "r");
    fds.push(fd);
    sizes.push(fs2.fstatSync(fd).size);
  }
  return {
    *[Symbol.iterator]() {
      for (let f = 0; f < fds.length; f++)
        for (let pos = 0; pos < sizes[f]; ) {
          const buf = Buffer.allocUnsafe(Math.min(PART, sizes[f] - pos));
          const n = fs2.readSync(fds[f], buf, 0, buf.length, pos);
          if (!n) break;
          pos += n;
          yield buf.subarray(0, n);
        }
    }
  };
};
var utf8 = new TextDecoder("utf-8", { ignoreBOM: true });
function* outputLines(output) {
  let rest2 = new Uint8Array(0);
  for (const part of output) {
    const buf = rest2.length ? Buffer.concat([rest2, part]) : part;
    const cut = buf.lastIndexOf(10);
    if (cut === -1) {
      rest2 = buf;
      continue;
    }
    yield* splitLines(utf8.decode(buf.subarray(0, cut)));
    rest2 = buf.subarray(cut + 1);
  }
  yield* splitLines(utf8.decode(rest2));
}
var messagesOf = (output) => ({
  [Symbol.iterator]: () => readMessages(outputLines(output))
});
var runToFiles = (file, args, { out, ...options }) => new Promise((resolve) => {
  const files = [`${out}.stdout`, `${out}.stderr`];
  const fds = [];
  for (const f of files) fds.push(fs2.openSync(f, "w"));
  let child2;
  try {
    child2 = spawn2(file, args, { ...options, stdio: ["ignore", ...fds], windowsHide: true });
  } finally {
    for (const fd of fds) fs2.closeSync(fd);
  }
  let error;
  const settle = (code2) => resolve({
    status: error ? null : code2,
    stdout: files[0],
    output: joined2(files),
    error
  });
  child2.on("error", (e) => {
    error = e;
    if (child2.pid === void 0) settle(null);
  });
  child2.on("close", (code2) => {
    if (child2.pid !== void 0) settle(code2);
  });
});
function findTlc() {
  const { TLA2TOOLS, JAVA } = process.env;
  if (!TLA2TOOLS)
    throw new Error(
      "Cannot find TLC: set TLA2TOOLS to an existing tla2tools.jar (official TLC 1.7.4 recommended), and JAVA to an existing Java 11+ binary if java is not on PATH. No tools were installed. Obtain user approval before downloading TLC or installing Java."
    );
  return { jar: path2.resolve(TLA2TOOLS), java: JAVA || "java" };
}
var exitClass = (status) => status === 0 ? 0 : status === 11 || status === 12 || status === 13 ? 1 : 2;
var tail = (r) => {
  if (r.error) return r.error.message;
  const kept = [];
  let size = 0;
  for (const chunk of plainText(messagesOf(r.output))) {
    kept.push(chunk);
    size += chunk.length;
    while (size - kept[0].length >= 1 << 28) size -= kept.shift().length;
  }
  return kept.join("").trim().split("\n").slice(-30).join("\n");
};
var firstLines = (text) => {
  const lines = text.trim().split("\n");
  if (lines.length > 40) lines.splice(40, Infinity, `... ${lines.length - 40} more lines`);
  return lines.join("\n");
};
var stopOf = (r) => {
  const errors = [];
  for (const m of r.error ? [] : messagesOf(r.output))
    if (typeof m !== "string" && (m.level === LEVEL.ERROR || m.level === LEVEL.TLCBUG || errors.length && m.level === LEVEL.STATE))
      errors.push(m);
  if (!errors.length) return { status: r.status, message: tail(r) };
  return { status: r.status, message: firstLines([...plainText(errors)].join("")) };
};
var sanyErrors = (r) => {
  if (r.error) return void 0;
  const text = [...plainText(messagesOf(r.output))].join("");
  const at = text.search(SANY_ERRORS);
  return at === -1 ? void 0 : firstLines(text.slice(at));
};
var names = (rules, kind) => {
  const found = [];
  for (const rule of rules) if (rule.kind === kind) found.push(rule.name);
  return found;
};
var brokenRule = (rules, broke) => {
  if (broke.kind === "temporal") return void 0;
  for (const rule of rules)
    if (rule.kind === broke.kind && (broke.kind === "deadlock" || rule.name === broke.name))
      return rule;
  if (broke.kind === "invariant") {
    for (const rule of rules) if (rule.kind === "property" && rule.name === broke.name) return rule;
  }
  return void 0;
};
function* only(marks, rules) {
  for (const { values, broken } of marks) {
    const kept = [];
    for (const name of broken) if (rules.has(name)) kept.push(name);
    if (kept.length) yield { values, broken: kept };
  }
}
async function check(specFile, configFile) {
  const tlc = findTlc();
  const cfg = readConfig({ file: configFile, text: fs2.readFileSync(configFile, "utf8") });
  const checks = readChecks({ configFile, config: cfg });
  const folder = path2.dirname(path2.resolve(specFile));
  const dir = fs2.mkdtempSync(path2.join(os2.tmpdir(), "statechart-"));
  try {
    const config = (name, sections, extra) => {
      fs2.writeFileSync(path2.join(dir, `${name}.cfg`), configText(sections, extra));
      return [`-metadir`, path2.join(dir, `meta-${name}`), "-config", path2.join(dir, `${name}.cfg`)];
    };
    const runJava = (name, main, args, jvm = []) => {
      const tmp = path2.join(dir, `tmp-${name}`);
      fs2.mkdirSync(tmp);
      return runToFiles(
        tlc.java,
        [
          `-Djava.io.tmpdir=${tmp}`,
          `-DTLA-Library=${folder}`,
          "-Dstdout.encoding=UTF-8",
          "-Dstderr.encoding=UTF-8",
          ...jvm,
          "-cp",
          tlc.jar,
          main,
          ...args
        ],
        {
          cwd: dir,
          out: path2.join(dir, name),
          env: process.platform === "darwin" ? process.env : { ...process.env, LC_ALL: "C.UTF-8" }
        }
      );
    };
    const xml = await runJava(
      "sany",
      "tla2sany.xml.XMLExporter",
      ["-o", "-I", folder, path2.resolve(specFile)],
      ["-XX:TieredStopAtLevel=1"]
    );
    if (xml.error)
      throw new Error(
        `Cannot start Java ${tlc.java}: ${xml.error.message}. Use an existing JAVA binary or obtain user approval before installing Java. No tools were installed.`
      );
    if (xml.status !== 0) {
      const errors = sanyErrors(
        await runJava(
          "sany-errors",
          "tla2sany.SANY",
          [path2.resolve(specFile)],
          ["-XX:TieredStopAtLevel=1"]
        )
      );
      throw new Error(
        `SANY could not read ${specFile} (exit ${xml.status}):
${errors ?? tail(xml)}`
      );
    }
    const sany = readSany(fs2.readFileSync(xml.stdout, "utf8"));
    const module = path2.basename(specFile, ".tla");
    const spec = { ...readSpec({ module, sany, checks }), folder };
    const boundedModule = helperName("ChartBound", sany.modules);
    const ops = helperOperators(sany.definitions.keys());
    const rules = stateRules(spec);
    const all = [...rules];
    for (const name of spec.properties) all.push({ kind: "property", name });
    const verdicts = /* @__PURE__ */ new Map();
    const decide = (rule, outcome, r) => verdicts.set(ruleKey(rule), { rule, outcome, messages: r && messagesOf(r.output) });
    const judge = async () => {
      const groups = [all];
      let first;
      let stop;
      const states = { distinct: 0, initial: 0, complete: false, cut: false };
      for (let k = 1; groups.length; ) {
        const group = [];
        for (const rule2 of groups[0]) if (!verdicts.has(ruleKey(rule2))) group.push(rule2);
        if (first && !group.length) {
          groups.shift();
          continue;
        }
        const name = `verdict-${k++}`;
        const extra = [];
        const invariants = names(group, "invariant");
        const properties = names(group, "property");
        if (invariants.length) extra.push(`INVARIANT ${invariants.join(" ")}`);
        if (properties.length) extra.push(`PROPERTY ${properties.join(" ")}`);
        const bounded = first !== void 0 && !states.complete;
        if (bounded) extra.push(`CONSTRAINT ${ops.bound}`);
        const r = await runJava(name, "tlc2.TLC", [
          "-tool",
          ...PINNED_FLAGS,
          ...names(group, "deadlock").length ? [] : ["-deadlock"],
          ...config(name, spec.written, extra),
          bounded ? boundedModule : spec.module
        ]);
        first ??= r;
        const { broke, distinct, initial } = readVerdict(messagesOf(r.output));
        states.distinct = Math.max(states.distinct, distinct);
        states.initial = Math.max(states.initial, initial);
        const rule = broke && brokenRule(group, broke);
        const cut = bounded && distinct >= RERUN_STATES;
        if (exitClass(r.status) === 2) {
          stop = stopOf(r);
          break;
        } else if (rule) decide(rule, "broken", r);
        else if (cut && (r.status === 0 || broke?.kind === "temporal")) {
          states.cut = true;
          for (const rule2 of group) decide(rule2, "not checked");
        } else if (r.status === 0) {
          states.complete = true;
          for (const rule2 of group) decide(rule2, "holds");
        } else if (broke && properties.length) {
          if (broke.kind === "temporal") {
            states.complete = true;
            for (const rule2 of group) if (rule2.kind !== "property") decide(rule2, "holds");
          }
          const pending = [];
          const rest2 = [];
          for (const rule2 of group)
            if (rule2.kind === "property") pending.push([rule2]);
            else if (!verdicts.has(ruleKey(rule2))) rest2.push(rule2);
          if (pending.length === 1) decide(pending[0][0], "broken", r);
          else groups.splice(0, 1, rest2, ...pending);
        } else
          throw new Error(
            `TLC exited ${r.status} on ${specFile}, but its output names no rule that broke:
${tail(r)}`
          );
      }
      for (const rule of all) if (!verdicts.has(ruleKey(rule))) decide(rule, "not checked");
      return { first, stop, states };
    };
    fs2.writeFileSync(
      path2.join(dir, `${boundedModule}.tla`),
      boundRun(spec.module, boundedModule, ops)
    );
    const judged = await judge();
    const exit = exitClass(judged.first.status);
    const failed = (r) => new Error(`TLC could not check ${specFile} (exit ${r.status}):
${stopOf(r).message}`);
    const initialOnly = initialOnlyProperties(sany, spec);
    const propertiesWith = (bugOf) => {
      const properties = [];
      for (const rule of all) {
        if (rule.kind !== "property") continue;
        const v = must(verdicts, ruleKey(rule));
        properties.push({
          ...v,
          bug: v.outcome === "broken" && v.messages ? bugOf(readTrace(v.messages)) : void 0,
          initialOnly: initialOnly.has(rule.name)
        });
      }
      return properties;
    };
    if (exit === 2) throw failed(judged.first);
    const checked2 = [];
    for (const rule of rules) checked2.push(must(verdicts, ruleKey(rule)));
    const common = {
      spec,
      exit,
      stop: judged.stop,
      states: judged.states,
      messages: messagesOf(judged.first.output),
      rules: checked2
    };
    if (judged.states.distinct <= CHART_STATES) {
      const tag = `chart-${randomBytes(16).toString("hex")}`;
      const drawingModule = helperName("ChartRun", sany.modules);
      fs2.writeFileSync(
        path2.join(dir, `${drawingModule}.tla`),
        chartRun(spec, tag, drawingModule, ops)
      );
      const drawn2 = await runJava("ChartRun", "tlc2.TLC", [
        "-tool",
        ...PINNED_FLAGS,
        "-deadlock",
        ...config("ChartRun", spec.written, [`INVARIANT ${ops.mark}`, `CONSTRAINT ${ops.budget}`]),
        "-dump",
        "dot,actionlabels",
        path2.join(dir, "graph"),
        drawingModule
      ]);
      const file = path2.join(dir, "graph.dot");
      if (!fs2.existsSync(file)) throw failed(drawn2);
      if (readVerdict(messagesOf(drawn2.output)).distinct <= CHART_STATES) {
        const graph = parseDot(fileLines(file));
        const find = finder(graph, spec.variables);
        const drawing = drawn2.status === 0 ? void 0 : { status: drawn2.status };
        const broken = /* @__PURE__ */ new Set();
        for (const { rule, outcome } of verdicts.values())
          if (rule.kind === "invariant" && outcome === "broken") broken.add(rule.name);
        const marks = only(readMarks(readMessages(fileLines(drawn2.stdout)), tag), broken);
        const past = mark(graph, marks, spec.variables, rules, find);
        const excludes = hasSection(spec, "ACTION_CONSTRAINT");
        for (const rule of rules) {
          const { outcome, messages } = must(verdicts, ruleKey(rule));
          if (rule.kind === "deadlock" && outcome === "broken" && !drawing && !hasSection(spec, "CONSTRAINT", "ACTION_CONSTRAINT"))
            deadEnds(graph, rule);
          if (outcome !== "broken" || !messages) continue;
          const counterexample = readCounterexample(messages);
          if (!drawing || lasso(graph, { seq: counterexample, loop: void 0 }, spec.variables, find))
            addPast(graph, counterexample, spec.variables, rule, past, excludes, find);
        }
        const properties = propertiesWith((trace) => lasso(graph, trace, spec.variables, find));
        return {
          ...common,
          graph,
          paths: void 0,
          properties,
          drawing
        };
      }
    }
    const drawn = pathGraph(spec.variables);
    const paths = [];
    for (const rule of rules) {
      const { outcome, messages } = must(verdicts, ruleKey(rule));
      if (outcome === "broken" && messages)
        paths.push(drawn.bug(rule, readCounterexample(messages)));
    }
    return {
      ...common,
      graph: drawn.graph,
      paths,
      properties: propertiesWith(drawn.lasso),
      drawing: void 0
    };
  } finally {
    fs2.rmSync(dir, { recursive: true, force: true });
  }
}

// skills/statechart/scripts/worker.ts
var [mode, stage, ...rest] = process.argv.slice(2);
try {
  const draft = path3.join(stage, "draft");
  let exit;
  if (mode === "lean") {
    const [leanFile, theorem, tacticsFlag, viewFile] = rest;
    const view = checkLeanView(
      viewFile ? await import(pathToFileURL(path3.resolve(viewFile)).href) : {},
      inspect2
    );
    const facts = await extractFacts({ file: leanFile, theorem });
    const compiled = compileLean(facts, { view, tactics: tacticsFlag === "1" });
    exit = compiled.exit;
    fs3.mkdirSync(draft);
    for (const [name, content] of compiled.files) {
      const fd = fs3.openSync(path3.join(draft, name), "wx");
      try {
        fs3.writeSync(fd, Buffer2.from(content));
        fs3.writeSync(fd, "\n");
      } finally {
        fs3.closeSync(fd);
      }
    }
  } else {
    const [specFile, configFile, viewFile] = rest;
    const view = checkView(
      viewFile ? await import(pathToFileURL(path3.resolve(viewFile)).href) : {},
      inspect2
    );
    const compiled = compile(await check(specFile, configFile), view);
    exit = compiled.exit;
    fs3.mkdirSync(draft);
    for (const [name, parts] of compiled.files) {
      const fd = fs3.openSync(path3.join(draft, name), "wx");
      try {
        for (const part of parts)
          fs3.writeSync(fd, typeof part === "string" ? Buffer2.from(part) : part);
        fs3.writeSync(fd, "\n");
      } finally {
        fs3.closeSync(fd);
      }
    }
  }
  fs3.renameSync(draft, path3.join(stage, "done"));
  process.exit(exit);
} catch (error) {
  console.error(messageOf(error));
  process.exit(2);
}
