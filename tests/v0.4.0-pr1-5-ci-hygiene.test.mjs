import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { estimateTokens } from "../scripts/intel/context.mjs";
import { isPlaceholderSecret, scanContentForSecrets } from "../scripts/security.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

// Assemble synthetic credential-like strings dynamically so gitleaks never flags this test file.
const RAND_PART = ["x8Kp", "2Lm7", "Qr4T", "v8Wz", "3Yn6"].join("");

test("v0.4.0 PR 1.5 estimateTokens normalizes CRLF and CR to LF", () => {
  const lf = "# Header\nline one\nline two\nline three\n";
  const crlf = lf.replace(/\n/g, "\r\n");
  const cr = lf.replace(/\n/g, "\r");

  const lfTokens = estimateTokens(lf);
  assert.equal(estimateTokens(crlf), lfTokens, "CRLF text must match LF token estimate");
  assert.equal(estimateTokens(cr), lfTokens, "CR text must match LF token estimate");
  assert.equal(lfTokens, Math.round(lf.length / 4));
  assert.equal(estimateTokens(null), 0);
  assert.equal(estimateTokens(undefined), 0);
});

test("v0.4.0 PR 1.5 tightened placeholder check allows genuine placeholders and SQL params", () => {
  const safePlaceholders = [
    "YOUR_API_KEY",
    "YOUR_API_KEY_HERE",
    "changeme",
    "example_api_key_here",
    "dummy_token_for_test",
    "placeholder_value",
    "sample_value_only",
    "REPLACE_ME",
    "<your_secret>",
    "<your_api_key>",
    "${APP_SECRET_TOKEN_VALUE}",
  ];

  for (const val of safePlaceholders) {
    assert.equal(isPlaceholderSecret(val), true, `expected placeholder allowlist to accept: ${val}`);
    const hits = scanContentForSecrets(`const api_key = "${val}";\n`, "src/config.js");
    assert.equal(hits.length, 0, `unexpected secret finding for placeholder: ${val}`);
  }

  const sqlParams = ["?", "$1", ":api_key", "@api_key", "%(api_key)s"];
  for (const param of sqlParams) {
    const sql = `DELETE FROM api_keys WHERE api_key = '${param}';\n`;
    const hits = scanContentForSecrets(sql, "src/db.sql");
    assert.equal(hits.length, 0, `unexpected secret finding for SQL parameter: ${param}`);
  }
});

test("v0.4.0 PR 1.5 tightened placeholder check catches high-entropy literals with placeholder affixes", () => {
  const disguised = [
    `${RAND_PART}_example`,
    `sample_${RAND_PART}`,
    `${RAND_PART}_your_key`,
    `${["s", "k", "_"].join("")}${RAND_PART}_dummy`,
  ];

  for (const val of disguised) {
    assert.equal(isPlaceholderSecret(val), false, `expected placeholder check to reject: ${val}`);

    const assignHits = scanContentForSecrets(`const api_key = "${val}";\n`, "src/auth.js");
    assert.equal(assignHits.length, 1, `expected hardcoded-credential finding for assignment: ${val}`);
    assert.equal(assignHits[0].rule, "hardcoded-credential");
    assert.equal(JSON.stringify(assignHits).includes(val), false, "finding must redact raw value");

    const sqlHits = scanContentForSecrets(`DELETE FROM api_keys WHERE api_key = '${val}';\n`, "src/db.sql");
    assert.equal(sqlHits.length, 1, `expected hardcoded-credential finding for SQL literal: ${val}`);
    assert.equal(sqlHits[0].rule, "hardcoded-credential");
    assert.equal(JSON.stringify(sqlHits).includes(val), false, "SQL finding must redact raw value");
  }
});

test("v0.4.0 PR 1.5 CI workflow has explicit timeouts, gitleaks JSON E2E smoke, and separate macOS workflow", () => {
  const ciYml = readFileSync(join(REPO_ROOT, ".github/workflows/ci.yml"), "utf8");
  const macYml = readFileSync(join(REPO_ROOT, ".github/workflows/ci-macos.yml"), "utf8");

  // All jobs in main ci.yml declare explicit timeout-minutes.
  const jobsIdx = ciYml.search(/^jobs:\s*\r?\n/m);
  assert.ok(jobsIdx !== -1, "ci.yml must declare a top-level jobs: block");
  const jobsSection = ciYml.slice(jobsIdx).replace(/^jobs:\s*\r?\n/, "");
  const jobBlocks = [...jobsSection.matchAll(/^  ([a-z0-9-]+):\s*\r?\n([\s\S]*?)(?=^  [a-z0-9-]+:|\s*$)/gm)];
  assert.ok(jobBlocks.length >= 3, "expected at least 3 jobs in ci.yml");
  for (const [, jobName, body] of jobBlocks) {
    assert.match(body, /^\s+timeout-minutes:\s*\d+/m, `job '${jobName}' must declare timeout-minutes`);
  }

  // Main ci.yml keeps ubuntu-latest and windows-latest mandatory (no continue-on-error) and moves macos-latest out.
  assert.match(ciYml, /ubuntu-latest/);
  assert.match(ciYml, /windows-latest/);
  assert.doesNotMatch(ciYml, /macos-latest/, "macos-latest should be isolated to ci-macos.yml");
  assert.doesNotMatch(ciYml, /continue-on-error:\s*true/, "blocking CI jobs must not use continue-on-error");

  // Smoke E2E step for ske secret-scan --json runs after Install gitleaks.
  const installIdx = ciYml.indexOf("name: Install gitleaks (Windows)");
  const smokeIdx = ciYml.indexOf("name: Smoke test ske secret-scan --json (gitleaks E2E)");
  assert.ok(installIdx !== -1, "Install gitleaks step must exist");
  assert.ok(smokeIdx > installIdx, "gitleaks E2E smoke step must run after Install gitleaks");
  assert.match(ciYml, /"secret-scan",\s*"\.",\s*"--json"/);

  // Separate macOS workflow keeps least-privilege permissions and pinned action SHAs.
  assert.match(macYml, /^permissions:\s*\r?\n\s+contents:\s*read\b/m);
  assert.match(macYml, /runs-on:\s*macos-latest/);
  assert.match(macYml, /^\s+timeout-minutes:\s*\d+/m);
  const macUses = [...macYml.matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]);
  assert.ok(macUses.length > 0, "ci-macos.yml must reference actions");
  for (const ref of macUses) {
    assert.match(ref, /@[0-9a-f]{40}$/, `macOS workflow action '${ref}' is not SHA-pinned`);
  }
});
