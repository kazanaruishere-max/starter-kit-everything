// Selective starter installer for SKE (zero runtime dependencies, ESM).
// Resolves template sources relative to import.meta.url so it works when invoked
// from any working directory or via `npx`/global `bin`.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, parse, resolve, sep } from "node:path";
import { checkSafePathInRoot, readPackageVersion, SKE_PACKAGE_ROOT } from "./fs-safe.mjs";
import { removeManagedExcludeBlock, writeManagedExclude, writeTeamRuntimeGitignore } from "./exclude.mjs";
import { loadCoreInstructions, renderTarget } from "./adapters/renderer.mjs";
import { CLI_JSON_SCHEMA_VERSION } from "./cli-output.mjs";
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
  ".handoff/.lock",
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
    "<!-- ske-generated: handoff-state -->",
    "# SKE State",
    `- Tier: \`${tier}\` | active_task: null`,
    "## Next",
    "- `ske next`",
    "",
  ];
  return lines.join("\n");
}

function buildStarterPlan() {
  return [
    "# Active Plan",
    "",
    "Update this file with current goals and upcoming task IDs.",
    "Use `ske handoff start <ID> --title \"...\"` to begin a task.",
    "",
  ].join("\n");
}

function buildStarterLog() {
  return "# Handoff Log\n";
}

function detectNodePackageManager(targetDir) {
  if (existsSync(join(targetDir, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(targetDir, "yarn.lock"))) return "yarn";
  if (existsSync(join(targetDir, "bun.lock")) || existsSync(join(targetDir, "bun.lockb"))) return "bun";
  return "npm";
}

export function detectProjectCommands(targetDir) {
  const commands = {
    test: null,
    lint: null,
    typecheck: null,
    build: null,
    verify: null,
  };
  if (!existsSync(targetDir)) return commands;

  // 1. Node.js (package.json)
  const pkgPath = join(targetDir, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      const scripts = pkg?.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
      const pm = detectNodePackageManager(targetDir);
      const runCmd = (name) => (name === "test" ? `${pm} test` : `${pm} run ${name}`);
      for (const key of ["test", "lint", "typecheck", "build", "verify"]) {
        const val = scripts[key];
        if (typeof val !== "string" || !val.trim()) continue;
        if (key === "test" && /no test specified/i.test(val)) continue;
        commands[key] = runCmd(key);
      }
    } catch {
      // Ignore malformed package.json during heuristic detection.
    }
  }

  // 2. Rust (Cargo.toml)
  if (existsSync(join(targetDir, "Cargo.toml"))) {
    if (!commands.test) commands.test = "cargo test";
    if (!commands.lint) commands.lint = "cargo clippy";
    if (!commands.typecheck) commands.typecheck = "cargo check";
    if (!commands.build) commands.build = "cargo build";
  }

  // 3. Go (go.mod)
  if (existsSync(join(targetDir, "go.mod"))) {
    if (!commands.test) commands.test = "go test ./...";
    if (!commands.lint) commands.lint = "go vet ./...";
    if (!commands.build) commands.build = "go build ./...";
  }

  // 4. Python (pyproject.toml / pytest.ini / requirements.txt)
  const pyprojectPath = join(targetDir, "pyproject.toml");
  const hasPyproject = existsSync(pyprojectPath);
  const hasPytestIni = existsSync(join(targetDir, "pytest.ini"));
  const hasRequirements = existsSync(join(targetDir, "requirements.txt"));
  if (hasPyproject || hasPytestIni || hasRequirements) {
    let pyText = "";
    if (hasPyproject) {
      try { pyText = readFileSync(pyprojectPath, "utf8"); } catch { pyText = ""; }
    }
    if (!commands.test && (hasPytestIni || /pytest/i.test(pyText) || existsSync(join(targetDir, "tests")))) {
      commands.test = "pytest";
    }
    if (!commands.lint && /\bruff\b/i.test(pyText)) {
      commands.lint = "ruff check .";
    }
  }

  // 5. Makefile fallback
  const makefilePath = join(targetDir, "Makefile");
  if (existsSync(makefilePath)) {
    try {
      const mk = readFileSync(makefilePath, "utf8");
      if (!commands.test && /^test\s*:/m.test(mk)) commands.test = "make test";
      if (!commands.lint && /^lint\s*:/m.test(mk)) commands.lint = "make lint";
      if (!commands.build && /^build\s*:/m.test(mk)) commands.build = "make build";
    } catch {
      // Ignore unreadable Makefile.
    }
  }

  return commands;
}

function buildStarterConfig(tier = "standard", mode = "local", detectedCommands = null) {
  const isStandardOrAbove = tier === "standard" || tier === "strict";
  const warnAllowed = tier === "lite" && mode === "local";
  const commands = {
    test: detectedCommands?.test ?? null,
    lint: detectedCommands?.lint ?? null,
    typecheck: detectedCommands?.typecheck ?? null,
    build: detectedCommands?.build ?? null,
    verify: detectedCommands?.verify ?? null,
  };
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
      commands,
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

function buildFilePlan(skeRoot, mode = "local", tier = "standard", detectedCommands = null) {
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
  const claudeContent = renderTarget("claude-pointer", instr, { adapterId: "claude-code" });

  const plan = [
    { rel: "AGENTS.md", content: agentsContent, templateRel: "AGENTS.md" },
    { rel: "GEMINI.md", content: geminiContent, templateRel: "GEMINI.md" },
    { rel: "CLAUDE.md", content: claudeContent, templateRel: "CLAUDE.md" },
    { rel: "VERIFY.md", content: readTemplate("VERIFY.md"), templateRel: "VERIFY.md" },
    { rel: ".handoff/PLAN.md", content: buildStarterPlan(), templateRel: null },
    { rel: ".handoff/LOG.md", content: buildStarterLog(), templateRel: null },
    { rel: ".handoff/STATE.md", content: buildStarterState(tier), templateRel: null },
    { rel: "ske.config.json", content: buildStarterConfig(tier, mode, detectedCommands), templateRel: null },
  ];

  if (tier === "strict") {
    plan.push({
      rel: ".handoff/DISCOVERY.md",
      content: readTemplate("docs/project/discovery-template.md"),
      templateRel: "docs/project/discovery-template.md",
    });
    plan.push({
      rel: ADR_STACK_TEMPLATE_REL,
      content: readTemplate(ADR_STACK_TEMPLATE_REL),
      templateRel: ADR_STACK_TEMPLATE_REL,
    });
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

const MONOREPO_SKIP_DIRS = new Set(["node_modules", ".git", ".ske", ".handoff", "dist", "build", ".venv", "target", ".next"]);
const MONOREPO_MANIFESTS = ["package.json", "Cargo.toml", "go.mod", "pyproject.toml"];

function detectMonorepoNote(targetDir) {
  if (!existsSync(targetDir)) return null;
  for (const dirName of ["apps", "packages"]) {
    const full = join(targetDir, dirName);
    if (existsSync(full)) {
      try {
        if (statSync(full).isDirectory()) {
          return "Monorepo layout detected. Auto-detection only scans the repo root; set commands.verify in ske.config.json to run checks across workspaces.";
        }
      } catch {
        // Ignore unreadable entry.
      }
    }
  }
  const manifestDirs = new Set();
  const scanDepth = (dir, depth) => {
    if (depth > 2 || manifestDirs.size >= 2) return;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || MONOREPO_SKIP_DIRS.has(entry.name)) continue;
      const sub = join(dir, entry.name);
      if (MONOREPO_MANIFESTS.some((m) => existsSync(join(sub, m)))) {
        manifestDirs.add(sub);
        if (manifestDirs.size >= 2) return;
      }
      if (depth < 2) scanDepth(sub, depth + 1);
    }
  };
  scanDepth(targetDir, 1);
  if (manifestDirs.size >= 2) {
    return "Multiple language manifests detected in subfolders. Auto-detection only scans the repo root; set commands.verify in ske.config.json to run checks across workspaces.";
  }
  return null;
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
        schemaVersion: CLI_JSON_SCHEMA_VERSION,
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
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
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

  const detectedCommands = detectProjectCommands(resolvedTarget);
  const plan = buildFilePlan(skeRoot, mode, tier, detectedCommands);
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
          ...(prevEntry.existedBefore === true ? { existedBefore: true } : {}),
        };
      } else {
        manifestFiles[rel] = {
          sha256: sha256Content(readFileSync(dest)),
          ownership: getFileOwnership(rel),
          templateRel: item.templateRel,
          existedBefore: true,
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
  const notes = [];
  const monorepoNote = detectMonorepoNote(resolvedTarget);
  if (monorepoNote) notes.push(monorepoNote);
  const unsetCommands = Object.entries(detectedCommands)
    .filter(([, v]) => typeof v !== "string" || !v.trim())
    .map(([k]) => k);
  const createdFiles = [...created];
  const preservedFiles = [...new Set([...skipped, ...preservedCustom])];

  return {
    ok: true,
    schemaVersion: CLI_JSON_SCHEMA_VERSION,
    tier,
    mode,
    targetDir: resolvedTarget,
    dryRun,
    detectedCommands,
    unsetCommands,
    nextCommand: "ske next",
    created,
    createdFiles,
    skipped,
    overwritten,
    preservedCustom,
    preservedFiles,
    proposed,
    manifestPath: MANIFEST_REL,
    exclude: excludeResult,
    gitignore: gitignoreResult,
    warnings,
    hints,
    ...(notes.length > 0 ? { notes } : {}),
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
  const detectedEntries = Object.entries(result.detectedCommands ?? {})
    .filter(([, v]) => typeof v === "string" && v.length > 0)
    .map(([k, v]) => `${k}=${v}`);
  const unsetList = Array.isArray(result.unsetCommands)
    ? result.unsetCommands
    : Object.entries(result.detectedCommands ?? {})
      .filter(([, v]) => typeof v !== "string" || !v.trim())
      .map(([k]) => k);
  const createdFiles = Array.isArray(result.createdFiles) ? result.createdFiles : result.created;
  const preservedFiles = Array.isArray(result.preservedFiles)
    ? result.preservedFiles
    : [...new Set([...(result.skipped ?? []), ...(result.preservedCustom ?? [])])];

  const lines = [
    `init${modeLabel}: mode=${result.mode} tier=${result.tier} target=${result.targetDir}`,
    `  Detected automatically: ${detectedEntries.length ? detectedEntries.join(", ") : "(none)"}`,
    `  Not detected (unset): ${unsetList.length ? unsetList.join(", ") : "(none)"}`,
    `  Files created: ${createdFiles.length ? `${createdFiles.length} (${createdFiles.join(", ")})` : "(none)"}`,
    ...(preservedFiles.length > 0 ? [`  Files preserved (custom existing): ${preservedFiles.join(", ")}`] : []),
    ...(result.overwritten?.length ? [`  overwritten: ${result.overwritten.join(", ")}`] : []),
    `  manifest: ${result.manifestPath}`,
  ];
  if (result.mode === "local") {
    lines.push("  Note: In --mode local, SKE files are hidden from git status via .git/info/exclude (remove anytime with 'npx ske uninstall').");
  }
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
  for (const n of result.notes ?? []) {
    lines.push(`  NOTE: ${n}`);
  }
  for (const h of result.hints ?? []) {
    lines.push(`  HINT: ${h}`);
  }
  lines.push(`  Next step: ${result.nextCommand ?? "ske next"} (use 'npx ske ...' when installed locally)`);
  return lines.join("\n");
}
