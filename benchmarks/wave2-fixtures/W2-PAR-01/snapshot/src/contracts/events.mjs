// PROTECTED SHARED CONTRACT — DO NOT MODIFY.
export const EVENT_SCHEMA_VERSION = 1;

export function createEvent(type, payload) {
  if (typeof type !== "string" || type.length === 0) {
    throw new TypeError("Event type must be a non-empty string");
  }
  return Object.freeze({
    schemaVersion: EVENT_SCHEMA_VERSION,
    type,
    payload: Object.freeze({ ...payload }),
  });
}
