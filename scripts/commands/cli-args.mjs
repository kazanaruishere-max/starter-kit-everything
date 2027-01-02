// Shared CLI argument parsing, help text, and filesystem helpers for SKE commands.
// Node >=18, ESM, zero runtime dependencies.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { BASE_SKIP_DIRS, checkSafePathInRoot, listSkillDirs as listSharedSkillDirs } from "../fs-safe.mjs";

export const MIN_NODE = 18;
export const SKIP_DIRS = BASE_SKIP_DIRS;
export const SKILLS_ROOT = ".agents/skills";
export const GENERATED_SKILL_TARGETS = [
  { dir: ".claude/skills", manifest: ".claude/skills/.ske-generated.json" },
];

export const DEFAULT_BUDGET = {
  alwaysLoadedMaxTokens: 2000,
  agentsMaxLines: 100,
  adapterMaxLines: 20,
  stateMaxLines: 60,
  handoffMaxLines: 80,
  taskPacketMaxLines: 40,
};

export function failFriendly(msg) {
  console.error(msg);
  console.error("SKE tooling requires Node.js >= 18 (https://nodejs.org/).");
  console.error("Install Node, then re-run. SKE projects do not depend on Node at runtime.");
}

export function nodeOk() {
  const major = Number(process.versions.node.split(".")[0]);
  return major >= MIN_NODE;
}

export class Errors {
  constructor() {
    this.list = [];
    this.count = 0;
  }
  add(msg) {
    this.list.push(msg);
  }
  bump(n = 1) {
    this.count += n;
  }
}

export function toPosix(p) {
  return p.split(sep).join("/");
}

export function readText(root, rel) {
  const p = join(root, rel);
  if (!existsSync(p) || !statSync(p).isFile()) return null;
  return readFileSync(p, "utf8");
}

export function frontmatter(text) {
  if (text == null) return null;
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return m ? m[1] : null;
}

export function loadConfig(root) {
  const text = readText(root, "ske.config.json");
  const cfg = {
    profile: "mvp",
    steered: false,
    preset: "unset",
    budget: { ...DEFAULT_BUDGET },
    gates: { tbdVerifyBlockedInProduction: true },
    upgrade: { sourceRef: "upstream/main", operatorOwned: [] },
  };
  if (text == null) return cfg;
  try {
    const parsed = JSON.parse(text);
    return {
      ...cfg,
      ...parsed,
      budget: { ...DEFAULT_BUDGET, ...(parsed.budget ?? {}) },
      gates: { ...cfg.gates, ...(parsed.gates ?? {}) },
      upgrade: { ...cfg.upgrade, ...(parsed.upgrade ?? {}) },
    };
  } catch {
    return cfg;
  }
}

export function sha256File(filePath) {
  // ponytail: normalize CRLF -> LF before hashing; .gitattributes stores text as LF but Windows checkouts may be CRLF, and generated-copy equality must hold cross-OS. Binary files keep raw bytes.
  const buf = readFileSync(filePath);
  const textish = /\.(md|json|txt|ya?ml|mjs|js|ts|sh|ps1)$/i.test(filePath) || buf.includes(0) === false;
  const data = textish ? buf.toString("utf8").replace(/\r\n/g, "\n") : buf;
  return createHash("sha256").update(data).digest("hex");
}

export function listSkillDirs(root, relDir = SKILLS_ROOT) {
  return listSharedSkillDirs(root, relDir, { rejectSymlinks: true });
}

export function dirFiles(root, relDir) {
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

export function canonicalSkillFiles(root) {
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

export function isOperatorOwned(rel, patterns) {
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

export function gitOut(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
}

export function isPathSafeInRoot(root, rel) {
  return checkSafePathInRoot(root, rel, { allowAbsoluteInside: false, mustExist: false, rejectSymlink: true }).ok;
}

export function getLocalDirtySet(root) {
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

export function hasHelpFlag(args) {
  return args.includes("--help") || args.includes("-h");
}

export function findUnknownFlags(args, { boolFlags = [], valueFlags = [], optionalValueFlags = [] } = {}) {
  const allowedBool = new Set(["--help", "-h", ...boolFlags]);
  const allowedValue = new Set(valueFlags);
  const allowedOptional = new Set(optionalValueFlags);
  const isKnownFlag = (tok) => {
    if (!tok || !tok.startsWith("-") || tok === "-") return false;
    const eq = tok.indexOf("=");
    const name = eq !== -1 ? tok.slice(0, eq) : tok;
    return allowedBool.has(name) || allowedValue.has(name) || allowedOptional.has(name);
  };
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === "--") break;
    if (!token.startsWith("-") || token === "-") continue;
    const eqIdx = token.indexOf("=");
    const flagName = eqIdx !== -1 ? token.slice(0, eqIdx) : token;
    if (allowedValue.has(flagName)) {
      if (eqIdx === -1 && i + 1 < args.length && !isKnownFlag(args[i + 1])) {
        i += 1;
      }
      continue;
    }
    if (allowedOptional.has(flagName)) {
      if (eqIdx === -1 && i + 1 < args.length && !isKnownFlag(args[i + 1])) {
        i += 1;
      }
      continue;
    }
    if (eqIdx === -1 && allowedBool.has(flagName)) {
      continue;
    }
    return flagName;
  }
  return null;
}

export function parseFlagValue(args, flag) {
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

export function resolveOptionWithError(args, flag) {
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

export function extractRootArg(args, defaultRoot, valueFlags = []) {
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

export function extractPackAndRoot(args, defaultRoot) {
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

export function splitCsvOption(value) {
  if (typeof value !== "string" || !value.trim()) return [];
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

export const HELP_TEXT = {
  main: [
    "Usage: ske <command> [options]",
    "",
    "Options:",
    "  --version, -v  Print SKE tooling version from package.json",
    "  --help, -h     Show help text",
    "",
    "Core Commands (start here):",
    "  init          Initialize SKE starter files in a target project",
    "  uninstall     Safely remove SKE-managed files and local git exclude entries",
    "  next          Inspect project state and report exact phase, blockers, and next commands",
    "  handoff       Atomic .handoff/ task loop (start/done/status/sync) with auto-STATE.md",
    "  verify        Single-gate verification (secret-scan, scope/risk guard, commands, customGates)",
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
    "  list          List curated skill packs with install status",
    "  add           Install a curated skill pack offline",
    "  remove        Remove an installed skill pack safely",
    "  ci            Generate mode-aware GitHub Actions CI (and optional CD) templates",
    "  detect        Detect verification commands from project manifests",
    "  sync          Sync canonical .agents/skills/ to generated targets",
    "  hooks         Inspect or install git pre-commit hooks",
    "  upgrade       Preview or apply upstream template updates",
    "  release-prep  Generate a draft-only, evidence-based release note",
    "  mcp           Start the SKE stdio MCP server",
    "",
    "Examples:",
    "  ske init ./my-app --mode local --tier lite",
    "  ske init ./my-app --mode team --tier standard",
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
  handoff: [
    "Usage: ske handoff <start|done|status|sync> [TASK-ID] [options]",
    "",
    "Atomic .handoff/ SSOT engine managing PLAN.md, tasks/<ID>.json, LOG.md, and auto-generated STATE.md.",
    "",
    "Subcommands:",
    "  start <id> --title \"<goal>\" [--allowed a,b] [--root <dir>] [--json]",
    "  done <id> --summary \"<summary>\" [--allow-unverified] [--root <dir>] [--json]",
    "  status [root] [--root <dir>] [--json]",
    "  sync [root] [--root <dir>] [--json]",
  ].join("\n"),
  verify: [
    "Usage: ske verify [root] [--root <dir>] [--json]",
    "",
    "Single deterministic verification gate: secret-scan (fail-closed), scope/risk guard, commands, and customGates.",
    "Writes verification evidence atomically to .ske/last-verify.json (gitignored).",
    "",
    "Examples:",
    "  ske verify",
    "  ske verify ./my-app --json",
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
    "  create <TASK-ID> --allowed <p1,p2> [--shared <p1,p2>] [--contract-lock] [--max-attempts <n>] [--depends <id1,id2>] [--title <t>] [--base <branch>] [--dry-run]",
    "  list [--json]",
    "  summary [--root <dir>] [--json]",
    "  status <TASK-ID> [--json]",
    "  claim <TASK-ID> [--owner <id>] [--ttl-ms <ms>] [--dry-run] [--json]",
    "  start <TASK-ID> --token <uuid> [--dry-run] [--json]",
    "  heartbeat <TASK-ID> --token <uuid> [--ttl-ms <ms>] [--json]",
    "  ready <TASK-ID> --token <uuid> [--cmd <label>] [--exit-code <n>] [--status <PASS|FAIL|UNVERIFIED>] [--json]",
    "  release <TASK-ID> --token <uuid> [--cleanup-worktree] [--force] [--json]",
    "  reclaim <TASK-ID> [--owner <id>] [--ttl-ms <ms>] [--force-reclaim] [--json]",
    "  integrate <TASK-ID> --token <uuid> [--reviewer <id>] [--verify-cmd <cmd>] [--cleanup-worktree] [--force] [--json]",
    "  migrate <TASK-ID> [--dry-run] [--json]",
  ].join("\n"),
  init: [
    "Usage: ske init [targetDir] [--mode <local|team>] [--tier <lite|standard|strict>] [--with-ci] [--cd <none|github-pages|netlify|vercel>] [--dry-run] [--force] [--clean-exclude] [--json]",
    "",
    "Initializes starter files without overwriting existing files unless --force is passed.",
    "Default --mode local keeps SKE artifacts in .git/info/exclude without touching .gitignore.",
    "Workflow tiers: --tier lite (simple/prototype), standard (default), strict (hard non-enterprise).",
    "Security Floor (secret-scan, Tier D block, allowedPaths, team protected-branch block) stays active in every tier.",
    "",
    "Examples:",
    "  ske init ./my-app --mode local --tier lite",
    "  ske init ./my-app --mode team --tier standard",
    "  ske init ./my-app --mode team --tier strict",
    "  ske init ./my-app --clean-exclude",
  ].join("\n"),
  uninstall: [
    "Usage: ske uninstall [targetDir] [--root <dir>] [--dry-run] [--json]",
    "",
    "Safely rolls back SKE from a project without deleting user-owned or custom files.",
    "Cleans the SKE-MANAGED block from .git/info/exclude, removes only ske-managed files",
    "from .ske/state/managed-manifest.json, removes SKE files inside .handoff/, removes .ske/,",
    "and removes docs/project/ (and docs/) only if empty.",
    "",
    "Examples:",
    "  ske uninstall --dry-run",
    "  ske uninstall --json",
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
    "Usage: ske secret-scan [root] [--root <dir>] [--staged] [--files <f1,f2>] [--include-build] [--include-ignored] [--json]",
    "",
    "Respects .gitignore in git repos by default; pass --include-ignored to scan gitignored files too.",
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
    "Usage: ske adopt [root] [--root <dir>] [--domain <profile>] [--persist] [--json]",
    "",
    "Zero-write by default. Pass --persist to write the .ske/ intelligence cache.",
    "",
    "Examples:",
    "  ske adopt ./my-app --json",
    "  ske adopt ./my-app --persist --json",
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
    "Usage: ske sync [root] [--root <dir>] [--dry-run] [--force] [--json]",
    "",
    "Examples:",
    "  ske sync",
    "  ske sync --dry-run --json",
  ].join("\n"),
  hooks: [
    "Usage: ske hooks [root] [--root <dir>] [--install] [--json]",
    "",
    "Examples:",
    "  ske hooks --json",
    "  ske hooks --install",
    "  ske hooks --root ./my-app --install",
  ].join("\n"),
  upgrade: [
    "Usage: ske upgrade [root] [--root <dir>] [--dry-run] [--apply] [--force] [--json]",
    "",
    "Defaults to dry-run preview (--dry-run accepted explicitly). Pass --apply to write non-conflicting updates.",
    "",
    "Examples:",
    "  ske upgrade --dry-run --json",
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
