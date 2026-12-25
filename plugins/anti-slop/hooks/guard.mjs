#!/usr/bin/env node

import { lstat, open, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { diffArrays } from "../dist/diff-arrays.mjs";
import {
  isGeneratedSource,
  isSafeWorkspaceFile,
  scanBlockedText,
} from "../skills/anti-slop/scripts/scan.mjs";

const SOURCE_WITH_JSX = /\.(?:jsx|tsx)$/i;

const GENERIC_ARROW_START = /<[A-Za-z_$][\w$]*(?:\s*,|\s+extends\b)/y;

function argumentFields(args) {
  return args && typeof args === "object" ? Object.keys(args).join(", ") : typeof args;
}

function patchChanges(patch) {
  const changes = [];
  let current;

  const closeHunk = () => {
    if (current.rows.length > 0)
      current.hunks.push({
        rows: current.rows,
        anchors: current.anchors,
        endOfFile: current.endOfFile,
      });

    current.rows = [];
    current.anchors = [];
    current.endOfFile = false;
  };

  for (const line of patch.split(/\r?\n/)) {
    const header = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line);

    if (header) {
      current = {
        file: header[2],
        sourceFile: header[2],
        created: header[1] === "Add",
        rows: [],
        anchors: [],
        endOfFile: false,
        hunks: [],
      };

      if (header[1] !== "Delete") changes.push(current);
      continue;
    }

    if (line.startsWith("*** Move to: ") && current) {
      current.file = line.slice("*** Move to: ".length);
      continue;
    }

    if (line.startsWith("@@") && current) {
      if (current.rows.length > 0) closeHunk();

      const anchor = line.slice(2).replace(/^ /, "");

      if (anchor.trim()) current.anchors.push(anchor);
      continue;
    }

    if (line === "*** End of File" && current) {
      current.endOfFile = true;
      continue;
    }

    if (line.startsWith("***")) continue;

    if (current && /^[ +-]/.test(line)) {
      current.rows.push({ kind: line[0], text: line.slice(1) });
    }
  }

  return changes.map((change) => {
    current = change;
    closeHunk();

    return {
      file: change.file,
      sourceFile: change.sourceFile,
      created: change.created,
      hunks: change.hunks,
      content: change.created
        ? change.hunks
            .flatMap((hunk) => hunk.rows)
            .filter((row) => row.kind === "+")
            .map((row) => row.text)
            .join("\n")
        : undefined,
    };
  });
}

export function proposedChanges(toolName, args) {
  if (toolName === "apply_patch") {
    const patch = typeof args === "string" ? args : (args?.patch ?? args?.input);

    if (typeof patch !== "string") {
      throw new Error(
        `apply_patch has no readable patch argument (fields: ${argumentFields(args)})`,
      );
    }

    return patchChanges(patch);
  }

  if (
    toolName === "str_replace_editor" &&
    (args?.command === "view" || args?.command === "undo_edit")
  )
    return [];

  const file = args?.path ?? args?.filePath ?? args?.file_path ?? args?.file;

  if (typeof file !== "string") {
    throw new Error(`${toolName} has no readable file path (fields: ${argumentFields(args)})`);
  }

  if (
    toolName === "write" ||
    toolName === "create" ||
    (toolName === "str_replace_editor" && args?.command === "create")
  ) {
    const content = args?.file_text ?? args?.content ?? args?.contents;

    if (typeof content !== "string") {
      throw new Error(`create has no readable content (fields: ${argumentFields(args)})`);
    }

    return [{ file, sourceFile: file, created: true, content }];
  }

  if (toolName === "str_replace_editor") {
    if (args?.command === "insert") {
      const insertLine = args.insert_line;
      const after = args.insert_text ?? args.new_str;

      if (!Number.isInteger(insertLine) || insertLine < 0 || typeof after !== "string") {
        throw new Error(
          `str_replace_editor has no readable insertion (fields: ${argumentFields(args)})`,
        );
      }

      return [{ file, sourceFile: file, created: false, insertLine, after }];
    }

    if (args?.command !== "str_replace") {
      throw new Error(`unsupported str_replace_editor command: ${String(args?.command)}`);
    }
  }

  const before = args?.old_str ?? args?.oldString ?? args?.old_string ?? args?.oldText;
  const after = args?.new_str ?? args?.newString ?? args?.new_string ?? args?.newText;

  if (typeof before !== "string" || typeof after !== "string") {
    throw new Error(
      `${toolName} has no readable replacement text (fields: ${argumentFields(args)})`,
    );
  }

  return [{ file, sourceFile: file, created: false, before, after }];
}

// apply_patch narrows repeated context with `@@ <line>` anchors, each searched after the
// previous one, and with `*** End of File`, which pins the hunk to the end of the file.
// Like apply_patch, each hunk is searched from where the previous one ended; a hunk with no
// match past that point is searched from the top so out-of-order hunks still resolve.
function locate(lines, fragment, { anchors = [], endOfFile = false } = {}, from = 0) {
  const end = lines.at(-1) === "" ? lines.length - 1 : lines.length;

  // apply_patch appends a hunk without old lines at the end of the file, before its final newline.
  if (fragment.length === 0) return end;

  let matches = [];

  for (let index = from; index <= lines.length - fragment.length; index++) {
    if (fragment.every((line, offset) => line === lines[index + offset])) matches.push(index);
  }

  if (endOfFile) {
    matches = matches.filter((index) => index + fragment.length === end);
  }

  if (anchors.length > 0) {
    let start = from - 1;

    for (const anchor of anchors) {
      start = lines.findIndex((line, index) => index > start && line.trim() === anchor.trim());

      if (start === -1) break;
    }

    // Like apply_patch, take the first match after the anchor rather than demanding uniqueness.
    const first = start === -1 ? undefined : matches.find((index) => index > start);

    matches = first === undefined ? [] : [first];
  }

  if (matches.length === 0 && from > 0) return locate(lines, fragment, { anchors, endOfFile });

  if (matches.length !== 1) throw new Error(`edit context matched ${matches.length} locations`);

  return matches[0];
}

function editedIndices(before, after) {
  const original = before.map((line) => line.trim());
  const result = after.map((line) => line.trim());
  let prefix = 0;

  while (prefix < original.length && prefix < result.length && original[prefix] === result[prefix])
    prefix++;

  let oldEnd = original.length;
  let newEnd = result.length;

  while (oldEnd > prefix && newEnd > prefix && original[oldEnd - 1] === result[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const oldLength = oldEnd - prefix;
  const newLength = newEnd - prefix;

  if ((oldLength + 1) * (newLength + 1) > 1_000_000) {
    return sparseEdits(original, result, prefix, oldEnd, newEnd);
  }

  const scores = Array.from({ length: oldLength + 1 }, () => new Uint32Array(newLength + 1));

  for (let old = oldLength - 1; old >= 0; old--) {
    for (let next = newLength - 1; next >= 0; next--) {
      scores[old][next] =
        original[prefix + old] === result[prefix + next]
          ? scores[old + 1][next + 1] + 1
          : Math.max(scores[old + 1][next], scores[old][next + 1]);
    }
  }

  const additions = [];
  const removals = [];
  let old = 0;
  let next = 0;

  while (old < oldLength || next < newLength) {
    if (old < oldLength && next < newLength && original[prefix + old] === result[prefix + next]) {
      old++;
      next++;
    } else if (
      old < oldLength &&
      (next === newLength || scores[old + 1][next] >= scores[old][next + 1])
    ) {
      removals.push({
        text: original[prefix + old],
        anchor: Math.min(prefix + next, Math.max(result.length - 1, 0)),
      });
      old++;
    } else {
      additions.push({ text: result[prefix + next], index: prefix + next });
      next++;
    }
  }

  return excludeMovedLines(additions, removals);
}

function sparseEdits(original, result, prefix, oldEnd, newEnd) {
  const chunks = diffArrays(original.slice(prefix, oldEnd), result.slice(prefix, newEnd), {
    timeout: 250,
  });

  if (!chunks) throw new Error("edit is too large to locate changed lines precisely");

  const additions = [];
  const removals = [];
  let next = prefix;

  for (const chunk of chunks) {
    if (chunk.removed) {
      const anchor = Math.min(next, Math.max(result.length - 1, 0));

      for (const text of chunk.value) removals.push({ text, anchor });
      continue;
    }

    if (chunk.added) {
      for (const [offset, text] of chunk.value.entries()) {
        additions.push({ text, index: next + offset });
      }
    }

    next += chunk.value.length;
  }

  return excludeMovedLines(additions, removals);
}

function excludeMovedLines(additions, removals) {
  const removedCounts = new Map();
  const movedCounts = new Map();
  const added = [];
  const anchors = [];

  for (const { text } of removals) removedCounts.set(text, (removedCounts.get(text) ?? 0) + 1);

  for (const { text, index } of additions) {
    const moved = movedCounts.get(text) ?? 0;

    if (moved < (removedCounts.get(text) ?? 0)) movedCounts.set(text, moved + 1);
    else if (text) added.push(index);
  }

  for (const { text, anchor } of removals) {
    const moved = movedCounts.get(text) ?? 0;

    if (moved > 0) movedCounts.set(text, moved - 1);
    else anchors.push(anchor);
  }

  return { added, anchors };
}

export function changedLines(before, after) {
  const edits = editedIndices(before.split(/\r?\n/), after.split(/\r?\n/));

  return {
    text: after,
    touched: new Set(edits.added.map((index) => index + 1)),
    deletionAnchors: new Set(edits.anchors.map((index) => index + 1)),
  };
}

export function projectedEdit(change, text, phase, replaceAll) {
  if (change.created) {
    const result = phase === "pre" ? change.content : text;

    return {
      text: result,
      touched: new Set(result.split(/\r?\n/).map((_, index) => index + 1)),
      deletionAnchors: new Set(),
    };
  }

  if (change.hunks) {
    let lines = text.split(/\r?\n/);
    const touched = new Set();
    const deletionAnchors = new Set();
    let cursor = 0;

    for (const hunk of change.hunks) {
      const before = hunk.rows.filter((row) => row.kind !== "+").map((row) => row.text);
      const after = hunk.rows.filter((row) => row.kind !== "-").map((row) => row.text);
      const source = phase === "pre" ? before : after;
      const at = locate(lines, source, hunk, cursor);

      cursor = at + after.length;

      const edits = editedIndices(before, after);

      if (phase === "pre") {
        const shift = after.length - before.length;

        for (const set of [touched, deletionAnchors]) {
          const moved = Array.from(set).filter((line) => line > at + before.length);

          for (const line of moved) set.delete(line);

          for (const line of moved) set.add(line + shift);
        }
      }

      for (const index of edits.anchors) {
        deletionAnchors.add(at + index + 1);
      }

      for (const index of edits.added) touched.add(at + index + 1);

      if (phase === "pre") lines.splice(at, before.length, ...after);
    }

    return { text: lines.join("\n"), touched, deletionAnchors };
  }

  if (change.insertLine !== undefined) {
    const lines = text.split(/\r?\n/);
    const inserted = change.after.split(/\r?\n/);
    const at = change.insertLine;

    if (at > lines.length - (phase === "post" ? inserted.length : 0)) {
      throw new Error("insertion line is outside the file");
    }

    if (phase === "post" && !inserted.every((line, index) => lines[at + index] === line)) {
      throw new Error("inserted text does not match the written file");
    }

    if (phase === "pre") lines.splice(at, 0, ...inserted);

    return {
      text: lines.join("\n"),
      touched: new Set(inserted.map((_, index) => at + index + 1)),
      deletionAnchors: new Set(),
    };
  }

  const before = change.before;
  const after = change.after;

  if (phase === "pre" && replaceAll !== undefined) {
    const normalize = (value) => value.replaceAll("\r\n", "\n");
    const source = normalize(text);
    const search = normalize(before);
    const parts = search ? source.split(search) : [source];

    // Let the host validate ambiguous edits and perform any fuzzy matching.
    if (parts.length === 1 || (parts.length > 2 && !replaceAll)) {
      throw new Error("edit context must identify the requested locations exactly");
    }

    // Blocking compares finding counts in the original and proposed text; only
    // post-edit advice needs precise line attribution for whole-file snapshots.
    return { text: parts.join(normalize(after)), touched: new Set(), deletionAnchors: new Set() };
  }

  const fragment = phase === "pre" ? before : after;

  if (fragment.length === 0) throw new Error("edit has no matching context");

  const start = text.indexOf(fragment);

  if (start < 0 || text.indexOf(fragment, start + 1) >= 0) {
    throw new Error("edit context must identify exactly one location");
  }

  const line = text.slice(0, start).split("\n").length;

  const edits = editedIndices(before.split(/\r?\n/), after.split(/\r?\n/));
  const touched = new Set(edits.added.map((index) => line + index));
  const deletionAnchors = new Set(edits.anchors.map((index) => line + index));

  return {
    text: phase === "pre" ? text.slice(0, start) + after + text.slice(start + before.length) : text,
    touched,
    deletionAnchors,
  };
}

export function maskNonCode(text, { jsx = false } = {}) {
  const output = text.split("");
  const stack = [{ type: "code", expression: true, depth: 0 }];

  function jsxStarts(index) {
    if (!jsx || !/[A-Za-z/>]/.test(text[index + 1] ?? "")) return false;

    GENERIC_ARROW_START.lastIndex = index;

    return !GENERIC_ARROW_START.test(text);
  }

  function hide(index) {
    if (text[index] !== "\n") output[index] = " ";
  }

  for (let index = 0; index < text.length; index++) {
    const frame = stack.at(-1);
    const char = text[index];
    const next = text[index + 1];

    if (frame.type === "jsxText") {
      if (char === "{") {
        hide(index);
        stack.push({ type: "code", expression: true, depth: 1 });
      } else if (char === "<" && jsxStarts(index)) {
        hide(index);
        stack.push({ type: "jsxTag", closing: next === "/", quote: null, last: "" });
      } else {
        hide(index);
      }
    } else if (frame.type === "jsxTag") {
      hide(index);

      if (frame.quote) {
        if (char === "\\") {
          if (next) hide(++index);
        } else if (char === frame.quote) frame.quote = null;
      } else if (char === "'" || char === '"') {
        frame.quote = char;
      } else if (char === "{") {
        stack.push({ type: "code", expression: true, depth: 1 });
      } else if (char === ">") {
        stack.pop();
        const parent = stack.at(-1);

        if (frame.closing) parent.depth--;
        else if (frame.last !== "/") parent.depth++;

        if (parent.depth === 0) {
          stack.pop();
          stack.at(-1).expression = false;
        }
      } else if (!/\s/.test(char)) {
        frame.last = char;
      }
    } else if (frame.type === "line") {
      hide(index);

      if (char === "\n") stack.pop();
    } else if (frame.type === "block") {
      hide(index);

      if (char === "*" && next === "/") {
        hide(++index);
        stack.pop();
      }
    } else if (frame.type === "string" || frame.type === "regex") {
      hide(index);

      if (char === "\\") {
        if (next) hide(++index);
      } else if (frame.type === "regex" && char === "[") {
        frame.inClass = true;
      } else if (frame.type === "regex" && char === "]") {
        frame.inClass = false;
      } else if (char === frame.quote && !frame.inClass) {
        stack.pop();
        stack.at(-1).expression = false;
      }
    } else if (frame.type === "template") {
      hide(index);

      if (char === "\\") {
        if (next) hide(++index);
      } else if (char === "`") {
        stack.pop();
        stack.at(-1).expression = false;
      } else if (char === "$" && next === "{") {
        hide(++index);
        stack.push({ type: "code", expression: true, depth: 1 });
      }
    } else if (char === "/" && (next === "/" || next === "*")) {
      hide(index);
      hide(++index);
      stack.push({ type: next === "/" ? "line" : "block" });
    } else if (char === "/" && frame.expression) {
      hide(index);
      stack.push({ type: "regex", quote: "/", inClass: false });
    } else if (char === "'" || char === '"') {
      hide(index);
      stack.push({ type: "string", quote: char });
    } else if (char === "`") {
      hide(index);
      stack.push({ type: "template" });
    } else if (char === "<" && frame.expression && jsxStarts(index)) {
      hide(index);
      stack.push({ type: "jsxText", depth: 0 });
      stack.push({ type: "jsxTag", closing: false, quote: null, last: "" });
    } else if (char === "}" && frame.depth > 0 && --frame.depth === 0) {
      hide(index);
      stack.pop();
    } else if (char === "{" && frame.depth > 0) {
      frame.depth++;
      frame.expression = true;
    } else if (/[A-Za-z_$\d]/.test(char)) {
      let end = index + 1;

      while (end < text.length && /[\w$]/.test(text[end])) end++;

      const token = frame.member ? "" : text.slice(index, end);
      frame.expression =
        /^(?:return|throw|case|yield|await|typeof|void|delete|instanceof|in|of|new|else|do)$/.test(
          token,
        );
      frame.header = /^(?:if|while|for|with)$/.test(token);
      frame.member = false;
      index = end - 1;
    } else if (!/\s/.test(char)) {
      // A `/` after the `)` of a control-flow header starts a regex statement, not division.
      if (char === "(") (frame.parens ??= []).push(frame.header === true);

      frame.expression = char === ")" ? frame.parens?.pop() === true : !/[\]}]/.test(char);
      frame.header = false;
      frame.member = char === ".";
    }
  }

  return output.join("");
}

async function isExistingGeneratedFile(file) {
  let metadata;

  try {
    metadata = await lstat(file);
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }

  if (metadata.isSymbolicLink()) return true;

  if (!metadata.isFile()) return false;

  const handle = await open(file, "r");

  try {
    const buffer = Buffer.alloc(2048);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);

    return isGeneratedSource(buffer.toString("utf8", 0, bytesRead));
  } finally {
    await handle.close();
  }
}

/**
 * @param {object} input
 * @param {{ originals?: ReadonlyMap<string, string> }} [options]
 */
export async function guard(input, { originals } = {}) {
  if (!input || typeof input.cwd !== "string" || typeof input.toolName !== "string") {
    throw new Error("invalid preToolUse payload");
  }

  const cwd = path.resolve(input.cwd);
  const changes = proposedChanges(input.toolName, input.toolArgs);
  const findings = [];

  for (const change of changes) {
    const file = path.resolve(cwd, change.file);
    const sourceFile = path.resolve(cwd, change.sourceFile);

    if (!(await isSafeWorkspaceFile(file, cwd)) || !(await isSafeWorkspaceFile(sourceFile, cwd)))
      continue;

    if (await isExistingGeneratedFile(sourceFile)) continue;

    const snapshot = originals?.get(sourceFile);

    if (originals && snapshot === undefined) continue;

    const original = snapshot ?? (change.created ? "" : await readFile(sourceFile, "utf8"));

    const replaceAll =
      originals && input.toolName === "edit" ? input.toolArgs.replaceAll : undefined;

    const { text, touched } = projectedEdit(change, original, "pre", replaceAll);

    if (change.created && isGeneratedSource(text)) continue;

    const relative = path.relative(cwd, file).split(path.sep).join("/");
    const previous = new Map();

    if (original) {
      for (const finding of scanBlockedText(
        maskNonCode(original, { jsx: SOURCE_WITH_JSX.test(file) }),
        relative,
      )) {
        const key = `${finding.pattern}:${finding.excerpt}`;
        previous.set(key, (previous.get(key) ?? 0) + 1);
      }
    }

    const candidates = scanBlockedText(
      maskNonCode(text, { jsx: SOURCE_WITH_JSX.test(file) }),
      relative,
    );

    candidates.sort(
      (left, right) => Number(touched.has(left.line)) - Number(touched.has(right.line)),
    );

    for (const finding of candidates) {
      const key = `${finding.pattern}:${finding.excerpt}`;
      const count = previous.get(key) ?? 0;

      if (count > 0) previous.set(key, count - 1);
      else findings.push(finding);
    }
  }

  if (findings.length === 0) return {};

  const details = findings
    .slice(0, 3)
    .map((finding) => `${finding.file} [${finding.pattern}]: ${finding.remediation}`);

  const remainder = findings.length > 3 ? ` (${findings.length - 3} more)` : "";

  return {
    permissionDecision: "deny",
    permissionDecisionReason: `Anti-Slop rejected new code: ${details.join(" ")}${remainder} Use the anti-slop skill for guidance.`,
  };
}

async function main() {
  let payload = "";

  for await (const chunk of process.stdin) payload += chunk;
  process.stdout.write(`${JSON.stringify(await guard(JSON.parse(payload)))}\n`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(
      `anti-slop hook failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
}
