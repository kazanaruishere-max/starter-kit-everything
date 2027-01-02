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
  const code = String(errorCode || "CLI_ERROR");
  const msg = String(message || "Command failed.");
  const doc = {
    ok: false,
    schemaVersion: CLI_JSON_SCHEMA_VERSION,
    errorCode: code,
    error: msg,
    errorDetail: { code, message: msg },
    ...extra,
  };
  write(`${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}

export function emitUnknownFlagError(command, unknownFlag, { asJson = false, write = (s) => process.stdout.write(s) } = {}) {
  const cmdLabel = command ? `ske ${command}` : "ske";
  const message = `Unknown flag '${unknownFlag}'. Run '${cmdLabel} --help' for valid options.`;
  if (asJson) {
    const doc = {
      ok: false,
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      errorCode: "UNKNOWN_FLAG",
      error: { code: "UNKNOWN_FLAG", message },
      errorDetail: { code: "UNKNOWN_FLAG", message },
      flag: unknownFlag,
      ...(command ? { command } : {}),
    };
    write(`${JSON.stringify(doc, null, 2)}\n`);
    return doc;
  }
  console.error(`${command ? `${command} ` : ""}ERROR: ${message}`);
  return null;
}
