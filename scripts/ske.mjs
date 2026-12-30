#!/usr/bin/env node
// SKE tooling core (Node >=18, ESM, zero runtime dependencies).
// Subcommands: check [root] | sync [root] | init [targetDir] [--preset <minimal|standard|robotics>] [--dry-run] [--force] [--json]
// Node is SKE tooling only — never a dependency of user projects.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, rmSync, rmdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { checkSafePathInRoot, listSkillDirs as listSharedSkillDirs, readPackageVersion, SKE_PACKAGE_ROOT, walkFiles as walkSharedFiles } from "./fs-safe.mjs";
import { scanProject } from "./intel/store.mjs";
import { estimateTokens, formatContextMarkdown, retrieveContext } from "./intel/context.mjs";
import { analyzeImpact, formatImpactReport } from "./intel/impact.mjs";
import { adoptProject, formatAdoptReport } from "./intel/adopt.mjs";
import {
  auditProject,
  filterAuditResultBySeverity,
  formatAuditReport,
  formatAuditSummaryReport,
  summarizeAuditResult,
  VALID_AUDIT_SEVERITIES,
} from "./intel/audit.mjs";
import { formatCapabilitiesTable, loadRegistry, REGISTRY_PATH, SCHEMA_PATH } from "./registry.mjs";
import { evaluateGuard, formatGuardReport } from "./governance.mjs";
import { formatSecretReport, parseGitleaksJsonReport, scanFilesForSecrets, SECRET_SCAN_BUILD_DIRS } from "./security.mjs";
import { formatE2eReport, runE2e } from "./e2e.mjs";
import { evaluatePreflight, formatPreflightReport } from "./preflight.mjs";
import { initProject, formatInitReport, getRequiredProjectFiles, computeExcludeEntries, getFileOwnership, MANIFEST_REL, resolveProfileAndPreset, sha256Content, VALID_MODES, VALID_PRESETS, VALID_PROFILES, writeFileAtomic } from "./init.mjs";
import { inspectManagedExclude, readPendingExclude, syncPendingExclude, writeManagedExclude } from "./exclude.mjs";
import { hasManualEdit, renderAllAdapterTargets } from "./adapters/renderer.mjs";
import { loadAdapterManifests } from "./adapters/manifest.mjs";
import { prepareRelease, prepareStageRelease } from "./release-prep.mjs";
import { formatCiReport, generateCiWorkflows, VALID_CD_TARGETS, validateCiTemplates } from "./ci-templates.mjs";
import {
  checkProjectDocs,
  formatDocsCheckReport,
  formatDocsInitReport,
  formatDocsStatusReport,
  initProjectDocs,
  inspectProjectDocs,
  parseWithDocsArg,
  VALID_CONDITIONAL_DOCS,
  validateProjectDocTemplates,
} from "./docs-engine.mjs";
import { evaluateNext, formatNextReport } from "./next.mjs";
import { buildReviewBundle, formatReviewSummary, writeReviewBundleAtomic } from "./review-bundle.mjs";
import {
  claimTask,
  createTask,
  DEFAULT_LEASE_TTL_MS,
  formatTaskResult,
  getTaskStatus,
  heartbeatTask,
  integrateTask,
  listTasks,
  markTaskReady,
  migrateLegacyTask,
  reclaimTask,
  releaseTask,
  startTask,
  validateIsolatedTasks,
} from "./task-isolation.mjs";
import { startMcpServer } from "./mcp-server.mjs";
import {
  addSkillPack,
  formatAddReport,
  formatRemoveReport,
  formatSkillPacksList,
  getInstalledExtensionExcludeEntries,
  listSkillPacks,
  loadSkillPackCatalog,
  removeSkillPack,
  validateExtensionManifestsCatalog,
  validateExtensionsState,
  validateInstalledExtensionsGraph,
  validateProjectProfileCatalog,
  validateSkillPackCatalog,
} from "./extensions.mjs";

const MIN_NODE = 18;

function failFriendly(msg) {
  console.error(msg);
  console.error("SKE tooling requires Node.js >= 18 (https://nodejs.org/).");
  console.error("Install Node, then re-run. SKE projects do not depend on Node at runtime.");
}

function nodeOk() {
  const major = Number(process.versions.node.split(".")[0]);
  return major >= MIN_NODE;
}

class Errors {
  constructor() { this.list = []; this.count = 0; }
  add(msg) { this.list.push(msg); }
  bump(n = 1) { this.count += n; }
}

function toPosix(p) { return p.split(sep).join("/"); }

const SKIP_DIRS = new Set([".git", "node_modules", ".venv", "__pycache__", ".pytest_cache", ".ruff_cache", ".worktrees", "dist", "build"]);

const SKILLS_ROOT = ".agents/skills";
const GENERATED_SKILL_TARGETS = [
  { dir: ".claude/skills", manifest: ".claude/skills/.ske-generated.json" },
];

function readText(root, rel) {
  const p = join(root, rel);
  if (!existsSync(p) || !statSync(p).isFile()) return null;
  return readFileSync(p, "utf8");
}

function frontmatter(text) {
  if (text == null) return null;
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return m ? m[1] : null;
}

const DEFAULT_BUDGET = {
  alwaysLoadedMaxTokens: 2000, agentsMaxLines: 100, adapterMaxLines: 20,
  stateMaxLines: 60, handoffMaxLines: 80, taskPacketMaxLines: 40,
};

function loadConfig(root) {
  const text = readText(root, "ske.config.json");
  const cfg = { profile: "mvp", steered: false, preset: "unset", budget: { ...DEFAULT_BUDGET }, gates: { tbdVerifyBlockedInProduction: true }, upgrade: { sourceRef: "upstream/main", operatorOwned: [] } };
  if (text == null) return cfg;
  try {
    const parsed = JSON.parse(text);
    return {
      ...cfg, ...parsed,
      budget: { ...DEFAULT_BUDGET, ...(parsed.budget ?? {}) },
      gates: { ...cfg.gates, ...(parsed.gates ?? {}) },
      upgrade: { ...cfg.upgrade, ...(parsed.upgrade ?? {}) },
    };
  } catch {
    return cfg;
  }
}

function walkMd(root, dirs) {
  const out = [];
  for (const d of dirs) {
    const base = join(root, d);
    if (!existsSync(base)) continue;
    const stack = [base];
    while (stack.length) {
      const cur = stack.pop();
      for (const e of readdirSync(cur, { withFileTypes: true })) {
        const full = join(cur, e.name);
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) stack.push(full); }
        else if (e.isFile() && e.name.endsWith(".md")) out.push(full);
      }
    }
  }
  return out;
}

function sha256File(path) {
  // ponytail: normalize CRLF -> LF before hashing; .gitattributes stores text as LF but Windows checkouts may be CRLF, and generated-copy equality must hold cross-OS. Binary files keep raw bytes.
  const buf = readFileSync(path);
  const textish = /\.(md|json|txt|ya?ml|mjs|js|ts|sh|ps1)$/i.test(path) || buf.includes(0) === false;
  const data = textish ? buf.toString("utf8").replace(/\r\n/g, "\n") : buf;
  return createHash("sha256").update(data).digest("hex");
}

function listSkillDirs(root, relDir = SKILLS_ROOT) {
  return listSharedSkillDirs(root, relDir, { rejectSymlinks: true });
}

function dirFiles(root, relDir) {
  const base = join(root, relDir);
  const out = [];
  if (!existsSync(base)) return out;
  const stack = [base];
  while (stack.length) {
    const cur = stack.pop();
    for (const e of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, e.name);
      if (e.isSymbolicLink()) throw new Error(`Symlink not allowed in managed skill path: ${toPosix(relative(root, full))}`);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) out.push(toPosix(relative(base, full)));
    }
  }
  return out.sort();
}

function canonicalSkillFiles(root) {
  const files = {};
  for (const name of listSkillDirs(root)) {
    const dirRel = `${SKILLS_ROOT}/${name}`;
    for (const f of dirFiles(root, dirRel)) {
      const rel = `${name}/${f}`;
      files[rel] = { source: `${dirRel}/${f}`, sha256: sha256File(join(root, dirRel, f)) };
    }
  }
  return files;
}

function listSymlinks(root, dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isSymbolicLink()) out.push(full);
    else if (e.isDirectory()) listSymlinks(root, full, out);
  }
  return out;
}

// ---- check ---------------------------------------------------------------

const REQUIRED = [
  "AGENTS.md", "GEMINI.md", "CLAUDE.md", "README.md", "VERIFY.md", "opencode.json",
  "templates/core-instructions.json", "docs/schemas/adapter-manifest.schema.json",
  "scripts/adapters/manifest.mjs", "scripts/adapters/renderer.mjs",
  ".opencode/agents/lead.md", ".opencode/agents/architect.md", ".opencode/agents/research.md",
  ".opencode/agents/security.md", ".opencode/agents/verifier.md", ".opencode/agents/builder.md",
  ".opencode/commands/steer.md", ".opencode/commands/status.md", ".opencode/commands/plan.md",
  ".opencode/commands/task.md", ".opencode/commands/research.md", ".opencode/commands/verify.md",
  ".opencode/commands/handoff.md", ".opencode/commands/refactor.md",
  ".agents/skills/steer/SKILL.md", ".agents/skills/task-protocol/SKILL.md",
  ".agents/skills/invariants/SKILL.md", ".agents/skills/milestone-gate/SKILL.md",
  ".agents/skills/verify/SKILL.md", ".agents/skills/handoff/SKILL.md",
  ".claude/skills/.ske-generated.json",
  "docs/project/agent-state.md", "docs/project/agent-contract.md", "docs/project/AUTONOMOUS_BUILDER.md",
  "docs/project/invariant-cheatsheet.md", "docs/project/clean-code-rules.md", "docs/project/architecture.md",
  "docs/project/requirements.md", "docs/project/code-ownership.md", "docs/project/REPO_BOUNDARY.md",
  "docs/project/RESEARCH_SOURCES.md", "docs/project/task-packet-template.md",
  "docs/project/discovery-template.md",
  "docs/project/decision-log.md", "docs/project/risk-register.md",
  "docs/adr/ADR-000-template.md", "docs/adr/ADR-001-ske-meta-architecture.md",
  "docs/presets/README.md", "docs/presets/generic.md", "docs/presets/fullstack-web.md",
  "docs/presets/frontend-web.md", "docs/presets/backend-api.md", "docs/presets/mobile.md",
  "docs/presets/desktop.md", "docs/presets/data-ml-ai.md", "docs/presets/cli-library.md",
  "docs/presets/automation-devops.md", "docs/presets/game-interactive.md",
  "docs/presets/systems-embedded.md", "docs/presets/custom.md",
  "docs/harnesses.md", "docs/i18n/README.md", "docs/i18n/id/README.md",
  "LICENSE", "CONTRIBUTING.md", "SECURITY.md", "CHANGELOG.md",
  "scripts/ske-init.ps1", "scripts/ske-init.sh",
  "examples/steer-transcript.md", "examples/cli-todo/README.md",
  "examples/cli-todo/pyproject.toml", "examples/cli-todo/STEERED-SNAPSHOT.md",
  "examples/cli-todo/src/todo_app/core.py", "examples/cli-todo/src/todo_app/store.py",
  "examples/cli-todo/src/todo_app/cli.py", "examples/cli-todo/tests/test_todo.py",
  ".github/workflows/ci.yml",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/ISSUE_TEMPLATE/bug_report.yml", ".github/ISSUE_TEMPLATE/feature_request.yml",
  ".github/ISSUE_TEMPLATE/config.yml",
  ".handoff/STATE.md", ".handoff/latest.md", ".handoff/plans/PLAN-REGISTER.md", ".handoff/tasks/TASK-INDEX.md",
  "docs/project/threat-model.md", ".github/dependabot.yml", "hooks/pre-commit",
  ".claude/settings.json",
  "ske.config.json", "docs/schemas/ske.config.schema.json", "docs/PROFILES.md",
  "docs/mcp.md", "mcp.example.json", "docs/i18n/zh-CN/README.md", "docs/i18n/ar/README.md",
  "docs/project/stack-selection.md", "docs/blueprints/README.md",
  "docs/blueprints/database.md", "docs/blueprints/auth.md", "docs/blueprints/secrets-management.md",
  "docs/blueprints/ci-cd.md", "docs/blueprints/infrastructure-as-code.md",
  "docs/blueprints/observability.md", "docs/blueprints/backup-rollback.md",
  "docs/blueprints/container.md", "docs/blueprints/orchestration.md",
  ".agents/skills/mvp/SKILL.md", ".opencode/commands/mvp.md",
  ".agents/skills/promote/SKILL.md", ".opencode/commands/promote.md",
  "docs/roles.md", "docs/adr/ADR-007-neutral-skill-home.md",
  ".handoff/tasks/TASK-000-EXAMPLE.md", ".handoff/research/BRIEF-TEMPLATE.md",
  ".handoff/steering/STEER-TEMPLATE.md", "scripts/ske-check.ps1",
];

function testRequired(root, errs) {
  for (const rel of REQUIRED) {
    if (!existsSync(join(root, rel))) errs.add(`Missing required file: ${rel}`);
  }
  errs.bump(REQUIRED.length);
}

function parseJson(text, rel, errs) {
  try { return JSON.parse(text); }
  catch (e) { errs.add(`Invalid JSON in ${rel}: ${e.message}`); return null; }
}

function testJson(root, errs) {
  const parsed = {};
  for (const rel of ["opencode.json", ".claude/settings.json", ".claude/skills/.ske-generated.json", "ske.config.json", "docs/schemas/ske.config.schema.json"]) {
    const text = readText(root, rel);
    if (text == null) continue;
    parsed[rel] = parseJson(text, rel, errs);
    errs.bump();
  }
  const cfg = parsed["opencode.json"];
  if (cfg) {
    const agentRel = `.opencode/agents/${cfg.default_agent}.md`;
    if (!existsSync(join(root, agentRel))) {
      errs.add(`opencode.json default_agent '${cfg.default_agent}' has no ${agentRel}`);
    }
    for (const [name, cmd] of Object.entries(cfg.command ?? {})) {
      const tpl = String(cmd.template ?? "");
      for (const m of tpl.matchAll(/\{file:([^}]+)\}/g)) {
        if (!existsSync(join(root, m[1]))) errs.add(`opencode.json command '${name}' references missing template file: ${m[1]}`);
      }
      if (cmd.agent && !existsSync(join(root, `.opencode/agents/${cmd.agent}.md`))) {
        errs.add(`opencode.json command '${name}' references missing agent: ${cmd.agent}`);
      }
    }
    errs.bump();
  }
}

function mdFiles(root) {
  const out = [];
  for (const n of ["AGENTS.md", "GEMINI.md", "CLAUDE.md", "README.md", "VERIFY.md", "CONTRIBUTING.md", "SECURITY.md", "CHANGELOG.md"]) {
    const p = join(root, n);
    if (existsSync(p)) out.push(p);
  }
  return out.concat(walkMd(root, ["docs", ".opencode", ".github", "examples"]));
}

function testFrontmatter(root, errs) {
  if (existsSync(join(root, ".opencode/agents"))) {
    for (const f of walkMd(root, [".opencode/agents"])) {
      const rel = toPosix(relative(root, f));
      const fm = frontmatter(readFileSync(f, "utf8"));
      if (fm == null) { errs.add(`Missing YAML frontmatter: ${rel}`); continue; }
      if (!/^description:\s*\S/m.test(fm)) errs.add(`Frontmatter missing description: ${rel}`);
      if (!/^mode:\s*\S/m.test(fm)) errs.add(`Agent frontmatter missing mode: ${rel}`);
      errs.bump();
    }
  }
  const commandsDir = join(root, ".opencode/commands");
  if (existsSync(commandsDir)) {
    for (const name of readdirSync(commandsDir).filter((n) => n.endsWith(".md"))) {
      if (!readFileSync(join(commandsDir, name), "utf8").trim()) {
        errs.add(`Empty command file: .opencode/commands/${name}`);
      }
      errs.bump();
    }
  }
}

function testCanonicalSkills(root, errs) {
  let names = [];
  try { names = listSkillDirs(root); } catch (e) { errs.add(e.message); return; }
  if (names.length === 0) { errs.add(`No canonical skills found under ${SKILLS_ROOT}`); return; }
  for (const name of names) {
    const rel = `${SKILLS_ROOT}/${name}/SKILL.md`;
    const full = join(root, rel);
    if (!existsSync(full)) { errs.add(`Canonical skill missing ${rel}`); continue; }
    const fm = frontmatter(readFileSync(full, "utf8"));
    if (fm == null) { errs.add(`Missing YAML frontmatter: ${rel}`); continue; }
    if (!/^description:\s*\S/m.test(fm)) errs.add(`Frontmatter missing description: ${rel}`);
    const declared = (fm.match(/^name:\s*(\S+)/m) ?? [])[1];
    if (!declared) errs.add(`Skill frontmatter missing name: ${rel}`);
    else if (declared !== name) errs.add(`Skill name '${declared}' does not match folder '${name}': ${rel}`);
    errs.bump();
  }
}

function testGeneratedSkills(root, errs) {
  let canonical;
  try { canonical = canonicalSkillFiles(root); } catch (e) { errs.add(e.message); return; }
  const canonicalSkillPaths = new Set(
    Object.values(canonical).map((m) => m.source).filter((s) => s.endsWith("/SKILL.md")),
  );
  const allowedGenerated = new Set();
  for (const target of GENERATED_SKILL_TARGETS) {
    const dir = join(root, target.dir);
    const manifestRel = target.manifest;
    const manifestPath = join(root, manifestRel);
    if (!existsSync(manifestPath)) { errs.add(`Missing generated skill manifest: ${manifestRel}`); continue; }
    let manifest;
    try { manifest = JSON.parse(readFileSync(manifestPath, "utf8")); } catch (e) { errs.add(`Invalid JSON in ${manifestRel}: ${e.message}`); continue; }
    if (manifest.generated_by !== "ske sync" || manifest.source_root !== SKILLS_ROOT || typeof manifest.files !== "object" || manifest.files === null) {
      errs.add(`${manifestRel} is not a valid ske sync generated manifest`);
      continue;
    }
    const listed = manifest.files;
    for (const [rel, meta] of Object.entries(listed)) {
      if (!meta || typeof meta.source !== "string" || typeof meta.sha256 !== "string") { errs.add(`${manifestRel}: invalid entry '${rel}'`); continue; }
      if (!canonical[rel]) { errs.add(`${manifestRel}: stale entry '${rel}' (run node scripts/ske.mjs sync)`); continue; }
      const src = canonical[rel];
      if (meta.source !== src.source) errs.add(`${manifestRel}: source mismatch for '${rel}' (expected ${src.source})`);
      if (meta.sha256 !== src.sha256) errs.add(`${manifestRel}: source hash changed for '${rel}' (run node scripts/ske.mjs sync)`);
      const destRel = `${target.dir}/${rel}`;
      const destPath = join(root, destRel);
      if (!existsSync(destPath)) { errs.add(`Generated copy missing: ${destRel} (run node scripts/ske.mjs sync)`); continue; }
      if (sha256File(destPath) !== src.sha256) errs.add(`Generated copy differs from source: ${destRel} (run node scripts/ske.mjs sync)`);
      allowedGenerated.add(destRel);
      errs.bump();
    }
    for (const rel of Object.keys(canonical)) {
      if (!(rel in listed)) errs.add(`${manifestRel}: missing generated entry '${rel}' (run node scripts/ske.mjs sync)`);
    }
    const manifestFileRel = toPosix(relative(dir, manifestPath));
    for (const f of dirFiles(root, target.dir)) {
      if (f === manifestFileRel) continue;
      if (!(f in listed)) errs.add(`Unregistered file in generated target: ${target.dir}/${f} (run node scripts/ske.mjs sync)`);
    }
    errs.bump();
  }
  const allowedPackTemplates = new Set();
  const packCatalog = loadSkillPackCatalog(root);
  if (packCatalog.ok) {
    for (const p of packCatalog.packs) {
      if (typeof p?.templateRef === "string" && p.templateRef.startsWith("templates/skill-packs/")) {
        allowedPackTemplates.add(p.templateRef);
      }
    }
  }
  for (const f of walkFiles(root)) {
    if (f.split(sep).at(-1) !== "SKILL.md") continue;
    const rel = toPosix(relative(root, f));
    if (canonicalSkillPaths.has(rel) || allowedGenerated.has(rel) || allowedPackTemplates.has(rel)) continue;
    errs.add(`Duplicate/unregistered SKILL.md (not canonical ${SKILLS_ROOT} and not a hash-verified generated copy): ${rel}`);
    errs.bump();
  }
  const symlinks = new Set();
  for (const relDir of [SKILLS_ROOT, ...GENERATED_SKILL_TARGETS.map((t) => t.dir)]) {
    for (const s of listSymlinks(root, join(root, relDir))) symlinks.add(s);
  }
  for (const s of listSymlinks(root, root)) if (s.split(sep).at(-1) === "SKILL.md") symlinks.add(s);
  for (const s of symlinks) {
    errs.add(`Symlink not allowed in managed skill path: ${toPosix(relative(root, s))}`);
    errs.bump();
  }
}

const PATH_RE = /(?<![\w/\\.-])((?:docs|\.opencode|\.handoff|\.agents|\.claude|\.github|examples|scripts)\/[A-Za-z0-9_./-]+\.(?:md|json|ps1|ya?ml|toml|sh))/g;

function isExampleSnapshot(rel, ref) {
  if (
    ref === ".agents/skills.json" ||
    ref === ".handoff/DISCOVERY.md" ||
    ref === ".github/workflows/ske-ci.yml" ||
    ref === ".github/workflows/ske-cd.yml" ||
    ref === "docs/PRD.md" ||
    ref === "docs/ARCHITECTURE.md" ||
    ref === "docs/SECURITY.md" ||
    ref === "docs/API_SPEC.md" ||
    ref === "docs/DATA_MODEL.md" ||
    ref === "docs/DESIGN_SYSTEM.md" ||
    ref === "docs/OPERATIONS.md"
  ) return true;
  return rel.startsWith("examples/") &&
    (/^docs\/adr\/ADR-[^/]*-stack-[^/]*\.md$/.test(ref) || /^\.handoff\/steering\/STEER-[^/]*\.md$/.test(ref));
}

function testInternalPaths(root, errs) {
  for (const f of mdFiles(root)) {
    const rel = toPosix(relative(root, f));
    const text = readFileSync(f, "utf8");
    if (!text) continue;
    for (const m of text.matchAll(PATH_RE)) {
      const ref = m[1].replace(/\.$/, "");
      if (ref.includes("..") || ref.includes("<")) continue;
      if (!existsSync(join(root, ref)) && !isExampleSnapshot(rel, ref)) {
        errs.add(`Broken path reference '${ref}' in ${rel}`);
      }
      errs.bump();
    }
  }
}

function testI18n(root, errs) {
  const base = join(root, "docs/i18n");
  if (!existsSync(base)) return;
  for (const locale of readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    for (const f of walkMd(root, [`docs/i18n/${locale.name}`])) {
      const rel = toPosix(relative(root, f));
      const fm = frontmatter(readFileSync(f, "utf8"));
      if (fm == null) { errs.add(`Derived translation missing frontmatter: ${rel}`); continue; }
      for (const field of ["derived_from", "lang", "synced_rev"]) {
        if (!new RegExp(`^${field}:\\s*\\S`, "m").test(fm)) errs.add(`i18n header missing '${field}': ${rel}`);
      }
      const source = (fm.match(/^derived_from:\s*(\S+)/m) ?? [])[1];
      if (source && !existsSync(join(root, source))) errs.add(`i18n derived_from missing: '${source}' in ${rel}`);
      errs.bump();
    }
  }
}

function testSteeredState(root, errs) {
  const text = readText(root, "docs/project/agent-state.md");
  if (text == null) return;
  const fm = frontmatter(text);
  if (fm == null) { errs.add("agent-state.md missing frontmatter"); return; }
  const cfg = loadConfig(root);
  const steered = cfg.steered === true;
  const preset = String(cfg.preset ?? "");
  const mirrorSteered = fm.match(/^steered:\s*(true|false)\s*$/m);
  const mirrorPreset = fm.match(/^preset:\s*"?([^"\r\n]+)"?/m);
  if (mirrorSteered && (mirrorSteered[1] === "true") !== steered) {
    errs.add(`agent-state.md mirror 'steered: ${mirrorSteered[1]}' conflicts with ske.config.json steered=${steered} (config is SSOT)`);
  }
  if (mirrorPreset && mirrorPreset[1].trim() !== preset) {
    errs.add(`agent-state.md mirror 'preset: ${mirrorPreset[1].trim()}' conflicts with ske.config.json preset=${preset} (config is SSOT)`);
  }
  let markers = 0;
  const hits = [];
  for (const rel of ["VERIFY.md", "docs/project/invariant-cheatsheet.md"]) {
    const t = readText(root, rel);
    if (t == null) continue;
    const c = (t.match(/TBD-PRESET/g) ?? []).length;
    if (c > 0) { hits.push(`${rel} (${c})`); markers += c; }
  }
  if (steered) {
    if (markers > 0) errs.add(`steered: true but TBD-PRESET markers remain in: ${hits.join(", ")}`);
    if (!preset || preset === "unset") errs.add("steered: true requires a preset in agent-state.md");
    else if (!existsSync(join(root, `docs/presets/${preset}.md`))) errs.add(`steered: true but preset '${preset}' has no docs/presets/${preset}.md`);
    const adrDir = join(root, "docs/adr");
    const stackAdrs = existsSync(adrDir) ? readdirSync(adrDir).filter((n) => /^ADR-.*-stack-.*\.md$/.test(n)) : [];
    if (stackAdrs.length === 0) errs.add("steered: true requires a stack ADR at docs/adr/ADR-<NNN>-stack-<slug>.md (example: docs/adr/ADR-002-stack-web-astro.md). Template: docs/project/adr-stack-template.md");
  }
  console.log(`state: steered=${steered} preset=${preset} tbd-preset-markers=${markers}`);
  errs.bump();
}

// ---- budget & mandate (T3) ------------------------------------------------

const ALWAYS_LOADED = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];

function testBudget(root, errs) {
  const b = loadConfig(root).budget;
  const files = new Map();
  const addFile = (rel) => {
    if (files.has(rel)) return;
    const t = readText(root, rel);
    if (t == null) { errs.add(`Always-loaded file missing: ${rel}`); return; }
    files.set(rel, t);
  };
  for (const rel of ALWAYS_LOADED) addFile(rel);
  const cfgText = readText(root, "opencode.json");
  if (cfgText) {
    try { for (const p of JSON.parse(cfgText).instructions ?? []) addFile(p); } catch { /* reported by testJson */ }
  }
  let total = 0;
  for (const [rel, t] of files) {
    const tok = estimateTokens(t);
    const lines = t.trimEnd().split(/\r?\n/).length;
    total += tok;
    console.log(`budget: ${rel} ${lines} lines, ~${tok} tokens`);
    const limit = rel === "AGENTS.md" ? b.agentsMaxLines
      : (rel === "CLAUDE.md" || rel === "GEMINI.md") ? b.adapterMaxLines
        : rel === ".handoff/STATE.md" ? b.stateMaxLines
          : null;
    if (limit && lines > limit) errs.add(`${rel} exceeds ${limit} lines (${lines})`);
    errs.bump();
  }
  console.log(`budget: total ~${total} / ${b.alwaysLoadedMaxTokens} tokens`);
  if (total > b.alwaysLoadedMaxTokens) errs.add(`Always-loaded context exceeds budget: ~${total} > ${b.alwaysLoadedMaxTokens} tokens`);
  errs.bump();
}

function testAdapters(root, errs) {
  const manifestRes = loadAdapterManifests(root);
  if (!manifestRes.ok) {
    for (const e of manifestRes.errors) errs.add(`Adapter manifest: ${e}`);
    return;
  }
  if (manifestRes.dirMissing) return;
  console.log(`adapters: ${manifestRes.manifests.length} manifest(s) valid`);
  errs.bump(manifestRes.manifests.length);

  const rendered = renderAllAdapterTargets(root);
  if (!rendered.ok) {
    for (const e of rendered.errors) errs.add(`Adapter render: ${e}`);
    return;
  }
  for (const t of rendered.targets) {
    const existing = readText(root, t.path);
    if (existing == null) {
      errs.add(`Generated adapter file missing: ${t.path} (run ske sync)`);
      continue;
    }
    const normExisting = existing.replace(/\r\n/g, "\n");
    const normRendered = t.content.replace(/\r\n/g, "\n");
    if (normExisting !== normRendered) {
      errs.add(`Adapter drift detected in ${t.path} (run ske sync to regenerate from ${t.templateRef})`);
    }
    if (t.lineCount > t.maxLines) {
      errs.add(`Rendered ${t.path} exceeds maxLines (${t.lineCount} > ${t.maxLines})`);
    }
    errs.bump();
  }
}

function testInvariantsMandate(root, errs) {
  const t = readText(root, `${SKILLS_ROOT}/task-protocol/SKILL.md`);
  if (t == null) return;
  if (!t.includes("INVARIANTS-BEFORE-BUILDER") || !t.includes("invariant-cheatsheet.md")) {
    errs.add("task-protocol missing INVARIANTS-BEFORE-BUILDER mandate (must reference invariant-cheatsheet.md)");
  }
  errs.bump();
}

function testLineBudgets(root, errs) {
  const b = loadConfig(root).budget;
  for (const [rel, max] of [[".handoff/latest.md", b.handoffMaxLines], [".handoff/STATE.md", b.stateMaxLines]]) {
    const t = readText(root, rel);
    if (t == null) continue;
    const lines = t.trimEnd().split(/\r?\n/).length;
    if (lines > max) errs.add(`${rel} exceeds ${max} lines (${lines}); compact per handoff skill`);
    errs.bump();
  }
}

function testTemplateFence(root, errs) {
  const t = readText(root, "docs/project/task-packet-template.md");
  if (t == null) return;
  const max = loadConfig(root).budget.taskPacketMaxLines;
  const fences = [];
  t.split(/\r?\n/).forEach((l, i) => { if (l.startsWith("```")) fences.push(i); });
  if (fences.length < 2) { errs.add("task-packet-template.md missing fenced template block"); return; }
  const body = fences[1] - fences[0] - 1;
  if (body > max) errs.add(`task-packet-template.md fence body exceeds ${max} lines (${body})`);
  errs.bump();
}

// ---- config schema (T6 / BUG-02 unified validator) -----------------------

const CONFIG_SCHEMA_REL = "docs/schemas/ske.config.schema.json";

function loadConfigSchema(root) {
  const localPath = join(root, ...CONFIG_SCHEMA_REL.split("/"));
  const pkgPath = join(SKE_PACKAGE_ROOT, ...CONFIG_SCHEMA_REL.split("/"));
  const schemaPath = existsSync(localPath) ? localPath : pkgPath;
  if (!existsSync(schemaPath)) return null;
  try {
    return JSON.parse(readFileSync(schemaPath, "utf8"));
  } catch {
    return null;
  }
}

function validateValueAgainstSchema(value, schema, pathLabel, errors) {
  if (!schema || typeof schema !== "object") return;
  if ("const" in schema) {
    if (value !== schema.const) {
      errors.push(`${pathLabel} must be ${JSON.stringify(schema.const)} (got ${JSON.stringify(value)})`);
    }
    return;
  }
  if (Array.isArray(schema.enum)) {
    if (!schema.enum.includes(value)) {
      errors.push(`${pathLabel} must be one of [${schema.enum.join(", ")}] (got ${JSON.stringify(value)})`);
    }
    return;
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actualType = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    const isInt = actualType === "number" && Number.isInteger(value);
    const typeOk = types.some((t) => (t === "integer" ? isInt : t === actualType));
    if (!typeOk) {
      errors.push(`${pathLabel} must be ${types.join("|")} (got ${actualType})`);
      return;
    }
  }
  if (typeof value === "string" && Number.isInteger(schema.minLength) && value.length < schema.minLength) {
    errors.push(`${pathLabel} must have length >= ${schema.minLength}`);
  }
  if (typeof value === "number") {
    if (Number.isFinite(schema.minimum) && value < schema.minimum) {
      errors.push(`${pathLabel} must be >= ${schema.minimum} (got ${value})`);
    }
    if (Number.isFinite(schema.maximum) && value > schema.maximum) {
      errors.push(`${pathLabel} must be <= ${schema.maximum} (got ${value})`);
    }
  }
  if (Array.isArray(value)) {
    if (Number.isInteger(schema.minItems) && value.length < schema.minItems) {
      errors.push(`${pathLabel} must contain at least ${schema.minItems} item(s)`);
    }
    if (schema.items) {
      value.forEach((item, idx) => validateValueAgainstSchema(item, schema.items, `${pathLabel}[${idx}]`, errors));
    }
    return;
  }
  if (value && typeof value === "object") {
    const props = schema.properties ?? {};
    for (const req of schema.required ?? []) {
      if (!(req in value)) {
        errors.push(`${pathLabel} missing required property '${req}'`);
      }
    }
    for (const [k, v] of Object.entries(value)) {
      if (k === "$schema") continue;
      if (Object.prototype.hasOwnProperty.call(props, k)) {
        validateValueAgainstSchema(v, props[k], `${pathLabel}.${k}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${pathLabel} has unexpected property '${k}'`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        validateValueAgainstSchema(v, schema.additionalProperties, `${pathLabel}.${k}`, errors);
      }
    }
  }
}

export function validateConfigAgainstSchema(cfg, root, { mode = "template" } = {}) {
  const errors = [];
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
    return ["ske.config.json must be a JSON object"];
  }
  const schema = loadConfigSchema(root);
  if (!schema) {
    errors.push(`Missing config schema: ${CONFIG_SCHEMA_REL}`);
    return errors;
  }
  // Allow minimal v0.1 starter configs in project mode when optional v0.2 sections aren't present yet,
  // while still validating every property that IS present against the single schema SSOT.
  const effectiveSchema = mode === "project"
    ? { ...schema, required: ["version", "profile", "preset"] }
    : schema;
  validateValueAgainstSchema(cfg, effectiveSchema, "ske.config.json", errors);

  if (cfg.steered) {
    const adrs = existsSync(join(root, "docs/adr")) ? readdirSync(join(root, "docs/adr")) : [];
    if (!adrs.some((n) => /-stack-.*\.md$/.test(n))) {
      errors.push("ske.config.json steered=true requires a stack ADR at docs/adr/ADR-<NNN>-stack-<slug>.md (example: docs/adr/ADR-002-stack-web-astro.md). Template: docs/project/adr-stack-template.md");
    }
  }
  return errors;
}

function testConfigSchema(root, errs) {
  const text = readText(root, "ske.config.json");
  if (text == null) return;
  let cfg;
  try { cfg = JSON.parse(text); } catch { errs.add("Invalid JSON in ske.config.json"); return; }
  for (const e of validateConfigAgainstSchema(cfg, root, { mode: "template" })) {
    errs.add(e);
  }
  console.log(`config: profile=${cfg.profile} preset=${cfg.preset} mode=${cfg.mode ?? "unset"} steered=${cfg.steered}`);
  errs.bump();
}

// ---- MCP template (opt-in only) ------------------------------------------

const MCP_PIN = "@upstash/context7-mcp@4.9.15";

function testMcpTemplate(root, errs) {
  const text = readText(root, "mcp.example.json");
  if (text == null) return;
  let doc;
  try { doc = JSON.parse(text); } catch (e) { errs.add(`Invalid JSON in mcp.example.json: ${e.message}`); return; }
  const servers = doc.mcpServers;
  if (!servers || typeof servers !== "object") { errs.add("mcp.example.json must have an mcpServers object"); return; }
  const entries = Object.entries(servers);
  if (entries.length !== 1 || entries[0][0] !== "context7") { errs.add("mcp.example.json must define exactly one server named 'context7'"); return; }
  const server = entries[0][1] ?? {};
  if (server.disabled !== true) errs.add("mcp.example.json context7 must stay disabled: true (opt-in only)");
  if (server.command !== "npx") errs.add("mcp.example.json context7 command must be 'npx'");
  const args = Array.isArray(server.args) ? server.args.map(String) : [];
  if (!args.includes(MCP_PIN)) errs.add(`mcp.example.json context7 must pin ${MCP_PIN}`);
  if (args.some((a) => /@latest$/.test(a))) errs.add("mcp.example.json must not use @latest");
  const envKey = server.env?.CONTEXT7_API_KEY;
  if (envKey !== "" && envKey != null) errs.add("mcp.example.json must not contain a CONTEXT7_API_KEY value (env name only, empty)");
  if (/(?:api[_-]?key|secret|token)\s*[:=]\s*["'][^"'\s]{8,}["']/i.test(text)) errs.add("mcp.example.json contains a secret-like value; never commit keys");
  const cfg = loadConfig(root);
  if (cfg.mcp?.pinned !== MCP_PIN) errs.add(`ske.config.json mcp.pinned must be '${MCP_PIN}'`);
  console.log(`mcp: pinned=${cfg.mcp?.pinned ?? "none"} template=${MCP_PIN} disabled=${server.disabled === true}`);
  errs.bump();
}

// ---- upgrade (T6) --------------------------------------------------------

function isOperatorOwned(rel, patterns) {
  return patterns.some((p) => {
    if (p.endsWith("/*") || p.endsWith("/")) {
      const base = p.replace(/\/\*?$/, "");
      return rel === base || rel.startsWith(base + "/");
    }
    if (p.includes("*")) {
      const re = new RegExp("^" + p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
      return re.test(rel);
    }
    return rel === p;
  });
}

function gitOut(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
}

function isPathSafeInRoot(root, rel) {
  return checkSafePathInRoot(root, rel, { allowAbsoluteInside: false, mustExist: false, rejectSymlink: true }).ok;
}

function getLocalDirtySet(root) {
  const dirty = new Set();
  const status = spawnSync("git", ["status", "--porcelain", "-z"], { cwd: root, encoding: "utf8" });
  if (status.status !== 0) return dirty;
  const parts = status.stdout.split("\0").filter(Boolean);
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    dirty.add(toPosix(entry.slice(3)));
    if ((xy[0] === "R" || xy[0] === "C") && i + 1 < parts.length) {
      dirty.add(toPosix(parts[++i]));
    }
  }
  return dirty;
}

function runManifestUpgrade(root, manifestPath, dryRun, { force = false, skeRoot = SKE_PACKAGE_ROOT } = {}) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (e) {
    console.error(`upgrade: invalid JSON in ${MANIFEST_REL}: ${e.message}`);
    return 2;
  }
  if (!manifest || typeof manifest !== "object" || typeof manifest.files !== "object" || manifest.files === null) {
    console.error(`upgrade: corrupt ${MANIFEST_REL} (missing 'files' object). Re-run 'ske init --force' to regenerate.`);
    return 2;
  }

  const cfg = loadConfig(root);
  const ownedPatterns = Array.isArray(cfg.upgrade?.operatorOwned) ? cfg.upgrade.operatorOwned : [];
  const preset = VALID_PRESETS.includes(manifest.preset) ? manifest.preset : (VALID_PRESETS.includes(cfg.preset) ? cfg.preset : "standard");
  const mode = VALID_MODES.includes(manifest.mode) ? manifest.mode : (VALID_MODES.includes(cfg.mode) ? cfg.mode : "local");
  const targetPkgVersion = readPackageVersion(skeRoot);

  const candidates = new Map();
  for (const [rel, meta] of Object.entries(manifest.files)) {
    candidates.set(toPosix(rel), {
      ownership: meta?.ownership ?? getFileOwnership(rel),
      prevHash: typeof meta?.sha256 === "string" ? meta.sha256 : null,
      templateRel: meta?.templateRel !== undefined ? meta.templateRel : null,
    });
  }
  // Ensure newly required managed files for the active preset are considered.
  for (const rel of getRequiredProjectFiles(preset)) {
    if (!candidates.has(rel)) {
      const defaultTpl = rel === ".handoff/DISCOVERY.md" ? "docs/project/discovery-template.md"
        : (rel === "ske.config.json" || rel === ".handoff/STATE.md") ? null
          : rel;
      candidates.set(rel, {
        ownership: getFileOwnership(rel),
        prevHash: null,
        templateRel: defaultTpl,
      });
    }
  }

  const toUpdate = [];
  const skippedOwned = [];
  const skippedLocalEdit = [];
  const skippedUnsafe = [];
  const unchanged = [];
  const nextFiles = { ...manifest.files };

  for (const [rel, info] of candidates.entries()) {
    if (!isPathSafeInRoot(root, rel)) {
      skippedUnsafe.push(rel);
      continue;
    }
    if (info.ownership === "operator-owned" || isOperatorOwned(rel, ownedPatterns)) {
      skippedOwned.push(rel);
      continue;
    }
    const tplRel = info.templateRel;
    if (!tplRel) continue;
    const tplFull = join(skeRoot, ...tplRel.split("/"));
    if (!existsSync(tplFull)) continue;
    const tplContent = readFileSync(tplFull);
    const tplHash = sha256Content(tplContent);

    const localFull = join(root, ...rel.split("/"));
    const localExists = existsSync(localFull);
    if (localExists) {
      const localHash = sha256Content(readFileSync(localFull));
      if (localHash === tplHash) {
        unchanged.push(rel);
        nextFiles[rel] = { sha256: tplHash, ownership: "ske-managed", templateRel: tplRel };
        continue;
      }
      if (info.prevHash && localHash !== info.prevHash && !force) {
        skippedLocalEdit.push(rel);
        continue;
      }
    }
    toUpdate.push({ rel, tplRel, tplContent, tplHash, isNew: !localExists });
  }

  console.log(`upgrade (manifest): v${manifest.skeVersion ?? "unknown"} -> v${targetPkgVersion} (mode=${mode}, preset=${preset})`);
  for (const f of skippedOwned) console.log(`  SKIP (operator-owned): ${f}`);
  for (const f of skippedLocalEdit) console.log(`  SKIP (local-edit-skipped, use --force to overwrite): ${f}`);
  for (const f of skippedUnsafe) console.log(`  SKIP (unsafe path): ${f}`);
  for (const item of toUpdate) {
    const verb = dryRun ? (item.isNew ? "WOULD ADD" : "WOULD UPDATE") : (item.isNew ? "ADD" : "UPDATE");
    console.log(`  ${verb}: ${item.rel}`);
  }
  if (toUpdate.length === 0 && skippedLocalEdit.length === 0) {
    console.log(`upgrade: up to date (${unchanged.length} managed file(s) unchanged).`);
  }

  if (!dryRun) {
    const prevManagedKeys = Object.keys(manifest.files).sort().join("|");
    for (const item of toUpdate) {
      writeFileAtomic(join(root, ...item.rel.split("/")), item.tplContent);
      nextFiles[item.rel] = { sha256: item.tplHash, ownership: "ske-managed", templateRel: item.tplRel };
    }
    const nextManifest = {
      ...manifest,
      version: 1,
      skeVersion: targetPkgVersion,
      mode,
      preset,
      updatedAt: new Date().toISOString(),
      files: nextFiles,
    };
    writeFileAtomic(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`);

    const nextManagedKeys = Object.keys(nextFiles).sort().join("|");
    if (mode === "local" && (prevManagedKeys !== nextManagedKeys || toUpdate.some((i) => i.isNew))) {
      const includeClaudeMd = "CLAUDE.md" in nextFiles || existsSync(join(root, "CLAUDE.md"));
      const excludeEntries = [...computeExcludeEntries(preset, { includeClaudeMd }), ...getInstalledExtensionExcludeEntries(root)];
      const excludeRes = writeManagedExclude(root, excludeEntries, { dryRun: false });
      if (!excludeRes.ok) {
        console.error(`upgrade: WARNING could not update .git/info/exclude: ${excludeRes.error}`);
      } else if (excludeRes.warning) {
        console.log(`upgrade: WARNING ${excludeRes.warning}`);
      }
    }

    if (skippedLocalEdit.length > 0) {
      console.error(`upgrade: incomplete (${skippedLocalEdit.length} local-edit-skipped conflict(s)). Review or re-run with --apply --force.`);
      return 1;
    }
    console.log(`upgrade: done (updated=${toUpdate.length}, unchanged=${unchanged.length}, skipped-owned=${skippedOwned.length}). Run 'ske check' to verify.`);
  } else {
    console.log(`upgrade: dry run only${skippedLocalEdit.length ? ` (${skippedLocalEdit.length} local-edit-skipped conflict(s) detected)` : ""} (add --apply to write).`);
  }
  return 0;
}

function runUpgrade(root, dryRun, { force = false } = {}) {
  const manifestPath = join(root, ...MANIFEST_REL.split("/"));
  if (existsSync(manifestPath)) {
    return runManifestUpgrade(root, manifestPath, dryRun, { force });
  }
  const cfg = loadConfig(root);
  const ref = cfg.upgrade.sourceRef || "upstream/main";
  const owned = cfg.upgrade.operatorOwned || [];
  const source = gitOut(["rev-parse", "--verify", ref], root);
  if (source == null) {
    console.error(`upgrade: no ${MANIFEST_REL} found and git ref '${ref}' is unavailable.`);
    console.error("Fix: for initialized projects run 'ske init --force' to create a managed manifest, or fetch upstream first (git fetch upstream).");
    return 2;
  }
  const sourceSha = source.trim();
  const changed = gitOut(["diff", "--name-only", "-z", "HEAD", sourceSha], root);
  if (changed == null) { console.error("upgrade: git diff failed (is this a git repo?)"); return 2; }
  const files = changed.split("\0").filter(Boolean).map(toPosix);
  const dirty = getLocalDirtySet(root);
  const toUpdate = [];
  const skippedOwned = [];
  const skippedDirty = [];
  const skippedUnsafe = [];
  for (const f of files) {
    if (!isPathSafeInRoot(root, f)) {
      skippedUnsafe.push(f);
    } else if (isOperatorOwned(f, owned)) {
      skippedOwned.push(f);
    } else if (dirty.has(f) && !force) {
      skippedDirty.push(f);
    } else {
      toUpdate.push(f);
    }
  }
  console.log(`upgrade: ${ref} (${sourceSha.slice(0, 8)}): ${files.length} changed file(s)`);
  for (const f of skippedOwned) console.log(`  SKIP (operator-owned): ${f}`);
  for (const f of skippedDirty) console.log(`  CONFLICT (local-modified, use --force to overwrite): ${f}`);
  for (const f of skippedUnsafe) console.log(`  SKIP (unsafe path): ${f}`);
  for (const f of toUpdate) console.log(`  ${dryRun ? "WOULD UPDATE" : "UPDATE"}: ${f}`);
  if (!dryRun) {
    let missingInSource = 0;
    for (const f of toUpdate) {
      const blob = spawnSync("git", ["show", `${sourceSha}:${f}`], { cwd: root });
      if (blob.status !== 0) {
        missingInSource += 1;
        console.log(`  SKIP (not present in ${sourceSha.slice(0, 8)}): ${f}`);
        continue;
      }
      writeFileAtomic(join(root, ...f.split("/")), blob.stdout);
    }
    if (skippedDirty.length > 0) {
      console.error(`upgrade: incomplete (${skippedDirty.length} local-modified conflict(s) skipped). Review or re-run with --force.`);
      return 1;
    }
    console.log(`upgrade: done${missingInSource ? ` (${missingInSource} deleted upstream, left untouched)` : ""}. Review the diff, then run node scripts/ske.mjs check.`);
  } else {
    console.log(`upgrade: dry run only${skippedDirty.length ? ` (${skippedDirty.length} local-modified conflict(s) detected)` : ""} (add --apply to write).`);
  }
  return 0;
}

// ---- evidence & grounding (T7) -------------------------------------------

function testEvidence(root, errs) {
  const idx = readText(root, ".handoff/tasks/TASK-INDEX.md");
  if (idx == null) return;
  for (const line of idx.split(/\r?\n/)) {
    const cells = line.split("|").map((c) => c.trim().replace(/`/g, ""));
    if (cells.length < 6 || !/^TASK-/.test(cells[1]) || !/^(DONE|CLOSED|COMPLETED)$/i.test(cells[4])) continue;
    const id = cells[1];
    const ev = readText(root, `.handoff/evidence/${id}.md`);
    if (ev == null) { errs.add(`Task ${id} is done but .handoff/evidence/${id}.md is missing`); continue; }
    const fields = [["exit", /^\s*-\s*exit:\s*-?\d+/m], ["timestamp", /^\s*-\s*timestamp:/m], ["commit", /^\s*-\s*commit:\s*[0-9a-f]{7,40}/m]];
    for (const [label, re] of fields) {
      if (!re.test(ev)) errs.add(`Evidence ${id} missing '${label}' field`);
    }
    errs.bump();
  }
}

function testHandoffClaims(root, errs) {
  const t = readText(root, ".handoff/latest.md");
  if (t == null) return;
  if (!/^\|\s*Claim\s*\|/mi.test(t)) errs.add(".handoff/latest.md missing Claims to Evidence table (handoff skill)");
  errs.bump();
}

function testTbdVerify(root, errs) {
  const v = readText(root, "VERIFY.md");
  if (v == null) return;
  const count = (v.match(/TBD-VERIFY/g) ?? []).length;
  const cfg = readText(root, "ske.config.json");
  let profile = "mvp";
  if (cfg) { try { profile = JSON.parse(cfg).profile ?? "mvp"; } catch { /* reported by testJson when required */ } }
  console.log(`verify: profile=${profile} tbd-verify-markers=${count}`);
  if (profile === "production" && count > 0) errs.add(`production profile: ${count} TBD-VERIFY placeholder(s) in VERIFY.md`);
  errs.bump();
}

// ---- command detection ---------------------------------------------------

const DETECT_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "target",
  "coverage",
  "venv",
  ".venv",
  "__pycache__",
  ".ske",
  ".handoff",
]);

function detectPackageFrameworksAndCommands(pkg) {
  const frameworks = [];
  const commands = [];
  const allDeps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const scripts = pkg?.scripts ?? {};
  if ("next" in allDeps) frameworks.push("nextjs");
  if ("@nestjs/core" in allDeps) frameworks.push("nestjs");
  if ("jest" in allDeps || Object.values(scripts).some((s) => String(s).includes("jest"))) frameworks.push("jest");
  if ("vitest" in allDeps || Object.values(scripts).some((s) => String(s).includes("vitest"))) frameworks.push("vitest");
  for (const k of ["test", "lint", "typecheck", "build", "check"]) {
    if (scripts[k]) commands.push(`npm run ${k}`);
  }
  return { frameworks, commands };
}

function detectSubProjects(root, { maxDepth = 3 } = {}) {
  const subProjects = [];
  const stack = [{ dir: root, rel: "", depth: 0 }];
  while (stack.length > 0) {
    const { dir, rel, depth } = stack.pop();
    if (depth >= maxDepth) continue;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (!e.isDirectory() || DETECT_SKIP_DIRS.has(e.name)) continue;
      const subDir = join(dir, e.name);
      const subRel = rel ? `${rel}/${e.name}` : e.name;

      const pkgPath = join(subDir, "package.json");
      if (existsSync(pkgPath)) {
        try {
          const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
          const { frameworks, commands } = detectPackageFrameworksAndCommands(pkg);
          subProjects.push({
            path: subRel,
            ecosystem: "node",
            manifest: `${subRel}/package.json`,
            frameworks,
            commands,
          });
        } catch {
          subProjects.push({
            path: subRel,
            ecosystem: "node",
            manifest: `${subRel}/package.json`,
            frameworks: [],
            commands: [],
          });
        }
      }

      const cargoPath = join(subDir, "Cargo.toml");
      if (existsSync(cargoPath)) {
        subProjects.push({
          path: subRel,
          ecosystem: "rust",
          manifest: `${subRel}/Cargo.toml`,
          frameworks: [],
          commands: ["cargo test", "cargo clippy -- -D warnings", "cargo fmt --check"],
        });
      }

      const pyprojectPath = join(subDir, "pyproject.toml");
      const reqPath = join(subDir, "requirements.txt");
      if (existsSync(pyprojectPath)) {
        const commands = [];
        let pyText = "";
        try { pyText = readFileSync(pyprojectPath, "utf8"); } catch { /* ignore */ }
        if (/\bpytest\b/.test(pyText)) commands.push("uv run pytest -q");
        if (/\bruff\b/.test(pyText)) commands.push("uv run ruff check .");
        if (/\bpyright\b/.test(pyText)) commands.push("uv run pyright");
        subProjects.push({
          path: subRel,
          ecosystem: "python",
          manifest: `${subRel}/pyproject.toml`,
          frameworks: [],
          commands,
        });
      } else if (existsSync(reqPath)) {
        const commands = [];
        let reqText = "";
        try { reqText = readFileSync(reqPath, "utf8"); } catch { /* ignore */ }
        if (/\bpytest\b/i.test(reqText)) commands.push("uv run pytest -q");
        subProjects.push({
          path: subRel,
          ecosystem: "python",
          manifest: `${subRel}/requirements.txt`,
          frameworks: [],
          commands,
        });
      }

      const goModPath = join(subDir, "go.mod");
      if (existsSync(goModPath)) {
        subProjects.push({
          path: subRel,
          ecosystem: "go",
          manifest: `${subRel}/go.mod`,
          frameworks: [],
          commands: ["go test ./...", "go vet ./..."],
        });
      }

      if (depth + 1 < maxDepth) {
        stack.push({ dir: subDir, rel: subRel, depth: depth + 1 });
      }
    }
  }
  return subProjects.sort((a, b) => (a.manifest < b.manifest ? -1 : a.manifest > b.manifest ? 1 : 0));
}

function runDetect(root, { asJson = false } = {}) {
  const found = [];
  const add = (cmd, src) => { if (!found.some((f) => f.cmd === cmd)) found.push({ cmd, src }); };
  const pkg = readText(root, "package.json");
  if (pkg) {
    try {
      const scripts = JSON.parse(pkg).scripts ?? {};
      for (const k of ["test", "lint", "typecheck", "build", "check"]) if (scripts[k]) add(`npm run ${k}`, `package.json#scripts.${k}`);
    } catch { /* invalid JSON reported by check */ }
  }
  const py = readText(root, "pyproject.toml");
  if (py) {
    if (/\bpytest\b/.test(py)) add("uv run pytest -q", "pyproject.toml (pytest)");
    if (/\bruff\b/.test(py)) add("uv run ruff check .", "pyproject.toml (ruff)");
    if (/\bpyright\b/.test(py)) add("uv run pyright", "pyproject.toml (pyright)");
  }
  if (readText(root, "Cargo.toml")) {
    add("cargo test", "Cargo.toml"); add("cargo clippy -- -D warnings", "Cargo.toml"); add("cargo fmt --check", "Cargo.toml");
  }
  if (readText(root, "go.mod")) { add("go test ./...", "go.mod"); add("go vet ./...", "go.mod"); }
  const mk = readText(root, "Makefile");
  if (mk) {
    if (/^test:/m.test(mk)) add("make test", "Makefile#test");
    if (/^lint:/m.test(mk)) add("make lint", "Makefile#lint");
  }
  const subProjects = detectSubProjects(root, { maxDepth: 3 });
  const v = readText(root, "VERIFY.md");
  const tbdVerifyMarkers = v ? (v.match(/TBD-VERIFY/g) ?? []).length : null;

  if (asJson) {
    console.log(JSON.stringify({
      root: resolve(root),
      commands: found.map((f) => ({ command: f.cmd, source: f.src })),
      subProjects,
      tbdVerifyMarkers,
    }, null, 2));
    return 0;
  }

  for (const f of found) console.log(`DETECTED: ${f.cmd}  <- ${f.src}`);
  if (found.length === 0) console.log("DETECTED: none (no supported manifest commands found)");
  if (subProjects.length > 0) {
    console.log(`SUB-PROJECTS (${subProjects.length}):`);
    for (const sp of subProjects) {
      const fw = sp.frameworks.length > 0 ? ` [${sp.frameworks.join(", ")}]` : "";
      const cmds = sp.commands.length > 0 ? ` -> ${sp.commands.join(", ")}` : "";
      console.log(`  - ${sp.path} (${sp.ecosystem}${fw}) <- ${sp.manifest}${cmds}`);
    }
  }
  if (v) console.log(`TBD-VERIFY markers in VERIFY.md: ${tbdVerifyMarkers}`);
  return 0;
}

function testCapabilityRegistry(root, errs) {
  const result = loadRegistry(root);
  if (!result.ok) {
    for (const e of result.errors) errs.add(`Capability registry: ${e}`);
    return;
  }
  console.log(`registry: ${result.capabilities.length} capability(ies) valid`);
  errs.bump(result.capabilities.length);
}

function testSkillPackCatalog(root, errs) {
  const result = validateSkillPackCatalog(root);
  if (!result.ok) {
    for (const e of result.errors) errs.add(`Skill-pack catalog: ${e}`);
    return;
  }
  console.log(`skill-packs: ${result.count} curated pack(s) valid`);
  errs.bump(result.count);
}

function testProjectProfileCatalog(root, errs) {
  const result = validateProjectProfileCatalog(root);
  if (!result.ok) {
    for (const e of result.errors) errs.add(`Project-profile catalog: ${e}`);
    return;
  }
  console.log(`project-profiles: ${result.count} curated profile(s) valid`);
  errs.bump(result.count);
}

function testExtensionManifests(root, errs) {
  const result = validateExtensionManifestsCatalog(root);
  if (!result.ok) {
    for (const e of result.errors) errs.add(`Extension manifests: ${e}`);
    return;
  }
  console.log(`extension-manifests: ${result.count} schemaVersion:1 manifest(s) valid`);
  errs.bump(result.count);
}

function testCiTemplates(root, errs) {
  const result = validateCiTemplates(root);
  if (!result.ok) {
    for (const e of result.errors) errs.add(`CI templates: ${e}`);
    return;
  }
  console.log(`ci-templates: ${result.count} template(s) valid`);
  errs.bump(result.count);
}

function testProjectDocTemplates(root, errs) {
  const result = validateProjectDocTemplates(root);
  if (!result.ok) {
    for (const e of result.errors) errs.add(`Project-doc templates: ${e}`);
    return;
  }
  console.log(`project-docs: ${result.count} template(s) valid`);
  errs.bump(result.count);
}

const VALID_CHECK_MODES = new Set(["template", "project"]);

function detectCheckMode(root) {
  // Deterministic check based on starter markers written by scripts/init.mjs
  // vs full SKE template layout markers.
  const cfgText = readText(root, "ske.config.json");
  if (cfgText != null) {
    try {
      const cfg = JSON.parse(cfgText);
      const isInitConfig =
        cfg &&
        typeof cfg === "object" &&
        typeof cfg.domainProfile === "string" &&
        cfg.features &&
        typeof cfg.features === "object" &&
        !Array.isArray(cfg.features);
      const hasFullTemplateMarkers =
        existsSync(join(root, ".opencode/agents/lead.md")) &&
        existsSync(join(root, "docs/project/agent-contract.md"));
      if (isInitConfig && !hasFullTemplateMarkers) {
        return "project";
      }
    } catch {
      // Invalid JSON falls through to template mode where testJson reports it.
    }
  }
  return "template";
}

const PROJECT_COMPANION_FILES = [".handoff/DISCOVERY.md", "VERIFY.md"];

function computeProjectTokenBudget(root, maxTokens = DEFAULT_BUDGET.alwaysLoadedMaxTokens) {
  const coreFiles = [];
  let coreTotal = 0;
  for (const rel of ALWAYS_LOADED) {
    const text = readText(root, rel);
    if (text == null) continue;
    const tokens = estimateTokens(text);
    const lines = text.trimEnd().split(/\r?\n/).length;
    coreTotal += tokens;
    coreFiles.push({ file: rel, lines, tokens });
  }
  const companionFiles = [];
  let companionTotal = 0;
  for (const rel of PROJECT_COMPANION_FILES) {
    const text = readText(root, rel);
    if (text == null) continue;
    const tokens = estimateTokens(text);
    const lines = text.trimEnd().split(/\r?\n/).length;
    companionTotal += tokens;
    companionFiles.push({ file: rel, lines, tokens });
  }
  return {
    maxTokens,
    totalTokens: coreTotal,
    overBudget: coreTotal > maxTokens,
    coreFiles,
    companionFiles,
    companionTotalTokens: companionTotal,
  };
}

function runProjectCheck(root, errs, { strict = false, warnings = [] } = {}) {
  const cfgPath = join(root, "ske.config.json");
  if (!existsSync(cfgPath)) {
    errs.add("Missing required file: ske.config.json");
    console.log(`check: mode=project preset=unknown root=${root}`);
    return { preset: "standard", warnings, budget: null };
  }

  let cfg;
  try {
    cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  } catch (e) {
    errs.add(`Invalid JSON in ske.config.json: ${e.message}`);
    console.log(`check: mode=project preset=unknown root=${root}`);
    return { preset: "standard", warnings, budget: null };
  }
  errs.bump();

  const preset = typeof cfg?.preset === "string" ? cfg.preset : "";
  const profile = typeof cfg?.profile === "string" ? cfg.profile : "";
  for (const e of validateConfigAgainstSchema(cfg, root, { mode: "project" })) {
    errs.add(e);
  }
  const hasValidPreset = VALID_PRESETS.includes(preset);
  const hasValidProfile = VALID_PROFILES.includes(profile);
  if (!hasValidPreset && !hasValidProfile) {
    errs.add(`ske.config.json 'profile' must be one of [${VALID_PROFILES.join(", ")}] or legacy 'preset' must be one of [${VALID_PRESETS.join(", ")}] (got profile=${JSON.stringify(cfg?.profile)}, preset=${JSON.stringify(cfg?.preset)})`);
  }
  errs.bump();

  const fileSelector = hasValidProfile ? profile : (hasValidPreset ? preset : "minimal");
  const requiredFiles = getRequiredProjectFiles(fileSelector);

  for (const rel of requiredFiles) {
    const full = join(root, ...rel.split("/"));
    if (!existsSync(full) || !statSync(full).isFile()) {
      errs.add(`Missing required project file for preset '${preset || "unknown"}': ${rel}`);
    } else if (rel.endsWith(".md") && !readFileSync(full, "utf8").trim()) {
      errs.add(`Required project file is empty: ${rel}`);
    }
    errs.bump();
  }

  const stateText = readText(root, ".handoff/STATE.md");
  if (stateText != null) {
    const maxStateLines = Number.isInteger(cfg?.budget?.stateMaxLines) && cfg.budget.stateMaxLines > 0
      ? cfg.budget.stateMaxLines
      : DEFAULT_BUDGET.stateMaxLines;
    const lines = stateText.trimEnd().split(/\r?\n/).length;
    if (lines > maxStateLines) {
      errs.add(`.handoff/STATE.md exceeds ${maxStateLines} lines (${lines}); compact per handoff skill`);
    }
    errs.bump();
  }

  const maxAlwaysLoadedTokens = Number.isInteger(cfg?.budget?.alwaysLoadedMaxTokens) && cfg.budget.alwaysLoadedMaxTokens > 0
    ? cfg.budget.alwaysLoadedMaxTokens
    : DEFAULT_BUDGET.alwaysLoadedMaxTokens;
  const budget = computeProjectTokenBudget(root, maxAlwaysLoadedTokens);
  for (const f of budget.coreFiles) {
    console.log(`budget: ${f.file} ${f.lines} lines, ~${f.tokens} tokens`);
  }
  console.log(`budget: always-loaded total ~${budget.totalTokens} / ${budget.maxTokens} tokens`);
  if (budget.companionFiles.length > 0) {
    const compSummary = budget.companionFiles.map((f) => `${f.file}=~${f.tokens}`).join(", ");
    console.log(`budget (companion): ${compSummary} (total ~${budget.companionTotalTokens} tokens)`);
  }
  if (budget.overBudget) {
    const warnMsg = `Always-loaded instruction files exceed ~${budget.maxTokens} est. tokens (~${budget.totalTokens} tokens across ${budget.coreFiles.map((f) => f.file).join(", ")}). Consider trimming or keeping project-specific details out of always-loaded files.`;
    warnings.push(warnMsg);
    console.log(`WARNING: ${warnMsg}`);
  }
  errs.bump();

  const extRes = validateExtensionsState(root);
  if (!extRes.ok) {
    for (const e of extRes.errors) errs.add(e);
  } else if (extRes.exists) {
    errs.bump(extRes.count);
  }
  const extGraphRes = validateInstalledExtensionsGraph(root);
  if (!extGraphRes.ok) {
    for (const e of extGraphRes.errors) errs.add(`Extensions graph: ${e}`);
  } else if (extGraphRes.count > 0) {
    errs.bump(extGraphRes.count);
  }

  if (cfg?.steered === true) {
    const docsRes = checkProjectDocs(root);
    if (!docsRes.ok) {
      for (const e of docsRes.errors) errs.add(e);
    }
    for (const w of docsRes.warnings) {
      warnings.push(w);
      console.log(`WARNING: ${w}`);
    }
    errs.bump();
  }

  const isolatedRes = validateIsolatedTasks(root);
  if (!isolatedRes.ok) {
    for (const e of isolatedRes.errors) errs.add(e);
  }
  for (const w of isolatedRes.warnings) {
    warnings.push(w);
    console.log(`WARNING: ${w}`);
  }
  if (isolatedRes.exists) errs.bump(isolatedRes.count);

  const artifactMode = VALID_MODES.includes(cfg?.mode) ? cfg.mode : null;
  if (artifactMode === "local") {
    const includeClaudeMd = existsSync(join(root, "CLAUDE.md"));
    const expected = [...computeExcludeEntries(fileSelector, { includeClaudeMd }), ...getInstalledExtensionExcludeEntries(root)];
    const excl = inspectManagedExclude(root, expected);
    if (!excl.ok) {
      errs.add(excl.error);
    } else if (excl.warning) {
      if (strict) {
        errs.add(excl.warning);
      } else {
        warnings.push(excl.warning);
        console.log(`WARNING: ${excl.warning}`);
      }
    }
    errs.bump();
  }

  console.log(`check: mode=project preset=${preset || "unknown"} artifactMode=${artifactMode ?? "unset"} root=${root}`);
  return { preset: VALID_PRESETS.includes(preset) ? preset : "standard", warnings, budget };
}

function runCheck(root, { mode = null, asJson = false, strict = false } = {}) {
  const emit = (msg) => { if (!asJson) console.log(msg); };
  if (!existsSync(root)) {
    if (asJson) {
      console.log(JSON.stringify({ ok: false, mode: mode || "unknown", root, checksPassed: 0, errors: [`target directory does not exist: ${root}`], warnings: [] }, null, 2));
    } else {
      console.error(`check ERROR: target directory does not exist: ${root}`);
      console.error("Fix: pass an existing directory path (e.g. ske check ./my-project) or run 'ske init ./my-project' first.");
    }
    return 2;
  }
  try {
    if (!statSync(root).isDirectory()) {
      if (asJson) {
        console.log(JSON.stringify({ ok: false, mode: mode || "unknown", root, checksPassed: 0, errors: [`target path is not a directory: ${root}`], warnings: [] }, null, 2));
      } else {
        console.error(`check ERROR: target path is not a directory: ${root}`);
        console.error("Fix: pass a directory path (e.g. ske check ./my-project).");
      }
      return 2;
    }
  } catch (err) {
    if (asJson) {
      console.log(JSON.stringify({ ok: false, mode: mode || "unknown", root, checksPassed: 0, errors: [`cannot access '${root}': ${err.message}`], warnings: [] }, null, 2));
    } else {
      console.error(`check ERROR: cannot access '${root}': ${err.message}`);
    }
    return 2;
  }

  const effectiveMode = mode || detectCheckMode(root);
  const errs = new Errors();
  const warnings = [];
  const origLog = console.log;
  if (asJson) console.log = () => {};
  try {
    if (effectiveMode === "project") {
      const { preset, budget } = runProjectCheck(root, errs, { strict, warnings });
      console.log = origLog;
      if (errs.list.length > 0) {
        if (asJson) {
          console.log(JSON.stringify({ ok: false, schemaVersion: 1, mode: effectiveMode, preset, root, checksPassed: errs.count, errors: errs.list, warnings, budget }, null, 2));
        } else {
          for (const e of errs.list) console.log(`ERROR: ${e}`);
          console.log(`Fix: re-run 'ske init "${root}" --preset ${preset}' to restore missing starter files (existing files are preserved).`);
          console.log(`SKE check FAILED: ${errs.list.length} error(s)`);
        }
        return 1;
      }
      if (asJson) {
        console.log(JSON.stringify({ ok: true, schemaVersion: 1, mode: effectiveMode, preset, root, checksPassed: errs.count, errors: [], warnings, budget }, null, 2));
      } else {
        console.log(`SKE check OK: ${errs.count} checks passed${warnings.length ? ` (${warnings.length} warning(s))` : ""}`);
      }
      return 0;
    }

    emit(`check: mode=template root=${root}`);
    testRequired(root, errs);
    testJson(root, errs);
    testFrontmatter(root, errs);
    testCanonicalSkills(root, errs);
    testCapabilityRegistry(root, errs);
    testSkillPackCatalog(root, errs);
    testProjectProfileCatalog(root, errs);
    testExtensionManifests(root, errs);
    testCiTemplates(root, errs);
    testProjectDocTemplates(root, errs);
    testAdapters(root, errs);
    testGeneratedSkills(root, errs);
    testInternalPaths(root, errs);
    testI18n(root, errs);
    testSteeredState(root, errs);
    testBudget(root, errs);
    testInvariantsMandate(root, errs);
    testLineBudgets(root, errs);
    testTemplateFence(root, errs);
    testConfigSchema(root, errs);
    testMcpTemplate(root, errs);
    testEvidence(root, errs);
    testHandoffClaims(root, errs);
    testTbdVerify(root, errs);
  } finally {
    console.log = origLog;
  }
  if (errs.list.length > 0) {
    if (asJson) {
      console.log(JSON.stringify({ ok: false, schemaVersion: 1, mode: effectiveMode, root, checksPassed: errs.count, errors: errs.list, warnings }, null, 2));
    } else {
      for (const e of errs.list) console.log(`ERROR: ${e}`);
      console.log(`SKE check FAILED: ${errs.list.length} error(s)`);
    }
    return 1;
  }
  if (asJson) {
    console.log(JSON.stringify({ ok: true, schemaVersion: 1, mode: effectiveMode, root, checksPassed: errs.count, errors: [], warnings }, null, 2));
  } else {
    console.log(`SKE check OK: ${errs.count} checks passed`);
  }
  return 0;
}

// ---- secret scanning & audit (T4) ---------------------------------------

function walkFiles(root, { skipDirs = SKIP_DIRS } = {}) {
  return walkSharedFiles(root, { skipDirs });
}

function getSecretScanSkipDirs(includeBuild = false) {
  if (includeBuild) return SKIP_DIRS;
  return new Set([...SKIP_DIRS, ...SECRET_SCAN_BUILD_DIRS]);
}

function stagedFiles(root) {
  const r = spawnSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACM"], { cwd: root, encoding: "utf8" });
  if (r.status !== 0) return null;
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

function runGitleaksJson(root, { staged = false } = {}) {
  const args = staged
    ? ["git", "--pre-commit", "--staged", "--redact", "--no-banner", "--report-format", "json", "--report-path", "-"]
    : ["dir", "--no-banner", "--redact", "--report-format", "json", "--report-path", "-", "."];
  const r = spawnSync("gitleaks", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0 && r.status !== 1) return { available: false, error: (r.stderr || "").trim() || `exit ${r.status}` };
  const findings = parseGitleaksJsonReport((r.stdout ?? "").trim() || "[]");
  if (findings === null) return { available: false, error: "invalid gitleaks JSON output" };
  return {
    available: true,
    ok: findings.length === 0 && r.status === 0,
    schemaVersion: 1,
    engine: "gitleaks",
    findings,
    warnings: [],
    errors: [],
  };
}

function runSecretScan(root, { staged = false, files = null, asJson = false, includeBuild = false } = {}) {
  const scanSkipDirs = getSecretScanSkipDirs(includeBuild);
  const gl = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  const hasGitleaks = gl.status === 0;
  let fallbackReason = null;

  if (Array.isArray(files) || asJson) {
    if (asJson && !Array.isArray(files) && hasGitleaks) {
      const glRes = runGitleaksJson(root, { staged });
      if (glRes.available) {
        const { available: _drop, ...payload } = glRes;
        console.log(JSON.stringify(payload, null, 2));
        return payload.ok ? 0 : 1;
      }
      fallbackReason = `gitleaks JSON mode failed (${glRes.error})`;
    } else if (Array.isArray(files) && hasGitleaks) {
      fallbackReason = "explicit file list uses node-regex-fallback";
    } else if (!hasGitleaks) {
      fallbackReason = "gitleaks not installed";
    }

    let targetFiles = files;
    if (!targetFiles) {
      targetFiles = staged
        ? stagedFiles(root)
        : walkFiles(root, { skipDirs: scanSkipDirs }).map((f) => toPosix(relative(root, f)));
      if (targetFiles == null) {
        if (asJson) {
          console.log(JSON.stringify({ ok: false, schemaVersion: 1, engine: "node-regex-fallback", error: "git failed (not a repo?)", warnings: fallbackReason ? [fallbackReason] : [], errors: ["git failed (not a repo?)"], findings: [], scannedFiles: 0, skippedFiles: 0 }, null, 2));
        } else {
          console.error("secret-scan: git failed (not a repo?)");
        }
        return 2;
      }
    }
    const result = scanFilesForSecrets(root, targetFiles, { classifyGit: true, engine: "node-regex-fallback" });
    const warnings = [];
    if (fallbackReason) {
      const msg = `WARNING: ${fallbackReason}; using Node regex fallback (fewer rules).`;
      warnings.push(msg);
      console.warn(msg);
    }
    if ((result.skippedOversizedCount ?? 0) > 0) {
      warnings.push(`Skipped ${result.skippedOversizedCount} oversized file(s) > 524288 bytes.`);
    }
    const jsonPayload = {
      schemaVersion: 1,
      ...result,
      ...(fallbackReason ? { fallbackReason } : {}),
      warnings,
      errors: [],
    };
    if (asJson) {
      console.log(JSON.stringify(jsonPayload, null, 2));
    } else {
      console.log(formatSecretReport(result));
    }
    return result.ok ? 0 : 1;
  }

  if (hasGitleaks) {
    if (staged) {
      console.log("gitleaks found; running staged pre-commit scan (engine=gitleaks)");
      const r = spawnSync("gitleaks", ["git", "--pre-commit", "--staged", "--redact", "--no-banner"], { cwd: root, stdio: "inherit" });
      return r.status ?? 1;
    }
    console.log("gitleaks found; running full dir scan (tree, engine=gitleaks)");
    const r = spawnSync("gitleaks", ["dir", "--no-banner", "--redact", "."], { cwd: root, stdio: "inherit" });
    return r.status ?? 1;
  }
  console.warn("WARNING: gitleaks not installed; using Node regex fallback (fewer rules). Install gitleaks for full coverage.");
  const targetFiles = staged
    ? stagedFiles(root)
    : walkFiles(root, { skipDirs: scanSkipDirs }).map((f) => toPosix(relative(root, f)));
  if (targetFiles == null) { console.error("secret-scan: git failed (not a repo?)"); return 2; }
  const result = scanFilesForSecrets(root, targetFiles, { classifyGit: true, engine: "node-regex-fallback" });
  if (result.findings.length > 0) {
    console.error(formatSecretReport(result));
    return 1;
  }
  console.log(formatSecretReport(result));
  return 0;
}

async function runE2eCli(args, defaultRoot) {
  const cmdOpt = resolveOptionWithError(args, "--cmd");
  if (cmdOpt.error) {
    console.error(`e2e ERROR: ${cmdOpt.error} Example: --cmd "npm test"`);
    return 2;
  }
  const timeoutOpt = resolveOptionWithError(args, "--timeout");
  if (timeoutOpt.error) {
    console.error(`e2e ERROR: ${timeoutOpt.error} Example: --timeout 60000`);
    return 2;
  }
  const asJson = args.includes("--json");
  const timeoutMs = timeoutOpt.present ? Number(timeoutOpt.value) : 120000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    console.error(`Invalid --timeout value '${timeoutOpt.value}': must be a positive integer (ms).`);
    return 2;
  }
  const result = await runE2e(defaultRoot, { cmd: cmdOpt.present ? cmdOpt.value : undefined, timeoutMs });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatE2eReport(result));
  }
  return result.exitCode;
}

function runAudit(args, defaultRoot) {
  const domainOpt = resolveOptionWithError(args, "--domain");
  if (domainOpt.error) {
    console.error(`audit ERROR: ${domainOpt.error} Example: --domain robotics`);
    return 2;
  }
  const severityOpt = resolveOptionWithError(args, "--severity");
  if (severityOpt.error) {
    console.error(`audit ERROR: ${severityOpt.error} Valid values: ${VALID_AUDIT_SEVERITIES.join(", ")}.`);
    return 2;
  }
  if (severityOpt.present && !VALID_AUDIT_SEVERITIES.includes(severityOpt.value)) {
    console.error(`audit ERROR: invalid --severity '${severityOpt.value}'. Valid values: ${VALID_AUDIT_SEVERITIES.join(", ")}.`);
    return 2;
  }
  const asJson = args.includes("--json");
  const strict = args.includes("--strict");
  const summary = args.includes("--summary");
  let result = auditProject(defaultRoot, { domainProfile: domainOpt.present ? domainOpt.value : null });
  if (severityOpt.present) {
    result = filterAuditResultBySeverity(result, severityOpt.value);
  }
  if (summary) {
    const summarized = summarizeAuditResult(result, { sampleLimit: 10 });
    if (asJson) {
      console.log(JSON.stringify(summarized, null, 2));
    } else {
      console.log(formatAuditSummaryReport(summarized));
    }
  } else if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatAuditReport(result));
  }
  if (strict && result.hasHighSeverity) return 1;
  return 0;
}

function runHooks(root, install) {
  if (install) {
    const r = spawnSync("git", ["config", "core.hooksPath", "hooks"], { cwd: root, stdio: "inherit" });
    if (r.status !== 0) { console.error("hooks: git config failed (is this a git repo?)"); return 2; }
    console.log("hooks: installed core.hooksPath=hooks");
  }
  const r = spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: root, encoding: "utf8" });
  console.log(`hooks: core.hooksPath=${(r.stdout ?? "").trim() || "(unset)"}`);
  return 0;
}

// ---- init ----------------------------------------------------------------

function parseInitArgs(args) {
  let profile = null;
  let profileProvided = false;
  let profileError = null;
  let preset = null;
  let presetProvided = false;
  let presetError = null;
  let mode = "local";
  let modeError = null;
  let withCi = false;
  let cd = "none";
  let cdProvided = false;
  let cdError = null;
  const consumed = new Set();

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "--with-ci") {
      withCi = true;
      consumed.add(i);
    } else if (a === "--cd") {
      cdProvided = true;
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        cdError = `Missing value for --cd. Valid options: ${VALID_CD_TARGETS.join(", ")}.`;
        consumed.add(i);
      } else {
        cd = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--cd=")) {
      cdProvided = true;
      const val = a.slice("--cd=".length);
      if (!val) {
        cdError = `Missing value for --cd. Valid options: ${VALID_CD_TARGETS.join(", ")}.`;
      } else {
        cd = val;
      }
      consumed.add(i);
    } else if (a === "--profile") {
      profileProvided = true;
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        profileError = "Missing value for --profile. Valid profiles: hackathon, standard, robotics.";
        consumed.add(i);
      } else {
        profile = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--profile=")) {
      profileProvided = true;
      profile = a.slice("--profile=".length);
      consumed.add(i);
    } else if (a === "--preset") {
      presetProvided = true;
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        presetError = "Missing value for --preset. Valid presets: minimal, standard, robotics.";
        consumed.add(i);
      } else {
        preset = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--preset=")) {
      presetProvided = true;
      preset = a.slice("--preset=".length);
      consumed.add(i);
    } else if (a === "--mode") {
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        modeError = "Missing value for --mode. Valid modes: local, team.";
        consumed.add(i);
      } else {
        mode = args[i + 1];
        consumed.add(i);
        consumed.add(i + 1);
        i += 1;
      }
    } else if (a.startsWith("--mode=")) {
      mode = a.slice("--mode=".length);
      consumed.add(i);
    }
  }

  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  return {
    targetDir: positional ? resolve(positional) : process.cwd(),
    profile,
    profileProvided,
    profileError,
    preset,
    presetProvided,
    presetError,
    mode,
    modeError,
    withCi,
    cd,
    cdProvided,
    cdError,
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
    cleanExclude: args.includes("--clean-exclude"),
    asJson: args.includes("--json"),
  };
}

function runInit(args) {
  const parsed = parseInitArgs(args);
  let argErr = parsed.profileError || parsed.presetError || parsed.modeError || parsed.cdError;
  let isUsageError = Boolean(parsed.cdError);
  if (!argErr && parsed.cdProvided && !parsed.withCi) {
    argErr = "--cd requires --with-ci.";
    isUsageError = true;
  }
  if (!argErr && parsed.withCi && !VALID_CD_TARGETS.includes(parsed.cd)) {
    argErr = `Invalid --cd '${parsed.cd}'. Valid options: ${VALID_CD_TARGETS.join(", ")}.`;
    isUsageError = true;
  }
  if (argErr) {
    if (parsed.asJson) {
      console.log(JSON.stringify({
        ok: false,
        error: argErr,
        profile: parsed.profile ?? "standard",
        preset: parsed.preset ?? "standard",
        mode: parsed.mode,
        targetDir: parsed.targetDir,
        dryRun: parsed.dryRun,
        created: [],
        skipped: [],
        overwritten: [],
        warnings: [],
      }, null, 2));
    } else {
      console.error(`init ERROR: ${argErr}`);
    }
    return isUsageError ? 2 : 1;
  }

  if (parsed.presetProvided) {
    const mapped = resolveProfileAndPreset({ preset: parsed.preset });
    const hint = mapped.ok ? ` (use --profile ${mapped.profile})` : "";
    console.error(`DEPRECATION: --preset is a deprecated alias for --profile${hint}.`);
  }

  const result = initProject(parsed.targetDir, {
    profile: parsed.profileProvided ? parsed.profile : null,
    preset: parsed.presetProvided ? parsed.preset : null,
    mode: parsed.mode,
    dryRun: parsed.dryRun,
    force: parsed.force,
    cleanExclude: parsed.cleanExclude,
  });

  let ciResult = null;
  if (result.ok && parsed.withCi && !parsed.cleanExclude) {
    ciResult = generateCiWorkflows(result.targetDir, {
      cd: parsed.cd,
      mode: result.mode,
      dryRun: parsed.dryRun,
      force: parsed.force,
    });
    if (!ciResult.ok) {
      if (parsed.asJson) {
        console.log(JSON.stringify({ ...result, ok: false, error: ciResult.error, ci: ciResult }, null, 2));
      } else {
        console.error(formatInitReport(result));
        console.error(formatCiReport(ciResult));
      }
      return ciResult.exitCode;
    }
    result.ci = ciResult;
  }

  if (parsed.asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    console.error(formatInitReport(result));
  } else {
    console.log(formatInitReport(result));
    if (ciResult) {
      console.log(formatCiReport(ciResult));
    }
  }
  return result.ok ? 0 : result.conflict ? 2 : 1;
}

// ---- sync (ADR-007 + adapter pointers + pending local exclude) -----------

function syncAdapterTargets(root, { dryRun = false, force = false } = {}) {
  const rendered = renderAllAdapterTargets(root);
  if (!rendered.ok) {
    for (const e of rendered.errors) console.error(`sync: adapter error: ${e}`);
    return { ok: false, conflicts: 0, written: 0, unchanged: 0, skippedMissing: false };
  }
  if (rendered.dirMissing) {
    return { ok: true, conflicts: 0, written: 0, unchanged: 0, skippedMissing: true };
  }
  let written = 0;
  let unchanged = 0;
  let conflicts = 0;
  const modeLabel = dryRun ? " (dry-run)" : "";
  for (const t of rendered.targets) {
    const dest = join(root, ...t.path.split("/"));
    if (!isPathSafeInRoot(root, t.path)) {
      console.error(`sync: unsafe adapter target path: ${t.path}`);
      return { ok: false, conflicts, written, unchanged, skippedMissing: false };
    }
    if (existsSync(dest)) {
      const existing = readFileSync(dest, "utf8");
      if (existing.replace(/\r\n/g, "\n") === t.content.replace(/\r\n/g, "\n")) {
        unchanged += 1;
        continue;
      }
      if (!force && hasManualEdit(existing, t.content)) {
        console.error(`sync: CONFLICT (locally modified, use --force to overwrite): ${t.path}`);
        conflicts += 1;
        continue;
      }
    }
    if (!dryRun) {
      writeFileAtomic(dest, t.content);
    }
    written += 1;
  }
  console.log(`sync${modeLabel}: ${rendered.targets.length} adapter target(s) from templates/core-instructions.json (written=${written}, unchanged=${unchanged}, conflicts=${conflicts})`);
  return { ok: conflicts === 0, conflicts, written, unchanged, skippedMissing: false };
}

function runSync(root, { dryRun = false, force = false } = {}) {
  let pendingSynced = false;
  if (readPendingExclude(root)) {
    const pRes = syncPendingExclude(root, { dryRun });
    if (!pRes.ok) {
      console.error(`sync: exclude error: ${pRes.error}`);
      return 1;
    }
    if (pRes.applied) {
      pendingSynced = true;
      const modeLabel = dryRun ? " (dry-run)" : "";
      console.log(`sync${modeLabel}: applied ${pRes.entries.length} pending exclude entry/entries -> ${pRes.excludePath}`);
    } else if (pRes.warning) {
      console.log(`sync: WARNING ${pRes.warning}`);
    }
  }

  const adapterRes = syncAdapterTargets(root, { dryRun, force });
  let totalConflicts = adapterRes.conflicts;
  if (!adapterRes.ok && adapterRes.conflicts === 0) {
    return 1;
  }

  let canonical;
  try { canonical = canonicalSkillFiles(root); } catch (e) { console.error(`sync: ${e.message}`); return 1; }
  if (Object.keys(canonical).length === 0) {
    if (pendingSynced || !adapterRes.skippedMissing) return totalConflicts > 0 ? 1 : 0;
    console.error(`sync: no skills found under ${SKILLS_ROOT}`);
    return 1;
  }
  for (const target of GENERATED_SKILL_TARGETS) {
    const destDir = join(root, target.dir);
    const manifestFull = join(root, target.manifest);
    let prevFiles = {};
    if (existsSync(manifestFull)) {
      try {
        const parsed = JSON.parse(readFileSync(manifestFull, "utf8"));
        if (parsed?.files && typeof parsed.files === "object" && !Array.isArray(parsed.files)) {
          prevFiles = parsed.files;
        }
      } catch { /* rebuilt below */ }
    }
    const stale = Object.keys(prevFiles);
    const conflicts = [];
    const nextManifestFiles = {};
    let written = 0;
    let unchanged = 0;
    let removed = 0;
    try {
      if (!dryRun) mkdirSync(destDir, { recursive: true });
      for (const [rel, meta] of Object.entries(canonical)) {
        const destRel = `${target.dir}/${rel}`;
        const dest = join(destDir, ...rel.split("/"));
        if (!isPathSafeInRoot(root, destRel)) {
          throw new Error(`Unsafe generated target path: ${destRel}`);
        }
        const exists = existsSync(dest);
        if (exists) {
          const currentHash = sha256File(dest);
          if (currentHash === meta.sha256) {
            unchanged += 1;
            nextManifestFiles[rel] = meta;
            continue;
          }
          const prevHash = prevFiles[rel]?.sha256;
          if (!force && prevHash !== currentHash) {
            conflicts.push(destRel);
            if (prevFiles[rel]) nextManifestFiles[rel] = prevFiles[rel];
            continue;
          }
        }
        if (!dryRun) {
          writeFileAtomic(dest, readFileSync(join(root, meta.source)));
        }
        written += 1;
        nextManifestFiles[rel] = meta;
      }
      for (const rel of stale) {
        if (canonical[rel]) continue;
        const p = join(destDir, ...rel.split("/"));
        if (!existsSync(p) || !statSync(p).isFile()) continue;
        const prevHash = prevFiles[rel]?.sha256;
        if (!force && prevHash && sha256File(p) !== prevHash) {
          conflicts.push(`${target.dir}/${rel}`);
          nextManifestFiles[rel] = prevFiles[rel];
          continue;
        }
        if (!dryRun) {
          rmSync(p);
          let d = dirname(p);
          while (d !== destDir && d.startsWith(destDir + sep) && existsSync(d) && readdirSync(d).length === 0) {
            try { rmdirSync(d); } catch { break; }
            d = dirname(d);
          }
        }
        removed += 1;
      }
      if (!dryRun) {
        const manifest = { generated_by: "ske sync", source_root: SKILLS_ROOT, files: nextManifestFiles };
        writeFileAtomic(manifestFull, `${JSON.stringify(manifest, null, 2)}\n`);
      }
    } catch (e) {
      console.error(`sync: ${e.message}`);
      return 1;
    }
    for (const c of conflicts) {
      console.error(`sync: CONFLICT (locally modified, use --force to overwrite): ${c}`);
    }
    totalConflicts += conflicts.length;
    const modeLabel = dryRun ? " (dry-run)" : "";
    console.log(`sync${modeLabel}: ${Object.keys(canonical).length} canonical file(s) -> ${target.dir} (written=${written}, unchanged=${unchanged}, removed=${removed}, conflicts=${conflicts.length})`);
  }
  return totalConflicts > 0 ? 1 : 0;
}

const HELP_TEXT = {
  main: [
    "Usage: ske <command> [options]",
    "",
    "Options:",
    "  --version, -v  Print SKE tooling version from package.json",
    "  --help, -h     Show help text",
    "",
    "Core Commands (start here):",
    "  init          Initialize SKE starter files in a target project",
    "  next          Inspect project state and report exact phase, blockers, and next commands",
    "  check         Validate a full SKE template repo or initialized project",
    "",
    "Advanced Commands:",
    "  docs          Manage 4 core + 4 conditional user-owned project docs (init/status/check)",
    "  review        Generate a read-only, reproducible review bundle from git diff",
    "  task          Single-host multi-agent task isolation (leases, worktrees, serial integration)",
    "  guard         Enforce TaskPacket scope, branch protection, and risk tiers",
    "  preflight     Validate .handoff/DISCOVERY.md HIGH-impact blocking rules",
    "  secret-scan   Scan files for hardcoded secrets (gitleaks or Node fallback)",
    "  audit         Run static code/risk audit on a project",
    "  scan          Index repository facts into .ske/",
    "  context       Retrieve budgeted context for a task query",
    "  impact        Analyze change impact across indexed files",
    "  adopt         Inspect an existing repo for SKE adoption",
    "  e2e           Run isolated end-to-end verification command",
    "  capabilities  List and validate registered capabilities",
    "  list          List curated skill packs and project profiles with install status",
    "  add           Install a curated skill pack or project profile offline",
    "  remove        Remove an installed skill pack or project profile safely",
    "  ci            Generate mode-aware GitHub Actions CI (and optional CD) templates",
    "  detect        Detect verification commands from project manifests",
    "  sync          Sync canonical .agents/skills/ to generated targets",
    "  hooks         Inspect or install git pre-commit hooks",
    "  upgrade       Preview or apply upstream template updates",
    "  release-prep  Generate a draft-only, evidence-based release note",
    "  mcp           Start the SKE stdio MCP server",
    "",
    "Examples:",
    "  ske init ./my-app --mode local --profile hackathon",
    "  ske init ./my-app --mode team --profile standard",
    "  ske check ./my-app",
    "  ske guard --packet docs/project/task-packet.example.json --base HEAD~1",
    "",
    "Run 'ske <command> --help' for command-specific options.",
  ].join("\n"),
  check: [
    "Usage: ske check [root] [--root <dir>] [--mode <template|project>] [--strict] [--json]",
    "",
    "Auto-detects 'project' mode for initialized repos and 'template' mode for the full SKE repo.",
    "",
    "Examples:",
    "  ske check",
    "  ske check ./my-app",
    "  ske check --root ./my-app --mode project --strict --json",
  ].join("\n"),
  next: [
    "Usage: ske next [root] [--root <dir>] [--json]",
    "",
    "Read-only Agent Compass: reports phase, blockers, exact agent commands, and whether human input is needed.",
    "",
    "Examples:",
    "  ske next",
    "  ske next ./my-app --json",
  ].join("\n"),
  docs: [
    "Usage: ske docs <init|status|check> [root] [--root <dir>] [--with api,data-model,design-system,operations] [--dry-run] [--force] [--json]",
    "",
    "Manages 4 core docs (README.md, docs/PRD.md, docs/ARCHITECTURE.md, docs/SECURITY.md) and 4 conditional docs.",
    "Project docs are user-owned artifacts and are never added to .git/info/exclude.",
    "",
    "Examples:",
    "  ske docs init --with design-system",
    "  ske docs status ./my-app",
    "  ske docs check ./my-app --json",
  ].join("\n"),
  review: [
    "Usage: ske review --diff [<base>|<base>...<head>] [--root <dir>] [--output <path>] [--max-bytes <n>] [--evidence <path>] [--review-id <id>] [--fail-on-secret] [--json]",
    "",
    "Generates a read-only, reproducible JSON review bundle tied to an explicit git diff.",
    "Does not execute target-repo scripts, call external services, or mutate git state.",
    "",
    "Examples:",
    "  ske review --diff",
    "  ske review --diff main --max-bytes 200000",
    "  ske review --diff main...feat --output .handoff/reviews/review-001.json --json",
  ].join("\n"),
  task: [
    "Usage: ske task <subcommand> [TASK-ID] [options]",
    "",
    "Single-host multi-agent task isolation using atomic leases, sharedPaths guard,",
    "git worktrees, and serial integration locking.",
    "",
    "Subcommands:",
    "  create <TASK-ID> --allowed <p1,p2> [--shared <p1,p2>] [--depends <id1,id2>] [--title <t>] [--base <branch>] [--dry-run]",
    "  list [--json]",
    "  status <TASK-ID> [--json]",
    "  claim <TASK-ID> [--owner <id>] [--ttl-ms <ms>] [--dry-run] [--json]",
    "  start <TASK-ID> --token <uuid> [--dry-run] [--json]",
    "  heartbeat <TASK-ID> --token <uuid> [--ttl-ms <ms>] [--json]",
    "  ready <TASK-ID> --token <uuid> [--cmd <label>] [--exit-code <n>] [--status <PASS|FAIL|UNVERIFIED>] [--json]",
    "  release <TASK-ID> --token <uuid> [--cleanup-worktree] [--force] [--json]",
    "  reclaim <TASK-ID> [--owner <id>] [--ttl-ms <ms>] [--json]",
    "  integrate <TASK-ID> --token <uuid> [--verify-cmd <cmd>] [--cleanup-worktree] [--force] [--json]",
    "  migrate <TASK-ID> [--dry-run] [--json]",
  ].join("\n"),
  init: [
    "Usage: ske init [targetDir] [--mode <local|team>] [--profile <hackathon|standard|robotics>] [--preset <minimal|standard|robotics>] [--with-ci] [--cd <none|github-pages|netlify|vercel>] [--dry-run] [--force] [--clean-exclude] [--json]",
    "",
    "Initializes starter files without overwriting existing files unless --force is passed.",
    "Default --mode local keeps SKE artifacts in .git/info/exclude without touching .gitignore.",
    "Default --profile standard includes task-packet-template.md and task-packet.example.json.",
    "Note: --preset is a deprecated backward-compatible alias (minimal->hackathon, standard->standard, robotics->robotics).",
    "",
    "Examples:",
    "  ske init ./my-app --mode local --profile hackathon",
    "  ske init ./my-app --mode team --profile standard",
    "  ske init ./my-app --profile robotics",
    "  ske init ./my-app --clean-exclude",
  ].join("\n"),
  guard: [
    "Usage: ske guard --packet <path-to-packet.json> [--root <dir>] [--base <commit>] [--domain <profile>] [--approve-tier-c] [--approval-note <text>] [--allow-protected-branch] [--json]",
    "",
    "Validates TaskPacket contracts and enforces allowedPaths/forbiddenPaths, protected branches, secrets, and risk tiers.",
    "Template: docs/project/task-packet-template.md",
    "",
    "Examples:",
    "  ske guard --packet docs/project/task-packet.json --base HEAD~1",
    "  ske guard --root ./my-app --packet ./task-packet.json --json",
  ].join("\n"),
  preflight: [
    "Usage: ske preflight [root] [--root <dir>] [--file <path>] [--strict] [--json]",
    "",
    "Examples:",
    "  ske preflight",
    "  ske preflight --root ./my-app --strict",
  ].join("\n"),
  "secret-scan": [
    "Usage: ske secret-scan [root] [--root <dir>] [--staged] [--files <f1,f2>] [--include-build] [--json]",
    "",
    "JSON findings include: file, line, rule, gitStatus, isTestFixture, preview (masked).",
    "",
    "Examples:",
    "  ske secret-scan --root ./my-app",
    "  ske secret-scan --staged --json",
  ].join("\n"),
  audit: [
    "Usage: ske audit [root] [--root <dir>] [--domain <profile>] [--severity <high|medium|info>] [--summary] [--strict] [--json]",
    "",
    "Options:",
    "  --severity <level>  Minimum severity to include (high, medium, info)",
    "  --summary           Emit compact counts and up to 10 sample items",
    "  --strict            Exit 1 when high-severity findings exist",
    "",
    "JSON output includes: summary, orphanCandidates, findings, recommendedTools.",
    "",
    "Examples:",
    "  ske audit ./my-app",
    "  ske audit ./my-app --summary --json",
    "  ske audit --root ./my-app --severity medium --strict --json",
  ].join("\n"),
  scan: [
    "Usage: ske scan [root] [--root <dir>] [--full] [--json]",
    "",
    "Examples:",
    "  ske scan ./my-app",
    "  ske scan --full --json",
  ].join("\n"),
  context: [
    'Usage: ske context --task "<query>" [root] [--root <dir>] [--budget <tokens>] [--json]',
    "",
    "Examples:",
    '  ske context --task "auth middleware" ./my-app --budget 1500',
  ].join("\n"),
  impact: [
    "Usage: ske impact [--root <dir>] [--files <f1,f2>] [--base <commit>] [--json]",
    "",
    "Examples:",
    "  ske impact --files scripts/ske.mjs --json",
  ].join("\n"),
  adopt: [
    "Usage: ske adopt [root] [--root <dir>] [--domain <profile>] [--json]",
    "",
    "Examples:",
    "  ske adopt ./my-app --json",
  ].join("\n"),
  e2e: [
    "Usage: ske e2e [root] [--root <dir>] [--cmd <command>] [--timeout <ms>] [--json]",
    "",
    "Examples:",
    '  ske e2e ./my-app --cmd "npm test" --timeout 60000',
  ].join("\n"),
  capabilities: [
    "Usage: ske capabilities [root] [--root <dir>] [--strict] [--json]",
    "",
    "Examples:",
    "  ske capabilities --json",
    "  ske capabilities --strict",
  ].join("\n"),
  list: [
    "Usage: ske list [root] [--root <dir>] [--kind <skill-pack|project-profile|all>] [--category <cat>] [--installed] [--json]",
    "",
    "Lists curated opt-in skill packs and project profiles with install status.",
    "",
    "Examples:",
    "  ske list",
    "  ske list --kind project-profile",
    "  ske list ./my-app --category quality --json",
    "  ske list ./my-app --installed",
  ].join("\n"),
  add: [
    "Usage: ske add <id> [root] [--root <dir>] [--dry-run] [--replace] [--force] [--json]",
    "",
    "Installs a curated skill pack or project profile offline (no network fetch or external script execution).",
    "",
    "Examples:",
    "  ske add unslop ./my-app",
    "  ske add deploy-github-pages ./my-app",
    "  ske add auth-better-auth --root ./my-app --dry-run",
  ].join("\n"),
  remove: [
    "Usage: ske remove <id> [root] [--root <dir>] [--dry-run] [--force] [--json]",
    "",
    "Safely removes an installed skill pack or project profile and preserves local edits unless --force is passed.",
    "",
    "Examples:",
    "  ske remove unslop ./my-app",
    "  ske remove deploy-github-pages --root ./my-app --dry-run",
  ].join("\n"),
  ci: [
    "Usage: ske ci [root] [--root <dir>] [--cd <none|github-pages|netlify|vercel>] [--dry-run] [--force] [--json]",
    "",
    "Generates mode-aware GitHub Actions CI (.github/workflows/ske-ci.yml) and optional CD (.github/workflows/ske-cd.yml).",
    "Workflow files are never added to .git/info/exclude and never contain hardcoded secrets.",
    "",
    "Examples:",
    "  ske ci",
    "  ske ci ./my-app --cd github-pages --dry-run",
    "  ske ci ./my-app --cd vercel --force",
  ].join("\n"),
  detect: [
    "Usage: ske detect [root] [--root <dir>] [--json]",
    "",
    "Examples:",
    "  ske detect ./my-app",
    "  ske detect ./my-app --json",
  ].join("\n"),
  sync: [
    "Usage: ske sync [root] [--root <dir>] [--dry-run] [--force]",
    "",
    "Examples:",
    "  ske sync",
    "  ske sync --dry-run",
  ].join("\n"),
  hooks: [
    "Usage: ske hooks [root] [--root <dir>] [--install]",
    "",
    "Examples:",
    "  ske hooks --install",
    "  ske hooks --root ./my-app --install",
  ].join("\n"),
  upgrade: [
    "Usage: ske upgrade [root] [--root <dir>] [--apply] [--force]",
    "",
    "Defaults to dry-run preview. Pass --apply to write non-conflicting updates.",
    "",
    "Examples:",
    "  ske upgrade",
    "  ske upgrade --apply",
  ].join("\n"),
  "release-prep": [
    "Usage: ske release-prep --tag <vX.Y.Z> [--stage <mvp|beta|production>] [--out-dir <relpath>] [--root <dir>] [--since <ref>] [--write] [--out <relpath>] [--dry-run] [--force] [--json]",
    "",
    "Draft only — never runs git tag, git commit, git push, or npm publish.",
    "Without --stage: read-only stdout draft (use --write/--out to save). With --stage: generates 4 draft files in --out-dir (default: release/).",
    "",
    "Examples:",
    "  ske release-prep --tag v0.1.0-beta.1",
    "  ske release-prep --stage mvp --tag v0.2.0-mvp.1 --dry-run",
    "  ske release-prep --stage production --tag v0.2.0 --out-dir release",
  ].join("\n"),
  mcp: [
    "Usage: ske mcp [root] [--root <dir>]",
    "",
    "Examples:",
    "  ske mcp ./my-app",
  ].join("\n"),
};

function hasHelpFlag(args) {
  return args.includes("--help") || args.includes("-h");
}

function parseFlagValue(args, flag) {
  const eqPrefix = `${flag}=`;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === flag) {
      if (i + 1 >= args.length) return null;
      return args[i + 1];
    }
    if (a.startsWith(eqPrefix)) {
      return a.slice(eqPrefix.length);
    }
  }
  return null;
}

function resolveOptionWithError(args, flag) {
  const eqPrefix = `${flag}=`;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === flag) {
      if (i + 1 >= args.length || !args[i + 1] || args[i + 1].startsWith("-")) {
        return { present: true, value: null, error: `Missing value for ${flag}.` };
      }
      return { present: true, value: args[i + 1], consumed: [i, i + 1], error: null };
    }
    if (a.startsWith(eqPrefix)) {
      const value = a.slice(eqPrefix.length);
      if (!value) return { present: true, value: null, error: `Missing value for ${flag}.` };
      return { present: true, value, consumed: [i], error: null };
    }
  }
  return { present: false, value: null, consumed: [], error: null };
}

function extractRootArg(args, defaultRoot, valueFlags = []) {
  const consumed = new Set();
  const rootOpt = resolveOptionWithError(args, "--root");
  if (rootOpt.error) {
    return { ok: false, error: `${rootOpt.error} Example: --root ./my-project`, root: defaultRoot };
  }
  for (const idx of rootOpt.consumed) consumed.add(idx);

  for (const flag of valueFlags) {
    const opt = resolveOptionWithError(args, flag);
    if (opt.present && opt.consumed) {
      for (const idx of opt.consumed) consumed.add(idx);
    } else if (opt.present) {
      const idx = args.indexOf(flag);
      if (idx !== -1) consumed.add(idx);
    }
  }

  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  const root = rootOpt.present ? resolve(rootOpt.value) : (positional ? resolve(positional) : defaultRoot);
  return { ok: true, root, error: null };
}

function runScan(args, defaultRoot) {
  const full = args.includes("--full");
  const asJson = args.includes("--json");
  const result = scanProject(defaultRoot, { full });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  const { project, stats } = result;
  console.log(`scan: mode=${stats.mode} head=${project.headCommit ? project.headCommit.slice(0, 7) : "none"} branch=${project.branch ?? "none"}`);
  if (stats.fallbackReason) console.log(`scan: fallback to full (${stats.fallbackReason})`);
  console.log(`scan: files=${stats.totalFiles} rescanned=${stats.rescannedFiles} invalidated=${stats.invalidatedFiles}`);
  console.log(`scan: facts=${stats.totalFacts} (kept=${stats.keptFacts}, written=${stats.addedFacts})`);
  console.log("scan: wrote .ske/state/project.json, .ske/state/index.json, .ske/memory/project-facts.jsonl");
  return 0;
}

function runContext(args, defaultRoot) {
  const rootRes = extractRootArg(args, defaultRoot, ["--task", "--budget"]);
  if (!rootRes.ok) {
    console.error(`context ERROR: ${rootRes.error}`);
    return 2;
  }
  const taskOpt = resolveOptionWithError(args, "--task");
  if (!taskOpt.present || taskOpt.error) {
    const msg = taskOpt.error || 'missing required flag --task "<query>".';
    console.error(`context ERROR: ${msg}`);
    console.error('Usage: ske context --task "<query>" [root] [--root <dir>] [--budget <tokens>] [--json]');
    return 2;
  }
  const budgetOpt = resolveOptionWithError(args, "--budget");
  if (budgetOpt.error) {
    console.error(`context ERROR: ${budgetOpt.error} Example: --budget 1500`);
    return 2;
  }
  const budgetTokens = budgetOpt.present ? Number(budgetOpt.value) : 2000;
  if (!Number.isInteger(budgetTokens) || budgetTokens <= 0) {
    console.error(`Invalid --budget value '${budgetOpt.value}': must be a positive integer.`);
    return 2;
  }
  const result = retrieveContext(rootRes.root, { task: taskOpt.value, budgetTokens });
  if (!result.ok) {
    console.error(`context: ${result.error}`);
    return 1;
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatContextMarkdown(result));
  }
  return 0;
}

function runCapabilities(args, defaultRoot) {
  const strict = args.includes("--strict");
  const asJson = args.includes("--json");
  const manifestPath = join(defaultRoot, REGISTRY_PATH);
  if (!existsSync(manifestPath) && !strict) {
    const note = `Optional capability registry not configured. Create ${REGISTRY_PATH} only when maintaining custom registered skills under .agents/skills/.`;
    if (asJson) {
      console.log(JSON.stringify({
        ok: true,
        schemaVersion: 1,
        status: "not_configured",
        manifestPresent: false,
        schema: SCHEMA_PATH,
        count: 0,
        capabilities: [],
        warnings: [],
        errors: [],
        note,
      }, null, 2));
    } else {
      console.log(`capabilities: N/A — no ${REGISTRY_PATH} manifest yet`);
      console.log(`Note: ${note}`);
    }
    return 0;
  }
  const result = loadRegistry(defaultRoot);
  if (!result.ok) {
    for (const err of result.errors) console.error(`ERROR: ${err}`);
    console.error(`capabilities FAILED: ${result.errors.length} error(s)`);
    return 1;
  }
  if (asJson) {
    console.log(JSON.stringify({ ok: true, schemaVersion: 1, schema: SCHEMA_PATH, count: result.capabilities.length, capabilities: result.capabilities, warnings: [], errors: [] }, null, 2));
  } else {
    console.log(formatCapabilitiesTable(result.capabilities));
    console.log(`\ncapabilities OK: ${result.capabilities.length} registered`);
  }
  return 0;
}

function extractPackAndRoot(args, defaultRoot) {
  const consumed = new Set();
  const rootOpt = resolveOptionWithError(args, "--root");
  if (rootOpt.error) {
    return { ok: false, error: `${rootOpt.error} Example: --root ./my-project` };
  }
  for (const idx of rootOpt.consumed) consumed.add(idx);
  const positionals = [];
  for (let i = 0; i < args.length; i += 1) {
    if (consumed.has(i)) continue;
    if (args[i].startsWith("-")) continue;
    positionals.push(args[i]);
  }
  const packId = positionals[0] ?? null;
  const root = rootOpt.present ? resolve(rootOpt.value) : (positionals[1] ? resolve(positionals[1]) : defaultRoot);
  return { ok: true, packId, root };
}

function runListCli(args, defaultRoot) {
  const rootRes = extractRootArg(args, defaultRoot, ["--category", "--kind"]);
  if (!rootRes.ok) {
    console.error(`list ERROR: ${rootRes.error}`);
    return 2;
  }
  const kindOpt = resolveOptionWithError(args, "--kind");
  if (kindOpt.error) {
    console.error(`list ERROR: ${kindOpt.error} Valid kinds: skill-pack, project-profile, all.`);
    return 2;
  }
  const catOpt = resolveOptionWithError(args, "--category");
  if (catOpt.error) {
    console.error(`list ERROR: ${catOpt.error} Example: --category quality`);
    return 2;
  }
  const result = listSkillPacks(rootRes.root, {
    kind: kindOpt.present ? kindOpt.value : "all",
    category: catOpt.present ? catOpt.value : null,
    installedOnly: args.includes("--installed"),
  });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    console.error(formatSkillPacksList(result));
  } else {
    console.log(formatSkillPacksList(result));
  }
  return result.exitCode;
}

function runCiCli(args, defaultRoot) {
  const knownFlags = new Set(["--dry-run", "--force", "--json", "--cd", "--root"]);
  for (const a of args) {
    if (!a.startsWith("-")) continue;
    const base = a.includes("=") ? a.slice(0, a.indexOf("=")) : a;
    if (!knownFlags.has(base)) {
      console.error(`ci ERROR: unknown option '${a}'. Run 'ske ci --help' for usage.`);
      return 2;
    }
  }
  const rootRes = extractRootArg(args, defaultRoot, ["--cd"]);
  if (!rootRes.ok) {
    console.error(`ci ERROR: ${rootRes.error}`);
    return 2;
  }
  const cdOpt = resolveOptionWithError(args, "--cd");
  if (cdOpt.error) {
    console.error(`ci ERROR: ${cdOpt.error} Valid options: ${VALID_CD_TARGETS.join(", ")}.`);
    return 2;
  }
  const result = generateCiWorkflows(rootRes.root, {
    cd: cdOpt.present ? cdOpt.value : "none",
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
  });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    console.error(formatCiReport(result));
  } else {
    console.log(formatCiReport(result));
  }
  return result.exitCode;
}

function runAddCli(args, defaultRoot) {
  const parsed = extractPackAndRoot(args, defaultRoot);
  if (!parsed.ok) {
    console.error(`add ERROR: ${parsed.error}`);
    return 2;
  }
  if (!parsed.packId) {
    console.error("add ERROR: missing required <pack-id>.");
    console.error("Usage: ske add <pack-id> [root] [--root <dir>] [--dry-run] [--replace] [--force] [--json]");
    return 2;
  }
  const result = addSkillPack(parsed.root, parsed.packId, {
    dryRun: args.includes("--dry-run"),
    replace: args.includes("--replace"),
    force: args.includes("--force"),
  });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    console.error(formatAddReport(result));
  } else {
    console.log(formatAddReport(result));
  }
  return result.exitCode;
}

function runRemoveCli(args, defaultRoot) {
  const parsed = extractPackAndRoot(args, defaultRoot);
  if (!parsed.ok) {
    console.error(`remove ERROR: ${parsed.error}`);
    return 2;
  }
  if (!parsed.packId) {
    console.error("remove ERROR: missing required <pack-id>.");
    console.error("Usage: ske remove <pack-id> [root] [--root <dir>] [--dry-run] [--force] [--json]");
    return 2;
  }
  const result = removeSkillPack(parsed.root, parsed.packId, {
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
  });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    console.error(formatRemoveReport(result));
  } else {
    console.log(formatRemoveReport(result));
  }
  return result.exitCode;
}

function runGuard(args, defaultRoot) {
  const rootRes = extractRootArg(args, defaultRoot, ["--packet", "--base", "--domain", "--approval-note"]);
  if (!rootRes.ok) {
    console.error(`guard ERROR: ${rootRes.error}`);
    return 2;
  }
  const packetOpt = resolveOptionWithError(args, "--packet");
  if (!packetOpt.present || packetOpt.error) {
    const cause = packetOpt.error
      ? `guard ERROR: ${packetOpt.error}`
      : "guard ERROR: missing required flag --packet <path-to-packet.json>.";
    console.error(cause);
    console.error("Why: ske guard enforces allowedPaths, forbiddenPaths, protected branches, and risk tiers against a TaskPacket JSON contract.");
    console.error("Example: ske guard --packet task-packet.json --base HEAD~1");
    console.error("Template: docs/project/task-packet-template.md");
    return 2;
  }
  const packetPath = packetOpt.value;
  const baseOpt = resolveOptionWithError(args, "--base");
  if (baseOpt.error) {
    console.error(`guard ERROR: ${baseOpt.error} Example: --base HEAD~1`);
    return 2;
  }
  const domainOpt = resolveOptionWithError(args, "--domain");
  if (domainOpt.error) {
    console.error(`guard ERROR: ${domainOpt.error} Example: --domain robotics`);
    return 2;
  }
  const approveTierC = args.includes("--approve-tier-c");
  const noteOpt = resolveOptionWithError(args, "--approval-note");
  if (noteOpt.error) {
    console.error(`guard ERROR: ${noteOpt.error} Example: --approval-note "approved by human reviewer"`);
    return 2;
  }
  const allowProtectedBranch = args.includes("--allow-protected-branch");
  const result = evaluateGuard(rootRes.root, {
    packetPath,
    baseCommit: baseOpt.present ? baseOpt.value : null,
    approveTierC,
    approvalNote: noteOpt.present ? noteOpt.value : null,
    allowProtectedBranch,
    domainProfile: domainOpt.present ? domainOpt.value : null,
  });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatGuardReport(result));
  }
  return result.ok ? 0 : 1;
}

function runImpact(args, defaultRoot) {
  const filesOpt = resolveOptionWithError(args, "--files");
  if (filesOpt.error) {
    console.error(`impact ERROR: ${filesOpt.error} Example: --files scripts/ske.mjs`);
    return 2;
  }
  const baseOpt = resolveOptionWithError(args, "--base");
  if (baseOpt.error) {
    console.error(`impact ERROR: ${baseOpt.error} Example: --base HEAD~1`);
    return 2;
  }
  const files = filesOpt.present
    ? filesOpt.value.split(",").map((s) => s.trim()).filter(Boolean)
    : undefined;
  const result = analyzeImpact(defaultRoot, { files, baseCommit: baseOpt.present ? baseOpt.value : null });
  if (!result.ok) {
    if (args.includes("--json")) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.error(formatImpactReport(result));
    }
    return 1;
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatImpactReport(result));
  }
  return 0;
}

function runPreflight(args, defaultRoot) {
  const rootRes = extractRootArg(args, defaultRoot, ["--file"]);
  if (!rootRes.ok) {
    console.error(`preflight ERROR: ${rootRes.error}`);
    return 2;
  }
  const fileOpt = resolveOptionWithError(args, "--file");
  if (fileOpt.error) {
    console.error(`preflight ERROR: ${fileOpt.error} Example: --file .handoff/DISCOVERY.md`);
    return 2;
  }
  const file = fileOpt.value;
  const strict = args.includes("--strict");
  const asJson = args.includes("--json");
  const result = evaluatePreflight(rootRes.root, { file: file ?? null, strict });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatPreflightReport(result));
  }
  return result.exitCode;
}

function runReleasePrep(args, defaultRoot) {
  const rootRes = extractRootArg(args, defaultRoot, ["--tag", "--since", "--out", "--stage", "--out-dir"]);
  if (!rootRes.ok) {
    console.error(`release-prep ERROR: ${rootRes.error}`);
    return 2;
  }
  const tagOpt = resolveOptionWithError(args, "--tag");
  if (!tagOpt.present || tagOpt.error) {
    const rawTag = parseFlagValue(args, "--tag");
    const msg = rawTag && rawTag.startsWith("-")
      ? `invalid --tag '${rawTag}': tag must not start with '-'.`
      : (tagOpt.error || "missing required flag --tag <vX.Y.Z>.");
    console.error(`release-prep ERROR: ${msg}`);
    console.error("Example: ske release-prep --tag v0.1.0-beta.1");
    return 2;
  }
  const rawSince = parseFlagValue(args, "--since");
  if (rawSince && rawSince.startsWith("-")) {
    console.error(`release-prep ERROR: invalid --since '${rawSince}': ref must not start with '-' (option injection rejected).`);
    return 2;
  }
  const sinceOpt = resolveOptionWithError(args, "--since");
  if (sinceOpt.error) {
    console.error(`release-prep ERROR: ${sinceOpt.error} Example: --since v0.1.0-beta.1`);
    return 2;
  }
  const stageOpt = resolveOptionWithError(args, "--stage");
  if (stageOpt.error) {
    console.error(`release-prep ERROR: ${stageOpt.error} Valid stages: mvp, beta, production.`);
    return 2;
  }
  const outDirOpt = resolveOptionWithError(args, "--out-dir");
  if (outDirOpt.error) {
    console.error(`release-prep ERROR: ${outDirOpt.error} Example: --out-dir release`);
    return 2;
  }
  const outOpt = resolveOptionWithError(args, "--out");
  if (outOpt.error) {
    console.error(`release-prep ERROR: ${outOpt.error} Example: --out docs/releases/v0.1.0-beta.1.md`);
    return 2;
  }

  const result = stageOpt.present
    ? prepareStageRelease(rootRes.root, {
      tag: tagOpt.value,
      stage: stageOpt.value,
      since: sinceOpt.present ? sinceOpt.value : null,
      outDir: outDirOpt.present ? outDirOpt.value : "release",
      dryRun: args.includes("--dry-run"),
      force: args.includes("--force"),
    })
    : prepareRelease(rootRes.root, {
      tag: tagOpt.value,
      since: sinceOpt.present ? sinceOpt.value : null,
      write: args.includes("--write"),
      out: outOpt.value,
      force: args.includes("--force"),
    });

  if (!result.ok) {
    console.error(`release-prep ERROR: ${result.error}`);
    return result.exitCode;
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify(result.payload, null, 2));
  } else {
    process.stdout.write(result.markdown);
  }
  return 0;
}

function runDocsCli(args, defaultRoot) {
  const [sub, ...subArgs] = args;
  const asJson = args.includes("--json");
  if (!sub || sub === "--help" || sub === "-h" || sub === "help") {
    console.log(HELP_TEXT.docs);
    return sub ? 0 : 2;
  }
  if (!["init", "status", "check"].includes(sub)) {
    const msg = `Unknown docs subcommand '${sub}'. Valid subcommands: init, status, check.`;
    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    else console.error(`docs ERROR: ${msg}`);
    return 2;
  }
  const rootRes = extractRootArg(subArgs, defaultRoot, sub === "init" ? ["--with"] : []);
  if (!rootRes.ok) {
    if (asJson) console.log(JSON.stringify({ ok: false, error: rootRes.error }, null, 2));
    else console.error(`docs ERROR: ${rootRes.error}`);
    return 2;
  }
  if (sub === "init") {
    const withOpt = resolveOptionWithError(subArgs, "--with");
    if (withOpt.error) {
      const msg = `${withOpt.error} Valid options: ${VALID_CONDITIONAL_DOCS.join(", ")}.`;
      if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      else console.error(`docs ERROR: ${msg}`);
      return 2;
    }
    const parsedWith = parseWithDocsArg(withOpt.present ? withOpt.value : null);
    if (!parsedWith.ok) {
      if (asJson) console.log(JSON.stringify({ ok: false, error: parsedWith.error }, null, 2));
      else console.error(`docs ERROR: ${parsedWith.error}`);
      return 2;
    }
    const result = initProjectDocs(rootRes.root, {
      withDocs: parsedWith.keys,
      dryRun: subArgs.includes("--dry-run"),
      force: subArgs.includes("--force"),
    });
    if (asJson) console.log(JSON.stringify(result, null, 2));
    else console.log(formatDocsInitReport(result));
    return result.exitCode;
  }
  if (sub === "status") {
    const result = inspectProjectDocs(rootRes.root);
    if (asJson) console.log(JSON.stringify(result, null, 2));
    else console.log(formatDocsStatusReport(result));
    return 0;
  }
  const result = checkProjectDocs(rootRes.root);
  if (asJson) console.log(JSON.stringify(result, null, 2));
  else console.log(formatDocsCheckReport(result));
  return result.exitCode;
}

function runNextCli(args, defaultRoot) {
  const rootRes = extractRootArg(args, defaultRoot);
  if (!rootRes.ok) {
    if (args.includes("--json")) console.log(JSON.stringify({ ok: false, error: rootRes.error }, null, 2));
    else console.error(`next ERROR: ${rootRes.error}`);
    return 2;
  }
  const result = evaluateNext(rootRes.root);
  if (args.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else console.log(formatNextReport(result));
  return 0;
}

function parseReviewArgs(args) {
  let diffSpec = null;
  let hasDiff = false;
  let maxBytes = undefined;
  let outputPath = null;
  let reviewId = null;
  const evidencePaths = [];
  const asJson = args.includes("--json");
  const failOnSecret = args.includes("--fail-on-secret");

  for (let i = 0; i < args.length; i += 1) {
    const tok = args[i];
    if (tok === "--json" || tok === "--fail-on-secret") continue;
    if (tok === "--root") {
      if (i + 1 >= args.length) return { ok: false, error: "Option '--root' requires a value." };
      i += 1;
      continue;
    }
    if (tok.startsWith("--root=")) continue;
    if (tok === "--diff") {
      hasDiff = true;
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--") && next !== "-h") {
        // Allow negative single-dash refs like '-foo' to pass into parseDiffSpec so they are explicitly rejected as option injection.
        diffSpec = next;
        i += 1;
      } else {
        diffSpec = "";
      }
      continue;
    }
    if (tok.startsWith("--diff=")) {
      hasDiff = true;
      diffSpec = tok.slice("--diff=".length);
      continue;
    }
    if (tok === "--output") {
      if (i + 1 >= args.length || !args[i + 1].trim()) return { ok: false, error: "Option '--output' requires a path." };
      outputPath = args[++i];
      continue;
    }
    if (tok.startsWith("--output=")) {
      outputPath = tok.slice("--output=".length);
      if (!outputPath.trim()) return { ok: false, error: "Option '--output' requires a path." };
      continue;
    }
    if (tok === "--max-bytes") {
      if (i + 1 >= args.length) return { ok: false, error: "Option '--max-bytes' requires a positive integer." };
      maxBytes = args[++i];
      continue;
    }
    if (tok.startsWith("--max-bytes=")) {
      maxBytes = tok.slice("--max-bytes=".length);
      continue;
    }
    if (tok === "--evidence") {
      if (i + 1 >= args.length || !args[i + 1].trim()) return { ok: false, error: "Option '--evidence' requires a path." };
      evidencePaths.push(args[++i]);
      continue;
    }
    if (tok.startsWith("--evidence=")) {
      const val = tok.slice("--evidence=".length);
      if (!val.trim()) return { ok: false, error: "Option '--evidence' requires a path." };
      evidencePaths.push(val);
      continue;
    }
    if (tok === "--review-id") {
      if (i + 1 >= args.length || !args[i + 1].trim()) return { ok: false, error: "Option '--review-id' requires a value." };
      reviewId = args[++i];
      continue;
    }
    if (tok.startsWith("--review-id=")) {
      reviewId = tok.slice("--review-id=".length);
      if (!reviewId.trim()) return { ok: false, error: "Option '--review-id' requires a value." };
      continue;
    }
  }

  return { ok: true, hasDiff, diffSpec, maxBytes, outputPath, reviewId, evidencePaths, asJson, failOnSecret };
}

function runReviewCli(args, defaultRoot) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot, ["--diff", "--output", "--max-bytes", "--evidence", "--review-id"]);
  if (!rootRes.ok) {
    if (asJson) console.log(JSON.stringify({ ok: false, error: rootRes.error }, null, 2));
    else console.error(`review ERROR: ${rootRes.error}`);
    return 2;
  }
  const parsed = parseReviewArgs(args);
  if (!parsed.ok) {
    if (asJson) console.log(JSON.stringify({ ok: false, error: parsed.error }, null, 2));
    else console.error(`review ERROR: ${parsed.error}`);
    return 2;
  }
  if (!parsed.hasDiff) {
    const msg = "Missing required flag '--diff'. Run 'ske review --help' for usage.";
    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    else console.error(`review ERROR: ${msg}`);
    return 2;
  }

  const result = buildReviewBundle(rootRes.root, {
    diffSpec: parsed.diffSpec,
    maxBytes: parsed.maxBytes,
    evidencePaths: parsed.evidencePaths,
    reviewId: parsed.reviewId,
    failOnSecret: parsed.failOnSecret,
  });

  if (!result.ok) {
    if (asJson) {
      console.log(JSON.stringify({
        ok: false,
        error: result.error,
        ...(result.secretScan ? { secretScan: result.secretScan } : {}),
        ...(result.limitations ? { limitations: result.limitations } : {}),
      }, null, 2));
    } else {
      console.error(`review ERROR: ${result.error}`);
    }
    return result.exitCode;
  }

  if (parsed.outputPath) {
    const writeRes = writeReviewBundleAtomic(rootRes.root, parsed.outputPath, `${result.json}\n`);
    if (!writeRes.ok) {
      const msg = `Cannot write --output '${parsed.outputPath}': ${writeRes.error}`;
      if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      else console.error(`review ERROR: ${msg}`);
      return 2;
    }
    if (asJson) {
      console.log(JSON.stringify({
        ok: true,
        output: writeRes.relPath,
        reviewId: result.bundle.reviewId,
        contentHash: result.bundle.contentHash,
        headCommit: result.bundle.headCommit,
        targetMode: result.bundle.targetMode,
        diffSpec: result.bundle.diffSpec,
        byteSize: result.bundle.byteSize,
        estimatedTokens: result.bundle.estimatedTokens,
        secretScan: result.bundle.secretScan,
        changeSummary: result.bundle.changeSummary,
        limitationsCount: result.bundle.limitations.length,
      }, null, 2));
    } else {
      console.log(formatReviewSummary(result.bundle, writeRes.relPath));
    }
    return 0;
  }

  // Without --output, emit the deterministic JSON bundle directly on stdout.
  console.log(result.json);
  return 0;
}

function splitCsvOption(value) {
  if (typeof value !== "string" || !value.trim()) return [];
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

function runTaskCli(args, defaultRoot) {
  const [sub, ...rest] = args;
  const asJson = args.includes("--json");
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const cleanupWorktree = args.includes("--cleanup-worktree");

  if (!sub || sub === "--help" || sub === "-h" || sub === "help") {
    console.log(HELP_TEXT.task);
    return sub ? 0 : 2;
  }

  const valueFlags = [
    "--root", "--owner", "--ttl-ms", "--token", "--allowed", "--shared",
    "--depends", "--title", "--base", "--verify-cmd", "--cmd", "--exit-code", "--status",
  ];
  const rootOpt = resolveOptionWithError(rest, "--root");
  if (rootOpt.error) {
    console.error(`task ERROR: ${rootOpt.error}`);
    return 2;
  }
  const targetRoot = rootOpt.present ? resolve(rootOpt.value) : defaultRoot;

  // Find first positional argument (TASK-ID) skipping known flags and their values.
  let taskId = null;
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (valueFlags.includes(a)) { i += 1; continue; }
    if (a.startsWith("--")) continue;
    taskId = a;
    break;
  }

  const ownerOpt = resolveOptionWithError(rest, "--owner");
  const ttlOpt = resolveOptionWithError(rest, "--ttl-ms");
  const tokenOpt = resolveOptionWithError(rest, "--token");
  const allowedOpt = resolveOptionWithError(rest, "--allowed");
  const sharedOpt = resolveOptionWithError(rest, "--shared");
  const dependsOpt = resolveOptionWithError(rest, "--depends");
  const titleOpt = resolveOptionWithError(rest, "--title");
  const baseOpt = resolveOptionWithError(rest, "--base");
  const verifyCmdOpt = resolveOptionWithError(rest, "--verify-cmd");
  const cmdOpt = resolveOptionWithError(rest, "--cmd");
  const exitCodeOpt = resolveOptionWithError(rest, "--exit-code");
  const statusOpt = resolveOptionWithError(rest, "--status");

  for (const opt of [ownerOpt, ttlOpt, tokenOpt, allowedOpt, sharedOpt, dependsOpt, titleOpt, baseOpt, verifyCmdOpt, cmdOpt, exitCodeOpt, statusOpt]) {
    if (opt.error) {
      const msg = opt.error;
      if (asJson) console.log(JSON.stringify({ ok: false, code: "INVALID_TASK_MANIFEST", error: msg }, null, 2));
      else console.error(`task ERROR: ${msg}`);
      return 2;
    }
  }

  const ttlMs = ttlOpt.present ? Number(ttlOpt.value) : DEFAULT_LEASE_TTL_MS;
  let result;

  if (sub === "list") {
    result = listTasks(targetRoot);
  } else if (sub === "status") {
    if (!taskId) { console.error("task ERROR: status requires <TASK-ID>."); return 2; }
    result = getTaskStatus(targetRoot, taskId);
  } else if (sub === "create") {
    if (!taskId) { console.error("task ERROR: create requires <TASK-ID>."); return 2; }
    result = createTask(targetRoot, {
      taskId,
      title: titleOpt.present ? titleOpt.value : taskId,
      allowedPaths: splitCsvOption(allowedOpt.value),
      sharedPaths: splitCsvOption(sharedOpt.value),
      dependsOn: splitCsvOption(dependsOpt.value),
      baseBranch: baseOpt.present ? baseOpt.value : undefined,
      dryRun,
    });
  } else if (sub === "claim") {
    if (!taskId) { console.error("task ERROR: claim requires <TASK-ID>."); return 2; }
    result = claimTask(targetRoot, taskId, {
      ownerId: ownerOpt.present ? ownerOpt.value : "agent",
      ttlMs,
      dryRun,
    });
  } else if (sub === "start") {
    if (!taskId) { console.error("task ERROR: start requires <TASK-ID>."); return 2; }
    result = startTask(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      dryRun,
    });
  } else if (sub === "heartbeat") {
    if (!taskId) { console.error("task ERROR: heartbeat requires <TASK-ID>."); return 2; }
    result = heartbeatTask(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      ttlMs,
    });
  } else if (sub === "ready") {
    if (!taskId) { console.error("task ERROR: ready requires <TASK-ID>."); return 2; }
    result = markTaskReady(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      command: cmdOpt.present ? cmdOpt.value : "manual",
      exitCode: exitCodeOpt.present ? Number(exitCodeOpt.value) : 0,
      status: statusOpt.present ? statusOpt.value : "PASS",
    });
  } else if (sub === "release") {
    if (!taskId) { console.error("task ERROR: release requires <TASK-ID>."); return 2; }
    result = releaseTask(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      cleanupWorktree,
      force,
    });
  } else if (sub === "reclaim") {
    if (!taskId) { console.error("task ERROR: reclaim requires <TASK-ID>."); return 2; }
    result = reclaimTask(targetRoot, taskId, {
      ownerId: ownerOpt.present ? ownerOpt.value : "agent",
      ttlMs,
    });
  } else if (sub === "integrate") {
    if (!taskId) { console.error("task ERROR: integrate requires <TASK-ID>."); return 2; }
    result = integrateTask(targetRoot, taskId, {
      leaseToken: tokenOpt.value,
      verifyCmd: verifyCmdOpt.present ? verifyCmdOpt.value : null,
      cleanupWorktree,
      force,
    });
  } else if (sub === "migrate") {
    if (!taskId) { console.error("task ERROR: migrate requires <TASK-ID>."); return 2; }
    result = migrateLegacyTask(targetRoot, taskId, { dryRun });
  } else {
    console.error(`task ERROR: unknown subcommand '${sub}'. Run 'ske task --help'.`);
    return 2;
  }

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatTaskResult(result));
  }
  return result.ok ? 0 : 1;
}

function runAdopt(args, defaultRoot) {
  const domainOpt = resolveOptionWithError(args, "--domain");
  if (domainOpt.error) {
    console.error(`adopt ERROR: ${domainOpt.error} Example: --domain robotics`);
    return 2;
  }
  const result = adoptProject(defaultRoot, { domainProfile: domainOpt.present ? domainOpt.value : null });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatAdoptReport(result));
  }
  return 0;
}

// ---- main ----------------------------------------------------------------

function main(argv) {
  const [cmd, ...rest] = argv;
  if (!nodeOk()) {
    failFriendly(`SKE tooling needs Node.js >= ${MIN_NODE}; found v${process.versions.node}.`);
    return 2;
  }
  if (cmd === "--version" || cmd === "-v") {
    console.log(readPackageVersion(SKE_PACKAGE_ROOT));
    return 0;
  }
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(HELP_TEXT.main);
    return cmd ? 0 : 2;
  }
  if (hasHelpFlag(rest) && HELP_TEXT[cmd]) {
    console.log(HELP_TEXT[cmd]);
    return 0;
  }
  const cwdRoot = process.cwd();
  if (cmd === "check") {
    const modeOpt = resolveOptionWithError(rest, "--mode");
    if (modeOpt.error) {
      console.error(`check ERROR: ${modeOpt.error} Valid modes: template, project.`);
      return 2;
    }
    if (modeOpt.present && !VALID_CHECK_MODES.has(modeOpt.value)) {
      console.error(`check ERROR: invalid --mode '${modeOpt.value}'. Valid modes: template, project.`);
      console.error("Example: ske check ./my-app --mode project");
      return 2;
    }
    const rootRes = extractRootArg(rest, cwdRoot, ["--mode"]);
    if (!rootRes.ok) {
      console.error(`check ERROR: ${rootRes.error}`);
      return 2;
    }
    return runCheck(rootRes.root, { mode: modeOpt.value, asJson: rest.includes("--json"), strict: rest.includes("--strict") });
  }
  if (cmd === "sync") {
    const rootRes = extractRootArg(rest, cwdRoot);
    if (!rootRes.ok) { console.error(`sync ERROR: ${rootRes.error}`); return 2; }
    return runSync(rootRes.root, { dryRun: rest.includes("--dry-run"), force: rest.includes("--force") });
  }
  if (cmd === "init") {
    return runInit(rest);
  }
  if (cmd === "docs") {
    return runDocsCli(rest, cwdRoot);
  }
  if (cmd === "next") {
    return runNextCli(rest, cwdRoot);
  }
  if (cmd === "review") {
    return runReviewCli(rest, cwdRoot);
  }
  if (cmd === "task") {
    return runTaskCli(rest, cwdRoot);
  }
  if (cmd === "detect") {
    const rootRes = extractRootArg(rest, cwdRoot);
    if (!rootRes.ok) { console.error(`detect ERROR: ${rootRes.error}`); return 2; }
    return runDetect(rootRes.root, { asJson: rest.includes("--json") });
  }
  if (cmd === "scan") {
    const rootRes = extractRootArg(rest, cwdRoot);
    if (!rootRes.ok) { console.error(`scan ERROR: ${rootRes.error}`); return 2; }
    return runScan(rest, rootRes.root);
  }
  if (cmd === "context") {
    return runContext(rest, cwdRoot);
  }
  if (cmd === "capabilities") {
    const rootRes = extractRootArg(rest, cwdRoot);
    if (!rootRes.ok) { console.error(`capabilities ERROR: ${rootRes.error}`); return 2; }
    return runCapabilities(rest, rootRes.root);
  }
  if (cmd === "list") {
    return runListCli(rest, cwdRoot);
  }
  if (cmd === "add") {
    return runAddCli(rest, cwdRoot);
  }
  if (cmd === "remove") {
    return runRemoveCli(rest, cwdRoot);
  }
  if (cmd === "ci") {
    return runCiCli(rest, cwdRoot);
  }
  if (cmd === "guard") {
    return runGuard(rest, cwdRoot);
  }
  if (cmd === "impact") {
    const rootRes = extractRootArg(rest, cwdRoot, ["--files", "--base"]);
    if (!rootRes.ok) { console.error(`impact ERROR: ${rootRes.error}`); return 2; }
    return runImpact(rest, rootRes.root);
  }
  if (cmd === "adopt") {
    const rootRes = extractRootArg(rest, cwdRoot, ["--domain"]);
    if (!rootRes.ok) { console.error(`adopt ERROR: ${rootRes.error}`); return 2; }
    return runAdopt(rest, rootRes.root);
  }
  if (cmd === "preflight") {
    return runPreflight(rest, cwdRoot);
  }
  if (cmd === "secret-scan") {
    const filesOpt = resolveOptionWithError(rest, "--files");
    if (filesOpt.error) {
      console.error(`secret-scan ERROR: ${filesOpt.error} Example: --files src/a.js,src/b.js`);
      return 2;
    }
    const rootRes = extractRootArg(rest, cwdRoot, ["--files"]);
    if (!rootRes.ok) {
      console.error(`secret-scan ERROR: ${rootRes.error}`);
      return 2;
    }
    const files = filesOpt.value ? filesOpt.value.split(",").map((s) => s.trim()).filter(Boolean) : null;
    return runSecretScan(rootRes.root, {
      staged: rest.includes("--staged"),
      files,
      asJson: rest.includes("--json"),
      includeBuild: rest.includes("--include-build"),
    });
  }
  if (cmd === "audit") {
    const rootRes = extractRootArg(rest, cwdRoot, ["--domain", "--severity"]);
    if (!rootRes.ok) { console.error(`audit ERROR: ${rootRes.error}`); return 2; }
    return runAudit(rest, rootRes.root);
  }
  if (cmd === "e2e") {
    const rootRes = extractRootArg(rest, cwdRoot, ["--cmd", "--timeout"]);
    if (!rootRes.ok) { console.error(`e2e ERROR: ${rootRes.error}`); return 2; }
    runE2eCli(rest, rootRes.root)
      .then((code) => process.exit(code))
      .catch((err) => {
        console.error(`e2e: ERROR: ${err.message}`);
        process.exit(1);
      });
    return undefined;
  }
  if (cmd === "hooks") {
    const rootRes = extractRootArg(rest, cwdRoot);
    if (!rootRes.ok) { console.error(`hooks ERROR: ${rootRes.error}`); return 2; }
    return runHooks(rootRes.root, rest.includes("--install"));
  }
  if (cmd === "upgrade") {
    const rootRes = extractRootArg(rest, cwdRoot);
    if (!rootRes.ok) { console.error(`upgrade ERROR: ${rootRes.error}`); return 2; }
    return runUpgrade(rootRes.root, !rest.includes("--apply"), { force: rest.includes("--force") });
  }
  if (cmd === "release-prep") {
    return runReleasePrep(rest, cwdRoot);
  }
  if (cmd === "mcp") {
    const rootRes = extractRootArg(rest, cwdRoot);
    if (!rootRes.ok) { console.error(`mcp ERROR: ${rootRes.error}`); return 2; }
    startMcpServer(rootRes.root);
    return undefined;
  }
  console.error(`Unknown command '${cmd}'. Run 'ske --help' to list available commands.`);
  return 2;
}

const exitCode = main(process.argv.slice(2));
if (typeof exitCode === "number") process.exit(exitCode);
