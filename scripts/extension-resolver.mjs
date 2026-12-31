// Zero-dependency deterministic SemVer parser, extension manifest validator (schemaVersion: 1),
// bidirectional conflict & transitive dependency resolver (pure ESM, Node >= 18).
// Fail-closed: never mutates the filesystem or silently removes extensions.

export const EXTENSION_SCHEMA_VERSION = 1;
export const EXTENSION_TYPES = Object.freeze(["skill-pack", "project-profile"]);
export const EXTENSION_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const EXTENSION_VERSION_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
export const PINNED_COMMIT_RE = /^[0-9a-f]{40}$/;
export const INTEGRITY_SHA256_RE = /^sha256-[0-9a-f]{64}$/;
export const EXTENSION_LOAD_MODES = Object.freeze(["lazy-load", "reference-only"]);
export const EXTENSION_COST_TIERS = Object.freeze(["light", "medium", "heavy-paid-audit", "subagent-swarm"]);
export const EXTENSION_TRUST_LEVELS = Object.freeze(["first-party", "first-party-verified", "external-pinned", "external-unverified"]);
export const EXTENSION_PRECEDENCES = Object.freeze(["advisory", "ske-core-wins"]);
const ATTRIBUTION_REQUIRED_LICENSES = new Set(["CC-BY-4.0", "CC-BY-3.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0"]);

export const CONDITION_CODES = Object.freeze({
  CONFLICT: "CONFLICT",
  MISSING_REQUIREMENT: "MISSING_REQUIREMENT",
  INCOMPATIBLE_VERSION: "INCOMPATIBLE_VERSION",
  CYCLE_DETECTED: "CYCLE_DETECTED",
  INVALID_MANIFEST: "INVALID_MANIFEST",
  LOCK_BUSY: "LOCK_BUSY",
});

const ALLOWED_MANIFEST_KEYS = new Set([
  "schemaVersion",
  "id",
  "version",
  "type",
  "sourceUrl",
  "pinnedCommit",
  "integrity",
  "license",
  "attributionRequired",
  "loadMode",
  "costTier",
  "runtimeWarning",
  "externalDependencies",
  "trustLevel",
  "precedence",
  "conflictsWithCore",
  "requires",
  "conflictsWith",
]);
const ALLOWED_REQUIRE_KEYS = new Set(["id", "range"]);
const ALLOWED_CONFLICT_KEYS = new Set(["id", "reason"]);

const SEMVER_CORE_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

function isPlainObject(val) {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

/**
 * Parse a SemVer string strictly (major.minor.patch with optional -prerelease).
 * Rejects leading zeros, missing segments, whitespace padding, or trailing junk.
 */
export function parseSemver(input) {
  if (typeof input !== "string") {
    return { ok: false, version: null, error: `Version must be a string (got ${typeof input})` };
  }
  const m = SEMVER_CORE_RE.exec(input);
  if (!m) {
    return { ok: false, version: null, error: `Malformed SemVer version: '${input}'` };
  }
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return { ok: false, version: null, error: `SemVer component out of safe integer range: '${input}'` };
  }
  const prerelease = m[4] ? m[4].split(".") : [];
  for (const ident of prerelease) {
    if (/^\d+$/.test(ident) && ident.length > 1 && ident.startsWith("0")) {
      return { ok: false, version: null, error: `Invalid numeric prerelease identifier with leading zero: '${input}'` };
    }
  }
  return {
    ok: true,
    version: { major, minor, patch, prerelease, raw: input },
    error: null,
  };
}

/**
 * Compare two parsed SemVer objects or strings. Returns -1, 0, or 1.
 */
export function compareSemver(aInput, bInput) {
  const a = typeof aInput === "string" ? parseSemver(aInput) : { ok: true, version: aInput };
  const b = typeof bInput === "string" ? parseSemver(bInput) : { ok: true, version: bInput };
  if (!a.ok) throw new Error(a.error);
  if (!b.ok) throw new Error(b.error);
  const va = a.version;
  const vb = b.version;

  if (va.major !== vb.major) return va.major < vb.major ? -1 : 1;
  if (va.minor !== vb.minor) return va.minor < vb.minor ? -1 : 1;
  if (va.patch !== vb.patch) return va.patch < vb.patch ? -1 : 1;

  const pa = va.prerelease ?? [];
  const pb = vb.prerelease ?? [];
  if (pa.length === 0 && pb.length === 0) return 0;
  if (pa.length === 0) return 1;
  if (pb.length === 0) return -1;

  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= pa.length) return -1;
    if (i >= pb.length) return 1;
    const ia = pa[i];
    const ib = pb[i];
    if (ia === ib) continue;
    const na = /^\d+$/.test(ia);
    const nb = /^\d+$/.test(ib);
    if (na && nb) return Number(ia) < Number(ib) ? -1 : 1;
    if (na) return -1;
    if (nb) return 1;
    return ia < ib ? -1 : 1;
  }
  return 0;
}

function makeComparator(op, version) {
  return { op, version };
}

function parseRangeToken(token) {
  if (!token) {
    return { ok: false, comparators: [], error: "Empty SemVer range token" };
  }
  if (token.startsWith("^")) {
    const parsed = parseSemver(token.slice(1));
    if (!parsed.ok) return { ok: false, comparators: [], error: `Invalid caret range '${token}': ${parsed.error}` };
    const v = parsed.version;
    let upper;
    if (v.major > 0) {
      upper = { major: v.major + 1, minor: 0, patch: 0, prerelease: [], raw: `${v.major + 1}.0.0` };
    } else if (v.minor > 0) {
      upper = { major: 0, minor: v.minor + 1, patch: 0, prerelease: [], raw: `0.${v.minor + 1}.0` };
    } else {
      upper = { major: 0, minor: 0, patch: v.patch + 1, prerelease: [], raw: `0.0.${v.patch + 1}` };
    }
    return {
      ok: true,
      comparators: [makeComparator(">=", v), makeComparator("<", upper)],
      error: null,
    };
  }
  if (token.startsWith("~")) {
    const parsed = parseSemver(token.slice(1));
    if (!parsed.ok) return { ok: false, comparators: [], error: `Invalid tilde range '${token}': ${parsed.error}` };
    const v = parsed.version;
    const upper = { major: v.major, minor: v.minor + 1, patch: 0, prerelease: [], raw: `${v.major}.${v.minor + 1}.0` };
    return {
      ok: true,
      comparators: [makeComparator(">=", v), makeComparator("<", upper)],
      error: null,
    };
  }
  const opMatch = /^(>=|<=|>|<|=)(.+)$/.exec(token);
  if (opMatch) {
    const op = opMatch[1];
    const parsed = parseSemver(opMatch[2]);
    if (!parsed.ok) return { ok: false, comparators: [], error: `Invalid comparator '${token}': ${parsed.error}` };
    return { ok: true, comparators: [makeComparator(op, parsed.version)], error: null };
  }
  const exact = parseSemver(token);
  if (!exact.ok) {
    return { ok: false, comparators: [], error: `Invalid SemVer constraint '${token}': ${exact.error}` };
  }
  return { ok: true, comparators: [makeComparator("=", exact.version)], error: null };
}

/**
 * Parse a SemVer range string supporting exact, ^, ~, >=, >, <=, <, =, and space-separated AND ranges.
 */
export function parseRange(rangeStr) {
  if (typeof rangeStr !== "string") {
    return { ok: false, comparators: [], error: `Range must be a string (got ${typeof rangeStr})` };
  }
  const trimmed = rangeStr.trim();
  if (!trimmed) {
    return { ok: false, comparators: [], error: "SemVer range must be a non-empty string" };
  }
  if (trimmed.includes("||")) {
    return { ok: false, comparators: [], error: `Unsupported OR operator in SemVer range '${rangeStr}'` };
  }
  // Reject accidental space between operator and version like ">= 1.0.0"
  const tokens = trimmed.split(/\s+/);
  const comparators = [];
  for (const token of tokens) {
    const parsed = parseRangeToken(token);
    if (!parsed.ok) return parsed;
    comparators.push(...parsed.comparators);
  }
  return { ok: true, comparators, error: null };
}

function evalComparator(version, comp) {
  const cmp = compareSemver(version, comp.version);
  switch (comp.op) {
    case "=": return cmp === 0;
    case ">": return cmp > 0;
    case ">=": return cmp >= 0;
    case "<": return cmp < 0;
    case "<=": return cmp <= 0;
    default: return false;
  }
}

/**
 * Check whether a SemVer version satisfies a SemVer range (strict, fail-closed).
 */
export function satisfiesRange(versionStr, rangeStr) {
  const vRes = parseSemver(versionStr);
  if (!vRes.ok) return { ok: false, match: false, error: vRes.error };
  const rRes = parseRange(rangeStr);
  if (!rRes.ok) return { ok: false, match: false, error: rRes.error };
  const match = rRes.comparators.every((c) => evalComparator(vRes.version, c));
  return { ok: true, match, error: null };
}

function isValidHttpsSourceUrl(value) {
  if (typeof value !== "string" || !value.startsWith("https://")) return false;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    if (!u.hostname) return false;
    return true;
  } catch {
    return false;
  }
}

export function validateExtensionSourceMetadata(obj, label = "manifest") {
  const errors = [];
  if (obj.sourceUrl !== undefined && obj.sourceUrl !== null) {
    if (!isValidHttpsSourceUrl(obj.sourceUrl)) {
      errors.push(`${label}.sourceUrl must be an https:// URL without embedded credentials (got ${JSON.stringify(obj.sourceUrl)})`);
    }
  }
  if (obj.pinnedCommit !== undefined && obj.pinnedCommit !== null) {
    if (typeof obj.pinnedCommit !== "string" || !PINNED_COMMIT_RE.test(obj.pinnedCommit)) {
      errors.push(`${label}.pinnedCommit must be a 40-char lowercase hex commit SHA or null (got ${JSON.stringify(obj.pinnedCommit)})`);
    }
  }
  if (obj.integrity !== undefined && obj.integrity !== null) {
    if (typeof obj.integrity !== "string" || !INTEGRITY_SHA256_RE.test(obj.integrity)) {
      errors.push(`${label}.integrity must match sha256-<64-hex> or null (got ${JSON.stringify(obj.integrity)})`);
    }
  }
  if (obj.license !== undefined && obj.license !== null) {
    if (typeof obj.license !== "string" || !obj.license.trim()) {
      errors.push(`${label}.license must be a non-empty string or null`);
    }
  }
  if (obj.attributionRequired !== undefined && obj.attributionRequired !== null) {
    if (typeof obj.attributionRequired !== "string" || !obj.attributionRequired.trim()) {
      errors.push(`${label}.attributionRequired must be a non-empty string or null`);
    }
  }
  if (typeof obj.license === "string" && ATTRIBUTION_REQUIRED_LICENSES.has(obj.license.trim())) {
    if (typeof obj.attributionRequired !== "string" || !obj.attributionRequired.trim()) {
      errors.push(`${label}.attributionRequired is required when license is '${obj.license}'`);
    }
  }
  if (obj.loadMode !== undefined && !EXTENSION_LOAD_MODES.includes(obj.loadMode)) {
    errors.push(`${label}.loadMode must be one of [${EXTENSION_LOAD_MODES.join(", ")}] (got ${JSON.stringify(obj.loadMode)})`);
  }
  if (obj.costTier !== undefined && !EXTENSION_COST_TIERS.includes(obj.costTier)) {
    errors.push(`${label}.costTier must be one of [${EXTENSION_COST_TIERS.join(", ")}] (got ${JSON.stringify(obj.costTier)})`);
  }
  if (obj.runtimeWarning !== undefined && obj.runtimeWarning !== null) {
    if (typeof obj.runtimeWarning !== "string" || !obj.runtimeWarning.trim()) {
      errors.push(`${label}.runtimeWarning must be a non-empty string or null`);
    }
  }
  if (obj.externalDependencies !== undefined) {
    if (!Array.isArray(obj.externalDependencies) || obj.externalDependencies.some((d) => typeof d !== "string" || !d.trim())) {
      errors.push(`${label}.externalDependencies must be an array of non-empty strings`);
    }
  }
  if (obj.trustLevel !== undefined && !EXTENSION_TRUST_LEVELS.includes(obj.trustLevel)) {
    errors.push(`${label}.trustLevel must be one of [${EXTENSION_TRUST_LEVELS.join(", ")}] (got ${JSON.stringify(obj.trustLevel)})`);
  }
  if (obj.precedence !== undefined && !EXTENSION_PRECEDENCES.includes(obj.precedence)) {
    errors.push(`${label}.precedence must be one of [${EXTENSION_PRECEDENCES.join(", ")}] (got ${JSON.stringify(obj.precedence)})`);
  }
  if (obj.conflictsWithCore !== undefined) {
    if (!Array.isArray(obj.conflictsWithCore) || obj.conflictsWithCore.some((c) => typeof c !== "string" || !c.trim())) {
      errors.push(`${label}.conflictsWithCore must be an array of non-empty strings`);
    }
  }
  return errors;
}

/**
 * Validate an extension manifest strictly against docs/schemas/extension-manifest.schema.json.
 */
export function validateExtensionManifest(manifest, label = "manifest") {
  const errors = [];
  if (!isPlainObject(manifest)) {
    return {
      ok: false,
      code: CONDITION_CODES.INVALID_MANIFEST,
      errors: [`${label} must be a JSON object`],
    };
  }

  for (const key of Object.keys(manifest)) {
    if (!ALLOWED_MANIFEST_KEYS.has(key)) {
      errors.push(`${label} has unknown property '${key}' (additionalProperties: false)`);
    }
  }

  if (manifest.schemaVersion !== EXTENSION_SCHEMA_VERSION) {
    errors.push(`${label}.schemaVersion must be ${EXTENSION_SCHEMA_VERSION} (got ${JSON.stringify(manifest.schemaVersion)})`);
  }
  if (typeof manifest.id !== "string" || !EXTENSION_ID_RE.test(manifest.id)) {
    errors.push(`${label}.id must be lowercase kebab-case matching ${EXTENSION_ID_RE} (got ${JSON.stringify(manifest.id)})`);
  }
  if (typeof manifest.version !== "string" || !EXTENSION_VERSION_RE.test(manifest.version)) {
    errors.push(`${label}.version must be strict MAJOR.MINOR.PATCH (got ${JSON.stringify(manifest.version)})`);
  }
  if (!EXTENSION_TYPES.includes(manifest.type)) {
    errors.push(`${label}.type must be one of [${EXTENSION_TYPES.join(", ")}] (got ${JSON.stringify(manifest.type)})`);
  }

  errors.push(...validateExtensionSourceMetadata(manifest, label));

  if (manifest.requires !== undefined) {
    if (!Array.isArray(manifest.requires)) {
      errors.push(`${label}.requires must be an array`);
    } else {
      const seenReq = new Set();
      manifest.requires.forEach((entry, idx) => {
        const el = `${label}.requires[${idx}]`;
        if (!isPlainObject(entry)) {
          errors.push(`${el} must be an object`);
          return;
        }
        for (const k of Object.keys(entry)) {
          if (!ALLOWED_REQUIRE_KEYS.has(k)) {
            errors.push(`${el} has unknown property '${k}' (additionalProperties: false)`);
          }
        }
        if (typeof entry.id !== "string" || !EXTENSION_ID_RE.test(entry.id)) {
          errors.push(`${el}.id must be lowercase kebab-case (got ${JSON.stringify(entry.id)})`);
        } else {
          if (entry.id === manifest.id) {
            errors.push(`${el}.id cannot reference itself ('${entry.id}')`);
          }
          if (seenReq.has(entry.id)) {
            errors.push(`${el}.id '${entry.id}' is duplicated in requires`);
          }
          seenReq.add(entry.id);
        }
        if (typeof entry.range !== "string" || !entry.range.trim()) {
          errors.push(`${el}.range must be a non-empty SemVer constraint string`);
        } else {
          const rCheck = parseRange(entry.range);
          if (!rCheck.ok) {
            errors.push(`${el}.range invalid: ${rCheck.error}`);
          }
        }
      });
    }
  }

  if (manifest.conflictsWith !== undefined) {
    if (!Array.isArray(manifest.conflictsWith)) {
      errors.push(`${label}.conflictsWith must be an array`);
    } else {
      const seenConflict = new Set();
      manifest.conflictsWith.forEach((entry, idx) => {
        const el = `${label}.conflictsWith[${idx}]`;
        if (!isPlainObject(entry)) {
          errors.push(`${el} must be an object`);
          return;
        }
        for (const k of Object.keys(entry)) {
          if (!ALLOWED_CONFLICT_KEYS.has(k)) {
            errors.push(`${el} has unknown property '${k}' (additionalProperties: false)`);
          }
        }
        if (typeof entry.id !== "string" || !EXTENSION_ID_RE.test(entry.id)) {
          errors.push(`${el}.id must be lowercase kebab-case (got ${JSON.stringify(entry.id)})`);
        } else {
          if (entry.id === manifest.id) {
            errors.push(`${el}.id cannot conflict with itself ('${entry.id}')`);
          }
          if (seenConflict.has(entry.id)) {
            errors.push(`${el}.id '${entry.id}' is duplicated in conflictsWith`);
          }
          seenConflict.add(entry.id);
        }
        if (typeof entry.reason !== "string" || !entry.reason.trim()) {
          errors.push(`${el}.reason must be a non-empty string`);
        }
      });
    }
  }

  return {
    ok: errors.length === 0,
    code: errors.length === 0 ? null : CONDITION_CODES.INVALID_MANIFEST,
    errors,
  };
}

/**
 * Validate a set of extension manifests, rejecting duplicates and malformed entries.
 */
export function validateManifestSet(manifests, labelPrefix = "manifest") {
  const errors = [];
  const seenIds = new Set();
  const byId = new Map();

  for (let i = 0; i < manifests.length; i += 1) {
    const m = manifests[i];
    const lbl = isPlainObject(m) && typeof m.id === "string"
      ? `${labelPrefix}[${m.id}]`
      : `${labelPrefix}[${i}]`;
    const v = validateExtensionManifest(m, lbl);
    if (!v.ok) {
      errors.push(...v.errors);
      continue;
    }
    if (seenIds.has(m.id)) {
      errors.push(`Duplicate extension manifest id '${m.id}' in ${labelPrefix}`);
      continue;
    }
    seenIds.add(m.id);
    byId.set(m.id, m);
  }

  return {
    ok: errors.length === 0,
    code: errors.length === 0 ? null : CONDITION_CODES.INVALID_MANIFEST,
    errors,
    byId,
  };
}

/**
 * Normalize a catalog entry or legacy state record into schemaVersion: 1 manifest shape.
 * Preserves backward compatibility with v0.2.0 fixtures using `kind` and string `conflictsWith`.
 */
export function normalizeToExtensionManifest(entry) {
  if (!isPlainObject(entry)) return entry;
  if (entry.schemaVersion === 1) return entry;

  const requires = Array.isArray(entry.requires)
    ? entry.requires.map((r) => (isPlainObject(r) ? { id: r.id, range: r.range } : r))
    : [];
  const conflictsWith = Array.isArray(entry.conflictsWith)
    ? entry.conflictsWith.map((c) => (
      typeof c === "string"
        ? { id: c, reason: `Declared conflict with '${c}'.` }
        : isPlainObject(c)
          ? { id: c.id, reason: c.reason }
          : c
    ))
    : [];

  return {
    schemaVersion: 1,
    id: entry.id,
    version: entry.version,
    type: entry.type ?? entry.kind,
    requires,
    conflictsWith,
  };
}

function makeBlocker({ code, title, requested, installed = null, reason, action, errors = [] }) {
  return {
    ok: false,
    code,
    installOrder: [],
    replacedConflicts: [],
    finalManifests: {},
    blocker: {
      code,
      title,
      requested,
      installed,
      reason,
      action,
    },
    errors: errors.length > 0 ? errors : [reason],
    modified: false,
  };
}

function toManifestArray(input) {
  if (!input) return [];
  if (input instanceof Map) return Array.from(input.values());
  if (Array.isArray(input)) return input;
  if (isPlainObject(input)) return Object.values(input);
  return [];
}

function fmtIdVer(m) {
  return m && m.id ? `${m.id}@${m.version ?? "unknown"}` : "none";
}

/**
 * Deterministic fail-closed resolver for extension additions, upgrades, and full-graph checks.
 */
export function resolveExtensionPlan({
  requested = [],
  installed = [],
  catalog = [],
  replaceConflicts = false,
} = {}) {
  const installedArr = toManifestArray(installed);
  const catalogArr = toManifestArray(catalog);

  const installedVal = validateManifestSet(installedArr, "installed");
  if (!installedVal.ok) {
    return makeBlocker({
      code: CONDITION_CODES.INVALID_MANIFEST,
      title: "Invalid installed extension manifest",
      requested: requested.map((r) => (typeof r === "string" ? r : r?.id)).join(", ") || "none",
      reason: installedVal.errors.join("; "),
      action: "Fix or remove the invalid manifest entry before retrying.",
      errors: installedVal.errors,
    });
  }

  const catalogVal = validateManifestSet(catalogArr, "catalog");
  if (!catalogVal.ok) {
    return makeBlocker({
      code: CONDITION_CODES.INVALID_MANIFEST,
      title: "Invalid catalog extension manifest",
      requested: requested.map((r) => (typeof r === "string" ? r : r?.id)).join(", ") || "none",
      reason: catalogVal.errors.join("; "),
      action: "Fix the malformed extension manifest in the catalog before retrying.",
      errors: catalogVal.errors,
    });
  }

  const installedMap = installedVal.byId;
  const catalogMap = catalogVal.byId;

  // Determine requested entries and build candidate final state.
  const requestedIds = new Set();
  const candidateMap = new Map(installedMap);
  const toInstallSet = new Set();

  for (const reqItem of requested) {
    const reqId = typeof reqItem === "string" ? reqItem : reqItem?.id;
    if (typeof reqId !== "string" || !EXTENSION_ID_RE.test(reqId)) {
      return makeBlocker({
        code: CONDITION_CODES.INVALID_MANIFEST,
        title: "Invalid extension id",
        requested: String(reqId),
        reason: `Extension id '${reqId}' is not valid kebab-case.`,
        action: "Provide a valid lowercase kebab-case extension id.",
      });
    }
    const candidate = isPlainObject(reqItem) && reqItem.schemaVersion === 1
      ? reqItem
      : catalogMap.get(reqId);
    if (!candidate) {
      return makeBlocker({
        code: CONDITION_CODES.MISSING_REQUIREMENT,
        title: "Missing requested extension",
        requested: reqId,
        reason: `Extension '${reqId}' was not found in the catalog.`,
        action: "Choose an available extension id from `ske list`.",
      });
    }
    if (isPlainObject(reqItem) && reqItem.schemaVersion === 1) {
      const check = validateExtensionManifest(candidate, `requested[${reqId}]`);
      if (!check.ok) {
        return makeBlocker({
          code: CONDITION_CODES.INVALID_MANIFEST,
          title: "Invalid requested extension manifest",
          requested: reqId,
          reason: check.errors.join("; "),
          action: "Fix the requested extension manifest before retrying.",
          errors: check.errors,
        });
      }
    }
    requestedIds.add(reqId);
    candidateMap.set(reqId, candidate);
    toInstallSet.add(reqId);
  }

  // Expand transitive requires closure deterministically (including checking installed entries).
  const queue = Array.from(candidateMap.keys()).sort();
  const expanded = new Set(queue);
  while (queue.length > 0) {
    const curId = queue.shift();
    const cur = candidateMap.get(curId);
    const reqs = [...(cur?.requires ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    for (const req of reqs) {
      if (!candidateMap.has(req.id)) {
        const fromCatalog = catalogMap.get(req.id);
        if (!fromCatalog) {
          return makeBlocker({
            code: CONDITION_CODES.MISSING_REQUIREMENT,
            title: "Missing required extension",
            requested: fmtIdVer(cur),
            installed: null,
            reason: `Extension '${cur.id}@${cur.version}' requires '${req.id}' (${req.range}), which is neither installed nor available in the catalog.`,
            action: `Install or add '${req.id}' (${req.range}) to the catalog before installing '${cur.id}'.`,
          });
        }
        candidateMap.set(req.id, fromCatalog);
        toInstallSet.add(req.id);
      }
      if (!expanded.has(req.id)) {
        expanded.add(req.id);
        queue.push(req.id);
      }
    }
  }

  // Cycle detection via 3-color DFS across the complete candidate graph.
  const color = new Map(); // 0=unvisited, 1=visiting, 2=visited
  const stack = [];
  const allIdsSorted = Array.from(candidateMap.keys()).sort();

  const dfsCycle = (id) => {
    color.set(id, 1);
    stack.push(id);
    const node = candidateMap.get(id);
    const deps = [...(node?.requires ?? [])].map((r) => r.id).sort();
    for (const depId of deps) {
      if (!candidateMap.has(depId)) continue;
      const depColor = color.get(depId) ?? 0;
      if (depColor === 1) {
        const startIdx = stack.indexOf(depId);
        return [...stack.slice(startIdx), depId];
      }
      if (depColor === 0) {
        const found = dfsCycle(depId);
        if (found) return found;
      }
    }
    stack.pop();
    color.set(id, 2);
    return null;
  };

  for (const id of allIdsSorted) {
    if ((color.get(id) ?? 0) === 0) {
      const cycle = dfsCycle(id);
      if (cycle) {
        const cyclePath = cycle.join(" -> ");
        return makeBlocker({
          code: CONDITION_CODES.CYCLE_DETECTED,
          title: "Circular extension dependency detected",
          requested: requested.length > 0 ? Array.from(requestedIds).sort().join(", ") : cycle[0],
          installed: null,
          reason: `Dependency cycle detected: ${cyclePath}.`,
          action: "Break the circular `requires` chain in the extension manifests and retry.",
        });
      }
    }
  }

  // Bidirectional conflict check across candidate final state.
  // Collect conflicts first so `--replace` can remove direct conflicting installed extensions when explicitly requested.
  const replacedConflicts = new Set();
  const checkedPairs = new Set();
  for (const id of allIdsSorted) {
    const ext = candidateMap.get(id);
    const conflicts = [...(ext?.conflictsWith ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    for (const c of conflicts) {
      if (!candidateMap.has(c.id)) continue;
      const pairKey = [id, c.id].sort().join("::");
      if (checkedPairs.has(pairKey)) continue;
      checkedPairs.add(pairKey);

      const other = candidateMap.get(c.id);
      const idIsRequested = requestedIds.has(id);
      const otherIsRequested = requestedIds.has(c.id);
      const idIsInstalled = installedMap.has(id) && !idIsRequested;
      const otherIsInstalled = installedMap.has(c.id) && !otherIsRequested;

      if (replaceConflicts && idIsRequested && otherIsInstalled) {
        replacedConflicts.add(other.id);
        candidateMap.delete(other.id);
        continue;
      }
      if (replaceConflicts && otherIsRequested && idIsInstalled) {
        replacedConflicts.add(ext.id);
        candidateMap.delete(ext.id);
        continue;
      }

      const reqNode = toInstallSet.has(id) && !installedMap.has(id) ? ext : other;
      const instNode = reqNode.id === id ? other : ext;
      const replaceHint = replaceConflicts
        ? ""
        : (idIsRequested && otherIsInstalled) || (otherIsRequested && idIsInstalled)
          ? " Re-run with --replace to swap safely, or remove the conflicting extension first."
          : ` Remove '${instNode.id}' or choose a compatible alternative instead of '${reqNode.id}'.`;

      return makeBlocker({
        code: CONDITION_CODES.CONFLICT,
        title: "Extension conflict",
        requested: fmtIdVer(reqNode),
        installed: fmtIdVer(instNode),
        reason: `${ext.id}@${ext.version} conflicts with ${other.id}@${other.version}: ${c.reason}`,
        action: replaceHint.trim(),
      });
    }
  }

  // SemVer compatibility check across ALL edges in final state (catches upgrades breaking existing dependents).
  const finalIdsSorted = Array.from(candidateMap.keys()).sort();
  for (const id of finalIdsSorted) {
    const ext = candidateMap.get(id);
    const reqs = [...(ext?.requires ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    for (const req of reqs) {
      const target = candidateMap.get(req.id);
      if (!target) {
        return makeBlocker({
          code: CONDITION_CODES.MISSING_REQUIREMENT,
          title: "Missing required extension",
          requested: fmtIdVer(ext),
          installed: null,
          reason: `Extension '${ext.id}@${ext.version}' requires '${req.id}' (${req.range}), which is missing from the final state.`,
          action: `Keep or install '${req.id}' matching '${req.range}'.`,
        });
      }
      const sat = satisfiesRange(target.version, req.range);
      if (!sat.ok) {
        return makeBlocker({
          code: CONDITION_CODES.INVALID_MANIFEST,
          title: "Invalid SemVer constraint",
          requested: fmtIdVer(ext),
          installed: fmtIdVer(target),
          reason: sat.error,
          action: `Fix the SemVer constraint '${req.range}' in '${ext.id}'.`,
        });
      }
      if (!sat.match) {
        const isBreakingUpgrade = installedMap.has(ext.id) && requestedIds.has(target.id);
        return makeBlocker({
          code: CONDITION_CODES.INCOMPATIBLE_VERSION,
          title: isBreakingUpgrade ? "Incompatible extension upgrade" : "Incompatible extension version",
          requested: isBreakingUpgrade ? fmtIdVer(target) : fmtIdVer(ext),
          installed: isBreakingUpgrade ? fmtIdVer(ext) : fmtIdVer(target),
          reason: `'${ext.id}@${ext.version}' requires '${req.id}' matching '${req.range}', but resolved version is '${target.version}'.`,
          action: isBreakingUpgrade
            ? `Keep '${target.id}@${installedMap.get(target.id)?.version ?? target.version}' or update '${ext.id}' before upgrading '${target.id}'.`
            : `Install a version of '${req.id}' satisfying '${req.range}' or update '${ext.id}'.`,
        });
      }
    }
  }

  // Deterministic topological sort (Kahn's algorithm, lexicographical tie-breaking) for additions/upgrades.
  const inDegree = new Map();
  const dependents = new Map();
  for (const id of toInstallSet) {
    if (!candidateMap.has(id)) continue;
    inDegree.set(id, 0);
    dependents.set(id, []);
  }
  for (const id of toInstallSet) {
    if (!candidateMap.has(id)) continue;
    const node = candidateMap.get(id);
    for (const req of node?.requires ?? []) {
      if (toInstallSet.has(req.id) && candidateMap.has(req.id)) {
        inDegree.set(id, (inDegree.get(id) ?? 0) + 1);
        dependents.get(req.id).push(id);
      }
    }
  }
  const ready = Array.from(inDegree.entries())
    .filter(([, deg]) => deg === 0)
    .map(([id]) => id)
    .sort();
  const installOrder = [];
  while (ready.length > 0) {
    const cur = ready.shift();
    installOrder.push(cur);
    const nexts = dependents.get(cur) ?? [];
    for (const dep of nexts.sort()) {
      const nextDeg = inDegree.get(dep) - 1;
      inDegree.set(dep, nextDeg);
      if (nextDeg === 0) {
        ready.push(dep);
        ready.sort();
      }
    }
  }

  const finalManifests = {};
  for (const id of finalIdsSorted) {
    finalManifests[id] = candidateMap.get(id);
  }

  return {
    ok: true,
    code: null,
    installOrder,
    replacedConflicts: Array.from(replacedConflicts).sort(),
    finalManifests,
    blocker: null,
    errors: [],
    modified: false,
  };
}

/**
 * Format a blocker into actionable human-readable text.
 */
export function formatResolverBlocker(blocker) {
  if (!blocker) return "";
  const lines = [
    `BLOCKED: ${blocker.title || "Extension resolution failed"}`,
    "",
    `Code: ${blocker.code}`,
  ];
  if (blocker.requested) lines.push(`Requested: ${blocker.requested}`);
  if (blocker.installed) lines.push(`Installed: ${blocker.installed}`);
  lines.push("Reason:");
  lines.push(blocker.reason);
  if (blocker.action) {
    lines.push("Action:");
    lines.push(blocker.action);
  }
  lines.push("No files were modified.");
  return lines.join("\n");
}
