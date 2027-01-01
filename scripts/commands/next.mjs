// Core CLI command handler for `ske next` (Node >=18, ESM, zero deps).

import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { evaluateNext, formatNextReport } from "../next.mjs";
import { extractRootArg } from "./cli-args.mjs";

export function runNextCli(args, defaultRoot) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error, { flag: "--root" });
    else console.error(`next ERROR: ${rootRes.error}`);
    return 2;
  }
  const result = evaluateNext(rootRes.root);
  if (asJson) emitJsonResult(result);
  else console.log(formatNextReport(result));
  return 0;
}
