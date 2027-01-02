// SKE Agent Compass: `ske next [root] [--json]` (zero runtime deps, ESM).
// Strictly read-only: inspects repo state and tells the agent the exact phase, blockers, and next SKE commands.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CLI_JSON_SCHEMA_VERSION } from "./cli-output.mjs";
import { inspectProjectDocs } from "./docs-engine.mjs";
import { PENDING_EXCLUDE_REL } from "./exclude.mjs";
import { getActiveHandoffTask, readRecentLogEntries } from "./handoff-engine.mjs";
import { evaluatePreflight } from "./preflight.mjs";
import { summarizeIsolatedTasksForNext } from "./task-isolation.mjs";
import { resolveTier } from "./tier-config.mjs";

function readTextSafe(fullPath) {
  if (!existsSync(fullPath)) return null;
  try {
    return readFileSync(fullPath, "utf8");
  } catch {
    return null;
  }
}

function inspectGit(root) {
  const inside = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root, encoding: "utf8" });
  const isGitRepo = inside.status === 0 && inside.stdout.trim() === "true";
  if (!isGitRepo) {
    return { isGitRepo: false, hasHeadCommit: false, branch: null };
  }
  const head = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8" });
  const hasHeadCommit = head.status === 0 && /^[0-9a-f]{7,40}$/i.test(head.stdout.trim());
  const branchRes = spawnSync("git", ["branch", "--show-current"], { cwd: root, encoding: "utf8" });
  const branch = branchRes.status === 0 && branchRes.stdout.trim() ? branchRes.stdout.trim() : null;
  return { isGitRepo: true, hasHeadCommit, branch };
}

function readSkeConfig(root) {
  const text = readTextSafe(join(root, "ske.config.json"));
  if (!text) return { exists: false, mode: null, tier: "standard", profile: "standard", steered: false };
  try {
    const cfg = JSON.parse(text);
    const resolved = resolveTier(cfg);
    return {
      exists: true,
      mode: typeof cfg?.mode === "string" ? cfg.mode : null,
      tier: resolved.ok ? resolved.tier : "standard",
      profile: resolved.ok ? resolved.tier : "standard",
      steered: cfg?.steered === true,
    };
  } catch {
    return { exists: true, invalid: true, mode: null, tier: "standard", profile: "standard", steered: false };
  }
}

function parseActiveTask(root) {
  const text = readTextSafe(join(root, ".handoff/STATE.md"));
  if (!text) return null;
  const m = text.match(/^(?:-\s*)?(?:Active task|active_task):\s*(.+)$/im);
  if (!m) return null;
  const val = m[1].trim().replace(/^`|`$/g, "").split(/\s+/)[0].trim();
  if (!val || /^(null|none|unset|-|—)$/i.test(val)) return null;
  return val;
}

function countTaskPackets(root) {
  const dir = join(root, ".handoff/tasks");
  if (!existsSync(dir)) return 0;
  try {
    return readdirSync(dir).filter((n) => n.endsWith(".json") || /^TASK-\d+/i.test(n)).length;
  } catch {
    return 0;
  }
}

function countTbdVerify(root) {
  const text = readTextSafe(join(root, "VERIFY.md"));
  if (!text) return 0;
  return (text.match(/TBD-VERIFY/g) ?? []).length;
}

export function evaluateNext(root) {
  const resolvedRoot = resolve(root);
  const git = inspectGit(resolvedRoot);
  const cfg = readSkeConfig(resolvedRoot);
  const pendingExclude = existsSync(join(resolvedRoot, ...PENDING_EXCLUDE_REL.split("/")));
  const preflight = evaluatePreflight(resolvedRoot);
  const activeTaskObj = getActiveHandoffTask(resolvedRoot);
  const activeTask = activeTaskObj ? activeTaskObj.id : parseActiveTask(resolvedRoot);
  const activeTaskInfo = activeTaskObj
    ? {
        id: activeTaskObj.id,
        title: activeTaskObj.title,
        status: activeTaskObj.status,
        allowedPaths: activeTaskObj.allowedPaths,
      }
    : (activeTask ? { id: activeTask, title: activeTask, status: "IN_PROGRESS", allowedPaths: [] } : null);
  const recentLog = readRecentLogEntries(resolvedRoot, 3);
  const stateSummary = readTextSafe(join(resolvedRoot, ".handoff/STATE.md"));
  const taskPackets = countTaskPackets(resolvedRoot);
  const isolatedTasks = summarizeIsolatedTasksForNext(resolvedRoot);
  const docs = inspectProjectDocs(resolvedRoot);
  const tbdVerifyCount = countTbdVerify(resolvedRoot);

  const blockers = [];
  const agentCommands = [];
  let phase = "READY_FOR_RELEASE";
  let summary = "";
  let humanAction = "None — project is aligned and ready for review/release.";

  const isStrict = cfg.tier === "strict";
  const notes = [];

  if (!git.isGitRepo) {
    blockers.push("Folder is not a git repository yet");
    agentCommands.push("git init");
    if (pendingExclude) agentCommands.push("ske sync");
  } else if (!git.hasHeadCommit) {
    blockers.push("No baseline git commit (HEAD) yet for ske guard");
    if (pendingExclude) agentCommands.push("ske sync");
  }

  if (pendingExclude && git.isGitRepo) {
    blockers.push(`Pending local exclude entries found in ${PENDING_EXCLUDE_REL}`);
    if (!agentCommands.includes("ske sync")) agentCommands.push("ske sync");
  }

  if (!cfg.exists) {
    blockers.push("ske.config.json is missing (project not initialized with SKE)");
  } else if (cfg.invalid) {
    blockers.push("ske.config.json contains invalid JSON");
  } else if (isStrict) {
    if (preflight.status === "BLOCKED") {
      for (const item of preflight.blockingItems) {
        blockers.push(`DISCOVERY HIGH open: [${item.id || "item"}] ${item.question}`);
      }
    }
    if (!cfg.steered) {
      blockers.push("Project plan/stack is not locked yet (steered: false)");
    }
    for (const p of docs.missingCore) {
      blockers.push(`${p} missing`);
    }
    for (const item of docs.placeholderDocs) {
      blockers.push(`${item.path} still has ${item.count} template placeholder(s)`);
    }
    for (const p of docs.draftDocs) {
      blockers.push(`${p} status is still DRAFT`);
    }
    for (const p of docs.missingMermaid) {
      blockers.push(`${p} missing factual Mermaid diagram block`);
    }
    for (const p of docs.staleDocs) {
      blockers.push(`${p} is NEEDS_UPDATE (code changed since last_synced_commit)`);
    }
    if (tbdVerifyCount > 0 && cfg.steered) {
      blockers.push(`VERIFY.md still has ${tbdVerifyCount} TBD-VERIFY placeholder(s)`);
    }
  } else {
    if (preflight.status === "BLOCKED") {
      notes.push(`Optional: ${preflight.blockingItems.length} discovery item(s) open in .handoff/DISCOVERY.md (run 'ske preflight' if needed).`);
    }
    if (docs.missingCore.length > 0) {
      notes.push(`Optional: core docs not created yet (${docs.missingCore.join(", ")}). Run 'ske docs init' if you want spec docs.`);
    }
    if (tbdVerifyCount > 0) {
      notes.push(`Optional: VERIFY.md has ${tbdVerifyCount} placeholder(s). Run 'ske detect' or update VERIFY.md.`);
    }
  }

  const fastPathStartCmd = 'ske handoff start <TASK-ID> --title "<goal>" --allowed "<paths>"';

  // Deterministic phase priority.
  if (!git.isGitRepo || !git.hasHeadCommit) {
    phase = "GIT_SETUP";
    summary = !git.isGitRepo
      ? "Initialize git before running baseline guardrails and docs checks."
      : "Create a baseline git commit so ske guard and doc-sync tracking have a real HEAD.";
    if (!git.isGitRepo) {
      humanAction = "Confirm initializing git in this folder so changes stay tracked safely.";
    } else {
      humanAction = "Confirm creating the first baseline commit before editing production files.";
    }
    if (agentCommands.length === 0) agentCommands.push("git status");
  } else if (!cfg.exists || cfg.invalid) {
    phase = "PLAN_AND_DOCS";
    summary = !cfg.exists ? "Project is not initialized with SKE yet." : "ske.config.json contains invalid JSON.";
    agentCommands.push("ske init --mode local --tier standard");
    humanAction = "Confirm project mode/tier and share the goal so the agent can propose a short Project Plan.";
  } else if (!isStrict) {
    if (activeTask) {
      phase = "READY_TO_BUILD";
      summary = `Active task '${activeTask}' is in progress. Run 'ske verify' before finishing.`;
      agentCommands.push("ske verify", `ske handoff done ${activeTask} --summary "<summary>"`);
      humanAction = "None — proceed within allowedPaths unless a Tier C/D decision requires user approval.";
    } else {
      phase = "READY_TO_BUILD";
      summary = `Brownfield fast-path (${cfg.tier} tier): start a task directly without blocking on discovery or spec docs.`;
      agentCommands.push(fastPathStartCmd, "ske verify");
      humanAction = "None — start a task with 'ske handoff start' and keep edits inside allowedPaths.";
    }
  } else if (preflight.status === "BLOCKED") {
    phase = "DISCOVERY";
    summary = `${preflight.blockingItems.length} high-impact discovery decision(s) need user answers before planning or coding.`;
    agentCommands.push("ske preflight");
    humanAction = "Ask the user to pick A/B/C options (with 1 default) for the open high-impact decisions in plain language.";
  } else if (!cfg.steered || docs.missingCore.length > 0) {
    phase = "PLAN_AND_DOCS";
    if (!cfg.steered) {
      summary = "Align scope and stack with the user, get Project Plan approval, then initialize project docs.";
      agentCommands.push("ske scan", "ske docs init");
      humanAction = "Show 1 brief Project Plan card (Goal, Stack, Scope, Non-Goals, tier/mode) and wait for explicit approval.";
    } else {
      summary = `${docs.missingCore.length} required core doc(s) missing after steering; run ske docs init.`;
      agentCommands.push("ske docs init", "ske docs status");
      humanAction = "None — agent can generate core docs (add --with only for stack-relevant conditional docs) and tailor them.";
    }
  } else if (
    docs.placeholderDocs.length > 0 ||
    docs.draftDocs.length > 0 ||
    docs.missingMermaid.length > 0 ||
    docs.staleDocs.length > 0
  ) {
    phase = "DOCS_TAILORING";
    summary = "Core docs exist but still need factual tailoring, Mermaid diagrams, or status updates.";
    agentCommands.push("ske docs status", "ske docs check");
    humanAction = "None — agent should replace all placeholders with factual project details, set status to APPROVED/VERIFIED, and re-run ske docs check.";
  } else if (activeTask) {
    phase = "READY_TO_BUILD";
    summary = `Project docs are complete; active task '${activeTask}' is ready for implementation and guarded checks.`;
    agentCommands.push(`ske guard --packet .handoff/tasks/${activeTask}.json`, "ske check");
    humanAction = "None — proceed within allowedPaths unless a Tier C/D decision requires user approval.";
  } else if (tbdVerifyCount > 0) {
    phase = "VERIFICATION";
    summary = `Docs are complete, but VERIFY.md still has ${tbdVerifyCount} TBD-VERIFY placeholder(s).`;
    agentCommands.push("ske detect", "ske check", "ske secret-scan .");
    humanAction = "None — fill VERIFY.md with real verification commands and run full checks before reporting done.";
  } else {
    phase = "READY_FOR_RELEASE";
    summary = "Git baseline, discovery, project docs, and verification config are aligned.";
    agentCommands.push("ske check", "ske secret-scan .", "ske audit .");
    humanAction = "Ready for human review, manual merge, or optional release-prep.";
  }

  if (isolatedTasks && isolatedTasks.activeCount > 0) {
    if (isolatedTasks.expiredCount > 0) {
      blockers.push(`${isolatedTasks.expiredCount} isolated task lease(s) expired; inspect with 'ske task list'`);
    }
    if (!agentCommands.includes("ske task list")) {
      agentCommands.push("ske task list");
    }
  }

  const recommendedAction = activeTaskInfo
    ? "ske verify"
    : (agentCommands[0] || "ske check");

  return {
    ok: true,
    schemaVersion: CLI_JSON_SCHEMA_VERSION,
    root: resolvedRoot,
    phase,
    summary,
    blockers,
    ...(notes.length > 0 ? { notes } : {}),
    agentCommands,
    recommendedAction,
    activeTask: activeTaskInfo,
    recentLog,
    humanAction,
    state: {
      summary: stateSummary != null ? stateSummary.trimEnd() : null,
      isGitRepo: git.isGitRepo,
      hasHeadCommit: git.hasHeadCommit,
      branch: git.branch,
      mode: cfg.mode,
      tier: cfg.tier,
      profile: cfg.profile,
      steered: cfg.steered,
      pendingExclude,
      preflightStatus: preflight.status,
      activeTask,
      taskPackets,
      ...(isolatedTasks ? { isolatedTasks } : {}),
      docsOk: docs.ok,
      docsCore: `${docs.summary.presentCore}/${docs.summary.requiredCore}`,
      docsPlaceholders: docs.summary.remainingPlaceholders,
      tbdVerifyCount,
    },
  };
}

export function formatNextReport(result) {
  const lines = [
    `next: ${result.phase}`,
    `  summary: ${result.summary}`,
    `  recommendedAction: ${result.recommendedAction}`,
  ];
  if (result.activeTask) {
    lines.push(`  activeTask: ${result.activeTask.id} (${result.activeTask.status}) - ${result.activeTask.title}`);
  }
  if (result.blockers.length > 0) {
    lines.push("  blockers:");
    for (const b of result.blockers) lines.push(`    - ${b}`);
  } else {
    lines.push("  blockers: none");
  }
  if (result.agentCommands.length > 0) {
    lines.push("  agent commands (prefix with 'npx ' if installed locally):");
    for (const c of result.agentCommands) lines.push(`    - ${c}`);
  }
  lines.push(`  human action: ${result.humanAction}`);
  return lines.join("\n");
}
