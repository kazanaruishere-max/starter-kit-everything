// Draft-only, evidence-based release note generator (Node >=18, ESM, zero runtime deps).
// Never executes `git tag`, `git commit`, `git push`, or `npm publish`.
// Read-only by default (prints to stdout); `--write` or `--out` writes atomically inside root.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertSafeFileInRoot, checkSafePathInRoot, walkFiles } from "./fs-safe.mjs";
import { readExtensionsState } from "./extensions.mjs";
import { writeFileAtomic } from "./io-utils.mjs";
import { auditProject } from "./intel/audit.mjs";
import { evaluatePreflight } from "./preflight.mjs";
import { scanFilesForSecrets } from "./security.mjs";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const SKE_CLI_PATH = join(MODULE_DIR, "ske.mjs");

export const VALID_RELEASE_STAGES = Object.freeze(["mvp", "beta", "production"]);
export const DEFAULT_STAGE_OUT_DIR = "release";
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

function checkOutputPathSafety(resolvedRoot, relOut) {
  const res = assertSafeFileInRoot(resolvedRoot, relOut, {
    allowAbsoluteInside: false,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!res.ok) {
    return { ok: false, error: res.error };
  }
  return { ok: true, dest: res.fullPath, rel: res.relPath };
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

function walkRepoFiles(root) {
  return walkFiles(root, { skipDirs: SKIP_DIRS, asRelative: true, ignoreErrors: true });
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
    const out = execFileSync(process.execPath, [SKE_CLI_PATH, "check", root, "--json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const parsed = JSON.parse(out);
    return {
      status: parsed?.ok ? "PASS" : "FAILED",
      mode: typeof parsed?.mode === "string" ? parsed.mode : "unknown",
    };
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout) : "";
    let mode = "unknown";
    try {
      const parsed = JSON.parse(stdout);
      if (typeof parsed?.mode === "string") mode = parsed.mode;
    } catch {
      // Keep mode unknown when JSON output is unavailable.
    }
    return {
      status: "FAILED",
      mode,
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
    "- [ ] **License & Attribution Check**: UNVERIFIED / PENDING (manual verification required)",
    "- [ ] **Final Production Readiness Gate**: UNVERIFIED / PENDING (manual verification required)",
    "",
  );

  return `${lines.join("\n")}`;
}

export function validateReleaseStage(stage) {
  if (stage === null || stage === undefined) return { ok: true, value: null };
  const raw = String(stage);
  if (!VALID_RELEASE_STAGES.includes(raw)) {
    return {
      ok: false,
      error: `invalid --stage '${raw}': expected one of ${VALID_RELEASE_STAGES.join(", ")}.`,
    };
  }
  return { ok: true, value: raw };
}

function collectInstalledDeployProfiles(root) {
  const res = readExtensionsState(root);
  if (!res.ok || !res.exists) return [];
  const items = [];
  for (const rec of Object.values(res.state.installed)) {
    if (!rec || typeof rec !== "object") continue;
    if (rec.id?.startsWith("deploy-") || rec.id === "custom-domain") {
      items.push({
        id: rec.id,
        category: rec.category ?? "deploy",
        path: rec.files?.[0]?.path ?? null,
      });
    }
  }
  return items.sort((a, b) => a.id.localeCompare(b.id));
}

function buildDraftTagCommandsBlock(tag) {
  return [
    "## Draft Tag Commands (Copy-Paste Only — NOT Executed)",
    "",
    "Review all checklists and automated evidence before running manually:",
    "",
    "```bash",
    `git tag -a ${tag} -m "release: ${tag}"`,
    `git push origin ${tag}`,
    "```",
  ].join("\n");
}

function buildDisclaimerBanner(stage, tag) {
  return [
    `> **WARNING (UNVERIFIED DRAFT):** Generated by \`ske release-prep --stage ${stage} --tag ${tag}\`.`,
    "> This output is **NOT** an automatic `production-ready` certification.",
    "> No `git tag`, `git push`, commit, or deploy was executed. Unverified gates remain `[ ]` / `UNVERIFIED`.",
  ].join("\n");
}

export function renderStageReleaseArtifacts(data) {
  const { tag, stage, generatedAt, git, evidence, installedProfiles } = data;
  const banner = buildDisclaimerBanner(stage, tag);
  const tagBlock = buildDraftTagCommandsBlock(tag);

  // 1. RELEASE_NOTES.md
  const notesLines = [
    `# Release Notes Draft: ${tag} (${stage})`,
    "",
    banner,
    "",
    `- Stage: \`${stage}\``,
    `- Generated: ${generatedAt}`,
    `- Branch: ${git.branch ?? "n/a"}`,
    `- HEAD Commit: ${git.head ?? "n/a"}`,
    `- Previous Tag: ${git.previousTag ?? "(none)"}`,
    `- Range Base: ${git.sinceRef ?? "(initial commit)"}`,
    "",
    "## Summary of Changes (Sanitized Git Log)",
    "",
  ];
  if (!git.isRepo || git.note) {
    notesLines.push(`- ${git.note ?? "No git history available."}`);
  } else if (git.commits.length === 0) {
    notesLines.push("- (no commits in range)");
  } else {
    for (const c of git.commits) {
      notesLines.push(`- \`${c.sha}\` ${c.subject}`);
    }
  }
  notesLines.push(
    "",
    "## Automated Evidence Status",
    "",
    "| Check | Status | Details |",
    "| :--- | :--- | :--- |",
    `| \`ske check\` | ${evidence.check.status} | mode=${evidence.check.mode} |`,
    `| \`ske secret-scan\` | ${evidence.secretScan.status} | engine=${evidence.secretScan.engine}, findings=${evidence.secretScan.findingsCount ?? "see local run"} |`,
    `| \`ske preflight\` | ${evidence.preflight.status} | blocking=${evidence.preflight.blockingCount} |`,
    `| \`ske audit\` | ${evidence.audit.status} | files=${evidence.audit.filesIndexed}, high=${evidence.audit.high}, medium=${evidence.audit.medium} |`,
    "",
    "## Known Limitations",
    "",
    "- [ ] **UNVERIFIED:** Document known limitations, incomplete features, and deferred risks before release.",
    "",
    tagBlock,
    "",
  );

  // 2. RELEASE_CHECKLIST.md
  const mvpGates = [
    "- [ ] **Core functionality**: UNVERIFIED — primary user flows work as specified.",
    "- [ ] **Smoke check**: UNVERIFIED — build/start/basic interaction verified manually.",
    `- [ ] **Secret scan (\`ske secret-scan\`)**: automated status=${evidence.secretScan.status} (verify with \`gitleaks\` before release).`,
    "- [ ] **Basic deploy status**: UNVERIFIED — target preview/staging/prod environment confirmed.",
    "- [ ] **Minimal rollback**: UNVERIFIED — previous commit/tag or redeploy target recorded.",
  ];
  const betaGates = [
    "- [ ] **Quick start docs**: UNVERIFIED — setup and usage instructions tested from a clean checkout.",
    "- [ ] **Known limitations report**: UNVERIFIED — documented honestly in `RELEASE_NOTES.md`.",
    "- [ ] **Tester instructions**: UNVERIFIED — feedback channel and reproducible test steps ready.",
    "- [ ] **Version consistency**: UNVERIFIED — package manifest, changelog, and release tag match.",
  ];
  const prodGates = [
    "- [ ] **Cross-OS CI green**: UNVERIFIED — required CI workflows passed on target OS matrix.",
    "- [ ] **Security & Tier D review**: UNVERIFIED — auth, secrets, permissions, and migrations reviewed by a human.",
    "- [ ] **Backup & migration plan**: UNVERIFIED — database/state backup verified prior to schema changes.",
    "- [ ] **Monitoring & alerting**: UNVERIFIED — runtime error tracking and health checks active.",
    "- [ ] **Human sign-off**: UNVERIFIED — explicit release approval recorded by maintainer/owner.",
  ];

  const checklistLines = [
    `# Release Checklist: ${tag} (${stage})`,
    "",
    banner,
    "",
    "## MVP Gates",
    "",
    ...mvpGates,
  ];
  if (stage === "beta" || stage === "production") {
    checklistLines.push("", "## Beta Gates (includes MVP)", "", ...betaGates);
  }
  if (stage === "production") {
    checklistLines.push("", "## Production Gates (includes MVP + Beta)", "", ...prodGates);
  }
  checklistLines.push("", tagBlock, "");

  // 3. DEPLOYMENT_CHECKLIST.md
  const deployLines = [
    `# Deployment Checklist: ${tag} (${stage})`,
    "",
    banner,
    "",
    "## Pre-Deploy Environment & Secrets",
    "",
    "- [ ] **UNVERIFIED:** Confirm target environment variables and secrets are set in the hosting provider (never committed).",
    "- [ ] **UNVERIFIED:** Verify preview/staging and production secrets are isolated.",
    "- [ ] **UNVERIFIED:** Confirm `ske ci` workflow triggers match release policy (manual or tag-only, no accidental auto-deploy).",
    "",
    "## Installed Platform Profiles",
    "",
  ];
  if (installedProfiles.length > 0) {
    for (const p of installedProfiles) {
      deployLines.push(`- \`${p.id}\` (${p.category}): see \`${p.path ?? "(path unavailable)"}\``);
    }
  } else {
    deployLines.push("- No `deploy-*` or `custom-domain` profiles installed in `.ske/state/extensions.json`.");
    deployLines.push("- Optional: run `ske list --kind project-profile` to add provider checklists.");
  }
  deployLines.push(
    "",
    "## Post-Deploy Verification",
    "",
    "- [ ] **UNVERIFIED:** Verify HTTP 200 and critical routes on the deployed URL.",
    "- [ ] **UNVERIFIED:** Verify TLS/HTTPS certificate and canonical host redirect (if custom domain configured).",
    "- [ ] **UNVERIFIED:** Inspect runtime/function logs for errors immediately after deploy.",
    "- [ ] **UNVERIFIED:** Confirm rollback target deployment/tag is accessible.",
    "",
  );

  // 4. ROLLBACK_PLAN.md
  const rollbackLines = [
    `# Rollback Plan: ${tag} (${stage})`,
    "",
    banner,
    "",
    `- Target Release Tag: \`${tag}\``,
    `- Previous Known Tag: \`${git.previousTag ?? "(none recorded)"}\``,
    `- Rollback Base Commit: \`${git.head ?? "(n/a)"}\``,
    "",
    "## Revert Steps",
    "",
    "1. [ ] **UNVERIFIED:** Identify the last healthy release tag or hosting deployment ID.",
    "2. [ ] **UNVERIFIED:** Revert or redeploy the previous artifact/commit (do **not** force-push `main`).",
    "3. [ ] **UNVERIFIED:** If using a hosting provider (GitHub Pages/Netlify/Vercel), trigger rollback to the previous healthy deployment.",
    "",
    "## Data & Migration Notes",
    "",
    "- [ ] **UNVERIFIED:** Confirm whether this release includes database/storage migrations (Tier D).",
    "- [ ] **UNVERIFIED:** Document whether migrations are backward-compatible or require backup restoration.",
    "",
    "## Post-Rollback Verification",
    "",
    "- [ ] **UNVERIFIED:** Verify primary user flows return HTTP 200 without errors.",
    "- [ ] **UNVERIFIED:** Notify stakeholders and record root cause before attempting a new release.",
    "",
    tagBlock,
    "",
  ];

  return {
    "RELEASE_NOTES.md": notesLines.join("\n"),
    "RELEASE_CHECKLIST.md": checklistLines.join("\n"),
    "DEPLOYMENT_CHECKLIST.md": deployLines.join("\n"),
    "ROLLBACK_PLAN.md": rollbackLines.join("\n"),
  };
}

export function prepareStageRelease(
  root,
  { tag, stage, since = null, outDir = DEFAULT_STAGE_OUT_DIR, dryRun = false, force = false } = {},
) {
  const stageCheck = validateReleaseStage(stage);
  if (!stageCheck.ok || !stageCheck.value) {
    return { ok: false, exitCode: 2, error: stageCheck.error || `missing valid --stage (${VALID_RELEASE_STAGES.join("|")}).` };
  }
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
    return { ok: false, exitCode: 2, error: `target directory does not exist: ${resolvedRoot}.` };
  }

  const dirSafety = checkSafePathInRoot(resolvedRoot, outDir, {
    allowAbsoluteInside: false,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!dirSafety.ok) {
    return { ok: false, exitCode: 2, error: `invalid --out-dir '${outDir}': ${dirSafety.error}` };
  }

  const fileNames = [
    "RELEASE_NOTES.md",
    "RELEASE_CHECKLIST.md",
    "DEPLOYMENT_CHECKLIST.md",
    "ROLLBACK_PLAN.md",
  ];

  // Validate safety & local-edit protection for every output file BEFORE writing any.
  const targets = [];
  for (const name of fileNames) {
    const rel = `${dirSafety.relPath}/${name}`.replace(/\/+/g, "/");
    const safety = checkOutputPathSafety(resolvedRoot, rel);
    if (!safety.ok) {
      return { ok: false, exitCode: 2, error: safety.error };
    }
    if (!dryRun && existsSync(safety.dest) && !force) {
      return {
        ok: false,
        exitCode: 1,
        error: `refusing to overwrite existing file '${safety.rel}'. Re-run with --force to overwrite.`,
      };
    }
    targets.push({ name, rel: safety.rel, dest: safety.dest });
  }

  const git = collectGitInfo(resolvedRoot, sinceCheck.value);
  const evidence = {
    check: collectCheckEvidence(resolvedRoot),
    secretScan: collectSecretScanEvidence(resolvedRoot),
    preflight: collectPreflightEvidence(resolvedRoot),
    audit: collectAuditEvidence(resolvedRoot),
  };
  const installedProfiles = collectInstalledDeployProfiles(resolvedRoot);

  const payload = {
    ok: true,
    draftOnly: true,
    autoCertified: false,
    notice: "Draft only — NOT an automatic production-ready certification. No git tag, commit, push, or deploy was executed.",
    tag: tagCheck.value,
    stage: stageCheck.value,
    outDir: dirSafety.relPath,
    dryRun: Boolean(dryRun),
    written: false,
    files: targets.map((t) => t.rel),
    installedProfiles,
    generatedAt: new Date().toISOString(),
    root: resolvedRoot,
    git,
    evidence,
    draftTagCommands: [
      `git tag -a ${tagCheck.value} -m "release: ${tagCheck.value}"`,
      `git push origin ${tagCheck.value}`,
    ],
  };

  const artifacts = renderStageReleaseArtifacts(payload);
  if (!dryRun) {
    try {
      for (const t of targets) {
        writeFileAtomic(t.dest, artifacts[t.name]);
      }
      payload.written = true;
    } catch (err) {
      return { ok: false, exitCode: 1, error: `failed to write release draft: ${err.message}` };
    }
  }

  const summaryLines = [
    `release-prep (${dryRun ? "dry-run" : "written"}): stage=${payload.stage} tag=${payload.tag} outDir=${payload.outDir}`,
    "NOTICE: Draft only — NOT an automatic production-ready certification. No git tag/push/deploy executed.",
    ...targets.map((t) => `  ${dryRun ? "WOULD WRITE" : "WROTE"}: ${t.rel}`),
    "",
    buildDraftTagCommandsBlock(payload.tag),
  ];

  return {
    ok: true,
    exitCode: 0,
    payload,
    artifacts,
    markdown: `${summaryLines.join("\n")}\n`,
  };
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
      licenseAttributionCheck: { status: "UNVERIFIED", checked: false },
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
