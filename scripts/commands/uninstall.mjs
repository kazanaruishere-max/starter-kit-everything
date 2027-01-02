// Safe one-step rollback command: `ske uninstall` (Node >=18, ESM, zero deps).
// Removes only SKE-managed artifacts, cleans .git/info/exclude managed block,
// and preserves user-owned or custom brownfield files untouched.

import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { CLI_JSON_SCHEMA_VERSION, emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { removeManagedExcludeBlock } from "../exclude.mjs";
import { checkSafePathInRoot, toPosix } from "../fs-safe.mjs";
import { MANIFEST_REL, sha256Content } from "../io-utils.mjs";
import { extractRootArg } from "./cli-args.mjs";

const HANDOFF_SKE_FILES = Object.freeze([
  "STATE.md",
  "LOG.md",
  "PLAN.md",
  "DISCOVERY.md",
  ".lock",
]);
const HANDOFF_SKE_DIRS = Object.freeze(["tasks"]);
const GOVERNANCE_PROTECTED_FILES = new Set(["AGENTS.md", "CLAUDE.md", "GEMINI.md", "VERIFY.md"]);
const REMOVABLE_UNMODIFIED_OPERATOR_FILES = new Set(["VERIFY.md", "ske.config.json"]);

function isSkeGeneratedGovernance(fullPath) {
  try {
    const content = readFileSync(fullPath, "utf8");
    return content.includes("<!-- ske-generated:") || content.includes("SKE Verification Contract");
  } catch {
    return false;
  }
}

function isDirEmpty(dirPath) {
  try {
    return existsSync(dirPath) && statSync(dirPath).isDirectory() && readdirSync(dirPath).length === 0;
  } catch {
    return false;
  }
}

function isDirEmptyAfter(dirPath, removedChildNames) {
  try {
    if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) return false;
    const remaining = readdirSync(dirPath).filter((name) => !removedChildNames.has(name));
    return remaining.length === 0;
  } catch {
    return false;
  }
}

export function uninstallProject(targetDir = process.cwd(), { dryRun = false } = {}) {
  const resolvedRoot = resolve(targetDir);
  if (!existsSync(resolvedRoot) || !statSync(resolvedRoot).isDirectory()) {
    return {
      ok: false,
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      errorCode: "INVALID_ROOT",
      error: `Target directory does not exist or is not a directory: '${resolvedRoot}'.`,
    };
  }

  const removedFiles = [];
  const removedDirs = [];
  const preservedFiles = [];
  const preservedModifiedFiles = [];
  const removedRelSet = new Set();

  // 1. Clean `# >>> SKE-MANAGED >>>` block from .git/info/exclude
  const excludeRes = removeManagedExcludeBlock(resolvedRoot, { dryRun });
  if (!excludeRes.ok) {
    return {
      ok: false,
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      errorCode: "EXCLUDE_CLEAN_ERROR",
      error: excludeRes.error,
    };
  }
  const excludeCleaned = Boolean(excludeRes.removed || excludeRes.pendingRemoved);

  // 2. Read managed-manifest.json and remove ske-managed files plus unmodified SKE-created
  //    operator-owned starter files (VERIFY.md, ske.config.json). Preserve anything edited by user.
  const manifestPath = join(resolvedRoot, ...MANIFEST_REL.split("/"));
  if (existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
      const files = parsed && typeof parsed.files === "object" && !Array.isArray(parsed.files)
        ? parsed.files
        : {};
      for (const [rawRel, meta] of Object.entries(files)) {
        const rel = toPosix(rawRel);
        if (rel.startsWith(".handoff/") || rel.startsWith(".ske/")) {
          // Handled explicitly by steps 3 and 4.
          continue;
        }
        const safety = checkSafePathInRoot(resolvedRoot, rel, {
          allowAbsoluteInside: false,
          mustExist: false,
          rejectSymlink: true,
        });
        if (!safety.ok) {
          preservedFiles.push(rel);
          continue;
        }
        if (!existsSync(safety.fullPath)) continue;
        if (meta && typeof meta === "object" && meta.existedBefore === true) {
          preservedFiles.push(rel);
          continue;
        }
        const ownership = meta && typeof meta === "object" ? meta.ownership : null;
        if (ownership !== "ske-managed") {
          if (
            ownership === "operator-owned" &&
            REMOVABLE_UNMODIFIED_OPERATOR_FILES.has(rel) &&
            typeof meta?.sha256 === "string" &&
            meta.sha256.length > 0
          ) {
            let currentHash = null;
            try {
              currentHash = sha256Content(readFileSync(safety.fullPath));
            } catch {
              currentHash = null;
            }
            if (currentHash === meta.sha256) {
              if (!dryRun) {
                rmSync(safety.fullPath, { force: true });
              }
              removedFiles.push(rel);
              removedRelSet.add(rel);
              continue;
            }
            preservedFiles.push(rel);
            preservedModifiedFiles.push(rel);
            continue;
          }
          preservedFiles.push(rel);
          continue;
        }
        if (GOVERNANCE_PROTECTED_FILES.has(rel) && !isSkeGeneratedGovernance(safety.fullPath)) {
          preservedFiles.push(rel);
          continue;
        }
        if (!dryRun) {
          rmSync(safety.fullPath, { force: true });
        }
        removedFiles.push(rel);
        removedRelSet.add(rel);
      }
    } catch {
      // Malformed manifest: preserve unknown files and still remove .ske/ below.
      preservedFiles.push(MANIFEST_REL);
    }
  }

  // 3. Remove SKE-specific files/dirs inside .handoff/, preserve any non-SKE user files
  const handoffDir = join(resolvedRoot, ".handoff");
  if (existsSync(handoffDir) && statSync(handoffDir).isDirectory()) {
    const removedHandoffChildren = new Set();
    for (const file of HANDOFF_SKE_FILES) {
      const rel = `.handoff/${file}`;
      if (removedRelSet.has(rel)) {
        removedHandoffChildren.add(file);
        continue;
      }
      const full = join(handoffDir, file);
      if (!existsSync(full)) continue;
      if (!dryRun) {
        rmSync(full, { force: true });
      }
      removedFiles.push(rel);
      removedRelSet.add(rel);
      removedHandoffChildren.add(file);
    }
    for (const dir of HANDOFF_SKE_DIRS) {
      const rel = `.handoff/${dir}`;
      const full = join(handoffDir, dir);
      if (!existsSync(full)) continue;
      if (!dryRun) {
        rmSync(full, { recursive: true, force: true });
      }
      removedDirs.push(rel);
      removedHandoffChildren.add(dir);
    }
    let remainingHandoff = [];
    try {
      remainingHandoff = readdirSync(handoffDir).filter((n) => !removedHandoffChildren.has(n));
    } catch {
      remainingHandoff = [];
    }
    if (remainingHandoff.length === 0) {
      if (!dryRun && isDirEmpty(handoffDir)) {
        rmSync(handoffDir, { recursive: true, force: true });
      }
      removedDirs.push(".handoff/");
    } else {
      for (const name of remainingHandoff.sort()) {
        preservedFiles.push(`.handoff/${name}`);
      }
    }
  }

  // 4. Remove .ske/ directory
  const skeDir = join(resolvedRoot, ".ske");
  if (existsSync(skeDir)) {
    if (!dryRun) {
      rmSync(skeDir, { recursive: true, force: true });
    }
    removedDirs.push(".ske/");
  }

  // 5. Clean empty docs/project/ (and docs/ only if completely empty)
  const docsProjectDir = join(resolvedRoot, "docs", "project");
  let docsProjectRemoved = false;
  if (existsSync(docsProjectDir) && statSync(docsProjectDir).isDirectory()) {
    const removedProjectChildren = new Set(
      [...removedRelSet]
        .filter((r) => r.startsWith("docs/project/"))
        .map((r) => r.slice("docs/project/".length).split("/")[0]),
    );
    const willBeEmpty = dryRun ? isDirEmptyAfter(docsProjectDir, removedProjectChildren) : isDirEmpty(docsProjectDir);
    if (willBeEmpty) {
      if (!dryRun) {
        rmSync(docsProjectDir, { recursive: true, force: true });
      }
      removedDirs.push("docs/project/");
      docsProjectRemoved = true;
    }
  }

  const docsDir = join(resolvedRoot, "docs");
  if (existsSync(docsDir) && statSync(docsDir).isDirectory()) {
    const removedDocsChildren = new Set(docsProjectRemoved ? ["project"] : []);
    const willBeEmpty = dryRun ? isDirEmptyAfter(docsDir, removedDocsChildren) : isDirEmpty(docsDir);
    if (willBeEmpty) {
      if (!dryRun) {
        rmSync(docsDir, { recursive: true, force: true });
      }
      removedDirs.push("docs/");
    }
  }

  const uniquePreserved = [...new Set(preservedFiles)].sort();
  const uniqueModified = [...new Set(preservedModifiedFiles)].sort();
  return {
    ok: true,
    schemaVersion: CLI_JSON_SCHEMA_VERSION,
    dryRun: Boolean(dryRun),
    excludeCleaned,
    removedFiles: [...new Set(removedFiles)].sort(),
    removedDirs: [...new Set(removedDirs)].sort(),
    preservedFiles: uniquePreserved,
    ...(uniqueModified.length > 0 ? { preservedModifiedFiles: uniqueModified } : {}),
  };
}

export function formatUninstallReport(res) {
  const heading = res.dryRun ? "uninstall (dry-run):" : "uninstall OK:";
  const lines = [
    `${heading} excludeCleaned=${res.excludeCleaned ? "yes" : "no"} removedFiles=${res.removedFiles.length} removedDirs=${res.removedDirs.length} preservedFiles=${res.preservedFiles.length}`,
  ];
  const labelRemove = res.dryRun ? "would remove" : "removed";
  if (res.removedFiles.length > 0) {
    lines.push(`  ${labelRemove} files: ${res.removedFiles.join(", ")}`);
  }
  if (res.removedDirs.length > 0) {
    lines.push(`  ${labelRemove} dirs: ${res.removedDirs.join(", ")}`);
  }
  const modifiedSet = new Set(res.preservedModifiedFiles ?? []);
  for (const rel of res.preservedModifiedFiles ?? []) {
    lines.push(`  Preserved (modified by user): ${rel}`);
  }
  const otherPreserved = res.preservedFiles.filter((rel) => !modifiedSet.has(rel));
  if (otherPreserved.length > 0) {
    lines.push(`  preserved files: ${otherPreserved.join(", ")}`);
  }
  lines.push("Run 'npm uninstall ske-tooling' to remove the npm package.");
  return lines.join("\n");
}

export function runUninstallCli(args, defaultRoot = process.cwd()) {
  const asJson = args.includes("--json");
  const dryRun = args.includes("--dry-run");
  const rootRes = extractRootArg(args, defaultRoot);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error, { flag: "--root" });
    else console.error(`uninstall ERROR: ${rootRes.error}`);
    return 2;
  }
  const res = uninstallProject(rootRes.root, { dryRun });
  if (!res.ok) {
    if (asJson) emitJsonError(res.errorCode || "UNINSTALL_ERROR", res.error);
    else console.error(`uninstall ERROR: ${res.error}`);
    return 1;
  }
  if (asJson) {
    emitJsonResult(res);
  } else {
    console.log(formatUninstallReport(res));
  }
  return 0;
}
