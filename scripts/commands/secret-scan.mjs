// Isolated CLI command handler for `ske secret-scan` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { spawnSync } from "node:child_process";
import { relative } from "node:path";
import { toPosix, walkFiles as walkSharedFiles } from "../fs-safe.mjs";
import {
  formatSecretReport,
  parseGitleaksVersion,
  runGitleaksJsonReport,
  scanFilesForSecrets,
  SECRET_SCAN_BUILD_DIRS,
} from "../security.mjs";

export const GITLEAKS_INSTALL_HINT =
  "Install gitleaks from the official gitleaks/gitleaks GitHub Releases page or your OS package manager.";

function formatFallbackWarning(reason, { includeJsonHint = false } = {}) {
  const base = `WARNING: ${reason}; using Node regex fallback (narrower rule coverage than gitleaks; skips binary and oversized > 512 KB files). ${GITLEAKS_INSTALL_HINT}`;
  return includeJsonHint ? `${base} Use --json to receive warnings in warnings[] with empty stderr.` : base;
}

export function getSecretScanSkipDirs(skipDirs, includeBuild = false) {
  if (includeBuild) return skipDirs;
  return new Set([...skipDirs, ...SECRET_SCAN_BUILD_DIRS]);
}

export function stagedFiles(root) {
  const r = spawnSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACM"], {
    cwd: root,
    encoding: "utf8",
  });
  if (r.status !== 0) return null;
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

export function listGitAwareFiles(root, skipDirs = new Set()) {
  const r = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0 || typeof r.stdout !== "string") return null;
  return r.stdout
    .split("\0")
    .filter(Boolean)
    .map(toPosix)
    .filter((rel) => !rel.split("/").some((part) => skipDirs.has(part)));
}

function discoverSecretScanFiles(root, { staged = false, includeIgnored = false, scanSkipDirs = new Set() } = {}) {
  if (staged) return stagedFiles(root);
  if (!includeIgnored) {
    const gitFiles = listGitAwareFiles(root, scanSkipDirs);
    if (gitFiles !== null) return gitFiles;
  }
  return walkSharedFiles(root, { skipDirs: scanSkipDirs }).map((f) => toPosix(relative(root, f)));
}

export function runSecretScan(
  root,
  { staged = false, files = null, asJson = false, includeBuild = false, includeIgnored = false, skipDirs = new Set() } = {},
) {
  const scanSkipDirs = getSecretScanSkipDirs(skipDirs, includeBuild);
  const gl = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  const hasGitleaks = gl.status === 0;
  const glVersion = hasGitleaks ? parseGitleaksVersion(gl.stdout) : null;
  const preWarnings = [];
  if (hasGitleaks && !glVersion.readable) {
    preWarnings.push("WARNING: could not parse gitleaks version output; assuming JSON report flags are supported.");
  } else if (hasGitleaks && !glVersion.supportsJsonStdin) {
    preWarnings.push(`WARNING: gitleaks v${glVersion.version} is older than v8 and may not support --report-format json --report-path -.`);
  }
  let fallbackReason = null;

  if (Array.isArray(files) || asJson) {
    if (asJson && !Array.isArray(files) && hasGitleaks) {
      const glRes = runGitleaksJsonReport(root, { staged });
      const payload = {
        ...glRes,
        ...(glVersion?.version ? { gitleaksVersion: glVersion.version } : {}),
        warnings: [...preWarnings, ...(glRes.warnings ?? [])],
      };
      console.log(JSON.stringify(payload, null, 2));
      return payload.ok ? 0 : 1;
    } else if (Array.isArray(files) && hasGitleaks) {
      fallbackReason = "explicit file list uses node-regex-fallback";
    } else if (!hasGitleaks) {
      fallbackReason = "gitleaks not installed";
    }

    let targetFiles = files;
    if (!targetFiles) {
      targetFiles = discoverSecretScanFiles(root, { staged, includeIgnored, scanSkipDirs });
      if (targetFiles == null) {
        if (asJson) {
          console.log(
            JSON.stringify(
              {
                ok: false,
                schemaVersion: 1,
                engine: "node-regex-fallback",
                error: "git failed (not a repo?)",
                warnings: fallbackReason ? [fallbackReason] : [],
                errors: ["git failed (not a repo?)"],
                findings: [],
                scannedFiles: 0,
                skippedFiles: 0,
              },
              null,
              2,
            ),
          );
        } else {
          console.error("secret-scan: git failed (not a repo?)");
        }
        return 2;
      }
    }
    const result = scanFilesForSecrets(root, targetFiles, { classifyGit: true, engine: "node-regex-fallback" });
    const warnings = [...preWarnings];
    if (fallbackReason) {
      const msg = formatFallbackWarning(fallbackReason, { includeJsonHint: !asJson });
      warnings.push(msg);
      if (!asJson) console.warn(msg);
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
      const r = spawnSync("gitleaks", ["git", "--pre-commit", "--staged", "--redact", "--no-banner"], {
        cwd: root,
        stdio: "inherit",
      });
      return r.status ?? 1;
    }
    console.log("gitleaks found; running full dir scan (tree, engine=gitleaks)");
    const r = spawnSync("gitleaks", ["dir", "--no-banner", "--redact", "."], { cwd: root, stdio: "inherit" });
    return r.status ?? 1;
  }
  console.warn(formatFallbackWarning("gitleaks not installed", { includeJsonHint: true }));
  const targetFiles = discoverSecretScanFiles(root, { staged, includeIgnored, scanSkipDirs });
  if (targetFiles == null) {
    console.error("secret-scan: git failed (not a repo?)");
    return 2;
  }
  const result = scanFilesForSecrets(root, targetFiles, { classifyGit: true, engine: "node-regex-fallback" });
  if (result.findings.length > 0) {
    console.error(formatSecretReport(result));
    return 1;
  }
  console.log(formatSecretReport(result));
  return 0;
}
