// Isolated CLI command handler for `ske init` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { resolve } from "node:path";
import { formatCiReport, generateCiWorkflows, VALID_CD_TARGETS } from "../ci-templates.mjs";
import { formatInitReport, initProject, resolveProfileAndPreset } from "../init.mjs";

export function parseInitArgs(args) {
  let profile = null;
  let profileProvided = false;
  let profileError = null;
  let preset = null;
  let presetProvided = false;
  let presetError = null;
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
    } else if (a === "--profile") {
      profileProvided = true;
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        profileError = "Missing value for --profile. Valid profiles: hackathon, standard, robotics.";
        consumed.add(i);
      } else {
        profile = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--profile=")) {
      profileProvided = true;
      profile = a.slice("--profile=".length);
      consumed.add(i);
    } else if (a === "--preset") {
      presetProvided = true;
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        presetError = "Missing value for --preset. Valid presets: minimal, standard, robotics.";
        consumed.add(i);
      } else {
        preset = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--preset=")) {
      presetProvided = true;
      preset = a.slice("--preset=".length);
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

  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  return {
    targetDir: positional ? resolve(positional) : process.cwd(),
    profile,
    profileProvided,
    profileError,
    preset,
    presetProvided,
    presetError,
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
  let argErr = parsed.profileError || parsed.presetError || parsed.modeError || parsed.cdError;
  let isUsageError = Boolean(parsed.cdError);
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
        error: argErr,
        profile: parsed.profile ?? "standard",
        preset: parsed.preset ?? "standard",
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

  if (parsed.presetProvided) {
    const mapped = resolveProfileAndPreset({ preset: parsed.preset });
    const hint = mapped.ok ? ` (use --profile ${mapped.profile})` : "";
    console.error(`DEPRECATION: --preset is a deprecated alias for --profile${hint}.`);
  }

  const result = initProject(parsed.targetDir, {
    profile: parsed.profileProvided ? parsed.profile : null,
    preset: parsed.presetProvided ? parsed.preset : null,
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
  return result.ok ? 0 : result.conflict ? 2 : 1;
}
