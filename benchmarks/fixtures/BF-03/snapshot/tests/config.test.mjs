import test from "node:test";
import assert from "node:assert/strict";
import { mergeConfig } from "../src/config.mjs";

test("overrides top-level key", () => {
  assert.equal(mergeConfig({ a: 1 }, { a: 2 }).a, 2);
});
