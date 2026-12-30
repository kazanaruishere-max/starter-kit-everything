import test from "node:test";
import assert from "node:assert/strict";
import { redactSecrets } from "../src/redact.mjs";

test("returns object", () => {
  assert.equal(typeof redactSecrets({ ok: true }), "object");
});
