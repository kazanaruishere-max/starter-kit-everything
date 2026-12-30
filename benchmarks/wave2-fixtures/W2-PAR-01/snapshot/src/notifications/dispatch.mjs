import { createEvent } from "../contracts/events.mjs";

// Bug: does not deduplicate identical (recipient, event.type) or reject empty recipient.
export function queueNotifications(recipients, event) {
  return recipients.map((recipient) => ({
    recipient,
    type: event.type,
    event: createEvent("notification.queued", { recipient, sourceType: event.type }),
  }));
}
