// Deterministic .handoff/ SSOT atomic engine (Node >=18, ESM, zero dependencies).
// Single atomic writer for .handoff/PLAN.md, .handoff/tasks/<ID>.json, .handoff/LOG.md,
// and auto-generated .handoff/STATE.md (<= 15 lines, <= 120 tokens).

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { CLI_JSON_SCHEMA_VERSION } from "./cli-output.mjs";
import { checkSafePathInRoot, toPosix } from "./fs-safe.mjs";
import { estimateTokens } from "./intel/context.mjs";
import { writeFileAtomic } from "./io-utils.mjs";
import { resolveTier } from "./tier-config.mjs";

export const HANDOFF_STATE_HEADER = "<!-- ske-generated: handoff-state -->";
export const HANDOFF_STATE_REL = ".handoff/STATE.md";
export const HANDOFF_PLAN_REL = ".handoff/PLAN.md";
export const HANDOFF_LOG_REL = ".handoff/LOG.md";
export const HANDOFF_LOCK_REL = ".handoff/.lock";
export const HANDOFF_TASKS_REL = ".handoff/tasks";
export const LAST_VERIFY_REL = ".ske/last-verify.json";

const LOCK_MAX_RETRIES = 10;
const LOCK_RETRY_MS = 50;
const LOCK_STALE_MS = 30_000;
const FINGERPRINT_EXCLUDED_PREFIXES = [".ske/", ".handoff/", ".git/"];
const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

export const MAX_STATE_LINES = 15;
export const MAX_STATE_TOKENS = 120;
const MAX_STATE_CHARS = MAX_STATE_TOKENS * 4;

export const TASK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const VALID_HANDOFF_STATUSES = Object.freeze(["OPEN", "IN_PROGRESS", "DONE", "BLOCKED"]);

function gitOut(root, args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (r.status !== 0) return null;
  const out = (r.stdout || "").trim();
  return out || null;
}

function sleepSync(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, Math.max(1, ms));
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === "EPERM") return true;
    return false;
  }
}

function readJsonStrict(fullPath) {
  if (!existsSync(fullPath)) return { exists: false, data: null, error: null };
  let text;
  try {
    text = readFileSync(fullPath, "utf8");
  } catch (err) {
    return { exists: true, data: null, error: err.message };
  }
  try {
    const parsed = JSON.parse(text);
    return { exists: true, data: parsed, error: null };
  } catch (err) {
    return { exists: true, data: null, error: err.message };
  }
}

function isLockStale(lockPath) {
  let st;
  try {
    st = statSync(lockPath);
  } catch {
    return false;
  }
  const parsed = readJsonSafe(lockPath);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const pid = Number(parsed.pid);
    if (!Number.isInteger(pid) || pid <= 0 || !isPidAlive(pid)) {
      return true;
    }
    const acquiredMs = typeof parsed.acquiredAt === "string" ? Date.parse(parsed.acquiredAt) : NaN;
    if (Number.isFinite(acquiredMs) && Date.now() - acquiredMs > LOCK_STALE_MS) {
      return true;
    }
  }
  return Date.now() - st.mtimeMs > LOCK_STALE_MS;
}

export function withHandoffLock(root, fn) {
  const resolvedRoot = resolve(root);
  const safety = checkSafePathInRoot(resolvedRoot, HANDOFF_LOCK_REL, {
    allowAbsoluteInside: false,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!safety.ok) {
    return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "INVALID_PATH", error: safety.error };
  }
  mkdirSync(join(resolvedRoot, ".handoff"), { recursive: true });
  const lockPath = safety.fullPath;
  let acquired = false;
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  for (let attempt = 0; attempt < LOCK_MAX_RETRIES; attempt += 1) {
    try {
      const fd = openSync(lockPath, "wx");
      try {
        writeFileSync(
          fd,
          `${JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString(), token })}\n`,
          "utf8",
        );
      } finally {
        closeSync(fd);
      }
      acquired = true;
      break;
    } catch (err) {
      if (!err || err.code !== "EEXIST") {
        return {
          ok: false,
          schemaVersion: CLI_JSON_SCHEMA_VERSION,
          errorCode: "HANDOFF_LOCK_ERROR",
          error: `Failed to acquire ${HANDOFF_LOCK_REL}: ${err.message}`,
        };
      }
      if (isLockStale(lockPath)) {
        try {
          unlinkSync(lockPath);
        } catch {
          // Another process may have already removed/reclaimed it.
        }
        continue;
      }
      if (attempt < LOCK_MAX_RETRIES - 1) {
        sleepSync(LOCK_RETRY_MS);
      }
    }
  }

  if (!acquired) {
    return {
      ok: false,
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      errorCode: "HANDOFF_LOCK_TIMEOUT",
      error: `Could not acquire ${HANDOFF_LOCK_REL} after ${LOCK_MAX_RETRIES} attempts (~${LOCK_MAX_RETRIES * LOCK_RETRY_MS}ms).`,
    };
  }

  try {
    return fn();
  } finally {
    try {
      const current = readJsonSafe(lockPath);
      if (!current || current.token === token) {
        unlinkSync(lockPath);
      }
    } catch {
      // Best-effort cleanup of lockfile.
    }
  }
}

function isFingerprintExcluded(relPath) {
  const norm = toPosix(relPath).replace(/^\.\//, "");
  return (
    norm === ".ske" ||
    norm === ".handoff" ||
    norm === ".git" ||
    FINGERPRINT_EXCLUDED_PREFIXES.some((prefix) => norm.startsWith(prefix))
  );
}

export function computeTreeFingerprint(root) {
  const resolvedRoot = resolve(root);
  const headSha = gitOut(resolvedRoot, ["rev-parse", "HEAD"]);
  const statusRes = spawnSync("git", ["status", "--porcelain=v1", "-uall"], {
    cwd: resolvedRoot,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });

  const filteredLines = [];
  const candidatePaths = new Set();

  if (statusRes.status === 0 && typeof statusRes.stdout === "string") {
    for (const rawLine of statusRes.stdout.split(/\r?\n/)) {
      if (!rawLine || rawLine.length < 4) continue;
      const body = rawLine.slice(3).trim();
      const parts = body.includes(" -> ") ? body.split(" -> ") : [body];
      const normParts = parts.map((p) => toPosix(p.replace(/^"|"$/g, "")));
      if (normParts.every((p) => isFingerprintExcluded(p))) continue;
      filteredLines.push(rawLine);
      for (const p of normParts) {
        if (!isFingerprintExcluded(p)) candidatePaths.add(p);
      }
    }
  }

  filteredLines.sort();
  const statusHash = createHash("sha256").update(filteredLines.join("\n"), "utf8").digest("hex");

  const contentHasher = createHash("sha256");
  const sortedPaths = [...candidatePaths].sort();
  for (const rel of sortedPaths) {
    const full = join(resolvedRoot, rel);
    try {
      const lst = lstatSync(full);
      if (lst.isSymbolicLink()) {
        contentHasher.update(`${rel}\0SYMLINK\0${readlinkSync(full)}\n`, "utf8");
      } else if (lst.isFile()) {
        const fileHash = createHash("sha256").update(readFileSync(full)).digest("hex");
        contentHasher.update(`${rel}\0FILE\0${fileHash}\n`, "utf8");
      } else if (lst.isDirectory()) {
        contentHasher.update(`${rel}\0DIR\n`, "utf8");
      }
    } catch {
      contentHasher.update(`${rel}\0DELETED\n`, "utf8");
    }
  }
  const contentHash = contentHasher.digest("hex");
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ headSha, statusHash, contentHash }), "utf8")
    .digest("hex");

  return {
    headSha,
    statusHash,
    contentHash,
    fingerprint,
  };
}

export function getGitHeadInfo(root) {
  const branch = gitOut(root, ["branch", "--show-current"]) || gitOut(root, ["rev-parse", "--abbrev-ref", "HEAD"]) || "no-git";
  const head = gitOut(root, ["rev-parse", "--short=7", "HEAD"]) || "none";
  return { branch, head };
}

function readTextSafe(fullPath) {
  if (!existsSync(fullPath)) return null;
  try {
    return readFileSync(fullPath, "utf8");
  } catch {
    return null;
  }
}

function readJsonSafe(fullPath) {
  const text = readTextSafe(fullPath);
  if (text == null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function resolveProjectTier(root) {
  const cfg = readJsonSafe(join(root, "ske.config.json"));
  if (!cfg) return "standard";
  const resolved = resolveTier(cfg);
  return resolved.ok ? resolved.tier : "standard";
}

function truncateText(value, maxLen) {
  const s = String(value ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= maxLen) return s;
  if (maxLen <= 3) return s.slice(0, maxLen);
  return `${s.slice(0, maxLen - 3)}...`;
}

export function validateTaskId(id) {
  const raw = String(id ?? "").trim();
  if (!raw || !TASK_ID_RE.test(raw) || raw.includes("..") || raw.includes("/") || raw.includes("\\")) {
    return {
      ok: false,
      error: `Invalid task ID '${raw}'. Must match ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ without traversal.`,
    };
  }
  return { ok: true, id: raw };
}

export function validateAllowedPaths(root, allowedPaths) {
  if (!allowedPaths || allowedPaths.length === 0) {
    return { ok: true, paths: [] };
  }
  if (!Array.isArray(allowedPaths)) {
    return { ok: false, error: "'allowedPaths' must be an array of repository-relative paths." };
  }
  const normalized = [];
  for (const raw of allowedPaths) {
    const item = String(raw ?? "").trim();
    if (!item) continue;
    const safety = checkSafePathInRoot(root, item, {
      allowAbsoluteInside: false,
      mustExist: false,
      rejectSymlink: true,
    });
    if (!safety.ok) {
      return { ok: false, error: `Invalid allowed path '${item}': ${safety.error}` };
    }
    const clean = toPosix(safety.relPath);
    if (!normalized.includes(clean)) normalized.push(clean);
  }
  return { ok: true, paths: normalized };
}

function taskFileRel(id) {
  return `${HANDOFF_TASKS_REL}/${id}.json`;
}

export function readLastVerify(root) {
  const data = readJsonSafe(join(resolve(root), ...LAST_VERIFY_REL.split("/")));
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  return data;
}

export function writeLastVerify(root, verifyResult) {
  const resolvedRoot = resolve(root);
  const fullPath = join(resolvedRoot, ...LAST_VERIFY_REL.split("/"));
  const safety = checkSafePathInRoot(resolvedRoot, LAST_VERIFY_REL, {
    allowAbsoluteInside: false,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!safety.ok) {
    return { ok: false, error: safety.error };
  }
  writeFileAtomic(fullPath, `${JSON.stringify(verifyResult, null, 2)}\n`);
  return { ok: true, path: LAST_VERIFY_REL };
}

export function listHandoffTasks(root) {
  const resolvedRoot = resolve(root);
  const tasksDir = join(resolvedRoot, ...HANDOFF_TASKS_REL.split("/"));
  if (!existsSync(tasksDir)) return [];
  let entries = [];
  try {
    entries = readdirSync(tasksDir).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const tasks = [];
  for (const file of entries) {
    const parsed = readJsonSafe(join(tasksDir, file));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    if (typeof parsed.id !== "string" || !parsed.id.trim()) continue;
    tasks.push({
      schemaVersion: parsed.schemaVersion ?? CLI_JSON_SCHEMA_VERSION,
      id: parsed.id,
      title: typeof parsed.title === "string" ? parsed.title : parsed.id,
      status: VALID_HANDOFF_STATUSES.includes(parsed.status) ? parsed.status : "OPEN",
      allowedPaths: Array.isArray(parsed.allowedPaths) ? parsed.allowedPaths.map(String) : [],
      createdAt: typeof parsed.createdAt === "string" ? parsed.createdAt : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
      summary: typeof parsed.summary === "string" ? parsed.summary : null,
      verification: parsed.verification && typeof parsed.verification === "object" ? parsed.verification : null,
    });
  }
  return tasks;
}

export function getActiveHandoffTask(root) {
  const inProgress = listHandoffTasks(root).filter((t) => t.status === "IN_PROGRESS");
  if (inProgress.length === 0) return null;
  inProgress.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  return inProgress[0];
}

export function parseLogEntries(logText, maxEntries = 3) {
  if (!logText) return [];
  const entries = [];
  const lines = logText.split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(
      /^-\s+(\S+)\s+\|\s+([^|]+?)\s+\|\s+([^|]+?)\s+\|\s+([^|]+?)\s+\|\s+([^|]+?)(?:\s+\|\s+verify=([^|\s]+))?(?:\s+\|\s+stale=(true|false))?(?:\s+\|\s+override=([^|\s]+))?\s*$/,
    );
    if (!m) continue;
    entries.push({
      timestamp: m[1].trim(),
      id: m[2].trim(),
      title: m[3].trim(),
      head: m[4].trim(),
      summary: m[5].trim(),
      verification: m[6] ? m[6].trim() : "UNVERIFIED",
      ...(m[7] ? { stale: m[7] === "true" } : {}),
      ...(m[8] ? { override: m[8].trim() } : {}),
    });
  }
  if (maxEntries > 0 && entries.length > maxEntries) {
    return entries.slice(entries.length - maxEntries).reverse();
  }
  return entries.reverse();
}

export function readRecentLogEntries(root, maxEntries = 3) {
  const text = readTextSafe(join(resolve(root), ...HANDOFF_LOG_REL.split("/")));
  return parseLogEntries(text, maxEntries);
}

export function ensurePlanFile(root) {
  const resolvedRoot = resolve(root);
  const fullPath = join(resolvedRoot, ...HANDOFF_PLAN_REL.split("/"));
  if (existsSync(fullPath)) return { created: false, path: HANDOFF_PLAN_REL };
  const safety = checkSafePathInRoot(resolvedRoot, HANDOFF_PLAN_REL, {
    allowAbsoluteInside: false,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!safety.ok) return { created: false, error: safety.error };
  const content = [
    "# Active Plan",
    "",
    "Update this file with current goals and upcoming task IDs.",
    "Use `ske handoff start <ID> --title \"...\"` to begin a task.",
    "",
  ].join("\n");
  writeFileAtomic(fullPath, content);
  return { created: true, path: HANDOFF_PLAN_REL };
}

function buildRecommendedAction(root, activeTask) {
  if (activeTask) {
    return "ske verify";
  }
  const cfg = readJsonSafe(join(resolve(root), "ske.config.json"));
  if (!cfg) return "ske init --mode local --tier standard";
  const resolved = resolveTier(cfg);
  const tier = resolved.ok ? resolved.tier : "standard";
  if (tier !== "strict") {
    return 'ske handoff start <TASK-ID> --title "<goal>" --allowed "<paths>"';
  }
  if (cfg.steered !== true) return "ske scan";
  return 'ske handoff start <ID> --title "<goal>"';
}

function formatStateMarkdown({ branch, head, activeTask, recentLog, recommendedAction }) {
  const build = (maxRecent, maxTitle, maxAllowed, maxSummary) => {
    const lines = [
      HANDOFF_STATE_HEADER,
      "# SKE State",
      `- Branch: \`${truncateText(branch, 48)}\` (\`${head}\`)`,
    ];
    if (activeTask) {
      const allowedText = activeTask.allowedPaths?.length
        ? truncateText(activeTask.allowedPaths.join(","), maxAllowed)
        : "any";
      lines.push(`- active_task: \`${activeTask.id}\` (${activeTask.status}, allowed: ${allowedText})`);
      if (maxTitle > 0 && activeTask.title) {
        lines.push(`- Goal: ${truncateText(activeTask.title, maxTitle)}`);
      }
    } else {
      lines.push("- active_task: null");
    }
    if (maxRecent > 0 && recentLog.length > 0) {
      lines.push("## Recent");
      for (const entry of recentLog.slice(0, maxRecent)) {
        const badge = entry.stale || entry.verification === "STALE"
          ? " [STALE]"
          : entry.verification === "ALLOW_UNVERIFIED"
            ? " [UNVERIFIED]"
            : "";
        lines.push(`- \`${entry.id}\` (${entry.head})${badge}: ${truncateText(entry.summary, maxSummary)}`);
      }
    }
    lines.push("## Next");
    lines.push(`- \`${truncateText(recommendedAction, 72)}\``);
    return `${lines.join("\n")}\n`;
  };

  let md = build(2, 56, 64, 52);
  if (md.length <= MAX_STATE_CHARS && md.trimEnd().split("\n").length <= MAX_STATE_LINES) return md;
  md = build(2, 32, 40, 32);
  if (md.length <= MAX_STATE_CHARS && md.trimEnd().split("\n").length <= MAX_STATE_LINES) return md;
  md = build(1, 0, 28, 32);
  if (md.length <= MAX_STATE_CHARS && md.trimEnd().split("\n").length <= MAX_STATE_LINES) return md;
  return build(0, 0, 20, 0);
}

function syncHandoffStateUnlocked(resolvedRoot) {
  const safety = checkSafePathInRoot(resolvedRoot, HANDOFF_STATE_REL, {
    allowAbsoluteInside: false,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!safety.ok) {
    return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "INVALID_PATH", error: safety.error };
  }
  ensurePlanFile(resolvedRoot);
  const { branch, head } = getGitHeadInfo(resolvedRoot);
  const activeTask = getActiveHandoffTask(resolvedRoot);
  const recentLog = readRecentLogEntries(resolvedRoot, 2);
  const recommendedAction = buildRecommendedAction(resolvedRoot, activeTask);
  const content = formatStateMarkdown({ branch, head, activeTask, recentLog, recommendedAction });
  writeFileAtomic(safety.fullPath, content);
  const lineCount = content.trimEnd().split("\n").length;
  const estimatedTokens = estimateTokens(content);
  return {
    ok: true,
    schemaVersion: CLI_JSON_SCHEMA_VERSION,
    path: HANDOFF_STATE_REL,
    branch,
    head,
    activeTask: activeTask
      ? { id: activeTask.id, title: activeTask.title, status: activeTask.status, allowedPaths: activeTask.allowedPaths }
      : null,
    recentLog,
    recommendedAction,
    lineCount,
    estimatedTokens,
    content,
  };
}

export function syncHandoffState(root) {
  const resolvedRoot = resolve(root);
  return withHandoffLock(resolvedRoot, () => syncHandoffStateUnlocked(resolvedRoot));
}

export function startHandoffTask(root, { id, title, allowedPaths = [] } = {}) {
  const resolvedRoot = resolve(root);
  const idCheck = validateTaskId(id);
  if (!idCheck.ok) {
    return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "INVALID_TASK_ID", error: idCheck.error };
  }
  const cleanTitle = String(title ?? "").trim();
  if (!cleanTitle) {
    return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "MISSING_TITLE", error: "Task '--title' must be a non-empty string." };
  }
  const pathsCheck = validateAllowedPaths(resolvedRoot, allowedPaths);
  if (!pathsCheck.ok) {
    return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "INVALID_ALLOWED_PATH", error: pathsCheck.error };
  }

  return withHandoffLock(resolvedRoot, () => {
    const rel = taskFileRel(idCheck.id);
    const safety = checkSafePathInRoot(resolvedRoot, rel, {
      allowAbsoluteInside: false,
      mustExist: false,
      rejectSymlink: true,
    });
    if (!safety.ok) {
      return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "INVALID_PATH", error: safety.error };
    }

    const existingRes = readJsonStrict(safety.fullPath);
    if (existingRes.exists && existingRes.error) {
      return {
        ok: false,
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
        errorCode: "CORRUPT_TASK_FILE",
        error: `Task file '${rel}' contains invalid JSON: ${existingRes.error}. Existing PLAN.md and LOG.md were not modified.`,
      };
    }
    const existing = existingRes.data && typeof existingRes.data === "object" && !Array.isArray(existingRes.data)
      ? existingRes.data
      : null;

    if (existing?.status === "IN_PROGRESS") {
      return {
        ok: false,
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
        errorCode: "TASK_ALREADY_ACTIVE",
        error: `Task '${idCheck.id}' is already IN_PROGRESS at ${rel}. Finish it with 'ske handoff done ${idCheck.id} --summary "..."' first.`,
      };
    }

    const now = new Date().toISOString();
    const task = {
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      id: idCheck.id,
      title: cleanTitle,
      status: "IN_PROGRESS",
      allowedPaths: pathsCheck.paths,
      createdAt: typeof existing?.createdAt === "string" ? existing.createdAt : now,
      updatedAt: now,
      summary: typeof existing?.summary === "string" ? existing.summary : null,
      verification: existing?.verification ?? null,
    };

    ensurePlanFile(resolvedRoot);
    writeFileAtomic(safety.fullPath, `${JSON.stringify(task, null, 2)}\n`);
    const stateSync = syncHandoffStateUnlocked(resolvedRoot);
    if (!stateSync.ok) return stateSync;

    const warnings = [];
    const statusRes = spawnSync("git", ["status", "--porcelain=v1"], {
      cwd: resolvedRoot,
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
    });
    if (statusRes.status === 0 && typeof statusRes.stdout === "string") {
      const dirtyFiles = [];
      for (const rawLine of statusRes.stdout.split(/\r?\n/)) {
        if (!rawLine || rawLine.length < 4) continue;
        const body = rawLine.slice(3).trim();
        const file = toPosix((body.includes(" -> ") ? body.split(" -> ").pop() : body).replace(/^"|"$/g, ""));
        if (isFingerprintExcluded(file)) continue;
        dirtyFiles.push(file);
      }
      if (dirtyFiles.length > 0) {
        const preview = dirtyFiles.slice(0, 5).join(", ");
        const suffix = dirtyFiles.length > 5 ? `, +${dirtyFiles.length - 5} more` : "";
        warnings.push(`Working tree already has modified/untracked file(s) before task start: ${preview}${suffix}. Commit or revert unrelated files if 'ske verify' flags them.`);
      }
    }

    return {
      ok: true,
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      action: "start",
      task,
      taskPath: rel,
      ...(warnings.length > 0 ? { warnings } : {}),
      state: {
        path: stateSync.path,
        branch: stateSync.branch,
        head: stateSync.head,
        lineCount: stateSync.lineCount,
        estimatedTokens: stateSync.estimatedTokens,
      },
      recommendedAction: "ske verify",
    };
  });
}

export function doneHandoffTask(root, { id, summary, allowUnverified = false } = {}) {
  const resolvedRoot = resolve(root);
  const idCheck = validateTaskId(id);
  if (!idCheck.ok) {
    return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "INVALID_TASK_ID", error: idCheck.error };
  }
  const cleanSummary = String(summary ?? "").replace(/\s+/g, " ").trim();
  if (!cleanSummary) {
    return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "MISSING_SUMMARY", error: "Task '--summary' must be a non-empty string." };
  }

  return withHandoffLock(resolvedRoot, () => {
    const rel = taskFileRel(idCheck.id);
    const safety = checkSafePathInRoot(resolvedRoot, rel, {
      allowAbsoluteInside: false,
      mustExist: false,
      rejectSymlink: true,
    });
    if (!safety.ok) {
      return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "INVALID_PATH", error: safety.error };
    }

    const existingRes = readJsonStrict(safety.fullPath);
    if (existingRes.exists && existingRes.error) {
      return {
        ok: false,
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
        errorCode: "CORRUPT_TASK_FILE",
        error: `Task file '${rel}' contains invalid JSON: ${existingRes.error}. Existing PLAN.md and LOG.md were not modified.`,
      };
    }
    const existing = existingRes.data;
    if (!existingRes.exists || !existing || typeof existing !== "object" || Array.isArray(existing)) {
      return {
        ok: false,
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
        errorCode: "TASK_NOT_FOUND",
        error: `Task '${idCheck.id}' not found at ${rel}. Run 'ske handoff start ${idCheck.id} --title "..."' first.`,
      };
    }
    if (existing.status === "DONE") {
      return {
        ok: false,
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
        errorCode: "TASK_ALREADY_DONE",
        error: `Task '${idCheck.id}' is already DONE at ${rel}. No duplicate entry was added to ${HANDOFF_LOG_REL}.`,
      };
    }

    const tier = resolveProjectTier(resolvedRoot);
    const lastVerify = readLastVerify(resolvedRoot);
    const verifyPassed = Boolean(lastVerify && lastVerify.ok === true && lastVerify.secretScan?.ok === true);
    const currentFp = computeTreeFingerprint(resolvedRoot);
    const hasSavedFp = typeof lastVerify?.treeFingerprint === "string" && lastVerify.treeFingerprint.length > 0;
    const evidenceStale = Boolean(lastVerify && (!hasSavedFp || lastVerify.treeFingerprint !== currentFp.fingerprint));

    if (tier === "strict" && !verifyPassed && !allowUnverified) {
      return {
        ok: false,
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
        errorCode: "VERIFICATION_REQUIRED",
        error: "Tier 'strict' requires a passing 'ske verify' (with clean secretScan) before 'ske handoff done'. Re-run 'ske verify' or pass --allow-unverified.",
        tier,
        lastVerifyOk: lastVerify?.ok ?? null,
        secretScanOk: lastVerify?.secretScan?.ok ?? null,
      };
    }

    if ((tier === "strict" || tier === "standard") && verifyPassed && evidenceStale && !allowUnverified) {
      return {
        ok: false,
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
        errorCode: "STALE_VERIFY_EVIDENCE",
        error: `Files changed after the last 'ske verify'. Run 'ske verify' again, then re-run 'ske handoff done ${idCheck.id} ...' (or pass --allow-unverified to close as [STALE]).`,
        tier,
        evidenceStale: true,
        savedTreeFingerprint: lastVerify?.treeFingerprint ?? null,
        currentTreeFingerprint: currentFp.fingerprint,
      };
    }

    const now = new Date().toISOString();
    const { head } = getGitHeadInfo(resolvedRoot);
    const verifyStatus = verifyPassed
      ? (evidenceStale ? "STALE" : "PASS")
      : allowUnverified
        ? "ALLOW_UNVERIFIED"
        : lastVerify?.ok === false
          ? "FAIL"
          : "UNVERIFIED";

    const verificationRecord = {
      status: verifyStatus,
      ok: evidenceStale ? false : verifyPassed,
      stale: evidenceStale,
      head: lastVerify?.head ?? head,
      treeFingerprint: lastVerify?.treeFingerprint ?? null,
      checkedAt: lastVerify?.verifiedAt ?? lastVerify?.timestamp ?? null,
      allowUnverified: allowUnverified === true,
    };

    const task = {
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      id: idCheck.id,
      title: typeof existing.title === "string" ? existing.title : idCheck.id,
      status: "DONE",
      allowedPaths: Array.isArray(existing.allowedPaths) ? existing.allowedPaths : [],
      createdAt: typeof existing.createdAt === "string" ? existing.createdAt : now,
      updatedAt: now,
      summary: cleanSummary,
      verification: verificationRecord,
    };

    writeFileAtomic(safety.fullPath, `${JSON.stringify(task, null, 2)}\n`);

    const logSafety = checkSafePathInRoot(resolvedRoot, HANDOFF_LOG_REL, {
      allowAbsoluteInside: false,
      mustExist: false,
      rejectSymlink: true,
    });
    if (!logSafety.ok) {
      return { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, errorCode: "INVALID_PATH", error: logSafety.error };
    }
    const existingLog = readTextSafe(logSafety.fullPath) || "# Handoff Log\n\n";
    const safeTitle = task.title.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
    const safeSummary = cleanSummary.replace(/\|/g, "/");
    const staleTag = evidenceStale ? " | stale=true" : "";
    const overrideTag = allowUnverified ? " | override=allow-unverified" : "";
    const entryLine = `- ${now} | ${task.id} | ${safeTitle} | ${head} | ${safeSummary} | verify=${verifyStatus}${staleTag}${overrideTag}\n`;
    const nextLog = existingLog.endsWith("\n") ? `${existingLog}${entryLine}` : `${existingLog}\n${entryLine}`;
    writeFileAtomic(logSafety.fullPath, nextLog);

    const stateSync = syncHandoffStateUnlocked(resolvedRoot);
    if (!stateSync.ok) return stateSync;

    const warnings = [];
    if (evidenceStale) {
      warnings.push("Verify evidence is stale (files changed after last 'ske verify'). Re-run 'ske verify' to refresh evidence.");
    }

    return {
      ok: true,
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      action: "done",
      task,
      taskPath: rel,
      logPath: HANDOFF_LOG_REL,
      verificationStatus: verifyStatus,
      evidenceStale,
      ...(warnings.length > 0 ? { warnings } : {}),
      state: {
        path: stateSync.path,
        branch: stateSync.branch,
        head: stateSync.head,
        lineCount: stateSync.lineCount,
        estimatedTokens: stateSync.estimatedTokens,
      },
      recommendedAction: "ske next",
    };
  });
}

export function getHandoffStatus(root) {
  const resolvedRoot = resolve(root);
  const { branch, head } = getGitHeadInfo(resolvedRoot);
  const tasks = listHandoffTasks(resolvedRoot);
  const activeTask = getActiveHandoffTask(resolvedRoot);
  const recentLog = readRecentLogEntries(resolvedRoot, 3);
  const statePath = join(resolvedRoot, ...HANDOFF_STATE_REL.split("/"));
  const stateText = readTextSafe(statePath);
  const lastVerify = readLastVerify(resolvedRoot);
  return {
    ok: true,
    schemaVersion: CLI_JSON_SCHEMA_VERSION,
    root: resolvedRoot,
    branch,
    head,
    stateExists: stateText != null,
    stateTokens: stateText != null ? estimateTokens(stateText) : 0,
    stateLines: stateText != null ? stateText.trimEnd().split("\n").length : 0,
    stateSummary: stateText != null ? stateText.trimEnd() : null,
    planExists: existsSync(join(resolvedRoot, ...HANDOFF_PLAN_REL.split("/"))),
    activeTask: activeTask
      ? { id: activeTask.id, title: activeTask.title, status: activeTask.status, allowedPaths: activeTask.allowedPaths }
      : null,
    tasks,
    recentLog,
    lastVerify: lastVerify
      ? { ok: lastVerify.ok === true, timestamp: lastVerify.timestamp ?? null, head: lastVerify.head ?? null }
      : null,
  };
}
