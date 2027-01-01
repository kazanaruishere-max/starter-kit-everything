// Core CLI command handlers for `ske guard`, `preflight`, `ci`, `e2e`, and `mcp`.
// Node >=18, ESM, zero runtime dependencies.

import { formatCiReport, generateCiWorkflows, VALID_CD_TARGETS } from "../ci-templates.mjs";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { formatE2eReport, runE2e } from "../e2e.mjs";
import { evaluateGuard, formatGuardReport } from "../governance.mjs";
import { startMcpServer } from "../mcp-server.mjs";
import { evaluatePreflight, formatPreflightReport } from "../preflight.mjs";
import { extractRootArg, resolveOptionWithError } from "./cli-args.mjs";

export function runGuard(args, defaultRoot) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot, ["--packet", "--base", "--domain", "--approval-note"]);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
    else console.error(`guard ERROR: ${rootRes.error}`);
    return 2;
  }
  const packetOpt = resolveOptionWithError(args, "--packet");
  if (!packetOpt.present || packetOpt.error) {
    const cause = packetOpt.error
      ? packetOpt.error
      : "missing required flag --packet <path-to-packet.json>.";
    if (asJson) {
      emitJsonError("MISSING_REQUIRED_FLAG", cause, {
        flag: "--packet",
        example: "ske guard --packet task-packet.json --base HEAD~1",
      });
    } else {
      console.error(`guard ERROR: ${cause}`);
      console.error("Why: ske guard enforces allowedPaths, forbiddenPaths, protected branches, and risk tiers against a TaskPacket JSON contract.");
      console.error("Example: ske guard --packet task-packet.json --base HEAD~1");
      console.error("Template: docs/project/task-packet-template.md");
    }
    return 2;
  }
  const packetPath = packetOpt.value;
  const baseOpt = resolveOptionWithError(args, "--base");
  if (baseOpt.error) {
    const msg = `${baseOpt.error} Example: --base HEAD~1`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--base" });
    else console.error(`guard ERROR: ${msg}`);
    return 2;
  }
  const domainOpt = resolveOptionWithError(args, "--domain");
  if (domainOpt.error) {
    const msg = `${domainOpt.error} Example: --domain robotics`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--domain" });
    else console.error(`guard ERROR: ${msg}`);
    return 2;
  }
  const approveTierC = args.includes("--approve-tier-c");
  const noteOpt = resolveOptionWithError(args, "--approval-note");
  if (noteOpt.error) {
    const msg = `${noteOpt.error} Example: --approval-note "approved by human reviewer"`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--approval-note" });
    else console.error(`guard ERROR: ${msg}`);
    return 2;
  }
  const allowProtectedBranch = args.includes("--allow-protected-branch");
  const result = evaluateGuard(rootRes.root, {
    packetPath,
    baseCommit: baseOpt.present ? baseOpt.value : null,
    approveTierC,
    approvalNote: noteOpt.present ? noteOpt.value : null,
    allowProtectedBranch,
    domainProfile: domainOpt.present ? domainOpt.value : null,
  });
  if (asJson) {
    emitJsonResult(result);
  } else {
    console.log(formatGuardReport(result));
  }
  return result.ok ? 0 : 1;
}

export function runPreflight(args, defaultRoot) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot, ["--file"]);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
    else console.error(`preflight ERROR: ${rootRes.error}`);
    return 2;
  }
  const fileOpt = resolveOptionWithError(args, "--file");
  if (fileOpt.error) {
    const msg = `${fileOpt.error} Example: --file .handoff/DISCOVERY.md`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--file" });
    else console.error(`preflight ERROR: ${msg}`);
    return 2;
  }
  const file = fileOpt.value;
  const strict = args.includes("--strict");
  const result = evaluatePreflight(rootRes.root, { file: file ?? null, strict });
  if (asJson) {
    emitJsonResult(result);
  } else {
    console.log(formatPreflightReport(result));
  }
  return result.exitCode;
}

export function runCiCli(args, defaultRoot) {
  const asJson = args.includes("--json");
  const knownFlags = new Set(["--dry-run", "--force", "--json", "--cd", "--root"]);
  for (const a of args) {
    if (!a.startsWith("-")) continue;
    const base = a.includes("=") ? a.slice(0, a.indexOf("=")) : a;
    if (!knownFlags.has(base)) {
      const msg = `unknown option '${a}'. Run 'ske ci --help' for usage.`;
      if (asJson) emitJsonError("UNKNOWN_OPTION", msg, { option: a });
      else console.error(`ci ERROR: ${msg}`);
      return 2;
    }
  }
  const rootRes = extractRootArg(args, defaultRoot, ["--cd"]);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
    else console.error(`ci ERROR: ${rootRes.error}`);
    return 2;
  }
  const cdOpt = resolveOptionWithError(args, "--cd");
  if (cdOpt.error) {
    const msg = `${cdOpt.error} Valid options: ${VALID_CD_TARGETS.join(", ")}.`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--cd" });
    else console.error(`ci ERROR: ${msg}`);
    return 2;
  }
  const result = generateCiWorkflows(rootRes.root, {
    cd: cdOpt.present ? cdOpt.value : "none",
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
  });
  if (asJson) {
    emitJsonResult(result);
  } else if (!result.ok) {
    console.error(formatCiReport(result));
  } else {
    console.log(formatCiReport(result));
  }
  return result.exitCode;
}

export async function runE2eCli(args, defaultRoot) {
  const asJson = args.includes("--json");
  const cmdOpt = resolveOptionWithError(args, "--cmd");
  if (cmdOpt.error) {
    const msg = `${cmdOpt.error} Example: --cmd "npm test"`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--cmd" });
    else console.error(`e2e ERROR: ${msg}`);
    return 2;
  }
  const timeoutOpt = resolveOptionWithError(args, "--timeout");
  if (timeoutOpt.error) {
    const msg = `${timeoutOpt.error} Example: --timeout 60000`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--timeout" });
    else console.error(`e2e ERROR: ${msg}`);
    return 2;
  }
  const timeoutMs = timeoutOpt.present ? Number(timeoutOpt.value) : 120000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    const msg = `Invalid --timeout value '${timeoutOpt.value}': must be a positive integer (ms).`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--timeout" });
    else console.error(msg);
    return 2;
  }
  const result = await runE2e(defaultRoot, { cmd: cmdOpt.present ? cmdOpt.value : undefined, timeoutMs });
  if (asJson) {
    emitJsonResult(result);
  } else {
    console.log(formatE2eReport(result));
  }
  return result.exitCode;
}

export function runMcpCli(args, defaultRoot) {
  const rootRes = extractRootArg(args, defaultRoot);
  if (!rootRes.ok) {
    console.error(`mcp ERROR: ${rootRes.error}`);
    return 2;
  }
  startMcpServer(rootRes.root);
  return undefined;
}
