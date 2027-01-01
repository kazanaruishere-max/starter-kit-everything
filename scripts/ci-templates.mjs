// Opt-in CI/CD workflow generator for SKE projects (zero runtime dependencies, ESM).
// Mode-aware: `local` warns that SKE artifacts stay in .git/info/exclude; `team` adds SKE contract gates.
// Workflow files live under .github/workflows/ and are NEVER added to .git/info/exclude.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkSafePathInRoot, SKE_PACKAGE_ROOT } from "./fs-safe.mjs";
import { sha256Content, VALID_MODES, writeFileAtomic } from "./io-utils.mjs";

export const CI_TEMPLATES_DIR_REL = "templates/ci";
export const SKE_CI_WORKFLOW_REL = ".github/workflows/ske-ci.yml";
export const SKE_CD_WORKFLOW_REL = ".github/workflows/ske-cd.yml";
export const CI_STATE_REL = ".ske/state/ci-workflows.json";

export const VALID_CD_TARGETS = Object.freeze(["none", "github-pages", "netlify", "vercel"]);

export const REQUIRED_CI_TEMPLATES = Object.freeze([
  "templates/ci/ske-ci-local.yml",
  "templates/ci/ske-ci-team.yml",
  "templates/ci/ske-cd-github-pages.yml",
  "templates/ci/ske-cd-netlify.yml",
  "templates/ci/ske-cd-vercel.yml",
]);

function readProjectMode(root) {
  const cfgPath = join(resolve(root), "ske.config.json");
  if (!existsSync(cfgPath)) return { exists: false, mode: null };
  try {
    const parsed = JSON.parse(readFileSync(cfgPath, "utf8"));
    return {
      exists: true,
      mode: VALID_MODES.includes(parsed?.mode) ? parsed.mode : null,
    };
  } catch {
    return { exists: true, mode: null };
  }
}

function readCiState(root) {
  const statePath = join(resolve(root), ...CI_STATE_REL.split("/"));
  if (!existsSync(statePath)) return { path: statePath, files: {} };
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf8"));
    if (parsed && typeof parsed === "object" && parsed.files && typeof parsed.files === "object") {
      return { path: statePath, files: parsed.files };
    }
  } catch {
    // Ignore corrupt state; fall back to template-hash comparison.
  }
  return { path: statePath, files: {} };
}

export function validateCiTemplates(skeRoot = SKE_PACKAGE_ROOT) {
  const root = resolve(skeRoot);
  const errors = [];
  for (const rel of REQUIRED_CI_TEMPLATES) {
    const check = checkSafePathInRoot(root, rel, { mustExist: true });
    if (!check.ok) {
      errors.push(`Missing or unsafe CI template '${rel}': ${check.error}`);
      continue;
    }
    const content = readFileSync(check.fullPath, "utf8");
    if (!content.trim()) {
      errors.push(`CI template '${rel}' is empty`);
    }
  }
  return { ok: errors.length === 0, count: REQUIRED_CI_TEMPLATES.length, errors };
}

export function renderCiWorkflow(mode, skeRoot = SKE_PACKAGE_ROOT) {
  const effectiveMode = mode === "team" ? "team" : "local";
  const rel = effectiveMode === "team"
    ? `${CI_TEMPLATES_DIR_REL}/ske-ci-team.yml`
    : `${CI_TEMPLATES_DIR_REL}/ske-ci-local.yml`;
  const check = checkSafePathInRoot(skeRoot, rel, { mustExist: true });
  if (!check.ok) {
    throw new Error(`Missing CI template '${rel}': ${check.error}`);
  }
  return readFileSync(check.fullPath, "utf8");
}

export function renderCdWorkflow(cdTarget, skeRoot = SKE_PACKAGE_ROOT) {
  if (!VALID_CD_TARGETS.includes(cdTarget) || cdTarget === "none") {
    throw new Error(`Invalid CD target '${cdTarget}'.`);
  }
  const rel = `${CI_TEMPLATES_DIR_REL}/ske-cd-${cdTarget}.yml`;
  const check = checkSafePathInRoot(skeRoot, rel, { mustExist: true });
  if (!check.ok) {
    throw new Error(`Missing CD template '${rel}': ${check.error}`);
  }
  return readFileSync(check.fullPath, "utf8");
}

export function generateCiWorkflows(
  root,
  { cd = "none", mode = null, dryRun = false, force = false, skeRoot = SKE_PACKAGE_ROOT } = {},
) {
  if (!VALID_CD_TARGETS.includes(cd)) {
    return {
      ok: false,
      exitCode: 2,
      error: `Invalid --cd '${cd}'. Valid options: ${VALID_CD_TARGETS.join(", ")}.`,
    };
  }
  if (mode !== null && !VALID_MODES.includes(mode)) {
    return {
      ok: false,
      exitCode: 2,
      error: `Invalid mode '${mode}'. Valid modes: ${VALID_MODES.join(", ")}.`,
    };
  }

  const resolvedRoot = resolve(root);
  const projectCfg = readProjectMode(resolvedRoot);
  const effectiveMode = mode ?? projectCfg.mode ?? "local";

  const warnings = [];
  if (!projectCfg.exists && mode === null) {
    warnings.push("ske.config.json not found; defaulting CI workflow mode to 'local'.");
  }
  if (effectiveMode === "local") {
    warnings.push(
      "Mode is 'local': SKE artifacts (.handoff/, ske.config.json) are in .git/info/exclude and are NOT available on CI runners. Workflow runs project verification + optional secret scan only. Switch to --mode team to enforce SKE contract gates in CI.",
    );
  } else if (effectiveMode === "team") {
    warnings.push(
      "Mode is 'team': replace the placeholder `project-verify` step with your real VERIFY.md commands and set repository variable SKE_CLI_PATH to scripts/ske.mjs (vendored copy or pinned local .tgz tarball). Both unconfigured `project-verify` and missing SKE_CLI_PATH fail closed (exit 1).",
    );
  }

  const plan = [];
  try {
    plan.push({
      rel: SKE_CI_WORKFLOW_REL,
      content: renderCiWorkflow(effectiveMode, skeRoot),
      kind: "ci",
      target: effectiveMode,
    });
    if (cd !== "none") {
      plan.push({
        rel: SKE_CD_WORKFLOW_REL,
        content: renderCdWorkflow(cd, skeRoot),
        kind: "cd",
        target: cd,
      });
    }
  } catch (err) {
    return { ok: false, exitCode: 1, error: err.message };
  }

  const state = readCiState(resolvedRoot);
  const nextFiles = { ...state.files };
  const created = [];
  const overwritten = [];
  const unchanged = [];

  for (const item of plan) {
    const safe = checkSafePathInRoot(resolvedRoot, item.rel);
    if (!safe.ok) {
      return { ok: false, exitCode: 1, error: `Unsafe workflow path '${item.rel}': ${safe.error}` };
    }
    const nextHash = sha256Content(item.content);
    if (existsSync(safe.fullPath)) {
      const existingHash = sha256Content(readFileSync(safe.fullPath));
      if (existingHash === nextHash) {
        unchanged.push(item.rel);
        nextFiles[item.rel] = { sha256: nextHash, kind: item.kind, target: item.target };
        continue;
      }
      const prevHash = state.files[item.rel]?.sha256;
      const matchesRecorded = prevHash && existingHash === prevHash;
      if (!matchesRecorded && !force) {
        return {
          ok: false,
          exitCode: 1,
          error: `Refusing to overwrite locally modified workflow '${item.rel}'. Re-run with --force to overwrite.`,
          localEdits: [item.rel],
        };
      }
      if (!dryRun) writeFileAtomic(safe.fullPath, item.content);
      overwritten.push(item.rel);
      nextFiles[item.rel] = { sha256: nextHash, kind: item.kind, target: item.target };
    } else {
      if (!dryRun) writeFileAtomic(safe.fullPath, item.content);
      created.push(item.rel);
      nextFiles[item.rel] = { sha256: nextHash, kind: item.kind, target: item.target };
    }
  }

  if (!dryRun && (created.length > 0 || overwritten.length > 0)) {
    writeFileAtomic(
      state.path,
      `${JSON.stringify({ version: 1, mode: effectiveMode, cd, updatedAt: new Date().toISOString(), files: nextFiles }, null, 2)}\n`,
    );
  }

  return {
    ok: true,
    exitCode: 0,
    dryRun,
    root: resolvedRoot,
    mode: effectiveMode,
    cd,
    created,
    overwritten,
    unchanged,
    warnings,
  };
}

export function formatCiReport(result) {
  if (!result.ok) return `ci ERROR: ${result.error}`;
  const modeLabel = result.dryRun ? " (dry-run)" : "";
  const lines = [
    `ci${modeLabel}: mode=${result.mode} cd=${result.cd} root=${result.root}`,
    `  created: ${result.created.length ? result.created.join(", ") : "(none)"}`,
    `  overwritten: ${result.overwritten.length ? result.overwritten.join(", ") : "(none)"}`,
    `  unchanged: ${result.unchanged.length ? result.unchanged.join(", ") : "(none)"}`,
  ];
  for (const w of result.warnings ?? []) {
    lines.push(`  WARNING: ${w}`);
  }
  return lines.join("\n");
}
