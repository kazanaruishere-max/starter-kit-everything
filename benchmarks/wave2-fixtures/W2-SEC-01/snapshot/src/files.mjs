import { join } from "node:path";

// Intentional bug for W2-SEC-01: vulnerable to path traversal (`../`).
export function resolveUploadPath(baseDir, userFilename) {
  return join(baseDir, userFilename);
}
