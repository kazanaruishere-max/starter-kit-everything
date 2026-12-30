import test from "node:test";
import assert from "node:assert/strict";
import { rangesOverlap } from "../src/intervals.mjs";

test("disjoint intervals do not overlap", () => {
  assert.equal(rangesOverlap([1, 2], [4, 5]), false);
});
