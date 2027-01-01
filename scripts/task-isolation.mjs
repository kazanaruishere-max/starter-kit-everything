// Single-host multi-agent task isolation engine (zero runtime dependencies, ESM).
// Provides atomic per-task leases with fencing tokens, allowedPaths/sharedPaths
// conflict detection, isolated git worktrees, and serial integration locking.
// Never mutates .handoff/STATE.md during parallel WORKING execution and never
// runs target-repo scripts unless --verify-cmd is explicitly supplied.

import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { resolveGitExcludePath } from "./exclude.mjs";
import { checkSafePathInRoot, toPosix } from "./fs-safe.mjs";
import { writeFileAtomic } from "./io-utils.mjs";
import { stagedFiles } from "./commands/secret-scan.mjs";
import { scanFilesForSecrets } from "./security.mjs";
import { resolveTierAndProfiles } from "./tier-config.mjs";

export const TASKS_DIR_REL = ".handoff/tasks";
export const WORKTREES_DIR_REL = ".handoff/worktrees";
export const INTEGRATION_LOCK_REL = ".ske/state/integration.lock";
export const DEFAULT_LEASE_TTL_MS = 30 * 60 * 1000;
export const SCHEMA_VERSION = 1;

export const TASK_STATES = Object.freeze([
  "AVAILABLE",
  "LEASED",
  "WORKING",
  "READY_FOR_INTEGRATION",
  "INTEGRATED",
  "BLOCKED",
]);

export const ACTIVE_PARALLEL_STATES = Object.freeze([
  "LEASED",
  "WORKING",
  "READY_FOR_INTEGRATION",
]);

export const ERROR_CODES = Object.freeze({
  TASK_NOT_FOUND: "TASK_NOT_FOUND",
  TASK_LOCKED: "TASK_LOCKED",
  LEASE_EXPIRED: "LEASE_EXPIRED",
  LEASE_HOLDER_ALIVE: "LEASE_HOLDER_ALIVE",
  LEASE_TOKEN_MISMATCH: "LEASE_TOKEN_MISMATCH",
  MAX_ATTEMPTS_EXCEEDED: "MAX_ATTEMPTS_EXCEEDED",
  SECRET_DETECTED: "SECRET_DETECTED",
  SHARED_PATH_CONFLICT: "SHARED_PATH_CONFLICT",
  SHARED_PATH_CONTRACT_REQUIRED: "SHARED_PATH_CONTRACT_REQUIRED",
  ALLOWED_PATH_VIOLATION: "ALLOWED_PATH_VIOLATION",
  REVIEWER_INDEPENDENCE_REQUIRED: "REVIEWER_INDEPENDENCE_REQUIRED",
  INVALID_TRANSITION: "INVALID_TRANSITION",
  INVALID_TASK_MANIFEST: "INVALID_TASK_MANIFEST",
  WORKTREE_CONFLICT: "WORKTREE_CONFLICT",
  INTEGRATION_FAILED: "INTEGRATION_FAILED",
  LEGACY_TASK_FORMAT: "LEGACY_TASK_FORMAT",
  LOCK_BUSY: "LOCK_BUSY",
});

const ALLOWED_TRANSITIONS = Object.freeze({
  AVAILABLE: new Set(["LEASED", "BLOCKED"]),
  LEASED: new Set(["WORKING", "AVAILABLE", "BLOCKED"]),
  WORKING: new Set(["READY_FOR_INTEGRATION", "AVAILABLE", "BLOCKED"]),
  READY_FOR_INTEGRATION: new Set(["INTEGRATED", "WORKING", "AVAILABLE", "BLOCKED"]),
  BLOCKED: new Set(["AVAILABLE", "WORKING"]),
  INTEGRATED: new Set([]),
});

export const TASK_ID_RE = /^[A-Z0-9][A-Z0-9_-]{1,63}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHELL_META_RE = /[;&|`$<>\\]/;

// ---- Validation & Path Helpers -------------------------------------------

export function isValidTaskId(taskId) {
  if (typeof taskId !== "string") return false;
  if (!TASK_ID_RE.test(taskId)) return false;
  if (taskId.startsWith("-") || taskId.includes("..") || taskId.includes("/") || taskId.includes("\\")) {
    return false;
  }
  return true;
}

export function isValidRefName(ref) {
  if (typeof ref !== "string" || !ref.trim()) return false;
  if (ref.startsWith("-") || /\s/.test(ref) || ref.includes("..") || ref.includes("\0") || SHELL_META_RE.test(ref)) {
    return false;
  }
  if (ref.endsWith("/") || ref.endsWith(".") || ref.endsWith(".lock") || ref.includes("//") || ref.includes("@{")) {
    return false;
  }
  return true;
}

export function normalizePatternPath(raw) {
  if (typeof raw !== "string") return { ok: false, error: "Path pattern must be a string." };
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("\0")) {
    return { ok: false, error: "Path pattern must be non-empty and contain no NUL bytes." };
  }
  if (trimmed.startsWith("-") && !trimmed.startsWith("./")) {
    return { ok: false, error: `Path pattern '${raw}' must not start with '-'.` };
  }
  if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("\\")) {
    return { ok: false, error: `Absolute path '${raw}' is not allowed in allowedPaths/sharedPaths.` };
  }
  const posix = toPosix(trimmed).replace(/^\.\//, "").replace(/\/+/g, "/").replace(/\/$/, "");
  if (!posix) return { ok: false, error: `Path pattern '${raw}' is empty after normalization.` };
  const segments = posix.split("/");
  if (segments.includes("..")) {
    return { ok: false, error: `Path traversal '${raw}' is not allowed in allowedPaths/sharedPaths.` };
  }
  return { ok: true, pattern: posix };
}

function globToRegExp(pattern) {
  let re = "^";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else {
        re += "[^/]*";
      }
    } else if (ch === "?") {
      re += "[^/]";
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  re += "(?:/.*)?$";
  return new RegExp(re);
}

function staticPrefix(pattern) {
  const parts = pattern.split("/");
  const out = [];
  for (const part of parts) {
    if (/[*?]/.test(part)) break;
    out.push(part);
  }
  return out.join("/");
}

function hasWildcard(pattern) {
  return /[*?]/.test(pattern);
}

export function pathMatchesPattern(filePath, pattern) {
  const normFile = normalizePatternPath(filePath);
  const normPat = normalizePatternPath(pattern);
  if (!normFile.ok || !normPat.ok) return false;
  const f = normFile.pattern;
  const p = normPat.pattern;
  if (f === p) return true;
  if (!hasWildcard(p)) {
    return f.startsWith(`${p}/`);
  }
  return globToRegExp(p).test(f);
}

export function patternsOverlap(rawA, rawB) {
  const aRes = normalizePatternPath(rawA);
  const bRes = normalizePatternPath(rawB);
  if (!aRes.ok || !bRes.ok) return false;
  const a = aRes.pattern;
  const b = bRes.pattern;
  if (a === b) return true;

  const aWild = hasWildcard(a);
  const bWild = hasWildcard(b);
  if (!aWild && !bWild) {
    return a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
  }
  if (!aWild && bWild) return globToRegExp(b).test(a);
  if (aWild && !bWild) return globToRegExp(a).test(b);

  // Both have wildcards: compare static directory prefixes conservatively.
  const pa = staticPrefix(a);
  const pb = staticPrefix(b);
  if (!pa || !pb) return true;
  return pa === pb || pa.startsWith(`${pb}/`) || pb.startsWith(`${pa}/`);
}

function readJsonFile(fullPath) {
  if (!existsSync(fullPath)) return { ok: false, missing: true, data: null, error: "File not found." };
  try {
    return { ok: true, missing: false, data: JSON.parse(readFileSync(fullPath, "utf8")), error: null };
  } catch (err) {
    return { ok: false, missing: false, data: null, error: err.message };
  }
}

function fail(code, message, extra = {}) {
  return { ok: false, code, error: message, ...extra };
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

function taskDirPath(root, taskId) {
  return join(resolve(root), ...TASKS_DIR_REL.split("/"), taskId);
}

function taskFiles(root, taskId) {
  const dir = taskDirPath(root, taskId);
  return {
    dir,
    taskJson: join(dir, "task.json"),
    stateJson: join(dir, "state.json"),
    leaseJson: join(dir, "lease.json"),
    evidenceJson: join(dir, "evidence.json"),
    lockFile: join(dir, ".lock"),
    legacyJson: join(resolve(root), ...TASKS_DIR_REL.split("/"), `${taskId}.json`),
  };
}

function defaultWorktreeRel(taskId) {
  return `${WORKTREES_DIR_REL}/${taskId}`;
}

function defaultBranchName(taskId) {
  return `ske/${taskId}`;
}

function canTransition(from, to) {
  const allowed = ALLOWED_TRANSITIONS[from];
  return Boolean(allowed && allowed.has(to));
}

// ---- Git Helpers (execFileSync only, no shell) ---------------------------

function runGit(cwd, args, { allowFail = false } = {}) {
  try {
    const stdout = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, status: 0, stdout, stderr: "" };
  } catch (err) {
    const stdout = typeof err?.stdout === "string" ? err.stdout : "";
    const stderr = typeof err?.stderr === "string" ? err.stderr : String(err?.message ?? "");
    const status = typeof err?.status === "number" ? err.status : 1;
    if (allowFail) return { ok: false, status, stdout, stderr };
    return { ok: false, status, stdout, stderr };
  }
}

function ensureWorktreeExcluded(root) {
  const res = resolveGitExcludePath(root);
  if (!res.ok || !res.excludePath) return { ok: false, updated: false, error: res.error };
  const entry = `${WORKTREES_DIR_REL}/`;
  const existing = existsSync(res.excludePath) ? readFileSync(res.excludePath, "utf8") : "";
  const lines = existing.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes(entry) || lines.includes(`/${entry}`) || lines.includes(WORKTREES_DIR_REL)) {
    return { ok: true, updated: false, excludePath: res.excludePath };
  }
  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  const prefix = existing.length === 0 ? "" : (existing.endsWith("\n") ? "" : eol);
  const next = `${existing}${prefix}${entry}${eol}`;
  writeFileAtomic(res.excludePath, next);
  return { ok: true, updated: true, excludePath: res.excludePath };
}

function getHeadSha(cwd) {
  const res = runGit(cwd, ["rev-parse", "--verify", "HEAD"]);
  if (!res.ok) return null;
  const sha = res.stdout.trim();
  return /^[0-9a-f]{40}$/i.test(sha) ? sha : null;
}

function getCurrentBranch(cwd) {
  const res = runGit(cwd, ["branch", "--show-current"]);
  if (!res.ok) return null;
  const branch = res.stdout.trim();
  return branch || null;
}

function branchExists(cwd, branch) {
  if (!isValidRefName(branch)) return false;
  const res = runGit(cwd, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { allowFail: true });
  return res.ok;
}

function isWorkingTreeClean(cwd, { ignoreTaskRuntime = false } = {}) {
  const res = runGit(cwd, ["status", "--porcelain=v1", "-uall"]);
  if (!res.ok) return { ok: false, clean: false, entries: [], error: res.stderr.trim() };
  let entries = res.stdout.split(/\r?\n/).filter(Boolean);
  if (ignoreTaskRuntime) {
    entries = entries.filter((line) => {
      const p = toPosix(line.slice(3).trim().replace(/^"|"$/g, ""));
      return !(
        p === TASKS_DIR_REL ||
        p.startsWith(`${TASKS_DIR_REL}/`) ||
        p === WORKTREES_DIR_REL ||
        p.startsWith(`${WORKTREES_DIR_REL}/`) ||
        p === INTEGRATION_LOCK_REL
      );
    });
  }
  return { ok: true, clean: entries.length === 0, entries, error: null };
}

function collectChangedPaths(worktreeDir, baseCommit) {
  const changed = new Set();
  const statusRes = runGit(worktreeDir, ["status", "--porcelain=v1", "-uall", "-z"]);
  if (!statusRes.ok) {
    return { ok: false, paths: [], error: statusRes.stderr.trim() || "git status failed" };
  }
  const tokens = statusRes.stdout.split("\0").filter(Boolean);
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i];
    const xy = entry.slice(0, 2);
    const pathPart = entry.slice(3);
    if (pathPart) changed.add(toPosix(pathPart));
    if (xy[0] === "R" || xy[0] === "C" || xy[1] === "R" || xy[1] === "C") {
      const origPath = tokens[i + 1];
      if (origPath) changed.add(toPosix(origPath));
      i += 1;
    }
  }

  if (baseCommit && /^[0-9a-f]{7,40}$/i.test(baseCommit)) {
    const diffRes = runGit(worktreeDir, ["diff", "--name-status", "-z", baseCommit, "HEAD", "--"], { allowFail: true });
    if (diffRes.ok && diffRes.stdout) {
      const parts = diffRes.stdout.split("\0").filter(Boolean);
      for (let i = 0; i < parts.length; i += 1) {
        const status = parts[i];
        if (status.startsWith("R") || status.startsWith("C")) {
          if (parts[i + 1]) changed.add(toPosix(parts[i + 1]));
          if (parts[i + 2]) changed.add(toPosix(parts[i + 2]));
          i += 2;
        } else {
          if (parts[i + 1]) changed.add(toPosix(parts[i + 1]));
          i += 1;
        }
      }
    }
  }

  return { ok: true, paths: [...changed].sort(), error: null };
}

// ---- Atomic Lock Helpers -------------------------------------------------

function inspectLockFile(lockPath) {
  if (!existsSync(lockPath)) return { exists: false, info: null };
  const parsed = readJsonFile(lockPath);
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object") {
    return { exists: true, info: { pid: null, token: null, createdAt: null, ageSeconds: null, alive: false } };
  }
  const pid = Number.isInteger(parsed.data.pid) ? parsed.data.pid : null;
  const createdMs = parsed.data.createdAt ? Date.parse(parsed.data.createdAt) : NaN;
  const ageSeconds = Number.isFinite(createdMs) ? Math.max(0, Math.round((Date.now() - createdMs) / 1000)) : null;
  return {
    exists: true,
    info: {
      pid,
      token: typeof parsed.data.token === "string" ? parsed.data.token : null,
      createdAt: typeof parsed.data.createdAt === "string" ? parsed.data.createdAt : null,
      ageSeconds,
      alive: pid ? isPidAlive(pid) : false,
    },
  };
}

function acquireExclusiveLock(lockPath, busyCode, label) {
  mkdirSync(dirname(lockPath), { recursive: true });
  const token = randomUUID();
  const payload = { pid: process.pid, token, createdAt: new Date().toISOString() };
  let fd;
  try {
    fd = openSync(lockPath, "wx");
    writeFileSync(fd, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    closeSync(fd);
    return { ok: true, token, lockPath };
  } catch (err) {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
    if (err?.code === "EEXIST") {
      const existing = inspectLockFile(lockPath);
      const pidLabel = existing.info?.pid ?? "unknown";
      const ageLabel = existing.info?.ageSeconds ?? "unknown";
      const aliveLabel = existing.info?.alive ? "active" : "stale/unknown";
      return fail(
        busyCode,
        `${label} lock is busy (pid=${pidLabel}, age=${ageLabel}s, status=${aliveLabel}).`,
        { lockPath, lockInfo: existing.info },
      );
    }
    return fail(busyCode, `Failed to acquire ${label} lock: ${err.message}`, { lockPath });
  }
}

function releaseExclusiveLock(lockPath, token) {
  if (!token || !existsSync(lockPath)) return;
  const parsed = readJsonFile(lockPath);
  if (parsed.ok && parsed.data?.token === token) {
    try {
      unlinkSync(lockPath);
    } catch {
      // Already removed after token verification.
    }
  }
}

function withTaskLock(root, taskId, fn) {
  const files = taskFiles(root, taskId);
  if (!existsSync(files.dir)) {
    if (existsSync(files.legacyJson)) {
      return fail(
        ERROR_CODES.LEGACY_TASK_FORMAT,
        `Task '${taskId}' uses legacy v0.2.0 format (${TASKS_DIR_REL}/${taskId}.json). Run 'ske task migrate ${taskId}' first.`,
      );
    }
    return fail(ERROR_CODES.TASK_NOT_FOUND, `Task '${taskId}' not found at ${TASKS_DIR_REL}/${taskId}/.`);
  }
  const lock = acquireExclusiveLock(files.lockFile, ERROR_CODES.TASK_LOCKED, `task '${taskId}'`);
  if (!lock.ok) return lock;
  try {
    return fn(files);
  } finally {
    releaseExclusiveLock(files.lockFile, lock.token);
  }
}

export function withIntegrationLock(root, fn) {
  const lockPath = join(resolve(root), ...INTEGRATION_LOCK_REL.split("/"));
  const lock = acquireExclusiveLock(lockPath, ERROR_CODES.LOCK_BUSY, "integration");
  if (!lock.ok) return lock;
  try {
    return fn(lockPath);
  } finally {
    releaseExclusiveLock(lockPath, lock.token);
  }
}

// ---- Manifest & Lease Validators -----------------------------------------

export function validateTaskManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return { ok: false, errors: ["task.json must be a JSON object."] };
  }
  if (manifest.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`task.json schemaVersion must be ${SCHEMA_VERSION}.`);
  }
  if (!isValidTaskId(manifest.taskId)) {
    errors.push(`Invalid taskId '${manifest.taskId}'. Must match ${TASK_ID_RE}.`);
  }
  if (typeof manifest.title !== "string" || !manifest.title.trim()) {
    errors.push("task.json title must be a non-empty string.");
  }
  for (const field of ["allowedPaths", "sharedPaths", "dependsOn"]) {
    if (!Array.isArray(manifest[field])) {
      errors.push(`task.json ${field} must be an array.`);
    }
  }
  if (Array.isArray(manifest.allowedPaths)) {
    for (const p of manifest.allowedPaths) {
      const norm = normalizePatternPath(p);
      if (!norm.ok) errors.push(`allowedPaths: ${norm.error}`);
    }
  }
  if (Array.isArray(manifest.sharedPaths)) {
    for (const p of manifest.sharedPaths) {
      const norm = normalizePatternPath(p);
      if (!norm.ok) errors.push(`sharedPaths: ${norm.error}`);
    }
  }
  if (manifest.contractLock !== undefined && typeof manifest.contractLock !== "boolean") {
    errors.push("task.json contractLock must be a boolean.");
  }
  if (manifest.maxAttempts !== undefined && manifest.maxAttempts !== null) {
    if (!Number.isInteger(manifest.maxAttempts) || manifest.maxAttempts < 1) {
      errors.push("task.json maxAttempts must be a positive integer.");
    }
  }
  if (manifest.baseBranch !== undefined && manifest.baseBranch !== null && !isValidRefName(manifest.baseBranch)) {
    errors.push(`Invalid baseBranch '${manifest.baseBranch}'.`);
  }
  if (manifest.baseCommit !== undefined && manifest.baseCommit !== null && !/^[0-9a-f]{7,40}$/i.test(String(manifest.baseCommit))) {
    errors.push(`Invalid baseCommit '${manifest.baseCommit}'.`);
  }
  return { ok: errors.length === 0, errors };
}

export function validateLeaseObject(lease) {
  const errors = [];
  if (!lease || typeof lease !== "object" || Array.isArray(lease)) {
    return { ok: false, errors: ["lease.json must be a JSON object."] };
  }
  if (lease.schemaVersion !== SCHEMA_VERSION) errors.push(`lease.json schemaVersion must be ${SCHEMA_VERSION}.`);
  if (!isValidTaskId(lease.taskId)) errors.push(`lease.json invalid taskId '${lease.taskId}'.`);
  if (typeof lease.leaseToken !== "string" || !UUID_RE.test(lease.leaseToken)) {
    errors.push("lease.json leaseToken must be a valid UUID.");
  }
  if (lease.reviewerAgent !== undefined && lease.reviewerAgent !== null && (typeof lease.reviewerAgent !== "string" || !lease.reviewerAgent.trim())) {
    errors.push("lease.json reviewerAgent must be a non-empty string.");
  }
  if (!Number.isInteger(lease.holderPid) || lease.holderPid < 1) {
    errors.push("lease.json holderPid must be a positive integer.");
  }
  if (typeof lease.host !== "string" || !lease.host.trim()) {
    errors.push("lease.json host must be a non-empty string.");
  }
  if (typeof lease.worktreePath !== "string" || !lease.worktreePath.trim()) {
    errors.push("lease.json worktreePath must be a non-empty string.");
  }
  if (!TASK_STATES.includes(lease.state)) {
    errors.push(`lease.json invalid state '${lease.state}'.`);
  }
  for (const tsField of ["acquiredAt", "heartbeatAt", "expiresAt"]) {
    if (typeof lease[tsField] !== "string" || !Number.isFinite(Date.parse(lease[tsField]))) {
      errors.push(`lease.json ${tsField} must be a valid ISO timestamp.`);
    }
  }
  return { ok: errors.length === 0, errors };
}

function readTaskBundle(root, taskId) {
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'. Must match ${TASK_ID_RE}.`);
  }
  const files = taskFiles(root, taskId);
  if (!existsSync(files.dir)) {
    if (existsSync(files.legacyJson)) {
      return fail(ERROR_CODES.LEGACY_TASK_FORMAT, `Task '${taskId}' uses legacy v0.2.0 format.`);
    }
    return fail(ERROR_CODES.TASK_NOT_FOUND, `Task '${taskId}' not found.`);
  }
  const taskRes = readJsonFile(files.taskJson);
  if (!taskRes.ok) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Failed to read task.json for '${taskId}': ${taskRes.error}`);
  }
  const stateRes = readJsonFile(files.stateJson);
  if (!stateRes.ok) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Failed to read state.json for '${taskId}': ${stateRes.error}`);
  }
  const leaseRes = existsSync(files.leaseJson) ? readJsonFile(files.leaseJson) : { ok: true, missing: true, data: null };
  const evidenceRes = existsSync(files.evidenceJson) ? readJsonFile(files.evidenceJson) : { ok: true, missing: true, data: null };
  return {
    ok: true,
    files,
    task: taskRes.data,
    state: stateRes.data,
    lease: leaseRes.ok ? leaseRes.data : null,
    leaseError: leaseRes.ok || leaseRes.missing ? null : leaseRes.error,
    evidence: evidenceRes.ok ? evidenceRes.data : null,
  };
}

function verifyActiveLease(lease, { leaseToken, nowMs = Date.now() }) {
  if (!lease) {
    return fail(ERROR_CODES.LEASE_TOKEN_MISMATCH, "Task has no active lease.");
  }
  if (!leaseToken || lease.leaseToken !== leaseToken) {
    return fail(ERROR_CODES.LEASE_TOKEN_MISMATCH, "Lease token mismatch; mutation rejected.");
  }
  const expiresMs = Date.parse(lease.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return fail(ERROR_CODES.LEASE_EXPIRED, `Lease expired at ${lease.expiresAt}. Reclaim explicitly before retrying.`);
  }
  return { ok: true };
}

function collectPairwiseOverlaps(taskA, taskB) {
  const aAllowed = taskA.allowedPaths ?? [];
  const aShared = taskA.sharedPaths ?? [];
  const bAllowed = taskB.allowedPaths ?? [];
  const bShared = taskB.sharedPaths ?? [];
  const overlapped = [];
  const seenKeys = new Set();

  const pushOverlap = (kind, rawA, rawB) => {
    if (!patternsOverlap(rawA, rawB)) return;
    const normA = normalizePatternPath(rawA).pattern ?? toPosix(rawA);
    const normB = normalizePatternPath(rawB).pattern ?? toPosix(rawB);
    const pairKey = normA <= normB ? `${normA}<->${normB}` : `${normB}<->${normA}`;
    if (seenKeys.has(pairKey)) return;
    seenKeys.add(pairKey);
    overlapped.push({ kind, candidate: normA, active: normB });
  };

  // Contract-first separation: sharedPaths are checked independently first (highest priority),
  // then allowedPaths, then cross-overlaps, deduplicating identical path pairs.
  for (const cs of aShared) {
    for (const os of bShared) pushOverlap("shared", cs, os);
  }
  for (const ca of aAllowed) {
    for (const ob of bAllowed) pushOverlap("allowed", ca, ob);
  }
  for (const ca of aAllowed) {
    for (const os of bShared) pushOverlap("cross", ca, os);
  }
  for (const cs of aShared) {
    for (const ob of bAllowed) pushOverlap("cross", cs, ob);
  }

  return overlapped;
}

function checkPathConflicts(root, candidateTask, excludeTaskId) {
  const tasksBase = join(resolve(root), ...TASKS_DIR_REL.split("/"));
  if (!existsSync(tasksBase)) return { ok: true, conflicts: [] };
  const conflicts = [];

  for (const entry of readdirSync(tasksBase, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === excludeTaskId) continue;
    if (!isValidTaskId(entry.name)) continue;
    const other = readTaskBundle(root, entry.name);
    if (!other.ok) continue;
    if (!ACTIVE_PARALLEL_STATES.includes(other.state?.status)) continue;

    const overlapped = collectPairwiseOverlaps(candidateTask, other.task);
    if (overlapped.length > 0) {
      conflicts.push({
        taskId: entry.name,
        ownerId: other.lease?.ownerId ?? other.state?.ownerId ?? "unknown",
        status: other.state.status,
        paths: overlapped,
      });
    }
  }

  if (conflicts.length > 0) {
    const details = conflicts
      .map((c) => `${c.taskId} (owner=${c.ownerId}, status=${c.status}: ${c.paths.map((p) => `[${p.kind}] ${p.candidate}<->${p.active}`).join(", ")})`)
      .join("; ");
    return fail(
      ERROR_CODES.SHARED_PATH_CONFLICT,
      `Path conflict with active task(s): ${details}`,
      { conflicts },
    );
  }
  return { ok: true, conflicts: [] };
}

function validateChangedPathsAgainstAllowed(changedPaths, allowedPaths, sharedPaths = [], { contractLock = false } = {}) {
  const violations = [];
  const sharedViolations = [];
  for (const p of changedPaths) {
    const inShared = sharedPaths.some((pat) => pathMatchesPattern(p, pat));
    if (inShared) {
      if (!contractLock) {
        sharedViolations.push(p);
      }
      continue;
    }
    const allowed = allowedPaths.some((pat) => pathMatchesPattern(p, pat));
    if (!allowed) violations.push(p);
  }
  return { violations, sharedViolations };
}

function readProjectReviewPolicy(root) {
  const cfgPath = join(resolve(root), "ske.config.json");
  if (!existsSync(cfgPath)) {
    return { ok: true, mode: "local", tier: "standard", requiresIndependentReviewer: false, source: "default" };
  }
  const parsed = readJsonFile(cfgPath);
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object") {
    return { ok: false, error: `Invalid ske.config.json: ${parsed.error ?? "expected object"}`, requiresIndependentReviewer: true };
  }
  const resolved = resolveTierAndProfiles(parsed.data);
  if (!resolved.ok) {
    return { ok: false, error: resolved.error, requiresIndependentReviewer: true };
  }
  const mode = parsed.data.mode === "team" ? "team" : "local";
  const requiresIndependentReviewer = resolved.tier === "strict" || mode === "team";
  return { ok: true, mode, tier: resolved.tier, requiresIndependentReviewer, source: resolved.source };
}

// ---- Public Task Isolation Operations ------------------------------------

export function listTasks(root) {
  const resolvedRoot = resolve(root);
  const base = join(resolvedRoot, ...TASKS_DIR_REL.split("/"));
  if (!existsSync(base)) return { ok: true, tasks: [], legacyTasks: [] };

  const tasks = [];
  const legacyTasks = [];
  const nowMs = Date.now();

  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      const bundle = readTaskBundle(resolvedRoot, entry.name);
      if (!bundle.ok) {
        tasks.push({ taskId: entry.name, status: "INVALID", error: bundle.error, code: bundle.code });
        continue;
      }
      const expiresMs = bundle.lease ? Date.parse(bundle.lease.expiresAt) : NaN;
      const leaseExpired = Boolean(bundle.lease && Number.isFinite(expiresMs) && expiresMs <= nowMs);
      tasks.push({
        taskId: bundle.task.taskId,
        title: bundle.task.title,
        status: bundle.state.status,
        ownerId: bundle.lease?.ownerId ?? bundle.state.ownerId ?? null,
        branch: bundle.state.branch ?? bundle.lease?.branch ?? null,
        worktreePath: bundle.state.worktreePath ?? bundle.lease?.worktreePath ?? null,
        leaseExpired,
        expiresAt: bundle.lease?.expiresAt ?? null,
        verificationStatus: bundle.state.verificationStatus ?? bundle.evidence?.status ?? null,
        allowedPaths: bundle.task.allowedPaths,
        sharedPaths: bundle.task.sharedPaths,
      });
    } else if (entry.isFile() && entry.name.endsWith(".json")) {
      const legacyId = entry.name.slice(0, -5);
      legacyTasks.push({
        taskId: legacyId,
        path: `${TASKS_DIR_REL}/${entry.name}`,
        format: "legacy-v0.2.0",
      });
    }
  }

  return { ok: true, tasks, legacyTasks };
}

export function getTaskStatus(root, taskId) {
  const bundle = readTaskBundle(resolve(root), taskId);
  if (!bundle.ok) return bundle;
  const nowMs = Date.now();
  const expiresMs = bundle.lease ? Date.parse(bundle.lease.expiresAt) : NaN;
  const leaseExpired = Boolean(bundle.lease && Number.isFinite(expiresMs) && expiresMs <= nowMs);
  return {
    ok: true,
    task: bundle.task,
    state: bundle.state,
    lease: bundle.lease,
    leaseExpired,
    evidence: bundle.evidence,
  };
}

export function createTask(root, options = {}) {
  const resolvedRoot = resolve(root);
  const taskId = options.taskId;
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'. Must match ${TASK_ID_RE}.`);
  }
  const files = taskFiles(resolvedRoot, taskId);
  if (existsSync(files.dir)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Task '${taskId}' already exists.`);
  }

  const allowedPaths = [];
  for (const p of options.allowedPaths ?? []) {
    const norm = normalizePatternPath(p);
    if (!norm.ok) return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `allowedPaths: ${norm.error}`);
    allowedPaths.push(norm.pattern);
  }
  const sharedPaths = [];
  for (const p of options.sharedPaths ?? []) {
    const norm = normalizePatternPath(p);
    if (!norm.ok) return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `sharedPaths: ${norm.error}`);
    sharedPaths.push(norm.pattern);
  }

  const baseBranch = options.baseBranch ?? getCurrentBranch(resolvedRoot) ?? "main";
  if (!isValidRefName(baseBranch)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid baseBranch '${baseBranch}'.`);
  }
  const baseCommit = options.baseCommit ?? getHeadSha(resolvedRoot);
  const now = new Date().toISOString();

  const task = {
    schemaVersion: SCHEMA_VERSION,
    taskId,
    title: typeof options.title === "string" && options.title.trim() ? options.title.trim() : taskId,
    allowedPaths,
    sharedPaths,
    contractLock: Boolean(options.contractLock),
    ...(options.maxAttempts !== undefined && options.maxAttempts !== null ? { maxAttempts: options.maxAttempts } : {}),
    dependsOn: Array.isArray(options.dependsOn) ? options.dependsOn : [],
    baseBranch,
    baseCommit: baseCommit ?? null,
    acceptanceCriteria: Array.isArray(options.acceptanceCriteria) ? options.acceptanceCriteria : [],
    createdAt: now,
    updatedAt: now,
  };
  const validation = validateTaskManifest(task);
  if (!validation.ok) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, validation.errors.join(" "), { errors: validation.errors });
  }

  const state = {
    schemaVersion: SCHEMA_VERSION,
    taskId,
    status: "AVAILABLE",
    attempts: 0,
    ownerId: null,
    worktreePath: defaultWorktreeRel(taskId),
    branch: defaultBranchName(taskId),
    updatedAt: now,
    lastError: null,
    lastTransition: { from: null, to: "AVAILABLE", at: now },
    integratedCommit: null,
    verificationStatus: null,
  };

  if (options.dryRun) {
    return { ok: true, dryRun: true, task, state };
  }

  mkdirSync(files.dir, { recursive: true });
  writeFileAtomic(files.taskJson, `${JSON.stringify(task, null, 2)}\n`);
  writeFileAtomic(files.stateJson, `${JSON.stringify(state, null, 2)}\n`);
  return { ok: true, task, state };
}

function enforceMaxAttempts(bundle, files, now = new Date().toISOString()) {
  const maxAttempts = bundle.task?.maxAttempts;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) return { ok: true };
  const attempts = bundle.state?.attempts ?? 0;
  if (attempts < maxAttempts) return { ok: true };

  const fromStatus = bundle.state.status;
  const blockedState = {
    ...bundle.state,
    status: "BLOCKED",
    ownerId: null,
    updatedAt: now,
    lastError: `${ERROR_CODES.MAX_ATTEMPTS_EXCEEDED}: reached maxAttempts (${maxAttempts}). Human operator must review the root cause before retrying.`,
    lastTransition: { from: fromStatus, to: "BLOCKED", at: now },
  };
  writeFileAtomic(files.stateJson, `${JSON.stringify(blockedState, null, 2)}\n`);
  return fail(
    ERROR_CODES.MAX_ATTEMPTS_EXCEEDED,
    `Task '${bundle.task.taskId}' reached maxAttempts (${maxAttempts}) and transitioned to BLOCKED. Human operator must review the root cause before retrying.`,
    { attempts, maxAttempts, state: blockedState },
  );
}

export function claimTask(root, taskId, { ownerId = "agent", ttlMs = DEFAULT_LEASE_TTL_MS, dryRun = false } = {}) {
  const resolvedRoot = resolve(root);
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'.`);
  }
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, "ttlMs must be a positive number.");
  }

  return withTaskLock(resolvedRoot, taskId, (files) => {
    const bundle = readTaskBundle(resolvedRoot, taskId);
    if (!bundle.ok) return bundle;

    if (bundle.state.status !== "AVAILABLE") {
      return fail(
        ERROR_CODES.INVALID_TRANSITION,
        `Cannot claim task '${taskId}' in state '${bundle.state.status}'. Expected 'AVAILABLE'.`,
      );
    }

    const attemptsCheck = enforceMaxAttempts(bundle, files);
    if (!attemptsCheck.ok) return attemptsCheck;

    const conflict = checkPathConflicts(resolvedRoot, bundle.task, taskId);
    if (!conflict.ok) return conflict;

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + ttlMs).toISOString();
    const leaseToken = randomUUID();
    const worktreePath = bundle.state.worktreePath ?? defaultWorktreeRel(taskId);
    const branch = bundle.state.branch ?? defaultBranchName(taskId);

    const lease = {
      schemaVersion: SCHEMA_VERSION,
      taskId,
      ownerId: String(ownerId || "agent"),
      leaseToken,
      holderPid: process.pid,
      host: hostname(),
      worktreePath,
      branch,
      state: "LEASED",
      acquiredAt: now,
      heartbeatAt: now,
      expiresAt,
    };

    const nextState = {
      ...bundle.state,
      status: "LEASED",
      attempts: (bundle.state.attempts ?? 0) + 1,
      ownerId: lease.ownerId,
      worktreePath,
      branch,
      updatedAt: now,
      lastError: null,
      lastTransition: { from: bundle.state.status, to: "LEASED", at: now },
    };

    if (dryRun) return { ok: true, dryRun: true, lease, state: nextState };

    writeFileAtomic(files.leaseJson, `${JSON.stringify(lease, null, 2)}\n`);
    writeFileAtomic(files.stateJson, `${JSON.stringify(nextState, null, 2)}\n`);
    return { ok: true, lease, state: nextState };
  });
}

export function startTask(root, taskId, { leaseToken, dryRun = false } = {}) {
  const resolvedRoot = resolve(root);
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'.`);
  }

  return withTaskLock(resolvedRoot, taskId, (files) => {
    const bundle = readTaskBundle(resolvedRoot, taskId);
    if (!bundle.ok) return bundle;

    const leaseCheck = verifyActiveLease(bundle.lease, { leaseToken });
    if (!leaseCheck.ok) return leaseCheck;

    if (!canTransition(bundle.state.status, "WORKING")) {
      return fail(
        ERROR_CODES.INVALID_TRANSITION,
        `Cannot start task '${taskId}' from state '${bundle.state.status}'.`,
      );
    }

    const conflict = checkPathConflicts(resolvedRoot, bundle.task, taskId);
    if (!conflict.ok) return conflict;

    const worktreeRel = bundle.state.worktreePath ?? defaultWorktreeRel(taskId);
    const worktreeCheck = checkSafePathInRoot(resolvedRoot, worktreeRel, { rejectSymlink: true });
    if (!worktreeCheck.ok) {
      return fail(ERROR_CODES.INVALID_TASK_MANIFEST, worktreeCheck.error);
    }
    const branch = bundle.state.branch ?? defaultBranchName(taskId);
    if (!isValidRefName(branch)) {
      return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid branch '${branch}'.`);
    }

    const baseRef = bundle.task.baseCommit ?? bundle.task.baseBranch ?? "HEAD";
    if (!isValidRefName(baseRef)) {
      return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid base ref '${baseRef}'.`);
    }

    if (dryRun) {
      return { ok: true, dryRun: true, taskId, worktreePath: worktreeRel, branch };
    }

    ensureWorktreeExcluded(resolvedRoot);
    if (!existsSync(worktreeCheck.fullPath)) {
      mkdirSync(dirname(worktreeCheck.fullPath), { recursive: true });
      const args = branchExists(resolvedRoot, branch)
        ? ["worktree", "add", "--", worktreeCheck.fullPath, branch]
        : ["worktree", "add", "-b", branch, "--", worktreeCheck.fullPath, baseRef];
      const addRes = runGit(resolvedRoot, args);
      if (!addRes.ok) {
        return fail(
          ERROR_CODES.WORKTREE_CONFLICT,
          `Failed to create worktree '${worktreeRel}' on branch '${branch}': ${addRes.stderr.trim() || addRes.stdout.trim()}`,
        );
      }
    }

    const now = new Date().toISOString();
    const nextLease = {
      ...bundle.lease,
      state: "WORKING",
      worktreePath: worktreeRel,
      branch,
      heartbeatAt: now,
    };
    const nextState = {
      ...bundle.state,
      status: "WORKING",
      worktreePath: worktreeRel,
      branch,
      updatedAt: now,
      lastError: null,
      lastTransition: { from: bundle.state.status, to: "WORKING", at: now },
    };

    writeFileAtomic(files.leaseJson, `${JSON.stringify(nextLease, null, 2)}\n`);
    writeFileAtomic(files.stateJson, `${JSON.stringify(nextState, null, 2)}\n`);
    return { ok: true, lease: nextLease, state: nextState, worktreeAbsPath: worktreeCheck.fullPath };
  });
}

export function heartbeatTask(root, taskId, { leaseToken, ttlMs = DEFAULT_LEASE_TTL_MS } = {}) {
  const resolvedRoot = resolve(root);
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'.`);
  }
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, "ttlMs must be a positive number.");
  }

  return withTaskLock(resolvedRoot, taskId, (files) => {
    const bundle = readTaskBundle(resolvedRoot, taskId);
    if (!bundle.ok) return bundle;

    const nowMs = Date.now();
    const leaseCheck = verifyActiveLease(bundle.lease, { leaseToken, nowMs });
    if (!leaseCheck.ok) return leaseCheck;

    const now = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + ttlMs).toISOString();
    const nextLease = {
      ...bundle.lease,
      heartbeatAt: now,
      expiresAt,
      holderPid: process.pid,
    };

    writeFileAtomic(files.leaseJson, `${JSON.stringify(nextLease, null, 2)}\n`);
    return { ok: true, lease: nextLease };
  });
}

export function markTaskReady(root, taskId, { leaseToken, command = "manual", exitCode = 0, status = "PASS" } = {}) {
  const resolvedRoot = resolve(root);
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'.`);
  }

  return withTaskLock(resolvedRoot, taskId, (files) => {
    const bundle = readTaskBundle(resolvedRoot, taskId);
    if (!bundle.ok) return bundle;

    const leaseCheck = verifyActiveLease(bundle.lease, { leaseToken });
    if (!leaseCheck.ok) return leaseCheck;

    if (!canTransition(bundle.state.status, "READY_FOR_INTEGRATION")) {
      return fail(
        ERROR_CODES.INVALID_TRANSITION,
        `Cannot mark task '${taskId}' ready from state '${bundle.state.status}'. Expected 'WORKING'.`,
      );
    }

    const worktreeRel = bundle.state.worktreePath ?? defaultWorktreeRel(taskId);
    const worktreeCheck = checkSafePathInRoot(resolvedRoot, worktreeRel, { rejectSymlink: true });
    if (!worktreeCheck.ok || !existsSync(worktreeCheck.fullPath)) {
      return fail(
        ERROR_CODES.WORKTREE_CONFLICT,
        `Worktree '${worktreeRel}' does not exist for task '${taskId}'.`,
      );
    }

    const changedRes = collectChangedPaths(worktreeCheck.fullPath, bundle.task.baseCommit);
    if (!changedRes.ok) {
      return fail(ERROR_CODES.WORKTREE_CONFLICT, `Unable to inspect worktree diff: ${changedRes.error}`);
    }

    const scopeCheck = validateChangedPathsAgainstAllowed(
      changedRes.paths,
      bundle.task.allowedPaths ?? [],
      bundle.task.sharedPaths ?? [],
      { contractLock: Boolean(bundle.task.contractLock) },
    );
    if (scopeCheck.sharedViolations.length > 0) {
      return fail(
        ERROR_CODES.SHARED_PATH_CONTRACT_REQUIRED,
        `Worktree modifies sharedPaths without explicit contractLock: ${scopeCheck.sharedViolations.join(", ")}`,
        { violations: scopeCheck.sharedViolations, sharedPaths: bundle.task.sharedPaths },
      );
    }
    if (scopeCheck.violations.length > 0) {
      return fail(
        ERROR_CODES.ALLOWED_PATH_VIOLATION,
        `Worktree modifies files outside allowedPaths: ${scopeCheck.violations.join(", ")}`,
        { violations: scopeCheck.violations, allowedPaths: bundle.task.allowedPaths },
      );
    }

    const headSha = getHeadSha(worktreeCheck.fullPath);
    if (!headSha) {
      return fail(ERROR_CODES.WORKTREE_CONFLICT, `Worktree '${worktreeRel}' has no valid HEAD commit.`);
    }

    const now = new Date().toISOString();
    const evidence = {
      schemaVersion: SCHEMA_VERSION,
      taskId,
      command: String(command ?? "manual"),
      exitCode: Number.isInteger(exitCode) ? exitCode : 0,
      status: String(status ?? "PASS"),
      commit: headSha,
      verifiedAt: now,
    };

    const nextLease = { ...bundle.lease, state: "READY_FOR_INTEGRATION", heartbeatAt: now };
    const nextState = {
      ...bundle.state,
      status: "READY_FOR_INTEGRATION",
      updatedAt: now,
      lastError: null,
      lastTransition: { from: bundle.state.status, to: "READY_FOR_INTEGRATION", at: now },
      verificationStatus: evidence.status,
    };

    writeFileAtomic(files.evidenceJson, `${JSON.stringify(evidence, null, 2)}\n`);
    writeFileAtomic(files.leaseJson, `${JSON.stringify(nextLease, null, 2)}\n`);
    writeFileAtomic(files.stateJson, `${JSON.stringify(nextState, null, 2)}\n`);
    return { ok: true, state: nextState, lease: nextLease, evidence, changedPaths: changedRes.paths };
  });
}

function removeWorktreeIfSafe(root, worktreeRel, { force = false } = {}) {
  const check = checkSafePathInRoot(root, worktreeRel, { rejectSymlink: true });
  if (!check.ok || !existsSync(check.fullPath)) return { ok: true, removed: false };
  const cleanRes = isWorkingTreeClean(check.fullPath);
  if (!cleanRes.clean && !force) {
    return fail(
      ERROR_CODES.WORKTREE_CONFLICT,
      `Worktree '${worktreeRel}' has uncommitted changes. Commit/clean first or pass --force.`,
      { entries: cleanRes.entries },
    );
  }
  const args = force
    ? ["worktree", "remove", "--force", "--", check.fullPath]
    : ["worktree", "remove", "--", check.fullPath];
  const rmRes = runGit(root, args);
  if (!rmRes.ok) {
    return fail(ERROR_CODES.WORKTREE_CONFLICT, `git worktree remove failed: ${rmRes.stderr.trim()}`);
  }
  runGit(root, ["worktree", "prune"], { allowFail: true });
  return { ok: true, removed: true };
}

export function releaseTask(root, taskId, { leaseToken, cleanupWorktree = false, force = false } = {}) {
  const resolvedRoot = resolve(root);
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'.`);
  }

  return withTaskLock(resolvedRoot, taskId, (files) => {
    const bundle = readTaskBundle(resolvedRoot, taskId);
    if (!bundle.ok) return bundle;

    if (bundle.state.status === "INTEGRATED") {
      return fail(ERROR_CODES.INVALID_TRANSITION, `Task '${taskId}' is already INTEGRATED and cannot be released.`);
    }

    if (!bundle.lease) {
      return fail(ERROR_CODES.LEASE_TOKEN_MISMATCH, `Task '${taskId}' has no active lease to release.`);
    }
    if (!leaseToken || bundle.lease.leaseToken !== leaseToken) {
      return fail(ERROR_CODES.LEASE_TOKEN_MISMATCH, "Lease token mismatch; release rejected.");
    }

    let worktreeRemoved = false;
    if (cleanupWorktree && bundle.state.worktreePath) {
      const rmRes = removeWorktreeIfSafe(resolvedRoot, bundle.state.worktreePath, { force });
      if (!rmRes.ok) return rmRes;
      worktreeRemoved = rmRes.removed;
    }

    const now = new Date().toISOString();
    const nextState = {
      ...bundle.state,
      status: "AVAILABLE",
      ownerId: null,
      updatedAt: now,
      lastTransition: { from: bundle.state.status, to: "AVAILABLE", at: now },
    };

    writeFileAtomic(files.stateJson, `${JSON.stringify(nextState, null, 2)}\n`);
    if (existsSync(files.leaseJson)) unlinkSync(files.leaseJson);
    return { ok: true, state: nextState, worktreeRemoved };
  });
}

export function reclaimTask(
  root,
  taskId,
  { ownerId = "agent", ttlMs = DEFAULT_LEASE_TTL_MS, forceReclaim = false } = {},
) {
  const resolvedRoot = resolve(root);
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'.`);
  }
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, "ttlMs must be a positive number.");
  }

  return withTaskLock(resolvedRoot, taskId, (files) => {
    const bundle = readTaskBundle(resolvedRoot, taskId);
    if (!bundle.ok) return bundle;

    if (bundle.state.status === "INTEGRATED") {
      return fail(ERROR_CODES.INVALID_TRANSITION, `Task '${taskId}' is already INTEGRATED and cannot be reclaimed.`);
    }
    if (!bundle.lease) {
      return fail(ERROR_CODES.INVALID_TRANSITION, `Task '${taskId}' has no lease to reclaim. Use 'claim' instead.`);
    }

    const nowMs = Date.now();
    const expiresMs = Date.parse(bundle.lease.expiresAt);
    if (Number.isFinite(expiresMs) && expiresMs > nowMs) {
      return fail(
        ERROR_CODES.TASK_LOCKED,
        `Lease for '${taskId}' has not expired yet (expiresAt=${bundle.lease.expiresAt}).`,
      );
    }

    const previousHolderAlive = isPidAlive(bundle.lease.holderPid);
    if (previousHolderAlive && !forceReclaim) {
      return fail(
        ERROR_CODES.LEASE_HOLDER_ALIVE,
        `Refusing to reclaim task '${taskId}': previous holder PID ${bundle.lease.holderPid} is still alive. Wait for exit or pass --force-reclaim to override.`,
        { holderPid: bundle.lease.holderPid, previousOwner: bundle.lease.ownerId ?? null },
      );
    }

    const now = new Date(nowMs).toISOString();
    const attemptsCheck = enforceMaxAttempts(bundle, files, now);
    if (!attemptsCheck.ok) return attemptsCheck;

    const conflict = checkPathConflicts(resolvedRoot, bundle.task, taskId);
    if (!conflict.ok) return conflict;

    const nextLease = {
      schemaVersion: SCHEMA_VERSION,
      taskId,
      ownerId: String(ownerId || "agent"),
      leaseToken: randomUUID(),
      holderPid: process.pid,
      host: hostname(),
      worktreePath: bundle.lease.worktreePath ?? bundle.state.worktreePath ?? defaultWorktreeRel(taskId),
      branch: bundle.lease.branch ?? bundle.state.branch ?? defaultBranchName(taskId),
      state: "LEASED",
      acquiredAt: now,
      heartbeatAt: now,
      expiresAt: new Date(nowMs + ttlMs).toISOString(),
      previousOwner: bundle.lease.ownerId ?? `pid:${bundle.lease.holderPid}`,
      recoveredAt: now,
    };

    const nextState = {
      ...bundle.state,
      status: "LEASED",
      attempts: (bundle.state.attempts ?? 0) + 1,
      ownerId: nextLease.ownerId,
      updatedAt: now,
      lastError: null,
      lastTransition: { from: bundle.state.status, to: "LEASED", at: now },
    };

    writeFileAtomic(files.leaseJson, `${JSON.stringify(nextLease, null, 2)}\n`);
    writeFileAtomic(files.stateJson, `${JSON.stringify(nextState, null, 2)}\n`);
    const warning = previousHolderAlive
      ? `WARNING: reclaimed task '${taskId}' with --force-reclaim while previous holder PID ${bundle.lease.holderPid} was still alive.`
      : null;
    return {
      ok: true,
      lease: nextLease,
      state: nextState,
      previousHolderAlive,
      ...(warning ? { warning } : {}),
    };
  });
}

export function integrateTask(
  root,
  taskId,
  { leaseToken, verifyCmd = null, cleanupWorktree = false, force = false, reviewerAgent = null } = {},
) {
  const resolvedRoot = resolve(root);
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'.`);
  }

  return withIntegrationLock(resolvedRoot, () =>
    withTaskLock(resolvedRoot, taskId, (files) => {
      const bundle = readTaskBundle(resolvedRoot, taskId);
      if (!bundle.ok) return bundle;

      const leaseCheck = verifyActiveLease(bundle.lease, { leaseToken });
      if (!leaseCheck.ok) return leaseCheck;

      if (bundle.state.status !== "READY_FOR_INTEGRATION") {
        return fail(
          ERROR_CODES.INVALID_TRANSITION,
          `Task '${taskId}' must be READY_FOR_INTEGRATION before integrate (current: '${bundle.state.status}').`,
        );
      }

      const policy = readProjectReviewPolicy(resolvedRoot);
      if (!policy.ok) {
        return fail(
          ERROR_CODES.REVIEWER_INDEPENDENCE_REQUIRED,
          `Unable to resolve tier/mode policy for reviewer check: ${policy.error}`,
        );
      }
      const builderId = String(bundle.lease?.ownerId ?? bundle.state?.ownerId ?? "").trim();
      const reviewerId = String(reviewerAgent ?? bundle.lease?.reviewerAgent ?? bundle.evidence?.reviewerAgent ?? "").trim();
      const builderNorm = builderId.toLowerCase();
      const reviewerNorm = reviewerId.toLowerCase();
      if (policy.requiresIndependentReviewer) {
        if (!reviewerNorm) {
          return fail(
            ERROR_CODES.REVIEWER_INDEPENDENCE_REQUIRED,
            `Independent reviewerAgent is required in tier='${policy.tier}' / mode='${policy.mode}' before integrating task '${taskId}'.`,
          );
        }
        if (builderNorm && reviewerNorm === builderNorm) {
          return fail(
            ERROR_CODES.REVIEWER_INDEPENDENCE_REQUIRED,
            `Builder and reviewer must be distinct agents (builder='${builderId}', reviewer='${reviewerId}').`,
          );
        }
      }
      const reviewerStatus = reviewerNorm
        ? (builderNorm && reviewerNorm === builderNorm ? "self-solo" : "independent")
        : "unreviewed-solo";

      const cleanTarget = isWorkingTreeClean(resolvedRoot, { ignoreTaskRuntime: true });
      if (!cleanTarget.ok || !cleanTarget.clean) {
        return fail(
          ERROR_CODES.WORKTREE_CONFLICT,
          "Integration branch working tree is not clean. Commit or stash changes before integrating.",
          { entries: cleanTarget.entries },
        );
      }

      const worktreeRel = bundle.state.worktreePath ?? defaultWorktreeRel(taskId);
      const worktreeCheck = checkSafePathInRoot(resolvedRoot, worktreeRel, { rejectSymlink: true });
      if (!worktreeCheck.ok || !existsSync(worktreeCheck.fullPath)) {
        return fail(ERROR_CODES.WORKTREE_CONFLICT, `Worktree '${worktreeRel}' not found.`);
      }

      const wtHead = getHeadSha(worktreeCheck.fullPath);
      if (!wtHead) {
        return fail(ERROR_CODES.WORKTREE_CONFLICT, `Worktree '${worktreeRel}' has no valid HEAD commit.`);
      }
      if (!bundle.evidence || bundle.evidence.commit !== wtHead) {
        return fail(
          ERROR_CODES.INTEGRATION_FAILED,
          `Evidence for '${taskId}' is missing or stale (evidence=${bundle.evidence?.commit ?? "none"}, worktree=${wtHead}). Re-run 'ske task ready'.`,
        );
      }

      const changedRes = collectChangedPaths(worktreeCheck.fullPath, bundle.task.baseCommit);
      if (!changedRes.ok) {
        return fail(ERROR_CODES.WORKTREE_CONFLICT, `Failed to inspect worktree changes: ${changedRes.error}`);
      }
      const scopeCheck = validateChangedPathsAgainstAllowed(
        changedRes.paths,
        bundle.task.allowedPaths ?? [],
        bundle.task.sharedPaths ?? [],
        { contractLock: Boolean(bundle.task.contractLock) },
      );
      if (scopeCheck.sharedViolations.length > 0) {
        return fail(
          ERROR_CODES.SHARED_PATH_CONTRACT_REQUIRED,
          `Worktree modifies sharedPaths without explicit contractLock: ${scopeCheck.sharedViolations.join(", ")}`,
          { violations: scopeCheck.sharedViolations, sharedPaths: bundle.task.sharedPaths },
        );
      }
      if (scopeCheck.violations.length > 0) {
        return fail(
          ERROR_CODES.ALLOWED_PATH_VIOLATION,
          `Worktree modifies files outside allowedPaths: ${scopeCheck.violations.join(", ")}`,
          { violations: scopeCheck.violations },
        );
      }

      const branch = bundle.state.branch ?? defaultBranchName(taskId);
      if (!isValidRefName(branch)) {
        return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid branch '${branch}'.`);
      }

      const mergeRes = runGit(resolvedRoot, ["merge", "--no-commit", "--no-ff", "--", branch], { allowFail: true });
      if (!mergeRes.ok) {
        runGit(resolvedRoot, ["merge", "--abort"], { allowFail: true });
        return fail(
          ERROR_CODES.WORKTREE_CONFLICT,
          `Merge conflict integrating '${branch}': ${mergeRes.stderr.trim() || mergeRes.stdout.trim()}`,
        );
      }

      let verificationStatus = "UNVERIFIED";
      let verifyExitCode = null;
      let verifyCommand = null;

      if (typeof verifyCmd === "string" && verifyCmd.trim()) {
        verifyCommand = verifyCmd.trim();
        const runRes = spawnSync(verifyCommand, {
          cwd: resolvedRoot,
          shell: true,
          encoding: "utf8",
          maxBuffer: 16 * 1024 * 1024,
        });
        verifyExitCode = typeof runRes.status === "number" ? runRes.status : 1;
        if (verifyExitCode !== 0) {
          runGit(resolvedRoot, ["merge", "--abort"], { allowFail: true });
          const now = new Date().toISOString();
          const revertedState = {
            ...bundle.state,
            status: "WORKING",
            updatedAt: now,
            lastError: `INTEGRATION_FAILED: verify-cmd exited with code ${verifyExitCode}`,
            lastTransition: { from: "READY_FOR_INTEGRATION", to: "WORKING", at: now },
            verificationStatus: "FAIL",
          };
          writeFileAtomic(files.stateJson, `${JSON.stringify(revertedState, null, 2)}\n`);
          return fail(
            ERROR_CODES.INTEGRATION_FAILED,
            `Post-merge verification failed (exitCode=${verifyExitCode}); merge aborted cleanly.`,
            { exitCode: verifyExitCode, command: verifyCommand, stderr: (runRes.stderr || "").slice(-1000) },
          );
        }
        verificationStatus = "PASS";
      }

      // Deterministic internal secret scan before committing the merge (fail-closed).
      const mergeStaged = stagedFiles(resolvedRoot) ?? [];
      const filesToScan = [...new Set([...mergeStaged, ...changedRes.paths])];
      const secretRes = scanFilesForSecrets(resolvedRoot, filesToScan, {
        classifyGit: true,
        engine: "node-regex-fallback",
      });
      if (!secretRes.ok) {
        runGit(resolvedRoot, ["merge", "--abort"], { allowFail: true });
        const now = new Date().toISOString();
        const revertedState = {
          ...bundle.state,
          status: "WORKING",
          updatedAt: now,
          lastError: `${ERROR_CODES.SECRET_DETECTED}: ${secretRes.findings.length} potential secret(s) detected during integration merge.`,
          lastTransition: { from: "READY_FOR_INTEGRATION", to: "WORKING", at: now },
          verificationStatus: "FAIL",
        };
        writeFileAtomic(files.stateJson, `${JSON.stringify(revertedState, null, 2)}\n`);
        return fail(
          ERROR_CODES.SECRET_DETECTED,
          `Integration aborted cleanly: ${secretRes.findings.length} potential secret(s) detected in merged changes.`,
          { findings: secretRes.findings, scannedFiles: secretRes.scannedFiles },
        );
      }

      const commitRes = runGit(resolvedRoot, ["commit", "-m", `merge: integrate task ${taskId} (${branch})`], { allowFail: true });
      if (!commitRes.ok) {
        const mergeInProgress = existsSync(join(resolvedRoot, ".git", "MERGE_HEAD"));
        const combinedMsg = `${commitRes.stderr.trim()} ${commitRes.stdout.trim()}`.trim();
        const nothingToCommit = !mergeInProgress && /nothing to commit|already up to date/i.test(combinedMsg);
        if (mergeInProgress || !nothingToCommit) {
          if (mergeInProgress) {
            runGit(resolvedRoot, ["merge", "--abort"], { allowFail: true });
          }
          return fail(ERROR_CODES.INTEGRATION_FAILED, `Failed to commit merge: ${combinedMsg || "unknown git commit error"}`);
        }
      }

      const integratedCommit = getHeadSha(resolvedRoot);
      const now = new Date().toISOString();
      const nextEvidence = {
        schemaVersion: SCHEMA_VERSION,
        taskId,
        command: verifyCommand,
        exitCode: verifyExitCode,
        status: verificationStatus,
        reviewerAgent: reviewerId || null,
        reviewerStatus,
        commit: integratedCommit,
        verifiedAt: now,
      };
      const nextState = {
        ...bundle.state,
        status: "INTEGRATED",
        ownerId: null,
        updatedAt: now,
        lastError: null,
        lastTransition: { from: bundle.state.status, to: "INTEGRATED", at: now },
        integratedCommit,
        verificationStatus,
      };

      writeFileAtomic(files.evidenceJson, `${JSON.stringify(nextEvidence, null, 2)}\n`);
      writeFileAtomic(files.stateJson, `${JSON.stringify(nextState, null, 2)}\n`);
      if (existsSync(files.leaseJson)) unlinkSync(files.leaseJson);

      let worktreeRemoved = false;
      if (cleanupWorktree) {
        const rmRes = removeWorktreeIfSafe(resolvedRoot, worktreeRel, { force });
        if (rmRes.ok) worktreeRemoved = rmRes.removed;
      }

      return {
        ok: true,
        state: nextState,
        evidence: nextEvidence,
        integratedCommit,
        verificationStatus,
        worktreeRemoved,
      };
    }),
  );
}

export function migrateLegacyTask(root, taskId, { dryRun = false } = {}) {
  const resolvedRoot = resolve(root);
  if (!isValidTaskId(taskId)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid taskId '${taskId}'.`);
  }
  const files = taskFiles(resolvedRoot, taskId);
  if (!existsSync(files.legacyJson)) {
    return fail(ERROR_CODES.TASK_NOT_FOUND, `Legacy task file '${TASKS_DIR_REL}/${taskId}.json' not found.`);
  }
  if (existsSync(files.dir)) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Target isolated task directory '${TASKS_DIR_REL}/${taskId}/' already exists; refusing to overwrite.`);
  }

  const parsed = readJsonFile(files.legacyJson);
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object") {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, `Invalid JSON in legacy task '${taskId}.json': ${parsed.error}`);
  }
  const legacy = parsed.data;
  const now = new Date().toISOString();
  const task = {
    schemaVersion: SCHEMA_VERSION,
    taskId,
    title: typeof legacy.objective === "string" && legacy.objective.trim()
      ? legacy.objective.trim()
      : (typeof legacy.title === "string" && legacy.title.trim() ? legacy.title.trim() : taskId),
    allowedPaths: Array.isArray(legacy.allowedPaths) ? legacy.allowedPaths : [],
    sharedPaths: Array.isArray(legacy.sharedPaths) ? legacy.sharedPaths : [],
    dependsOn: Array.isArray(legacy.dependencies) ? legacy.dependencies : (Array.isArray(legacy.dependsOn) ? legacy.dependsOn : []),
    baseBranch: getCurrentBranch(resolvedRoot) ?? "main",
    baseCommit: typeof legacy.baseCommit === "string" && /^[0-9a-f]{7,40}$/i.test(legacy.baseCommit) ? legacy.baseCommit : null,
    acceptanceCriteria: Array.isArray(legacy.acceptanceCriteria) ? legacy.acceptanceCriteria : [],
    migratedFrom: `${TASKS_DIR_REL}/${taskId}.json`,
    createdAt: now,
    updatedAt: now,
  };
  const validation = validateTaskManifest(task);
  if (!validation.ok) {
    return fail(ERROR_CODES.INVALID_TASK_MANIFEST, validation.errors.join(" "), { errors: validation.errors });
  }

  const state = {
    schemaVersion: SCHEMA_VERSION,
    taskId,
    status: "AVAILABLE",
    attempts: 0,
    ownerId: null,
    worktreePath: defaultWorktreeRel(taskId),
    branch: defaultBranchName(taskId),
    updatedAt: now,
    lastError: null,
    lastTransition: { from: null, to: "AVAILABLE", at: now },
    integratedCommit: null,
    verificationStatus: null,
  };

  if (dryRun) return { ok: true, dryRun: true, task, state, legacyPreserved: true };

  mkdirSync(files.dir, { recursive: true });
  writeFileAtomic(files.taskJson, `${JSON.stringify(task, null, 2)}\n`);
  writeFileAtomic(files.stateJson, `${JSON.stringify(state, null, 2)}\n`);
  return { ok: true, task, state, legacyPreserved: true };
}

// ---- Project Validation (for `ske check`) --------------------------------

export function validateIsolatedTasks(root) {
  const resolvedRoot = resolve(root);
  const base = join(resolvedRoot, ...TASKS_DIR_REL.split("/"));
  if (!existsSync(base)) {
    return { ok: true, exists: false, count: 0, errors: [], warnings: [], expiredLeases: [], orphanLocks: [] };
  }

  const errors = [];
  const warnings = [];
  const expiredLeases = [];
  const orphanLocks = [];
  const activeTasks = [];
  const nowMs = Date.now();
  let count = 0;

  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const taskId = entry.name;
    count += 1;
    if (!isValidTaskId(taskId)) {
      errors.push(`Isolated task directory '${TASKS_DIR_REL}/${taskId}' has invalid taskId.`);
      continue;
    }

    const files = taskFiles(resolvedRoot, taskId);
    const taskRes = readJsonFile(files.taskJson);
    if (!taskRes.ok) {
      errors.push(`Task '${taskId}': missing or invalid task.json (${taskRes.error}).`);
      continue;
    }
    const mv = validateTaskManifest(taskRes.data);
    if (!mv.ok) {
      for (const e of mv.errors) errors.push(`Task '${taskId}': ${e}`);
    }

    const stateRes = readJsonFile(files.stateJson);
    if (!stateRes.ok) {
      errors.push(`Task '${taskId}': missing or invalid state.json (${stateRes.error}).`);
      continue;
    }
    if (!TASK_STATES.includes(stateRes.data?.status)) {
      errors.push(`Task '${taskId}': invalid state.json status '${stateRes.data?.status}'.`);
    }

    if (existsSync(files.leaseJson)) {
      const leaseRes = readJsonFile(files.leaseJson);
      if (!leaseRes.ok) {
        errors.push(`Task '${taskId}': invalid lease.json (${leaseRes.error}).`);
      } else {
        const lv = validateLeaseObject(leaseRes.data);
        if (!lv.ok) {
          for (const e of lv.errors) errors.push(`Task '${taskId}': ${e}`);
        } else {
          const expiresMs = Date.parse(leaseRes.data.expiresAt);
          if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
            expiredLeases.push(taskId);
            warnings.push(`Task '${taskId}' has an expired lease (expired at ${leaseRes.data.expiresAt}). Run 'ske task reclaim ${taskId}' if abandoned.`);
          }
        }
      }
    }

    if (existsSync(files.lockFile)) {
      const lockInfo = inspectLockFile(files.lockFile);
      if (lockInfo.exists && !lockInfo.info?.alive) {
        orphanLocks.push(taskId);
        warnings.push(`Task '${taskId}' has a stale/orphan lock file (${TASKS_DIR_REL}/${taskId}/.lock, pid=${lockInfo.info?.pid ?? "unknown"}).`);
      }
    }

    if (ACTIVE_PARALLEL_STATES.includes(stateRes.data?.status)) {
      activeTasks.push({ taskId, task: taskRes.data, status: stateRes.data.status });
    }
  }

  // Pairwise active task path overlap check (allowedPaths vs sharedPaths separated)
  for (let i = 0; i < activeTasks.length; i += 1) {
    for (let j = i + 1; j < activeTasks.length; j += 1) {
      const a = activeTasks[i];
      const b = activeTasks[j];
      const overlaps = collectPairwiseOverlaps(a.task, b.task);
      for (const ov of overlaps) {
        errors.push(`SHARED_PATH_CONFLICT: active tasks '${a.taskId}' and '${b.taskId}' overlap [${ov.kind}] on '${ov.candidate}' <-> '${ov.active}'.`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    exists: count > 0,
    count,
    errors,
    warnings,
    expiredLeases,
    orphanLocks,
  };
}

export function summarizeTasksHandoff(root) {
  const resolvedRoot = resolve(root);
  const base = join(resolvedRoot, ...TASKS_DIR_REL.split("/"));
  const generatedAt = new Date().toISOString();
  if (!existsSync(base)) {
    return {
      ok: true,
      readOnly: true,
      generatedAt,
      total: 0,
      activeCount: 0,
      expiredCount: 0,
      readyCount: 0,
      legacyCount: 0,
      conflictCount: 0,
      tasks: [],
      legacyTasks: [],
      conflicts: [],
    };
  }

  const tasks = [];
  const legacyTasks = [];
  const activeBundles = [];
  const nowMs = Date.now();

  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      const bundle = readTaskBundle(resolvedRoot, entry.name);
      if (!bundle.ok) {
        tasks.push({
          taskId: entry.name,
          status: "INVALID",
          ownerId: null,
          reviewerAgent: null,
          allowedPaths: [],
          sharedPaths: [],
          contractLock: false,
          leaseStatus: "NONE",
          leaseExpired: false,
          expiresAt: null,
          verificationStatus: null,
          error: bundle.error,
          code: bundle.code,
        });
        continue;
      }
      const expiresMs = bundle.lease ? Date.parse(bundle.lease.expiresAt) : NaN;
      const leaseExpired = Boolean(bundle.lease && Number.isFinite(expiresMs) && expiresMs <= nowMs);
      const leaseStatus = !bundle.lease ? "NONE" : (leaseExpired ? "EXPIRED" : "ACTIVE");
      const status = bundle.state.status;
      tasks.push({
        taskId: bundle.task.taskId,
        title: bundle.task.title,
        status,
        ownerId: bundle.lease?.ownerId ?? bundle.state.ownerId ?? null,
        reviewerAgent: bundle.lease?.reviewerAgent ?? bundle.evidence?.reviewerAgent ?? null,
        allowedPaths: bundle.task.allowedPaths ?? [],
        sharedPaths: bundle.task.sharedPaths ?? [],
        contractLock: Boolean(bundle.task.contractLock),
        branch: bundle.state.branch ?? bundle.lease?.branch ?? null,
        worktreePath: bundle.state.worktreePath ?? bundle.lease?.worktreePath ?? null,
        leaseStatus,
        leaseExpired,
        expiresAt: bundle.lease?.expiresAt ?? null,
        verificationStatus: bundle.state.verificationStatus ?? bundle.evidence?.status ?? null,
        commit: bundle.state.integratedCommit ?? bundle.evidence?.commit ?? null,
      });
      if (ACTIVE_PARALLEL_STATES.includes(status)) {
        activeBundles.push(bundle);
      }
    } else if (entry.isFile() && entry.name.endsWith(".json")) {
      legacyTasks.push({
        taskId: entry.name.slice(0, -5),
        path: `${TASKS_DIR_REL}/${entry.name}`,
        format: "legacy-v0.2.0",
      });
    }
  }

  const conflicts = [];
  for (let i = 0; i < activeBundles.length; i += 1) {
    for (let j = i + 1; j < activeBundles.length; j += 1) {
      const a = activeBundles[i];
      const b = activeBundles[j];
      const overlaps = collectPairwiseOverlaps(a.task, b.task);
      if (overlaps.length > 0) {
        conflicts.push({
          taskA: a.task.taskId,
          taskB: b.task.taskId,
          paths: overlaps,
        });
      }
    }
  }

  const active = tasks.filter((t) => ACTIVE_PARALLEL_STATES.includes(t.status));
  return {
    ok: true,
    readOnly: true,
    generatedAt,
    total: tasks.length,
    activeCount: active.length,
    expiredCount: active.filter((t) => t.leaseExpired).length,
    readyCount: active.filter((t) => t.status === "READY_FOR_INTEGRATION").length,
    legacyCount: legacyTasks.length,
    conflictCount: conflicts.length,
    tasks,
    legacyTasks,
    conflicts,
  };
}

export function summarizeIsolatedTasksForNext(root) {
  const res = listTasks(root);
  if (!res.ok || res.tasks.length === 0) return null;
  const active = res.tasks.filter((t) => ACTIVE_PARALLEL_STATES.includes(t.status));
  const expired = active.filter((t) => t.leaseExpired);
  return {
    total: res.tasks.length,
    activeCount: active.length,
    expiredCount: expired.length,
    legacyCount: res.legacyTasks.length,
    readyCount: active.filter((t) => t.status === "READY_FOR_INTEGRATION").length,
  };
}

export function formatTaskResult(result) {
  if (!result.ok) {
    return `[${result.code ?? "ERROR"}] ${result.error}`;
  }
  if (result.dryRun) {
    return `task (dry-run): ok`;
  }
  if (result.readOnly && Array.isArray(result.tasks)) {
    const lines = [
      `task summary (read-only): total=${result.total} active=${result.activeCount} expired=${result.expiredCount} ready=${result.readyCount} conflicts=${result.conflictCount} legacy=${result.legacyCount}`,
    ];
    for (const t of result.tasks) {
      const rev = t.reviewerAgent ? ` reviewer=${t.reviewerAgent}` : "";
      const owner = t.ownerId ? ` owner=${t.ownerId}` : "";
      const lease = ` lease=${t.leaseStatus}`;
      lines.push(`- ${t.taskId}: ${t.status}${lease}${owner}${rev}`);
    }
    for (const c of result.conflicts ?? []) {
      const desc = c.paths.map((p) => `[${p.kind}] ${p.candidate}<->${p.active}`).join(", ");
      lines.push(`  CONFLICT ${c.taskA} <-> ${c.taskB}: ${desc}`);
    }
    for (const l of result.legacyTasks ?? []) {
      lines.push(`- ${l.taskId}: LEGACY (${l.path})`);
    }
    return lines.join("\n");
  }
  if (result.tasks) {
    if (result.tasks.length === 0 && result.legacyTasks.length === 0) {
      return "tasks: none";
    }
    const lines = [];
    for (const t of result.tasks) {
      const exp = t.leaseExpired ? " [EXPIRED]" : "";
      const owner = t.ownerId ? ` owner=${t.ownerId}` : "";
      lines.push(`- ${t.taskId}: ${t.status}${exp}${owner}${t.branch ? ` branch=${t.branch}` : ""}`);
    }
    for (const l of result.legacyTasks) {
      lines.push(`- ${l.taskId}: LEGACY (${l.path})`);
    }
    return lines.join("\n");
  }
  if (result.integratedCommit) {
    return `task ${result.state?.taskId}: INTEGRATED commit=${result.integratedCommit} verification=${result.verificationStatus}`;
  }
  if (result.lease && result.state) {
    const base = `task ${result.state.taskId}: ${result.state.status} owner=${result.lease.ownerId} token=${result.lease.leaseToken} expiresAt=${result.lease.expiresAt}`;
    return result.warning ? `${base}\n${result.warning}` : base;
  }
  if (result.lease) {
    return `task ${result.lease.taskId}: heartbeat ok expiresAt=${result.lease.expiresAt}`;
  }
  if (result.state) {
    return `task ${result.state.taskId}: ${result.state.status}`;
  }
  if (result.task) {
    return `task ${result.task.taskId}: ${result.task.title}`;
  }
  return "task: ok";
}
