// Single source of truth for SKE workflow tier and config resolution (Node >=18, ESM, zero deps).
// Supports canonical `tier` ("lite" | "standard" | "strict") and emits migration warnings
// when legacy fields (`profile`, `profiles`, `preset`, `stackPreset`, `domainProfile`) are present.

export const VALID_TIERS = Object.freeze(["lite", "standard", "strict"]);
export const LEGACY_CONFIG_FIELDS = Object.freeze([
  "profile",
  "profiles",
  "preset",
  "stackPreset",
  "domainProfile",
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
