import test from "node:test";
import assert from "node:assert/strict";
import { buildCommand } from "../src/cmd.mjs";

test("module exports buildCommand", () => {
  assert.equal(typeof buildCommand, "function");
});
