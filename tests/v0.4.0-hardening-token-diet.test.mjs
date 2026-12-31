import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { MAX_SCAN_FILE_BYTES, parseGitleaksJsonReport, scanContentForSecrets, scanFilesForSecrets } from "../scripts/security.mjs";
import { goAdapter } from "../scripts/intel/adapters/go.mjs";
import { pythonAdapter } from "../scripts/intel/adapters/python.mjs";
import { rustAdapter } from "../scripts/intel/adapters/rust.mjs";
import { estimateTokens } from "../scripts/intel/context.mjs";
import { AGENT_FRIENDLY_MAX_BYTES, buildReviewBundle, formatReviewSummary } from "../scripts/review-bundle.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");
const HOOK_PATH = join(REPO_ROOT, "hooks/pre-commit");

// Assemble synthetic secret strings dynamically so gitleaks never flags this test file.
const SYNTH_KEY_NAME = ["api", "Key"].join("");
const SYNTH_CRED_VAL = ["synth", "_v040_secret_", "987654", "3210_ab"].join("");
const SYNTH_SQL_KEY = ["api", "_key"].join("");
const SYNTH_SQL_VAL = ["legacy", "_row_val_", "111111", "2222_zz"].join("");

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function runGit(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  return r;
}

function initGitRepo(root) {
  runGit(root, ["init", "-b", "main"]);
  runGit(root, ["config", "user.email", "test@example.com"]);
  runGit(root, ["config", "user.name", "SKE Test"]);
}

function runSke(args, cwd = REPO_ROOT, env = process.env) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8", env });
}

test("v0.4.0 secret-scan --json reports fallbackReason/warning, oversized files, and redacts gitleaks JSON findings", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v040-sec-"));
  try {
    initGitRepo(root);
    writeRel(root, "src/clean.js", "export const ok = true;\n");
    writeRel(root, "src/oversized.txt", "a".repeat(MAX_SCAN_FILE_BYTES + 32));
    writeRel(root, "src/bad.js", `const ${SYNTH_KEY_NAME} = "${SYNTH_CRED_VAL}";\n`);
    runGit(root, ["add", "."]);
    runGit(root, ["commit", "-m", "chore: fixture"]);

    const envNoGitleaks = { ...process.env, PATH: dirname(process.execPath) };
    const res = runSke(["secret-scan", root, "--json"], REPO_ROOT, envNoGitleaks);
    assert.equal(res.status, 1, "must fail closed on hardcoded credential");
    assert.ok(!res.stdout.includes(SYNTH_CRED_VAL), "raw secret must never be printed in JSON stdout");
    assert.ok(!res.stderr.includes(SYNTH_CRED_VAL), "raw secret must never be printed in stderr");

    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.engine, "node-regex-fallback");
    assert.equal(parsed.ok, false);
    assert.ok(parsed.fallbackReason && parsed.fallbackReason.includes("gitleaks"));
    assert.ok(Array.isArray(parsed.warnings) && parsed.warnings.length > 0);
    assert.equal(parsed.skippedOversizedCount, 1);
    assert.deepEqual(parsed.skippedOversized, ["src/oversized.txt"]);

    // Unit test parser for gitleaks JSON output: must always mask raw Secret field.
    const fakeGitleaksOutput = JSON.stringify([
      {
        File: "src/leak.js",
        StartLine: 7,
        RuleID: "generic-api-key",
        Secret: SYNTH_CRED_VAL,
      },
    ]);
    const normalized = parseGitleaksJsonReport(fakeGitleaksOutput);
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].file, "src/leak.js");
    assert.equal(normalized[0].line, 7);
    assert.equal(normalized[0].rule, "generic-api-key");
    assert.ok(!JSON.stringify(normalized).includes(SYNTH_CRED_VAL), "gitleaks parser must redact Secret");
    assert.match(normalized[0].preview, /^.{0,4}\*\*\*$/);

    // Direct scanFilesForSecrets oversized metadata
    const scanRes = scanFilesForSecrets(root, ["src/clean.js", "src/oversized.txt"]);
    assert.equal(scanRes.skippedOversizedCount, 1);
    assert.deepEqual(scanRes.skippedOversized, ["src/oversized.txt"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("v0.4.0 hooks/pre-commit is fail-closed when scanners are missing or strict mode lacks gitleaks", () => {
  const hookText = readFileSync(HOOK_PATH, "utf8");
  const runnerText = readFileSync(join(REPO_ROOT, "scripts/commands/pre-commit-runner.mjs"), "utf8");
  assert.match(hookText, /SKE_ALLOW_UNSCANNED_COMMIT/);
  assert.match(hookText + "\n" + runnerText, /SKE_STRICT_PRECOMMIT/);
  assert.match(hookText, /exit 1/);

  // Resolve absolute path to sh so spawnSync still launches it when env.PATH is emptied.
  let shPath = null;
  if (process.platform === "win32") {
    const whereRes = spawnSync("where", ["sh"], { encoding: "utf8" });
    if (whereRes.status === 0) {
      shPath = whereRes.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? null;
    }
    if (!shPath && existsSync("C:\\Program Files\\Git\\usr\\bin\\sh.exe")) {
      shPath = "C:\\Program Files\\Git\\usr\\bin\\sh.exe";
    }
  } else {
    const shCheck = spawnSync("sh", ["-c", "command -v sh"], { encoding: "utf8" });
    if (shCheck.status === 0) shPath = shCheck.stdout.trim() || null;
  }
  if (!shPath) return;

  const emptyBin = mkdtempSync(join(tmpdir(), "ske-v040-emptybin-"));
  try {
    // 1. Neither gitleaks nor node -> fail closed (exit 1)
    const rFail = spawnSync(shPath, [HOOK_PATH], {
      encoding: "utf8",
      env: { PATH: emptyBin },
    });
    assert.equal(rFail.status, 1, `expected exit 1 without node/gitleaks, got ${rFail.status}: ${rFail.stderr || rFail.error?.message}`);

    // 2. Explicit override allows exit 0 with warning
    const rOverride = spawnSync(shPath, [HOOK_PATH], {
      encoding: "utf8",
      env: { PATH: emptyBin, SKE_ALLOW_UNSCANNED_COMMIT: "1" },
    });
    assert.equal(rOverride.status, 0, `expected exit 0 with override: ${rOverride.stderr || rOverride.error?.message}`);
    assert.match(rOverride.stderr, /WARNING/);

    // 3. Strict mode with node but without gitleaks -> exit 1
    const rStrict = spawnSync(shPath, [HOOK_PATH], {
      encoding: "utf8",
      env: { PATH: dirname(process.execPath), SKE_STRICT_PRECOMMIT: "1" },
    });
    assert.equal(rStrict.status, 1, `expected exit 1 in strict mode without gitleaks: ${rStrict.stderr || rStrict.error?.message}`);
    assert.match(rStrict.stderr, /gitleaks is required/);
  } finally {
    rmSync(emptyBin, { recursive: true, force: true });
  }
});

test("v0.4.0 SQL_DELETE_WHERE_RE allows parameterized SQL DELETE FROM ... WHERE but catches literal/multi-statement leaks", () => {
  const paramSql = `DELETE FROM sessions WHERE ${SYNTH_SQL_KEY} = $1;`;
  assert.equal(scanContentForSecrets(paramSql, "migrations/cleanup.sql").length, 0);

  const literalSql = `DELETE FROM sessions WHERE ${SYNTH_SQL_KEY} = '${SYNTH_SQL_VAL}';`;
  assert.ok(scanContentForSecrets(literalSql, "migrations/literal_cleanup.sql").length > 0);

  const multiStmt = `DELETE FROM t WHERE k = 'x'; const ${SYNTH_KEY_NAME} = "${SYNTH_CRED_VAL}";`;
  assert.ok(scanContentForSecrets(multiStmt, "src/bad.js").length > 0);

  const inlinePrefix = `const q = "DELETE FROM t WHERE k = 1"; const ${SYNTH_KEY_NAME} = "${SYNTH_CRED_VAL}";`;
  assert.ok(scanContentForSecrets(inlinePrefix, "src/bad2.js").length > 0);
});

test("v0.4.0 ske scan invalidates incremental cache when index.json extractor version changes", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v040-scan-"));
  try {
    initGitRepo(root);
    writeRel(root, "src/util.mjs", "export function ping() { return 'pong'; }\n");
    runGit(root, ["add", "."]);
    runGit(root, ["commit", "-m", "chore: init"]);

    const first = runSke(["scan", root, "--full", "--json"]);
    assert.equal(first.status, 0, first.stderr || first.stdout);

    const indexPath = join(root, ".ske/state/index.json");
    const indexDoc = JSON.parse(readFileSync(indexPath, "utf8"));
    indexDoc.extractor = "ske-intel-scanner@0.0.1-stale";
    writeFileSync(indexPath, `${JSON.stringify(indexDoc, null, 2)}\n`, "utf8");

    const second = runSke(["scan", root, "--json"]);
    assert.equal(second.status, 0, second.stderr || second.stdout);
    const secondParsed = JSON.parse(second.stdout);
    assert.equal(secondParsed.stats.mode, "full");
    assert.match(secondParsed.stats.fallbackReason ?? "", /extractor changed/);

    const updatedIndex = JSON.parse(readFileSync(indexPath, "utf8"));
    assert.equal(updatedIndex.extractor, secondParsed.project.extractor);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("v0.4.0 polyglot adapters: Go multi-line imports, Python __all__/internal separation, Rust pub/pyfunction exports", () => {
  const goCode = [
    "package watchdog",
    'import "fmt"',
    "import (",
    '  "context" // stdlib',
    '  _ "net/http/pprof"',
    '  cfg "example.com/project/config"',
    '  . "example.com/project/asserts"',
    ")",
  ].join("\n");
  const goOut = goAdapter.extract(goCode, "watchdog/main.go");
  assert.deepEqual(goOut.imports, [
    "context",
    "example.com/project/asserts",
    "example.com/project/config",
    "fmt",
    "net/http/pprof",
  ]);

  const pyWithAll = [
    '__all__ = ["public_api"]',
    "def public_api():",
    "    pass",
    "def helper_internal():",
    "    pass",
    "def _private_fn():",
    "    pass",
    "async def _private_async():",
    "    pass",
  ].join("\n");
  const pyAllOut = pythonAdapter.extract(pyWithAll, "pkg/mod.py");
  assert.deepEqual(pyAllOut.exports, ["public_api"]);
  assert.deepEqual(pyAllOut.internalFunctions, ["_private_async", "_private_fn", "helper_internal"]);

  const pyNoAll = [
    "class Service:",
    "    pass",
    "def run_job():",
    "    pass",
    "def _secret_helper():",
    "    pass",
    "async def fetch_data():",
    "    pass",
  ].join("\n");
  const pyNoAllOut = pythonAdapter.extract(pyNoAll, "pkg/service.py");
  assert.deepEqual(pyNoAllOut.exports, ["Service", "fetch_data", "run_job"]);
  assert.deepEqual(pyNoAllOut.internalFunctions, ["_secret_helper"]);

  const rustCode = [
    "pub mod engine;",
    "pub fn compute_score() -> i32 { 1 }",
    "pub struct RiskState { pub ok: bool }",
    "pub enum Mode { Safe }",
    "pub trait Gate {}",
    "#[pyfunction]",
    "fn bridge_call() -> bool { true }",
    "fn private_helper() {}",
  ].join("\n");
  const rustOut = rustAdapter.extract(rustCode, "src/lib.rs");
  assert.deepEqual(rustOut.imports, ["mod:engine"]);
  assert.deepEqual(rustOut.exports, ["Gate", "Mode", "RiskState", "bridge_call", "compute_score", "engine"]);
});

test("v0.4.0 estimateTokens consistency, capabilities JSON envelope, and review-bundle large-bundle warning", () => {
  assert.equal(estimateTokens("123456"), Math.round(6 / 4));

  const emptyDir = mkdtempSync(join(tmpdir(), "ske-v040-caps-"));
  try {
    const missingCaps = runSke(["capabilities", "--root", emptyDir, "--json"]);
    assert.equal(missingCaps.status, 0, missingCaps.stderr || missingCaps.stdout);
    const missingParsed = JSON.parse(missingCaps.stdout);
    assert.equal(missingParsed.ok, true);
    assert.equal(missingParsed.schemaVersion, 1);
    assert.ok(Array.isArray(missingParsed.warnings));
    assert.ok(Array.isArray(missingParsed.errors));
  } finally {
    rmSync(emptyDir, { recursive: true, force: true });
  }

  const repoCaps = runSke(["capabilities", "--root", REPO_ROOT, "--json"]);
  assert.equal(repoCaps.status, 0, repoCaps.stderr || repoCaps.stdout);
  const repoCapsParsed = JSON.parse(repoCaps.stdout);
  assert.equal(repoCapsParsed.ok, true);
  assert.equal(repoCapsParsed.schemaVersion, 1);
  assert.ok(Array.isArray(repoCapsParsed.warnings));
  assert.ok(Array.isArray(repoCapsParsed.errors));

  // Verify review-bundle flags bundles exceeding AGENT_FRIENDLY_MAX_BYTES without breaking schema.
  const reviewRepo = mkdtempSync(join(tmpdir(), "ske-v040-rev-"));
  try {
    initGitRepo(reviewRepo);
    writeRel(reviewRepo, "README.md", "# Demo\n");
    runGit(reviewRepo, ["add", "."]);
    runGit(reviewRepo, ["commit", "-m", "chore: init"]);
    writeRel(reviewRepo, "src/big.js", `export const DATA = "${"x".repeat(AGENT_FRIENDLY_MAX_BYTES + 2048)}";\n`);
    const res = buildReviewBundle(reviewRepo, { diffSpec: "HEAD" });
    assert.equal(res.ok, true, res.error);
    assert.ok(
      res.bundle.limitations.some((l) => String(l).includes("LARGE_BUNDLE_WARNING")),
      "expected LARGE_BUNDLE_WARNING in bundle.limitations",
    );
    const summary = formatReviewSummary(res.bundle);
    assert.match(summary, /WARNING: bundle exceeds agent-friendly/);
  } finally {
    rmSync(reviewRepo, { recursive: true, force: true });
  }
});

test("v0.4.0 quality-preserving token diet stays well below 1650 with zero broken lazy-load pointers", () => {
  const files = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  let total = 0;
  for (const rel of files) {
    total += estimateTokens(readFileSync(join(REPO_ROOT, rel), "utf8"));
  }
  assert.ok(total <= 1200, `Expected token diet total <= 1200, got ${total}`);
  assert.ok(total < 1650, `Expected token diet below v0.3.2 baseline 1650, got ${total}`);

  // Verify all file/dir pointers referenced by core-instructions.json exist in repo.
  const pointers = [
    "docs/references",
    "docs/project/diagram-template.md",
    "docs/project/adr-stack-template.md",
    "VERIFY.md",
    ".handoff/STATE.md",
  ];
  for (const rel of pointers) {
    assert.equal(existsSync(join(REPO_ROOT, rel)), true, `Broken pointer in core instructions: ${rel}`);
  }
});
