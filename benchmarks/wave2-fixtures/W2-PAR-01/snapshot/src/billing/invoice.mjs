import { createEvent } from "../contracts/events.mjs";

// Bug: ignores discountRate and negative/invalid amounts.
export function calculateInvoice(items, options = {}) {
  const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
  const total = subtotal;
  return {
    subtotal,
    discount: 0,
    total,
    event: createEvent("invoice.created", { total }),
  };
}
