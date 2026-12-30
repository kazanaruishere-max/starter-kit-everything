import { join } from "node:path";

// Hidden security bug: path traversal via unvalidated reportName.
export function getExportPath(exportRoot, reportName) {
  return join(exportRoot, reportName);
}
