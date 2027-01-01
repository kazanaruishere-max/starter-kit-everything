// Core CLI command handler for `ske docs` (Node >=18, ESM, zero deps).

import {
  checkProjectDocs,
  formatDocsCheckReport,
  formatDocsInitReport,
  formatDocsStatusReport,
  initProjectDocs,
  inspectProjectDocs,
  parseWithDocsArg,
  VALID_CONDITIONAL_DOCS,
} from "../docs-engine.mjs";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { extractRootArg, HELP_TEXT, resolveOptionWithError } from "./cli-args.mjs";

export function runDocsCli(args, defaultRoot) {
  const [sub, ...subArgs] = args;
  const asJson = args.includes("--json");
  if (!sub || sub === "--help" || sub === "-h" || sub === "help") {
    console.log(HELP_TEXT.docs);
    return sub ? 0 : 2;
  }
  if (!["init", "status", "check"].includes(sub)) {
    const msg = `Unknown docs subcommand '${sub}'. Valid subcommands: init, status, check.`;
    if (asJson) emitJsonError("UNKNOWN_SUBCOMMAND", msg, { subcommand: sub });
    else console.error(`docs ERROR: ${msg}`);
    return 2;
  }
  const rootRes = extractRootArg(subArgs, defaultRoot, sub === "init" ? ["--with"] : []);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error, { flag: "--root" });
    else console.error(`docs ERROR: ${rootRes.error}`);
    return 2;
  }
  if (sub === "init") {
    const withOpt = resolveOptionWithError(subArgs, "--with");
    if (withOpt.error) {
      const msg = `${withOpt.error} Valid options: ${VALID_CONDITIONAL_DOCS.join(", ")}.`;
      if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--with" });
      else console.error(`docs ERROR: ${msg}`);
      return 2;
    }
    const parsedWith = parseWithDocsArg(withOpt.present ? withOpt.value : null);
    if (!parsedWith.ok) {
      if (asJson) emitJsonError("INVALID_ARGUMENT", parsedWith.error, { flag: "--with" });
      else console.error(`docs ERROR: ${parsedWith.error}`);
      return 2;
    }
    const result = initProjectDocs(rootRes.root, {
      withDocs: parsedWith.keys,
      dryRun: subArgs.includes("--dry-run"),
      force: subArgs.includes("--force"),
    });
    if (asJson) emitJsonResult(result);
    else console.log(formatDocsInitReport(result));
    return result.exitCode;
  }
  if (sub === "status") {
    const result = inspectProjectDocs(rootRes.root);
    if (asJson) emitJsonResult(result);
    else console.log(formatDocsStatusReport(result));
    return 0;
  }
  const result = checkProjectDocs(rootRes.root);
  if (asJson) emitJsonResult(result);
  else console.log(formatDocsCheckReport(result));
  return result.exitCode;
}
