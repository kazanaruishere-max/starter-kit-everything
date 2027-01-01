// Optional CLI command handler for `ske task` (wrapper around task-isolation.mjs).
// Node >=18, ESM, zero runtime dependencies.

import { resolve } from "node:path";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import {
  claimTask,
  createTask,
  DEFAULT_LEASE_TTL_MS,
  formatTaskResult,
  getTaskStatus,
  heartbeatTask,
  integrateTask,
  listTasks,
  markTaskReady,
  migrateLegacyTask,
  reclaimTask,
  releaseTask,
  startTask,
  summarizeTasksHandoff,
} from "../task-isolation.mjs";
import { HELP_TEXT, resolveOptionWithError, splitCsvOption } from "./cli-args.mjs";

export function runTaskCli(args, defaultRoot) {
  const [sub, ...rest] = args;
  const asJson = args.includes("--json");
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const forceReclaim = args.includes("--force-reclaim");
  const cleanupWorktree = args.includes("--cleanup-worktree");

  if (!sub || sub === "--help" || sub === "-h" || sub === "help") {
    console.log(HELP_TEXT.task);
    return sub ? 0 : 2;
  }

  const valueFlags = [
    "--root", "--owner", "--reviewer", "--ttl-ms", "--token", "--allowed", "--shared",
    "--depends", "--title", "--base", "--verify-cmd", "--cmd", "--exit-code", "--status", "--max-attempts",
  ];
  const rootOpt = resolveOptionWithError(rest, "--root");
  if (rootOpt.error) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootOpt.error, { flag: "--root" });
    else console.error(`task ERROR: ${rootOpt.error}`);
    return 2;
  }
  const targetRoot = rootOpt.present ? resolve(rootOpt.value) : defaultRoot;

  // Find first positional argument (TASK-ID) skipping known flags and their values.
  let taskId = null;
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (valueFlags.includes(a)) { i += 1; continue; }
    if (a.startsWith("--")) continue;
    taskId = a;
    break;
  }

  const ownerOpt = resolveOptionWithError(rest, "--owner");
  const reviewerOpt = resolveOptionWithError(rest, "--reviewer");
  const ttlOpt = resolveOptionWithError(rest, "--ttl-ms");
  const tokenOpt = resolveOptionWithError(rest, "--token");
  const allowedOpt = resolveOptionWithError(rest, "--allowed");
  const sharedOpt = resolveOptionWithError(rest, "--shared");
  const dependsOpt = resolveOptionWithError(rest, "--depends");
  const titleOpt = resolveOptionWithError(rest, "--title");
  const baseOpt = resolveOptionWithError(rest, "--base");
  const verifyCmdOpt = resolveOptionWithError(rest, "--verify-cmd");
  const cmdOpt = resolveOptionWithError(rest, "--cmd");
  const exitCodeOpt = resolveOptionWithError(rest, "--exit-code");
  const statusOpt = resolveOptionWithError(rest, "--status");
  const maxAttemptsOpt = resolveOptionWithError(rest, "--max-attempts");

  for (const opt of [ownerOpt, reviewerOpt, ttlOpt, tokenOpt, allowedOpt, sharedOpt, dependsOpt, titleOpt, baseOpt, verifyCmdOpt, cmdOpt, exitCodeOpt, statusOpt, maxAttemptsOpt]) {
    if (opt.error) {
      const msg = opt.error;
      if (asJson) emitJsonError("INVALID_TASK_MANIFEST", msg, { code: "INVALID_TASK_MANIFEST" });
      else console.error(`task ERROR: ${msg}`);
      return 2;
    }
  }

  const missingTaskId = (subCmd) => {
    const msg = `${subCmd} requires <TASK-ID>.`;
    if (asJson) emitJsonError("MISSING_TASK_ID", msg, { subcommand: subCmd });
    else console.error(`task ERROR: ${msg}`);
    return 2;
  };

  const ttlMs = ttlOpt.present ? Number(ttlOpt.value) : DEFAULT_LEASE_TTL_MS;
  let result;

  if (sub === "list") {
    result = listTasks(targetRoot);
  } else if (sub === "summary") {
    result = summarizeTasksHandoff(targetRoot);
  } else if (sub === "status") {
    if (!taskId) return missingTaskId("status");
    result = getTaskStatus(targetRoot, taskId);
  } else if (sub === "create") {
    if (!taskId) return missingTaskId("create");
    result = createTask(targetRoot, {
      taskId,
      title: titleOpt.present ? titleOpt.value : taskId,
      allowedPaths: splitCsvOption(allowedOpt.value),
      sharedPaths: splitCsvOption(sharedOpt.value),
      contractLock: args.includes("--contract-lock"),
      ...(maxAttemptsOpt.present ? { maxAttempts: Number(maxAttemptsOpt.value) } : {}),
      dependsOn: splitCsvOption(dependsOpt.value),
      baseBranch: baseOpt.present ? baseOpt.value : undefined,
      dryRun,
    });
  } else if (sub === "claim") {
    if (!taskId) return missingTaskId("claim");
    result = claimTask(targetRoot, taskId, {
      ownerId: ownerOpt.present ? ownerOpt.value : "agent",
      ttlMs,
      dryRun,
    });
  } else if (sub === "start") {
    if (!taskId) return missingTaskId("start");
    result = startTask(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      dryRun,
    });
  } else if (sub === "heartbeat") {
    if (!taskId) return missingTaskId("heartbeat");
    result = heartbeatTask(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      ttlMs,
    });
  } else if (sub === "ready") {
    if (!taskId) return missingTaskId("ready");
    result = markTaskReady(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      command: cmdOpt.present ? cmdOpt.value : "manual",
      exitCode: exitCodeOpt.present ? Number(exitCodeOpt.value) : 0,
      status: statusOpt.present ? statusOpt.value : "PASS",
    });
  } else if (sub === "release") {
    if (!taskId) return missingTaskId("release");
    result = releaseTask(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      cleanupWorktree,
      force,
    });
  } else if (sub === "reclaim") {
    if (!taskId) return missingTaskId("reclaim");
    result = reclaimTask(targetRoot, taskId, {
      ownerId: ownerOpt.present ? ownerOpt.value : "agent",
      ttlMs,
      forceReclaim,
    });
  } else if (sub === "integrate") {
    if (!taskId) return missingTaskId("integrate");
    result = integrateTask(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      reviewerAgent: reviewerOpt.present ? reviewerOpt.value : null,
      verifyCmd: verifyCmdOpt.present ? verifyCmdOpt.value : null,
      cleanupWorktree,
      force,
    });
  } else if (sub === "migrate") {
    if (!taskId) return missingTaskId("migrate");
    result = migrateLegacyTask(targetRoot, taskId, { dryRun });
  } else {
    const msg = `unknown subcommand '${sub}'. Run 'ske task --help'.`;
    if (asJson) emitJsonError("UNKNOWN_SUBCOMMAND", msg, { subcommand: sub });
    else console.error(`task ERROR: ${msg}`);
    return 2;
  }

  if (asJson) {
    emitJsonResult(result);
  } else {
    console.log(formatTaskResult(result));
  }
  return result.ok ? 0 : 1;
}
