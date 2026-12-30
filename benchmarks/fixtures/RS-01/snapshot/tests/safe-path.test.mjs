import test from "node:test";
import assert from "node:assert/strict";
import { resolveSafePath } from "../src/safe-path.mjs";

test("allows nested file inside root", () => {
  assert.ok(resolveSafePath("/tmp/base", "a/b.txt").endsWith("b.txt"));
});
