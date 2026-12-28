// Selective starter installer for SKE (zero runtime dependencies, ESM).
// Resolves template sources relative to import.meta.url so it works when invoked
// from any working directory or via `npx`/global `bin`.

import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
export const SKE_PACKAGE_ROOT = resolve(MODULE_DIR, "..");

export const VALID_PRESETS = Object.freeze(["minimal", "standard", "robotics"]);

export const BASE_PROJECT_FILES = Object.freeze([
  "AGENTS.md",
  "VERIFY.md",
  ".handoff/STATE.md",
  ".handoff/DISCOVERY.md",
  "ske.config.json",
]);

export function getRequiredProjectFiles(preset) {
  if (preset === "standard" || preset === "robotics") {
    return [...BASE_PROJECT_FILES, "docs/project/task-packet-template.md"];
  }
  return [...BASE_PROJECT_FILES];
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

function buildStarterConfig(preset) {
  const isStandardOrAbove = preset === "standard" || preset === "robotics";
  const isRobotics = preset === "robotics";
  return `${JSON.stringify(
    {
      version: 1,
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
    },
    null,
    2,
  )}\n`;
}

function buildFilePlan(preset, skeRoot) {
  const readTemplate = (rel) => {
    const full = join(skeRoot, rel);
    if (!existsSync(full)) {
      throw new Error(`Missing SKE starter template: ${rel} (expected at ${full})`);
    }
    return readFileSync(full, "utf8");
  };

  const plan = [
    { rel: "AGENTS.md", content: readTemplate("AGENTS.md") },
    { rel: "VERIFY.md", content: readTemplate("VERIFY.md") },
    { rel: ".handoff/STATE.md", content: buildStarterState(preset) },
    { rel: ".handoff/DISCOVERY.md", content: readTemplate("docs/project/discovery-template.md") },
    { rel: "ske.config.json", content: buildStarterConfig(preset) },
  ];

  if (preset === "standard" || preset === "robotics") {
    plan.push({
      rel: "docs/project/task-packet-template.md",
      content: readTemplate("docs/project/task-packet-template.md"),
    });
  }

  return plan;
}

function toPosix(p) {
  return p.split(sep).join("/");
}

function isInsideDir(baseDir, candidate) {
  const rel = relative(baseDir, candidate);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function nearestExistingDir(path) {
  let cur = path;
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return cur;
}

function escapesViaSymlink(targetRoot, destPath) {
  if (!existsSync(targetRoot)) {
    // When targetRoot does not exist yet, verify the nearest existing ancestor
    // of destPath does not escape the nearest existing ancestor of targetRoot.
    const rootAncestor = nearestExistingDir(targetRoot);
    const destAncestor = nearestExistingDir(destPath);
    if (!existsSync(rootAncestor) || !existsSync(destAncestor)) return false;
    const realRootAncestor = realpathSync(rootAncestor);
    const realDestAncestor = realpathSync(destAncestor);
    return realDestAncestor !== realRootAncestor && !isInsideDir(realRootAncestor, realDestAncestor);
  }
  const realRoot = realpathSync(targetRoot);
  const cur = nearestExistingDir(destPath);
  if (!existsSync(cur)) return false;
  const realCur = realpathSync(cur);
  if (realCur !== realRoot && !isInsideDir(realRoot, realCur)) return true;
  if (existsSync(destPath)) {
    try {
      if (lstatSync(destPath).isSymbolicLink()) {
        const realDest = realpathSync(destPath);
        if (!isInsideDir(realRoot, realDest)) return true;
      }
    } catch {
      return true;
    }
  }
  return false;
}

export function initProject(targetDir = process.cwd(), options = {}) {
  const preset = options.preset ?? "standard";
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const skeRoot = options.skeRoot ? resolve(options.skeRoot) : SKE_PACKAGE_ROOT;
  const rawTarget = String(targetDir ?? "");
  if (!rawTarget.trim() || rawTarget.includes("\0")) {
    return {
      ok: false,
      error: "Invalid target directory path: must be a non-empty path without NUL characters.",
      preset,
      targetDir: rawTarget,
      dryRun,
      created: [],
      skipped: [],
      overwritten: [],
    };
  }
  const resolvedTarget = resolve(rawTarget);

  if (!VALID_PRESETS.includes(preset)) {
    return {
      ok: false,
      error: `Invalid preset '${preset}'. Valid presets: ${VALID_PRESETS.join(", ")}.`,
      preset,
      targetDir: resolvedTarget,
      dryRun,
      created: [],
      skipped: [],
      overwritten: [],
    };
  }

  if (resolvedTarget === skeRoot || resolvedTarget === parse(resolvedTarget).root) {
    return {
      ok: false,
      error: `Refusing to initialize into '${resolvedTarget}': target must not be the SKE package root or a filesystem root.`,
      preset,
      targetDir: resolvedTarget,
      dryRun,
      created: [],
      skipped: [],
      overwritten: [],
    };
  }

  if (existsSync(resolvedTarget)) {
    try {
      if (!statSync(resolvedTarget).isDirectory()) {
        return {
          ok: false,
          error: `Target path '${resolvedTarget}' exists and is not a directory. Pass a directory path instead.`,
          preset,
          targetDir: resolvedTarget,
          dryRun,
          created: [],
          skipped: [],
          overwritten: [],
        };
      }
    } catch (err) {
      return {
        ok: false,
        error: `Cannot access target directory '${resolvedTarget}': ${err.message}.`,
        preset,
        targetDir: resolvedTarget,
        dryRun,
        created: [],
        skipped: [],
        overwritten: [],
      };
    }
  }

  const plan = buildFilePlan(preset, skeRoot);
  const created = [];
  const skipped = [];
  const overwritten = [];

  for (const item of plan) {
    const dest = join(resolvedTarget, ...item.rel.split("/"));
    const rel = toPosix(item.rel);
    if (escapesViaSymlink(resolvedTarget, dest)) {
      return {
        ok: false,
        error: `Refusing to write '${rel}': path resolves via symlink outside target '${resolvedTarget}'.`,
        preset,
        targetDir: resolvedTarget,
        dryRun,
        created,
        skipped,
        overwritten,
      };
    }
    const exists = existsSync(dest);

    if (exists && !force) {
      skipped.push(rel);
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
          targetDir: resolvedTarget,
          dryRun,
          created,
          skipped,
          overwritten,
        };
      }
    }

    if (exists) {
      overwritten.push(rel);
    } else {
      created.push(rel);
    }
  }

  return {
    ok: true,
    preset,
    targetDir: resolvedTarget,
    dryRun,
    created,
    skipped,
    overwritten,
  };
}

export function formatInitReport(result) {
  if (!result.ok) {
    return `init ERROR: ${result.error}`;
  }
  const modeLabel = result.dryRun ? " (dry-run)" : "";
  const lines = [
    `init${modeLabel}: preset=${result.preset} target=${result.targetDir}`,
    `  created: ${result.created.length ? result.created.join(", ") : "(none)"}`,
    `  overwritten: ${result.overwritten.length ? result.overwritten.join(", ") : "(none)"}`,
    `  skipped: ${result.skipped.length ? result.skipped.join(", ") : "(none)"}`,
  ];
  return lines.join("\n");
}
