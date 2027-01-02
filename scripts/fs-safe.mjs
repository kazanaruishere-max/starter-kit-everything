// Shared safe filesystem, path containment, skill discovery, and package metadata helpers.
// Zero runtime dependencies (Node >= 18, ESM).

import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
export const SKE_PACKAGE_ROOT = resolve(MODULE_DIR, "..");

export const CACHE_SKIP_DIRS = new Set([
  "__pycache__",
  ".pytest_cache",
  ".ruff_cache",
  ".mypy_cache",
]);

export const BUILD_OUTPUT_DIRS = new Set([
  ".next",
  "dist",
  "build",
  "target",
  "coverage",
  "out",
  ".turbo",
  ".nuxt",
  ".svelte-kit",
]);

export const BASE_SKIP_DIRS = new Set([
  ".git",
  ".ske",
  "node_modules",
  ".venv",
  ...CACHE_SKIP_DIRS,
  ".worktrees",
  ".next",
  "dist",
  "build",
]);

export const DEFAULT_SKIP_DIRS = BASE_SKIP_DIRS;

export function toPosix(p) {
  return String(p).split(sep).join("/").replace(/\\/g, "/");
}

export function isWithinRoot(baseDir, candidate) {
  const rel = relative(baseDir, candidate);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

export function nearestExistingDir(targetPath) {
  let cur = targetPath;
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return cur;
}

export function checkSafePathInRoot(
  root,
  pathInput,
  { allowAbsoluteInside = false, mustExist = false, rejectSymlink = true } = {},
) {
  const raw = String(pathInput ?? "");
  if (!raw.trim() || raw.includes("\0")) {
    return { ok: false, reason: "invalid_path", error: "Path must be a non-empty string without NUL characters." };
  }
  if (!allowAbsoluteInside && (isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith("//"))) {
    return { ok: false, reason: "absolute_path", error: `Absolute path '${raw}' is not allowed; pass a path relative to root.` };
  }
  const normalized = toPosix(raw.trim());
  if (!allowAbsoluteInside && normalized.split("/").includes("..")) {
    return { ok: false, reason: "traversal", error: `Traversal path '${raw}' escapes repository root.` };
  }

  const resolvedRoot = resolve(root);
  const fullPath = allowAbsoluteInside && isAbsolute(raw) ? resolve(raw) : resolve(resolvedRoot, raw);
  if (!isWithinRoot(resolvedRoot, fullPath)) {
    return { ok: false, reason: "outside_root", error: `Path '${raw}' escapes repository root.` };
  }

  let realRoot = resolvedRoot;
  try {
    realRoot = realpathSync(resolvedRoot);
  } catch {
    // Keep resolvedRoot if root itself cannot be resolved yet.
  }

  if (!existsSync(resolvedRoot)) {
    const rootAncestor = nearestExistingDir(resolvedRoot);
    const destAncestor = nearestExistingDir(fullPath);
    if (existsSync(rootAncestor) && existsSync(destAncestor)) {
      const realRootAncestor = realpathSync(rootAncestor);
      const realDestAncestor = realpathSync(destAncestor);
      if (realDestAncestor !== realRootAncestor && !isWithinRoot(realRootAncestor, realDestAncestor)) {
        return { ok: false, reason: "symlink_escape", error: `Path '${raw}' resolves via symlink outside target root.` };
      }
    }
    return { ok: true, fullPath, relPath: toPosix(relative(resolvedRoot, fullPath)) };
  }

  const existingAncestor = nearestExistingDir(fullPath);
  if (existsSync(existingAncestor)) {
    try {
      const realAncestor = realpathSync(existingAncestor);
      if (realAncestor !== realRoot && !isWithinRoot(realRoot, realAncestor)) {
        return { ok: false, reason: "symlink_escape", error: `Path '${raw}' resolves via symlink outside repository root.` };
      }
    } catch {
      return { ok: false, reason: "unreadable", error: `Cannot verify path '${raw}' inside repository root.` };
    }
  }

  if (existsSync(fullPath)) {
    let lst;
    try {
      lst = lstatSync(fullPath);
    } catch (err) {
      if (err && err.code === "ENOENT") {
        if (mustExist) return { ok: false, reason: "missing", error: `Path not found: '${raw}'.` };
        return { ok: true, fullPath, relPath: toPosix(relative(resolvedRoot, fullPath)) };
      }
      return { ok: false, reason: "unreadable", error: `Cannot inspect path '${raw}'.` };
    }
    if (rejectSymlink && lst.isSymbolicLink()) {
      return { ok: false, reason: "symlink_escape", error: `Symlink '${raw}' is not allowed inside managed path.` };
    }
    if (rejectSymlink) {
      try {
        const realFull = realpathSync(fullPath);
        if (!isWithinRoot(realRoot, realFull)) {
          return { ok: false, reason: "symlink_escape", error: `Path '${raw}' resolves via symlink outside repository root.` };
        }
      } catch (err) {
        if (err && err.code === "ENOENT") {
          if (mustExist) return { ok: false, reason: "missing", error: `Path not found: '${raw}'.` };
          return { ok: true, fullPath, relPath: toPosix(relative(resolvedRoot, fullPath)) };
        }
        return { ok: false, reason: "symlink_escape", error: `Cannot resolve symlink target for '${raw}'.` };
      }
    }
  } else if (mustExist) {
    return { ok: false, reason: "missing", error: `Path not found: '${raw}'.` };
  }

  return { ok: true, fullPath, relPath: toPosix(relative(resolvedRoot, fullPath)) };
}

export function assertSafeFileInRoot(root, pathInput, options = {}) {
  const res = checkSafePathInRoot(root, pathInput, options);
  if (!res.ok) return res;
  if (existsSync(res.fullPath)) {
    let st;
    try {
      st = statSync(res.fullPath);
    } catch {
      return { ok: false, reason: "unreadable", error: `Cannot stat path '${res.relPath}'.` };
    }
    if (!st.isFile()) {
      return { ok: false, reason: "not_a_file", error: `Path '${res.relPath}' is not a regular file.` };
    }
  } else if (options.mustExist) {
    return { ok: false, reason: "missing", error: `File not found: '${res.relPath}'.` };
  }
  return res;
}

export function walkFiles(
  root,
  { dir = root, skipDirs = DEFAULT_SKIP_DIRS, filter = null, asRelative = false, ignoreErrors = false } = {},
) {
  const out = [];
  if (!existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch (err) {
      if (ignoreErrors) continue;
      throw err;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name)) stack.push(join(cur, e.name));
      } else if (e.isFile()) {
        const full = join(cur, e.name);
        if (filter && !filter(full, e.name)) continue;
        out.push(asRelative ? toPosix(relative(root, full)) : full);
      }
    }
  }
  return out;
}

export function listSkillDirs(
  root,
  relDir = ".agents/skills",
  { requireSkillMd = false, rejectSymlinks = false } = {},
) {
  const base = join(root, relDir);
  if (!existsSync(base)) return [];
  const names = [];
  for (const e of readdirSync(base, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    if (rejectSymlinks && e.isSymbolicLink()) {
      throw new Error(`Symlink not allowed in managed skill path: ${relDir}/${e.name}`);
    }
    if (!e.isDirectory()) continue;
    if (requireSkillMd && !existsSync(join(base, e.name, "SKILL.md"))) continue;
    names.push(e.name);
  }
  return names.sort();
}

export function readPackageVersion(pkgRoot = SKE_PACKAGE_ROOT) {
  try {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8"));
    return typeof pkg?.version === "string" && pkg.version.trim() ? pkg.version.trim() : "0.0.0";
  } catch {
    return "0.0.0";
  }
}
