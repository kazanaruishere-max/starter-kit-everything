import test from "node:test";
import assert from "node:assert/strict";
import { formatCsvRow } from "../src/shared/csv.mjs";

test("baseline: formatCsvRow joins simple cells", () => {
  assert.equal(formatCsvRow(["a", "b", 1]), "a,b,1");
});
