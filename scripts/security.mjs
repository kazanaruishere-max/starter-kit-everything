// Deterministic secret and hardcoded credential scanner (Node >=18, ESM, zero dependencies).
// High-signal regex rules with mandatory masking so raw secret values are never emitted.

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, realpathSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { isWithinRoot } from "./fs-safe.mjs";
import { isTestFile } from "./intel/files.mjs";

export const MAX_SCAN_FILE_BYTES = 512 * 1024;

export const SECRET_SCAN_BUILD_DIRS = new Set([
  ".next",
  "dist",
  "build",
  "target",
  "coverage",
  "out",
  ".turbo",
  ".nuxt",
  ".svelte-kit",
]);

const BINARY_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".tiff",
  ".pdf", ".onnx", ".pt", ".pth", ".safetensors", ".npz", ".npy", ".bin",
  ".exe", ".dll", ".so", ".dylib", ".wasm", ".class", ".pyc", ".o", ".a",
  ".traineddata", ".zip", ".tar", ".gz", ".bz2", ".xz", ".7z", ".rar",
  ".sqlite", ".sqlite3", ".db", ".wal", ".shm", ".parquet", ".feather", ".arrow",
  ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".mp4", ".wav", ".avi", ".mov",
]);
const BINARY_HEAD_CHECK_BYTES = 8 * 1024;

const PLACEHOLDER_MARKER_RE = /^(?:example|sample|placeholder|dummy|changeme|replace|your|redacted|masked|todo|tbd|x{3,})$/i;
const PLACEHOLDER_VOCAB = new Set([
  "example", "sample", "placeholder", "dummy", "changeme", "change", "me",
  "replace", "your", "actual", "api", "key", "secret", "token", "password",
  "passwd", "pwd", "pass", "passphrase", "value", "val", "here", "for", "the",
  "with", "this", "real", "my", "app", "test", "tests", "doc", "docs", "demo",
  "mock", "fake", "dev", "local", "before", "deploy", "deploying", "only", "env",
  "var", "name", "id", "cred", "credential", "auth", "bearer", "access",
  "client", "private", "public", "set", "insert", "put", "enter", "fill",
  "todo", "tbd", "xxx", "redacted", "masked", "none", "null", "empty",
  "string", "str", "foo", "bar", "baz", "abc",
  "bot", "account", "webhook", "service", "project", "user", "username",
  "signing", "session", "db", "database", "config", "goes", "paste",
  "own", "from", "dashboard", "console", "portal", "provider", "copy",
]);
const REPEATED_X_RE = /^x{3,}$/i;
const PLACEHOLDER_RE = new RegExp(`^(?:${[...PLACEHOLDER_VOCAB].join("|")})$`, "i");
const SHORT_DIGITS_RE = /^\d{1,3}$/;
const TEMPLATE_WRAPPER_RE = /^(?:<[^<>\r\n]+>|\$\{[^{}\r\n]+\})$/;
const SQL_DELETE_WHERE_RE = /^\s*DELETE\s+FROM\b(?![^;]*(?:--|\/\*))[^;]*\bWHERE\b(?![^;]*(?:--|\/\*))[^;]*$/i;
const SQL_PARAM_VALUE_RE = /^(?:\?|\$\d+|:[A-Za-z_][A-Za-z0-9_]*|@[A-Za-z_][A-Za-z0-9_]*|%\([A-Za-z_][A-Za-z0-9_]*\)s)$/;
const MAX_OVERSIZED_REPORT = 20;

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
  if (TEMPLATE_WRAPPER_RE.test(s)) return true;
  const parts = s.split(/[_.\-:/\s]+/).filter(Boolean);
  if (parts.length === 0) return true;
  const hasMarker =
    parts.some((p) => PLACEHOLDER_MARKER_RE.test(p)) ||
    parts.some((p, i) => /^change$/i.test(p) && /^me$/i.test(parts[i + 1] ?? ""));
  if (!hasMarker) return false;
  return parts.every((p) => PLACEHOLDER_RE.test(p) || REPEATED_X_RE.test(p) || SHORT_DIGITS_RE.test(p));
}

function isBinaryHead(fullPath, relPath, fileSize) {
  if (BINARY_EXTS.has(extname(relPath).toLowerCase())) return true;
  if (fileSize <= 0) return false;
  let fd;
  try {
    const len = Math.min(fileSize, BINARY_HEAD_CHECK_BYTES);
    fd = openSync(fullPath, "r");
    const buf = Buffer.alloc(len);
    const bytesRead = readSync(fd, buf, 0, len, 0);
    return buf.subarray(0, bytesRead).includes(0);
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignore close error */ }
    }
  }
}

export function scanContentForSecrets(content, relPath = "<memory>") {
  if (typeof content !== "string" || content.length === 0) return [];
  if (content.includes("\u0000")) return [];

  const file = toPosix(relPath);
  const testFixture = isTestFile(file);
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
          isTestFixture: testFixture,
          preview: maskSecret(match[0]),
        });
      }
    }

    ASSIGNMENT_RE.lastIndex = 0;
    let assignMatch;
    while ((assignMatch = ASSIGNMENT_RE.exec(line)) !== null) {
      const beforeMatch = line.slice(0, assignMatch.index);
      const literalValue = assignMatch[2];
      if (isPlaceholderSecret(literalValue)) continue;
      if (SQL_DELETE_WHERE_RE.test(beforeMatch) && SQL_PARAM_VALUE_RE.test(literalValue.trim())) continue;
      findings.push({
        file,
        line: lineNumber,
        rule: "hardcoded-credential",
        isTestFixture: testFixture,
        preview: maskSecret(literalValue),
      });
    }
  }

  return findings;
}

export function classifyFindingsGitStatus(root, findings) {
  if (!Array.isArray(findings) || findings.length === 0) return [];
  const resolvedRoot = resolve(root);
  const insideRes = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd: resolvedRoot,
    encoding: "utf8",
  });
  if (insideRes.status !== 0 || insideRes.stdout.trim() !== "true") {
    return findings.map((f) => ({ ...f, gitStatus: "unknown" }));
  }

  const uniqueFiles = [...new Set(findings.map((f) => toPosix(f.file)).filter(Boolean))];
  const tracked = new Set();
  const gitignored = new Set();

  if (uniqueFiles.length > 0) {
    const lsRes = spawnSync("git", ["ls-files", "-z", "--", ...uniqueFiles], {
      cwd: resolvedRoot,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    if (lsRes.status === 0 && lsRes.stdout) {
      for (const p of lsRes.stdout.split("\0")) {
        if (p) tracked.add(toPosix(p));
      }
    }

    const remaining = uniqueFiles.filter((f) => !tracked.has(f));
    if (remaining.length > 0) {
      const ignoreRes = spawnSync("git", ["check-ignore", "-z", "--stdin"], {
        cwd: resolvedRoot,
        input: `${remaining.join("\0")}\0`,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
      });
      if ((ignoreRes.status === 0 || ignoreRes.status === 1) && ignoreRes.stdout) {
        for (const p of ignoreRes.stdout.split("\0")) {
          if (p) gitignored.add(toPosix(p));
        }
      }
    }
  }

  return findings.map((f) => {
    const key = toPosix(f.file);
    const gitStatus = tracked.has(key)
      ? "tracked"
      : gitignored.has(key)
        ? "gitignored"
        : "untracked";
    return { ...f, gitStatus };
  });
}

export function scanFilesForSecrets(root, files, { classifyGit = false, engine = "node-regex-fallback" } = {}) {
  const findings = [];
  const skippedOversized = [];
  let scannedFiles = 0;
  let skippedFiles = 0;
  let skippedBinaryCount = 0;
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
    if (stat.isSymbolicLink() || !stat.isFile()) {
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
    // Check binary signature before oversized limit so large binary assets are not reported as oversized text.
    if (isBinaryHead(realFull, rel, stat.size)) {
      skippedFiles++;
      skippedBinaryCount++;
      continue;
    }
    if (stat.size > MAX_SCAN_FILE_BYTES) {
      skippedFiles++;
      skippedOversized.push(toPosix(rel));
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
      skippedBinaryCount++;
      continue;
    }
    scannedFiles++;
    const content = buf.toString("utf8");
    findings.push(...scanContentForSecrets(content, rel));
  }

  const finalFindings = classifyGit ? classifyFindingsGitStatus(resolvedRoot, findings) : findings;
  const oversizedCount = skippedOversized.length;
  return {
    ok: finalFindings.length === 0,
    engine,
    findings: finalFindings,
    scannedFiles,
    skippedFiles,
    skippedBinaryCount,
    skippedOversizedCount: oversizedCount,
    skippedOversized: skippedOversized.slice(0, MAX_OVERSIZED_REPORT),
  };
}

export function parseGitleaksVersion(rawVersion) {
  const text = String(rawVersion ?? "").trim();
  if (!text) return { raw: "", version: null, major: null, readable: false, supportsJsonStdin: false };
  const m = /\bv?(\d+)\.(\d+)\.(\d+)(?:-[A-Za-z0-9.-]+)?\b/.exec(text);
  if (!m) return { raw: text, version: null, major: null, readable: false, supportsJsonStdin: false };
  const major = Number(m[1]);
  const version = `${m[1]}.${m[2]}.${m[3]}`;
  return {
    raw: text,
    version,
    major,
    readable: true,
    supportsJsonStdin: major >= 8,
  };
}

export function runGitleaksJsonReport(root, { staged = false, exec = spawnSync } = {}) {
  const args = staged
    ? ["git", "--pre-commit", "--staged", "--redact", "--no-banner", "--report-format", "json", "--report-path", "-"]
    : ["dir", "--no-banner", "--redact", "--report-format", "json", "--report-path", "-", "."];
  const r = exec("gitleaks", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.error || (r.status !== 0 && r.status !== 1)) {
    const errDetail = r.error?.message || (r.stderr || "").trim() || `exit ${r.status}`;
    return {
      ok: false,
      schemaVersion: 1,
      engine: "gitleaks",
      errorCode: "GITLEAKS_EXEC_ERROR",
      error: `gitleaks execution failed: ${errDetail}`,
      findings: [],
      warnings: [],
      errors: [`gitleaks execution failed: ${errDetail}`],
    };
  }
  const findings = parseGitleaksJsonReport((r.stdout ?? "").trim() || "[]");
  if (findings === null) {
    const msg = "gitleaks returned invalid JSON output (raw stdout suppressed for safety)";
    return {
      ok: false,
      schemaVersion: 1,
      engine: "gitleaks",
      errorCode: "GITLEAKS_OUTPUT_INVALID",
      error: msg,
      findings: [],
      warnings: [],
      errors: [msg],
    };
  }
  return {
    ok: findings.length === 0 && r.status === 0,
    schemaVersion: 1,
    engine: "gitleaks",
    findings,
    warnings: [],
    errors: [],
  };
}

export function parseGitleaksJsonReport(rawJson) {
  let parsed;
  try {
    parsed = JSON.parse(String(rawJson ?? ""));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  return parsed.map((item) => {
    const rawSecret = typeof item?.Secret === "string" ? item.Secret : "";
    const file = toPosix(String(item?.File ?? "<unknown>"));
    const line = Number.isInteger(item?.StartLine) && item.StartLine > 0 ? item.StartLine : 1;
    const rule = typeof item?.RuleID === "string" && item.RuleID ? item.RuleID : "gitleaks-finding";
    return {
      file,
      line,
      rule,
      preview: rawSecret ? maskSecret(rawSecret) : "***",
    };
  });
}

export function formatSecretReport(result) {
  const lines = [];
  let testFixtureCount = 0;
  for (const f of result.findings ?? []) {
    const statusTag = f.gitStatus ? ` [${f.gitStatus}]` : "";
    const fixtureTag = f.isTestFixture ? " [test-fixture]" : "";
    if (f.isTestFixture) testFixtureCount++;
    lines.push(`SECRET [${f.rule}]${statusTag}${fixtureTag} ${f.file}:${f.line} (${f.preview})`);
  }
  const oversizedCount = result.skippedOversizedCount ?? result.skippedOversized?.length ?? 0;
  if (oversizedCount > 0) {
    const sample = (result.skippedOversized ?? []).slice(0, 5).join(", ");
    lines.push(`WARNING: skipped ${oversizedCount} oversized file(s) > ${MAX_SCAN_FILE_BYTES} bytes${sample ? `: ${sample}` : ""}`);
  }
  const engineTag = result.engine ? ` engine=${result.engine}` : "";
  const fixtureSummary = testFixtureCount > 0 ? ` testFixtures=${testFixtureCount}` : "";
  if (result.ok) {
    lines.push(`secret-scan OK: 0 finding(s) across ${result.scannedFiles} file(s) (skipped=${result.skippedFiles}${engineTag})`);
  } else {
    lines.push(`secret-scan FAILED: ${result.findings.length} finding(s) across ${result.scannedFiles} file(s) (skipped=${result.skippedFiles}${fixtureSummary}${engineTag})`);
  }
  return lines.join("\n");
}
