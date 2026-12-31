// Single source of truth for SKE 3-axis tier/profile resolution (Node >=18, ESM, zero deps).
// Resolves new `tier` + `profiles[]` alongside legacy `profile` / `preset` / `domainProfile` fields.

export const VALID_TIERS = Object.freeze(["lite", "standard", "strict"]);
export const LEGACY_PROFILE_VALUES = Object.freeze([
  "mvp",
  "production",
  "hackathon",
  "minimal",
  "standard",
  "robotics",
]);
export const LEGACY_PRESET_VALUES = Object.freeze(["minimal", "standard", "robotics"]);
export const LEGACY_DOMAIN_PROFILES = Object.freeze(["default", "robotics"]);

const LEGACY_PROFILE_MAP = Object.freeze({
  minimal: { tier: "lite", profiles: Object.freeze([]) },
  mvp: { tier: "lite", profiles: Object.freeze([]) },
  hackathon: { tier: "lite", profiles: Object.freeze(["hackathon"]) },
  standard: { tier: "standard", profiles: Object.freeze([]) },
  production: { tier: "strict", profiles: Object.freeze([]) },
  robotics: { tier: "standard", profiles: Object.freeze(["robotics"]) },
});

const LEGACY_PRESET_MAP = Object.freeze({
  minimal: { tier: "lite", profiles: Object.freeze([]) },
  standard: { tier: "standard", profiles: Object.freeze([]) },
  robotics: { tier: "standard", profiles: Object.freeze(["robotics"]) },
});

export const TIER_TO_LEGACY_PROFILE = Object.freeze({
  lite: "hackathon",
  standard: "standard",
  strict: "production",
});

export const TIER_TO_LEGACY_PRESET = Object.freeze({
  lite: "minimal",
  standard: "standard",
  strict: "standard",
});

function isPresent(value) {
  return value !== undefined && value !== null;
}

function normalizeStringList(rawList) {
  if (!Array.isArray(rawList)) {
    return { ok: false, error: "Invalid 'profiles': expected an array of non-empty string IDs." };
  }
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    if (typeof item !== "string" || !item.trim()) {
      return { ok: false, error: "Invalid 'profiles' entry: each profile ID must be a non-empty string." };
    }
    const id = item.trim();
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return { ok: true, list: out };
}

/**
 * Parse repeatable or comma-separated `--profile` CLI values into unique non-empty IDs.
 */
export function parseProfileIds(rawValues) {
  const inputs = Array.isArray(rawValues) ? rawValues : [rawValues];
  const seen = new Set();
  const list = [];
  for (const raw of inputs) {
    if (typeof raw !== "string") continue;
    for (const part of raw.split(",")) {
      const id = part.trim();
      if (!id) continue;
      if (!seen.has(id)) {
        seen.add(id);
        list.push(id);
      }
    }
  }
  return list;
}

export function hasRoboticsProfile(profiles = []) {
  return Array.isArray(profiles)
    && profiles.some((id) => id === "robotics" || (typeof id === "string" && id.startsWith("robotics-")));
}

/**
 * Single source of truth for resolving workflow `tier` and lazy-load `profiles[]`.
 * Precedence: explicit `tier`/`profiles` override legacy `profile`/`preset` fields.
 * Fails closed (`{ ok: false, error }`) on unknown or malformed values.
 */
export function resolveTierAndProfiles(config = {}) {
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    return { ok: false, error: "Invalid config: expected a JSON object." };
  }

  const hasTier = isPresent(config.tier);
  const hasProfiles = isPresent(config.profiles);
  const hasProfile = isPresent(config.profile);
  const hasPreset = isPresent(config.preset);
  const hasDomainProfile = isPresent(config.domainProfile);

  if (hasTier && (typeof config.tier !== "string" || !VALID_TIERS.includes(config.tier))) {
    return {
      ok: false,
      error: `Invalid tier '${String(config.tier)}'. Valid tiers: ${VALID_TIERS.join(", ")}.`,
    };
  }

  if (hasProfile && (typeof config.profile !== "string" || !LEGACY_PROFILE_VALUES.includes(config.profile))) {
    return {
      ok: false,
      error: `Invalid legacy profile '${String(config.profile)}'. Valid values: ${LEGACY_PROFILE_VALUES.join(", ")}.`,
    };
  }

  if (hasPreset && (typeof config.preset !== "string" || !LEGACY_PRESET_VALUES.includes(config.preset))) {
    return {
      ok: false,
      error: `Invalid legacy preset '${String(config.preset)}'. Valid values: ${LEGACY_PRESET_VALUES.join(", ")}.`,
    };
  }

  if (hasDomainProfile && (typeof config.domainProfile !== "string" || !LEGACY_DOMAIN_PROFILES.includes(config.domainProfile))) {
    return {
      ok: false,
      error: `Invalid domainProfile '${String(config.domainProfile)}'. Valid values: ${LEGACY_DOMAIN_PROFILES.join(", ")}.`,
    };
  }

  let explicitProfiles = null;
  if (hasProfiles) {
    const norm = normalizeStringList(config.profiles);
    if (!norm.ok) return norm;
    explicitProfiles = norm.list;
  }

  let tier = "standard";
  let derivedProfiles = [];
  let source = "default";

  if (hasTier) {
    tier = config.tier;
    source = "tier";
    if (explicitProfiles === null) {
      if (hasProfile) {
        derivedProfiles = [...LEGACY_PROFILE_MAP[config.profile].profiles];
      } else if (hasPreset) {
        derivedProfiles = [...LEGACY_PRESET_MAP[config.preset].profiles];
      }
    }
  } else if (hasProfile) {
    const mapped = LEGACY_PROFILE_MAP[config.profile];
    tier = mapped.tier;
    derivedProfiles = [...mapped.profiles];
    source = "legacy";
  } else if (hasPreset) {
    const mapped = LEGACY_PRESET_MAP[config.preset];
    tier = mapped.tier;
    derivedProfiles = [...mapped.profiles];
    source = "legacy";
  }

  const profiles = explicitProfiles !== null ? explicitProfiles : derivedProfiles;
  const domainProfile = hasDomainProfile
    ? config.domainProfile
    : (hasRoboticsProfile(profiles) ? "robotics" : "default");

  const legacyProfile = hasProfile ? config.profile : TIER_TO_LEGACY_PROFILE[tier];
  const legacyPreset = hasPreset ? config.preset : (hasRoboticsProfile(profiles) ? "robotics" : TIER_TO_LEGACY_PRESET[tier]);

  return {
    ok: true,
    tier,
    profiles,
    domainProfile,
    legacyProfile,
    legacyPreset,
    source,
  };
}
