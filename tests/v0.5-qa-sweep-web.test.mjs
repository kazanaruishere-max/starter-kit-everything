// Regression tests from QA Sweep Batch 2 (brownfield web app without root package.json).
// Covers mock/fake placeholder recognition in secret-scan and strict stale-evidence closeout.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isPlaceholderSecret, scanContentForSecrets } from "../scripts/security.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function runCmd(cmd, args, cwd) {
  return spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    timeout: 60000,
  });
}

function runSkeJson(args, cwd) {
  const res = runCmd(process.execPath, [SKE_BIN, ...args], cwd);
  assert.equal(res.stderr, "", `expected stderrBytes === 0 for ${args.join(" ")}, got: ${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.schemaVersion, 1, `expected schemaVersion === 1 for ${args.join(" ")}`);
  return { status: res.status, json: parsed };
}

function initWebBrownfieldFixture(root) {
  mkdirSync(join(root, ".vite", "deps_temp_5763bd95"), { recursive: true });
  mkdirSync(join(root, "src", "context"), { recursive: true });
  writeFileSync(join(root, ".gitignore"), ".env\n.env.*\nnode_modules/\n", "utf8");
  writeFileSync(join(root, ".vite", "deps_temp_5763bd95", "package.json"), JSON.stringify({ type: "module" }), "utf8");
  writeFileSync(
    join(root, "src", "context", "AuthContext.tsx"),
    [
      "export function loginMock() {",
      "  const mockToken = 'mock-jwt-token-for-testing';",
      "  return mockToken;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  assert.equal(runCmd("git", ["init"], root).status, 0);
  runCmd("git", ["config", "user.name", "QA Bot"], root);
  runCmd("git", ["config", "user.email", "qa@example.com"], root);
  assert.equal(runCmd("git", ["add", "-A"], root).status, 0);
  assert.equal(runCmd("git", ["commit", "-m", "qa baseline"], root).status, 0);

  // Synthetic gitignored .env (never real secrets)
  writeFileSync(join(root, ".env"), "LOCAL_QA_MODE=1\n", "utf8");
  appendFileSync(join(root, ".git", "info", "exclude"), "\nfake_node_modules/\n", "utf8");
  mkdirSync(join(root, "fake_node_modules"), { recursive: true });
  writeFileSync(join(root, "fake_node_modules", "index.js"), "module.exports = 0;\n", "utf8");
}

test("QA Batch 2: isPlaceholderSecret accepts all-vocab mock/fake placeholders and rejects non-vocab tokens", () => {
  const safePlaceholders = [
    "mock-jwt-token-for-testing",
    "fake-api-key-for-testing",
    "mock_access_token_demo",
    "fake_bearer_token_local_only",
  ];
  for (const val of safePlaceholders) {
    assert.equal(isPlaceholderSecret(val), true, `expected placeholder accepted: ${val}`);
    assert.equal(scanContentForSecrets(`const token = '${val}';\n`, "src/context/AuthContext.tsx").length, 0);
  }

  const unsafeLiterals = [
    ["mock", "jwt", "token", "a8f9" + "c2e1" + "b4d7"].join("-"),
    ["fake", "secret", "AbCd" + "1234" + "EfGh"].join("_"),
    ["mock", "prod", "k9x2" + "m7q4" + "r8"].join("-"),
  ];
  for (const val of unsafeLiterals) {
    assert.equal(isPlaceholderSecret(val), false, `expected non-placeholder rejected: ${val}`);
    const hits = scanContentForSecrets(`const token = '${val}';\n`, "src/context/AuthContext.tsx");
    assert.equal(hits.length, 1);
    assert.equal(hits[0].rule, "hardcoded-credential");
    assert.equal(JSON.stringify(hits).includes(val), false);
  }
});

test("QA Batch 2: brownfield web fixture passes init, secret-scan, guard, and strict STALE_VERIFY_EVIDENCE", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-qa-batch2-reg-"));
  try {
    initWebBrownfieldFixture(root);

    // QA-01: init detects all null commands when no root package.json exists (ignores .vite cache)
    const initRes = runSkeJson(["init", "--tier", "standard", "--mode", "local", "--json"], root);
    assert.equal(initRes.status, 0);
    assert.equal(initRes.json.ok, true);
    assert.deepEqual(initRes.json.detectedCommands, {
      test: null,
      lint: null,
      typecheck: null,
      build: null,
      verify: null,
    });
    assert.equal(runCmd("git", ["status", "--short"], root).stdout.trim(), "");

    // QA-02: secret-scan is clean on mock-jwt-token-for-testing
    const scanRes = runSkeJson(["secret-scan", ".", "--json"], root);
    assert.equal(scanRes.status, 0);
    assert.equal(scanRes.json.ok, true);
    assert.equal(scanRes.json.findings.length, 0);

    // QA-03: handoff start + verify passes with gitignored .env absent from changedFiles
    const startRes = runSkeJson(
      ["handoff", "start", "QA-01", "--title", "QA web change", "--allowed", "qa-allowed.txt", "--json"],
      root,
    );
    assert.equal(startRes.status, 0);
    assert.equal(startRes.json.ok, true);

    writeFileSync(join(root, "qa-allowed.txt"), "initial\n", "utf8");
    const cfgPath = join(root, "ske.config.json");
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    cfg.commands = { ...(cfg.commands || {}), verify: 'node -e "process.exit(0)"' };
    writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");

    const verifyOk = runSkeJson(["verify", "--json"], root);
    assert.equal(verifyOk.status, 0);
    assert.equal(verifyOk.json.ok, true);
    assert.equal(verifyOk.json.guard.ok, true);
    assert.equal(verifyOk.json.guard.changedFiles.includes(".env"), false);

    // Negative: untracked leak.pem blocked as Tier D
    writeFileSync(join(root, "leak.pem"), "SYNTHETIC PLACEHOLDER\n", "utf8");
    const verifyPem = runSkeJson(["verify", "--json"], root);
    assert.equal(verifyPem.json.guard.ok, false);
    assert.equal(verifyPem.json.guard.riskTier, "D");
    rmSync(join(root, "leak.pem"));

    // Negative: staged .env blocked as Tier D
    assert.equal(runCmd("git", ["add", "-f", ".env"], root).status, 0);
    const verifyStagedEnv = runSkeJson(["verify", "--json"], root);
    assert.equal(verifyStagedEnv.json.guard.ok, false);
    assert.equal(verifyStagedEnv.json.guard.riskTier, "D");
    assert.equal(runCmd("git", ["reset", "HEAD", ".env"], root).status, 0);

    // QA-04: fresh passing verify -> mutate allowed file -> strict done rejected STALE_VERIFY_EVIDENCE
    const verifyFresh = runSkeJson(["verify", "--json"], root);
    assert.equal(verifyFresh.status, 0);
    assert.equal(verifyFresh.json.ok, true);

    writeFileSync(join(root, "qa-allowed.txt"), "mutated after verify\n", "utf8");
    cfg.tier = "strict";
    writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
    const strictStale = runSkeJson(
      ["handoff", "done", "QA-01", "--summary", "should fail stale", "--json"],
      root,
    );
    assert.notEqual(strictStale.status, 0);
    assert.equal(strictStale.json.ok, false);
    assert.equal(strictStale.json.errorCode, "STALE_VERIFY_EVIDENCE");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
