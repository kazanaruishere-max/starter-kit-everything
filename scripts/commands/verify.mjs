// Core CLI command handler for `ske verify` (Node >=18, ESM, zero deps).
// Single deterministic verification gate:
//   1) Secret Scan (fail-closed)
//   2) Scope & Risk Guard (activeTask allowedPaths, locked Tier D, customRiskPaths)
//   3) Project commands & customGates from ske.config.json (fail-closed on strict if none)
// Writes atomic evidence cache to .ske/last-verify.json (gitignored).

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { CLI_JSON_SCHEMA_VERSION, emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { BASE_SKIP_DIRS, isWithinRoot, toPosix, walkFiles } from "../fs-safe.mjs";
import {
  classifyRiskTier,
  DEFAULT_FORBIDDEN_PATHS,
  getChangedFiles,
  isCaseInsensitivePlatform,
  isSensitiveTierDPath,
  matchPattern,
} from "../governance.mjs";
import { computeTreeFingerprint, getActiveHandoffTask, getGitHeadInfo, writeLastVerify } from "../handoff-engine.mjs";
import { scanFilesForSecrets } from "../security.mjs";
import { resolveTier, validateCustomRiskPaths } from "../tier-config.mjs";
import { extractRootArg } from "./cli-args.mjs";
import { listGitAwareFiles } from "./secret-scan.mjs";

const COMMAND_KEYS = ["test", "lint", "typecheck", "build"];
const OUTPUT_SNIPPET_MAX_CHARS = 2000;
const OUTPUT_SNIPPET_MAX_LINES = 40;
const HEAD_TRUNCATED_MARKER = "...[truncated head]...\n";
export const NOT_VERIFIED_BY_SKE = Object.freeze([
  "Product requirements & business logic correctness",
  "Architectural intent beyond configured checks",
]);

function readSkeConfig(root) {
  const cfgPath = join(root, "ske.config.json");
  if (!existsSync(cfgPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(cfgPath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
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
    return true;
  }
}

function isHandoffMetadataPath(relPath) {
  const norm = toPosix(relPath);
  return norm.startsWith(".handoff/");
}

function snippet(text) {
  const s = String(text ?? "").trim();
  if (!s) return "";
  const lines = s.split(/\r?\n/);
  let truncated = false;
  let tail = s;
  if (lines.length > OUTPUT_SNIPPET_MAX_LINES) {
    tail = lines.slice(-OUTPUT_SNIPPET_MAX_LINES).join("\n");
    truncated = true;
  }
  if (tail.length > OUTPUT_SNIPPET_MAX_CHARS) {
    tail = tail.slice(-OUTPUT_SNIPPET_MAX_CHARS);
    truncated = true;
  }
  return truncated ? `${HEAD_TRUNCATED_MARKER}${tail}` : tail;
}

function runShellCommand(root, command, label) {
  const r = spawnSync(command, {
    cwd: root,
    shell: true,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const ok = !r.error && r.status === 0;
  return {
    label,
    command,
    ok,
    exitCode: typeof r.status === "number" ? r.status : 1,
    status: ok ? "PASS" : "FAIL",
    ...(r.error ? { error: r.error.message } : {}),
    ...(!ok && r.stderr ? { stderrSnippet: snippet(r.stderr) } : {}),
    ...(!ok && !r.stderr && r.stdout ? { stdoutSnippet: snippet(r.stdout) } : {}),
  };
}

function runSecretStage(root) {
  const gitFiles = listGitAwareFiles(root, BASE_SKIP_DIRS);
  const files = gitFiles !== null
    ? gitFiles
    : walkFiles(root, { skipDirs: BASE_SKIP_DIRS }).map((f) => toPosix(relative(root, f)));
  const scan = scanFilesForSecrets(root, files, { classifyGit: true, engine: "node-regex-fallback" });
  return {
    ok: scan.ok,
    engine: scan.engine,
    scannedFiles: scan.scannedFiles,
    skippedFiles: scan.skippedFiles,
    findings: scan.findings,
  };
}

function runGuardStage(root, cfg, secretFindings) {
  const activeTask = getActiveHandoffTask(root);
  const riskCheck = validateCustomRiskPaths(root, cfg?.customRiskPaths);
  const customRiskPaths = riskCheck.ok
    ? riskCheck.normalized
    : {
        tierC: Array.isArray(cfg?.customRiskPaths?.tierC) ? cfg.customRiskPaths.tierC.filter((s) => typeof s === "string" && s.trim()) : [],
        tierD: Array.isArray(cfg?.customRiskPaths?.tierD) ? cfg.customRiskPaths.tierD.filter((s) => typeof s === "string" && s.trim()) : [],
      };

  const headCheck = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8" });
  const hasHead = headCheck.status === 0;
  let changedFiles = [];
  const errors = [...riskCheck.errors];

  if (hasHead) {
    const diff = getChangedFiles(root, "HEAD");
    if (!diff.ok) {
      errors.push(diff.error);
    } else {
      changedFiles = diff.files;
    }
    // Gitignored unstaged/untracked files (e.g. local .env) are intentionally excluded;
    // tracked/modified, staged (`git add -f`), and untracked non-ignored sensitive files
    // are all returned by getChangedFiles() and remain hard-blocked as Tier D.
  }

  let realRoot = root;
  try {
    realRoot = realpathSync(root);
  } catch {
    // Keep resolved root.
  }

  const violations = [];
  const allowedPaths = Array.isArray(activeTask?.allowedPaths) ? activeTask.allowedPaths : [];
  for (const file of changedFiles) {
    if (isSymlinkEscapingRoot(root, realRoot, file)) {
      violations.push({ file, reason: "symlink_escape" });
      continue;
    }
    const isCoreTierD =
      DEFAULT_FORBIDDEN_PATHS.some((p) => matchPattern(file, p, { caseInsensitive: true })) || isSensitiveTierDPath(file);
    if (isCoreTierD) {
      violations.push({ file, reason: "default_sensitive_path" });
      continue;
    }
    if (customRiskPaths.tierD.some((p) => matchPattern(file, p, { caseInsensitive: isCaseInsensitivePlatform() }))) {
      violations.push({ file, reason: "custom_tier_d_path" });
      continue;
    }
    if (activeTask && allowedPaths.length > 0 && !isHandoffMetadataPath(file)) {
      const allowed = allowedPaths.some((p) => matchPattern(file, p));
      if (!allowed) {
        violations.push({ file, reason: "outside_allowed_paths" });
      }
    }
  }

  const hasOutsideAllowed = violations.some((v) => v.reason === "outside_allowed_paths");
  const baseRiskTier = classifyRiskTier(changedFiles, { customRiskPaths });
  const escalatedBaseTier =
    hasOutsideAllowed && (baseRiskTier === "A" || baseRiskTier === "B") ? "C" : baseRiskTier;
  const effectiveRiskTier = secretFindings.length > 0 ? "D" : escalatedBaseTier;
  if (effectiveRiskTier === "D" && violations.every((v) => v.reason !== "default_sensitive_path" && v.reason !== "custom_tier_d_path")) {
    errors.push("Tier D risk detected (secret finding).");
  }

  const ok = errors.length === 0 && violations.length === 0 && effectiveRiskTier !== "D";
  return {
    ok,
    activeTaskId: activeTask?.id ?? null,
    allowedPaths,
    changedFiles,
    riskTier: effectiveRiskTier,
    violations,
    errors,
  };
}

function runCommandsStage(root, cfg, tier, { skip = false } = {}) {
  const cmds = cfg?.commands && typeof cfg.commands === "object" ? cfg.commands : {};
  const toRun = [];
  if (typeof cmds.verify === "string" && cmds.verify.trim()) {
    toRun.push({ label: "verify", command: cmds.verify.trim() });
  } else {
    for (const key of COMMAND_KEYS) {
      if (typeof cmds[key] === "string" && cmds[key].trim()) {
        toRun.push({ label: key, command: cmds[key].trim() });
      }
    }
  }

  if (toRun.length === 0) {
    if (tier === "strict") {
      return {
        ok: false,
        status: "FAIL",
        results: [],
        error: "Tier 'strict' requires at least one verification command in ske.config.json (commands.verify or test/lint/typecheck/build).",
      };
    }
    return {
      ok: true,
      status: "skipped",
      results: [],
      note: "No verification commands configured in ske.config.json.",
    };
  }

  if (skip) {
    return {
      ok: true,
      status: "skipped",
      results: toRun.map((c) => ({ ...c, ok: true, status: "skipped", exitCode: 0 })),
    };
  }

  const results = [];
  let allOk = true;
  for (const item of toRun) {
    const res = runShellCommand(root, item.command, item.label);
    results.push(res);
    if (!res.ok) allOk = false;
  }
  return {
    ok: allOk,
    status: allOk ? "PASS" : "FAIL",
    results,
  };
}

function runCustomGatesStage(root, cfg, { skip = false } = {}) {
  const gates = Array.isArray(cfg?.customGates)
    ? cfg.customGates.filter((g) => typeof g === "string" && g.trim()).map((g) => g.trim())
    : [];
  if (gates.length === 0) {
    return { ok: true, status: "skipped", results: [] };
  }
  if (skip) {
    return {
      ok: true,
      status: "skipped",
      results: gates.map((g, i) => ({ label: `customGate:${i + 1}`, command: g, ok: true, status: "skipped", exitCode: 0 })),
    };
  }
  const results = [];
  let allOk = true;
  for (let i = 0; i < gates.length; i += 1) {
    const res = runShellCommand(root, gates[i], `customGate:${i + 1}`);
    results.push(res);
    if (!res.ok) allOk = false;
  }
  return {
    ok: allOk,
    status: allOk ? "PASS" : "FAIL",
    results,
  };
}

export function evaluateVerify(root, { runCommands = true } = {}) {
  const resolvedRoot = resolve(root);
  const cfg = readSkeConfig(resolvedRoot);
  const resolvedTier = cfg ? resolveTier(cfg) : { ok: true, tier: "standard" };
  const tier = resolvedTier.ok ? resolvedTier.tier : "standard";
  const { branch, head } = getGitHeadInfo(resolvedRoot);

  const secretScan = runSecretStage(resolvedRoot);
  const guard = runGuardStage(resolvedRoot, cfg, secretScan.findings);
  const commands = runCommandsStage(resolvedRoot, cfg, tier, { skip: !runCommands });
  const customGates = runCustomGatesStage(resolvedRoot, cfg, { skip: !runCommands });

  const ok = secretScan.ok && guard.ok && commands.ok && customGates.ok;
  const verifiedAt = new Date().toISOString();
  const fp = computeTreeFingerprint(resolvedRoot);
  const deterministicChecks = {
    secretScan: { ok: secretScan.ok, findingsCount: secretScan.findings.length },
    guard: { ok: guard.ok, riskTier: guard.riskTier, violationsCount: guard.violations.length },
    commands: { ok: commands.ok, status: commands.status, count: commands.results.length },
    customGates: { ok: customGates.ok, status: customGates.status, count: customGates.results.length },
  };
  const result = {
    ok,
    schemaVersion: CLI_JSON_SCHEMA_VERSION,
    root: resolvedRoot,
    tier,
    branch,
    head,
    headSha: fp.headSha,
    treeFingerprint: fp.fingerprint,
    verifiedAt,
    timestamp: verifiedAt,
    deterministicChecks,
    notVerifiedBySke: [...NOT_VERIFIED_BY_SKE],
    secretScan,
    guard,
    commands,
    customGates,
  };

  writeLastVerify(resolvedRoot, result);
  return result;
}

export function formatVerifyReport(res) {
  const commandSummary = res.commands.results.length > 0
    ? res.commands.results.map((r) => r.command).join(", ")
    : String(res.commands.results.length);
  const customGateSummary = res.customGates.results.length > 0
    ? res.customGates.results.map((r) => r.command).join(", ")
    : String(res.customGates.results.length);
  const engineLabel = res.secretScan.engine === "gitleaks"
    ? " (gitleaks)"
    : " (regex fallback; install gitleaks for full scan)";
  const lines = [
    `verify: ${res.ok ? "PASS" : "FAIL"} tier=${res.tier} branch=${res.branch} head=${res.head}`,
    `  treeFingerprint: ${res.treeFingerprint ? res.treeFingerprint.slice(0, 12) : "none"}`,
    `  deterministicChecks:`,
    `    secretScan: ${res.secretScan.ok ? "PASS" : "FAIL"} findings=${res.secretScan.findings.length} scanned=${res.secretScan.scannedFiles}${engineLabel}`,
    `    guard: ${res.guard.ok ? "PASS" : "FAIL"} riskTier=${res.guard.riskTier} violations=${res.guard.violations.length}${res.guard.activeTaskId ? ` task=${res.guard.activeTaskId}` : ""}`,
    `    commands: ${res.commands.status} (${commandSummary})`,
    `    customGates: ${res.customGates.status} (${customGateSummary})`,
  ];
  for (const f of res.secretScan.findings) {
    lines.push(`    SECRET [${f.rule}] ${f.file}:${f.line} (${f.preview})`);
  }
  const hasOutsideAllowed = res.guard.violations.some((v) => v.reason === "outside_allowed_paths");
  for (const v of res.guard.violations) {
    lines.push(`    VIOLATION [${v.reason}]: ${v.file}`);
  }
  if (hasOutsideAllowed) {
    const activeAllowed = Array.isArray(res.guard.allowedPaths) && res.guard.allowedPaths.length > 0
      ? res.guard.allowedPaths.join(", ")
      : "(none)";
    const taskPath = res.guard.activeTaskId ? `.handoff/tasks/${res.guard.activeTaskId}.json` : ".handoff/tasks/<ID>.json";
    lines.push(`    allowedPaths: ${activeAllowed}`);
    lines.push(`    FIX: Revert unrelated file(s), commit setup changes first, or add the path to allowedPaths in ${taskPath}.`);
  }
  if (res.guard.riskTier === "C" && hasOutsideAllowed) {
    lines.push("    RISK NOTE: riskTier=C (change touches files outside allowedPaths or elevated paths).");
  } else if (res.guard.riskTier === "D") {
    lines.push("    RISK NOTE: riskTier=D (sensitive/secret path or secret finding — hard-blocked).");
  }
  if (res.commands.error) lines.push(`    COMMANDS ERROR: ${res.commands.error}`);
  if (Array.isArray(res.notVerifiedBySke) && res.notVerifiedBySke.length > 0) {
    lines.push("  notVerifiedBySke (human review still required):");
    for (const item of res.notVerifiedBySke) {
      lines.push(`    - ${item}`);
    }
  }
  return lines.join("\n");
}

export function runVerifyCli(args, defaultRoot) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error, { flag: "--root" });
    else console.error(`verify ERROR: ${rootRes.error}`);
    return 2;
  }
  const result = evaluateVerify(rootRes.root);
  if (asJson) emitJsonResult(result);
  else console.log(formatVerifyReport(result));
  return result.ok ? 0 : 1;
}
