// Optional CLI command handlers for `ske list`, `add`, `remove`, and `capabilities`.
// Node >=18, ESM, zero runtime dependencies.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import {
  addSkillPack,
  formatAddReport,
  formatRemoveReport,
  formatSkillPacksList,
  listSkillPacks,
  removeSkillPack,
} from "../extensions.mjs";
import { formatCapabilitiesTable, loadRegistry, REGISTRY_PATH, SCHEMA_PATH } from "../registry.mjs";
import { extractPackAndRoot, extractRootArg, resolveOptionWithError } from "./cli-args.mjs";

export function runCapabilities(args, defaultRoot) {
  const strict = args.includes("--strict");
  const asJson = args.includes("--json");
  const manifestPath = join(defaultRoot, REGISTRY_PATH);
  if (!existsSync(manifestPath) && !strict) {
    const note = `Optional capability registry not configured. Create ${REGISTRY_PATH} only when maintaining custom registered skills under .agents/skills/.`;
    if (asJson) {
      emitJsonResult({
        ok: true,
        status: "not_configured",
        manifestPresent: false,
        schema: SCHEMA_PATH,
        count: 0,
        capabilities: [],
        warnings: [],
        errors: [],
        note,
      });
    } else {
      console.log(`capabilities: N/A — no ${REGISTRY_PATH} manifest yet`);
      console.log(`Note: ${note}`);
    }
    return 0;
  }
  const result = loadRegistry(defaultRoot);
  if (!result.ok) {
    if (asJson) {
      emitJsonError("CAPABILITIES_INVALID", result.errors[0] || "Capability registry validation failed.", {
        schema: SCHEMA_PATH,
        errors: result.errors,
        warnings: [],
      });
    } else {
      for (const err of result.errors) console.error(`ERROR: ${err}`);
      console.error(`capabilities FAILED: ${result.errors.length} error(s)`);
    }
    return 1;
  }
  if (asJson) {
    emitJsonResult({ ok: true, schema: SCHEMA_PATH, count: result.capabilities.length, capabilities: result.capabilities, warnings: [], errors: [] });
  } else {
    console.log(formatCapabilitiesTable(result.capabilities));
    console.log(`\ncapabilities OK: ${result.capabilities.length} registered`);
  }
  return 0;
}

export function runListCli(args, defaultRoot) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot, ["--category", "--kind"]);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
    else console.error(`list ERROR: ${rootRes.error}`);
    return 2;
  }
  const kindOpt = resolveOptionWithError(args, "--kind");
  if (kindOpt.error) {
    const msg = `${kindOpt.error} Valid kinds: skill-pack, project-profile, all.`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--kind" });
    else console.error(`list ERROR: ${msg}`);
    return 2;
  }
  const catOpt = resolveOptionWithError(args, "--category");
  if (catOpt.error) {
    const msg = `${catOpt.error} Example: --category quality`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--category" });
    else console.error(`list ERROR: ${msg}`);
    return 2;
  }
  const result = listSkillPacks(rootRes.root, {
    kind: kindOpt.present ? kindOpt.value : "all",
    category: catOpt.present ? catOpt.value : null,
    installedOnly: args.includes("--installed"),
  });
  if (asJson) {
    emitJsonResult(result);
  } else if (!result.ok) {
    console.error(formatSkillPacksList(result));
  } else {
    console.log(formatSkillPacksList(result));
  }
  return result.exitCode;
}

export function runAddCli(args, defaultRoot) {
  const asJson = args.includes("--json");
  const parsed = extractPackAndRoot(args, defaultRoot);
  if (!parsed.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", parsed.error);
    else console.error(`add ERROR: ${parsed.error}`);
    return 2;
  }
  if (!parsed.packId) {
    const msg = "missing required <pack-id>.";
    if (asJson) emitJsonError("MISSING_REQUIRED_ARG", msg);
    else {
      console.error(`add ERROR: ${msg}`);
      console.error("Usage: ske add <pack-id> [root] [--root <dir>] [--dry-run] [--replace] [--force] [--json]");
    }
    return 2;
  }
  const result = addSkillPack(parsed.root, parsed.packId, {
    dryRun: args.includes("--dry-run"),
    replace: args.includes("--replace"),
    force: args.includes("--force"),
  });
  if (asJson) {
    emitJsonResult(result);
  } else if (!result.ok) {
    console.error(formatAddReport(result));
  } else {
    console.log(formatAddReport(result));
  }
  return result.exitCode;
}

export function runRemoveCli(args, defaultRoot) {
  const asJson = args.includes("--json");
  const parsed = extractPackAndRoot(args, defaultRoot);
  if (!parsed.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", parsed.error);
    else console.error(`remove ERROR: ${parsed.error}`);
    return 2;
  }
  if (!parsed.packId) {
    const msg = "missing required <pack-id>.";
    if (asJson) emitJsonError("MISSING_REQUIRED_ARG", msg);
    else {
      console.error(`remove ERROR: ${msg}`);
      console.error("Usage: ske remove <pack-id> [root] [--root <dir>] [--dry-run] [--force] [--json]");
    }
    return 2;
  }
  const result = removeSkillPack(parsed.root, parsed.packId, {
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
  });
  if (asJson) {
    emitJsonResult(result);
  } else if (!result.ok) {
    console.error(formatRemoveReport(result));
  } else {
    console.log(formatRemoveReport(result));
  }
  return result.exitCode;
}
