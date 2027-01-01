// Isolated CLI command handler for `ske sync` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { hasManualEdit, renderAllAdapterTargets } from "../adapters/renderer.mjs";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { readPendingExclude, syncPendingExclude } from "../exclude.mjs";
import { writeFileAtomic } from "../io-utils.mjs";

export function syncAdapterTargets(root, { dryRun = false, force = false, isPathSafeInRoot, asJson = false } = {}) {
  const log = asJson ? () => {} : console.log;
  const errLog = asJson ? () => {} : console.error;
  const errors = [];
  const conflictPaths = [];
  const rendered = renderAllAdapterTargets(root);
  if (!rendered.ok) {
    for (const e of rendered.errors) {
      const msg = `sync: adapter error: ${e}`;
      errors.push(msg);
      errLog(msg);
    }
    return { ok: false, conflicts: 0, conflictPaths, written: 0, unchanged: 0, targetCount: 0, skippedMissing: false, errors };
  }
  if (rendered.dirMissing) {
    return { ok: true, conflicts: 0, conflictPaths, written: 0, unchanged: 0, targetCount: 0, skippedMissing: true, errors };
  }
  let written = 0;
  let unchanged = 0;
  let conflicts = 0;
  const modeLabel = dryRun ? " (dry-run)" : "";
  for (const t of rendered.targets) {
    const dest = join(root, ...t.path.split("/"));
    if (!isPathSafeInRoot(root, t.path)) {
      const msg = `sync: unsafe adapter target path: ${t.path}`;
      errors.push(msg);
      errLog(msg);
      return { ok: false, conflicts, conflictPaths, written, unchanged, targetCount: rendered.targets.length, skippedMissing: false, errors };
    }
    if (existsSync(dest)) {
      const existing = readFileSync(dest, "utf8");
      if (existing.replace(/\r\n/g, "\n") === t.content.replace(/\r\n/g, "\n")) {
        unchanged += 1;
        continue;
      }
      if (!force && hasManualEdit(existing, t.content)) {
        const msg = `sync: CONFLICT (locally modified, use --force to overwrite): ${t.path}`;
        errors.push(msg);
        conflictPaths.push(t.path);
        errLog(msg);
        conflicts += 1;
        continue;
      }
    }
    if (!dryRun) {
      writeFileAtomic(dest, t.content);
    }
    written += 1;
  }
  log(`sync${modeLabel}: ${rendered.targets.length} adapter target(s) from templates/core-instructions.json (written=${written}, unchanged=${unchanged}, conflicts=${conflicts})`);
  return { ok: conflicts === 0, conflicts, conflictPaths, written, unchanged, targetCount: rendered.targets.length, skippedMissing: false, errors };
}

export function runSync(
  root,
  {
    dryRun = false,
    force = false,
    asJson = false,
    skillsRoot = ".agents/skills",
    generatedSkillTargets = [],
    canonicalSkillFiles,
    sha256File,
    isPathSafeInRoot,
  } = {},
) {
  const log = asJson ? () => {} : console.log;
  const errLog = asJson ? () => {} : console.error;
  const warnings = [];
  const errors = [];
  const targetReports = [];

  let pendingSynced = false;
  let pendingExcludeInfo = null;
  if (readPendingExclude(root)) {
    const pRes = syncPendingExclude(root, { dryRun });
    if (!pRes.ok) {
      const msg = `sync: exclude error: ${pRes.error}`;
      errors.push(msg);
      if (asJson) {
        emitJsonError("SYNC_EXCLUDE_ERROR", pRes.error, { dryRun, force, warnings, errors });
      } else {
        errLog(msg);
      }
      return 1;
    }
    if (pRes.applied) {
      pendingSynced = true;
      pendingExcludeInfo = { applied: true, count: pRes.entries.length, excludePath: pRes.excludePath };
      const modeLabel = dryRun ? " (dry-run)" : "";
      log(`sync${modeLabel}: applied ${pRes.entries.length} pending exclude entry/entries -> ${pRes.excludePath}`);
    } else if (pRes.warning) {
      pendingExcludeInfo = { applied: false, warning: pRes.warning };
      warnings.push(pRes.warning);
      log(`sync: WARNING ${pRes.warning}`);
    }
  }

  const adapterRes = syncAdapterTargets(root, { dryRun, force, isPathSafeInRoot, asJson });
  let totalConflicts = adapterRes.conflicts;
  errors.push(...adapterRes.errors);
  if (!adapterRes.ok && adapterRes.conflicts === 0) {
    if (asJson) {
      emitJsonError("SYNC_ADAPTER_ERROR", adapterRes.errors[0] || "Adapter sync failed.", {
        dryRun,
        force,
        pendingExclude: pendingExcludeInfo,
        adapters: {
          written: adapterRes.written,
          unchanged: adapterRes.unchanged,
          conflicts: adapterRes.conflicts,
          conflictPaths: adapterRes.conflictPaths,
          targetCount: adapterRes.targetCount,
          skippedMissing: adapterRes.skippedMissing,
        },
        targets: targetReports,
        warnings,
        errors,
      });
    }
    return 1;
  }

  let canonical;
  try {
    canonical = canonicalSkillFiles(root);
  } catch (e) {
    const msg = `sync: ${e.message}`;
    errors.push(msg);
    if (asJson) {
      emitJsonError("SYNC_SKILL_SCAN_ERROR", e.message, { dryRun, force, warnings, errors });
    } else {
      errLog(msg);
    }
    return 1;
  }

  const canonicalCount = Object.keys(canonical).length;
  if (canonicalCount === 0) {
    if (!pendingSynced && adapterRes.skippedMissing) {
      const modeLabel = dryRun ? " (dry-run)" : "";
      log(`sync${modeLabel}: no skills found under ${skillsRoot} (nothing to sync)`);
    }
    const ok = totalConflicts === 0;
    if (asJson) {
      emitJsonResult({
        ok,
        schemaVersion: 1,
        dryRun,
        force,
        pendingExclude: pendingExcludeInfo,
        adapters: {
          written: adapterRes.written,
          unchanged: adapterRes.unchanged,
          conflicts: adapterRes.conflicts,
          conflictPaths: adapterRes.conflictPaths,
          targetCount: adapterRes.targetCount,
          skippedMissing: adapterRes.skippedMissing,
        },
        canonicalSkillFiles: 0,
        targets: targetReports,
        conflicts: totalConflicts,
        warnings,
        errors,
      });
    }
    return ok ? 0 : 1;
  }

  for (const target of generatedSkillTargets) {
    const destDir = join(root, target.dir);
    const manifestFull = join(root, target.manifest);
    let prevFiles = {};
    if (existsSync(manifestFull)) {
      try {
        const parsed = JSON.parse(readFileSync(manifestFull, "utf8"));
        if (parsed?.files && typeof parsed.files === "object" && !Array.isArray(parsed.files)) {
          prevFiles = parsed.files;
        }
      } catch { /* rebuilt below */ }
    }
    const stale = Object.keys(prevFiles);
    const conflicts = [];
    const nextManifestFiles = {};
    let written = 0;
    let unchanged = 0;
    let removed = 0;
    try {
      if (!dryRun) mkdirSync(destDir, { recursive: true });
      for (const [rel, meta] of Object.entries(canonical)) {
        const destRel = `${target.dir}/${rel}`;
        const dest = join(destDir, ...rel.split("/"));
        if (!isPathSafeInRoot(root, destRel)) {
          throw new Error(`Unsafe generated target path: ${destRel}`);
        }
        const exists = existsSync(dest);
        if (exists) {
          const currentHash = sha256File(dest);
          if (currentHash === meta.sha256) {
            unchanged += 1;
            nextManifestFiles[rel] = meta;
            continue;
          }
          const prevHash = prevFiles[rel]?.sha256;
          if (!force && prevHash !== currentHash) {
            conflicts.push(destRel);
            if (prevFiles[rel]) nextManifestFiles[rel] = prevFiles[rel];
            continue;
          }
        }
        if (!dryRun) {
          writeFileAtomic(dest, readFileSync(join(root, meta.source)));
        }
        written += 1;
        nextManifestFiles[rel] = meta;
      }
      for (const rel of stale) {
        if (canonical[rel]) continue;
        const p = join(destDir, ...rel.split("/"));
        if (!existsSync(p) || !statSync(p).isFile()) continue;
        const prevHash = prevFiles[rel]?.sha256;
        if (!force && prevHash && sha256File(p) !== prevHash) {
          conflicts.push(`${target.dir}/${rel}`);
          nextManifestFiles[rel] = prevFiles[rel];
          continue;
        }
        if (!dryRun) {
          rmSync(p);
          let d = dirname(p);
          while (d !== destDir && d.startsWith(destDir + sep) && existsSync(d) && readdirSync(d).length === 0) {
            try { rmdirSync(d); } catch { break; }
            d = dirname(d);
          }
        }
        removed += 1;
      }
      if (!dryRun) {
        const manifest = { generated_by: "ske sync", source_root: skillsRoot, files: nextManifestFiles };
        writeFileAtomic(manifestFull, `${JSON.stringify(manifest, null, 2)}\n`);
      }
    } catch (e) {
      const msg = `sync: ${e.message}`;
      errors.push(msg);
      if (asJson) {
        emitJsonError("SYNC_TARGET_ERROR", e.message, { dryRun, force, targets: targetReports, warnings, errors });
      } else {
        errLog(msg);
      }
      return 1;
    }
    for (const c of conflicts) {
      const msg = `sync: CONFLICT (locally modified, use --force to overwrite): ${c}`;
      errors.push(msg);
      errLog(msg);
    }
    totalConflicts += conflicts.length;
    targetReports.push({
      dir: target.dir,
      canonicalCount,
      written,
      unchanged,
      removed,
      conflicts: conflicts.length,
      conflictPaths: conflicts,
    });
    const modeLabel = dryRun ? " (dry-run)" : "";
    log(`sync${modeLabel}: ${canonicalCount} canonical file(s) -> ${target.dir} (written=${written}, unchanged=${unchanged}, removed=${removed}, conflicts=${conflicts.length})`);
  }

  const ok = totalConflicts === 0;
  if (asJson) {
    emitJsonResult({
      ok,
      schemaVersion: 1,
      dryRun,
      force,
      pendingExclude: pendingExcludeInfo,
      adapters: {
        written: adapterRes.written,
        unchanged: adapterRes.unchanged,
        conflicts: adapterRes.conflicts,
        conflictPaths: adapterRes.conflictPaths,
        targetCount: adapterRes.targetCount,
        skippedMissing: adapterRes.skippedMissing,
      },
      canonicalSkillFiles: canonicalCount,
      targets: targetReports,
      conflicts: totalConflicts,
      warnings,
      errors,
    });
  }
  return ok ? 0 : 1;
}
