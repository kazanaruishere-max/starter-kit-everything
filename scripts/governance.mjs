// Deterministic governance and scope enforcement (Node >=18, ESM, zero dependencies).
// Validates TaskPacket JSON contracts and enforces allowedPaths/forbiddenPaths/riskTier
// against actual git diff + untracked files. No LLM calls.

import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { assertSafeFileInRoot, BASE_SKIP_DIRS, isWithinRoot } from "./fs-safe.mjs";
import { scanFilesForSecrets } from "./security.mjs";
import { resolveTier, validateCustomRiskPaths } from "./tier-config.mjs";

export const TASK_PACKET_SCHEMA_PATH = "docs/schemas/task-packet.schema.json";
export const TASK_STATUSES = ["pending", "in_progress", "blocked", "verified", "failed"];
export const RISK_TIERS = ["A", "B", "C", "D"];
export const DEFAULT_PROTECTED_BRANCHES = ["main", "master"];

export const DEFAULT_FORBIDDEN_PATHS = [
  ".env",
  ".env.*",
  "**/.env",
  "**/.env.*",
  ".git",
  ".git/**",
  ".git/*",
];

const TIER_C_PATTERNS = [
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "ske.config.json",
  "opencode.json",
  ".claude/settings.json",
  "docs/schemas/**",
  ".github/workflows/**",
];

const TIER_D_PATTERNS = [
  ".env",
  ".env.*",
  "**/.env",
  "**/.env.*",
  ".git",
  ".git/**",
  "**/*.pem",
  "**/*.key",
  "**/id_rsa*",
];

const ENV_TEMPLATE_ALLOWLIST = new Set([".env.example", ".env.sample", ".env.template"]);
const IGNORED_SKIP_DIRS = new Set(
  [...BASE_SKIP_DIRS].filter((d) => ["node_modules", "dist", "build", ".ske", ".git", ".next"].includes(d)),
);
const IGNORED_GIT_EXCLUDES = [":!node_modules", ":!dist", ":!build", ":!.ske"];

export function isCaseInsensitivePlatform() {
  return process.platform === "win32" || process.platform === "darwin";
}

function isAllowedEnvTemplate(relPath) {
  const file = toPosix(relPath);
  const base = (file.includes("/") ? file.slice(file.lastIndexOf("/") + 1) : file).toLowerCase();
  return ENV_TEMPLATE_ALLOWLIST.has(base);
}

function isInIgnoredSkipDir(relPath) {
  const parts = toPosix(relPath).split("/");
  return parts.slice(0, -1).some((part) => IGNORED_SKIP_DIRS.has(part));
}

export function isSensitiveTierDPath(relPath, customTierDPatterns = []) {
  const file = toPosix(relPath);
  if (isAllowedEnvTemplate(file)) return false;
  if (TIER_D_PATTERNS.some((p) => matchPattern(file, p, { caseInsensitive: true }))) return true;
  if (Array.isArray(customTierDPatterns) && customTierDPatterns.length > 0) {
    const ci = isCaseInsensitivePlatform();
    return customTierDPatterns.some((p) => typeof p === "string" && p.trim() && matchPattern(file, p.trim(), { caseInsensitive: ci }));
  }
  return false;
}

export function isCustomTierCPath(relPath, customTierCPatterns = []) {
  if (!Array.isArray(customTierCPatterns) || customTierCPatterns.length === 0) return false;
  const file = toPosix(relPath);
  const ci = isCaseInsensitivePlatform();
  return customTierCPatterns.some((p) => typeof p === "string" && p.trim() && matchPattern(file, p.trim(), { caseInsensitive: ci }));
}

const REQUIRED_FIELDS = [
  "id",
  "objective",
  "baseCommit",
  "status",
  "dependencies",
  "allowedPaths",
  "forbiddenPaths",
  "riskTier",
  "acceptanceCriteria",
  "verificationCommands",
];
const ALLOWED_FIELDS = new Set(REQUIRED_FIELDS);
const ID_RE = /^[A-Z0-9][A-Z0-9_-]{1,63}$/;
const SHA_RE = /^[0-9a-f]{7,40}$/;

function toPosix(p) {
  return String(p).replaceAll("\\", "/").split(sep).join("/").replace(/^\.\//, "");
}

function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

function validateStringArray(val, field, { minItems = 0 } = {}, errors) {
  if (!Array.isArray(val)) {
    errors.push(`'${field}' must be an array of strings`);
    return;
  }
  if (val.length < minItems) {
    errors.push(`'${field}' must contain at least ${minItems} item(s)`);
    return;
  }
  val.forEach((item, idx) => {
    if (!isNonEmptyString(item)) errors.push(`'${field}[${idx}]' must be a non-empty string`);
  });
}

function hasUnsafeAllowedPath(pattern) {
  const raw = String(pattern ?? "").trim();
  const norm = raw.replaceAll("\\", "/");
  if (!norm) return true;
  if (isAbsolute(raw) || norm.startsWith("/") || /^[A-Za-z]:\//.test(norm) || norm.startsWith("//")) {
    return true;
  }
  const segments = norm.split("/");
  return segments.includes("..");
}

function isSymlinkEscapingRoot(rootDir, realRoot, relFile) {
  const full = resolve(rootDir, relFile);
  let st;
  try {
    st = lstatSync(full);
  } catch {
    return false;
  }
  if (!st.isSymbolicLink()) return false;
  try {
    const targetReal = realpathSync(full);
    return !isWithinRoot(realRoot, targetReal);
  } catch {
    // Dangling or unreadable symlink cannot be safely verified inside root.
    return true;
  }
}

export function validateTaskPacket(packet) {
  const errors = [];
  if (!packet || typeof packet !== "object" || Array.isArray(packet)) {
    return { ok: false, errors: ["task packet must be a JSON object"] };
  }
  for (const field of REQUIRED_FIELDS) {
    if (!(field in packet)) errors.push(`missing required field '${field}'`);
  }
  for (const key of Object.keys(packet)) {
    if (!ALLOWED_FIELDS.has(key)) errors.push(`unexpected property '${key}'`);
  }
  if (!isNonEmptyString(packet.id) || !ID_RE.test(packet.id)) {
    errors.push("'id' must match ^[A-Za-z0-9][A-Za-z0-9._-]*$");
  }
  if (!isNonEmptyString(packet.objective)) {
    errors.push("'objective' must be a non-empty string");
  }
  if (!isNonEmptyString(packet.baseCommit) || !SHA_RE.test(packet.baseCommit)) {
    errors.push("'baseCommit' must be a 7-40 char lowercase hex git SHA");
  }
  if (!TASK_STATUSES.includes(packet.status)) {
    errors.push(`'status' must be one of [${TASK_STATUSES.join(", ")}]`);
  }
  validateStringArray(packet.dependencies, "dependencies", { minItems: 0 }, errors);
  validateStringArray(packet.allowedPaths, "allowedPaths", { minItems: 1 }, errors);
  if (Array.isArray(packet.allowedPaths)) {
    packet.allowedPaths.forEach((item, idx) => {
      if (isNonEmptyString(item) && hasUnsafeAllowedPath(item)) {
        errors.push(`'allowedPaths[${idx}]' must be a repo-relative path without '..' traversal or absolute prefix`);
      }
    });
  }
  validateStringArray(packet.forbiddenPaths, "forbiddenPaths", { minItems: 0 }, errors);
  if (!RISK_TIERS.includes(packet.riskTier)) {
    errors.push(`'riskTier' must be one of [${RISK_TIERS.join(", ")}]`);
  }
  validateStringArray(packet.acceptanceCriteria, "acceptanceCriteria", { minItems: 1 }, errors);
  validateStringArray(packet.verificationCommands, "verificationCommands", { minItems: 1 }, errors);
  return { ok: errors.length === 0, errors };
}

function globToRegExp(pattern, { caseInsensitive = false } = {}) {
  const norm = toPosix(pattern);
  const flags = caseInsensitive ? "i" : "";
  if (norm.endsWith("/")) {
    const base = norm.slice(0, -1).replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`^${base}(?:/.*)?$`, flags);
  }
  let re = "^";
  for (let i = 0; i < norm.length; i++) {
    const ch = norm[i];
    if (ch === "*" && norm[i + 1] === "*") {
      if (norm[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (ch === "*") {
      re += "[^/]*";
    } else if (ch === "?") {
      re += "[^/]";
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  re += "$";
  return new RegExp(re, flags);
}

export function matchPattern(relPath, pattern, { caseInsensitive = false } = {}) {
  const file = toPosix(relPath);
  const pat = toPosix(pattern);
  if (caseInsensitive) {
    const lf = file.toLowerCase();
    const lp = pat.toLowerCase();
    if (lf === lp) return true;
    if (lp.endsWith("/**")) {
      const base = lp.slice(0, -3);
      if (lf === base || lf.startsWith(`${base}/`)) return true;
    }
  } else {
    if (file === pat) return true;
    if (pat.endsWith("/**")) {
      const base = pat.slice(0, -3);
      if (file === base || file.startsWith(`${base}/`)) return true;
    }
  }
  return globToRegExp(pat, { caseInsensitive }).test(file);
}

function tierRank(tier) {
  return RISK_TIERS.indexOf(tier);
}

export function classifyRiskTier(changedFiles, { customRiskPaths = null } = {}) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) return "A";
  const customC = Array.isArray(customRiskPaths?.tierC) ? customRiskPaths.tierC : [];
  const customD = Array.isArray(customRiskPaths?.tierD) ? customRiskPaths.tierD : [];
  let tier = "B";
  for (const raw of changedFiles) {
    const file = toPosix(raw);
    if (isSensitiveTierDPath(file, customD)) {
      return "D";
    }
    if (
      TIER_C_PATTERNS.some((p) => matchPattern(file, p)) ||
      isCustomTierCPath(file, customC)
    ) {
      if (tierRank("C") > tierRank(tier)) tier = "C";
    }
  }
  return tier;
}

const GIT_MAX_BUFFER = 8 * 1024 * 1024;
const MAX_ERROR_LEN = 500;

function truncateError(msg, maxLen = MAX_ERROR_LEN) {
  const s = String(msg ?? "").trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen)}...[truncated]`;
}

function gitLines(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: GIT_MAX_BUFFER });
  if (r.error || r.status !== 0) {
    const rawMsg = r.error
      ? (r.error.message || "git command failed")
      : (r.stderr || (r.status === null ? "git command failed" : "git command exited non-zero"));
    return { ok: false, lines: [], error: truncateError(rawMsg) };
  }
  const lines = (r.stdout || "").split(/\r?\n/).map(toPosix).filter(Boolean);
  return { ok: true, lines, error: null };
}

export function getChangedFiles(root, baseCommit) {
  const verify = spawnSync("git", ["rev-parse", "--verify", `${baseCommit}^{commit}`], { cwd: root, encoding: "utf8" });
  if (verify.status !== 0) {
    return { ok: false, files: [], error: `baseCommit '${baseCommit}' is not a valid commit in ${root}` };
  }
  const diffRes = gitLines(["diff", "--name-only", baseCommit], root);
  if (!diffRes.ok) return { ok: false, files: [], error: `git diff failed: ${diffRes.error}` };
  const untrackedRes = gitLines(["ls-files", "--others", "--exclude-standard"], root);
  if (!untrackedRes.ok) return { ok: false, files: [], error: `git ls-files failed: ${untrackedRes.error}` };
  const unique = [...new Set([...diffRes.lines, ...untrackedRes.lines])].sort();
  return { ok: true, files: unique, error: null };
}

export function getIgnoredSensitiveFiles(root) {
  const ignoredRes = gitLines(
    ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "--no-empty-directory", "--", ...IGNORED_GIT_EXCLUDES],
    root,
  );
  if (!ignoredRes.ok) {
    return { ok: false, files: [], error: truncateError(`git ls-files --ignored failed: ${ignoredRes.error}`) };
  }
  const sensitive = ignoredRes.lines
    .filter((file) => !file.endsWith("/") && !isInIgnoredSkipDir(file) && isSensitiveTierDPath(file));
  return { ok: true, files: [...new Set(sensitive)].sort(), error: null };
}

export function getCurrentBranch(root) {
  const r = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: root, encoding: "utf8" });
  if (r.status !== 0) {
    return { ok: false, branch: null, isDetached: false, error: (r.stderr || r.stdout || "git rev-parse failed").trim() };
  }
  const branch = (r.stdout || "").trim();
  if (!branch || branch === "HEAD") {
    return { ok: true, branch: "HEAD", isDetached: true, error: null };
  }
  return { ok: true, branch, isDetached: false, error: null };
}

function normalizePatternList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v) => typeof v === "string" && v.trim().length > 0).map((v) => v.trim());
}

function loadGuardConfig(root) {
  const cfgPath = join(root, "ske.config.json");
  const fallback = {
    mode: null,
    tier: null,
    protectedBranchPolicy: "block",
    customRiskPaths: { tierC: [], tierD: [] },
    configErrors: [],
  };
  if (!existsSync(cfgPath)) return fallback;
  try {
    const parsed = JSON.parse(readFileSync(cfgPath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fallback;
    const rawPolicy = parsed.gates?.protectedBranchPolicy;
    const resolved = resolveTier(parsed);
    const riskCheck = validateCustomRiskPaths(root, parsed.customRiskPaths);
    const customRiskPaths = riskCheck.ok
      ? riskCheck.normalized
      : {
          tierC: normalizePatternList(parsed.customRiskPaths?.tierC),
          tierD: normalizePatternList(parsed.customRiskPaths?.tierD),
        };
    return {
      mode: typeof parsed.mode === "string" ? parsed.mode : null,
      tier: resolved.ok ? resolved.tier : null,
      protectedBranchPolicy: rawPolicy === "warn" ? "warn" : "block",
      customRiskPaths,
      configErrors: riskCheck.errors,
    };
  } catch {
    return fallback;
  }
}

export function evaluateGuard(
  root,
  {
    packetPath,
    baseCommit,
    approveTierC = false,
    approvalNote = null,
    allowProtectedBranch = false,
    protectedBranches = DEFAULT_PROTECTED_BRANCHES,
  } = {},
) {
  if (!packetPath) {
    return { ok: false, status: "BLOCKED", currentBranch: null, remediation: null, errors: ["missing --packet <path-to-packet.json>"], violations: [], changedFiles: [], secretFindings: [] };
  }
  const rawPacket = String(packetPath ?? "");
  if (!rawPacket.trim() || rawPacket.includes("\0")) {
    return { ok: false, status: "BLOCKED", currentBranch: null, remediation: null, errors: [`invalid task packet path '${packetPath}': must be a non-empty path without NUL characters.`], violations: [], changedFiles: [], secretFindings: [] };
  }
  const fullPacketPath = resolve(root, rawPacket);
  if (!isAbsolute(rawPacket)) {
    const packetSafety = assertSafeFileInRoot(root, rawPacket, {
      allowAbsoluteInside: false,
      mustExist: true,
      rejectSymlink: true,
    });
    if (!packetSafety.ok) {
      const errMsg = packetSafety.reason === "missing"
        ? `task packet not found: ${packetPath}`
        : `invalid task packet path '${packetPath}': ${packetSafety.error}`;
      return { ok: false, status: "BLOCKED", currentBranch: null, remediation: null, errors: [errMsg], violations: [], changedFiles: [], secretFindings: [] };
    }
  } else {
    if (!existsSync(fullPacketPath)) {
      return { ok: false, status: "BLOCKED", currentBranch: null, remediation: null, errors: [`task packet not found: ${packetPath}`], violations: [], changedFiles: [], secretFindings: [] };
    }
    try {
      if (lstatSync(fullPacketPath).isSymbolicLink()) {
        return { ok: false, status: "BLOCKED", currentBranch: null, remediation: null, errors: [`invalid task packet path '${packetPath}': symlink is not allowed.`], violations: [], changedFiles: [], secretFindings: [] };
      }
      if (!statSync(fullPacketPath).isFile()) {
        return { ok: false, status: "BLOCKED", currentBranch: null, remediation: null, errors: [`invalid task packet path '${packetPath}': must be a regular file.`], violations: [], changedFiles: [], secretFindings: [] };
      }
    } catch {
      return { ok: false, status: "BLOCKED", currentBranch: null, remediation: null, errors: [`cannot inspect task packet path '${packetPath}'.`], violations: [], changedFiles: [], secretFindings: [] };
    }
  }
  let packet;
  try {
    packet = JSON.parse(readFileSync(fullPacketPath, "utf8"));
  } catch (e) {
    return { ok: false, status: "BLOCKED", currentBranch: null, remediation: null, errors: [`invalid JSON in ${packetPath}: ${e.message}`], violations: [], changedFiles: [], secretFindings: [] };
  }
  const schemaCheck = validateTaskPacket(packet);
  if (!schemaCheck.ok) {
    return {
      ok: false,
      status: "BLOCKED",
      packetId: packet?.id ?? null,
      currentBranch: null,
      remediation: null,
      errors: schemaCheck.errors,
      violations: [],
      changedFiles: [],
      secretFindings: [],
    };
  }

  const branchInfo = getCurrentBranch(root);
  const currentBranch = branchInfo.ok ? branchInfo.branch : null;

  const effectiveBase = baseCommit || packet.baseCommit;
  const diff = getChangedFiles(root, effectiveBase);
  if (!diff.ok) {
    return {
      ok: false,
      status: "BLOCKED",
      packetId: packet.id,
      baseCommit: effectiveBase,
      currentBranch,
      remediation: null,
      errors: [diff.error],
      violations: [],
      changedFiles: [],
      secretFindings: [],
    };
  }

  // Do not merge gitignored unstaged/untracked files (e.g. a developer's local .env).
  // Tracked/modified, staged (including `git add -f .env`), and untracked non-ignored
  // sensitive files are all returned by getChangedFiles() and remain hard-blocked as Tier D.
  const checkedFiles = diff.files;

  const guardCfg = loadGuardConfig(root);
  const customRiskPaths = guardCfg.customRiskPaths;
  const effectiveProtectedBranchPolicy =
    guardCfg.protectedBranchPolicy === "warn" &&
    guardCfg.tier === "lite" &&
    guardCfg.mode === "local"
      ? "warn"
      : "block";

  const warnings = [];
  const violations = [];
  let remediation = null;
  const isProtectedBranch =
    branchInfo.ok &&
    !branchInfo.isDetached &&
    Array.isArray(protectedBranches) &&
    protectedBranches.includes(currentBranch);
  const protectedBranchHit = isProtectedBranch && !allowProtectedBranch && checkedFiles.length > 0;
  const protectedBranchBlocked = protectedBranchHit && effectiveProtectedBranchPolicy !== "warn";
  if (protectedBranchBlocked) {
    remediation = `Create a feature branch before editing (e.g. git checkout -b feat/<name>) and open a pull request instead of mutating protected branch '${currentBranch}'.`;
    violations.push({ file: currentBranch, reason: "protected_branch_mutation" });
  } else if (protectedBranchHit) {
    warnings.push(
      `Direct mutation on protected branch '${currentBranch}' allowed with warning (tier=lite, mode=local, protectedBranchPolicy=warn). Tier D, secrets, and allowedPaths remain strictly enforced.`,
    );
  }

  const resolvedRoot = resolve(root);
  let realRoot = resolvedRoot;
  try {
    realRoot = realpathSync(resolvedRoot);
  } catch {
    // Keep resolvedRoot if root cannot be resolved.
  }

  let customTierDHit = false;
  for (const file of checkedFiles) {
    if (isSymlinkEscapingRoot(resolvedRoot, realRoot, file)) {
      violations.push({ file, reason: "symlink_escape" });
      continue;
    }
    const hitsCoreTierD =
      !isAllowedEnvTemplate(file) &&
      (DEFAULT_FORBIDDEN_PATHS.some((p) => matchPattern(file, p, { caseInsensitive: true })) || isSensitiveTierDPath(file));
    if (hitsCoreTierD) {
      violations.push({ file, reason: "default_sensitive_path" });
      continue;
    }
    if (customRiskPaths.tierD.some((p) => matchPattern(file, p, { caseInsensitive: isCaseInsensitivePlatform() }))) {
      customTierDHit = true;
      violations.push({ file, reason: "custom_tier_d_path" });
      continue;
    }
    const hitsForbidden = packet.forbiddenPaths.some((p) => matchPattern(file, p));
    if (hitsForbidden) {
      violations.push({ file, reason: "forbidden_path" });
      continue;
    }
    const isAllowed = packet.allowedPaths.some((p) => matchPattern(file, p));
    if (!isAllowed) {
      violations.push({ file, reason: "outside_allowed_paths" });
    }
  }

  const secretScan = scanFilesForSecrets(root, checkedFiles);
  for (const finding of secretScan.findings) {
    violations.push({
      file: finding.file,
      reason: "secret_detected",
      line: finding.line,
      rule: finding.rule,
      preview: finding.preview,
    });
  }

  const hasOutsideAllowed = violations.some((v) => v.reason === "outside_allowed_paths");
  const baseRiskTier = classifyRiskTier(checkedFiles, { customRiskPaths });
  const escalatedBaseTier = hasOutsideAllowed && tierRank("C") > tierRank(baseRiskTier) ? "C" : baseRiskTier;
  const effectiveRiskTier = secretScan.findings.length > 0 ? "D" : escalatedBaseTier;
  const tierEscalated = tierRank(effectiveRiskTier) > tierRank(packet.riskTier);
  const approvalRequired = tierRank(effectiveRiskTier) >= tierRank("C");
  const errors = [];
  if (protectedBranchBlocked) {
    errors.push(`Direct mutation on protected branch '${currentBranch}' is BLOCKED (protected_branch_mutation). ${remediation}`);
  }
  const tierDBlocked = effectiveRiskTier === "D";
  const tierCBlocked = effectiveRiskTier === "C" && !approveTierC;
  if (tierDBlocked) {
    if (secretScan.findings.length > 0) {
      errors.push("Tier D change is unconditionally BLOCKED (hardcoded secret detected) and cannot be bypassed with --approve-tier-c");
    } else if (customTierDHit) {
      errors.push("Tier D change is unconditionally BLOCKED (customRiskPaths.tierD) and cannot be bypassed with --approve-tier-c");
    } else {
      errors.push("Tier D change is unconditionally BLOCKED (sensitive/secret path) and cannot be bypassed with --approve-tier-c");
    }
  } else if (tierCBlocked) {
    errors.push("Tier C change requires explicit approval; re-run with --approve-tier-c");
  }
  const ok = violations.length === 0 && !tierDBlocked && !tierCBlocked;

  const normalizedApprovalNote =
    typeof approvalNote === "string" && approvalNote.trim().length > 0
      ? approvalNote.trim()
      : null;

  return {
    ok,
    status: ok ? "PASS" : "BLOCKED",
    packetId: packet.id,
    baseCommit: effectiveBase,
    currentBranch,
    remediation,
    declaredRiskTier: packet.riskTier,
    effectiveRiskTier,
    tierEscalated,
    approvalRequired,
    tierCApproved: approveTierC === true,
    ...(normalizedApprovalNote ? { approvalNote: normalizedApprovalNote } : {}),
    allowProtectedBranch: allowProtectedBranch === true,
    protectedBranchPolicy: effectiveProtectedBranchPolicy,
    changedFiles: checkedFiles,
    secretFindings: secretScan.findings,
    warnings,
    violations,
    errors,
  };
}

export function formatGuardReport(result) {
  const lines = [];
  const branch = result.currentBranch ? ` branch=${result.currentBranch}` : "";
  lines.push(`guard: ${result.status} packet=${result.packetId ?? "unknown"} base=${result.baseCommit ?? "none"}${branch}`);
  if (result.declaredRiskTier || result.effectiveRiskTier) {
    const esc = result.tierEscalated ? " (escalated)" : "";
    const approved = result.tierCApproved ? " approved=true" : "";
    lines.push(`guard: riskTier declared=${result.declaredRiskTier ?? "n/a"} effective=${result.effectiveRiskTier ?? "n/a"}${esc} approvalRequired=${result.approvalRequired === true}${approved}`);
  }
  lines.push(`guard: changedFiles=${result.changedFiles?.length ?? 0} violations=${result.violations?.length ?? 0}`);
  if (result.tierCApproved) {
    lines.push("  REMINDER: --approve-tier-c must only be used after explicit human approval in this session (never self-approved by an agent).");
    if (result.approvalNote) {
      lines.push(`  NOTE: approvalNote=${result.approvalNote}`);
    }
  }
  for (const w of result.warnings ?? []) {
    lines.push(`  WARNING: ${w}`);
  }
  for (const v of result.violations ?? []) {
    if (v.reason === "secret_detected") {
      lines.push(`  VIOLATION [${v.reason}]: ${v.file}:${v.line} (${v.rule}, ${v.preview})`);
    } else {
      lines.push(`  VIOLATION [${v.reason}]: ${v.file}`);
    }
  }
  for (const e of result.errors ?? []) {
    lines.push(`  ERROR: ${e}`);
  }
  if (result.remediation) {
    lines.push(`  REMEDIATION: ${result.remediation}`);
  }
  return lines.join("\n");
}
