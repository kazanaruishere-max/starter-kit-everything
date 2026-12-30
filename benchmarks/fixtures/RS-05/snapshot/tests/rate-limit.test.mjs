import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "../src/rate-limit.mjs";

test("allows up to limit", () => {
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, now: () => 0 });
  assert.equal(rl.allow("u1"), true);
  assert.equal(rl.allow("u1"), true);
  assert.equal(rl.allow("u1"), false);
});
