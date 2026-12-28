// Deterministic repository file discovery, hashing, and git diff detection.
// Zero runtime dependencies (Node >= 18, ESM).

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";

export const SKIP_DIRS = new Set([
  ".git",
  ".ske",
  "node_modules",
  ".venv",
  "__pycache__",
  ".pytest_cache",
  ".ruff_cache",
  ".mypy_cache",
  ".worktrees",
  "dist",
  "build",
  "target",
  "coverage",
]);

const TEXT_EXTS = new Set([
  ".md", ".json", ".jsonl", ".txt", ".yml", ".yaml", ".toml", ".ini", ".cfg",
  ".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx",
  ".py", ".go", ".rs", ".java", ".kt", ".rb", ".php", ".cs",
  ".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp", ".hxx",
  ".sh", ".ps1", ".bat", ".sql", ".html", ".css", ".scss", ".xml", ".svg",
]);

const LANG_BY_EXT = Object.freeze({
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "typescript",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".kt": "kotlin",
  ".rb": "ruby",
  ".php": "php",
  ".cs": "csharp",
  ".c": "c",
  ".h": "c",
  ".cc": "cpp",
  ".cpp": "cpp",
  ".cxx": "cpp",
  ".hh": "cpp",
  ".hpp": "cpp",
  ".hxx": "cpp",
  ".sh": "shell",
  ".ps1": "powershell",
  ".json": "json",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".toml": "toml",
  ".md": "markdown",
  ".html": "html",
  ".css": "css",
  ".sql": "sql",
});

const TEST_FILE_RE = /(?:^|\/)(?:tests?|__tests__|spec)(?:\/|$)|\.(?:test|spec)\.[a-z0-9]+$|(?:^|\/)test_[^/]+\.py$|_test\.(?:go|py|rs)$/i;

export function toPosix(p) {
  return p.split(sep).join("/").replace(/\\/g, "/");
}

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isIgnoredPath(relPosix) {
  return relPosix.split("/").some((part) => SKIP_DIRS.has(part));
}

export function detectLanguage(relPosix) {
  const ext = extname(relPosix).toLowerCase();
  return LANG_BY_EXT[ext] ?? null;
}

export function isTestFile(relPosix) {
  return TEST_FILE_RE.test(relPosix) && !relPosix.endsWith(".md");
}

export function isTextFile(relPosix, buf) {
  const ext = extname(relPosix).toLowerCase();
  if (TEXT_EXTS.has(ext)) return true;
  if (buf) return !buf.includes(0);
  return false;
}

export function hashFile(fullPath, relPosix) {
  // Normalize CRLF -> LF on text files so Windows/POSIX hashes match deterministically.
  const buf = readFileSync(fullPath);
  const data = isTextFile(relPosix, buf)
    ? buf.toString("utf8").replace(/\r\n/g, "\n")
    : buf;
  return {
    sha256: createHash("sha256").update(data).digest("hex"),
    size: buf.byteLength,
  };
}

function runGit(root, args) {
  return spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
}

export function getGitMeta(root) {
  // Fast path: fetch worktree flag, HEAD SHA, and branch name in one git process.
  const combined = runGit(root, ["rev-parse", "--is-inside-work-tree", "HEAD", "--abbrev-ref", "HEAD"]);
  if (combined.status === 0) {
    const lines = combined.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines[0] === "true" && lines.length >= 3) {
      const commit = /^[0-9a-f]{7,40}$/.test(lines[1]) ? lines[1] : null;
      return { isRepo: true, commit, branch: lines[2] || null };
    }
  }
  // Fallback for non-git directories or unborn HEAD (repo with no commits yet).
  const top = runGit(root, ["rev-parse", "--is-inside-work-tree"]);
  if (top.status !== 0 || top.stdout.trim() !== "true") {
    return { isRepo: false, commit: null, branch: null };
  }
  const head = runGit(root, ["rev-parse", "HEAD"]);
  const commit = head.status === 0 && /^[0-9a-f]{7,40}$/.test(head.stdout.trim())
    ? head.stdout.trim()
    : null;
  const br = runGit(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = br.status === 0 ? br.stdout.trim() : null;
  return { isRepo: true, commit, branch };
}

function walkFallback(root, dir = root, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walkFallback(root, full, out);
    else if (e.isFile()) out.push(toPosix(relative(root, full)));
  }
  return out;
}

export function listRepoFiles(root, { isRepo }) {
  let raw = [];
  if (isRepo) {
    const r = runGit(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
    if (r.status === 0) {
      raw = r.stdout.split("\0").filter(Boolean).map(toPosix);
    } else {
      raw = walkFallback(root);
    }
  } else {
    raw = walkFallback(root);
  }
  const seen = new Set();
  const out = [];
  const resolvedRoot = resolve(root);
  let realRoot = resolvedRoot;
  try {
    realRoot = realpathSync(resolvedRoot);
  } catch {
    // Keep resolvedRoot if realpath fails.
  }
  for (const rel of raw) {
    if (seen.has(rel) || isIgnoredPath(rel)) continue;
    const full = resolve(resolvedRoot, rel);
    const relFromRoot = relative(resolvedRoot, full);
    if (!relFromRoot || relFromRoot.startsWith("..") || isAbsolute(relFromRoot)) continue;
    if (!existsSync(full)) continue;
    try {
      const lstat = lstatSync(full);
      if (lstat.isSymbolicLink() || !lstat.isFile()) continue;
      const realRel = relative(realRoot, realpathSync(full));
      if (!realRel || realRel.startsWith("..") || isAbsolute(realRel)) continue;
    } catch {
      continue;
    }
    seen.add(rel);
    out.push(rel);
  }
  return out.sort(compareStrings);
}

export function commitExists(root, sha) {
  if (!sha || !/^[0-9a-f]{7,40}$/.test(sha)) return false;
  const r = runGit(root, ["cat-file", "-e", `${sha}^{commit}`]);
  return r.status === 0;
}

export function getGitChangedFiles(root, lastCommit, { currentCommit = null } = {}) {
  if (!lastCommit) {
    return { fallbackFull: true, reason: "no previous indexed commit" };
  }
  const changed = new Set();
  const sameHead = Boolean(currentCommit && currentCommit === lastCommit);
  if (!sameHead) {
    if (!commitExists(root, lastCommit)) {
      return { fallbackFull: true, reason: `previous commit '${lastCommit}' not found (history rewritten or missing)` };
    }
    const diff = runGit(root, ["diff", "--name-only", "-z", `${lastCommit}..HEAD`]);
    if (diff.status !== 0) {
      return { fallbackFull: true, reason: `git diff failed against '${lastCommit}'` };
    }
    for (const f of diff.stdout.split("\0").filter(Boolean)) {
      const rel = toPosix(f);
      if (!isIgnoredPath(rel)) changed.add(rel);
    }
  }
  // Include staged, unstaged, deleted, renamed, and untracked working tree changes.
  const status = runGit(root, ["status", "--porcelain", "-z"]);
  if (status.status === 0) {
    const parts = status.stdout.split("\0").filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const entry = parts[i];
      if (entry.length < 4) continue;
      const xy = entry.slice(0, 2);
      const pathPart = toPosix(entry.slice(3));
      if (!isIgnoredPath(pathPart)) changed.add(pathPart);
      if ((xy[0] === "R" || xy[0] === "C") && i + 1 < parts.length) {
        const orig = toPosix(parts[++i]);
        if (!isIgnoredPath(orig)) changed.add(orig);
      }
    }
  }
  return {
    fallbackFull: false,
    changedFiles: [...changed].sort(compareStrings),
  };
}
