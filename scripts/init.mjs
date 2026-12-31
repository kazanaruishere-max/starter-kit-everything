// Selective starter installer for SKE (zero runtime dependencies, ESM).
// Resolves template sources relative to import.meta.url so it works when invoked
// from any working directory or via `npx`/global `bin`.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, parse, resolve, sep } from "node:path";
import { checkSafePathInRoot, readPackageVersion, SKE_PACKAGE_ROOT } from "./fs-safe.mjs";
import { removeManagedExcludeBlock, writeManagedExclude, writeTeamRuntimeGitignore } from "./exclude.mjs";
import { loadCoreInstructions, renderTarget } from "./adapters/renderer.mjs";
import {
  hasRoboticsProfile,
  resolveTierAndProfiles,
  TIER_TO_LEGACY_PRESET,
  TIER_TO_LEGACY_PROFILE,
  VALID_TIERS,
} from "./tier-config.mjs";

export { SKE_PACKAGE_ROOT, VALID_TIERS };

export const VALID_PROFILES = Object.freeze(["hackathon", "standard", "robotics"]);
export const VALID_PRESETS = Object.freeze(["minimal", "standard", "robotics"]);
export const VALID_MODES = Object.freeze(["local", "team"]);
export const MANIFEST_REL = ".ske/state/managed-manifest.json";

const PRESET_TO_PROFILE = Object.freeze({
  minimal: "hackathon",
  standard: "standard",
  robotics: "robotics",
});

const PROFILE_TO_PRESET = Object.freeze({
  hackathon: "minimal",
  standard: "standard",
  robotics: "robotics",
});

export const TASK_PACKET_EXAMPLE_REL = "docs/project/task-packet.example.json";
export const ADR_STACK_TEMPLATE_REL = "docs/project/adr-stack-template.md";
export const DIAGRAM_TEMPLATE_REL = "docs/project/diagram-template.md";

export function resolveProfileAndPreset({ profile = null, preset = null } = {}) {
  const hasProfile = profile !== null && profile !== undefined;
  const hasPreset = preset !== null && preset !== undefined;

  if (hasProfile && !VALID_PROFILES.includes(profile)) {
    return {
      ok: false,
      conflict: false,
      error: `Invalid profile '${profile}'. Valid profiles: ${VALID_PROFILES.join(", ")}.`,
    };
  }
  if (hasPreset && !VALID_PRESETS.includes(preset)) {
    return {
      ok: false,
      conflict: false,
      error: `Invalid preset '${preset}'. Valid presets: ${VALID_PRESETS.join(", ")}.`,
    };
  }

  if (hasProfile && hasPreset) {
    const mappedProfile = PRESET_TO_PROFILE[preset];
    if (mappedProfile !== profile) {
      return {
        ok: false,
        conflict: true,
        error: `Conflicting options: --profile '${profile}' conflicts with --preset '${preset}' (which maps to profile '${mappedProfile}'). Pass only --profile.`,
      };
    }
    return { ok: true, profile, preset };
  }

  if (hasProfile) {
    return { ok: true, profile, preset: PROFILE_TO_PRESET[profile] };
  }
  if (hasPreset) {
    return { ok: true, profile: PRESET_TO_PROFILE[preset], preset };
  }
  return { ok: true, profile: "standard", preset: "standard" };
}

export const BASE_PROJECT_FILES = Object.freeze([
  "AGENTS.md",
  "GEMINI.md",
  "VERIFY.md",
  ".handoff/STATE.md",
  ".handoff/DISCOVERY.md",
  "ske.config.json",
  ADR_STACK_TEMPLATE_REL,
]);

export const TEAM_RUNTIME_ENTRIES = Object.freeze([
  ".ske/",
  ".handoff/STATE.md",
]);

export const OPERATOR_OWNED_STARTER_FILES = Object.freeze([
  ".handoff/DISCOVERY.md",
  ".handoff/STATE.md",
  "VERIFY.md",
  "ske.config.json",
]);

export const BROWNFIELD_PROTECTED_FILES = Object.freeze([
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  "VERIFY.md",
]);

function isSkeGeneratedGovernanceFile(rel, destPath, existingManifest) {
  if (existingManifest?.files?.[rel]) return true;
  if (!existsSync(destPath)) return false;
  try {
    const content = readFileSync(destPath, "utf8");
    return content.includes("<!-- ske-generated:") || content.includes("SKE Verification Contract");
  } catch {
    return false;
  }
}

export function sha256Content(content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), "utf8");
  const isText = buf.includes(0) === false;
  const data = isText ? buf.toString("utf8").replace(/\r\n/g, "\n") : buf;
  return createHash("sha256").update(data).digest("hex");
}

export function getFileOwnership(rel) {
  const norm = String(rel).replace(/\\/g, "/");
  return OPERATOR_OWNED_STARTER_FILES.includes(norm) ? "operator-owned" : "ske-managed";
}

export function getRequiredProjectFiles(presetOrProfile) {
  if (presetOrProfile === "standard" || presetOrProfile === "robotics") {
    return [
      ...BASE_PROJECT_FILES,
      "docs/project/task-packet-template.md",
      TASK_PACKET_EXAMPLE_REL,
      DIAGRAM_TEMPLATE_REL,
    ];
  }
  return [...BASE_PROJECT_FILES];
}

export function computeExcludeEntries(presetOrProfile, { includeClaudeMd = false } = {}) {
  const entries = [
    "AGENTS.md",
    "GEMINI.md",
    "VERIFY.md",
    "ske.config.json",
    ".handoff/",
    ".ske/",
    ADR_STACK_TEMPLATE_REL,
  ];
  if (presetOrProfile === "standard" || presetOrProfile === "robotics") {
    entries.push("docs/project/task-packet-template.md");
    entries.push(TASK_PACKET_EXAMPLE_REL);
    entries.push(DIAGRAM_TEMPLATE_REL);
  }
  if (includeClaudeMd) {
    entries.push("CLAUDE.md");
  }
  return entries;
}

export function writeFileAtomic(dest, content) {
  const dir = dirname(dest);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.ske-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  try {
    if (Buffer.isBuffer(content)) {
      writeFileSync(tmp, content);
    } else {
      writeFileSync(tmp, content, "utf8");
    }
    renameSync(tmp, dest);
  } catch (err) {
    try {
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw err;
  }
}

function buildStarterState(preset, profile = "standard", tier = null, profiles = []) {
  const resolvedTier = tier ?? resolveTierAndProfiles({ profile, preset }).tier ?? "standard";
  const lines = [
    "# SKE State",
    "",
    "> The only mandatory read at session start. Keep <= 60 lines.",
    "",
    "- Updated: TBD",
    "- Project: TBD",
    "- Phase: Discovery",
    `- Tier: ${resolvedTier}`,
    `- Profile: ${profile}`,
    `- Preset: ${preset}`,
  ];
  if (profiles.length > 0) {
    lines.push(`- Profiles: ${profiles.join(", ")}`);
  }
  lines.push(
    "- Mode: active (`steered: false`) / `active_task: null`",
    "- Active task: none",
    "- Task packet: none",
    "",
    "## Done",
    "- Initialized SKE starter files.",
    "",
    "## In Progress",
    "- Complete `.handoff/DISCOVERY.md` before implementation.",
    "",
    "## Next",
    "- Run `ske preflight` to verify no `HIGH` discovery item is open.",
    "",
    "## Blockers",
    "- none",
    "",
    "## Open Questions",
    "- See `.handoff/DISCOVERY.md`.",
    "",
  );
  return lines.join("\n");
}

function buildStarterConfig(preset, mode = "local", profile = "standard", tier = null, profiles = null) {
  const resolved = resolveTierAndProfiles({
    ...(tier !== null ? { tier } : {}),
    ...(profiles !== null ? { profiles } : {}),
    profile,
    preset,
  });
  const finalTier = resolved.ok ? resolved.tier : "standard";
  const finalProfiles = resolved.ok ? resolved.profiles : [];
  const isStandardOrAbove = finalTier === "standard" || finalTier === "strict";
  const isRobotics = hasRoboticsProfile(finalProfiles) || profile === "robotics";
  const warnAllowed = finalTier === "lite" && mode === "local";
  return `${JSON.stringify(
    {
      version: 1,
      mode,
      tier: finalTier,
      profiles: finalProfiles,
      profile,
      steered: false,
      preset,
      domainProfile: isRobotics ? "robotics" : "default",
      features: {
        guard: true,
        secretScan: true,
        preflight: true,
        audit: isStandardOrAbove,
        e2e: isStandardOrAbove,
      },
      language: {
        canonical: "en",
        operator: "auto",
      },
      budget: {
        alwaysLoadedMaxTokens: 2000,
        agentsMaxLines: 100,
        adapterMaxLines: 20,
        stateMaxLines: 60,
        handoffMaxLines: 80,
        taskPacketMaxLines: 40,
      },
      gates: {
        evidenceRequired: true,
        tbdVerifyBlockedInProduction: true,
        secretScanRequired: true,
        ciRequiredInProduction: isStandardOrAbove,
        protectedBranchPolicy: warnAllowed ? "warn" : "block",
      },
      upgrade: {
        sourceRef: "upstream/main",
        operatorOwned: [...OPERATOR_OWNED_STARTER_FILES],
      },
    },
    null,
    2,
  )}\n`;
}

function buildFilePlan(preset, skeRoot, mode = "local", profile = "standard", tier = null, profiles = []) {
  const readTemplate = (rel) => {
    const full = join(skeRoot, rel);
    if (!existsSync(full)) {
      throw new Error(`Missing SKE starter template: ${rel} (expected at ${full})`);
    }
    return readFileSync(full, "utf8");
  };

  const instr = loadCoreInstructions(skeRoot);
  const agentsContent = renderTarget("agents-core", instr, { adapterId: "agents-core" });
  const geminiContent = renderTarget("gemini-pointer", instr, { adapterId: "gemini-antigravity" });
  const resolvedTier = tier ?? (resolveTierAndProfiles({ profile, preset }).tier ?? "standard");

  const plan = [
    { rel: "AGENTS.md", content: agentsContent, templateRel: "AGENTS.md" },
    { rel: "GEMINI.md", content: geminiContent, templateRel: "GEMINI.md" },
    { rel: "VERIFY.md", content: readTemplate("VERIFY.md"), templateRel: "VERIFY.md" },
    { rel: ".handoff/STATE.md", content: buildStarterState(preset, profile, resolvedTier, profiles), templateRel: null },
    { rel: ".handoff/DISCOVERY.md", content: readTemplate("docs/project/discovery-template.md"), templateRel: "docs/project/discovery-template.md" },
    { rel: "ske.config.json", content: buildStarterConfig(preset, mode, profile, resolvedTier, profiles), templateRel: null },
    { rel: ADR_STACK_TEMPLATE_REL, content: readTemplate(ADR_STACK_TEMPLATE_REL), templateRel: ADR_STACK_TEMPLATE_REL },
  ];

  if (resolvedTier === "standard" || resolvedTier === "strict" || profile === "standard" || profile === "robotics") {
    plan.push({
      rel: "docs/project/task-packet-template.md",
      content: readTemplate("docs/project/task-packet-template.md"),
      templateRel: "docs/project/task-packet-template.md",
    });
    plan.push({
      rel: TASK_PACKET_EXAMPLE_REL,
      content: readTemplate(TASK_PACKET_EXAMPLE_REL),
      templateRel: TASK_PACKET_EXAMPLE_REL,
    });
    plan.push({
      rel: DIAGRAM_TEMPLATE_REL,
      content: readTemplate(DIAGRAM_TEMPLATE_REL),
      templateRel: DIAGRAM_TEMPLATE_REL,
    });
  }

  return plan;
}

function readExistingManifest(targetDir) {
  const full = join(targetDir, ...MANIFEST_REL.split("/"));
  if (!existsSync(full)) return null;
  try {
    const parsed = JSON.parse(readFileSync(full, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function toPosix(p) {
  return p.split(sep).join("/");
}

function detectBaseCommitHint(targetDir, mode = "local") {
  if (!existsSync(targetDir)) return null;
  const inRepo = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: targetDir, encoding: "utf8" });
  if (inRepo.status !== 0 || inRepo.stdout.trim() !== "true") {
    if (mode === "local") {
      return "Not a git repo yet. Run `git init` then `ske sync` (to move `.ske/state/exclude-pending.json` into `.git/info/exclude`) before `git add .`, initial commit, and `git checkout -b feat/<name>`.";
    }
    return "Not a git repo yet. Create a baseline commit (`baseCommit`) and a feature branch before editing code (e.g. `git init && git add . && git commit -m \"chore: initial commit\" && git checkout -b feat/<name>`).";
  }
  const hasHead = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: targetDir, encoding: "utf8" });
  if (hasHead.status !== 0) {
    return "Git repo has no HEAD commit yet. Create a baseline commit (`baseCommit`) and a feature branch before editing code (e.g. `git add . && git commit -m \"chore: initial commit\" && git checkout -b feat/<name>`).";
  }
  return null;
}

export function initProject(targetDir = process.cwd(), options = {}) {
  const hasTierOption = options.tier !== null && options.tier !== undefined;
  const resolvedProfilePreset = hasTierOption
    ? { ok: true, profile: null, preset: null }
    : resolveProfileAndPreset({
      profile: options.profile ?? null,
      preset: options.preset ?? null,
    });
  const mode = options.mode ?? "local";
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const cleanExclude = Boolean(options.cleanExclude);
  const skeRoot = options.skeRoot ? resolve(options.skeRoot) : SKE_PACKAGE_ROOT;
  const rawTarget = String(targetDir ?? "");
  const fallbackProfile = options.profile ?? "standard";
  const fallbackPreset = options.preset ?? "standard";
  const fallbackTier = hasTierOption ? options.tier : null;
  if (!rawTarget.trim() || rawTarget.includes("\0")) {
    return {
      ok: false,
      error: "Invalid target directory path: must be a non-empty path without NUL characters.",
      profile: fallbackProfile,
      preset: fallbackPreset,
      mode,
      targetDir: rawTarget,
      dryRun,
      created: [],
      skipped: [],
      overwritten: [],
      warnings: [],
    };
  }
  const resolvedTarget = resolve(rawTarget);

  if (cleanExclude) {
    const cleanRes = removeManagedExcludeBlock(resolvedTarget, { dryRun });
    if (!cleanRes.ok) {
      return {
        ok: false,
        error: cleanRes.error,
        profile: fallbackProfile,
        preset: fallbackPreset,
        mode,
        targetDir: resolvedTarget,
        dryRun,
        cleanExclude: true,
        created: [],
        skipped: [],
        overwritten: [],
        warnings: [],
      };
    }
    return {
      ok: true,
      profile: fallbackProfile,
      preset: fallbackPreset,
      mode,
      targetDir: resolvedTarget,
      dryRun,
      cleanExclude: true,
      excludeRemoved: cleanRes.removed,
      pendingRemoved: cleanRes.pendingRemoved,
      excludePath: cleanRes.excludePath,
      created: [],
      skipped: [],
      overwritten: [],
      warnings: [],
    };
  }

  if (!resolvedProfilePreset.ok) {
    return {
      ok: false,
      conflict: resolvedProfilePreset.conflict,
      error: resolvedProfilePreset.error,
      profile: fallbackProfile,
      preset: fallbackPreset,
      mode,
      targetDir: resolvedTarget,
      dryRun,
      created: [],
      skipped: [],
      overwritten: [],
      warnings: [],
    };
  }

  let profile;
  let preset;
  let tier;
  let profiles = [];
  if (hasTierOption) {
    const resolvedTier = resolveTierAndProfiles({
      tier: options.tier,
      ...(options.profiles !== undefined && options.profiles !== null ? { profiles: options.profiles } : {}),
    });
    if (!resolvedTier.ok) {
      return {
        ok: false,
        conflict: false,
        error: resolvedTier.error,
        tier: fallbackTier,
        profile: fallbackProfile,
        preset: fallbackPreset,
        mode,
        targetDir: resolvedTarget,
        dryRun,
        created: [],
        skipped: [],
        overwritten: [],
        warnings: [],
      };
    }
    tier = resolvedTier.tier;
    profiles = resolvedTier.profiles;
    profile = TIER_TO_LEGACY_PROFILE[tier];
    preset = hasRoboticsProfile(profiles) ? "robotics" : TIER_TO_LEGACY_PRESET[tier];
  } else {
    profile = resolvedProfilePreset.profile;
    preset = resolvedProfilePreset.preset;
    const mapped = resolveTierAndProfiles({ profile, preset });
    tier = mapped.ok ? mapped.tier : "standard";
    profiles = mapped.ok ? mapped.profiles : [];
  }

  if (!VALID_MODES.includes(mode)) {
    return {
      ok: false,
      error: `Invalid mode '${mode}'. Valid modes: ${VALID_MODES.join(", ")}.`,
      profile,
      preset,
      mode,
      targetDir: resolvedTarget,
      dryRun,
      created: [],
      skipped: [],
      overwritten: [],
      warnings: [],
    };
  }

  if (resolvedTarget === skeRoot || resolvedTarget === parse(resolvedTarget).root) {
    return {
      ok: false,
      error: `Refusing to initialize into '${resolvedTarget}': target must not be the SKE package root or a filesystem root.`,
      profile,
      preset,
      mode,
      targetDir: resolvedTarget,
      dryRun,
      created: [],
      skipped: [],
      overwritten: [],
      warnings: [],
    };
  }

  if (existsSync(resolvedTarget)) {
    try {
      if (!statSync(resolvedTarget).isDirectory()) {
        return {
          ok: false,
          error: `Target path '${resolvedTarget}' exists and is not a directory. Pass a directory path instead.`,
          profile,
          preset,
          mode,
          targetDir: resolvedTarget,
          dryRun,
          created: [],
          skipped: [],
          overwritten: [],
          warnings: [],
        };
      }
    } catch (err) {
      return {
        ok: false,
        error: `Cannot access target directory '${resolvedTarget}': ${err.message}.`,
        profile,
        preset,
        mode,
        targetDir: resolvedTarget,
        dryRun,
        created: [],
        skipped: [],
        overwritten: [],
        warnings: [],
      };
    }
  }

  const plan = buildFilePlan(preset, skeRoot, mode, profile, tier, profiles);
  const existingManifest = readExistingManifest(resolvedTarget);
  const created = [];
  const skipped = [];
  const overwritten = [];
  const preservedCustom = [];
  const proposed = [];
  const warnings = [];
  const manifestFiles = {};

  for (const item of plan) {
    const dest = join(resolvedTarget, ...item.rel.split("/"));
    const rel = toPosix(item.rel);
    const safety = checkSafePathInRoot(resolvedTarget, rel);
    if (!safety.ok) {
      return {
        ok: false,
        error: `Refusing to write '${rel}': path resolves via symlink outside target '${resolvedTarget}'.`,
        preset,
        mode,
        targetDir: resolvedTarget,
        dryRun,
        created,
        skipped,
        overwritten,
        warnings,
      };
    }
    const exists = existsSync(dest);

    if (exists && !force) {
      skipped.push(rel);
      const isBrownfieldGovernance = BROWNFIELD_PROTECTED_FILES.includes(rel);
      if (isBrownfieldGovernance && !isSkeGeneratedGovernanceFile(rel, dest, existingManifest)) {
        preservedCustom.push(rel);
        const proposedRel = `.ske/proposed/${rel}`;
        if (!dryRun) {
          const proposedDest = join(resolvedTarget, ...proposedRel.split("/"));
          writeFileAtomic(proposedDest, item.content);
        }
        proposed.push(proposedRel);
        warnings.push(
          `Preserved custom brownfield file '${rel}' (not SKE-generated). Review merge suggestion at '${proposedRel}' or re-run with --force to overwrite.`,
        );
      }
      const prevEntry = existingManifest?.files?.[rel];
      if (prevEntry && typeof prevEntry.sha256 === "string") {
        manifestFiles[rel] = {
          sha256: prevEntry.sha256,
          ownership: prevEntry.ownership ?? getFileOwnership(rel),
          templateRel: prevEntry.templateRel !== undefined ? prevEntry.templateRel : item.templateRel,
        };
      } else {
        manifestFiles[rel] = {
          sha256: sha256Content(readFileSync(dest)),
          ownership: getFileOwnership(rel),
          templateRel: item.templateRel,
        };
      }
      continue;
    }

    if (!dryRun) {
      try {
        writeFileAtomic(dest, item.content);
      } catch (err) {
        return {
          ok: false,
          error: `Failed to write '${rel}' in '${resolvedTarget}': ${err.message}.`,
          preset,
          mode,
          targetDir: resolvedTarget,
          dryRun,
          created,
          skipped,
          overwritten,
          warnings,
        };
      }
    }

    manifestFiles[rel] = {
      sha256: sha256Content(item.content),
      ownership: getFileOwnership(rel),
      templateRel: item.templateRel,
    };

    if (exists) {
      overwritten.push(rel);
    } else {
      created.push(rel);
    }
  }

  // Detect custom CLAUDE.md even though init does not generate CLAUDE.md directly.
  if (!force) {
    const claudeDest = join(resolvedTarget, "CLAUDE.md");
    if (existsSync(claudeDest) && !isSkeGeneratedGovernanceFile("CLAUDE.md", claudeDest, existingManifest)) {
      preservedCustom.push("CLAUDE.md");
      warnings.push("Preserved custom brownfield file 'CLAUDE.md' (not SKE-generated). Merge SKE pointers manually if needed.");
    }
  }

  let excludeResult = null;
  let gitignoreResult = null;
  if (mode === "local") {
    const includeClaudeMd = created.includes("CLAUDE.md") || overwritten.includes("CLAUDE.md") || existsSync(join(resolvedTarget, "CLAUDE.md"));
    const excludeEntries = computeExcludeEntries(preset, { includeClaudeMd });
    excludeResult = writeManagedExclude(resolvedTarget, excludeEntries, { dryRun });
    if (!excludeResult.ok) {
      return {
        ok: false,
        error: excludeResult.error,
        preset,
        mode,
        targetDir: resolvedTarget,
        dryRun,
        created,
        skipped,
        overwritten,
        warnings,
      };
    }
    if (excludeResult.warning) warnings.push(excludeResult.warning);
  } else {
    gitignoreResult = writeTeamRuntimeGitignore(resolvedTarget, TEAM_RUNTIME_ENTRIES, { dryRun });
    if (!gitignoreResult.ok) {
      return {
        ok: false,
        error: gitignoreResult.error,
        preset,
        mode,
        targetDir: resolvedTarget,
        dryRun,
        created,
        skipped,
        overwritten,
        warnings,
      };
    }
    // Switching from local -> team with --force cleans any leftover SKE-MANAGED block safely.
    if (force) {
      const cleanup = removeManagedExcludeBlock(resolvedTarget, { dryRun });
      if (!cleanup.ok) {
        warnings.push(`Could not clean previous local exclude block: ${cleanup.error}`);
      } else if (cleanup.removed || cleanup.pendingRemoved) {
        excludeResult = { action: "cleaned", removed: cleanup.removed, pendingRemoved: cleanup.pendingRemoved, excludePath: cleanup.excludePath };
      }
    }
  }

  if (!dryRun) {
    const manifestPayload = {
      version: 1,
      skeVersion: readPackageVersion(skeRoot),
      mode,
      tier,
      profiles,
      profile,
      preset,
      generatedAt: new Date().toISOString(),
      files: manifestFiles,
    };
    const manifestDest = join(resolvedTarget, ...MANIFEST_REL.split("/"));
    writeFileAtomic(manifestDest, `${JSON.stringify(manifestPayload, null, 2)}\n`);
  }

  const hints = [];
  const baseCommitHint = detectBaseCommitHint(resolvedTarget, mode);
  if (baseCommitHint) hints.push(baseCommitHint);

  return {
    ok: true,
    tier,
    profiles,
    profile,
    preset,
    mode,
    targetDir: resolvedTarget,
    dryRun,
    created,
    skipped,
    overwritten,
    preservedCustom,
    proposed,
    manifestPath: MANIFEST_REL,
    exclude: excludeResult,
    gitignore: gitignoreResult,
    warnings,
    hints,
  };
}

export function formatInitReport(result) {
  if (!result.ok) {
    return `init ERROR: ${result.error}`;
  }
  const modeLabel = result.dryRun ? " (dry-run)" : "";
  if (result.cleanExclude) {
    return [
      `init --clean-exclude${modeLabel}: target=${result.targetDir}`,
      `  exclude removed: ${result.excludeRemoved ? "yes" : "no"}`,
      `  pending removed: ${result.pendingRemoved ? "yes" : "no"}`,
    ].join("\n");
  }
  const tierPart = result.tier ? ` tier=${result.tier}` : "";
  const profilesPart = result.profiles?.length ? ` profiles=${result.profiles.join(",")}` : "";
  const lines = [
    `init${modeLabel}: mode=${result.mode}${tierPart}${profilesPart} profile=${result.profile ?? result.preset} preset=${result.preset} target=${result.targetDir}`,
    `  created: ${result.created.length ? result.created.join(", ") : "(none)"}`,
    `  overwritten: ${result.overwritten.length ? result.overwritten.join(", ") : "(none)"}`,
    `  skipped: ${result.skipped.length ? result.skipped.join(", ") : "(none)"}`,
    ...(result.preservedCustom?.length ? [`  preserved custom: ${result.preservedCustom.join(", ")}`] : []),
    `  manifest: ${result.manifestPath}`,
  ];
  if (result.exclude) {
    if (result.exclude.pending) {
      lines.push(`  exclude: pending (${result.exclude.entries?.length ?? 0} entries saved to .ske/state/exclude-pending.json)`);
    } else if (result.exclude.action === "cleaned") {
      lines.push("  exclude: cleaned previous local SKE-MANAGED block");
    } else {
      lines.push(`  exclude: ${result.exclude.action} (${result.exclude.excludePath})`);
      if (result.exclude.skippedTracked?.length > 0) {
        lines.push(`  exclude skipped (already tracked in git): ${result.exclude.skippedTracked.join(", ")}`);
      }
    }
  }
  if (result.gitignore) {
    lines.push(`  gitignore (team runtime): ${result.gitignore.action}`);
  }
  for (const w of result.warnings ?? []) {
    lines.push(`  WARNING: ${w}`);
  }
  for (const h of result.hints ?? []) {
    lines.push(`  HINT: ${h}`);
  }
  return lines.join("\n");
}
