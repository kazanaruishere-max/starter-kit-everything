// Isolated CLI command handler for `ske upgrade` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { writeManagedExclude } from "../exclude.mjs";
import { getInstalledExtensionExcludeEntries } from "../extensions.mjs";
import { readPackageVersion, SKE_PACKAGE_ROOT, toPosix } from "../fs-safe.mjs";
import {
  computeExcludeEntries,
  getFileOwnership,
  getRequiredProjectFiles,
  MANIFEST_REL,
  sha256Content,
  VALID_MODES,
  VALID_TIERS,
  writeFileAtomic,
} from "../io-utils.mjs";

export function runManifestUpgrade(
  root,
  manifestPath,
  dryRun,
  {
    force = false,
    asJson = false,
    skeRoot = SKE_PACKAGE_ROOT,
    loadConfig,
    isOperatorOwned,
    isPathSafeInRoot,
  } = {},
) {
  const log = asJson ? () => {} : console.log;
  const errLog = asJson ? () => {} : console.error;
  const warnings = [];
  const errors = [];

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (e) {
    const msg = `upgrade: invalid JSON in ${MANIFEST_REL}: ${e.message}`;
    if (asJson) emitJsonError("UPGRADE_INVALID_MANIFEST", msg, { dryRun, mode: "manifest" });
    else errLog(msg);
    return 2;
  }
  if (!manifest || typeof manifest !== "object" || typeof manifest.files !== "object" || manifest.files === null) {
    const msg = `upgrade: corrupt ${MANIFEST_REL} (missing 'files' object). Re-run 'ske init --force' to regenerate.`;
    if (asJson) emitJsonError("UPGRADE_CORRUPT_MANIFEST", msg, { dryRun, mode: "manifest" });
    else errLog(msg);
    return 2;
  }

  const cfg = loadConfig(root);
  const ownedPatterns = Array.isArray(cfg.upgrade?.operatorOwned) ? cfg.upgrade.operatorOwned : [];
  const tier = VALID_TIERS.includes(manifest.tier) ? manifest.tier : (VALID_TIERS.includes(cfg.tier) ? cfg.tier : "standard");
  const preset = tier;
  const mode = VALID_MODES.includes(manifest.mode) ? manifest.mode : (VALID_MODES.includes(cfg.mode) ? cfg.mode : "local");
  const targetPkgVersion = readPackageVersion(skeRoot);

  const candidates = new Map();
  for (const [rel, meta] of Object.entries(manifest.files)) {
    candidates.set(toPosix(rel), {
      ownership: meta?.ownership ?? getFileOwnership(rel),
      prevHash: typeof meta?.sha256 === "string" ? meta.sha256 : null,
      templateRel: meta?.templateRel !== undefined ? meta.templateRel : null,
    });
  }
  // Ensure newly required managed files for the active preset are considered.
  for (const rel of getRequiredProjectFiles(preset)) {
    if (!candidates.has(rel)) {
      const defaultTpl = rel === ".handoff/DISCOVERY.md" ? "docs/project/discovery-template.md"
        : (rel === "ske.config.json" || rel === ".handoff/STATE.md") ? null
          : rel;
      candidates.set(rel, {
        ownership: getFileOwnership(rel),
        prevHash: null,
        templateRel: defaultTpl,
      });
    }
  }

  const toUpdate = [];
  const skippedOwned = [];
  const skippedLocalEdit = [];
  const skippedUnsafe = [];
  const unchanged = [];
  const nextFiles = { ...manifest.files };

  for (const [rel, info] of candidates.entries()) {
    if (!isPathSafeInRoot(root, rel)) {
      skippedUnsafe.push(rel);
      continue;
    }
    if (info.ownership === "operator-owned" || isOperatorOwned(rel, ownedPatterns)) {
      skippedOwned.push(rel);
      continue;
    }
    const tplRel = info.templateRel;
    if (!tplRel) continue;
    const tplFull = join(skeRoot, ...tplRel.split("/"));
    if (!existsSync(tplFull)) continue;
    const tplContent = readFileSync(tplFull);
    const tplHash = sha256Content(tplContent);

    const localFull = join(root, ...rel.split("/"));
    const localExists = existsSync(localFull);
    if (localExists) {
      const localHash = sha256Content(readFileSync(localFull));
      if (localHash === tplHash) {
        unchanged.push(rel);
        nextFiles[rel] = { sha256: tplHash, ownership: "ske-managed", templateRel: tplRel };
        continue;
      }
      if (info.prevHash && localHash !== info.prevHash && !force) {
        skippedLocalEdit.push(rel);
        continue;
      }
    }
    toUpdate.push({ rel, tplRel, tplContent, tplHash, isNew: !localExists });
  }

  log(`upgrade (manifest): v${manifest.skeVersion ?? "unknown"} -> v${targetPkgVersion} (mode=${mode}, preset=${preset})`);
  for (const f of skippedOwned) log(`  SKIP (operator-owned): ${f}`);
  for (const f of skippedLocalEdit) log(`  SKIP (local-edit-skipped, use --force to overwrite): ${f}`);
  for (const f of skippedUnsafe) log(`  SKIP (unsafe path): ${f}`);
  for (const item of toUpdate) {
    const verb = dryRun ? (item.isNew ? "WOULD ADD" : "WOULD UPDATE") : (item.isNew ? "ADD" : "UPDATE");
    log(`  ${verb}: ${item.rel}`);
  }
  if (toUpdate.length === 0 && skippedLocalEdit.length === 0) {
    log(`upgrade: up to date (${unchanged.length} managed file(s) unchanged).`);
  }

  if (!dryRun) {
    const prevManagedKeys = Object.keys(manifest.files).sort().join("|");
    for (const item of toUpdate) {
      writeFileAtomic(join(root, ...item.rel.split("/")), item.tplContent);
      nextFiles[item.rel] = { sha256: item.tplHash, ownership: "ske-managed", templateRel: item.tplRel };
    }
    const nextManifest = {
      ...manifest,
      version: 1,
      skeVersion: targetPkgVersion,
      mode,
      preset,
      updatedAt: new Date().toISOString(),
      files: nextFiles,
    };
    writeFileAtomic(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`);

    const nextManagedKeys = Object.keys(nextFiles).sort().join("|");
    if (mode === "local" && (prevManagedKeys !== nextManagedKeys || toUpdate.some((i) => i.isNew))) {
      const includeClaudeMd = "CLAUDE.md" in nextFiles || existsSync(join(root, "CLAUDE.md"));
      const excludeEntries = [...computeExcludeEntries(preset, { includeClaudeMd }), ...getInstalledExtensionExcludeEntries(root)];
      const excludeRes = writeManagedExclude(root, excludeEntries, { dryRun: false });
      if (!excludeRes.ok) {
        const msg = `upgrade: WARNING could not update .git/info/exclude: ${excludeRes.error}`;
        warnings.push(msg);
        errLog(msg);
      } else if (excludeRes.warning) {
        warnings.push(excludeRes.warning);
        log(`upgrade: WARNING ${excludeRes.warning}`);
      }
    }

    if (skippedLocalEdit.length > 0) {
      const msg = `upgrade: incomplete (${skippedLocalEdit.length} local-edit-skipped conflict(s)). Review or re-run with --apply --force.`;
      errors.push(msg);
      if (asJson) {
        emitJsonError("UPGRADE_LOCAL_CONFLICTS", msg, {
          strategy: "manifest",
          dryRun,
          readOnly: false,
          fromVersion: manifest.skeVersion ?? "unknown",
          toVersion: targetPkgVersion,
          mode,
          preset,
          toUpdate: toUpdate.map((i) => ({ path: i.rel, action: i.isNew ? "add" : "update" })),
          unchanged,
          skippedOwned,
          skippedLocalEdit,
          skippedUnsafe,
          warnings,
          errors,
        });
      } else {
        errLog(msg);
      }
      return 1;
    }
    log(`upgrade: done (updated=${toUpdate.length}, unchanged=${unchanged.length}, skipped-owned=${skippedOwned.length}). Run 'ske check' to verify.`);
  } else {
    log(`upgrade: dry run only${skippedLocalEdit.length ? ` (${skippedLocalEdit.length} local-edit-skipped conflict(s) detected)` : ""} (add --apply to write).`);
  }

  if (asJson) {
    emitJsonResult({
      ok: true,
      schemaVersion: 1,
      strategy: "manifest",
      dryRun,
      readOnly: dryRun,
      fromVersion: manifest.skeVersion ?? "unknown",
      toVersion: targetPkgVersion,
      mode,
      preset,
      toUpdate: toUpdate.map((i) => ({ path: i.rel, action: i.isNew ? "add" : "update" })),
      unchanged,
      skippedOwned,
      skippedLocalEdit,
      skippedUnsafe,
      warnings,
      errors,
    });
  }
  return 0;
}

export function runUpgrade(
  root,
  dryRun,
  {
    force = false,
    asJson = false,
    skeRoot = SKE_PACKAGE_ROOT,
    loadConfig,
    isOperatorOwned,
    isPathSafeInRoot,
    gitOut,
    getLocalDirtySet,
  } = {},
) {
  const manifestPath = join(root, ...MANIFEST_REL.split("/"));
  if (existsSync(manifestPath)) {
    return runManifestUpgrade(root, manifestPath, dryRun, {
      force,
      asJson,
      skeRoot,
      loadConfig,
      isOperatorOwned,
      isPathSafeInRoot,
    });
  }

  const log = asJson ? () => {} : console.log;
  const errLog = asJson ? () => {} : console.error;
  const warnings = [];
  const errors = [];

  const cfg = loadConfig(root);
  const ref = cfg.upgrade.sourceRef || "upstream/main";
  const owned = cfg.upgrade.operatorOwned || [];
  const source = gitOut(["rev-parse", "--verify", ref], root);
  if (source == null) {
    const msg = `upgrade: no ${MANIFEST_REL} found and git ref '${ref}' is unavailable.`;
    if (asJson) {
      emitJsonError("UPGRADE_SOURCE_UNAVAILABLE", msg, {
        strategy: "git",
        dryRun,
        readOnly: dryRun,
        sourceRef: ref,
        hint: "Run 'ske init --force' to create a managed manifest, or fetch upstream first (git fetch upstream).",
      });
    } else {
      errLog(msg);
      errLog("Fix: for initialized projects run 'ske init --force' to create a managed manifest, or fetch upstream first (git fetch upstream).");
    }
    return 2;
  }
  const sourceSha = source.trim();
  const changed = gitOut(["diff", "--name-only", "-z", "HEAD", sourceSha], root);
  if (changed == null) {
    const msg = "upgrade: git diff failed (is this a git repo?)";
    if (asJson) emitJsonError("UPGRADE_GIT_DIFF_FAILED", msg, { strategy: "git", dryRun, sourceRef: ref });
    else errLog(msg);
    return 2;
  }
  const files = changed.split("\0").filter(Boolean).map(toPosix);
  const dirty = getLocalDirtySet(root);
  const toUpdate = [];
  const skippedOwned = [];
  const skippedDirty = [];
  const skippedUnsafe = [];
  for (const f of files) {
    if (!isPathSafeInRoot(root, f)) {
      skippedUnsafe.push(f);
    } else if (isOperatorOwned(f, owned)) {
      skippedOwned.push(f);
    } else if (dirty.has(f) && !force) {
      skippedDirty.push(f);
    } else {
      toUpdate.push(f);
    }
  }
  log(`upgrade: ${ref} (${sourceSha.slice(0, 8)}): ${files.length} changed file(s)`);
  for (const f of skippedOwned) log(`  SKIP (operator-owned): ${f}`);
  for (const f of skippedDirty) log(`  CONFLICT (local-modified, use --force to overwrite): ${f}`);
  for (const f of skippedUnsafe) log(`  SKIP (unsafe path): ${f}`);
  for (const f of toUpdate) log(`  ${dryRun ? "WOULD UPDATE" : "UPDATE"}: ${f}`);
  let missingInSource = 0;
  if (!dryRun) {
    for (const f of toUpdate) {
      const blob = spawnSync("git", ["show", `${sourceSha}:${f}`], { cwd: root });
      if (blob.status !== 0) {
        missingInSource += 1;
        log(`  SKIP (not present in ${sourceSha.slice(0, 8)}): ${f}`);
        continue;
      }
      writeFileAtomic(join(root, ...f.split("/")), blob.stdout);
    }
    if (skippedDirty.length > 0) {
      const msg = `upgrade: incomplete (${skippedDirty.length} local-modified conflict(s) skipped). Review or re-run with --force.`;
      errors.push(msg);
      if (asJson) {
        emitJsonError("UPGRADE_LOCAL_CONFLICTS", msg, {
          strategy: "git",
          dryRun,
          readOnly: false,
          sourceRef: ref,
          sourceCommit: sourceSha,
          toUpdate,
          skippedOwned,
          skippedLocalEdit: skippedDirty,
          skippedUnsafe,
          missingInSource,
          warnings,
          errors,
        });
      } else {
        errLog(msg);
      }
      return 1;
    }
    log(`upgrade: done${missingInSource ? ` (${missingInSource} deleted upstream, left untouched)` : ""}. Review the diff, then run node scripts/ske.mjs check.`);
  } else {
    log(`upgrade: dry run only${skippedDirty.length ? ` (${skippedDirty.length} local-modified conflict(s) detected)` : ""} (add --apply to write).`);
  }
  if (asJson) {
    emitJsonResult({
      ok: true,
      schemaVersion: 1,
      strategy: "git",
      dryRun,
      readOnly: dryRun,
      sourceRef: ref,
      sourceCommit: sourceSha,
      toUpdate,
      skippedOwned,
      skippedLocalEdit: skippedDirty,
      skippedUnsafe,
      missingInSource,
      warnings,
      errors,
    });
  }
  return 0;
}
