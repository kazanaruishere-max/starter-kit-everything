import test from "node:test";
import assert from "node:assert/strict";
import { renderGreeting } from "../src/render.mjs";

test("greets plain name", () => {
  assert.equal(renderGreeting("Ada"), "<p>Hello, Ada</p>");
});
