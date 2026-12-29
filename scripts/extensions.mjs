// Curated opt-in skill-pack catalog & lifecycle engine (zero dependencies, ESM).
// Offline-only: never performs network fetches or executes external install commands.

import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { validateAdapterManifest } from "./adapters/manifest.mjs";
import { writeManagedExclude } from "./exclude.mjs";
import { checkSafePathInRoot, SKE_PACKAGE_ROOT, toPosix } from "./fs-safe.mjs";
import {
  computeExcludeEntries,
  MANIFEST_REL,
  sha256Content,
  VALID_MODES,
  VALID_PRESETS,
  VALID_PROFILES,
  writeFileAtomic,
} from "./init.mjs";

export const SKILL_PACKS_CATALOG_REL = "docs/registry/skill-packs.json";
export const SKILL_PACK_MANIFESTS_DIR_REL = "scripts/adapters/manifests/packs";
export const EXTENSIONS_STATE_REL = ".ske/state/extensions.json";

export const VALID_PACK_CATEGORIES = Object.freeze([
  "quality",
  "engineering",
  "security",
  "product",
  "ecosystem",
]);
export const VALID_INSTALL_MODES = Object.freeze(["local-skill", "external-guide"]);
export const VALID_VERIFICATION_STATUSES = Object.freeze([
  "first-party-curated",
  "external-reference",
  "external-unverified",
]);

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function isValidPackId(id) {
  return typeof id === "string" && PACK_ID_RE.test(id);
}

function readJsonFile(path) {
  try {
    return { ok: true, data: JSON.parse(readFileSync(path, "utf8")), error: null };
  } catch (err) {
    return { ok: false, data: null, error: err.message };
  }
}

function readProjectConfig(root) {
  const cfgPath = join(resolve(root), "ske.config.json");
  if (!existsSync(cfgPath)) return { exists: false, mode: null, profile: null, preset: null };
  const parsed = readJsonFile(cfgPath);
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object") {
    return { exists: true, mode: null, profile: null, preset: null };
  }
  const c = parsed.data;
  return {
    exists: true,
    mode: VALID_MODES.includes(c.mode) ? c.mode : null,
    profile: VALID_PROFILES.includes(c.profile) ? c.profile : null,
    preset: VALID_PRESETS.includes(c.preset) ? c.preset : null,
  };
}

function readManagedManifest(root) {
  const manifestPath = join(resolve(root), ...MANIFEST_REL.split("/"));
  if (!existsSync(manifestPath)) return { exists: false, path: manifestPath, data: null };
  const parsed = readJsonFile(manifestPath);
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object" || typeof parsed.data.files !== "object" || parsed.data.files === null) {
    return { exists: true, path: manifestPath, data: null, error: parsed.error || "Invalid managed manifest format" };
  }
  return { exists: true, path: manifestPath, data: parsed.data, error: null };
}

export function loadSkillPackCatalog(skeRoot = SKE_PACKAGE_ROOT) {
  const catalogPath = join(resolve(skeRoot), ...SKILL_PACKS_CATALOG_REL.split("/"));
  if (!existsSync(catalogPath)) {
    return { ok: false, catalog: null, packs: [], errors: [`Missing skill-pack catalog: ${SKILL_PACKS_CATALOG_REL}`] };
  }
  const parsed = readJsonFile(catalogPath);
  if (!parsed.ok) {
    return { ok: false, catalog: null, packs: [], errors: [`Invalid JSON in ${SKILL_PACKS_CATALOG_REL}: ${parsed.error}`] };
  }
  const data = parsed.data;
  if (!data || typeof data !== "object" || !Array.isArray(data.packs)) {
    return { ok: false, catalog: null, packs: [], errors: [`${SKILL_PACKS_CATALOG_REL} must be a JSON object with a 'packs' array`] };
  }
  return { ok: true, catalog: data, packs: data.packs, errors: [] };
}

export function loadSkillPackManifests(skeRoot = SKE_PACKAGE_ROOT) {
  const root = resolve(skeRoot);
  const dir = join(root, ...SKILL_PACK_MANIFESTS_DIR_REL.split("/"));
  if (!existsSync(dir)) {
    return { ok: false, manifests: [], errors: [`Missing skill-pack manifests directory: ${SKILL_PACK_MANIFESTS_DIR_REL}`] };
  }
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => e.name)
    .sort();

  const manifests = [];
  const errors = [];
  const seenIds = new Set();

  for (const name of entries) {
    const rel = `${SKILL_PACK_MANIFESTS_DIR_REL}/${name}`;
    const parsed = readJsonFile(join(dir, name));
    if (!parsed.ok) {
      errors.push(`Invalid JSON in ${rel}: ${parsed.error}`);
      continue;
    }
    const validationErrors = validateAdapterManifest(parsed.data, root, rel);
    if (validationErrors.length > 0) {
      errors.push(...validationErrors);
      continue;
    }
    if (parsed.data.kind !== "skill-pack") {
      errors.push(`${rel} must have kind="skill-pack" (got ${JSON.stringify(parsed.data.kind)})`);
      continue;
    }
    if (seenIds.has(parsed.data.id)) {
      errors.push(`Duplicate skill-pack manifest id '${parsed.data.id}' in ${rel}`);
      continue;
    }
    seenIds.add(parsed.data.id);
    manifests.push({ rel, manifest: parsed.data });
  }

  return { ok: errors.length === 0, manifests, errors };
}

export function validateSkillPackCatalog(skeRoot = SKE_PACKAGE_ROOT) {
  const root = resolve(skeRoot);
  const errors = [];
  const catalogRes = loadSkillPackCatalog(root);
  if (!catalogRes.ok) return { ok: false, count: 0, errors: catalogRes.errors };

  const manifestRes = loadSkillPackManifests(root);
  errors.push(...manifestRes.errors);
  const manifestById = new Map(manifestRes.manifests.map((m) => [m.manifest.id, m]));

  const seenIds = new Set();
  for (const [idx, pack] of catalogRes.packs.entries()) {
    const label = `${SKILL_PACKS_CATALOG_REL}.packs[${idx}]`;
    if (!pack || typeof pack !== "object") {
      errors.push(`${label} must be an object`);
      continue;
    }
    if (!isValidPackId(pack.id)) {
      errors.push(`${label}.id must be kebab-case matching ${PACK_ID_RE} (got ${JSON.stringify(pack.id)})`);
      continue;
    }
    if (seenIds.has(pack.id)) {
      errors.push(`${label}.id '${pack.id}' is duplicated`);
      continue;
    }
    seenIds.add(pack.id);

    if (pack.kind !== "skill-pack") errors.push(`${label}.kind must be 'skill-pack'`);
    if (typeof pack.version !== "string" || !pack.version.trim()) errors.push(`${label}.version must be a non-empty string`);
    if (!VALID_PACK_CATEGORIES.includes(pack.category)) {
      errors.push(`${label}.category must be one of [${VALID_PACK_CATEGORIES.join(", ")}]`);
    }
    if (typeof pack.summary !== "string" || !pack.summary.trim()) errors.push(`${label}.summary must be a non-empty string`);
    if (!VALID_INSTALL_MODES.includes(pack.installMode)) {
      errors.push(`${label}.installMode must be one of [${VALID_INSTALL_MODES.join(", ")}]`);
    }
    if (!Array.isArray(pack.recommendedProfiles) || pack.recommendedProfiles.some((p) => !VALID_PROFILES.includes(p))) {
      errors.push(`${label}.recommendedProfiles must be an array of [${VALID_PROFILES.join(", ")}]`);
    }
    if (pack.conflictsWith !== undefined && (!Array.isArray(pack.conflictsWith) || pack.conflictsWith.some((c) => !isValidPackId(c)))) {
      errors.push(`${label}.conflictsWith must be an array of valid pack IDs`);
    }
    if (!VALID_VERIFICATION_STATUSES.includes(pack.verificationStatus)) {
      errors.push(`${label}.verificationStatus must be one of [${VALID_VERIFICATION_STATUSES.join(", ")}]`);
    }
    if (pack.verificationStatus === "external-reference") {
      if (typeof pack.sourceUrl !== "string" || !/^https?:\/\/\S+/.test(pack.sourceUrl)) {
        errors.push(`${label}.sourceUrl must be an http(s) URL when verificationStatus is 'external-reference'`);
      }
    } else if (pack.sourceUrl !== null) {
      errors.push(`${label}.sourceUrl must be null when verificationStatus is '${pack.verificationStatus}'`);
    }

    const mEntry = manifestById.get(pack.id);
    if (!mEntry) {
      errors.push(`${label} ('${pack.id}') has no matching manifest in ${SKILL_PACK_MANIFESTS_DIR_REL}`);
    } else {
      if (pack.manifestRef !== mEntry.rel) {
        errors.push(`${label}.manifestRef expected '${mEntry.rel}' (got ${JSON.stringify(pack.manifestRef)})`);
      }
      const target = mEntry.manifest.targetFiles?.[0];
      if (!target) {
        errors.push(`${mEntry.rel} must declare at least one targetFile`);
      } else {
        if (pack.templateRef !== target.templateRef) {
          errors.push(`${label}.templateRef ('${pack.templateRef}') mismatches ${mEntry.rel} ('${target.templateRef}')`);
        }
        if (pack.targetPath !== target.path) {
          errors.push(`${label}.targetPath ('${pack.targetPath}') mismatches ${mEntry.rel} ('${target.path}')`);
        }
      }
    }

    const tplCheck = checkSafePathInRoot(root, pack.templateRef, { mustExist: true });
    if (!tplCheck.ok) {
      errors.push(`${label}.templateRef invalid: ${tplCheck.error}`);
    } else {
      const lines = readFileSync(tplCheck.fullPath, "utf8").trimEnd().split(/\r?\n/).length;
      const maxLines = mEntry?.manifest.targetFiles?.[0]?.maxLines ?? 60;
      if (lines > maxLines) {
        errors.push(`${label}.templateRef exceeds maxLines (${lines} > ${maxLines})`);
      }
    }
  }

  for (const m of manifestRes.manifests) {
    if (!seenIds.has(m.manifest.id)) {
      errors.push(`Orphan skill-pack manifest ${m.rel} (id '${m.manifest.id}' is not listed in ${SKILL_PACKS_CATALOG_REL})`);
    }
  }

  return { ok: errors.length === 0, count: catalogRes.packs.length, errors };
}

export function readExtensionsState(root) {
  const statePath = join(resolve(root), ...EXTENSIONS_STATE_REL.split("/"));
  if (!existsSync(statePath)) {
    return { ok: true, exists: false, path: statePath, state: { version: 1, installed: {} }, error: null };
  }
  const parsed = readJsonFile(statePath);
  if (!parsed.ok) {
    return { ok: false, exists: true, path: statePath, state: null, error: `Invalid JSON in ${EXTENSIONS_STATE_REL}: ${parsed.error}` };
  }
  const data = parsed.data;
  if (!data || typeof data !== "object" || data.version !== 1 || !data.installed || typeof data.installed !== "object" || Array.isArray(data.installed)) {
    return { ok: false, exists: true, path: statePath, state: null, error: `Corrupt ${EXTENSIONS_STATE_REL}: expected { version: 1, installed: { ... } }` };
  }
  return { ok: true, exists: true, path: statePath, state: data, error: null };
}

export function validateExtensionsState(root) {
  const stateRes = readExtensionsState(root);
  if (!stateRes.ok) return { ok: false, exists: stateRes.exists, count: 0, errors: [stateRes.error] };
  if (!stateRes.exists) return { ok: true, exists: false, count: 0, errors: [] };

  const errors = [];
  const entries = Object.entries(stateRes.state.installed);
  for (const [id, rec] of entries) {
    if (!isValidPackId(id)) errors.push(`${EXTENSIONS_STATE_REL}: invalid pack id '${id}'`);
    if (!rec || typeof rec !== "object") {
      errors.push(`${EXTENSIONS_STATE_REL}: entry '${id}' must be an object`);
      continue;
    }
    if (rec.id !== id) errors.push(`${EXTENSIONS_STATE_REL}: entry '${id}' id mismatch (${JSON.stringify(rec.id)})`);
    if (rec.kind !== "skill-pack") errors.push(`${EXTENSIONS_STATE_REL}: entry '${id}' kind must be 'skill-pack'`);
    if (!Array.isArray(rec.files) || rec.files.length === 0) {
      errors.push(`${EXTENSIONS_STATE_REL}: entry '${id}' must include a non-empty files[] array`);
      continue;
    }
    for (const f of rec.files) {
      if (!f || typeof f.path !== "string" || typeof f.sha256 !== "string") {
        errors.push(`${EXTENSIONS_STATE_REL}: entry '${id}' has invalid file record`);
        continue;
      }
      const safe = checkSafePathInRoot(root, f.path);
      if (!safe.ok) errors.push(`${EXTENSIONS_STATE_REL}: entry '${id}' has unsafe path '${f.path}': ${safe.error}`);
    }
  }
  return { ok: errors.length === 0, exists: true, count: entries.length, errors };
}

export function getInstalledExtensionExcludeEntries(root) {
  const stateRes = readExtensionsState(root);
  if (!stateRes.ok || !stateRes.exists) return [];
  const out = [];
  for (const rec of Object.values(stateRes.state.installed)) {
    if (!Array.isArray(rec?.files)) continue;
    for (const f of rec.files) {
      if (typeof f?.path === "string" && f.path.trim()) {
        out.push(toPosix(f.path.trim()));
      }
    }
  }
  return Array.from(new Set(out)).sort();
}

function syncLocalModeExcludes(root, { dryRun = false } = {}) {
  const cfg = readProjectConfig(root);
  if (cfg.mode !== "local") return { applied: false, warning: null, error: null };
  const selector = cfg.profile ?? cfg.preset ?? "standard";
  const includeClaudeMd = existsSync(join(resolve(root), "CLAUDE.md"));
  const baseEntries = computeExcludeEntries(selector, { includeClaudeMd });
  const extEntries = getInstalledExtensionExcludeEntries(root);
  const res = writeManagedExclude(root, [...baseEntries, ...extEntries], { dryRun });
  if (!res.ok) return { applied: false, warning: null, error: res.error };
  return { applied: true, warning: res.warning ?? null, error: null };
}

function cleanupEmptyParents(root, filePath, stopAtDir) {
  const resolvedRoot = resolve(root);
  const stop = resolve(stopAtDir);
  let cur = dirname(resolve(filePath));
  while (cur !== stop && cur !== resolvedRoot && cur.startsWith(resolvedRoot + sep)) {
    if (!existsSync(cur)) break;
    try {
      if (readdirSync(cur).length === 0) {
        rmdirSync(cur);
        cur = dirname(cur);
      } else {
        break;
      }
    } catch {
      break;
    }
  }
}

export function listSkillPacks(root, { category = null, installedOnly = false, skeRoot = SKE_PACKAGE_ROOT } = {}) {
  if (category && !VALID_PACK_CATEGORIES.includes(category)) {
    return {
      ok: false,
      exitCode: 2,
      error: `Invalid --category '${category}'. Valid categories: ${VALID_PACK_CATEGORIES.join(", ")}.`,
    };
  }
  const catalogRes = loadSkillPackCatalog(skeRoot);
  if (!catalogRes.ok) {
    return { ok: false, exitCode: 1, error: catalogRes.errors.join("; ") };
  }
  const stateRes = readExtensionsState(root);
  if (!stateRes.ok) {
    return { ok: false, exitCode: 1, error: stateRes.error };
  }
  const installedMap = stateRes.state.installed;
  const packs = catalogRes.packs
    .map((p) => {
      const rec = installedMap[p.id];
      return {
        id: p.id,
        version: p.version,
        category: p.category,
        summary: p.summary,
        installMode: p.installMode,
        recommendedProfiles: p.recommendedProfiles ?? [],
        conflictsWith: p.conflictsWith ?? [],
        verificationStatus: p.verificationStatus,
        sourceUrl: p.sourceUrl ?? null,
        targetPath: p.targetPath,
        installed: Boolean(rec),
        installedVersion: rec?.version ?? null,
      };
    })
    .filter((p) => (category ? p.category === category : true))
    .filter((p) => (installedOnly ? p.installed : true));

  return { ok: true, exitCode: 0, root: resolve(root), total: packs.length, packs };
}

function findPackConflicts(pack, installedMap, catalogById) {
  const conflicts = new Set();
  for (const id of pack.conflictsWith ?? []) {
    if (installedMap[id]) conflicts.add(id);
  }
  for (const installedId of Object.keys(installedMap)) {
    if (installedId === pack.id) continue;
    const other = catalogById.get(installedId);
    if (other?.conflictsWith?.includes(pack.id)) conflicts.add(installedId);
  }
  return Array.from(conflicts).sort();
}

function checkPackLocalEdits(root, rec) {
  const edited = [];
  for (const f of rec.files ?? []) {
    const safe = checkSafePathInRoot(root, f.path);
    if (!safe.ok) return { ok: false, error: safe.error, edited: [] };
    if (existsSync(safe.fullPath)) {
      const currentHash = sha256Content(readFileSync(safe.fullPath));
      if (currentHash !== f.sha256) edited.push(f.path);
    }
  }
  return { ok: true, error: null, edited };
}

function removeInstalledPackInternal(root, packId, { dryRun = false, force = false } = {}) {
  const stateRes = readExtensionsState(root);
  if (!stateRes.ok) return { ok: false, exitCode: 1, error: stateRes.error };
  const rec = stateRes.state.installed[packId];
  if (!rec) {
    return { ok: false, exitCode: 2, error: `Skill pack '${packId}' is not installed.` };
  }

  const editCheck = checkPackLocalEdits(root, rec);
  if (!editCheck.ok) return { ok: false, exitCode: 1, error: editCheck.error };
  if (editCheck.edited.length > 0 && !force) {
    return {
      ok: false,
      exitCode: 1,
      error: `Refusing to remove '${packId}': locally modified file(s): ${editCheck.edited.join(", ")}. Re-run with --force to override.`,
      localEdits: editCheck.edited,
    };
  }

  const removedFiles = [];
  for (const f of rec.files ?? []) {
    const safe = checkSafePathInRoot(root, f.path);
    if (!safe.ok) return { ok: false, exitCode: 1, error: safe.error };
    if (!dryRun && existsSync(safe.fullPath) && statSync(safe.fullPath).isFile()) {
      rmSync(safe.fullPath);
      cleanupEmptyParents(root, safe.fullPath, resolve(root));
    }
    removedFiles.push(f.path);
  }

  const nextInstalled = { ...stateRes.state.installed };
  delete nextInstalled[packId];
  const nextState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    installed: nextInstalled,
  };

  if (!dryRun) {
    writeFileAtomic(stateRes.path, `${JSON.stringify(nextState, null, 2)}\n`);
    const mm = readManagedManifest(root);
    if (mm.exists && mm.data) {
      const nextFiles = { ...mm.data.files };
      for (const rel of removedFiles) {
        if (nextFiles[rel]?.packId === packId || nextFiles[rel]?.managedBy === "ske-extension") {
          delete nextFiles[rel];
        }
      }
      writeFileAtomic(
        mm.path,
        `${JSON.stringify({ ...mm.data, updatedAt: new Date().toISOString(), files: nextFiles }, null, 2)}\n`,
      );
    }
  }

  return { ok: true, exitCode: 0, id: packId, removedFiles, dryRun };
}

export function addSkillPack(
  root,
  packId,
  { dryRun = false, replace = false, force = false, skeRoot = SKE_PACKAGE_ROOT } = {},
) {
  const resolvedRoot = resolve(root);
  if (!isValidPackId(packId)) {
    return {
      ok: false,
      exitCode: 2,
      error: `Invalid pack id '${packId}'. Pack IDs must be lowercase kebab-case (no path traversal or slashes).`,
    };
  }
  const catalogRes = loadSkillPackCatalog(skeRoot);
  if (!catalogRes.ok) return { ok: false, exitCode: 1, error: catalogRes.errors.join("; ") };

  const catalogById = new Map(catalogRes.packs.map((p) => [p.id, p]));
  const pack = catalogById.get(packId);
  if (!pack) {
    const known = catalogRes.packs.map((p) => p.id).join(", ");
    return {
      ok: false,
      exitCode: 2,
      error: `Unknown skill pack '${packId}'. Available packs: ${known}.`,
    };
  }

  const tplCheck = checkSafePathInRoot(skeRoot, pack.templateRef, { mustExist: true });
  if (!tplCheck.ok) return { ok: false, exitCode: 1, error: `Pack template invalid: ${tplCheck.error}` };
  const tplContent = readFileSync(tplCheck.fullPath, "utf8");
  const tplHash = sha256Content(tplContent);

  const destCheck = checkSafePathInRoot(resolvedRoot, pack.targetPath);
  if (!destCheck.ok) return { ok: false, exitCode: 1, error: `Unsafe destination path: ${destCheck.error}` };

  const stateRes = readExtensionsState(resolvedRoot);
  if (!stateRes.ok) return { ok: false, exitCode: 1, error: stateRes.error };

  const conflicts = findPackConflicts(pack, stateRes.state.installed, catalogById);
  if (conflicts.length > 0 && !replace) {
    return {
      ok: false,
      exitCode: 1,
      conflicts,
      error: `Pack '${packId}' conflicts with installed pack(s): ${conflicts.join(", ")}. Re-run with --replace to swap safely.`,
    };
  }

  // Check if destination already exists and was manually modified.
  if (existsSync(destCheck.fullPath)) {
    const existingHash = sha256Content(readFileSync(destCheck.fullPath));
    const prevRec = stateRes.state.installed[packId];
    const prevEntry = prevRec?.files?.find((f) => f.path === pack.targetPath);
    const matchesKnown = existingHash === tplHash || (prevEntry && existingHash === prevEntry.sha256);
    if (!matchesKnown && !force) {
      return {
        ok: false,
        exitCode: 1,
        error: `Refusing to overwrite locally modified file '${pack.targetPath}'. Re-run with --force to overwrite.`,
      };
    }
  }

  const replaced = [];
  if (conflicts.length > 0 && replace) {
    for (const cid of conflicts) {
      const remRes = removeInstalledPackInternal(resolvedRoot, cid, { dryRun, force });
      if (!remRes.ok) return remRes;
      replaced.push(cid);
    }
  }

  const warnings = [];
  if (!dryRun) {
    writeFileAtomic(destCheck.fullPath, tplContent);
    const latestStateRes = readExtensionsState(resolvedRoot);
    const nextInstalled = { ...(latestStateRes.state?.installed ?? {}) };
    nextInstalled[pack.id] = {
      id: pack.id,
      version: pack.version,
      kind: pack.kind,
      category: pack.category,
      installMode: pack.installMode,
      verificationStatus: pack.verificationStatus,
      sourceUrl: pack.sourceUrl ?? null,
      installedAt: new Date().toISOString(),
      files: [{ path: pack.targetPath, sha256: tplHash }],
    };
    writeFileAtomic(
      latestStateRes.path,
      `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), installed: nextInstalled }, null, 2)}\n`,
    );

    const mm = readManagedManifest(resolvedRoot);
    if (mm.exists && mm.data) {
      const nextFiles = {
        ...mm.data.files,
        [pack.targetPath]: {
          sha256: tplHash,
          ownership: "operator-owned",
          templateRel: null,
          managedBy: "ske-extension",
          packId: pack.id,
        },
      };
      writeFileAtomic(
        mm.path,
        `${JSON.stringify({ ...mm.data, updatedAt: new Date().toISOString(), files: nextFiles }, null, 2)}\n`,
      );
    }

    const excl = syncLocalModeExcludes(resolvedRoot, { dryRun: false });
    if (excl.error) warnings.push(`Could not update .git/info/exclude: ${excl.error}`);
    else if (excl.warning) warnings.push(excl.warning);
  }

  return {
    ok: true,
    exitCode: 0,
    dryRun,
    id: pack.id,
    version: pack.version,
    installMode: pack.installMode,
    verificationStatus: pack.verificationStatus,
    sourceUrl: pack.sourceUrl ?? null,
    targetPath: pack.targetPath,
    replaced,
    warnings,
    offlineOnly: true,
  };
}

export function removeSkillPack(root, packId, { dryRun = false, force = false } = {}) {
  const resolvedRoot = resolve(root);
  if (!isValidPackId(packId)) {
    return {
      ok: false,
      exitCode: 2,
      error: `Invalid pack id '${packId}'. Pack IDs must be lowercase kebab-case (no path traversal or slashes).`,
    };
  }
  const remRes = removeInstalledPackInternal(resolvedRoot, packId, { dryRun, force });
  if (!remRes.ok) return remRes;

  const warnings = [];
  if (!dryRun) {
    const excl = syncLocalModeExcludes(resolvedRoot, { dryRun: false });
    if (excl.error) warnings.push(`Could not update .git/info/exclude: ${excl.error}`);
    else if (excl.warning) warnings.push(excl.warning);
  }
  return { ...remRes, warnings };
}

export function formatSkillPacksList(result) {
  if (!result.ok) return `list ERROR: ${result.error}`;
  if (result.packs.length === 0) return "No matching skill packs found.";
  const lines = [
    "ID | Category | Mode | Provenance | Profiles | Installed",
    "--- | --- | --- | --- | --- | ---",
  ];
  for (const p of result.packs) {
    lines.push(
      `${p.id} | ${p.category} | ${p.installMode} | ${p.verificationStatus} | ${p.recommendedProfiles.join(",")} | ${p.installed ? `yes (${p.installedVersion ?? p.version})` : "no"}`,
    );
  }
  lines.push(`\nTotal: ${result.packs.length} pack(s)`);
  return lines.join("\n");
}

export function formatAddReport(result) {
  if (!result.ok) return `add ERROR: ${result.error}`;
  const verb = result.dryRun ? "WOULD ADD" : "ADDED";
  const lines = [
    `${verb}: ${result.id}@${result.version} (${result.installMode}, ${result.verificationStatus})`,
    `  target: ${result.targetPath}`,
  ];
  if (result.sourceUrl) lines.push(`  sourceUrl: ${result.sourceUrl}`);
  if (result.replaced?.length) lines.push(`  replaced: ${result.replaced.join(", ")}`);
  if (result.installMode === "external-guide") {
    lines.push("  note: offline guide only (no network fetch or external script executed).");
  }
  for (const w of result.warnings ?? []) lines.push(`  WARNING: ${w}`);
  return lines.join("\n");
}

export function formatRemoveReport(result) {
  if (!result.ok) return `remove ERROR: ${result.error}`;
  const verb = result.dryRun ? "WOULD REMOVE" : "REMOVED";
  const lines = [`${verb}: ${result.id}`];
  for (const f of result.removedFiles ?? []) lines.push(`  file: ${f}`);
  for (const w of result.warnings ?? []) lines.push(`  WARNING: ${w}`);
  return lines.join("\n");
}
