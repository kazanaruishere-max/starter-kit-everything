import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import {
  formatSecretReport,
  isPlaceholderSecret,
  maskSecret,
  MAX_SCAN_FILE_BYTES,
  scanContentForSecrets,
  scanFilesForSecrets,
} from "../scripts/security.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

// Construct synthetic secrets at runtime so this test file itself stays clean.
const FAKE_PRIVATE_KEY = ["-----BEGIN ", "RSA PRIVATE KEY-----"].join("");
const FAKE_AWS_KEY = ["AKIA", "9Z8Y7X6W5V4U3T2S"].join("");
const FAKE_GHP = ["ghp_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("");
const FAKE_GH_PAT = ["github_pat_", "11ABCDEFG0123456789abcdef_XYZ"].join("");
const FAKE_GHO = ["gho_", "Z1y2X3w4V5u6T7s8R9q0P1o2N3m4L5k6"].join("");
const FAKE_GHS = ["ghs_", "M1n2B3v4C5x6Z7a8S9d0F1g2H3j4K5l6"].join("");
const FAKE_STRIPE = ["sk_live_", "51AbCdEfGhIjKlMnOpQrStUvWxYz"].join("");
const FAKE_GOOGLE = ["AIza", "SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q"].join("");
const FAKE_SLACK = ["xoxb-", "1234567890-abcdef123456"].join("");
const FAKE_PASSWORD = ["Super", "Secret", "ProdPass", "98765!"].join("");

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

test("scanContentForSecrets detects high-signal patterns and masks raw secrets", () => {
  const sample = [
    FAKE_PRIVATE_KEY,
    `aws_id = "${FAKE_AWS_KEY}"`,
    `gh_classic = "${FAKE_GHP}"`,
    `gh_pat = "${FAKE_GH_PAT}"`,
    `gh_oauth = "${FAKE_GHO}"`,
    `gh_server = "${FAKE_GHS}"`,
    `stripe = "${FAKE_STRIPE}"`,
    `google = "${FAKE_GOOGLE}"`,
    `slack = "${FAKE_SLACK}"`,
    `const password = "${FAKE_PASSWORD}";`,
  ].join("\n");

  const findings = scanContentForSecrets(sample, "src/config.js");
  const rules = findings.map((f) => f.rule);

  assert.ok(rules.includes("private-key"));
  assert.ok(rules.includes("aws-access-key"));
  assert.ok(rules.includes("github-token"));
  assert.ok(rules.includes("stripe-live-key"));
  assert.ok(rules.includes("google-api-key"));
  assert.ok(rules.includes("slack-token"));
  assert.ok(rules.includes("hardcoded-credential"));

  // Every finding must be masked and never leak the full raw secret.
  const serialized = JSON.stringify(findings);
  const reportText = formatSecretReport({ ok: false, findings, scannedFiles: 1, skippedFiles: 0 });
  for (const secret of [
    FAKE_PRIVATE_KEY,
    FAKE_AWS_KEY,
    FAKE_GHP,
    FAKE_GH_PAT,
    FAKE_GHO,
    FAKE_GHS,
    FAKE_STRIPE,
    FAKE_GOOGLE,
    FAKE_SLACK,
    FAKE_PASSWORD,
  ]) {
    assert.ok(!serialized.includes(secret), "raw secret leaked in JSON findings");
    assert.ok(!reportText.includes(secret), "raw secret leaked in formatted report");
  }

  for (const f of findings) {
    assert.match(f.preview, /^.{0,4}\*\*\*$/);
    assert.ok(Number.isInteger(f.line) && f.line >= 1);
  }
  assert.equal(maskSecret(FAKE_PASSWORD), "Supe***");
});

test("placeholder allowlist avoids false positives on template assignments", () => {
  const safeValues = [
    "example_api_key_value_123",
    "sample_secret_for_docs",
    "placeholder_token_value",
    "dummy_password_for_tests",
    "changeme_before_deploying",
    "YOUR_ACTUAL_API_KEY_HERE",
    "<replace-with-real-token>",
    "${APP_SECRET_TOKEN_VALUE}",
  ];

  for (const val of safeValues) {
    assert.equal(isPlaceholderSecret(val), true, `expected placeholder for ${val}`);
    const content = `const api_key = "${val}";\n`;
    const hits = scanContentForSecrets(content, "src/example.js");
    assert.equal(hits.length, 0, `unexpected finding for placeholder: ${val}`);
  }
});

test("scanFilesForSecrets skips binary and oversized (>512KB) files", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-sec-"));
  try {
    writeRel(root, "src/clean.js", "export const ok = true;\n");
    writeRel(root, "src/bin.dat", Buffer.from(`abc\u0000${FAKE_AWS_KEY}`));
    writeRel(root, "src/huge.txt", "x".repeat(MAX_SCAN_FILE_BYTES + 10) + FAKE_AWS_KEY);
    writeRel(root, "src/bad.js", `const token = "${FAKE_PASSWORD}";\n`);

    const res = scanFilesForSecrets(root, ["src/clean.js", "src/bin.dat", "src/huge.txt", "src/bad.js", "src/missing.js"]);
    assert.equal(res.ok, false);
    assert.equal(res.scannedFiles, 2);
    assert.equal(res.skippedFiles, 3);
    assert.equal(res.findings.length, 1);
    assert.equal(res.findings[0].file, "src/bad.js");
    assert.equal(res.findings[0].rule, "hardcoded-credential");
    assert.ok(!JSON.stringify(res).includes(FAKE_PASSWORD));

    // CLI secret-scan --files --json returns exit 1 and masks output
    const cli = spawnSync(
      process.execPath,
      [SKE_CLI, "secret-scan", root, "--files", "src/clean.js,src/bad.js", "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(cli.status, 1);
    assert.ok(!cli.stdout.includes(FAKE_PASSWORD));
    assert.ok(!cli.stderr.includes(FAKE_PASSWORD));
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.findings.length, 1);
    assert.equal(parsed.findings[0].preview, "Supe***");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
