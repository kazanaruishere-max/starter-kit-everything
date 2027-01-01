// Core CLI command handler for `ske check` (Node >=18, ESM, zero deps).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { renderAllAdapterTargets } from "../adapters/renderer.mjs";
import { loadAdapterManifests } from "../adapters/manifest.mjs";
import { validateCiTemplates } from "../ci-templates.mjs";
import { emitJsonResult } from "../cli-output.mjs";
import { checkProjectDocs, validateProjectDocTemplates } from "../docs-engine.mjs";
import { inspectManagedExclude } from "../exclude.mjs";
import {
  getInstalledExtensionExcludeEntries,
  loadSkillPackCatalog,
  validateExtensionManifestsCatalog,
  validateExtensionsState,
  validateInstalledExtensionsGraph,
  validateProjectProfileCatalog,
  validateSkillPackCatalog,
} from "../extensions.mjs";
import { SKE_PACKAGE_ROOT, walkFiles as walkSharedFiles } from "../fs-safe.mjs";
import { estimateTokens } from "../intel/context.mjs";
import {
  computeExcludeEntries,
  getRequiredProjectFiles,
  VALID_MODES,
  VALID_PRESETS,
  VALID_PROFILES,
} from "../io-utils.mjs";
import { loadRegistry } from "../registry.mjs";
import { validateIsolatedTasks } from "../task-isolation.mjs";
import { resolveTierAndProfiles, VALID_TIERS } from "../tier-config.mjs";
import {
  canonicalSkillFiles,
  DEFAULT_BUDGET,
  dirFiles,
  Errors,
  frontmatter,
  GENERATED_SKILL_TARGETS,
  listSkillDirs,
  loadConfig,
  readText,
  sha256File,
  SKIP_DIRS,
  SKILLS_ROOT,
  toPosix,
} from "./cli-args.mjs";

export const VALID_CHECK_MODES = new Set(["template", "project"]);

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

function walkFiles(root, { skipDirs = SKIP_DIRS } = {}) {
  return walkSharedFiles(root, { skipDirs });
}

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
  const statePath = join(root, ".handoff/STATE.md");
  if (existsSync(statePath)) out.push(statePath);
  return out.concat(walkMd(root, ["docs", ".opencode", ".github", "examples", ".agents/skills"]));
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
  const cfgText = readText(root, "ske.config.json");
  let resolved = { ok: true, tier: "lite", legacyProfile: "mvp" };
  if (cfgText) {
    try {
      const parsed = JSON.parse(cfgText);
      const r = resolveTierAndProfiles(parsed);
      if (r.ok) resolved = r;
    } catch { /* reported by testJson when required */ }
  }
  console.log(`verify: tier=${resolved.tier} profile=${resolved.legacyProfile} tbd-verify-markers=${count}`);
  if (resolved.ok && resolved.tier === "strict" && count > 0) {
    errs.add(`strict tier (profile=${resolved.legacyProfile}): ${count} TBD-VERIFY placeholder(s) in VERIFY.md`);
  }
  errs.bump();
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
  const resolvedTier = resolveTierAndProfiles(cfg);
  for (const e of validateConfigAgainstSchema(cfg, root, { mode: "project" })) {
    errs.add(e);
  }
  const hasValidTier = typeof cfg?.tier === "string" && VALID_TIERS.includes(cfg.tier);
  const hasValidPreset = VALID_PRESETS.includes(preset);
  const hasValidProfile = VALID_PROFILES.includes(profile) || (profile === "mvp" || profile === "production" || profile === "minimal");
  if (!hasValidTier && !hasValidPreset && !hasValidProfile) {
    errs.add(`ske.config.json must specify a valid 'tier' [${VALID_TIERS.join(", ")}], legacy 'profile' [${VALID_PROFILES.join(", ")}], or legacy 'preset' [${VALID_PRESETS.join(", ")}] (got tier=${JSON.stringify(cfg?.tier)}, profile=${JSON.stringify(cfg?.profile)}, preset=${JSON.stringify(cfg?.preset)})`);
  }
  errs.bump();

  const fileSelector = resolvedTier.ok && (resolvedTier.tier === "standard" || resolvedTier.tier === "strict")
    ? "standard"
    : (VALID_PROFILES.includes(profile) ? profile : (hasValidPreset ? preset : "minimal"));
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

  const vProject = readText(root, "VERIFY.md");
  if (vProject != null) {
    const tbdCount = (vProject.match(/TBD-VERIFY/g) ?? []).length;
    if (resolvedTier.ok && resolvedTier.tier === "strict" && tbdCount > 0) {
      errs.add(`strict tier (profile=${resolvedTier.legacyProfile}): ${tbdCount} TBD-VERIFY placeholder(s) in VERIFY.md`);
    }
    errs.bump();
  }

  const tierLabel = resolvedTier.ok ? ` tier=${resolvedTier.tier}` : "";
  console.log(`check: mode=project${tierLabel} preset=${preset || "unknown"} artifactMode=${artifactMode ?? "unset"} root=${root}`);
  return { preset: VALID_PRESETS.includes(preset) ? preset : "standard", warnings, budget };
}

export function runCheck(root, { mode = null, asJson = false, strict = false } = {}) {
  const emit = (msg) => { if (!asJson) console.log(msg); };
  if (!existsSync(root)) {
    if (asJson) {
      emitJsonResult({ ok: false, mode: mode || "unknown", root, checksPassed: 0, errors: [`target directory does not exist: ${root}`], warnings: [] });
    } else {
      console.error(`check ERROR: target directory does not exist: ${root}`);
      console.error("Fix: pass an existing directory path (e.g. ske check ./my-project) or run 'ske init ./my-project' first.");
    }
    return 2;
  }
  try {
    if (!statSync(root).isDirectory()) {
      if (asJson) {
        emitJsonResult({ ok: false, mode: mode || "unknown", root, checksPassed: 0, errors: [`target path is not a directory: ${root}`], warnings: [] });
      } else {
        console.error(`check ERROR: target path is not a directory: ${root}`);
        console.error("Fix: pass a directory path (e.g. ske check ./my-project).");
      }
      return 2;
    }
  } catch (err) {
    if (asJson) {
      emitJsonResult({ ok: false, mode: mode || "unknown", root, checksPassed: 0, errors: [`cannot access '${root}': ${err.message}`], warnings: [] });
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
          emitJsonResult({ ok: false, mode: effectiveMode, preset, root, checksPassed: errs.count, errors: errs.list, warnings, budget });
        } else {
          for (const e of errs.list) console.log(`ERROR: ${e}`);
          console.log(`Fix: re-run 'ske init "${root}" --preset ${preset}' to restore missing starter files (existing files are preserved).`);
          console.log(`SKE check FAILED: ${errs.list.length} error(s)`);
        }
        return 1;
      }
      if (asJson) {
        emitJsonResult({ ok: true, mode: effectiveMode, preset, root, checksPassed: errs.count, errors: [], warnings, budget });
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
      emitJsonResult({ ok: false, mode: effectiveMode, root, checksPassed: errs.count, errors: errs.list, warnings });
    } else {
      for (const e of errs.list) console.log(`ERROR: ${e}`);
      console.log(`SKE check FAILED: ${errs.list.length} error(s)`);
    }
    return 1;
  }
  if (asJson) {
    emitJsonResult({ ok: true, mode: effectiveMode, root, checksPassed: errs.count, errors: [], warnings });
  } else {
    console.log(`SKE check OK: ${errs.count} checks passed`);
  }
  return 0;
}
