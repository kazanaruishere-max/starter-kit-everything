// Core CLI command handler for `ske handoff` (Node >=18, ESM, zero deps).
// Subcommands: start, done, status, sync.

import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import {
  doneHandoffTask,
  getHandoffStatus,
  startHandoffTask,
  syncHandoffState,
} from "../handoff-engine.mjs";
import { extractRootArg, HELP_TEXT, resolveOptionWithError, splitCsvOption } from "./cli-args.mjs";

function formatHandoffStatus(status) {
  const lines = [
    `handoff: branch=${status.branch} head=${status.head} tasks=${status.tasks.length} stateTokens=${status.stateTokens}`,
  ];
  if (status.activeTask) {
    const allowed = status.activeTask.allowedPaths?.length ? status.activeTask.allowedPaths.join(",") : "any";
    lines.push(`  activeTask: ${status.activeTask.id} (${status.activeTask.status}) - ${status.activeTask.title} [allowed: ${allowed}]`);
  } else {
    lines.push("  activeTask: none");
  }
  if (status.recentLog.length > 0) {
    lines.push("  recentLog:");
    for (const e of status.recentLog) {
      const badge = e.stale ? "STALE" : e.verification;
      lines.push(`    - ${e.id} (${e.head}) [${badge}]: ${e.summary}`);
    }
  }
  return lines.join("\n");
}

function extractTaskIdArg(args, consumedFlags = []) {
  const consumed = new Set();
  for (const flag of consumedFlags) {
    const opt = resolveOptionWithError(args, flag);
    if (opt.present && opt.consumed) {
      for (const idx of opt.consumed) consumed.add(idx);
    }
  }
  const rootOpt = resolveOptionWithError(args, "--root");
  if (rootOpt.present && rootOpt.consumed) {
    for (const idx of rootOpt.consumed) consumed.add(idx);
  }
  return args.find((a, i) => !consumed.has(i) && !a.startsWith("-")) ?? null;
}

export function runHandoffCli(args, defaultRoot) {
  const [sub, ...subArgs] = args;
  const asJson = args.includes("--json");

  if (!sub || sub === "--help" || sub === "-h" || sub === "help") {
    console.log(HELP_TEXT.handoff);
    return sub ? 0 : 2;
  }

  if (!["start", "done", "status", "sync"].includes(sub)) {
    const msg = `Unknown handoff subcommand '${sub}'. Valid subcommands: start, done, status, sync.`;
    if (asJson) emitJsonError("UNKNOWN_SUBCOMMAND", msg, { subcommand: sub });
    else console.error(`handoff ERROR: ${msg}`);
    return 2;
  }

  if (sub === "status") {
    const rootRes = extractRootArg(subArgs, defaultRoot);
    if (!rootRes.ok) {
      if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error, { flag: "--root" });
      else console.error(`handoff ERROR: ${rootRes.error}`);
      return 2;
    }
    const status = getHandoffStatus(rootRes.root);
    if (asJson) emitJsonResult(status);
    else console.log(formatHandoffStatus(status));
    return 0;
  }

  if (sub === "sync") {
    const rootRes = extractRootArg(subArgs, defaultRoot);
    if (!rootRes.ok) {
      if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error, { flag: "--root" });
      else console.error(`handoff ERROR: ${rootRes.error}`);
      return 2;
    }
    const res = syncHandoffState(rootRes.root);
    if (!res.ok) {
      if (asJson) emitJsonError(res.errorCode || "HANDOFF_SYNC_ERROR", res.error);
      else console.error(`handoff ERROR: ${res.error}`);
      return 1;
    }
    if (asJson) {
      const { content: _content, ...summary } = res;
      emitJsonResult(summary);
    } else {
      console.log(`handoff sync OK: ${res.path} (${res.lineCount} lines, ~${res.estimatedTokens} tokens, head=${res.head})`);
    }
    return 0;
  }

  if (sub === "start") {
    const titleOpt = resolveOptionWithError(subArgs, "--title");
    if (titleOpt.error) {
      if (asJson) emitJsonError("INVALID_ARGUMENT", titleOpt.error, { flag: "--title" });
      else console.error(`handoff ERROR: ${titleOpt.error}`);
      return 2;
    }
    const allowedOpt = resolveOptionWithError(subArgs, "--allowed");
    if (allowedOpt.error) {
      if (asJson) emitJsonError("INVALID_ARGUMENT", allowedOpt.error, { flag: "--allowed" });
      else console.error(`handoff ERROR: ${allowedOpt.error}`);
      return 2;
    }
    const rootOpt = resolveOptionWithError(subArgs, "--root");
    if (rootOpt.error) {
      if (asJson) emitJsonError("INVALID_ARGUMENT", rootOpt.error, { flag: "--root" });
      else console.error(`handoff ERROR: ${rootOpt.error}`);
      return 2;
    }
    const targetRoot = rootOpt.present ? extractRootArg(subArgs, defaultRoot, ["--title", "--allowed"]).root : defaultRoot;
    const taskId = extractTaskIdArg(subArgs, ["--title", "--allowed"]);
    if (!taskId) {
      const msg = "Missing required <TASK-ID>. Usage: ske handoff start <id> --title \"<goal>\" [--allowed a,b]";
      if (asJson) emitJsonError("MISSING_TASK_ID", msg);
      else console.error(`handoff ERROR: ${msg}`);
      return 2;
    }
    const allowedPaths = allowedOpt.present ? splitCsvOption(allowedOpt.value) : [];
    const res = startHandoffTask(targetRoot, {
      id: taskId,
      title: titleOpt.value,
      allowedPaths,
    });
    if (!res.ok) {
      if (asJson) emitJsonError(res.errorCode || "HANDOFF_START_ERROR", res.error);
      else console.error(`handoff ERROR: ${res.error}`);
      return 2;
    }
    if (asJson) emitJsonResult(res);
    else {
      console.log(`handoff start OK: ${res.task.id} (${res.taskPath}) -> next: ${res.recommendedAction}`);
      for (const w of res.warnings ?? []) {
        console.log(`  WARNING: ${w}`);
      }
    }
    return 0;
  }

  // sub === "done"
  const summaryOpt = resolveOptionWithError(subArgs, "--summary");
  if (summaryOpt.error) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", summaryOpt.error, { flag: "--summary" });
    else console.error(`handoff ERROR: ${summaryOpt.error}`);
    return 2;
  }
  const rootOpt = resolveOptionWithError(subArgs, "--root");
  if (rootOpt.error) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootOpt.error, { flag: "--root" });
    else console.error(`handoff ERROR: ${rootOpt.error}`);
    return 2;
  }
  const targetRoot = rootOpt.present ? extractRootArg(subArgs, defaultRoot, ["--summary"]).root : defaultRoot;
  const taskId = extractTaskIdArg(subArgs, ["--summary"]);
  if (!taskId) {
    const msg = "Missing required <TASK-ID>. Usage: ske handoff done <id> --summary \"<summary>\" [--allow-unverified]";
    if (asJson) emitJsonError("MISSING_TASK_ID", msg);
    else console.error(`handoff ERROR: ${msg}`);
    return 2;
  }
  const res = doneHandoffTask(targetRoot, {
    id: taskId,
    summary: summaryOpt.value,
    allowUnverified: subArgs.includes("--allow-unverified"),
  });
  if (!res.ok) {
    if (asJson) emitJsonError(res.errorCode || "HANDOFF_DONE_ERROR", res.error);
    else console.error(`handoff ERROR${res.errorCode ? ` [${res.errorCode}]` : ""}: ${res.error}`);
    return res.errorCode === "VERIFICATION_REQUIRED" || res.errorCode === "STALE_VERIFY_EVIDENCE" ? 1 : 2;
  }
  if (asJson) {
    emitJsonResult(res);
  } else {
    const displayVerify = res.evidenceStale ? "STALE" : res.verificationStatus;
    console.log(`handoff done OK: ${res.task.id} verify=${displayVerify} -> logged in ${res.logPath}`);
    for (const w of res.warnings ?? []) {
      console.log(`  WARNING: ${w}`);
    }
  }
  return 0;
}
