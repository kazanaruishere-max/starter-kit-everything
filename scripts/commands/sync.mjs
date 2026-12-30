// Isolated CLI command handler for `ske sync` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { hasManualEdit, renderAllAdapterTargets } from "../adapters/renderer.mjs";
import { readPendingExclude, syncPendingExclude } from "../exclude.mjs";
import { writeFileAtomic } from "../init.mjs";

export function syncAdapterTargets(root, { dryRun = false, force = false, isPathSafeInRoot } = {}) {
  const rendered = renderAllAdapterTargets(root);
  if (!rendered.ok) {
    for (const e of rendered.errors) console.error(`sync: adapter error: ${e}`);
    return { ok: false, conflicts: 0, written: 0, unchanged: 0, skippedMissing: false };
  }
  if (rendered.dirMissing) {
    return { ok: true, conflicts: 0, written: 0, unchanged: 0, skippedMissing: true };
  }
  let written = 0;
  let unchanged = 0;
  let conflicts = 0;
  const modeLabel = dryRun ? " (dry-run)" : "";
  for (const t of rendered.targets) {
    const dest = join(root, ...t.path.split("/"));
    if (!isPathSafeInRoot(root, t.path)) {
      console.error(`sync: unsafe adapter target path: ${t.path}`);
      return { ok: false, conflicts, written, unchanged, skippedMissing: false };
    }
    if (existsSync(dest)) {
      const existing = readFileSync(dest, "utf8");
      if (existing.replace(/\r\n/g, "\n") === t.content.replace(/\r\n/g, "\n")) {
        unchanged += 1;
        continue;
      }
      if (!force && hasManualEdit(existing, t.content)) {
        console.error(`sync: CONFLICT (locally modified, use --force to overwrite): ${t.path}`);
        conflicts += 1;
        continue;
      }
    }
    if (!dryRun) {
      writeFileAtomic(dest, t.content);
    }
    written += 1;
  }
  console.log(`sync${modeLabel}: ${rendered.targets.length} adapter target(s) from templates/core-instructions.json (written=${written}, unchanged=${unchanged}, conflicts=${conflicts})`);
  return { ok: conflicts === 0, conflicts, written, unchanged, skippedMissing: false };
}

export function runSync(
  root,
  {
    dryRun = false,
    force = false,
    skillsRoot = ".agents/skills",
    generatedSkillTargets = [],
    canonicalSkillFiles,
    sha256File,
    isPathSafeInRoot,
  } = {},
) {
  let pendingSynced = false;
  if (readPendingExclude(root)) {
    const pRes = syncPendingExclude(root, { dryRun });
    if (!pRes.ok) {
      console.error(`sync: exclude error: ${pRes.error}`);
      return 1;
    }
    if (pRes.applied) {
      pendingSynced = true;
      const modeLabel = dryRun ? " (dry-run)" : "";
      console.log(`sync${modeLabel}: applied ${pRes.entries.length} pending exclude entry/entries -> ${pRes.excludePath}`);
    } else if (pRes.warning) {
      console.log(`sync: WARNING ${pRes.warning}`);
    }
  }

  const adapterRes = syncAdapterTargets(root, { dryRun, force, isPathSafeInRoot });
  let totalConflicts = adapterRes.conflicts;
  if (!adapterRes.ok && adapterRes.conflicts === 0) {
    return 1;
  }

  let canonical;
  try { canonical = canonicalSkillFiles(root); } catch (e) { console.error(`sync: ${e.message}`); return 1; }
  if (Object.keys(canonical).length === 0) {
    if (pendingSynced || !adapterRes.skippedMissing) return totalConflicts > 0 ? 1 : 0;
    const modeLabel = dryRun ? " (dry-run)" : "";
    console.log(`sync${modeLabel}: no skills found under ${skillsRoot} (nothing to sync)`);
    return totalConflicts > 0 ? 1 : 0;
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
      console.error(`sync: ${e.message}`);
      return 1;
    }
    for (const c of conflicts) {
      console.error(`sync: CONFLICT (locally modified, use --force to overwrite): ${c}`);
    }
    totalConflicts += conflicts.length;
    const modeLabel = dryRun ? " (dry-run)" : "";
    console.log(`sync${modeLabel}: ${Object.keys(canonical).length} canonical file(s) -> ${target.dir} (written=${written}, unchanged=${unchanged}, removed=${removed}, conflicts=${conflicts.length})`);
  }
  return totalConflicts > 0 ? 1 : 0;
}
