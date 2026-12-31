// Shared CLI JSON output and error envelope helpers (Node >= 18, ESM, zero deps).
// Guarantees a single valid JSON document on stdout with schemaVersion: 1 and stderrBytes: 0.

export const CLI_JSON_SCHEMA_VERSION = 1;

export function emitJsonResult(payload, { write = (s) => process.stdout.write(s) } = {}) {
  const doc = payload && typeof payload === "object" && !Array.isArray(payload)
    ? (payload.schemaVersion === undefined ? { schemaVersion: CLI_JSON_SCHEMA_VERSION, ...payload } : payload)
    : { schemaVersion: CLI_JSON_SCHEMA_VERSION, value: payload };
  write(`${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}

export function emitJsonError(errorCode, message, extra = {}, { write = (s) => process.stdout.write(s) } = {}) {
  const doc = {
    ok: false,
    schemaVersion: CLI_JSON_SCHEMA_VERSION,
    errorCode: String(errorCode || "CLI_ERROR"),
    error: String(message || "Command failed."),
    ...extra,
  };
  write(`${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}
