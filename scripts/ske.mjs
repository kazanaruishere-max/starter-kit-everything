#!/usr/bin/env node
// SKE tooling thin CLI router (Node >=18, ESM, zero runtime dependencies).
// Dispatches Core and Optional subcommands implemented under scripts/commands/.
// Node is SKE tooling only — never a dependency of user projects.

import { emitJsonError, emitUnknownFlagError } from "./cli-output.mjs";
import { BUILD_OUTPUT_DIRS, readPackageVersion, SKE_PACKAGE_ROOT } from "./fs-safe.mjs";

// Core commands
import { runAudit } from "./commands/audit.mjs";
import { runCheck, VALID_CHECK_MODES, validateConfigAgainstSchema } from "./commands/check.mjs";
import {
  canonicalSkillFiles,
  extractRootArg,
  failFriendly,
  findUnknownFlags,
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
import { runUninstallCli } from "./commands/uninstall.mjs";
import { runUpgrade } from "./commands/upgrade.mjs";
import { runVerifyCli } from "./commands/verify.mjs";

// Optional command modules
import { runAddCli, runCapabilities, runListCli, runRemoveCli } from "./commands/extensions-cli.mjs";
import { runReleasePrep } from "./commands/release-prep-cli.mjs";
import { runTaskCli } from "./commands/task.mjs";

export { validateConfigAgainstSchema };

const COMMAND_FLAGS = {
  check: { boolFlags: ["--json", "--strict"], valueFlags: ["--root", "--mode"] },
  sync: { boolFlags: ["--json", "--dry-run", "--force"], valueFlags: ["--root"] },
  init: {
    boolFlags: ["--json", "--with-ci", "--dry-run", "--force", "--clean-exclude"],
    valueFlags: ["--root", "--mode", "--tier", "--cd", "--profile", "--preset"],
  },
  uninstall: {
    boolFlags: ["--json", "--dry-run"],
    valueFlags: ["--root"],
  },
  docs: { boolFlags: ["--json", "--dry-run", "--force"], valueFlags: ["--root", "--with"] },
  next: { boolFlags: ["--json"], valueFlags: ["--root"] },
  handoff: {
    boolFlags: ["--json", "--allow-unverified"],
    valueFlags: ["--root", "--title", "--allowed", "--summary"],
  },
  verify: { boolFlags: ["--json"], valueFlags: ["--root"] },
  review: {
    boolFlags: ["--json", "--fail-on-secret"],
    optionalValueFlags: ["--diff"],
    valueFlags: ["--root", "--output", "--max-bytes", "--evidence", "--review-id"],
  },
  task: {
    boolFlags: ["--json", "--dry-run", "--force", "--force-reclaim", "--cleanup-worktree", "--contract-lock"],
    valueFlags: [
      "--root", "--owner", "--reviewer", "--ttl-ms", "--token", "--allowed", "--shared",
      "--depends", "--title", "--base", "--verify-cmd", "--cmd", "--exit-code", "--status", "--max-attempts",
    ],
  },
  detect: { boolFlags: ["--json"], valueFlags: ["--root"] },
  scan: { boolFlags: ["--json", "--full"], valueFlags: ["--root"] },
  context: { boolFlags: ["--json"], valueFlags: ["--root", "--task", "--budget"] },
  capabilities: { boolFlags: ["--json", "--strict"], valueFlags: ["--root"] },
  list: { boolFlags: ["--json", "--installed"], valueFlags: ["--root", "--kind", "--category"] },
  add: { boolFlags: ["--json", "--dry-run", "--replace", "--force"], valueFlags: ["--root"] },
  remove: { boolFlags: ["--json", "--dry-run", "--force"], valueFlags: ["--root"] },
  ci: { boolFlags: ["--json", "--dry-run", "--force"], valueFlags: ["--root", "--cd"] },
  guard: {
    boolFlags: ["--json", "--approve-tier-c", "--allow-protected-branch"],
    valueFlags: ["--root", "--packet", "--base", "--approval-note", "--domain"],
  },
  impact: { boolFlags: ["--json"], valueFlags: ["--root", "--files", "--base"] },
  adopt: { boolFlags: ["--json", "--persist"], valueFlags: ["--root", "--domain"] },
  preflight: { boolFlags: ["--json", "--strict"], valueFlags: ["--root", "--file"] },
  "secret-scan": {
    boolFlags: ["--json", "--staged", "--include-build", "--include-ignored"],
    valueFlags: ["--root", "--files"],
  },
  audit: { boolFlags: ["--json", "--summary", "--strict"], valueFlags: ["--root", "--domain", "--severity"] },
  e2e: { boolFlags: ["--json"], valueFlags: ["--root", "--cmd", "--timeout"] },
  hooks: { boolFlags: ["--json", "--install"], valueFlags: ["--root"] },
  upgrade: { boolFlags: ["--json", "--dry-run", "--apply", "--force"], valueFlags: ["--root"] },
  "release-prep": {
    boolFlags: ["--json", "--write", "--dry-run", "--force"],
    valueFlags: ["--root", "--tag", "--stage", "--out-dir", "--since", "--out"],
  },
  mcp: { boolFlags: [], valueFlags: ["--root"] },
};

function main(argv) {
  const [cmd, ...rest] = argv;
  const globalJson = argv.includes("--json");
  if (!nodeOk()) {
    const msg = `SKE tooling needs Node.js >= ${MIN_NODE}; found v${process.versions.node}.`;
    if (globalJson) emitJsonError("NODE_VERSION_UNSUPPORTED", msg);
    else failFriendly(msg);
    return 2;
  }
  if (cmd === "--version" || cmd === "-v") {
    console.log(readPackageVersion(SKE_PACKAGE_ROOT));
    return 0;
  }
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    if (!cmd && globalJson) {
      emitJsonError("MISSING_COMMAND", "Missing command. Run 'ske --help' to list available commands.");
      return 2;
    }
    console.log(HELP_TEXT.main);
    return cmd ? 0 : 2;
  }
  if (hasHelpFlag(rest) && HELP_TEXT[cmd]) {
    console.log(HELP_TEXT[cmd]);
    return 0;
  }

  if (Object.prototype.hasOwnProperty.call(COMMAND_FLAGS, cmd)) {
    const unknownFlag = findUnknownFlags(rest, COMMAND_FLAGS[cmd]);
    if (unknownFlag) {
      emitUnknownFlagError(cmd, unknownFlag, { asJson: globalJson });
      return 2;
    }
  }

  const cwdRoot = process.cwd();
  switch (cmd) {
    case "check": {
      const asJson = rest.includes("--json");
      const modeOpt = resolveOptionWithError(rest, "--mode");
      if (modeOpt.error) {
        const msg = `${modeOpt.error} Valid modes: template, project.`;
        if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--mode" });
        else console.error(`check ERROR: ${msg}`);
        return 2;
      }
      if (modeOpt.present && !VALID_CHECK_MODES.has(modeOpt.value)) {
        const msg = `invalid --mode '${modeOpt.value}'. Valid modes: template, project.`;
        if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--mode" });
        else {
          console.error(`check ERROR: ${msg}`);
          console.error("Example: ske check ./my-app --mode project");
        }
        return 2;
      }
      const rootRes = extractRootArg(rest, cwdRoot, ["--mode"]);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`check ERROR: ${rootRes.error}`);
        return 2;
      }
      return runCheck(rootRes.root, { mode: modeOpt.value, asJson, strict: rest.includes("--strict") });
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
    case "uninstall":
      return runUninstallCli(rest, cwdRoot);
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
      const asJson = rest.includes("--json");
      const filesOpt = resolveOptionWithError(rest, "--files");
      if (filesOpt.error) {
        const msg = `${filesOpt.error} Example: --files src/a.js,src/b.js`;
        if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--files" });
        else console.error(`secret-scan ERROR: ${msg}`);
        return 2;
      }
      const rootRes = extractRootArg(rest, cwdRoot, ["--files"]);
      if (!rootRes.ok) {
        if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
        else console.error(`secret-scan ERROR: ${rootRes.error}`);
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
        asJson,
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
          if (asJson) emitJsonError("E2E_ERROR", err?.message || String(err));
          else console.error(`e2e: ERROR: ${err.message}`);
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
    default: {
      const msg = `Unknown command '${cmd}'. Run 'ske --help' to list available commands.`;
      if (globalJson) emitJsonError("UNKNOWN_COMMAND", msg, { command: cmd });
      else console.error(msg);
      return 2;
    }
  }
}

const exitCode = main(process.argv.slice(2));
if (typeof exitCode === "number") process.exitCode = exitCode;
