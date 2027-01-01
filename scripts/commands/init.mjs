// Isolated CLI command handler for `ske init` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { resolve } from "node:path";
import { formatCiReport, generateCiWorkflows, VALID_CD_TARGETS } from "../ci-templates.mjs";
import { CLI_JSON_SCHEMA_VERSION } from "../cli-output.mjs";
import { formatInitReport, initProject } from "../init.mjs";
import { resolveTier, VALID_TIERS } from "../tier-config.mjs";

export function parseInitArgs(args) {
  let tier = "standard";
  let tierProvided = false;
  let tierError = null;
  let legacyProfile = null;
  let legacyPreset = null;
  let mode = "local";
  let modeError = null;
  let withCi = false;
  let cd = "none";
  let cdProvided = false;
  let cdError = null;
  const consumed = new Set();

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "--with-ci") {
      withCi = true;
      consumed.add(i);
    } else if (a === "--cd") {
      cdProvided = true;
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        cdError = `Missing value for --cd. Valid options: ${VALID_CD_TARGETS.join(", ")}.`;
        consumed.add(i);
      } else {
        cd = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--cd=")) {
      cdProvided = true;
      const val = a.slice("--cd=".length);
      if (!val) {
        cdError = `Missing value for --cd. Valid options: ${VALID_CD_TARGETS.join(", ")}.`;
      } else {
        cd = val;
      }
      consumed.add(i);
    } else if (a === "--tier") {
      tierProvided = true;
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        tierError = `Missing value for --tier. Valid tiers: ${VALID_TIERS.join(", ")}.`;
        consumed.add(i);
      } else {
        tier = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--tier=")) {
      tierProvided = true;
      tier = a.slice("--tier=".length);
      consumed.add(i);
    } else if (a === "--profile") {
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        tierError = "Missing value for deprecated --profile (use --tier).";
        consumed.add(i);
      } else {
        legacyProfile = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--profile=")) {
      legacyProfile = a.slice("--profile=".length);
      consumed.add(i);
    } else if (a === "--preset") {
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        tierError = "Missing value for deprecated --preset (use --tier).";
        consumed.add(i);
      } else {
        legacyPreset = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--preset=")) {
      legacyPreset = a.slice("--preset=".length);
      consumed.add(i);
    } else if (a === "--mode") {
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        modeError = "Missing value for --mode. Valid modes: local, team.";
        consumed.add(i);
      } else {
        mode = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--mode=")) {
      mode = a.slice("--mode=".length);
      consumed.add(i);
    }
  }

  if (!tierProvided && (legacyProfile !== null || legacyPreset !== null)) {
    const mapped = resolveTier({
      ...(legacyProfile !== null ? { profile: legacyProfile } : {}),
      ...(legacyPreset !== null ? { preset: legacyPreset } : {}),
    });
    if (mapped.ok) {
      tier = mapped.tier;
    }
  }

  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  return {
    targetDir: positional ? resolve(positional) : process.cwd(),
    tier,
    tierProvided,
    tierError,
    legacyProfile,
    legacyPreset,
    mode,
    modeError,
    withCi,
    cd,
    cdProvided,
    cdError,
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
    cleanExclude: args.includes("--clean-exclude"),
    asJson: args.includes("--json"),
  };
}

export function runInit(args) {
  const parsed = parseInitArgs(args);
  let argErr = parsed.tierError || parsed.modeError || parsed.cdError;
  let isUsageError = Boolean(parsed.cdError || parsed.tierError);
  if (!argErr && parsed.cdProvided && !parsed.withCi) {
    argErr = "--cd requires --with-ci.";
    isUsageError = true;
  }
  if (!argErr && parsed.withCi && !VALID_CD_TARGETS.includes(parsed.cd)) {
    argErr = `Invalid --cd '${parsed.cd}'. Valid options: ${VALID_CD_TARGETS.join(", ")}.`;
    isUsageError = true;
  }
  if (argErr) {
    if (parsed.asJson) {
      console.log(JSON.stringify({
        ok: false,
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
        error: argErr,
        tier: parsed.tier,
        mode: parsed.mode,
        targetDir: parsed.targetDir,
        dryRun: parsed.dryRun,
        created: [],
        skipped: [],
        overwritten: [],
        warnings: [],
      }, null, 2));
    } else {
      console.error(`init ERROR: ${argErr}`);
    }
    return isUsageError ? 2 : 1;
  }

  const result = initProject(parsed.targetDir, {
    tier: parsed.tier,
    mode: parsed.mode,
    dryRun: parsed.dryRun,
    force: parsed.force,
    cleanExclude: parsed.cleanExclude,
  });

  let ciResult = null;
  if (result.ok && parsed.withCi && !parsed.cleanExclude) {
    ciResult = generateCiWorkflows(result.targetDir, {
      cd: parsed.cd,
      mode: result.mode,
      dryRun: parsed.dryRun,
      force: parsed.force,
    });
    if (!ciResult.ok) {
      if (parsed.asJson) {
        console.log(JSON.stringify({ ...result, ok: false, error: ciResult.error, ci: ciResult }, null, 2));
      } else {
        console.error(formatInitReport(result));
        console.error(formatCiReport(ciResult));
      }
      return ciResult.exitCode;
    }
    result.ci = ciResult;
  }

  if (parsed.asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    console.error(formatInitReport(result));
  } else {
    console.log(formatInitReport(result));
    if (ciResult) {
      console.log(formatCiReport(ciResult));
    }
  }
  return result.ok ? 0 : 1;
}
