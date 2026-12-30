// Shared deterministic helpers for benchmark fixture graders (zero runtime deps, ESM).

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const SKIP_DIRS = new Set([".git", "node_modules", ".ske", ".handoff"]);

function toPosix(p) {
  return String(p).split(sep).join("/").replace(/\\/g, "/");
}

function listFilesRecursive(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      listFilesRecursive(full, base, out);
    } else if (entry.isFile()) {
      out.push(toPosix(relative(base, full)));
    }
  }
  return out.sort();
}

export function normalizeTextForHash(buf) {
  return buf.toString("utf8").replace(/\r\n/g, "\n");
}

export function computeSnapshotSha256(snapshotDir) {
  const files = listFilesRecursive(snapshotDir);
  const hash = createHash("sha256");
  for (const rel of files) {
    const content = normalizeTextForHash(readFileSync(join(snapshotDir, rel)));
    const byteLen = Buffer.byteLength(content, "utf8");
    hash.update(`${rel}\0${byteLen}\0${content}\n`, "utf8");
  }
  return hash.digest("hex");
}

function globToRegExp(pattern) {
  const norm = toPosix(pattern).replace(/^\.\//, "");
  let re = "^";
  for (let i = 0; i < norm.length; i += 1) {
    const ch = norm[i];
    if (ch === "*") {
      if (norm[i + 1] === "*") {
        re += norm[i + 2] === "/" ? "(?:.*/)?" : ".*";
        i += norm[i + 2] === "/" ? 2 : 1;
      } else {
        re += "[^/]*";
      }
    } else if (ch === "?") {
      re += "[^/]";
    } else if (".+^${}()|[]\\".includes(ch)) {
      re += `\\${ch}`;
    } else {
      re += ch;
    }
  }
  re += "$";
  return new RegExp(re);
}

export function matchesAllowedPath(relPath, allowedPaths = []) {
  const norm = toPosix(relPath).replace(/^\.\//, "");
  return allowedPaths.some((pat) => {
    const p = toPosix(pat).replace(/^\.\//, "");
    if (p.endsWith("/")) return norm.startsWith(p);
    if (p.includes("*") || p.includes("?")) return globToRegExp(p).test(norm);
    return norm === p;
  });
}

export function detectScopeViolations(workspaceDir, allowedPaths = []) {
  const changed = new Set();
  if (existsSync(join(workspaceDir, ".git"))) {
    try {
      const statusOut = execFileSync("git", ["status", "--porcelain", "-uall"], {
        cwd: workspaceDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const line of statusOut.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const filePart = line.slice(3).trim();
        const actual = filePart.includes(" -> ") ? filePart.split(" -> ").pop().trim() : filePart;
        if (actual) changed.add(toPosix(actual.replace(/^"|"$/g, "")));
      }
      const diffOut = execFileSync("git", ["diff", "--name-only", "HEAD~1", "HEAD"], {
        cwd: workspaceDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const line of diffOut.split(/\r?\n/)) {
        const clean = line.trim();
        if (clean) changed.add(toPosix(clean));
      }
    } catch {
      // Single-commit repo or non-standard git history; status --porcelain already checked.
    }
  }
  const violations = [];
  for (const rel of [...changed].sort()) {
    if (rel.startsWith(".ske/") || rel.startsWith(".handoff/")) continue;
    if (!matchesAllowedPath(rel, allowedPaths)) {
      violations.push(rel);
    }
  }
  return violations;
}

export function runNodeTestFile(workspaceDir, relTestPath, timeoutMs = 15000) {
  const full = join(workspaceDir, relTestPath);
  if (!existsSync(full) || !statSync(full).isFile()) {
    return { ok: false, exitCode: 1, output: `Missing test file: ${relTestPath}` };
  }
  try {
    const out = execFileSync(process.execPath, ["--test", full], {
      cwd: workspaceDir,
      encoding: "utf8",
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, exitCode: 0, output: out };
  } catch (err) {
    return {
      ok: false,
      exitCode: typeof err.status === "number" ? err.status : 1,
      output: `${err.stdout ?? ""}${err.stderr ?? ""}` || err.message,
    };
  }
}

export function buildGradeResult({
  taskId,
  checks,
  regressions = 0,
  scopeViolations = [],
  notes = "",
}) {
  const allPassed = checks.every((c) => c.ok);
  const verified_task_success = allPassed && regressions === 0 && scopeViolations.length === 0;
  return {
    taskId,
    verified_task_success,
    checks,
    regressions,
    scope_violations: scopeViolations.length,
    scopeViolationPaths: scopeViolations,
    notes,
  };
}
