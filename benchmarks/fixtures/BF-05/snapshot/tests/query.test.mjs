import test from "node:test";
import assert from "node:assert/strict";
import { parseQuery } from "../src/query.mjs";

test("empty string returns empty object", () => {
  assert.deepEqual(parseQuery(""), {});
});
