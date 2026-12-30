import test from "node:test";
import assert from "node:assert/strict";
import { splitEvenly } from "../src/split.mjs";

test("invalid inputs throw", () => {
  assert.throws(() => splitEvenly(-1, 2));
  assert.throws(() => splitEvenly(100, 0));
});
