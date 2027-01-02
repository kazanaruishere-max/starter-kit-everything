// SKE Project Documentation Engine (zero runtime deps, ESM).
// Manages 4 core + 4 conditional user-owned project docs from templates/project-docs/.
// Templates stay in the SKE package and are only copied into user repos by `ske docs init`.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkSafePathInRoot, SKE_PACKAGE_ROOT } from "./fs-safe.mjs";
import { resolveTier } from "./tier-config.mjs";

export const DOC_TEMPLATE_DIR = "templates/project-docs";

export const CORE_DOCS = [
  {
    key: "readme",
    kind: "core",
    path: "README.md",
    template: `${DOC_TEMPLATE_DIR}/README.md`,
    requiredProfiles: ["lite", "standard", "strict"],
    requiresMermaid: false,
    description: "Project overview, key features, real install/run/test commands, and structure",
  },
  {
    key: "prd",
    kind: "core",
    path: "docs/PRD.md",
    template: `${DOC_TEMPLATE_DIR}/PRD.md`,
    requiredProfiles: ["lite", "standard", "strict"],
    requiresMermaid: false,
    description: "Product requirements, user problem, features with acceptance criteria, scope/non-goals",
  },
  {
    key: "architecture",
    kind: "core",
    path: "docs/ARCHITECTURE.md",
    template: `${DOC_TEMPLATE_DIR}/ARCHITECTURE.md`,
    requiredProfiles: ["standard", "strict"],
    requiresMermaid: true,
    description: "Real tech stack, module structure, data flow, factual Mermaid diagram, and ADR links",
  },
  {
    key: "security",
    kind: "core",
    path: "docs/SECURITY.md",
    alternatePaths: ["SECURITY.md"],
    template: `${DOC_TEMPLATE_DIR}/SECURITY.md`,
    requiredProfiles: ["standard", "strict"],
    requiresMermaid: false,
    description: "Stack-specific security/privacy policy, secrets handling, and dependency risks",
  },
];

export const CONDITIONAL_DOCS = [
  {
    key: "api",
    kind: "conditional",
    path: "docs/API_SPEC.md",
    template: `${DOC_TEMPLATE_DIR}/API_SPEC.md`,
    requiresMermaid: false,
    description: "HTTP/RPC/GraphQL endpoints and error formats (only for projects with an API)",
  },
  {
    key: "data-model",
    kind: "conditional",
    path: "docs/DATA_MODEL.md",
    template: `${DOC_TEMPLATE_DIR}/DATA_MODEL.md`,
    requiresMermaid: false,
    description: "Database schema, tables/collections, and relations (only for non-trivial data models)",
  },
  {
    key: "design-system",
    kind: "conditional",
    path: "docs/DESIGN_SYSTEM.md",
    template: `${DOC_TEMPLATE_DIR}/DESIGN_SYSTEM.md`,
    requiresMermaid: false,
    description: "Visual tokens, typography, spacing, and a11y rules (only for custom/multi-component UI)",
  },
  {
    key: "operations",
    kind: "conditional",
    path: "docs/OPERATIONS.md",
    template: `${DOC_TEMPLATE_DIR}/OPERATIONS.md`,
    requiresMermaid: false,
    description: "Deployment targets, CI/CD, monitoring, and rollback runbook (only for production ops)",
  },
];

export const ALL_DOCS = [...CORE_DOCS, ...CONDITIONAL_DOCS];
export const VALID_CONDITIONAL_DOCS = CONDITIONAL_DOCS.map((d) => d.key);
export const VALID_DOC_STATUSES = ["DRAFT", "APPROVED", "NEEDS_UPDATE", "VERIFIED"];
export const MAX_TEMPLATE_LINES = 55;

const FILL_MARKER_RE = /<!--\s*FILL:/g;
const TBD_DOC_RE = /\bTBD-DOC\b/g;
const MERMAID_BLOCK_RE = /```mermaid\s*\r?\n[\s\S]*?```/i;
const DOC_PATHS_SET = new Set(ALL_DOCS.map((d) => d.path));

function writeFileAtomicLocal(dest, content) {
  const dir = dirname(dest);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.ske-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  try {
    writeFileSync(tmp, content, "utf8");
    renameSync(tmp, dest);
  } catch (err) {
    try {
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    } catch {
      // best-effort cleanup
    }
    throw err;
  }
}

function readConfigProfile(root) {
  const cfgPath = join(root, "ske.config.json");
  if (!existsSync(cfgPath)) return { tier: "standard", profile: "standard", steered: false, mode: null };
  try {
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    const resolved = resolveTier(cfg);
    if (resolved.ok) {
      return {
        tier: resolved.tier,
        profile: resolved.tier,
        steered: cfg?.steered === true,
        mode: typeof cfg?.mode === "string" ? cfg.mode : null,
      };
    }
    return { tier: "standard", profile: "standard", steered: cfg?.steered === true, mode: typeof cfg?.mode === "string" ? cfg.mode : null };
  } catch {
    return { tier: "standard", profile: "standard", steered: false, mode: null };
  }
}

function isRequiredForProfile(docDef, tier) {
  if (docDef.kind !== "core") return false;
  if (tier === "lite" || tier === "hackathon") {
    return docDef.key === "readme" || docDef.key === "prd";
  }
  return true;
}

export function parseDocFrontmatter(text) {
  const raw = String(text ?? "");
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return { hasFrontmatter: false, status: null, docKind: null, owner: null, lastSyncedCommit: null };
  const fm = m[1];
  const get = (key) => {
    const match = fm.match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
    if (!match) return null;
    const val = match[1].trim().replace(/^["']|["']$/g, "");
    if (!val || val === "null" || val === "~") return null;
    return val;
  };
  const statusRaw = get("status");
  return {
    hasFrontmatter: true,
    status: statusRaw ? statusRaw.toUpperCase() : null,
    docKind: get("doc_kind"),
    owner: get("owner"),
    lastSyncedCommit: get("last_synced_commit"),
  };
}

export function countDocPlaceholders(text) {
  const raw = String(text ?? "");
  const fillCount = (raw.match(FILL_MARKER_RE) ?? []).length;
  const tbdCount = (raw.match(TBD_DOC_RE) ?? []).length;
  return fillCount + tbdCount;
}

export function hasMermaidBlock(text) {
  return MERMAID_BLOCK_RE.test(String(text ?? ""));
}

function detectCodeChangedSinceCommit(root, commitSha) {
  if (!commitSha || !/^[0-9a-fA-F]{7,40}$/.test(commitSha)) return false;
  const verify = spawnSync("git", ["cat-file", "-e", `${commitSha}^{commit}`], { cwd: root, encoding: "utf8" });
  if (verify.status !== 0) return false;
  const diff = spawnSync("git", ["diff", "--name-only", `${commitSha}..HEAD`], { cwd: root, encoding: "utf8" });
  if (diff.status !== 0) return false;
  const changed = diff.stdout.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, "/")).filter(Boolean);
  return changed.some((f) => !DOC_PATHS_SET.has(f) && !f.startsWith(".handoff/") && !f.startsWith(".ske/"));
}

export function validateProjectDocTemplates(root = SKE_PACKAGE_ROOT) {
  const errors = [];
  let count = 0;
  for (const def of ALL_DOCS) {
    const full = join(root, ...def.template.split("/"));
    if (!existsSync(full)) {
      errors.push(`Missing project-doc template: ${def.template}`);
      continue;
    }
    const text = readFileSync(full, "utf8");
    const lines = text.trimEnd().split(/\r?\n/).length;
    if (lines > MAX_TEMPLATE_LINES) {
      errors.push(`Template ${def.template} exceeds ${MAX_TEMPLATE_LINES} lines (${lines})`);
    }
    const fm = parseDocFrontmatter(text);
    if (!fm.hasFrontmatter || fm.status !== "DRAFT" || fm.docKind !== def.kind || fm.owner !== "project") {
      errors.push(`Template ${def.template} must have YAML frontmatter (status: DRAFT, doc_kind: ${def.kind}, owner: project, last_synced_commit: null)`);
    }
    if (countDocPlaceholders(text) === 0) {
      errors.push(`Template ${def.template} must contain explicit placeholder markers (<!-- FILL: ... --> or TBD-DOC)`);
    }
    count += 1;
  }
  return { ok: errors.length === 0, count, errors };
}

export function parseWithDocsArg(rawValue) {
  if (rawValue == null || String(rawValue).trim() === "") {
    return { ok: true, keys: [] };
  }
  const keys = [];
  const seen = new Set();
  for (const part of String(rawValue).split(",")) {
    const key = part.trim().toLowerCase();
    if (!key) continue;
    if (!VALID_CONDITIONAL_DOCS.includes(key)) {
      return {
        ok: false,
        keys: [],
        error: `Unknown conditional doc '${key}' in --with. Valid options: ${VALID_CONDITIONAL_DOCS.join(", ")}.`,
      };
    }
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return { ok: true, keys };
}

export function initProjectDocs(
  root,
  { withDocs = [], dryRun = false, force = false, skeRoot = SKE_PACKAGE_ROOT } = {},
) {
  const resolvedRoot = resolve(root);
  const { profile } = readConfigProfile(resolvedRoot);

  const selectedConditional = [];
  for (const raw of withDocs) {
    const key = String(raw ?? "").trim().toLowerCase();
    if (!VALID_CONDITIONAL_DOCS.includes(key)) {
      return {
        ok: false,
        exitCode: 2,
        error: `Unknown conditional doc '${key}'. Valid options: ${VALID_CONDITIONAL_DOCS.join(", ")}.`,
        created: [],
        skipped: [],
        overwritten: [],
      };
    }
    selectedConditional.push(CONDITIONAL_DOCS.find((d) => d.key === key));
  }

  const targets = [
    ...CORE_DOCS.filter((d) => isRequiredForProfile(d, profile)),
    ...selectedConditional,
  ];

  const created = [];
  const overwritten = [];
  const skipped = [];
  const errors = [];

  for (const def of targets) {
    const safe = checkSafePathInRoot(resolvedRoot, def.path, {
      allowAbsoluteInside: false,
      mustExist: false,
      rejectSymlink: true,
    });
    if (!safe.ok) {
      errors.push(`${def.path}: ${safe.error}`);
      continue;
    }
    const tplFull = join(skeRoot, ...def.template.split("/"));
    if (!existsSync(tplFull)) {
      errors.push(`Missing SKE template: ${def.template}`);
      continue;
    }
    const exists = existsSync(safe.fullPath);
    if (exists && !force) {
      skipped.push(def.path);
      continue;
    }
    if (!dryRun) {
      writeFileAtomicLocal(safe.fullPath, readFileSync(tplFull, "utf8"));
    }
    if (exists) overwritten.push(def.path);
    else created.push(def.path);
  }

  return {
    ok: errors.length === 0,
    exitCode: errors.length === 0 ? 0 : 1,
    root: resolvedRoot,
    profile,
    dryRun,
    force,
    created,
    overwritten,
    skipped,
    errors,
  };
}

export function inspectProjectDocs(root) {
  const resolvedRoot = resolve(root);
  const { profile, steered, mode } = readConfigProfile(resolvedRoot);
  const docs = [];
  const errors = [];
  const warnings = [];
  const missingCore = [];
  const placeholderDocs = [];
  const draftDocs = [];
  const staleDocs = [];
  const missingMermaid = [];

  for (const def of ALL_DOCS) {
    const required = isRequiredForProfile(def, profile);
    let full = join(resolvedRoot, ...def.path.split("/"));
    let resolvedPath = def.path;
    let exists = existsSync(full);
    let usedAlternate = false;
    if (!exists && Array.isArray(def.alternatePaths)) {
      for (const alt of def.alternatePaths) {
        const altFull = join(resolvedRoot, ...alt.split("/"));
        if (existsSync(altFull)) {
          try {
            if (readFileSync(altFull, "utf8").trim().length > 0) {
              full = altFull;
              resolvedPath = alt;
              exists = true;
              usedAlternate = true;
              break;
            }
          } catch {
            // Unreadable alternate path; keep searching.
          }
        }
      }
    }

    if (!exists) {
      docs.push({
        key: def.key,
        kind: def.kind,
        path: def.path,
        required,
        exists: false,
        status: null,
        placeholders: 0,
        hasMermaid: false,
        lastSyncedCommit: null,
        needsUpdate: false,
      });
      if (required) {
        missingCore.push(def.path);
        errors.push(`Missing required core doc '${def.path}' for profile '${profile}'. Run 'ske docs init' and tailor it.`);
      }
      continue;
    }

    const content = readFileSync(full, "utf8");
    const fm = parseDocFrontmatter(content);
    const placeholders = countDocPlaceholders(content);
    const mermaidOk = !def.requiresMermaid || hasMermaidBlock(content);
    const codeChanged = fm.lastSyncedCommit ? detectCodeChangedSinceCommit(resolvedRoot, fm.lastSyncedCommit) : false;
    const effectiveStatus = codeChanged && fm.status !== "DRAFT"
      ? "NEEDS_UPDATE"
      : (fm.status || (usedAlternate ? "PRESENT" : "MISSING_FRONTMATTER"));

    docs.push({
      key: def.key,
      kind: def.kind,
      path: resolvedPath,
      required,
      exists: true,
      status: effectiveStatus,
      declaredStatus: fm.status,
      placeholders,
      hasMermaid: def.requiresMermaid ? mermaidOk : null,
      lastSyncedCommit: fm.lastSyncedCommit,
      needsUpdate: codeChanged || fm.status === "NEEDS_UPDATE",
    });

    if (placeholders > 0) {
      placeholderDocs.push({ path: resolvedPath, count: placeholders });
      errors.push(`Doc '${resolvedPath}' still has ${placeholders} template placeholder(s) (<!-- FILL: / TBD-DOC).`);
    }
    if (fm.status === "DRAFT") {
      draftDocs.push(resolvedPath);
      errors.push(`Doc '${resolvedPath}' status is still DRAFT (update to APPROVED or VERIFIED after tailoring).`);
    } else if (fm.status && !VALID_DOC_STATUSES.includes(fm.status)) {
      errors.push(`Doc '${resolvedPath}' has invalid frontmatter status '${fm.status}' (expected: ${VALID_DOC_STATUSES.join(", ")}).`);
    } else if (!usedAlternate && (!fm.hasFrontmatter || !fm.status)) {
      errors.push(`Doc '${resolvedPath}' is missing YAML frontmatter 'status' (${VALID_DOC_STATUSES.join(", ")}).`);
    }
    if (def.requiresMermaid && !mermaidOk) {
      missingMermaid.push(resolvedPath);
      errors.push(`Doc '${resolvedPath}' must include at least one factual \`\`\`mermaid diagram block.`);
    }
    if (codeChanged || fm.status === "NEEDS_UPDATE") {
      staleDocs.push(resolvedPath);
      warnings.push(`Doc '${resolvedPath}' is marked NEEDS_UPDATE because source files changed since ${fm.lastSyncedCommit ?? "last sync"}.`);
    }
  }

  return {
    ok: errors.length === 0,
    exitCode: errors.length === 0 ? 0 : 1,
    root: resolvedRoot,
    profile,
    steered,
    mode,
    docs,
    summary: {
      requiredCore: docs.filter((d) => d.required).length,
      presentCore: docs.filter((d) => d.required && d.exists).length,
      presentConditional: docs.filter((d) => d.kind === "conditional" && d.exists).length,
      remainingPlaceholders: docs.reduce((acc, d) => acc + d.placeholders, 0),
      draftCount: draftDocs.length,
      staleCount: staleDocs.length,
      errorCount: errors.length,
      warningCount: warnings.length,
    },
    missingCore,
    placeholderDocs,
    draftDocs,
    staleDocs,
    missingMermaid,
    errors,
    warnings,
  };
}

export function checkProjectDocs(root) {
  return inspectProjectDocs(root);
}

export function formatDocsInitReport(result) {
  const label = result.dryRun ? "docs init (dry-run)" : "docs init";
  const lines = [`${label}: profile=${result.profile} root=${result.root}`];
  for (const p of result.created) lines.push(`  ${result.dryRun ? "WOULD CREATE" : "CREATE"}: ${p}`);
  for (const p of result.overwritten) lines.push(`  ${result.dryRun ? "WOULD OVERWRITE" : "OVERWRITE"}: ${p}`);
  for (const p of result.skipped) lines.push(`  SKIP (exists, use --force to overwrite): ${p}`);
  for (const e of result.errors) lines.push(`  ERROR: ${e}`);
  if (result.ok) {
    lines.push("  Note: project docs are user-owned artifacts and are NOT added to .git/info/exclude.");
    if (result.created.length > 0 && !result.dryRun) {
      lines.push("  Next: replace all <!-- FILL: ... --> / TBD-DOC placeholders with factual project details, set status to APPROVED or VERIFIED, then run 'ske docs check'.");
    }
  }
  return lines.join("\n");
}

export function formatDocsStatusReport(result) {
  const lines = [
    `docs status: profile=${result.profile} core=${result.summary.presentCore}/${result.summary.requiredCore} conditional=${result.summary.presentConditional}/4 placeholders=${result.summary.remainingPlaceholders}`,
  ];
  for (const d of result.docs) {
    const reqTag = d.required ? "core*" : d.kind;
    if (!d.exists) {
      lines.push(`  - [${reqTag}] ${d.path}: ${d.required ? "MISSING" : "not-created"}`);
      continue;
    }
    const extra = [];
    if (d.placeholders > 0) extra.push(`placeholders=${d.placeholders}`);
    if (d.hasMermaid === false) extra.push("missing-mermaid");
    if (d.lastSyncedCommit) extra.push(`synced=${d.lastSyncedCommit.slice(0, 8)}`);
    const suffix = extra.length > 0 ? ` (${extra.join(", ")})` : "";
    lines.push(`  - [${reqTag}] ${d.path}: ${d.status}${suffix}`);
  }
  for (const w of result.warnings) lines.push(`  WARNING: ${w}`);
  return lines.join("\n");
}

export function formatDocsCheckReport(result) {
  const lines = [formatDocsStatusReport(result)];
  if (result.ok) {
    lines.push(`SKE docs check OK${result.warnings.length ? ` (${result.warnings.length} warning(s))` : ""}`);
  } else {
    for (const e of result.errors) lines.push(`  ERROR: ${e}`);
    lines.push(`SKE docs check FAILED: ${result.errors.length} error(s)`);
  }
  return lines.join("\n");
}
