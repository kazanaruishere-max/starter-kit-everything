#!/usr/bin/env node
// SKE tooling core (Node >=18, ESM, zero runtime dependencies).
// Subcommands: check [root] | sync [root] | init [targetDir] [--preset <minimal|standard|robotics>] [--dry-run] [--force] [--json]
// Node is SKE tooling only — never a dependency of user projects.

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, cpSync, writeFileSync, rmSync, rmdirSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { scanProject } from "./intel/store.mjs";
import { formatContextMarkdown, retrieveContext } from "./intel/context.mjs";
import { analyzeImpact, formatImpactReport } from "./intel/impact.mjs";
import { adoptProject, formatAdoptReport } from "./intel/adopt.mjs";
import { auditProject, formatAuditReport } from "./intel/audit.mjs";
import { formatCapabilitiesTable, loadRegistry } from "./registry.mjs";
import { evaluateGuard, formatGuardReport } from "./governance.mjs";
import { formatSecretReport, scanFilesForSecrets } from "./security.mjs";
import { formatE2eReport, runE2e } from "./e2e.mjs";
import { evaluatePreflight, formatPreflightReport } from "./preflight.mjs";
import { initProject, formatInitReport } from "./init.mjs";
import { startMcpServer } from "./mcp-server.mjs";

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
  const base = join(root, relDir);
  if (!existsSync(base)) return [];
  const names = [];
  for (const e of readdirSync(base, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    if (e.isSymbolicLink()) throw new Error(`Symlink not allowed in managed skill path: ${relDir}/${e.name}`);
    if (e.isDirectory()) names.push(e.name);
  }
  return names.sort();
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
  "AGENTS.md", "CLAUDE.md", "README.md", "VERIFY.md", "opencode.json",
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
  for (const n of ["AGENTS.md", "CLAUDE.md", "README.md", "VERIFY.md", "CONTRIBUTING.md", "SECURITY.md", "CHANGELOG.md"]) {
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
  for (const f of walkFiles(root)) {
    if (f.split(sep).at(-1) !== "SKILL.md") continue;
    const rel = toPosix(relative(root, f));
    if (canonicalSkillPaths.has(rel) || allowedGenerated.has(rel)) continue;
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
  if (ref === ".agents/skills.json" || ref === ".handoff/DISCOVERY.md") return true;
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
    if (stackAdrs.length === 0) errs.add("steered: true requires a stack ADR: docs/adr/ADR-<NNN>-stack-<slug>.md");
  }
  console.log(`state: steered=${steered} preset=${preset} tbd-preset-markers=${markers}`);
  errs.bump();
}

// ---- budget & mandate (T3) ------------------------------------------------

const ALWAYS_LOADED = ["AGENTS.md", "CLAUDE.md", ".handoff/STATE.md"];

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
    const tok = Math.round(t.length / 4);
    const lines = t.trimEnd().split(/\r?\n/).length;
    total += tok;
    console.log(`budget: ${rel} ${lines} lines, ~${tok} tokens`);
    const limit = rel === "AGENTS.md" ? b.agentsMaxLines : rel === "CLAUDE.md" ? b.adapterMaxLines : rel === ".handoff/STATE.md" ? b.stateMaxLines : null;
    if (limit && lines > limit) errs.add(`${rel} exceeds ${limit} lines (${lines})`);
    errs.bump();
  }
  console.log(`budget: total ~${total} / ${b.alwaysLoadedMaxTokens} tokens`);
  if (total > b.alwaysLoadedMaxTokens) errs.add(`Always-loaded context exceeds budget: ~${total} > ${b.alwaysLoadedMaxTokens} tokens`);
  errs.bump();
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

// ---- config schema (T6) --------------------------------------------------

const CONFIG_ENUMS = {
  profile: ["mvp", "production"],
  "language.canonical": ["en"],
  version: [1],
};

function getPath(obj, dotted) {
  return dotted.split(".").reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

function testConfigSchema(root, errs) {
  const text = readText(root, "ske.config.json");
  if (text == null) return;
  let cfg;
  try { cfg = JSON.parse(text); } catch { errs.add("Invalid JSON in ske.config.json"); return; }
  for (const [dotted, allowed] of Object.entries(CONFIG_ENUMS)) {
    const v = getPath(cfg, dotted);
    if (!allowed.includes(v)) errs.add(`ske.config.json '${dotted}' must be one of [${allowed.join(", ")}] (got ${JSON.stringify(v)})`);
  }
  const b = cfg.budget ?? {};
  for (const [k, v] of Object.entries(b)) {
    if (!Number.isInteger(v) || v <= 0) errs.add(`ske.config.json budget.${k} must be a positive integer (got ${JSON.stringify(v)})`);
  }
  if (!Array.isArray(cfg.upgrade?.operatorOwned)) errs.add("ske.config.json upgrade.operatorOwned must be an array");
  if (cfg.steered) {
    const adrs = existsSync(join(root, "docs/adr")) ? readdirSync(join(root, "docs/adr")) : [];
    if (!adrs.some((n) => /-stack-.*\.md$/.test(n))) errs.add("ske.config.json steered=true requires a stack ADR");
  }
  console.log(`config: profile=${cfg.profile} preset=${cfg.preset} steered=${cfg.steered}`);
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

function runUpgrade(root, dryRun) {
  const cfg = loadConfig(root);
  const ref = cfg.upgrade.sourceRef || "upstream/main";
  const owned = cfg.upgrade.operatorOwned || [];
  const source = gitOut(["rev-parse", "--verify", ref], root);
  if (source == null) { console.error(`upgrade: ref '${ref}' not found. Fetch it first (git fetch upstream).`); return 2; }
  const changed = gitOut(["diff", "--name-only", "HEAD", source.trim()], root);
  if (changed == null) { console.error("upgrade: git diff failed (is this a git repo?)"); return 2; }
  const files = changed.split(/\r?\n/).filter(Boolean);
  const toUpdate = files.filter((f) => !isOperatorOwned(f, owned));
  const skipped = files.filter((f) => isOperatorOwned(f, owned));
  console.log(`upgrade: ${ref} (${source.trim().slice(0, 8)}): ${files.length} changed file(s)`);
  for (const f of skipped) console.log(`  SKIP (operator-owned): ${f}`);
  for (const f of toUpdate) console.log(`  ${dryRun ? "WOULD UPDATE" : "UPDATE"}: ${f}`);
  if (!dryRun) {
    for (const f of toUpdate) {
      const blob = spawnSync("git", ["show", `${source.trim()}:${f}`], { cwd: root, encoding: "utf8" });
      if (blob.status !== 0) continue;
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), blob.stdout);
    }
    console.log("upgrade: done. Review the diff, then run node scripts/ske.mjs check.");
  } else {
    console.log("upgrade: dry run only (add --apply to write).");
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

function runDetect(root) {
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
  for (const f of found) console.log(`DETECTED: ${f.cmd}  <- ${f.src}`);
  if (found.length === 0) console.log("DETECTED: none (no supported manifest commands found)");
  const v = readText(root, "VERIFY.md");
  if (v) console.log(`TBD-VERIFY markers in VERIFY.md: ${(v.match(/TBD-VERIFY/g) ?? []).length}`);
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

function runCheck(root) {
  const errs = new Errors();
  testRequired(root, errs);
  testJson(root, errs);
  testFrontmatter(root, errs);
  testCanonicalSkills(root, errs);
  testCapabilityRegistry(root, errs);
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
  if (errs.list.length > 0) {
    for (const e of errs.list) console.log(`ERROR: ${e}`);
    console.log(`SKE check FAILED: ${errs.list.length} error(s)`);
    return 1;
  }
  console.log(`SKE check OK: ${errs.count} checks passed`);
  return 0;
}

// ---- secret scanning & audit (T4) ---------------------------------------

const SECRET_PATTERNS = [
  ["aws-access-key", /\bAKIA[0-9A-Z]{16}\b/],
  ["github-token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["private-key", /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ["slack-token", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ["stripe-live-key", /\bsk_live_[A-Za-z0-9]{20,}\b/],
  ["generic-assignment", /(?:api[_-]?key|secret|token|password|passwd|pwd)\s*[:=]\s*["'][^"'\s]{8,}["']/i],
];

function walkFiles(root, dir = root, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walkFiles(root, full, out);
    else if (e.isFile()) out.push(full);
  }
  return out;
}

function scanText(text, rel) {
  const hits = [];
  if (text.includes("\u0000")) return hits;
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [rule, re] of SECRET_PATTERNS) {
      if (re.test(line)) hits.push({ rel, line: i + 1, rule });
    }
  });
  return hits;
}

function stagedFiles(root) {
  const r = spawnSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACM"], { cwd: root, encoding: "utf8" });
  if (r.status !== 0) return null;
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

function scanTargets(root, staged) {
  const files = staged ? stagedFiles(root) : walkFiles(root).map((f) => toPosix(relative(root, f)));
  if (files == null) { console.error("secret-scan: git failed (not a repo?)"); return null; }
  const hits = [];
  for (const rel of files) {
    let text;
    if (staged) {
      const r = spawnSync("git", ["show", `:${rel}`], { cwd: root, encoding: "utf8" });
      if (r.status !== 0) continue;
      text = r.stdout;
    } else {
      if (!existsSync(join(root, rel))) continue;
      text = readFileSync(join(root, rel), "utf8");
    }
    hits.push(...scanText(text, rel));
  }
  return hits;
}

function runSecretScan(root, { staged = false, files = null, asJson = false } = {}) {
  if (Array.isArray(files) || asJson) {
    let targetFiles = files;
    if (!targetFiles) {
      targetFiles = staged
        ? stagedFiles(root)
        : walkFiles(root).map((f) => toPosix(relative(root, f)));
      if (targetFiles == null) {
        if (asJson) {
          console.log(JSON.stringify({ ok: false, error: "git failed (not a repo?)", findings: [], scannedFiles: 0, skippedFiles: 0 }, null, 2));
        } else {
          console.error("secret-scan: git failed (not a repo?)");
        }
        return 2;
      }
    }
    const result = scanFilesForSecrets(root, targetFiles);
    if (asJson) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatSecretReport(result));
    }
    return result.ok ? 0 : 1;
  }

  const gl = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  if (gl.status === 0) {
    console.log(`gitleaks found; running full dir scan (${staged ? "staged mode still scans the tree" : "tree"})`);
    const r = spawnSync("gitleaks", ["dir", "--no-banner", "--redact", "."], { cwd: root, stdio: "inherit" });
    return r.status ?? 1;
  }
  console.warn("WARNING: gitleaks not installed; using Node regex fallback (fewer rules). Install gitleaks for full coverage.");
  const targetFiles = staged
    ? stagedFiles(root)
    : walkFiles(root).map((f) => toPosix(relative(root, f)));
  if (targetFiles == null) { console.error("secret-scan: git failed (not a repo?)"); return 2; }
  const result = scanFilesForSecrets(root, targetFiles);
  if (result.findings.length > 0) {
    console.error(formatSecretReport(result));
    return 1;
  }
  console.log(formatSecretReport(result));
  return 0;
}

async function runE2eCli(args, defaultRoot) {
  const cmd = parseFlagValue(args, "--cmd");
  const timeoutRaw = parseFlagValue(args, "--timeout");
  const asJson = args.includes("--json");
  const timeoutMs = timeoutRaw ? Number(timeoutRaw) : 120000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    console.error(`Invalid --timeout value '${timeoutRaw}': must be a positive integer (ms).`);
    return 2;
  }
  const consumed = new Set();
  for (const flag of ["--cmd", "--timeout"]) {
    const i = args.indexOf(flag);
    if (i !== -1) { consumed.add(i); consumed.add(i + 1); }
  }
  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  const root = positional ? resolve(positional) : defaultRoot;
  const result = await runE2e(root, { cmd: cmd ?? undefined, timeoutMs });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatE2eReport(result));
  }
  return result.exitCode;
}

function runAudit(args, defaultRoot) {
  const domainProfile = parseFlagValue(args, "--domain");
  const consumed = new Set();
  const domainIdx = args.indexOf("--domain");
  if (domainIdx !== -1) { consumed.add(domainIdx); consumed.add(domainIdx + 1); }
  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  const root = positional ? resolve(positional) : defaultRoot;
  const asJson = args.includes("--json");
  const strict = args.includes("--strict");
  const result = auditProject(root, { domainProfile });
  if (asJson) {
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
  let preset = "standard";
  let presetError = null;
  const consumed = new Set();

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "--preset") {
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
      preset = a.slice("--preset=".length);
      consumed.add(i);
    }
  }

  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  return {
    targetDir: positional ? resolve(positional) : process.cwd(),
    preset,
    presetError,
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
    asJson: args.includes("--json"),
  };
}

function runInit(args) {
  const parsed = parseInitArgs(args);
  if (parsed.presetError) {
    if (parsed.asJson) {
      console.log(JSON.stringify({
        ok: false,
        error: parsed.presetError,
        preset: parsed.preset,
        targetDir: parsed.targetDir,
        dryRun: parsed.dryRun,
        created: [],
        skipped: [],
        overwritten: [],
      }, null, 2));
    } else {
      console.error(`init ERROR: ${parsed.presetError}`);
    }
    return 1;
  }

  const result = initProject(parsed.targetDir, {
    preset: parsed.preset,
    dryRun: parsed.dryRun,
    force: parsed.force,
  });

  if (parsed.asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    console.error(formatInitReport(result));
  } else {
    console.log(formatInitReport(result));
  }
  return result.ok ? 0 : 1;
}

// ---- sync (ADR-007) -------------------------------------------------------

function runSync(root) {
  let canonical;
  try { canonical = canonicalSkillFiles(root); } catch (e) { console.error(`sync: ${e.message}`); return 1; }
  if (Object.keys(canonical).length === 0) { console.error(`sync: no skills found under ${SKILLS_ROOT}`); return 1; }
  for (const target of GENERATED_SKILL_TARGETS) {
    const destDir = join(root, target.dir);
    const manifestFull = join(root, target.manifest);
    let stale = [];
    if (existsSync(manifestFull)) {
      try { stale = Object.keys(JSON.parse(readFileSync(manifestFull, "utf8")).files ?? {}); } catch { /* overwritten below */ }
    }
    try {
      mkdirSync(destDir, { recursive: true });
      for (const [rel, meta] of Object.entries(canonical)) {
        const dest = join(destDir, ...rel.split("/"));
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(join(root, meta.source), dest);
      }
      const manifest = { generated_by: "ske sync", source_root: SKILLS_ROOT, files: canonical };
      writeFileSync(manifestFull, `${JSON.stringify(manifest, null, 2)}\n`);
      for (const rel of stale) {
        if (canonical[rel]) continue;
        const p = join(destDir, ...rel.split("/"));
        if (existsSync(p) && statSync(p).isFile()) rmSync(p);
        let d = dirname(p);
        while (d !== destDir && d.startsWith(destDir + sep) && existsSync(d) && readdirSync(d).length === 0) {
          try { rmdirSync(d); } catch { break; }
          d = dirname(d);
        }
      }
    } catch (e) {
      console.error(`sync: ${e.message}`);
      return 1;
    }
    console.log(`sync: ${Object.keys(canonical).length} file(s) -> ${target.dir} (manifest ${target.manifest})`);
  }
  return 0;
}

function parseFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return null;
  return args[idx + 1];
}

function runScan(args, defaultRoot) {
  const positional = args.find((a) => !a.startsWith("-"));
  const root = positional ? resolve(positional) : defaultRoot;
  const full = args.includes("--full");
  const asJson = args.includes("--json");
  const result = scanProject(root, { full });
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
  const task = parseFlagValue(args, "--task");
  if (!task) {
    console.error('Usage: ske.mjs context --task "<query>" [root] [--budget <tokens>] [--json]');
    return 2;
  }
  const budgetRaw = parseFlagValue(args, "--budget");
  const budgetTokens = budgetRaw ? Number(budgetRaw) : 2000;
  if (!Number.isInteger(budgetTokens) || budgetTokens <= 0) {
    console.error(`Invalid --budget value '${budgetRaw}': must be a positive integer.`);
    return 2;
  }
  const consumed = new Set();
  for (const flag of ["--task", "--budget"]) {
    const i = args.indexOf(flag);
    if (i !== -1) { consumed.add(i); consumed.add(i + 1); }
  }
  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  const root = positional ? resolve(positional) : defaultRoot;
  const result = retrieveContext(root, { task, budgetTokens });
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
  const positional = args.find((a) => !a.startsWith("-"));
  const root = positional ? resolve(positional) : defaultRoot;
  const result = loadRegistry(root);
  if (!result.ok) {
    for (const err of result.errors) console.error(`ERROR: ${err}`);
    console.error(`capabilities FAILED: ${result.errors.length} error(s)`);
    return 1;
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify({ schema: "docs/schemas/capability.schema.json", count: result.capabilities.length, capabilities: result.capabilities }, null, 2));
  } else {
    console.log(formatCapabilitiesTable(result.capabilities));
    console.log(`\ncapabilities OK: ${result.capabilities.length} registered`);
  }
  return 0;
}

function runGuard(args, defaultRoot) {
  const packetPath = parseFlagValue(args, "--packet");
  if (!packetPath) {
    console.error("Usage: ske.mjs guard --packet <path-to-packet.json> [--base <commit>] [--domain <profile>] [--approve-tier-c] [--allow-protected-branch] [--json]");
    return 2;
  }
  const baseCommit = parseFlagValue(args, "--base");
  const domainProfile = parseFlagValue(args, "--domain");
  const approveTierC = args.includes("--approve-tier-c");
  const allowProtectedBranch = args.includes("--allow-protected-branch");
  const result = evaluateGuard(defaultRoot, { packetPath, baseCommit, approveTierC, allowProtectedBranch, domainProfile });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatGuardReport(result));
  }
  return result.ok ? 0 : 1;
}

function runImpact(args, defaultRoot) {
  const filesRaw = parseFlagValue(args, "--files");
  const baseCommit = parseFlagValue(args, "--base");
  const files = filesRaw
    ? filesRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : undefined;
  const result = analyzeImpact(defaultRoot, { files, baseCommit });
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
  const file = parseFlagValue(args, "--file");
  const strict = args.includes("--strict");
  const asJson = args.includes("--json");
  const consumed = new Set();
  const fileIdx = args.indexOf("--file");
  if (fileIdx !== -1) { consumed.add(fileIdx); consumed.add(fileIdx + 1); }
  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  const root = positional ? resolve(positional) : defaultRoot;
  const result = evaluatePreflight(root, { file: file ?? null, strict });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatPreflightReport(result));
  }
  return result.exitCode;
}

function runAdopt(args, defaultRoot) {
  const domainProfile = parseFlagValue(args, "--domain");
  const consumed = new Set();
  const domainIdx = args.indexOf("--domain");
  if (domainIdx !== -1) { consumed.add(domainIdx); consumed.add(domainIdx + 1); }
  const positional = args.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  const root = positional ? resolve(positional) : defaultRoot;
  const result = adoptProject(root, { domainProfile });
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
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(scriptDir, "..");
  if (cmd === "check") {
    const root = rest[0] ? resolve(rest[0]) : repoRoot;
    return runCheck(root);
  }
  if (cmd === "sync") {
    const root = rest[0] ? resolve(rest[0]) : repoRoot;
    return runSync(root);
  }
  if (cmd === "init") {
    return runInit(rest);
  }
  if (cmd === "detect") {
    return runDetect(rest[0] ? resolve(rest[0]) : repoRoot);
  }
  if (cmd === "scan") {
    return runScan(rest, repoRoot);
  }
  if (cmd === "context") {
    return runContext(rest, repoRoot);
  }
  if (cmd === "capabilities") {
    return runCapabilities(rest, repoRoot);
  }
  if (cmd === "guard") {
    return runGuard(rest, process.cwd());
  }
  if (cmd === "impact") {
    return runImpact(rest, process.cwd());
  }
  if (cmd === "adopt") {
    return runAdopt(rest, process.cwd());
  }
  if (cmd === "preflight") {
    return runPreflight(rest, process.cwd());
  }
  if (cmd === "secret-scan") {
    const filesRaw = parseFlagValue(rest, "--files");
    const filesIdx = rest.indexOf("--files");
    const consumed = new Set();
    if (filesIdx !== -1) { consumed.add(filesIdx); consumed.add(filesIdx + 1); }
    const positional = rest.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
    const root = positional ? resolve(positional) : repoRoot;
    const files = filesRaw ? filesRaw.split(",").map((s) => s.trim()).filter(Boolean) : null;
    return runSecretScan(root, {
      staged: rest.includes("--staged"),
      files,
      asJson: rest.includes("--json"),
    });
  }
  if (cmd === "audit") {
    return runAudit(rest, repoRoot);
  }
  if (cmd === "e2e") {
    runE2eCli(rest, repoRoot)
      .then((code) => process.exit(code))
      .catch((err) => {
        console.error(`e2e: ERROR: ${err.message}`);
        process.exit(1);
      });
    return undefined;
  }
  if (cmd === "hooks") {
    return runHooks(repoRoot, rest.includes("--install"));
  }
  if (cmd === "upgrade") {
    return runUpgrade(repoRoot, !rest.includes("--apply"));
  }
  if (cmd === "mcp") {
    const root = rest[0] ? resolve(rest[0]) : process.cwd();
    startMcpServer(root);
    return undefined;
  }
  console.error("Usage: ske.mjs check [root] | sync [root] | detect [root] | scan [root] [--full] [--json] | context --task <query> [root] [--budget <tokens>] [--json] | impact [--files <f1,f2>] [--base <commit>] [--json] | adopt [root] [--json] | preflight [root] [--file <path>] [--strict] [--json] | audit [root] [--json] [--strict] | e2e [root] [--cmd <command>] [--timeout <ms>] [--json] | capabilities [root] [--json] | guard --packet <file> [--base <commit>] [--approve-tier-c] [--allow-protected-branch] [--json] | mcp [root] | secret-scan [root] [--staged] [--files <f1,f2>] [--json] | hooks [--install] | upgrade [--apply] | init [targetDir] [--preset <minimal|standard|robotics>] [--dry-run] [--force] [--json]");
  return 2;
}

const exitCode = main(process.argv.slice(2));
if (typeof exitCode === "number") process.exit(exitCode);
