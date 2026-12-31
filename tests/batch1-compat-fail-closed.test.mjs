// Regression tests for Batch 1:
// 1. .next/standalone/package.json ignored by SKIP_DIRS and adopt.
// 2. Cross-OS Node pre-commit runner (clean pass vs fail-closed on synthetic secret).
// 3. Fail-closed team CI template (project-verify placeholder and SKE_CLI_PATH).
// 4. Node 18/20/22 matrix + actions/setup-node in ci.yml and ci-macos.yml.
// 5. SCANNER_EXTRACTOR matches package.json (0.4.1) and detects stale 0.4.0 snapshots.
// 6. Protected core files untouched (+0 bytes) and token budget <= 1200.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { runPreCommitHook } from "../scripts/commands/pre-commit-runner.mjs";
import { adoptProject } from "../scripts/intel/adopt.mjs";
import { auditProject } from "../scripts/intel/audit.mjs";
import { isIgnoredPath, SKIP_DIRS } from "../scripts/intel/files.mjs";
import { SCANNER_EXTRACTOR } from "../scripts/intel/scanner.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");
const RUNNER_BIN = join(REPO_ROOT, "scripts", "commands", "pre-commit-runner.mjs");

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function gitInit(root) {
  const init = spawnSync("git", ["init", "-b", "main", "-q"], { cwd: root, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: root });
  spawnSync("git", ["config", "user.name", "Test User"], { cwd: root });
}

test("Batch 1.1: .next/standalone/package.json is ignored by SKIP_DIRS and adopt", () => {
  assert.equal(SKIP_DIRS.has(".next"), true, "SKIP_DIRS must contain '.next'");
  assert.equal(isIgnoredPath(".next/standalone/package.json"), true);

  const root = makeTempDir("ske-batch1-next-");
  try {
    gitInit(root);
    writeRel(root, "package.json", JSON.stringify({ name: "demo-app", dependencies: { next: "15.0.0" } }, null, 2));
    writeRel(
      root,
      ".next/standalone/package.json",
      JSON.stringify({ name: "demo-standalone", dependencies: { openai: "4.0.0" } }, null, 2),
    );
    writeRel(root, "src/index.js", "export const ok = true;\n");

    const res = adoptProject(root, { persist: false });
    assert.equal(res.ok, true);
    const manifestPaths = res.summary.manifests.map((m) => m.path);
    assert.ok(manifestPaths.includes("package.json"), "root package.json must be discovered");
    assert.ok(
      !manifestPaths.some((p) => p.includes(".next")),
      `expected .next manifests to be skipped, got: ${manifestPaths.join(", ")}`,
    );
    assert.equal(res.aiLlmAdvisory ?? null, null, "dependencies inside .next/standalone must not trigger AI advisory");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Batch 1.2: Node pre-commit runner passes clean staged files and blocks synthetic secret fail-closed", () => {
  const root = makeTempDir("ske-batch1-runner-");
  try {
    gitInit(root);

    // 1. Clean staged file -> exit 0 (using regex fallback, no gitleaks needed)
    writeRel(root, "clean.txt", "hello world\n");
    assert.equal(spawnSync("git", ["add", "clean.txt"], { cwd: root }).status, 0);
    const cleanCode = runPreCommitHook({
      cwd: root,
      env: { ...process.env, SKE_STRICT_PRECOMMIT: "0", CI: "" },
      hasGitleaks: false,
      error: () => {},
    });
    assert.equal(cleanCode, 0, "clean staged file must pass pre-commit runner");

    // 2. Staged file with dynamically assembled synthetic AWS-like prefix/key pattern -> exit 1
    // Assembled from short low-entropy fragments so gitleaks does not flag this test file.
    const synthPrefix = ["A", "K", "I", "A"].join("");
    const synthBody = ["1234", "5678", "90AB", "CDEF"].join("");
    const synthValue = synthPrefix + synthBody;
    writeRel(root, "leak.env", `${["AWS", "ACCESS", "KEY", "ID"].join("_")}=${synthValue}\n`);
    assert.equal(spawnSync("git", ["add", "leak.env"], { cwd: root }).status, 0);

    const leakRun = spawnSync(process.execPath, [RUNNER_BIN], {
      cwd: root,
      env: { PATH: dirname(process.execPath), SKE_STRICT_PRECOMMIT: "0", CI: "" },
      encoding: "utf8",
    });
    assert.notEqual(leakRun.status, 0, "runner must fail closed on staged synthetic secret");

    // 3. Strict mode without gitleaks -> exit 1
    const strictMsgs = [];
    const strictCode = runPreCommitHook({
      cwd: root,
      env: { ...process.env, SKE_STRICT_PRECOMMIT: "1" },
      hasGitleaks: false,
      error: (m) => strictMsgs.push(m),
    });
    assert.equal(strictCode, 1, "strict mode without gitleaks must exit 1");
    assert.ok(strictMsgs.some((m) => m.includes("gitleaks is required")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Batch 1.3: ske-ci-team.yml is fail-closed for both project-verify placeholder and SKE_CLI_PATH", () => {
  const teamCi = readFileSync(join(REPO_ROOT, "templates/ci/ske-ci-team.yml"), "utf8");
  assert.match(teamCi, /Project verification \(placeholder\)[\s\S]*::error::[\s\S]*exit 1/);
  assert.doesNotMatch(teamCi, /Project verification \(placeholder\)[\s\S]*::warning::/);
  assert.match(teamCi, /::error::[^\n]*SKE_CLI_PATH/);
  assert.doesNotMatch(teamCi, /::warning::[^\n]*SKE_CLI_PATH/);
});

test("Batch 1.4: ci.yml and ci-macos.yml cover Node 18, 20, and 22 with pinned actions/setup-node", () => {
  const ciText = readFileSync(join(REPO_ROOT, ".github/workflows/ci.yml"), "utf8");
  assert.match(ciText, /actions\/setup-node@[0-9a-f]{40}/, "ci.yml must pin actions/setup-node to a 40-char SHA");
  // Keep ske-check check names stable for branch protection while testing Node 18 and 22 in a sibling matrix.
  assert.match(ciText, /node-version:\s*"20"/, "ci.yml ske-check must run Node 20 with stable check names");
  assert.match(ciText, /node-version:\s*\[18,\s*22\]/, "ci.yml ske-check-node-matrix must cover Node [18, 22]");
  assert.match(ciText, /node-version:\s*\$\{\{\s*matrix\.node-version\s*\}\}/, "ci.yml must pass matrix.node-version to setup-node");

  const macText = readFileSync(join(REPO_ROOT, ".github/workflows/ci-macos.yml"), "utf8");
  assert.match(macText, /actions\/setup-node@[0-9a-f]{40}/, "ci-macos.yml must pin actions/setup-node to a 40-char SHA");
  assert.match(macText, /node-version:\s*\[18,\s*20,\s*22\]/, "ci-macos.yml must define node-version matrix [18, 20, 22]");
  assert.match(macText, /node-version:\s*\$\{\{\s*matrix\.node-version\s*\}\}/, "ci-macos.yml must pass matrix.node-version to setup-node");
});

test("Batch 1.5: SCANNER_EXTRACTOR matches package.json 0.4.1 and stale 0.4.0 snapshot triggers rescan in audit", () => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.4.1");
  assert.equal(SCANNER_EXTRACTOR, `ske-intel-scanner@${pkg.version}`);

  const root = makeTempDir("ske-batch1-stale-");
  try {
    gitInit(root);
    writeRel(root, "src/app.mjs", "export function run() { return 1; }\n");
    writeRel(
      root,
      ".ske/state/project.json",
      JSON.stringify({ schemaVersion: 1, extractor: "ske-intel-scanner@0.4.0", headCommit: "0000000", fileCount: 0, languages: {} }, null, 2),
    );
    writeRel(
      root,
      ".ske/state/index.json",
      JSON.stringify({ schemaVersion: 1, extractor: "ske-intel-scanner@0.4.0", headCommit: "0000000", fileCount: 0, files: {} }, null, 2),
    );
    writeRel(root, ".ske/memory/project-facts.jsonl", "");

    const audit = auditProject(root);
    assert.equal(audit.staleSnapshotDetected, true, "0.4.0 snapshot must be flagged stale against 0.4.1 extractor");
    assert.equal(audit.scanned, true, "stale 0.4.0 snapshot must trigger in-memory rescan");
    assert.ok(audit.warnings?.some((w) => w.includes("Stale .ske/ snapshot") && w.includes("0.4.0")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Batch 1.6: protected core files have +0 bytes changed and ske check budget <= 1200", () => {
  const coreFiles = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", "templates/core-instructions.json"];
  const diff = spawnSync("git", ["diff", "origin/main", "--", ...coreFiles], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  assert.equal(diff.status, 0, diff.stderr);
  assert.equal(diff.stdout, "", "protected core files must have +0 bytes changed vs origin/main");

  const chk = spawnSync(process.execPath, [SKE_BIN, "check"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  const m = chk.stdout.match(/budget:\s*total\s*~(\d+)\s*\/\s*2000\s*tokens/);
  assert.ok(m, `missing budget line in:\n${chk.stdout}`);
  const total = Number.parseInt(m[1], 10);
  assert.ok(total <= 1200, `expected total <= 1200 tokens, got ${total}`);
});
