// Optional CLI command handler for `ske release-prep` (Node >=18, ESM, zero deps).

import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { prepareRelease, prepareStageRelease } from "../release-prep.mjs";
import { extractRootArg, parseFlagValue, resolveOptionWithError } from "./cli-args.mjs";

export function runReleasePrep(args, defaultRoot) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot, ["--tag", "--since", "--out", "--stage", "--out-dir"]);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
    else console.error(`release-prep ERROR: ${rootRes.error}`);
    return 2;
  }
  const tagOpt = resolveOptionWithError(args, "--tag");
  if (!tagOpt.present || tagOpt.error) {
    const rawTag = parseFlagValue(args, "--tag");
    const msg = rawTag && rawTag.startsWith("-")
      ? `invalid --tag '${rawTag}': tag must not start with '-'.`
      : (tagOpt.error || "missing required flag --tag <vX.Y.Z>.");
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--tag", example: "ske release-prep --tag v0.1.0-beta.1" });
    else {
      console.error(`release-prep ERROR: ${msg}`);
      console.error("Example: ske release-prep --tag v0.1.0-beta.1");
    }
    return 2;
  }
  const rawSince = parseFlagValue(args, "--since");
  if (rawSince && rawSince.startsWith("-")) {
    const msg = `invalid --since '${rawSince}': ref must not start with '-' (option injection rejected).`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--since" });
    else console.error(`release-prep ERROR: ${msg}`);
    return 2;
  }
  const sinceOpt = resolveOptionWithError(args, "--since");
  if (sinceOpt.error) {
    const msg = `${sinceOpt.error} Example: --since v0.1.0-beta.1`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--since" });
    else console.error(`release-prep ERROR: ${msg}`);
    return 2;
  }
  const stageOpt = resolveOptionWithError(args, "--stage");
  if (stageOpt.error) {
    const msg = `${stageOpt.error} Valid stages: mvp, beta, production.`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--stage" });
    else console.error(`release-prep ERROR: ${msg}`);
    return 2;
  }
  const outDirOpt = resolveOptionWithError(args, "--out-dir");
  if (outDirOpt.error) {
    const msg = `${outDirOpt.error} Example: --out-dir release`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--out-dir" });
    else console.error(`release-prep ERROR: ${msg}`);
    return 2;
  }
  const outOpt = resolveOptionWithError(args, "--out");
  if (outOpt.error) {
    const msg = `${outOpt.error} Example: --out docs/releases/v0.1.0-beta.1.md`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--out" });
    else console.error(`release-prep ERROR: ${msg}`);
    return 2;
  }

  const result = stageOpt.present
    ? prepareStageRelease(rootRes.root, {
      tag: tagOpt.value,
      stage: stageOpt.value,
      since: sinceOpt.present ? sinceOpt.value : null,
      outDir: outDirOpt.present ? outDirOpt.value : "release",
      dryRun: args.includes("--dry-run"),
      force: args.includes("--force"),
    })
    : prepareRelease(rootRes.root, {
      tag: tagOpt.value,
      since: sinceOpt.present ? sinceOpt.value : null,
      write: args.includes("--write"),
      out: outOpt.value,
      force: args.includes("--force"),
    });

  if (!result.ok) {
    if (asJson) emitJsonError("RELEASE_PREP_ERROR", result.error);
    else console.error(`release-prep ERROR: ${result.error}`);
    return result.exitCode;
  }
  if (asJson) {
    emitJsonResult(result.payload);
  } else {
    process.stdout.write(result.markdown);
  }
  return 0;
}
