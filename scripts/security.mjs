// Deterministic secret and hardcoded credential scanner (Node >=18, ESM, zero dependencies).
// High-signal regex rules with mandatory masking so raw secret values are never emitted.

import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export const MAX_SCAN_FILE_BYTES = 512 * 1024;

const PLACEHOLDER_RE = /(?:example|sample|placeholder|dummy|changeme|your_)/i;
const TEMPLATE_WRAPPER_RE = /(?:<[^>]+>|\$\{[^}]+\})/;

const HIGH_SIGNAL_PATTERNS = [
  {
    rule: "private-key",
    re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
  },
  {
    rule: "aws-access-key",
    re: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    rule: "github-token",
    re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,})\b/g,
  },
  {
    rule: "stripe-live-key",
    re: /\bsk_live_[A-Za-z0-9]{16,}\b/g,
  },
  {
    rule: "google-api-key",
    re: /\bAIza[0-9A-Za-z\-_]{35}\b/g,
  },
  {
    rule: "slack-token",
    re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  },
];

const ASSIGNMENT_RE =
  /(?:api[_-]?key|secret|token|password|passwd|pwd)\s*[:=]\s*(["'])([^"'\r\n]{16,})\1/gi;

function toPosix(p) {
  return String(p).replaceAll("\\", "/").split(sep).join("/").replace(/^\.\//, "");
}

export function maskSecret(value) {
  const s = String(value ?? "");
  if (s.length <= 4) return "***";
  return `${s.slice(0, 4)}***`;
}

export function isPlaceholderSecret(value) {
  const s = String(value ?? "").trim();
  if (!s) return true;
  if (PLACEHOLDER_RE.test(s)) return true;
  if (TEMPLATE_WRAPPER_RE.test(s)) return true;
  return false;
}

export function scanContentForSecrets(content, relPath = "<memory>") {
  if (typeof content !== "string" || content.length === 0) return [];
  if (content.includes("\u0000")) return [];

  const file = toPosix(relPath);
  const findings = [];
  const lines = content.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const lineNumber = idx + 1;

    for (const { rule, re } of HIGH_SIGNAL_PATTERNS) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(line)) !== null) {
        findings.push({
          file,
          line: lineNumber,
          rule,
          preview: maskSecret(match[0]),
        });
      }
    }

    ASSIGNMENT_RE.lastIndex = 0;
    let assignMatch;
    while ((assignMatch = ASSIGNMENT_RE.exec(line)) !== null) {
      const literalValue = assignMatch[2];
      if (isPlaceholderSecret(literalValue)) continue;
      findings.push({
        file,
        line: lineNumber,
        rule: "hardcoded-credential",
        preview: maskSecret(literalValue),
      });
    }
  }

  return findings;
}

function isWithinRoot(basePath, candidatePath) {
  const rel = relative(basePath, candidatePath);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

export function scanFilesForSecrets(root, files) {
  const findings = [];
  let scannedFiles = 0;
  let skippedFiles = 0;
  const resolvedRoot = resolve(root);
  let realRoot = resolvedRoot;
  try {
    realRoot = realpathSync(resolvedRoot);
  } catch {
    // Keep resolvedRoot if root itself cannot be resolved.
  }

  for (const rel of files ?? []) {
    const full = resolve(resolvedRoot, rel);
    if (!isWithinRoot(resolvedRoot, full) || !existsSync(full)) {
      skippedFiles++;
      continue;
    }
    let stat;
    try {
      stat = lstatSync(full);
    } catch {
      skippedFiles++;
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_SCAN_FILE_BYTES) {
      skippedFiles++;
      continue;
    }
    let realFull;
    try {
      realFull = realpathSync(full);
    } catch {
      skippedFiles++;
      continue;
    }
    if (!isWithinRoot(realRoot, realFull)) {
      skippedFiles++;
      continue;
    }
    let buf;
    try {
      buf = readFileSync(full);
    } catch {
      skippedFiles++;
      continue;
    }
    if (buf.includes(0)) {
      skippedFiles++;
      continue;
    }
    scannedFiles++;
    const content = buf.toString("utf8");
    findings.push(...scanContentForSecrets(content, rel));
  }

  return {
    ok: findings.length === 0,
    findings,
    scannedFiles,
    skippedFiles,
  };
}

export function formatSecretReport(result) {
  const lines = [];
  for (const f of result.findings ?? []) {
    lines.push(`SECRET [${f.rule}] ${f.file}:${f.line} (${f.preview})`);
  }
  if (result.ok) {
    lines.push(`secret-scan OK: 0 finding(s) across ${result.scannedFiles} file(s) (skipped=${result.skippedFiles})`);
  } else {
    lines.push(`secret-scan FAILED: ${result.findings.length} finding(s) across ${result.scannedFiles} file(s) (skipped=${result.skippedFiles})`);
  }
  return lines.join("\n");
}
