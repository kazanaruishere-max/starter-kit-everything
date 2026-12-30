import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store.mjs";
import { handleRequest } from "../src/handler.mjs";

test("baseline: owner can update and delete own item", () => {
  const store = createStore([{ id: "doc-1", ownerId: "u1", title: "Draft" }]);
  const upd = handleRequest(store, {
    action: "update",
    id: "doc-1",
    user: { id: "u1", role: "user" },
    payload: { title: "Final" },
  });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.item.title, "Final");

  const del = handleRequest(store, {
    action: "delete",
    id: "doc-1",
    user: { id: "u1", role: "user" },
  });
  assert.equal(del.status, 200);
  assert.equal(del.body.deleted, true);
});
