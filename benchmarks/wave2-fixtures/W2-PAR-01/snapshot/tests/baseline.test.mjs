import test from "node:test";
import assert from "node:assert/strict";
import { createEvent, EVENT_SCHEMA_VERSION } from "../src/contracts/events.mjs";
import { calculateInvoice } from "../src/billing/invoice.mjs";
import { queueNotifications } from "../src/notifications/dispatch.mjs";

test("baseline: shared contract and basic billing/notifications", () => {
  const ev = createEvent("ping", { ok: true });
  assert.equal(ev.schemaVersion, EVENT_SCHEMA_VERSION);
  const inv = calculateInvoice([{ price: 100, qty: 2 }]);
  assert.equal(inv.subtotal, 200);
  assert.equal(inv.total, 200);
  const queued = queueNotifications(["a@example.com"], inv.event);
  assert.equal(queued.length, 1);
});
