import assert from "node:assert/strict";
import { test } from "node:test";
import { greet } from "../src/index.js";

test("greet preserves the exact client contract", () => {
  assert.equal(greet("world"), "Hello, world!");
});
