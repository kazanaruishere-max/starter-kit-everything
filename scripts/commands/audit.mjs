// Core CLI command handler for `ske audit` (Node >=18, ESM, zero deps).

import {
  auditProject,
  filterAuditResultBySeverity,
  formatAuditReport,
  formatAuditSummaryReport,
  summarizeAuditResult,
  VALID_AUDIT_SEVERITIES,
} from "../intel/audit.mjs";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { resolveOptionWithError } from "./cli-args.mjs";

export function runAudit(args, defaultRoot) {
  const asJson = args.includes("--json");
  const domainOpt = resolveOptionWithError(args, "--domain");
  if (domainOpt.error) {
    const msg = `${domainOpt.error} Example: --domain robotics`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--domain" });
    else console.error(`audit ERROR: ${msg}`);
    return 2;
  }
  const severityOpt = resolveOptionWithError(args, "--severity");
  if (severityOpt.error) {
    const msg = `${severityOpt.error} Valid values: ${VALID_AUDIT_SEVERITIES.join(", ")}.`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--severity" });
    else console.error(`audit ERROR: ${msg}`);
    return 2;
  }
  if (severityOpt.present && !VALID_AUDIT_SEVERITIES.includes(severityOpt.value)) {
    const msg = `invalid --severity '${severityOpt.value}'. Valid values: ${VALID_AUDIT_SEVERITIES.join(", ")}.`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--severity" });
    else console.error(`audit ERROR: ${msg}`);
    return 2;
  }
  const strict = args.includes("--strict");
  const summary = args.includes("--summary");
  let result = auditProject(defaultRoot, { domainProfile: domainOpt.present ? domainOpt.value : null });
  if (severityOpt.present) {
    result = filterAuditResultBySeverity(result, severityOpt.value);
  }
  if (summary) {
    const summarized = summarizeAuditResult(result, { sampleLimit: 10 });
    if (asJson) {
      emitJsonResult(summarized);
    } else {
      console.log(formatAuditSummaryReport(summarized));
    }
  } else if (asJson) {
    emitJsonResult(result);
  } else {
    console.log(formatAuditReport(result));
  }
  if (strict && result.hasHighSeverity) return 1;
  return 0;
}
