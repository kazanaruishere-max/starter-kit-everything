// Draft-only, evidence-based release note generator (Node >=18, ESM, zero runtime deps).
// Never executes `git tag`, `git commit`, `git push`, or `npm publish`.
// Read-only by default (prints to stdout); `--write` or `--out` writes atomically inside root.

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileAtomic } from "./init.mjs";
import { auditProject } from "./intel/audit.mjs";
import { evaluatePreflight } from "./preflight.mjs";
import { scanFilesForSecrets } from "./security.mjs";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const SKE_CLI_PATH = join(MODULE_DIR, "ske.mjs");

export const SEMVER_TAG_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".venv",
  "__pycache__",
  ".pytest_cache",
  ".ruff_cache",
  ".worktrees",
  "dist",
  "build",
]);

const ANSI_OSC_RE = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
const ANSI_CSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const CTRL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function validateReleaseTag(tag) {
  const raw = String(tag ?? "");
  if (!raw) {
    return {
      ok: false,
      error: "missing required flag --tag <vX.Y.Z>.",
    };
  }
  if (raw.startsWith("-")) {
    return {
      ok: false,
      error: `invalid --tag '${raw}': tag must not start with '-'.`,
    };
  }
  if (raw.includes("..")) {
    return {
      ok: false,
      error: `invalid --tag '${raw}': tag must not contain '..'.`,
    };
  }
  if (!SEMVER_TAG_RE.test(raw)) {
    return {
      ok: false,
      error: `invalid --tag '${raw}': expected strict semver (e.g. v0.1.0-beta.1 or 1.2.3).`,
    };
  }
  return { ok: true, value: raw };
}

export function validateSinceRef(since) {
  if (since == null || since === "") return { ok: true, value: null };
  const raw = String(since);
  if (raw.startsWith("-")) {
    return {
      ok: false,
      error: `invalid --since '${raw}': ref must not start with '-' (option injection rejected).`,
    };
  }
  if (raw.includes("\0") || /[\r\n]/.test(raw)) {
    return {
      ok: false,
      error: "invalid --since: ref must not contain control or newline characters.",
    };
  }
  return { ok: true, value: raw };
}

export function sanitizeMarkdownText(input, maxLen = 200) {
  let s = String(input ?? "");
  s = s.replace(ANSI_OSC_RE, "");
  s = s.replace(ANSI_CSI_RE, "");
  s = s.replace(CTRL_RE, "");
  s = s.replace(/[\r\n\t]+/g, " ");
  s = s.replace(/`+/g, "'");
  s = s.replace(/<!--/g, "< !--").replace(/-->/g, "-- >");
  s = s.replace(/\|/g, "\\|");
  s = s.replace(/\s+/g, " ").trim();
  if (s.length > maxLen) s = `${s.slice(0, maxLen - 3)}...`;
  return s;
}

function toPosix(p) {
  return String(p).split(sep).join("/").replace(/\\/g, "/");
}

function isInsideRoot(baseDir, candidate) {
  const rel = relative(baseDir, candidate);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function nearestExistingDir(targetPath) {
  let cur = targetPath;
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return cur;
}

function checkOutputPathSafety(resolvedRoot, relOut) {
  const raw = String(relOut ?? "").trim();
  if (!raw || raw.includes("\0")) {
    return { ok: false, error: "output path must be a non-empty relative path without NUL characters." };
  }
  if (isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith("//")) {
    return { ok: false, error: `refusing to write absolute path '${raw}'; pass a path relative to root.` };
  }
  const normalized = toPosix(raw);
  if (normalized.split("/").includes("..")) {
    return { ok: false, error: `refusing to write traversal path '${raw}' outside repository root.` };
  }
  const dest = resolve(resolvedRoot, raw);
  if (!isInsideRoot(resolvedRoot, dest)) {
    return { ok: false, error: `output path '${raw}' escapes repository root.` };
  }
  const realRoot = realpathSync(resolvedRoot);
  const existingAncestor = nearestExistingDir(dest);
  if (existsSync(existingAncestor)) {
    const realAncestor = realpathSync(existingAncestor);
    if (realAncestor !== realRoot && !isInsideRoot(realRoot, realAncestor)) {
      return { ok: false, error: `output path '${raw}' resolves via symlink outside repository root.` };
    }
  }
  if (existsSync(dest)) {
    try {
      if (lstatSync(dest).isSymbolicLink()) {
        return { ok: false, error: `refusing to write through symlink '${raw}'.` };
      }
      if (lstatSync(dest).isDirectory()) {
        return { ok: false, error: `output path '${raw}' is a directory.` };
      }
    } catch {
      return { ok: false, error: `cannot inspect output path '${raw}'.` };
    }
  }
  return { ok: true, dest, rel: toPosix(relative(resolvedRoot, dest)) };
}

function runGitSafe(args, cwd) {
  try {
    const stdout = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    });
    return { ok: true, stdout: stdout.trim(), error: null };
  } catch (err) {
    return {
      ok: false,
      stdout: "",
      error: (err?.stderr ? String(err.stderr) : err?.message || "git command failed").trim(),
    };
  }
}

function collectGitInfo(root, sinceRef) {
  const inside = runGitSafe(["rev-parse", "--is-inside-work-tree"], root);
  if (!inside.ok || inside.stdout !== "true") {
    return {
      isRepo: false,
      branch: null,
      head: null,
      previousTag: null,
      sinceRef: null,
      commitCount: 0,
      commits: [],
      note: "Not a git repository (or git unavailable).",
    };
  }

  const branchRes = runGitSafe(["rev-parse", "--abbrev-ref", "HEAD"], root);
  const headRes = runGitSafe(["rev-parse", "--short=7", "HEAD"], root);
  if (!headRes.ok || !headRes.stdout) {
    return {
      isRepo: true,
      branch: branchRes.ok ? branchRes.stdout : null,
      head: null,
      previousTag: null,
      sinceRef: null,
      commitCount: 0,
      commits: [],
      note: "Git repository has no commits yet.",
    };
  }

  let effectiveSince = sinceRef || null;
  let previousTag = null;
  const tagRes = runGitSafe(["describe", "--tags", "--abbrev=0", "HEAD"], root);
  if (tagRes.ok && tagRes.stdout) {
    previousTag = tagRes.stdout;
    if (!effectiveSince) effectiveSince = previousTag;
  }

  if (effectiveSince) {
    const verify = runGitSafe(["rev-parse", "--verify", "--end-of-options", `${effectiveSince}^{commit}`], root);
    if (!verify.ok) {
      return {
        isRepo: true,
        branch: branchRes.ok ? branchRes.stdout : null,
        head: headRes.stdout,
        previousTag,
        sinceRef: effectiveSince,
        commitCount: 0,
        commits: [],
        note: `Ref '${sanitizeMarkdownText(effectiveSince, 80)}' could not be resolved; commit range omitted.`,
      };
    }
  }

  const rangeArgs = effectiveSince
    ? ["log", "--no-color", "--max-count=100", "--pretty=format:%h%x09%s", `${effectiveSince}..HEAD`, "--"]
    : ["log", "--no-color", "--max-count=100", "--pretty=format:%h%x09%s", "HEAD", "--"];
  const logRes = runGitSafe(rangeArgs, root);
  const commits = [];
  if (logRes.ok && logRes.stdout) {
    for (const line of logRes.stdout.split(/\r?\n/)) {
      if (!line) continue;
      const tabIdx = line.indexOf("\t");
      const sha = tabIdx === -1 ? line : line.slice(0, tabIdx);
      const rawSubject = tabIdx === -1 ? "" : line.slice(tabIdx + 1);
      commits.push({
        sha: sanitizeMarkdownText(sha, 16),
        subject: sanitizeMarkdownText(rawSubject, 160),
      });
    }
  }

  return {
    isRepo: true,
    branch: branchRes.ok ? sanitizeMarkdownText(branchRes.stdout, 80) : null,
    head: sanitizeMarkdownText(headRes.stdout, 16),
    previousTag: previousTag ? sanitizeMarkdownText(previousTag, 80) : null,
    sinceRef: effectiveSince ? sanitizeMarkdownText(effectiveSince, 80) : null,
    commitCount: commits.length,
    commits,
    note: null,
  };
}

function walkRepoFiles(root, dir = root, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) walkRepoFiles(root, full, out);
    else if (e.isFile()) out.push(toPosix(relative(root, full)));
  }
  return out;
}

function collectSecretScanEvidence(root) {
  let gitleaksAvailable = false;
  try {
    execFileSync("gitleaks", ["version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    gitleaksAvailable = true;
  } catch {
    gitleaksAvailable = false;
  }

  if (gitleaksAvailable) {
    try {
      execFileSync("gitleaks", ["dir", "--no-banner", "--redact", "."], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return {
        engine: "gitleaks",
        status: "PASS",
        findingsCount: 0,
        note: "Scanned with gitleaks (--redact).",
      };
    } catch (err) {
      const code = err?.status;
      if (code === 1) {
        return {
          engine: "gitleaks",
          status: "FAILED",
          findingsCount: null,
          note: "gitleaks reported secret finding(s); run 'ske secret-scan' locally for redacted locations.",
        };
      }
      return {
        engine: "gitleaks",
        status: "UNVERIFIED",
        findingsCount: null,
        note: "gitleaks execution returned unexpected error; run 'ske secret-scan' manually.",
      };
    }
  }

  const files = walkRepoFiles(root);
  const res = scanFilesForSecrets(root, files);
  return {
    engine: "Node regex fallback",
    status: res.ok ? "PASS" : "FAILED",
    findingsCount: res.findings.length,
    scannedFiles: res.scannedFiles,
    skippedFiles: res.skippedFiles,
    note: "gitleaks not installed; Node regex fallback used (narrower rule coverage).",
  };
}

function collectPreflightEvidence(root) {
  const discoveryPath = join(root, ".handoff", "DISCOVERY.md");
  if (!existsSync(discoveryPath)) {
    return {
      status: "UNVERIFIED",
      blockingCount: 0,
      note: ".handoff/DISCOVERY.md not present.",
    };
  }
  const res = evaluatePreflight(root);
  return {
    status: res.status,
    blockingCount: res.summary.blocking,
    openMediumCount: res.summary.openMedium,
    note: res.warnings?.[0] ? sanitizeMarkdownText(res.warnings[0], 180) : null,
  };
}

function collectAuditEvidence(root) {
  try {
    const res = auditProject(root);
    return {
      status: res.hasHighSeverity ? "WARN_HIGH" : "PASS",
      filesIndexed: res.summary.filesIndexed,
      orphanCandidates: res.summary.orphanCandidates,
      trapFindings: res.summary.trapFindings,
      high: res.summary.high,
      medium: res.summary.medium,
      info: res.summary.info,
      note: "Read-only audit (candidates/findings only; no files written).",
    };
  } catch (err) {
    return {
      status: "UNVERIFIED",
      filesIndexed: 0,
      orphanCandidates: 0,
      trapFindings: 0,
      high: 0,
      medium: 0,
      info: 0,
      note: sanitizeMarkdownText(err?.message || "audit failed", 140),
    };
  }
}

function collectCheckEvidence(root) {
  try {
    const out = execFileSync(process.execPath, [SKE_CLI_PATH, "check", root], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const modeMatch = out.match(/check:\s*mode=(template|project)/);
    return {
      status: "PASS",
      mode: modeMatch ? modeMatch[1] : "unknown",
    };
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout) : "";
    const modeMatch = stdout.match(/check:\s*mode=(template|project)/);
    return {
      status: "FAILED",
      mode: modeMatch ? modeMatch[1] : "unknown",
    };
  }
}

export function renderReleasePrepMarkdown(data) {
  const lines = [
    `# Release Draft: ${data.tag}`,
    "",
    "> **WARNING:** Draft only — no git tag, commit, or push was executed. Human review required before tagging.",
    "",
    `- Generated: ${data.generatedAt}`,
    `- Git Branch: ${data.git.branch ?? "n/a"}`,
    `- HEAD Commit: ${data.git.head ?? "n/a"}`,
    `- Previous Tag: ${data.git.previousTag ?? "(none)"}`,
    `- Commit Range Base: ${data.git.sinceRef ?? "(initial commit)"}`,
    "",
    "## Automated Evidence Summary (Read-Only)",
    "",
    "| Check | Status | Details |",
    "| :--- | :--- | :--- |",
    `| \`ske check\` | ${data.evidence.check.status} | mode=${data.evidence.check.mode} |`,
    `| \`ske secret-scan\` | ${data.evidence.secretScan.status} | engine=${data.evidence.secretScan.engine}, findings=${data.evidence.secretScan.findingsCount ?? "see local run"} |`,
    `| \`ske preflight\` | ${data.evidence.preflight.status} | blocking=${data.evidence.preflight.blockingCount}${data.evidence.preflight.note ? ` — ${sanitizeMarkdownText(data.evidence.preflight.note, 120)}` : ""} |`,
    `| \`ske audit\` | ${data.evidence.audit.status} | files=${data.evidence.audit.filesIndexed}, orphans=${data.evidence.audit.orphanCandidates} (candidate), high=${data.evidence.audit.high}, medium=${data.evidence.audit.medium} |`,
    "",
    "## Commits Included (Sanitized)",
    "",
  ];

  if (!data.git.isRepo || data.git.note) {
    lines.push(`- ${data.git.note ?? "No git history available."}`);
  } else if (data.git.commits.length === 0) {
    lines.push("- (no commits in range)");
  } else {
    for (const c of data.git.commits) {
      lines.push(`- \`${c.sha}\` ${c.subject}`);
    }
  }

  lines.push(
    "",
    "## Manual Verification Gates (PENDING)",
    "",
    "- [ ] **Test Suite**: UNVERIFIED / PENDING (manual verification required)",
    "- [ ] **Rollback Plan**: UNVERIFIED / PENDING (manual verification required)",
    "- [ ] **Upstream `LICENSE` / Legal Check**: UNVERIFIED / PENDING (manual verification required)",
    "- [ ] **Final Production Readiness Gate**: UNVERIFIED / PENDING (manual verification required)",
    "",
  );

  return `${lines.join("\n")}`;
}

export function prepareRelease(root, { tag, since = null, write = false, out = null, force = false } = {}) {
  const tagCheck = validateReleaseTag(tag);
  if (!tagCheck.ok) {
    return { ok: false, exitCode: 2, error: tagCheck.error };
  }
  const sinceCheck = validateSinceRef(since);
  if (!sinceCheck.ok) {
    return { ok: false, exitCode: 2, error: sinceCheck.error };
  }

  const resolvedRoot = resolve(root);
  if (!existsSync(resolvedRoot)) {
    return {
      ok: false,
      exitCode: 2,
      error: `target directory does not exist: ${resolvedRoot}.`,
    };
  }

  let outputTarget = null;
  if (write || out) {
    const relTarget = out || `docs/releases/${tagCheck.value}.md`;
    const safety = checkOutputPathSafety(resolvedRoot, relTarget);
    if (!safety.ok) {
      return { ok: false, exitCode: 2, error: safety.error };
    }
    if (existsSync(safety.dest) && !force) {
      return {
        ok: false,
        exitCode: 1,
        error: `refusing to overwrite existing file '${safety.rel}'. Re-run with --force to overwrite.`,
      };
    }
    outputTarget = safety;
  }

  const git = collectGitInfo(resolvedRoot, sinceCheck.value);
  const evidence = {
    check: collectCheckEvidence(resolvedRoot),
    secretScan: collectSecretScanEvidence(resolvedRoot),
    preflight: collectPreflightEvidence(resolvedRoot),
    audit: collectAuditEvidence(resolvedRoot),
  };

  const payload = {
    ok: true,
    draftOnly: true,
    notice: "Draft only — no git tag, commit, or push was executed. Human review required before tagging.",
    tag: tagCheck.value,
    generatedAt: new Date().toISOString(),
    root: resolvedRoot,
    written: false,
    outputFile: outputTarget ? outputTarget.rel : null,
    git,
    evidence,
    manualGates: {
      testSuite: { status: "UNVERIFIED", checked: false },
      rollbackPlan: { status: "UNVERIFIED", checked: false },
      upstreamLicenseCheck: { status: "UNVERIFIED", checked: false },
      finalProductionReadiness: { status: "UNVERIFIED", checked: false },
    },
  };

  const markdown = renderReleasePrepMarkdown(payload);
  if (outputTarget) {
    try {
      writeFileAtomic(outputTarget.dest, markdown);
      payload.written = true;
    } catch (err) {
      return {
        ok: false,
        exitCode: 1,
        error: `failed to write '${outputTarget.rel}': ${err.message}`,
      };
    }
  }

  return {
    ok: true,
    exitCode: 0,
    payload,
    markdown,
  };
}
