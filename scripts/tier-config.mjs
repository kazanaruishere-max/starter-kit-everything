// Single source of truth for SKE workflow tier and config resolution (Node >=18, ESM, zero deps).
// Supports canonical `tier` ("lite" | "standard" | "strict") and emits migration warnings
// when legacy fields (`profile`, `profiles`, `preset`, `stackPreset`, `domainProfile`) are present.

import { isAbsolute } from "node:path";
import { checkSafePathInRoot, toPosix } from "./fs-safe.mjs";

export const VALID_TIERS = Object.freeze(["lite", "standard", "strict"]);
export const LEGACY_CONFIG_FIELDS = Object.freeze([
  "profile",
  "profiles",
  "preset",
  "stackPreset",
  "domainProfile",
]);
export const KNOWN_TOP_LEVEL_CONFIG_FIELDS = Object.freeze([
  "$schema",
  "version",
  "tier",
  "mode",
  "steered",
  "features",
  "language",
  "budget",
  "gates",
  "commands",
  "customRiskPaths",
  "customGates",
  "mcp",
  "upgrade",
]);

const LEGACY_PROFILE_TO_TIER = Object.freeze({
  minimal: "lite",
  mvp: "lite",
  hackathon: "lite",
  standard: "standard",
  production: "strict",
  robotics: "standard",
});

const LEGACY_PRESET_TO_TIER = Object.freeze({
  minimal: "lite",
  standard: "standard",
  robotics: "standard",
});

function isPresent(value) {
  return value !== undefined && value !== null;
}

export function detectLegacyConfigFields(config = {}) {
  if (config === null || typeof config !== "object" || Array.isArray(config)) return [];
  return LEGACY_CONFIG_FIELDS.filter((field) => field in config && isPresent(config[field]));
}

export function formatLegacyMigrationWarning(legacyFields = []) {
  if (!Array.isArray(legacyFields) || legacyFields.length === 0) return null;
  return `Deprecated ske.config.json field(s): ${legacyFields.join(", ")}. Use canonical 'tier' ("lite" | "standard" | "strict"), 'mode' ("local" | "team"), and 'customRiskPaths' instead.`;
}

export function detectUnknownConfigFields(config = {}) {
  if (config === null || typeof config !== "object" || Array.isArray(config)) return [];
  const known = new Set([...KNOWN_TOP_LEVEL_CONFIG_FIELDS, ...LEGACY_CONFIG_FIELDS]);
  return Object.keys(config)
    .filter((key) => !known.has(key))
    .sort();
}

export function formatUnknownConfigFieldsWarning(unknownFields = []) {
  if (!Array.isArray(unknownFields) || unknownFields.length === 0) return null;
  return `Unknown top-level field(s) in ske.config.json: ${unknownFields.join(", ")}. Check for typos or remove unrecognized keys.`;
}

function isCaseInsensitiveOs() {
  return process.platform === "win32" || process.platform === "darwin";
}

function validateRiskPatternList(root, rawList, label) {
  const errors = [];
  const warnings = [];
  const normalized = [];
  const seen = new Set();
  const caseInsensitive = isCaseInsensitiveOs();

  if (rawList === undefined || rawList === null) {
    return { normalized, errors, warnings };
  }
  if (!Array.isArray(rawList)) {
    errors.push(`'${label}' must be an array of repository-relative glob strings.`);
    return { normalized, errors, warnings };
  }

  const rawItems = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const raw = rawList[i];
    if (typeof raw !== "string" || !raw.trim()) {
      errors.push(`'${label}[${i}]' must be a non-empty string.`);
      continue;
    }
    const norm = toPosix(raw.trim()).replace(/^\.\//, "").replace(/\/+/g, "/");
    if (norm.includes("\0")) {
      errors.push(`'${label}[${i}]' contains invalid NUL character.`);
      continue;
    }
    if (isAbsolute(raw.trim()) || norm.startsWith("/") || /^[A-Za-z]:\//.test(norm) || norm.startsWith("//")) {
      errors.push(`'${label}[${i}]' ('${raw}') must be repository-relative, not an absolute path.`);
      continue;
    }
    if (norm.split("/").includes("..")) {
      errors.push(`'${label}[${i}]' ('${raw}') must not contain '..' path traversal.`);
      continue;
    }
    // Validate static (non-glob) prefix for symlink escape via checkSafePathInRoot.
    const segments = norm.split("/");
    const staticSegments = [];
    for (const seg of segments) {
      if (/[*?]/.test(seg)) break;
      staticSegments.push(seg);
    }
    const prefix = staticSegments.join("/");
    if (root && prefix) {
      const safety = checkSafePathInRoot(root, prefix, {
        allowAbsoluteInside: false,
        mustExist: false,
        rejectSymlink: true,
      });
      if (!safety.ok) {
        errors.push(`'${label}[${i}]' ('${raw}') failed path safety check: ${safety.error}`);
        continue;
      }
    }
    rawItems.push(norm);
  }

  const dirStarPrefixes = rawItems
    .filter((p) => p.endsWith("/**"))
    .map((p) => {
      const base = p.slice(0, -3);
      return caseInsensitive ? base.toLowerCase() : base;
    });

  for (const norm of rawItems) {
    const key = caseInsensitive ? norm.toLowerCase() : norm;
    if (seen.has(key)) {
      warnings.push(`Deduplicated duplicate pattern '${norm}' in '${label}'.`);
      continue;
    }
    const coveredBy = dirStarPrefixes.find(
      (base) => key !== `${base}/**` && (key === base || key.startsWith(`${base}/`)),
    );
    if (coveredBy) {
      warnings.push(`Deduplicated overlapping pattern '${norm}' in '${label}' (covered by '${coveredBy}/**').`);
      continue;
    }
    seen.add(key);
    normalized.push(norm);
  }

  return { normalized, errors, warnings };
}

export function validateCustomRiskPaths(root, customRiskPaths) {
  if (customRiskPaths === undefined || customRiskPaths === null) {
    return { ok: true, normalized: { tierC: [], tierD: [] }, errors: [], warnings: [] };
  }
  if (typeof customRiskPaths !== "object" || Array.isArray(customRiskPaths)) {
    return {
      ok: false,
      normalized: { tierC: [], tierD: [] },
      errors: ["'customRiskPaths' must be an object with optional 'tierC' and 'tierD' arrays."],
      warnings: [],
    };
  }
  const cRes = validateRiskPatternList(root, customRiskPaths.tierC, "customRiskPaths.tierC");
  const dRes = validateRiskPatternList(root, customRiskPaths.tierD, "customRiskPaths.tierD");
  const errors = [...cRes.errors, ...dRes.errors];
  const warnings = [...cRes.warnings, ...dRes.warnings];
  return {
    ok: errors.length === 0,
    normalized: { tierC: cRes.normalized, tierD: dRes.normalized },
    errors,
    warnings,
  };
}

/**
 * Resolve workflow `tier` from `ske.config.json`.
 * Precedence: explicit `tier` overrides any legacy `profile`/`preset` field.
 * Emits `legacyFields` + `warning` without crashing when legacy configs are encountered.
 */
export function resolveTier(config = {}) {
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    return { ok: false, error: "Invalid config: expected a JSON object.", legacyFields: [], warning: null };
  }

  const legacyFields = detectLegacyConfigFields(config);
  const warning = formatLegacyMigrationWarning(legacyFields);
  const hasTier = isPresent(config.tier);

  if (hasTier) {
    if (typeof config.tier !== "string" || !VALID_TIERS.includes(config.tier)) {
      return {
        ok: false,
        error: `Invalid tier '${String(config.tier)}'. Valid tiers: ${VALID_TIERS.join(", ")}.`,
        legacyFields,
        warning,
      };
    }
    return { ok: true, tier: config.tier, source: "tier", legacyFields, warning };
  }

  if (isPresent(config.profile) && typeof config.profile === "string" && LEGACY_PROFILE_TO_TIER[config.profile]) {
    return { ok: true, tier: LEGACY_PROFILE_TO_TIER[config.profile], source: "legacy", legacyFields, warning };
  }

  if (isPresent(config.preset) && typeof config.preset === "string" && LEGACY_PRESET_TO_TIER[config.preset]) {
    return { ok: true, tier: LEGACY_PRESET_TO_TIER[config.preset], source: "legacy", legacyFields, warning };
  }

  return { ok: true, tier: "standard", source: "default", legacyFields, warning };
}
