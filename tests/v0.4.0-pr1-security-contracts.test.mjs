import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseGitleaksJsonReport,
  parseGitleaksVersion,
  runGitleaksJsonReport,
  scanContentForSecrets,
} from "../scripts/security.mjs";
import { EXTENSION_ID_RE, validateExtensionManifest } from "../scripts/extension-resolver.mjs";
import { isValidPackId } from "../scripts/extensions.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

// Assemble synthetic secret strings dynamically so gitleaks never flags this test file.
const SYNTH_KEY_NAME = ["api", "Key"].join("");
const SYNTH_SQL_COL = ["api", "_key"].join("");
const SYNTH_SQL_SECRET = ["sk_", "test_", "1234567890", "abcdef1234"].join("");
const SYNTH_DQUOTE_SECRET = ["real_", "secret_", "value_", "1234567890"].join("");
const SYNTH_RAW_BANNER = ["banner_leak_", "99887766", "55443322"].join("");

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function runSke(args, cwd = REPO_ROOT, env = process.env) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8", env });
}

test("PR1 Fix 1: SQL_DELETE_WHERE_RE catches long literals and comments while allowing SQL parameters", () => {
  // Long literals in DELETE FROM ... WHERE must be caught fail-closed.
  const withoutSemi = `DELETE FROM api_keys WHERE ${SYNTH_SQL_COL} = '${SYNTH_SQL_SECRET}'`;
  const withSemi = `DELETE FROM api_keys WHERE ${SYNTH_SQL_COL} = '${SYNTH_SQL_SECRET}';`;
  const withDoubleQuotes = `DELETE FROM api_keys WHERE ${SYNTH_SQL_COL} = "${SYNTH_DQUOTE_SECRET}"`;
  const multiStmt = `DELETE FROM t WHERE id = ?; const ${SYNTH_KEY_NAME} = '${SYNTH_SQL_SECRET}';`;
  const commentPrefix = `-- DELETE FROM t WHERE id = ? ${SYNTH_SQL_COL} = '${SYNTH_SQL_SECRET}'`;
  const multiline = `DELETE FROM api_keys WHERE\n  ${SYNTH_SQL_COL} = '${SYNTH_SQL_SECRET}';`;

  for (const sample of [withoutSemi, withSemi, withDoubleQuotes, multiStmt, commentPrefix, multiline]) {
    const findings = scanContentForSecrets(sample, "migrations/bad.sql");
    assert.ok(findings.length > 0, `expected finding for: ${sample}`);
    assert.equal(findings[0].rule, "hardcoded-credential");
  }

  // Pure parameterized SQL DELETE WHERE predicates must not trigger false positives.
  assert.equal(scanContentForSecrets("DELETE FROM sessions WHERE id = ?", "migrations/ok.sql").length, 0);
  assert.equal(scanContentForSecrets("DELETE FROM sessions WHERE token_id = $1", "migrations/ok.sql").length, 0);
  assert.equal(scanContentForSecrets(`DELETE FROM sessions WHERE ${SYNTH_SQL_COL} = :${SYNTH_SQL_COL}`, "migrations/ok.sql").length, 0);
  assert.equal(scanContentForSecrets(`DELETE FROM sessions WHERE ${SYNTH_SQL_COL} = '%(session_api_key_param)s'`, "migrations/ok.sql").length, 0);

  // Outside DELETE FROM ... WHERE, a quoted placeholder-like param pattern stays fail-closed.
  assert.ok(scanContentForSecrets(`const ${SYNTH_KEY_NAME} = '%(session_api_key_param)s'`, "src/bad.js").length > 0);
});

test("PR1 Fix 2: parseGitleaksVersion and runGitleaksJsonReport fail closed without leaking stdout", () => {
  // Version parsing
  assert.deepEqual(parseGitleaksVersion("8.21.2"), {
    raw: "8.21.2",
    version: "8.21.2",
    major: 8,
    readable: true,
    supportsJsonStdin: true,
  });
  assert.equal(parseGitleaksVersion("v7.6.1").supportsJsonStdin, false);
  assert.equal(parseGitleaksVersion("unknown-build").readable, false);

  // Corrupt JSON / non-JSON banner must fail closed and suppress raw stdout.
  const corruptRes = runGitleaksJsonReport(REPO_ROOT, {
    exec: () => ({ status: 0, stdout: `NOT JSON ${SYNTH_RAW_BANNER}`, stderr: "" }),
  });
  assert.equal(corruptRes.ok, false);
  assert.equal(corruptRes.engine, "gitleaks");
  assert.equal(corruptRes.errorCode, "GITLEAKS_OUTPUT_INVALID");
  assert.ok(!JSON.stringify(corruptRes).includes(SYNTH_RAW_BANNER), "must not leak raw stdout");

  // Operational exit code (e.g. 2) must fail closed with GITLEAKS_EXEC_ERROR.
  const execErrRes = runGitleaksJsonReport(REPO_ROOT, {
    exec: () => ({ status: 2, stdout: "", stderr: "config error" }),
  });
  assert.equal(execErrRes.ok, false);
  assert.equal(execErrRes.engine, "gitleaks");
  assert.equal(execErrRes.errorCode, "GITLEAKS_EXEC_ERROR");

  // Exit 1 with valid JSON findings must parse and redact secrets.
  const findingJson = JSON.stringify([
    {
      File: "src/leak.js",
      StartLine: 12,
      RuleID: "generic-api-key",
      Secret: SYNTH_SQL_SECRET,
      Match: `raw=${SYNTH_SQL_SECRET}`,
      Line: `const k = '${SYNTH_SQL_SECRET}'`,
      Description: "sensitive desc",
      SymlinkFile: "foo",
      Entropy: 4.2,
      Commit: "abc123",
      Author: "dev",
      Email: "dev@example.com",
      Message: "msg",
    },
  ]);
  const leakRes = runGitleaksJsonReport(REPO_ROOT, {
    exec: () => ({ status: 1, stdout: findingJson, stderr: "" }),
  });
  assert.equal(leakRes.ok, false);
  assert.equal(leakRes.findings.length, 1);
  assert.deepEqual(Object.keys(leakRes.findings[0]).sort(), ["file", "line", "preview", "rule"]);
  assert.ok(!JSON.stringify(leakRes).includes(SYNTH_SQL_SECRET), "raw Secret must never leak");

  // Direct parseGitleaksJsonReport also strips sensitive metadata keys.
  const parsed = parseGitleaksJsonReport(findingJson);
  assert.equal(parsed.length, 1);
  assert.deepEqual(Object.keys(parsed[0]).sort(), ["file", "line", "preview", "rule"]);
  assert.match(parsed[0].preview, /^.{0,4}\*\*\*$/);
});

test("PR1 Fix 2: secret-scan --json keeps stderr completely empty on node-regex-fallback", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-pr1-sec-stderr-"));
  try {
    writeRel(root, "src/clean.js", "export const ok = true;\n");
    const envNoGitleaks = { ...process.env, PATH: dirname(process.execPath) };
    const res = runSke(["secret-scan", root, "--json"], REPO_ROOT, envNoGitleaks);
    assert.equal(res.stderr, "", "stderr must be empty in --json mode even when falling back");
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.engine, "node-regex-fallback");
    assert.ok(Array.isArray(parsed.warnings) && parsed.warnings.length > 0);
    assert.match(parsed.warnings.join("\n"), /gitleaks not installed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PR1 Fix 3: ske check --json early error branches include schemaVersion: 1, warnings, and errors", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-pr1-check-err-"));
  try {
    const missingDir = join(root, "does-not-exist");
    const missingRes = runSke(["check", missingDir, "--json"]);
    assert.equal(missingRes.status, 2);
    const missingJson = JSON.parse(missingRes.stdout);
    assert.equal(missingJson.ok, false);
    assert.equal(missingJson.schemaVersion, 1);
    assert.ok(Array.isArray(missingJson.warnings));
    assert.ok(Array.isArray(missingJson.errors) && missingJson.errors.length > 0);

    const filePath = join(root, "not-a-dir.txt");
    writeFileSync(filePath, "hello\n", "utf8");
    const fileRes = runSke(["check", filePath, "--json"]);
    assert.equal(fileRes.status, 2);
    const fileJson = JSON.parse(fileRes.stdout);
    assert.equal(fileJson.ok, false);
    assert.equal(fileJson.schemaVersion, 1);
    assert.ok(Array.isArray(fileJson.warnings));
    assert.ok(Array.isArray(fileJson.errors) && fileJson.errors.length > 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PR1 Fix 4: testInternalPaths scans .handoff/STATE.md and .agents/skills/** while ignoring .agents/plugins/", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-pr1-paths-"));
  try {
    writeRel(root, ".handoff/STATE.md", "See docs/missing-state-ref.md for details.\n");
    writeRel(root, ".agents/skills/demo/SKILL.md", "Read scripts/missing-skill-ref.md now.\n");
    writeRel(root, ".agents/plugins/ignore/README.md", "Ignore docs/missing-plugin-ref.md completely.\n");

    const res = runSke(["check", root, "--mode", "template", "--json"]);
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.schemaVersion, 1);
    const joinedErrors = parsed.errors.join("\n");
    assert.match(joinedErrors, /Broken path reference 'docs\/missing-state-ref\.md' in \.handoff\/STATE\.md/);
    assert.match(joinedErrors, /Broken path reference 'scripts\/missing-skill-ref\.md' in \.agents\/skills\/demo\/SKILL\.md/);
    assert.doesNotMatch(joinedErrors, /missing-plugin-ref\.md/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PR1 Fix 5: canonical EXTENSION_ID_RE rejects trailing/double hyphens in both resolver and extensions.mjs", () => {
  for (const badId of ["foo-", "foo--bar", "-foo", "Foo-Bar", ""]) {
    assert.equal(EXTENSION_ID_RE.test(badId), false, `resolver regex must reject ${JSON.stringify(badId)}`);
    assert.equal(isValidPackId(badId), false, `isValidPackId must reject ${JSON.stringify(badId)}`);
    const v = validateExtensionManifest({
      schemaVersion: 1,
      id: badId,
      version: "1.0.0",
      type: "skill-pack",
    });
    assert.equal(v.ok, false, `manifest validator must reject ${JSON.stringify(badId)}`);
  }

  for (const goodId of ["foo-bar-1", "a", "core-pack", "v2-api-0"]) {
    assert.equal(EXTENSION_ID_RE.test(goodId), true, `resolver regex must accept ${JSON.stringify(goodId)}`);
    assert.equal(isValidPackId(goodId), true, `isValidPackId must accept ${JSON.stringify(goodId)}`);
  }
});
