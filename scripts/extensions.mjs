// Curated opt-in skill-pack catalog & lifecycle engine (zero dependencies, ESM).
// Offline-only: never performs network fetches or executes external install commands.

import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { validateAdapterManifest } from "./adapters/manifest.mjs";
import { writeManagedExclude } from "./exclude.mjs";
import {
  CONDITION_CODES,
  EXTENSION_ID_RE,
  formatResolverBlocker,
  normalizeToExtensionManifest,
  resolveExtensionPlan,
  validateExtensionManifest,
  validateExtensionSourceMetadata,
} from "./extension-resolver.mjs";
import { checkSafePathInRoot, SKE_PACKAGE_ROOT, toPosix } from "./fs-safe.mjs";
import {
  computeExcludeEntries,
  MANIFEST_REL,
  sha256Content,
  VALID_MODES,
  VALID_PRESETS,
  VALID_PROFILES,
  writeFileAtomic,
} from "./io-utils.mjs";

export const SKILL_PACKS_CATALOG_REL = "docs/registry/skill-packs.json";
export const SKILL_PACK_MANIFESTS_DIR_REL = "scripts/adapters/manifests/packs";
export const PROJECT_PROFILES_CATALOG_REL = "docs/registry/project-profiles.json";
export const PROJECT_PROFILE_MANIFESTS_DIR_REL = "scripts/adapters/manifests/profiles";
export const EXTENSION_MANIFESTS_DIR_REL = "scripts/adapters/manifests/extensions";
export const EXTENSIONS_STATE_REL = ".ske/state/extensions.json";
export const EXTENSIONS_LOCK_REL = ".ske/state/extensions.lock";

export const VALID_EXTENSION_KINDS = Object.freeze(["skill-pack", "project-profile", "all"]);
export const VALID_PACK_CATEGORIES = Object.freeze([
  "quality",
  "engineering",
  "security",
  "product",
  "ecosystem",
]);
export const VALID_PROFILE_CATEGORIES = Object.freeze([
  "deploy",
  "domain",
  "auth",
]);
export const VALID_ALL_CATEGORIES = Object.freeze([
  ...VALID_PACK_CATEGORIES,
  ...VALID_PROFILE_CATEGORIES,
]);
export const VALID_INSTALL_MODES = Object.freeze(["local-skill", "external-guide"]);
export const VALID_VERIFICATION_STATUSES = Object.freeze([
  "first-party-curated",
  "external-reference",
  "external-unverified",
]);

export function isValidPackId(id) {
  return typeof id === "string" && EXTENSION_ID_RE.test(id);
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
      errors.push(`${label}.id must be kebab-case matching ${EXTENSION_ID_RE} (got ${JSON.stringify(pack.id)})`);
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
    if (pack.verificationStatus === "external-reference" && (typeof pack.sourceUrl !== "string" || !pack.sourceUrl.trim())) {
      errors.push(`${label}.sourceUrl must be an https:// URL when verificationStatus is 'external-reference'`);
    }
    errors.push(...validateExtensionSourceMetadata(pack, label));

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

export function loadProjectProfileCatalog(skeRoot = SKE_PACKAGE_ROOT) {
  const catalogPath = join(resolve(skeRoot), ...PROJECT_PROFILES_CATALOG_REL.split("/"));
  if (!existsSync(catalogPath)) {
    return { ok: false, catalog: null, profiles: [], errors: [`Missing project-profile catalog: ${PROJECT_PROFILES_CATALOG_REL}`] };
  }
  const parsed = readJsonFile(catalogPath);
  if (!parsed.ok) {
    return { ok: false, catalog: null, profiles: [], errors: [`Invalid JSON in ${PROJECT_PROFILES_CATALOG_REL}: ${parsed.error}`] };
  }
  const data = parsed.data;
  if (!data || typeof data !== "object" || !Array.isArray(data.profiles)) {
    return { ok: false, catalog: null, profiles: [], errors: [`${PROJECT_PROFILES_CATALOG_REL} must be a JSON object with a 'profiles' array`] };
  }
  return { ok: true, catalog: data, profiles: data.profiles, errors: [] };
}

export function loadProjectProfileManifests(skeRoot = SKE_PACKAGE_ROOT) {
  const root = resolve(skeRoot);
  const dir = join(root, ...PROJECT_PROFILE_MANIFESTS_DIR_REL.split("/"));
  if (!existsSync(dir)) {
    return { ok: false, manifests: [], errors: [`Missing project-profile manifests directory: ${PROJECT_PROFILE_MANIFESTS_DIR_REL}`] };
  }
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => e.name)
    .sort();

  const manifests = [];
  const errors = [];
  const seenIds = new Set();

  for (const name of entries) {
    const rel = `${PROJECT_PROFILE_MANIFESTS_DIR_REL}/${name}`;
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
    if (parsed.data.kind !== "project-profile") {
      errors.push(`${rel} must have kind="project-profile" (got ${JSON.stringify(parsed.data.kind)})`);
      continue;
    }
    if (seenIds.has(parsed.data.id)) {
      errors.push(`Duplicate project-profile manifest id '${parsed.data.id}' in ${rel}`);
      continue;
    }
    seenIds.add(parsed.data.id);
    manifests.push({ rel, manifest: parsed.data });
  }

  return { ok: errors.length === 0, manifests, errors };
}

export function validateProjectProfileCatalog(skeRoot = SKE_PACKAGE_ROOT) {
  const root = resolve(skeRoot);
  const errors = [];
  const catalogRes = loadProjectProfileCatalog(root);
  if (!catalogRes.ok) return { ok: false, count: 0, errors: catalogRes.errors };

  const manifestRes = loadProjectProfileManifests(root);
  errors.push(...manifestRes.errors);
  const manifestById = new Map(manifestRes.manifests.map((m) => [m.manifest.id, m]));

  const seenIds = new Set();
  for (const [idx, profile] of catalogRes.profiles.entries()) {
    const label = `${PROJECT_PROFILES_CATALOG_REL}.profiles[${idx}]`;
    if (!profile || typeof profile !== "object") {
      errors.push(`${label} must be an object`);
      continue;
    }
    if (!isValidPackId(profile.id)) {
      errors.push(`${label}.id must be kebab-case matching ${EXTENSION_ID_RE} (got ${JSON.stringify(profile.id)})`);
      continue;
    }
    if (seenIds.has(profile.id)) {
      errors.push(`${label}.id '${profile.id}' is duplicated`);
      continue;
    }
    seenIds.add(profile.id);

    if (profile.kind !== "project-profile") errors.push(`${label}.kind must be 'project-profile'`);
    if (typeof profile.version !== "string" || !profile.version.trim()) errors.push(`${label}.version must be a non-empty string`);
    if (!VALID_PROFILE_CATEGORIES.includes(profile.category)) {
      errors.push(`${label}.category must be one of [${VALID_PROFILE_CATEGORIES.join(", ")}]`);
    }
    if (typeof profile.summary !== "string" || !profile.summary.trim()) errors.push(`${label}.summary must be a non-empty string`);
    if (!VALID_INSTALL_MODES.includes(profile.installMode)) {
      errors.push(`${label}.installMode must be one of [${VALID_INSTALL_MODES.join(", ")}]`);
    }
    if (!Array.isArray(profile.recommendedProfiles) || profile.recommendedProfiles.some((p) => !VALID_PROFILES.includes(p))) {
      errors.push(`${label}.recommendedProfiles must be an array of [${VALID_PROFILES.join(", ")}]`);
    }
    if (!VALID_VERIFICATION_STATUSES.includes(profile.verificationStatus)) {
      errors.push(`${label}.verificationStatus must be one of [${VALID_VERIFICATION_STATUSES.join(", ")}]`);
    }
    if (profile.verificationStatus === "external-reference") {
      if (typeof profile.sourceUrl !== "string" || !/^https?:\/\/\S+/.test(profile.sourceUrl)) {
        errors.push(`${label}.sourceUrl must be an http(s) URL when verificationStatus is 'external-reference'`);
      }
    } else if (profile.sourceUrl !== null) {
      errors.push(`${label}.sourceUrl must be null when verificationStatus is '${profile.verificationStatus}'`);
    }

    const mEntry = manifestById.get(profile.id);
    if (!mEntry) {
      errors.push(`${label} ('${profile.id}') has no matching manifest in ${PROJECT_PROFILE_MANIFESTS_DIR_REL}`);
    } else {
      if (profile.manifestRef !== mEntry.rel) {
        errors.push(`${label}.manifestRef expected '${mEntry.rel}' (got ${JSON.stringify(profile.manifestRef)})`);
      }
      const target = mEntry.manifest.targetFiles?.[0];
      if (!target) {
        errors.push(`${mEntry.rel} must declare at least one targetFile`);
      } else {
        if (profile.templateRef !== target.templateRef) {
          errors.push(`${label}.templateRef ('${profile.templateRef}') mismatches ${mEntry.rel} ('${target.templateRef}')`);
        }
        if (profile.targetPath !== target.path) {
          errors.push(`${label}.targetPath ('${profile.targetPath}') mismatches ${mEntry.rel} ('${target.path}')`);
        }
      }
    }

    const tplCheck = checkSafePathInRoot(root, profile.templateRef, { mustExist: true });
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
      errors.push(`Orphan project-profile manifest ${m.rel} (id '${m.manifest.id}' is not listed in ${PROJECT_PROFILES_CATALOG_REL})`);
    }
  }

  return { ok: errors.length === 0, count: catalogRes.profiles.length, errors };
}

function loadCombinedCatalog(skeRoot = SKE_PACKAGE_ROOT) {
  const packsRes = loadSkillPackCatalog(skeRoot);
  if (!packsRes.ok) return { ok: false, packs: [], profiles: [], all: [], errors: packsRes.errors };
  const profilesRes = loadProjectProfileCatalog(skeRoot);
  const profiles = profilesRes.ok ? profilesRes.profiles : [];
  return {
    ok: true,
    packs: packsRes.packs,
    profiles,
    all: [...packsRes.packs, ...profiles],
    errors: profilesRes.ok ? [] : profilesRes.errors,
  };
}

function resolveExtensionTargetPath(item, root) {
  if (item.kind === "project-profile" && item.localTargetPath) {
    const cfg = readProjectConfig(root);
    if (cfg.mode === "local") return item.localTargetPath;
  }
  return item.targetPath;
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

export function validateExtensionManifestsCatalog(skeRoot = SKE_PACKAGE_ROOT) {
  const root = resolve(skeRoot);
  const dir = join(root, ...EXTENSION_MANIFESTS_DIR_REL.split("/"));
  if (!existsSync(dir)) {
    return { ok: false, count: 0, errors: [`Missing extension manifests directory: ${EXTENSION_MANIFESTS_DIR_REL}`] };
  }
  const combined = loadCombinedCatalog(root);
  if (!combined.ok) {
    return { ok: false, count: 0, errors: combined.errors };
  }

  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => e.name)
    .sort();

  const errors = [];
  const manifests = [];
  const byId = new Map();

  for (const name of entries) {
    const rel = `${EXTENSION_MANIFESTS_DIR_REL}/${name}`;
    const parsed = readJsonFile(join(dir, name));
    if (!parsed.ok) {
      errors.push(`[${CONDITION_CODES.INVALID_MANIFEST}] Invalid JSON in ${rel}: ${parsed.error}`);
      continue;
    }
    const v = validateExtensionManifest(parsed.data, rel);
    if (!v.ok) {
      for (const e of v.errors) errors.push(`[${CONDITION_CODES.INVALID_MANIFEST}] ${e}`);
      continue;
    }
    if (byId.has(parsed.data.id)) {
      errors.push(`[${CONDITION_CODES.INVALID_MANIFEST}] Duplicate extension manifest id '${parsed.data.id}' in ${rel}`);
      continue;
    }
    byId.set(parsed.data.id, parsed.data);
    manifests.push(parsed.data);
  }

  const catalogById = new Map(combined.all.map((item) => [item.id, item]));
  for (const item of combined.all) {
    const m = byId.get(item.id);
    if (!m) {
      errors.push(`[${CONDITION_CODES.MISSING_REQUIREMENT}] Missing schemaVersion:1 manifest for catalog extension '${item.id}' in ${EXTENSION_MANIFESTS_DIR_REL}`);
      continue;
    }
    if (m.version !== item.version) {
      errors.push(`[${CONDITION_CODES.INVALID_MANIFEST}] Version mismatch for '${item.id}': manifest=${m.version} catalog=${item.version}`);
    }
    if (m.type !== item.kind) {
      errors.push(`[${CONDITION_CODES.INVALID_MANIFEST}] Type mismatch for '${item.id}': manifest=${m.type} catalog=${item.kind}`);
    }
  }
  for (const m of manifests) {
    if (!catalogById.has(m.id)) {
      errors.push(`[${CONDITION_CODES.INVALID_MANIFEST}] Orphan extension manifest '${m.id}' in ${EXTENSION_MANIFESTS_DIR_REL} is not in any catalog`);
    }
  }

  if (errors.length === 0) {
    const plan = resolveExtensionPlan({ requested: [], installed: manifests, catalog: manifests });
    if (!plan.ok) {
      errors.push(`[${plan.code}] ${plan.blocker?.reason || plan.errors.join("; ")}`);
    }
  }

  return { ok: errors.length === 0, count: manifests.length, errors };
}

function loadExtensionManifestsV1Optional(skeRoot = SKE_PACKAGE_ROOT) {
  const root = resolve(skeRoot);
  const dir = join(root, ...EXTENSION_MANIFESTS_DIR_REL.split("/"));
  if (!existsSync(dir)) return { ok: true, exists: false, byId: new Map(), errors: [] };

  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => e.name)
    .sort();
  const byId = new Map();
  const errors = [];
  for (const name of entries) {
    const rel = `${EXTENSION_MANIFESTS_DIR_REL}/${name}`;
    const parsed = readJsonFile(join(dir, name));
    if (!parsed.ok) {
      errors.push(`Invalid JSON in ${rel}: ${parsed.error}`);
      continue;
    }
    const v = validateExtensionManifest(parsed.data, rel);
    if (!v.ok) {
      errors.push(...v.errors);
      continue;
    }
    if (byId.has(parsed.data.id)) {
      errors.push(`Duplicate extension manifest id '${parsed.data.id}' in ${rel}`);
      continue;
    }
    byId.set(parsed.data.id, parsed.data);
  }
  return { ok: errors.length === 0, exists: true, byId, errors };
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

function inspectExtensionsLock(root) {
  const lockPath = join(resolve(root), ...EXTENSIONS_LOCK_REL.split("/"));
  if (!existsSync(lockPath)) return { exists: false, lockPath, info: null, error: null };
  const parsed = readJsonFile(lockPath);
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object") {
    return {
      exists: true,
      lockPath,
      info: { pid: null, token: null, createdAt: null, ageSeconds: null, alive: false },
      error: parsed.error || "Corrupt lock file",
    };
  }
  const pid = Number.isInteger(parsed.data.pid) ? parsed.data.pid : null;
  const createdMs = typeof parsed.data.createdAt === "string" ? Date.parse(parsed.data.createdAt) : NaN;
  const ageSeconds = Number.isFinite(createdMs) ? Math.max(0, Math.round((Date.now() - createdMs) / 1000)) : null;
  const alive = pid !== null ? isProcessAlive(pid) : false;
  return {
    exists: true,
    lockPath,
    info: { pid, token: parsed.data.token ?? null, createdAt: parsed.data.createdAt ?? null, ageSeconds, alive },
    error: null,
  };
}

export function acquireExtensionsLock(root) {
  const lockPath = join(resolve(root), ...EXTENSIONS_LOCK_REL.split("/"));
  mkdirSync(dirname(lockPath), { recursive: true });
  const token = randomUUID();
  const payload = {
    pid: process.pid,
    token,
    createdAt: new Date().toISOString(),
  };

  let fd;
  try {
    fd = openSync(lockPath, "wx");
    writeFileSync(fd, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    closeSync(fd);
    return { ok: true, lockPath, token, error: null, blocker: null, code: null };
  } catch (err) {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
    if (err?.code !== "EEXIST") {
      return {
        ok: false,
        lockPath,
        token: null,
        code: CONDITION_CODES.LOCK_BUSY,
        error: `Failed to acquire lock '${EXTENSIONS_LOCK_REL}': ${err.message}`,
        blocker: {
          code: CONDITION_CODES.LOCK_BUSY,
          title: "Cannot acquire extensions lock",
          requested: "ske add",
          installed: null,
          reason: `Could not create '${EXTENSIONS_LOCK_REL}': ${err.message}`,
          action: "Verify filesystem permissions inside '.ske/state/' and retry.",
        },
      };
    }

    const existing = inspectExtensionsLock(root);
    const pidLabel = existing.info?.pid ?? "unknown";
    const ageLabel = existing.info?.ageSeconds !== null && existing.info?.ageSeconds !== undefined
      ? `${existing.info.ageSeconds}s`
      : "unknown";
    const statusLabel = existing.info?.alive ? "active" : "stale/unknown";
    const blocker = {
      code: CONDITION_CODES.LOCK_BUSY,
      title: "Extensions lock is busy",
      requested: "ske add",
      installed: null,
      reason: `Lock file '${EXTENSIONS_LOCK_REL}' already exists (pid=${pidLabel}, age=${ageLabel}, status=${statusLabel}).`,
      action: existing.info?.alive
        ? "Wait for the other `ske add` process to finish and retry."
        : `Confirm PID ${pidLabel} is no longer running, then manually delete '${EXTENSIONS_LOCK_REL}' and retry.`,
    };
    return {
      ok: false,
      lockPath,
      token: null,
      code: CONDITION_CODES.LOCK_BUSY,
      error: formatResolverBlocker(blocker),
      blocker,
    };
  }
}

export function releaseExtensionsLock(root, token) {
  if (!token) return;
  const lockPath = join(resolve(root), ...EXTENSIONS_LOCK_REL.split("/"));
  if (!existsSync(lockPath)) return;
  const parsed = readJsonFile(lockPath);
  if (parsed.ok && parsed.data?.token === token) {
    try {
      unlinkSync(lockPath);
    } catch {
      // Ignore if already removed externally after token check.
    }
  }
}

export function validateInstalledExtensionsGraph(root, { skeRoot = SKE_PACKAGE_ROOT } = {}) {
  const resolvedRoot = resolve(root);
  const errors = [];

  const lock = inspectExtensionsLock(resolvedRoot);
  if (lock.exists) {
    const pidLabel = lock.info?.pid ?? "unknown";
    const ageLabel = lock.info?.ageSeconds ?? "unknown";
    const stateLabel = lock.info?.alive ? "active" : "stale/unknown";
    errors.push(`[${CONDITION_CODES.LOCK_BUSY}] Lock file '${EXTENSIONS_LOCK_REL}' present (pid=${pidLabel}, age=${ageLabel}s, status=${stateLabel}).`);
  }

  const stateRes = readExtensionsState(resolvedRoot);
  if (!stateRes.ok) {
    errors.push(`[${CONDITION_CODES.INVALID_MANIFEST}] ${stateRes.error}`);
    return { ok: false, count: 0, errors };
  }
  if (!stateRes.exists) {
    return { ok: errors.length === 0, count: 0, errors };
  }

  const combined = loadCombinedCatalog(skeRoot);
  const catalogById = combined.ok ? new Map(combined.all.map((p) => [p.id, p])) : new Map();
  const v1Res = loadExtensionManifestsV1Optional(skeRoot);
  const v1ById = v1Res.ok ? v1Res.byId : new Map();

  const installedEntries = Object.values(stateRes.state.installed);
  const installedManifests = [];
  for (const rec of installedEntries) {
    if (!rec || typeof rec !== "object") continue;
    if (rec.manifest !== undefined) {
      const mv = validateExtensionManifest(rec.manifest, `${EXTENSIONS_STATE_REL}.installed[${rec.id}].manifest`);
      if (!mv.ok) {
        for (const e of mv.errors) errors.push(`[${CONDITION_CODES.INVALID_MANIFEST}] ${e}`);
        continue;
      }
      installedManifests.push(rec.manifest);
      continue;
    }
    const v1 = v1ById.get(rec.id);
    const cat = catalogById.get(rec.id);
    installedManifests.push(
      normalizeToExtensionManifest({
        id: rec.id,
        version: rec.version ?? v1?.version ?? cat?.version,
        type: rec.kind ?? v1?.type ?? cat?.kind,
        requires: rec.requires ?? v1?.requires ?? cat?.requires ?? [],
        conflictsWith: rec.conflictsWith ?? v1?.conflictsWith ?? cat?.conflictsWith ?? [],
      }),
    );
  }

  const catalogManifests = combined.ok
    ? combined.all.map((item) => v1ById.get(item.id) ?? normalizeToExtensionManifest(item))
    : [];

  if (errors.length === 0 && installedManifests.length > 0) {
    const plan = resolveExtensionPlan({
      requested: [],
      installed: installedManifests,
      catalog: catalogManifests,
    });
    if (!plan.ok) {
      errors.push(`[${plan.code}] ${plan.blocker?.reason || plan.errors.join("; ")}`);
    }
  }

  return { ok: errors.length === 0, count: installedEntries.length, errors };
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
    if (rec.kind !== "skill-pack" && rec.kind !== "project-profile") {
      errors.push(`${EXTENSIONS_STATE_REL}: entry '${id}' kind must be 'skill-pack' or 'project-profile'`);
    }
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

export function listSkillPacks(
  root,
  { kind = "all", category = null, installedOnly = false, skeRoot = SKE_PACKAGE_ROOT } = {},
) {
  if (!VALID_EXTENSION_KINDS.includes(kind)) {
    return {
      ok: false,
      exitCode: 2,
      error: `Invalid --kind '${kind}'. Valid kinds: ${VALID_EXTENSION_KINDS.join(", ")}.`,
    };
  }
  if (category && !VALID_ALL_CATEGORIES.includes(category)) {
    return {
      ok: false,
      exitCode: 2,
      error: `Invalid --category '${category}'. Valid categories: ${VALID_ALL_CATEGORIES.join(", ")}.`,
    };
  }
  const combined = loadCombinedCatalog(skeRoot);
  if (!combined.ok) {
    return { ok: false, exitCode: 1, error: combined.errors.join("; ") };
  }
  const stateRes = readExtensionsState(root);
  if (!stateRes.ok) {
    return { ok: false, exitCode: 1, error: stateRes.error };
  }
  const installedMap = stateRes.state.installed;
  const mapItem = (p) => {
    const rec = installedMap[p.id];
    const effectiveTarget = rec?.files?.[0]?.path ?? resolveExtensionTargetPath(p, root);
    return {
      id: p.id,
      version: p.version,
      kind: p.kind,
      category: p.category,
      summary: p.summary,
      installMode: p.installMode,
      recommendedProfiles: p.recommendedProfiles ?? [],
      conflictsWith: p.conflictsWith ?? [],
      verificationStatus: p.verificationStatus,
      sourceUrl: p.sourceUrl ?? null,
      pinnedCommit: p.pinnedCommit ?? null,
      integrity: p.integrity ?? null,
      license: p.license ?? null,
      attributionRequired: p.attributionRequired ?? null,
      loadMode: p.loadMode ?? "lazy-load",
      costTier: p.costTier ?? "light",
      runtimeWarning: p.runtimeWarning ?? null,
      externalDependencies: p.externalDependencies ?? [],
      trustLevel: p.trustLevel ?? (p.verificationStatus === "first-party-curated" ? "first-party" : "external-unverified"),
      precedence: p.precedence ?? "ske-core-wins",
      conflictsWithCore: p.conflictsWithCore ?? [],
      targetPath: effectiveTarget,
      installed: Boolean(rec),
      installedVersion: rec?.version ?? null,
    };
  };
  const filterItem = (p) =>
    (category ? p.category === category : true) &&
    (installedOnly ? p.installed : true);

  const packs = kind === "project-profile" ? [] : combined.packs.map(mapItem).filter(filterItem);
  const profiles = kind === "skill-pack" ? [] : combined.profiles.map(mapItem).filter(filterItem);
  const items = [...packs, ...profiles];

  return {
    ok: true,
    exitCode: 0,
    root: resolve(root),
    kind,
    total: kind === "project-profile" ? profiles.length : packs.length,
    profilesTotal: profiles.length,
    itemsTotal: items.length,
    packs,
    profiles,
    items,
  };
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

function captureBackup(backups, filePath) {
  const full = resolve(filePath);
  if (backups.has(full)) return;
  if (existsSync(full)) {
    backups.set(full, { path: full, existed: true, content: readFileSync(full) });
  } else {
    backups.set(full, { path: full, existed: false, content: null });
  }
}

function rollbackBackups(root, backups) {
  const resolvedRoot = resolve(root);
  const items = Array.from(backups.values()).reverse();
  for (const b of items) {
    try {
      if (b.existed) {
        writeFileAtomic(b.path, b.content);
      } else if (existsSync(b.path)) {
        rmSync(b.path, { force: true });
        cleanupEmptyParents(resolvedRoot, b.path, resolvedRoot);
      }
    } catch {
      // Best-effort rollback for remaining files.
    }
  }
}

function buildCatalogManifests(combined, v1ById) {
  const manifests = [];
  for (const item of combined.all) {
    const v1 = v1ById.get(item.id);
    if (v1) {
      manifests.push(v1);
    } else {
      manifests.push(normalizeToExtensionManifest(item));
    }
  }
  return manifests;
}

function buildInstalledManifests(installedMap, catalogById, v1ById) {
  const manifests = [];
  for (const rec of Object.values(installedMap)) {
    if (!rec || typeof rec !== "object") continue;
    if (rec.manifest !== undefined) {
      manifests.push(rec.manifest);
      continue;
    }
    const v1 = v1ById.get(rec.id);
    const cat = catalogById.get(rec.id);
    manifests.push(
      normalizeToExtensionManifest({
        id: rec.id,
        version: rec.version ?? v1?.version ?? cat?.version,
        type: rec.kind ?? v1?.type ?? cat?.kind,
        requires: rec.requires ?? v1?.requires ?? cat?.requires ?? [],
        conflictsWith: rec.conflictsWith ?? v1?.conflictsWith ?? cat?.conflictsWith ?? [],
      }),
    );
  }
  return manifests;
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
      code: CONDITION_CODES.INVALID_MANIFEST,
      modified: false,
      error: `Invalid pack id '${packId}'. Pack IDs must be lowercase kebab-case (no path traversal or slashes).`,
    };
  }

  let lockToken = null;
  if (!dryRun) {
    const lockRes = acquireExtensionsLock(resolvedRoot);
    if (!lockRes.ok) {
      return {
        ok: false,
        exitCode: 1,
        code: lockRes.code,
        blocker: lockRes.blocker,
        error: lockRes.error,
        modified: false,
      };
    }
    lockToken = lockRes.token;
  }

  try {
    const combined = loadCombinedCatalog(skeRoot);
    if (!combined.ok) {
      return { ok: false, exitCode: 1, code: CONDITION_CODES.INVALID_MANIFEST, modified: false, error: combined.errors.join("; ") };
    }

    const v1Res = loadExtensionManifestsV1Optional(skeRoot);
    if (!v1Res.ok) {
      const blocker = {
        code: CONDITION_CODES.INVALID_MANIFEST,
        title: "Invalid extension manifest in catalog",
        requested: packId,
        installed: null,
        reason: v1Res.errors.join("; "),
        action: "Fix the malformed extension manifest(s) before retrying.",
      };
      return {
        ok: false,
        exitCode: 1,
        code: CONDITION_CODES.INVALID_MANIFEST,
        blocker,
        error: formatResolverBlocker(blocker),
        errors: v1Res.errors,
        modified: false,
      };
    }

    const catalogById = new Map(combined.all.map((p) => [p.id, p]));
    const pack = catalogById.get(packId);
    if (!pack) {
      const known = combined.all.map((p) => p.id).join(", ");
      const blocker = {
        code: CONDITION_CODES.MISSING_REQUIREMENT,
        title: "Unknown extension",
        requested: packId,
        installed: null,
        reason: `Unknown extension '${packId}'. Available IDs: ${known}.`,
        action: "Select a valid extension ID from `ske list`.",
      };
      return {
        ok: false,
        exitCode: 2,
        code: CONDITION_CODES.MISSING_REQUIREMENT,
        blocker,
        error: blocker.reason,
        modified: false,
      };
    }

    const stateRes = readExtensionsState(resolvedRoot);
    if (!stateRes.ok) {
      return { ok: false, exitCode: 1, code: CONDITION_CODES.INVALID_MANIFEST, modified: false, error: stateRes.error };
    }

    const catalogManifests = buildCatalogManifests(combined, v1Res.byId);
    const installedManifests = buildInstalledManifests(stateRes.state.installed, catalogById, v1Res.byId);
    const plan = resolveExtensionPlan({
      requested: [packId],
      installed: installedManifests,
      catalog: catalogManifests,
      replaceConflicts: replace,
    });

    if (!plan.ok) {
      return {
        ok: false,
        exitCode: 1,
        code: plan.code,
        conflicts: plan.code === CONDITION_CODES.CONFLICT && plan.blocker?.installed
          ? [String(plan.blocker.installed).split("@")[0]]
          : undefined,
        blocker: plan.blocker,
        error: formatResolverBlocker(plan.blocker),
        errors: plan.errors,
        modified: false,
      };
    }

    // Prepare every planned addition in deterministic topological order before writing anything.
    const preparedInstalls = [];
    for (const id of plan.installOrder) {
      const item = catalogById.get(id);
      if (!item) {
        return {
          ok: false,
          exitCode: 1,
          code: CONDITION_CODES.MISSING_REQUIREMENT,
          modified: false,
          error: `Catalog entry missing for resolved extension '${id}'.`,
        };
      }
      const tplCheck = checkSafePathInRoot(skeRoot, item.templateRef, { mustExist: true });
      if (!tplCheck.ok) {
        return { ok: false, exitCode: 1, code: CONDITION_CODES.INVALID_MANIFEST, modified: false, error: `Pack template invalid: ${tplCheck.error}` };
      }
      const tplContent = readFileSync(tplCheck.fullPath, "utf8");
      const tplHash = sha256Content(tplContent);
      const effectiveTargetPath = resolveExtensionTargetPath(item, resolvedRoot);
      const destCheck = checkSafePathInRoot(resolvedRoot, effectiveTargetPath);
      if (!destCheck.ok) {
        return { ok: false, exitCode: 1, code: CONDITION_CODES.INVALID_MANIFEST, modified: false, error: `Unsafe destination path: ${destCheck.error}` };
      }

      if (existsSync(destCheck.fullPath)) {
        const stat = statSync(destCheck.fullPath);
        if (!stat.isFile()) {
          return {
            ok: false,
            exitCode: 1,
            code: CONDITION_CODES.INVALID_MANIFEST,
            modified: false,
            error: `Destination '${effectiveTargetPath}' exists and is not a regular file.`,
          };
        }
        const existingHash = sha256Content(readFileSync(destCheck.fullPath));
        const prevRec = stateRes.state.installed[id];
        const prevEntry = prevRec?.files?.find((f) => f.path === effectiveTargetPath);
        const matchesKnown = existingHash === tplHash || (prevEntry && existingHash === prevEntry.sha256);
        if (!matchesKnown && !force) {
          return {
            ok: false,
            exitCode: 1,
            modified: false,
            error: `Refusing to overwrite locally modified file '${effectiveTargetPath}'. Re-run with --force to overwrite.`,
          };
        }
      }

      preparedInstalls.push({
        item,
        manifest: plan.finalManifests[id],
        tplContent,
        tplHash,
        effectiveTargetPath,
        destFullPath: destCheck.fullPath,
      });
    }

    // Validate local edits for any extensions marked for --replace before touching disk.
    const replaced = [];
    const replacedRemoveRecords = [];
    for (const cid of plan.replacedConflicts) {
      const rec = stateRes.state.installed[cid];
      if (!rec) continue;
      const editCheck = checkPackLocalEdits(resolvedRoot, rec);
      if (!editCheck.ok) {
        return { ok: false, exitCode: 1, modified: false, error: editCheck.error };
      }
      if (editCheck.edited.length > 0 && !force) {
        return {
          ok: false,
          exitCode: 1,
          modified: false,
          error: `Refusing to remove '${cid}': locally modified file(s): ${editCheck.edited.join(", ")}. Re-run with --force to override.`,
          localEdits: editCheck.edited,
        };
      }
      const filesToDelete = [];
      for (const f of rec.files ?? []) {
        const safe = checkSafePathInRoot(resolvedRoot, f.path);
        if (!safe.ok) return { ok: false, exitCode: 1, modified: false, error: safe.error };
        filesToDelete.push({ rel: f.path, fullPath: safe.fullPath });
      }
      replacedRemoveRecords.push({ id: cid, filesToDelete });
      replaced.push(cid);
    }

    const primaryInstall = preparedInstalls.find((p) => p.item.id === pack.id) ?? preparedInstalls[preparedInstalls.length - 1];
    const warnings = [];
    if (Array.isArray(pack.conflictsWithCore) && pack.conflictsWithCore.length > 0) {
      warnings.push(
        `Conflicts with SKE core (${pack.conflictsWithCore.join(", ")}). Reference/opt-in only; precedence=${pack.precedence ?? "ske-core-wins"}.`,
      );
    }
    if (pack.costTier === "heavy-paid-audit" || pack.costTier === "subagent-swarm") {
      warnings.push(`High cost tier (${pack.costTier}): run on-demand only, not on every PR.`);
    }
    if (pack.runtimeWarning) {
      warnings.push(pack.runtimeWarning);
    }
    if (pack.attributionRequired) {
      warnings.push(`Attribution required (${pack.license ?? "license"}): ${pack.attributionRequired}`);
    }

    if (!dryRun) {
      const backups = new Map();
      const mm = readManagedManifest(resolvedRoot);
      try {
        // Backup every affected path before mutating anything.
        for (const r of replacedRemoveRecords) {
          for (const f of r.filesToDelete) captureBackup(backups, f.fullPath);
        }
        for (const pi of preparedInstalls) {
          captureBackup(backups, pi.destFullPath);
        }
        captureBackup(backups, stateRes.path);
        if (mm.exists && mm.data) captureBackup(backups, mm.path);

        // Apply --replace removals.
        for (const r of replacedRemoveRecords) {
          for (const f of r.filesToDelete) {
            if (existsSync(f.fullPath) && statSync(f.fullPath).isFile()) {
              rmSync(f.fullPath);
              cleanupEmptyParents(resolvedRoot, f.fullPath, resolvedRoot);
            }
          }
        }

        // Write all resolved extensions in topological order (atomic temp + rename).
        for (const pi of preparedInstalls) {
          writeFileAtomic(pi.destFullPath, pi.tplContent);
        }

        // Build and atomically write updated extensions state.
        const nextInstalled = { ...stateRes.state.installed };
        for (const r of replacedRemoveRecords) {
          delete nextInstalled[r.id];
        }
        const nowIso = new Date().toISOString();
        for (const pi of preparedInstalls) {
          nextInstalled[pi.item.id] = {
            id: pi.item.id,
            version: pi.item.version,
            kind: pi.item.kind,
            category: pi.item.category,
            installMode: pi.item.installMode,
            verificationStatus: pi.item.verificationStatus,
            sourceUrl: pi.item.sourceUrl ?? null,
            installedAt: nowIso,
            manifest: pi.manifest,
            files: [{ path: pi.effectiveTargetPath, sha256: pi.tplHash }],
          };
        }
        writeFileAtomic(
          stateRes.path,
          `${JSON.stringify({ version: 1, updatedAt: nowIso, installed: nextInstalled }, null, 2)}\n`,
        );

        // Update managed manifest atomically if present.
        if (mm.exists && mm.data) {
          const nextFiles = { ...mm.data.files };
          for (const r of replacedRemoveRecords) {
            for (const f of r.filesToDelete) {
              if (nextFiles[f.rel]?.packId === r.id || nextFiles[f.rel]?.managedBy === "ske-extension") {
                delete nextFiles[f.rel];
              }
            }
          }
          for (const pi of preparedInstalls) {
            nextFiles[pi.effectiveTargetPath] = {
              sha256: pi.tplHash,
              ownership: "operator-owned",
              templateRel: null,
              managedBy: "ske-extension",
              packId: pi.item.id,
            };
          }
          writeFileAtomic(
            mm.path,
            `${JSON.stringify({ ...mm.data, updatedAt: nowIso, files: nextFiles }, null, 2)}\n`,
          );
        }
      } catch (err) {
        rollbackBackups(resolvedRoot, backups);
        return {
          ok: false,
          exitCode: 1,
          code: "IO_ROLLBACK",
          modified: false,
          error: `Transactional write failed and was rolled back: ${err.message}`,
        };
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
      kind: pack.kind,
      version: pack.version,
      installMode: pack.installMode,
      verificationStatus: pack.verificationStatus,
      sourceUrl: pack.sourceUrl ?? null,
      pinnedCommit: pack.pinnedCommit ?? null,
      integrity: pack.integrity ?? null,
      license: pack.license ?? null,
      attributionRequired: pack.attributionRequired ?? null,
      loadMode: pack.loadMode ?? "lazy-load",
      costTier: pack.costTier ?? "light",
      runtimeWarning: pack.runtimeWarning ?? null,
      externalDependencies: pack.externalDependencies ?? [],
      trustLevel: pack.trustLevel ?? (pack.verificationStatus === "first-party-curated" ? "first-party" : "external-unverified"),
      precedence: pack.precedence ?? "ske-core-wins",
      conflictsWithCore: pack.conflictsWithCore ?? [],
      targetPath: primaryInstall.effectiveTargetPath,
      installOrder: plan.installOrder,
      replaced,
      warnings,
      offlineOnly: true,
      modified: !dryRun,
    };
  } finally {
    if (lockToken) releaseExtensionsLock(resolvedRoot, lockToken);
  }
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
  const packs = result.packs ?? [];
  const profiles = result.profiles ?? [];
  if (packs.length === 0 && profiles.length === 0) return "No matching extensions found.";

  const sections = [];
  if (packs.length > 0) {
    const lines = [
      "## Skill Packs (skill-pack)",
      "ID | Category | Load | Cost | License | Pin | Provenance | Trust | Installed",
      "--- | --- | --- | --- | --- | --- | --- | --- | ---",
    ];
    for (const p of packs) {
      const pin = p.pinnedCommit ? p.pinnedCommit.slice(0, 7) : "unpinned";
      const lic = p.license ?? "-";
      const trust = p.trustLevel ?? (p.verificationStatus === "first-party-curated" ? "first-party" : "external-unverified");
      lines.push(
        `${p.id} | ${p.category} | ${p.loadMode ?? "lazy-load"} | ${p.costTier ?? "light"} | ${lic} | ${pin} | ${p.verificationStatus} | ${trust} | ${p.installed ? `yes (${p.installedVersion ?? p.version})` : "no"}`,
      );
      if (p.conflictsWithCore?.length) {
        lines.push(`  core-conflicts (${p.precedence ?? "ske-core-wins"}): ${p.conflictsWithCore.join(", ")}`);
      }
      if (p.attributionRequired) {
        lines.push(`  attribution: ${p.attributionRequired}`);
      }
    }
    sections.push(lines.join("\n"));
  }
  if (profiles.length > 0) {
    const lines = [
      "## Project Profiles (project-profile)",
      "ID | Category | Provenance | Trust | Profiles | Target | Installed",
      "--- | --- | --- | --- | --- | --- | ---",
    ];
    for (const p of profiles) {
      const trust = p.trustLevel ?? (p.verificationStatus === "first-party-curated" ? "first-party" : "external-unverified");
      lines.push(
        `${p.id} | ${p.category} | ${p.verificationStatus} | ${trust} | ${p.recommendedProfiles.join(",")} | ${p.targetPath} | ${p.installed ? `yes (${p.installedVersion ?? p.version})` : "no"}`,
      );
    }
    sections.push(lines.join("\n"));
  }
  sections.push(`Total: ${packs.length} skill-pack(s), ${profiles.length} project-profile(s)`);
  return sections.join("\n\n");
}

export function formatAddReport(result) {
  if (!result.ok) {
    if (result.blocker) return formatResolverBlocker(result.blocker);
    return `add ERROR: ${result.error}`;
  }
  const verb = result.dryRun ? "WOULD ADD" : "ADDED";
  const lines = [
    `${verb}: ${result.id}@${result.version} (${result.installMode}, ${result.verificationStatus})`,
    `  target: ${result.targetPath}`,
  ];
  if (result.installOrder?.length > 1) lines.push(`  installOrder: ${result.installOrder.join(" -> ")}`);
  if (result.sourceUrl) lines.push(`  sourceUrl: ${result.sourceUrl}`);
  if (result.kind === "skill-pack") {
    lines.push(`  pinnedCommit: ${result.pinnedCommit ?? "unpinned"}`);
    if (result.license) lines.push(`  license: ${result.license}`);
    if (result.attributionRequired) lines.push(`  attributionRequired: ${result.attributionRequired}`);
    if (result.loadMode) lines.push(`  loadMode: ${result.loadMode}`);
    if (result.costTier) lines.push(`  costTier: ${result.costTier}`);
    if (result.externalDependencies?.length) lines.push(`  externalDependencies: ${result.externalDependencies.join(", ")}`);
    if (result.conflictsWithCore?.length) {
      lines.push(`  conflictsWithCore: ${result.conflictsWithCore.join(", ")} (precedence: ${result.precedence ?? "ske-core-wins"})`);
    }
  }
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
