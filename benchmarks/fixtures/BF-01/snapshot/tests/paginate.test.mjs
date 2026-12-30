import test from "node:test";
import assert from "node:assert/strict";
import { paginate } from "../src/paginate.mjs";

test("rejects non-array items", () => {
  assert.throws(() => paginate("nope"));
});
