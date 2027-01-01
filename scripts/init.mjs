// Selective starter installer for SKE (zero runtime dependencies, ESM).
// Resolves template sources relative to import.meta.url so it works when invoked
// from any working directory or via `npx`/global `bin`.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, parse, resolve, sep } from "node:path";
import { checkSafePathInRoot, readPackageVersion, SKE_PACKAGE_ROOT } from "./fs-safe.mjs";
import { removeManagedExcludeBlock, writeManagedExclude, writeTeamRuntimeGitignore } from "./exclude.mjs";
import { loadCoreInstructions, renderTarget } from "./adapters/renderer.mjs";
import {
  ADR_STACK_TEMPLATE_REL,
  BASE_PROJECT_FILES,
  computeExcludeEntries,
  DEFAULT_OPERATOR_OWNED,
  DIAGRAM_TEMPLATE_REL,
  getFileOwnership,
  getRequiredProjectFiles,
  MANIFEST_REL,
  OPERATOR_OWNED_STARTER_FILES,
  sha256Content,
  TASK_PACKET_EXAMPLE_REL,
  VALID_MODES,
  VALID_TIERS,
  writeFileAtomic,
} from "./io-utils.mjs";
import { resolveTier } from "./tier-config.mjs";

export {
  ADR_STACK_TEMPLATE_REL,
  BASE_PROJECT_FILES,
  computeExcludeEntries,
  DEFAULT_OPERATOR_OWNED,
  DIAGRAM_TEMPLATE_REL,
  getFileOwnership,
  getRequiredProjectFiles,
  MANIFEST_REL,
  OPERATOR_OWNED_STARTER_FILES,
  sha256Content,
  SKE_PACKAGE_ROOT,
  TASK_PACKET_EXAMPLE_REL,
  VALID_MODES,
  VALID_TIERS,
  writeFileAtomic,
};

export const TEAM_RUNTIME_ENTRIES = Object.freeze([
  ".ske/",
  ".handoff/STATE.md",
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

function buildStarterState(tier = "standard") {
  const lines = [
    "# SKE State",
    "",
    "> The only mandatory read at session start. Keep <= 60 lines.",
    "",
    "- Updated: TBD",
    "- Project: TBD",
    "- Phase: Discovery",
    `- Tier: ${tier}`,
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
  ];
  return lines.join("\n");
}

function buildStarterConfig(tier = "standard", mode = "local") {
  const isStandardOrAbove = tier === "standard" || tier === "strict";
  const warnAllowed = tier === "lite" && mode === "local";
  return `${JSON.stringify(
    {
      version: 1,
      tier,
      mode,
      steered: false,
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
      commands: {
        test: null,
        lint: null,
        typecheck: null,
        build: null,
        verify: null,
      },
      customRiskPaths: {
        tierC: [],
        tierD: [],
      },
      customGates: [],
      upgrade: {
        sourceRef: "upstream/main",
        operatorOwned: [...DEFAULT_OPERATOR_OWNED],
      },
    },
    null,
    2,
  )}\n`;
}

function buildFilePlan(skeRoot, mode = "local", tier = "standard") {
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

  const plan = [
    { rel: "AGENTS.md", content: agentsContent, templateRel: "AGENTS.md" },
    { rel: "GEMINI.md", content: geminiContent, templateRel: "GEMINI.md" },
    { rel: "VERIFY.md", content: readTemplate("VERIFY.md"), templateRel: "VERIFY.md" },
    { rel: ".handoff/STATE.md", content: buildStarterState(tier), templateRel: null },
    { rel: ".handoff/DISCOVERY.md", content: readTemplate("docs/project/discovery-template.md"), templateRel: "docs/project/discovery-template.md" },
    { rel: "ske.config.json", content: buildStarterConfig(tier, mode), templateRel: null },
    { rel: ADR_STACK_TEMPLATE_REL, content: readTemplate(ADR_STACK_TEMPLATE_REL), templateRel: ADR_STACK_TEMPLATE_REL },
  ];

  if (tier === "standard" || tier === "strict") {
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
  const tierInput = options.tier ?? "standard";
  const mode = options.mode ?? "local";
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const cleanExclude = Boolean(options.cleanExclude);
  const skeRoot = options.skeRoot ? resolve(options.skeRoot) : SKE_PACKAGE_ROOT;
  const rawTarget = String(targetDir ?? "");

  if (!rawTarget.trim() || rawTarget.includes("\0")) {
    return {
      ok: false,
      error: "Invalid target directory path: must be a non-empty path without NUL characters.",
      tier: tierInput,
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
        tier: tierInput,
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
      tier: tierInput,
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

  const resolvedTier = resolveTier({ tier: tierInput });
  if (!resolvedTier.ok) {
    return {
      ok: false,
      error: resolvedTier.error,
      tier: tierInput,
      mode,
      targetDir: resolvedTarget,
      dryRun,
      created: [],
      skipped: [],
      overwritten: [],
      warnings: [],
    };
  }
  const tier = resolvedTier.tier;

  if (!VALID_MODES.includes(mode)) {
    return {
      ok: false,
      error: `Invalid mode '${mode}'. Valid modes: ${VALID_MODES.join(", ")}.`,
      tier,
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
      tier,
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
          tier,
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
        tier,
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

  const plan = buildFilePlan(skeRoot, mode, tier);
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
        tier,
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
          tier,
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
    const excludeEntries = computeExcludeEntries(tier, { includeClaudeMd });
    excludeResult = writeManagedExclude(resolvedTarget, excludeEntries, { dryRun });
    if (!excludeResult.ok) {
      return {
        ok: false,
        error: excludeResult.error,
        tier,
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
        tier,
        mode,
        targetDir: resolvedTarget,
        dryRun,
        created,
        skipped,
        overwritten,
        warnings,
      };
    }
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
  const lines = [
    `init${modeLabel}: mode=${result.mode} tier=${result.tier} target=${result.targetDir}`,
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
