#!/usr/bin/env node
// SKE tooling thin CLI router (Node >=18, ESM, zero runtime dependencies).
// Dispatches Core and Optional subcommands implemented under scripts/commands/.
// Node is SKE tooling only — never a dependency of user projects.

import { emitJsonError } from "./cli-output.mjs";
import { BUILD_OUTPUT_DIRS, readPackageVersion, SKE_PACKAGE_ROOT } from "./fs-safe.mjs";

// Core commands
import { runAudit } from "./commands/audit.mjs";
import { runCheck, VALID_CHECK_MODES, validateConfigAgainstSchema } from "./commands/check.mjs";
import {
  canonicalSkillFiles,
  extractRootArg,
  failFriendly,
  GENERATED_SKILL_TARGETS,
  getLocalDirtySet,
  gitOut,
  hasHelpFlag,
  HELP_TEXT,
  isOperatorOwned,
  isPathSafeInRoot,
  loadConfig,
  MIN_NODE,
  nodeOk,
  resolveOptionWithError,
  sha256File,
  SKIP_DIRS,
  SKILLS_ROOT,
} from "./commands/cli-args.mjs";
import { runDocsCli } from "./commands/docs.mjs";
import { runCiCli, runE2eCli, runGuard, runMcpCli, runPreflight } from "./commands/governance-cli.mjs";
import { runHandoffCli } from "./commands/handoff.mjs";
import { runHooks } from "./commands/hooks.mjs";
import { runInit } from "./commands/init.mjs";
import { runAdopt, runContext, runDetect, runImpact, runScan } from "./commands/intel.mjs";
import { runNextCli } from "./commands/next.mjs";
import { runReviewCli } from "./commands/review.mjs";
import { runSecretScan } from "./commands/secret-scan.mjs";
import { runSync } from "./commands/sync.mjs";
import { runUpgrade } from "./commands/upgrade.mjs";
import { runVerifyCli } from "./commands/verify.mjs";

// Optional command modules
import { runAddCli, runCapabilities, runListCli, runRemoveCli } from "./commands/extensions-cli.mjs";
import { runReleasePrep } from "./commands/release-prep-cli.mjs";
import { runTaskCli } from "./commands/task.mjs";

export { validateConfigAgainstSchema };

function main(argv) {
  const [cmd, ...rest] = argv;
  if (!nodeOk()) {
    failFriendly(`SKE tooling needs Node.js >= ${MIN_NODE}; found v${process.versions.node}.`);
    return 2;
  }
  if (cmd === "--version" || cmd === "-v") {
    console.log(readPackageVersion(SKE_PACKAGE_ROOT));
    return 0;
  }
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(HELP_TEXT.main);
    return cmd ? 0 : 2;
  }
  if (hasHelpFlag(rest) && HELP_TEXT[cmd]) {
    console.log(HELP_TEXT[cmd]);
    return 0;
  }

  const cwdRoot = process.cwd();
  switch (cmd) {
    case "check": {
      const modeOpt = resolveOptionWithError(rest, "--mode");
      if (modeOpt.error) {
        console.error(`check ERROR: ${modeOpt.error} Valid modes: template, project.`);
        return 2;
      }
      if (modeOpt.present && !VALID_CHECK_MODES.has(modeOpt.value)) {
        console.error(`check ERROR: invalid --mode '${modeOpt.value}'. Valid modes: template, project.`);
        console.error("Example: ske check ./my-app --mode project");
        return 2;
      }
      const rootRes = extractRootArg(rest, cwdRoot, ["--mode"]);
      if (!rootRes.ok) {
        console.error(`check ERROR: ${rootRes.error}`);
        return 2;
      }
      return runCheck(rootRes.root, { mode: modeOpt.value, asJson: rest.includes("--json"), strict: rest.includes("--strict") });
    }
    case "sync": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`sync ERROR: ${rootRes.error}`);
        return 2;
      }
      return runSync(rootRes.root, {
        dryRun: rest.includes("--dry-run"),
        force: rest.includes("--force"),
        asJson,
        skillsRoot: SKILLS_ROOT,
        generatedSkillTargets: GENERATED_SKILL_TARGETS,
        canonicalSkillFiles,
        sha256File,
        isPathSafeInRoot,
      });
    }
    case "init":
      return runInit(rest);
    case "docs":
      return runDocsCli(rest, cwdRoot);
    case "next":
      return runNextCli(rest, cwdRoot);
    case "handoff":
      return runHandoffCli(rest, cwdRoot);
    case "verify":
      return runVerifyCli(rest, cwdRoot);
    case "review":
      return runReviewCli(rest, cwdRoot, { extractRootArg });
    case "task":
      return runTaskCli(rest, cwdRoot);
    case "detect": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`detect ERROR: ${rootRes.error}`);
        return 2;
      }
      return runDetect(rootRes.root, { asJson });
    }
    case "scan": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`scan ERROR: ${rootRes.error}`);
        return 2;
      }
      return runScan(rest, rootRes.root);
    }
    case "context":
      return runContext(rest, cwdRoot);
    case "capabilities": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`capabilities ERROR: ${rootRes.error}`);
        return 2;
      }
      return runCapabilities(rest, rootRes.root);
    }
    case "list":
      return runListCli(rest, cwdRoot);
    case "add":
      return runAddCli(rest, cwdRoot);
    case "remove":
      return runRemoveCli(rest, cwdRoot);
    case "ci":
      return runCiCli(rest, cwdRoot);
    case "guard":
      return runGuard(rest, cwdRoot);
    case "impact": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot, ["--files", "--base"]);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`impact ERROR: ${rootRes.error}`);
        return 2;
      }
      return runImpact(rest, rootRes.root);
    }
    case "adopt": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot, ["--domain"]);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`adopt ERROR: ${rootRes.error}`);
        return 2;
      }
      return runAdopt(rest, rootRes.root);
    }
    case "preflight":
      return runPreflight(rest, cwdRoot);
    case "secret-scan": {
      const filesOpt = resolveOptionWithError(rest, "--files");
      if (filesOpt.error) {
        console.error(`secret-scan ERROR: ${filesOpt.error} Example: --files src/a.js,src/b.js`);
        return 2;
      }
      const rootRes = extractRootArg(rest, cwdRoot, ["--files"]);
      if (!rootRes.ok) {
        console.error(`secret-scan ERROR: ${rootRes.error}`);
        return 2;
      }
      const files = filesOpt.value ? filesOpt.value.split(",").map((s) => s.trim()).filter(Boolean) : null;
      const includeBuild = rest.includes("--include-build");
      const scanSkipDirs = includeBuild
        ? new Set([...SKIP_DIRS].filter((d) => !BUILD_OUTPUT_DIRS.has(d)))
        : SKIP_DIRS;
      return runSecretScan(rootRes.root, {
        staged: rest.includes("--staged"),
        files,
        asJson: rest.includes("--json"),
        includeBuild,
        includeIgnored: rest.includes("--include-ignored"),
        skipDirs: scanSkipDirs,
      });
    }
    case "audit": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot, ["--domain", "--severity"]);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`audit ERROR: ${rootRes.error}`);
        return 2;
      }
      return runAudit(rest, rootRes.root);
    }
    case "e2e": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot, ["--cmd", "--timeout"]);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`e2e ERROR: ${rootRes.error}`);
        return 2;
      }
      runE2eCli(rest, rootRes.root)
        .then((code) => {
          if (typeof code === "number") process.exitCode = code;
        })
        .catch((err) => {
          console.error(`e2e: ERROR: ${err.message}`);
          process.exitCode = 1;
        });
      return undefined;
    }
    case "hooks": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`hooks ERROR: ${rootRes.error}`);
        return 2;
      }
      return runHooks(rootRes.root, rest.includes("--install"), { asJson });
    }
    case "upgrade": {
      const asJson = rest.includes("--json");
      const rootRes = extractRootArg(rest, cwdRoot);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`upgrade ERROR: ${rootRes.error}`);
        return 2;
      }
      return runUpgrade(rootRes.root, !rest.includes("--apply"), {
        force: rest.includes("--force"),
        asJson,
        loadConfig,
        isOperatorOwned,
        isPathSafeInRoot,
        gitOut,
        getLocalDirtySet,
      });
    }
    case "release-prep":
      return runReleasePrep(rest, cwdRoot);
    case "mcp":
      return runMcpCli(rest, cwdRoot);
    default:
      console.error(`Unknown command '${cmd}'. Run 'ske --help' to list available commands.`);
      return 2;
  }
}

const exitCode = main(process.argv.slice(2));
if (typeof exitCode === "number") process.exitCode = exitCode;
