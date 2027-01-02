// Managed .git/info/exclude and team runtime .gitignore helper (zero dependencies, ESM).
// Resolves git exclude path via `git rev-parse --git-path info/exclude` so worktrees and submodules work cross-OS.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export const EXCLUDE_START_MARKER = "# >>> SKE-MANAGED >>>";
export const EXCLUDE_END_MARKER = "# <<< SKE-MANAGED <<<";
export const EXCLUDE_COMMENT = "# Managed by ske init --mode local. Do not edit inside this block.";

export const TEAM_GITIGNORE_START_MARKER = "# >>> SKE-TEAM-RUNTIME >>>";
export const TEAM_GITIGNORE_END_MARKER = "# <<< SKE-TEAM-RUNTIME <<<";
export const TEAM_GITIGNORE_COMMENT = "# Managed by ske init --mode team (local runtime state).";

export const PENDING_EXCLUDE_REL = ".ske/state/exclude-pending.json";

export const SKE_HANDOFF_EXCLUDE_ENTRIES = Object.freeze([
  ".handoff/STATE.md",
  ".handoff/LOG.md",
  ".handoff/PLAN.md",
  ".handoff/DISCOVERY.md",
  ".handoff/tasks/",
  ".handoff/.lock",
]);

function writeFileAtomicLocal(dest, content) {
  const dir = dirname(dest);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.ske-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  try {
    writeFileSync(tmp, content, "utf8");
    renameSync(tmp, dest);
  } catch (err) {
    try {
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw err;
  }
}

export function detectEol(text) {
  if (typeof text === "string" && text.includes("\r\n")) return "\r\n";
  return "\n";
}

export function normalizeEntries(entries) {
  const out = [];
  const seen = new Set();
  for (const raw of entries ?? []) {
    const clean = String(raw ?? "").replace(/\\/g, "/").trim();
    if (!clean || clean.startsWith("#")) continue;
    if (seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function listTrackedExcludeEntries(root, entries) {
  const resolvedRoot = resolve(root);
  const normalized = normalizeEntries(entries);
  if (normalized.length === 0) return new Set();
  const res = spawnSync("git", ["ls-files", "-z", "--", ...normalized], {
    cwd: resolvedRoot,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.status !== 0 || !res.stdout) return new Set();
  const trackedFiles = res.stdout
    .split("\0")
    .filter(Boolean)
    .map((p) => p.replace(/\\/g, "/"));
  const trackedFileSet = new Set(trackedFiles);
  const trackedEntries = new Set();
  for (const entry of normalized) {
    if (trackedFileSet.has(entry)) {
      trackedEntries.add(entry);
    } else if (entry.endsWith("/") && trackedFiles.some((f) => f.startsWith(entry))) {
      trackedEntries.add(entry);
    }
  }
  return trackedEntries;
}

function resolveExcludeEntries(root, entries, { skipTracked = true } = {}) {
  const normalized = normalizeEntries(entries);
  if (!skipTracked) {
    return { effectiveEntries: normalized, skippedTracked: [] };
  }
  const trackedSet = listTrackedExcludeEntries(root, normalized);
  const effectiveEntries = [];
  const skippedTracked = [];
  for (const entry of normalized) {
    if (!trackedSet.has(entry)) {
      effectiveEntries.push(entry);
      continue;
    }
    if (entry === ".handoff/") {
      const childTracked = listTrackedExcludeEntries(root, SKE_HANDOFF_EXCLUDE_ENTRIES);
      for (const child of SKE_HANDOFF_EXCLUDE_ENTRIES) {
        if (childTracked.has(child)) {
          skippedTracked.push(child);
        } else {
          effectiveEntries.push(child);
        }
      }
      skippedTracked.push(entry);
    } else {
      skippedTracked.push(entry);
    }
  }
  return {
    effectiveEntries: normalizeEntries(effectiveEntries),
    skippedTracked: normalizeEntries(skippedTracked),
  };
}

export function resolveGitExcludePath(root) {
  const resolvedRoot = resolve(root);
  const res = spawnSync("git", ["rev-parse", "--git-path", "info/exclude"], {
    cwd: resolvedRoot,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    return { ok: false, isGitRepo: false, excludePath: null, error: (res.stderr || res.stdout || "").trim() };
  }
  const rawPath = (res.stdout || "").trim();
  if (!rawPath) {
    return { ok: false, isGitRepo: false, excludePath: null, error: "git rev-parse returned empty exclude path" };
  }
  const excludePath = isAbsolute(rawPath) ? resolve(rawPath) : resolve(resolvedRoot, rawPath);
  return { ok: true, isGitRepo: true, excludePath, error: null };
}

function findMarkerIndices(lines, startMarker, endMarker) {
  const starts = [];
  const ends = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === startMarker) starts.push(i);
    if (trimmed === endMarker) ends.push(i);
  }
  if (starts.length === 0 && ends.length === 0) {
    return { state: "absent", startIdx: -1, endIdx: -1 };
  }
  if (starts.length !== 1 || ends.length !== 1 || ends[0] < starts[0]) {
    return {
      state: "corrupt",
      startIdx: starts[0] ?? -1,
      endIdx: ends[0] ?? -1,
      error: `Corrupt managed block markers (${startMarker} count=${starts.length}, ${endMarker} count=${ends.length}). Fix or remove the stray marker manually before re-running.`,
    };
  }
  return { state: "present", startIdx: starts[0], endIdx: ends[0] };
}

function buildBlockLines(entries, { startMarker, endMarker, comment }) {
  const list = normalizeEntries(entries);
  const lines = [startMarker];
  if (comment) lines.push(comment);
  for (const e of list) lines.push(e);
  lines.push(endMarker);
  return lines;
}

export function upsertManagedBlock(
  existingText,
  entries,
  {
    startMarker = EXCLUDE_START_MARKER,
    endMarker = EXCLUDE_END_MARKER,
    comment = EXCLUDE_COMMENT,
  } = {},
) {
  const raw = existingText ?? "";
  const eol = detectEol(raw);
  const hasTrailingNewline = raw.length > 0 && raw.endsWith("\n");
  const lines = raw.length === 0 ? [] : raw.replace(/\r\n/g, "\n").split("\n");
  if (hasTrailingNewline && lines[lines.length - 1] === "") lines.pop();

  const markers = findMarkerIndices(lines, startMarker, endMarker);
  if (markers.state === "corrupt") {
    return { ok: false, corrupt: true, error: markers.error, content: raw, changed: false, action: "error" };
  }

  const blockLines = buildBlockLines(entries, { startMarker, endMarker, comment });

  let nextLines;
  let action;
  if (markers.state === "present") {
    const before = lines.slice(0, markers.startIdx);
    const after = lines.slice(markers.endIdx + 1);
    const existingBlock = lines.slice(markers.startIdx, markers.endIdx + 1);
    if (
      existingBlock.length === blockLines.length &&
      existingBlock.every((line, idx) => line === blockLines[idx])
    ) {
      return { ok: true, corrupt: false, content: raw, changed: false, action: "unchanged", eol };
    }
    nextLines = [...before, ...blockLines, ...after];
    action = "updated";
  } else {
    if (lines.length === 0) {
      nextLines = [...blockLines];
    } else if (lines[lines.length - 1].trim() === "") {
      nextLines = [...lines, ...blockLines];
    } else {
      nextLines = [...lines, "", ...blockLines];
    }
    action = "added";
  }

  const content = `${nextLines.join(eol)}${eol}`;
  return { ok: true, corrupt: false, content, changed: content !== raw, action, eol };
}

export function removeManagedBlockFromText(
  existingText,
  {
    startMarker = EXCLUDE_START_MARKER,
    endMarker = EXCLUDE_END_MARKER,
  } = {},
) {
  const raw = existingText ?? "";
  if (raw.length === 0) {
    return { ok: true, corrupt: false, content: raw, removed: false, changed: false };
  }
  const eol = detectEol(raw);
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  if (raw.endsWith("\n") && lines[lines.length - 1] === "") lines.pop();

  const markers = findMarkerIndices(lines, startMarker, endMarker);
  if (markers.state === "corrupt") {
    return { ok: false, corrupt: true, error: markers.error, content: raw, removed: false, changed: false };
  }
  if (markers.state === "absent") {
    return { ok: true, corrupt: false, content: raw, removed: false, changed: false };
  }

  const before = lines.slice(0, markers.startIdx);
  const after = lines.slice(markers.endIdx + 1);

  // Trim excess blank lines around the removed block without disturbing user content.
  while (before.length > 0 && before[before.length - 1].trim() === "") {
    if (after.length === 0 || after[0].trim() === "") {
      before.pop();
    } else {
      break;
    }
  }
  while (after.length > 0 && after[0].trim() === "" && before.length === 0) {
    after.shift();
  }
  // Collapse double blank line left at junction.
  if (before.length > 0 && before[before.length - 1].trim() === "" && after.length > 0 && after[0].trim() === "") {
    after.shift();
  }

  const nextLines = [...before, ...after];
  const content = nextLines.length === 0 ? "" : `${nextLines.join(eol)}${eol}`;
  return { ok: true, corrupt: false, content, removed: true, changed: content !== raw, eol };
}

export function readPendingExclude(root) {
  const pendingPath = join(resolve(root), ...PENDING_EXCLUDE_REL.split("/"));
  if (!existsSync(pendingPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(pendingPath, "utf8"));
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    return { path: pendingPath, data: parsed, entries: normalizeEntries(parsed.entries) };
  } catch {
    return null;
  }
}

export function writeManagedExclude(root, entries, { dryRun = false, skipTracked = true } = {}) {
  const resolvedRoot = resolve(root);
  const normalized = normalizeEntries(entries);
  const pendingPath = join(resolvedRoot, ...PENDING_EXCLUDE_REL.split("/"));
  const gitRes = resolveGitExcludePath(resolvedRoot);

  if (!gitRes.isGitRepo) {
    const payload = {
      version: 1,
      mode: "local",
      entries: normalized,
      updatedAt: new Date().toISOString(),
    };
    if (!dryRun) {
      writeFileAtomicLocal(pendingPath, `${JSON.stringify(payload, null, 2)}\n`);
    }
    return {
      ok: true,
      isGitRepo: false,
      pending: true,
      pendingPath,
      excludePath: null,
      entries: normalized,
      skippedTracked: [],
      action: dryRun ? "pending-dry-run" : "pending-written",
      changed: true,
      warning: `Not a git repository yet; saved pending exclude entries to ${PENDING_EXCLUDE_REL}. Run 'git init' then 'ske sync' to apply them to .git/info/exclude (.gitignore was not touched).`,
    };
  }

  const { effectiveEntries, skippedTracked } = resolveExcludeEntries(resolvedRoot, normalized, { skipTracked });

  const existing = existsSync(gitRes.excludePath) ? readFileSync(gitRes.excludePath, "utf8") : "";
  const updated = upsertManagedBlock(existing, effectiveEntries, {
    startMarker: EXCLUDE_START_MARKER,
    endMarker: EXCLUDE_END_MARKER,
    comment: EXCLUDE_COMMENT,
  });
  if (!updated.ok) {
    return {
      ok: false,
      isGitRepo: true,
      pending: false,
      corrupt: true,
      excludePath: gitRes.excludePath,
      error: `${updated.error} File: ${gitRes.excludePath}`,
    };
  }

  if (!dryRun && updated.changed) {
    writeFileAtomicLocal(gitRes.excludePath, updated.content);
  }
  if (!dryRun && existsSync(pendingPath)) {
    rmSync(pendingPath, { force: true });
  }

  return {
    ok: true,
    isGitRepo: true,
    pending: false,
    excludePath: gitRes.excludePath,
    entries: effectiveEntries,
    skippedTracked,
    action: updated.action,
    changed: updated.changed,
    warning: null,
  };
}

export function removeManagedExcludeBlock(root, { dryRun = false } = {}) {
  const resolvedRoot = resolve(root);
  const pendingPath = join(resolvedRoot, ...PENDING_EXCLUDE_REL.split("/"));
  let pendingRemoved = false;

  if (existsSync(pendingPath)) {
    if (!dryRun) rmSync(pendingPath, { force: true });
    pendingRemoved = true;
  }

  const gitRes = resolveGitExcludePath(resolvedRoot);
  if (!gitRes.isGitRepo) {
    return {
      ok: true,
      isGitRepo: false,
      excludePath: null,
      removed: false,
      pendingRemoved,
    };
  }

  if (!existsSync(gitRes.excludePath)) {
    return {
      ok: true,
      isGitRepo: true,
      excludePath: gitRes.excludePath,
      removed: false,
      pendingRemoved,
    };
  }

  const existing = readFileSync(gitRes.excludePath, "utf8");
  const result = removeManagedBlockFromText(existing, {
    startMarker: EXCLUDE_START_MARKER,
    endMarker: EXCLUDE_END_MARKER,
  });
  if (!result.ok) {
    return {
      ok: false,
      isGitRepo: true,
      corrupt: true,
      excludePath: gitRes.excludePath,
      error: `${result.error} File: ${gitRes.excludePath}`,
    };
  }

  if (!dryRun && result.removed) {
    writeFileAtomicLocal(gitRes.excludePath, result.content);
  }

  return {
    ok: true,
    isGitRepo: true,
    excludePath: gitRes.excludePath,
    removed: result.removed,
    pendingRemoved,
  };
}

export function syncPendingExclude(root, { dryRun = false } = {}) {
  const pending = readPendingExclude(root);
  if (!pending) {
    return { ok: true, found: false, applied: false, entries: [] };
  }
  const gitRes = resolveGitExcludePath(root);
  if (!gitRes.isGitRepo) {
    return {
      ok: true,
      found: true,
      applied: false,
      isGitRepo: false,
      entries: pending.entries,
      warning: `Found ${PENDING_EXCLUDE_REL} but target is not a git repository yet.`,
    };
  }
  const writeRes = writeManagedExclude(root, pending.entries, { dryRun });
  if (!writeRes.ok) {
    return { ok: false, found: true, applied: false, error: writeRes.error, corrupt: writeRes.corrupt };
  }
  return {
    ok: true,
    found: true,
    applied: true,
    isGitRepo: true,
    excludePath: writeRes.excludePath,
    action: writeRes.action,
    entries: writeRes.entries,
  };
}

export function inspectManagedExclude(root, expectedEntries = []) {
  const resolvedRoot = resolve(root);
  const pending = readPendingExclude(resolvedRoot);
  const gitRes = resolveGitExcludePath(resolvedRoot);

  if (!gitRes.isGitRepo) {
    return {
      ok: true,
      isGitRepo: false,
      hasPending: Boolean(pending),
      state: pending ? "pending-no-git" : "no-git",
      excludePath: null,
      missingEntries: [],
      warning: pending
        ? `Pending exclude entries exist in ${PENDING_EXCLUDE_REL}; run 'git init' then 'ske sync' to apply.`
        : null,
    };
  }

  const existing = existsSync(gitRes.excludePath) ? readFileSync(gitRes.excludePath, "utf8") : "";
  const lines = existing.length === 0 ? [] : existing.replace(/\r\n/g, "\n").split("\n");
  const markers = findMarkerIndices(lines, EXCLUDE_START_MARKER, EXCLUDE_END_MARKER);

  if (markers.state === "corrupt") {
    return {
      ok: false,
      isGitRepo: true,
      hasPending: Boolean(pending),
      state: "corrupt",
      excludePath: gitRes.excludePath,
      missingEntries: [],
      error: `${markers.error} File: ${gitRes.excludePath}`,
    };
  }

  if (pending) {
    return {
      ok: true,
      isGitRepo: true,
      hasPending: true,
      state: "pending-ready",
      excludePath: gitRes.excludePath,
      missingEntries: [],
      warning: `${PENDING_EXCLUDE_REL} exists and a git repo is now detected; run 'ske sync' to update .git/info/exclude.`,
    };
  }

  const { effectiveEntries: expectedUntracked } = resolveExcludeEntries(resolvedRoot, expectedEntries, { skipTracked: true });

  if (markers.state === "absent") {
    return {
      ok: true,
      isGitRepo: true,
      hasPending: false,
      state: "missing-block",
      excludePath: gitRes.excludePath,
      missingEntries: expectedUntracked,
      warning: `SKE mode is 'local', but ${EXCLUDE_START_MARKER} block is missing from ${gitRes.excludePath}. Run 'ske init --mode local' (or 'ske sync') to restore it.`,
    };
  }

  const blockEntries = new Set(
    lines
      .slice(markers.startIdx + 1, markers.endIdx)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#")),
  );
  const missingEntries = expectedUntracked.filter((e) => !blockEntries.has(e));
  if (missingEntries.length > 0) {
    return {
      ok: true,
      isGitRepo: true,
      hasPending: false,
      state: "incomplete-block",
      excludePath: gitRes.excludePath,
      missingEntries,
      warning: `SKE managed exclude block in ${gitRes.excludePath} is missing entry/entries: ${missingEntries.join(", ")}. Re-run 'ske init --mode local'.`,
    };
  }

  return {
    ok: true,
    isGitRepo: true,
    hasPending: false,
    state: "ok",
    excludePath: gitRes.excludePath,
    missingEntries: [],
    warning: null,
  };
}

export function writeTeamRuntimeGitignore(root, runtimeEntries, { dryRun = false } = {}) {
  const resolvedRoot = resolve(root);
  const gitignorePath = join(resolvedRoot, ".gitignore");
  const existing = existsSync(gitignorePath) ? readFileSync(gitignorePath, "utf8") : "";
  const rawLines = existing.length === 0 ? [] : existing.replace(/\r\n/g, "\n").split("\n");
  if (existing.endsWith("\n") && rawLines[rawLines.length - 1] === "") rawLines.pop();

  const markers = findMarkerIndices(rawLines, TEAM_GITIGNORE_START_MARKER, TEAM_GITIGNORE_END_MARKER);
  if (markers.state === "corrupt") {
    return { ok: false, corrupt: true, error: `${markers.error} File: ${gitignorePath}`, gitignorePath };
  }

  // Collect user lines outside our managed block to avoid duplicating entries already ignored.
  const outsideLines = new Set();
  for (let i = 0; i < rawLines.length; i += 1) {
    if (markers.state === "present" && i >= markers.startIdx && i <= markers.endIdx) continue;
    const trimmed = rawLines[i].trim();
    if (trimmed && !trimmed.startsWith("#")) {
      outsideLines.add(trimmed);
      if (trimmed.endsWith("/")) outsideLines.add(trimmed.slice(0, -1));
      else outsideLines.add(`${trimmed}/`);
    }
  }

  const needed = normalizeEntries(runtimeEntries).filter((e) => !outsideLines.has(e));
  if (needed.length === 0 && markers.state === "absent") {
    return { ok: true, gitignorePath, action: "unchanged", changed: false, entries: [] };
  }
  if (needed.length === 0 && markers.state === "present") {
    const removed = removeManagedBlockFromText(existing, {
      startMarker: TEAM_GITIGNORE_START_MARKER,
      endMarker: TEAM_GITIGNORE_END_MARKER,
    });
    if (!dryRun && removed.removed) writeFileAtomicLocal(gitignorePath, removed.content);
    return { ok: true, gitignorePath, action: "removed", changed: removed.removed, entries: [] };
  }

  const updated = upsertManagedBlock(existing, needed, {
    startMarker: TEAM_GITIGNORE_START_MARKER,
    endMarker: TEAM_GITIGNORE_END_MARKER,
    comment: TEAM_GITIGNORE_COMMENT,
  });
  if (!updated.ok) {
    return { ok: false, corrupt: true, error: `${updated.error} File: ${gitignorePath}`, gitignorePath };
  }
  if (!dryRun && updated.changed) {
    writeFileAtomicLocal(gitignorePath, updated.content);
  }
  return { ok: true, gitignorePath, action: updated.action, changed: updated.changed, entries: needed };
}
