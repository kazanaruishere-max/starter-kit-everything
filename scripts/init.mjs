// Selective starter installer for SKE (zero runtime dependencies, ESM).
// Resolves template sources relative to import.meta.url so it works when invoked
// from any working directory or via `npx`/global `bin`.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, parse, resolve, sep } from "node:path";
import { checkSafePathInRoot, readPackageVersion, SKE_PACKAGE_ROOT } from "./fs-safe.mjs";
import { removeManagedExcludeBlock, writeManagedExclude, writeTeamRuntimeGitignore } from "./exclude.mjs";
import { loadCoreInstructions, renderTarget } from "./adapters/renderer.mjs";

export { SKE_PACKAGE_ROOT };

export const VALID_PRESETS = Object.freeze(["minimal", "standard", "robotics"]);
export const VALID_MODES = Object.freeze(["local", "team"]);
export const MANIFEST_REL = ".ske/state/managed-manifest.json";

export const BASE_PROJECT_FILES = Object.freeze([
  "AGENTS.md",
  "GEMINI.md",
  "VERIFY.md",
  ".handoff/STATE.md",
  ".handoff/DISCOVERY.md",
  "ske.config.json",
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

export function getRequiredProjectFiles(preset) {
  if (preset === "standard" || preset === "robotics") {
    return [...BASE_PROJECT_FILES, "docs/project/task-packet-template.md"];
  }
  return [...BASE_PROJECT_FILES];
}

export function computeExcludeEntries(preset, { includeClaudeMd = false } = {}) {
  const entries = [
    "AGENTS.md",
    "GEMINI.md",
    "VERIFY.md",
    "ske.config.json",
    ".handoff/",
    ".ske/",
  ];
  if (preset === "standard" || preset === "robotics") {
    entries.push("docs/project/task-packet-template.md");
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

function buildStarterState(preset) {
  return [
    "# SKE State",
    "",
    "> The only mandatory read at session start. Keep <= 60 lines.",
    "",
    "- Updated: TBD",
    "- Project: TBD",
    "- Phase: Discovery",
    `- Preset: ${preset}`,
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
    "- Run `node scripts/ske.mjs preflight` to verify no `HIGH` discovery item is open.",
    "",
    "## Blockers",
    "- none",
    "",
    "## Open Questions",
    "- See `.handoff/DISCOVERY.md`.",
    "",
  ].join("\n");
}

function buildStarterConfig(preset, mode = "local") {
  const isStandardOrAbove = preset === "standard" || preset === "robotics";
  const isRobotics = preset === "robotics";
  return `${JSON.stringify(
    {
      version: 1,
      mode,
      profile: "mvp",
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

function buildFilePlan(preset, skeRoot, mode = "local") {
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
    { rel: ".handoff/STATE.md", content: buildStarterState(preset), templateRel: null },
    { rel: ".handoff/DISCOVERY.md", content: readTemplate("docs/project/discovery-template.md"), templateRel: "docs/project/discovery-template.md" },
    { rel: "ske.config.json", content: buildStarterConfig(preset, mode), templateRel: null },
  ];

  if (preset === "standard" || preset === "robotics") {
    plan.push({
      rel: "docs/project/task-packet-template.md",
      content: readTemplate("docs/project/task-packet-template.md"),
      templateRel: "docs/project/task-packet-template.md",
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

export function initProject(targetDir = process.cwd(), options = {}) {
  const preset = options.preset ?? "standard";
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
      preset,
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
        preset,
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
      preset,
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

  if (!VALID_PRESETS.includes(preset)) {
    return {
      ok: false,
      error: `Invalid preset '${preset}'. Valid presets: ${VALID_PRESETS.join(", ")}.`,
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

  if (!VALID_MODES.includes(mode)) {
    return {
      ok: false,
      error: `Invalid mode '${mode}'. Valid modes: ${VALID_MODES.join(", ")}.`,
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

  const plan = buildFilePlan(preset, skeRoot, mode);
  const existingManifest = readExistingManifest(resolvedTarget);
  const created = [];
  const skipped = [];
  const overwritten = [];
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
      preset,
      generatedAt: new Date().toISOString(),
      files: manifestFiles,
    };
    const manifestDest = join(resolvedTarget, ...MANIFEST_REL.split("/"));
    writeFileAtomic(manifestDest, `${JSON.stringify(manifestPayload, null, 2)}\n`);
  }

  return {
    ok: true,
    preset,
    mode,
    targetDir: resolvedTarget,
    dryRun,
    created,
    skipped,
    overwritten,
    manifestPath: MANIFEST_REL,
    exclude: excludeResult,
    gitignore: gitignoreResult,
    warnings,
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
    `init${modeLabel}: mode=${result.mode} preset=${result.preset} target=${result.targetDir}`,
    `  created: ${result.created.length ? result.created.join(", ") : "(none)"}`,
    `  overwritten: ${result.overwritten.length ? result.overwritten.join(", ") : "(none)"}`,
    `  skipped: ${result.skipped.length ? result.skipped.join(", ") : "(none)"}`,
    `  manifest: ${result.manifestPath}`,
  ];
  if (result.exclude) {
    if (result.exclude.pending) {
      lines.push(`  exclude: pending (${result.exclude.entries?.length ?? 0} entries saved to .ske/state/exclude-pending.json)`);
    } else if (result.exclude.action === "cleaned") {
      lines.push("  exclude: cleaned previous local SKE-MANAGED block");
    } else {
      lines.push(`  exclude: ${result.exclude.action} (${result.exclude.excludePath})`);
    }
  }
  if (result.gitignore) {
    lines.push(`  gitignore (team runtime): ${result.gitignore.action}`);
  }
  for (const w of result.warnings ?? []) {
    lines.push(`  WARNING: ${w}`);
  }
  return lines.join("\n");
}
