// Regression tests for field-test stabilization (AETERNA & SafeWallet findings):
// 1. Zero-write default `ske adopt` + opt-in `--persist` + `.opencode` skip.
// 2. Shared SKIP_DIRS in `ske detect` (skips `.worktrees` and `.opencode`).
// 3. Git-aware `secret-scan` (skips gitignored, catches untracked), binary-before-oversized,
//    value-only `isPlaceholderSecret` refinement (no variable-name allowlisting), and SQL safety.
// 4. `audit` stale `.ske/` snapshot detection (zero-write), independent `sampleOrphans` quota,
//    and conservative `hardcoded_loopback` suppression (startsWith, Python docstring, CLI help).
// 5. Always-loaded core files +0 bytes changed and `ske check` token budget <= 1200.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { auditProject, isDefensiveLoopbackGuard, summarizeAuditResult } from "../scripts/intel/audit.mjs";
import { isPlaceholderSecret, MAX_SCAN_FILE_BYTES, scanContentForSecrets, scanFilesForSecrets } from "../scripts/security.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function initGitRepo(root) {
  git(root, ["init", "-b", "main", "-q"]);
  git(root, ["config", "user.email", "test@example.com"]);
  git(root, ["config", "user.name", "SKE Test"]);
}

function runSke(args, { cwd = REPO_ROOT, env = process.env } = {}) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], { cwd, env, encoding: "utf8" });
}

test("Fix 1: adopt is zero-write by default, supports --persist, and skips .opencode", () => {
  const root = makeTempDir("ske-ft-adopt-");
  try {
    initGitRepo(root);
    writeRel(root, "pyproject.toml", '[project]\nname = "demo"\nversion = "0.1.0"\n');
    writeRel(root, "src/app.py", "def run():\n    return 1\n");
    writeRel(root, ".opencode/package.json", JSON.stringify({ dependencies: { "@opencode-ai/plugin": "1.0.0" } }));
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "init"]);

    const defaultRes = runSke(["adopt", root, "--json"]);
    assert.equal(defaultRes.status, 0, defaultRes.stderr || defaultRes.stdout);
    const defaultReport = JSON.parse(defaultRes.stdout);
    assert.equal(defaultReport.ok, true);
    assert.equal(defaultReport.readOnly, true);
    assert.equal(defaultReport.cacheWritten, null);
    assert.equal(existsSync(join(root, ".ske")), false, "default adopt must not create .ske/");
    assert.ok(
      !defaultReport.summary.manifests.some((m) => m.path.includes(".opencode")),
      "adopt must ignore .opencode/package.json",
    );

    const textRes = runSke(["adopt", root]);
    assert.equal(textRes.status, 0, textRes.stderr || textRes.stdout);
    assert.match(textRes.stdout, /no cache written/);
    assert.equal(existsSync(join(root, ".ske")), false);

    const persistRes = runSke(["adopt", root, "--persist", "--json"]);
    assert.equal(persistRes.status, 0, persistRes.stderr || persistRes.stdout);
    const persistReport = JSON.parse(persistRes.stdout);
    assert.equal(persistReport.ok, true);
    assert.equal(persistReport.readOnly, false);
    assert.equal(persistReport.cacheWritten, ".ske/");
    assert.equal(existsSync(join(root, ".ske/state/project.json")), true, "--persist must create .ske/");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 2: detect reuses shared SKIP_DIRS and skips .worktrees and .opencode", () => {
  const root = makeTempDir("ske-ft-detect-");
  try {
    writeRel(root, "engine/watchdog/go.mod", "module example.com/watchdog\n\ngo 1.22\n");
    writeRel(root, ".worktrees/wt1/go.mod", "module example.com/wt1\n\ngo 1.22\n");
    writeRel(root, ".opencode/package.json", JSON.stringify({ name: "opencode-local" }));

    const res = runSke(["detect", root, "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const parsed = JSON.parse(res.stdout);
    const paths = parsed.subProjects.map((sp) => sp.path);
    assert.deepEqual(paths, ["engine/watchdog"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 3: secret-scan respects .gitignore by default, still catches untracked leaks, and supports --include-ignored", () => {
  const root = makeTempDir("ske-ft-sec-git-");
  const pathWithoutGitleaks = (process.env.PATH || "")
    .split(delimiter)
    .filter((dir) => dir && !existsSync(join(dir, "gitleaks")) && !existsSync(join(dir, "gitleaks.exe")))
    .join(delimiter);
  const envNoGitleaks = { ...process.env, PATH: pathWithoutGitleaks };
  try {
    initGitRepo(root);
    // Assemble synthetic secrets dynamically at runtime.
    const synthEnvSecret = ["env", "Secret", "Token", "9a8b", "7c6d", "5e4f"].join("");
    const synthScratchSecret = ["scratch", "Live", "Key", "1z2y", "3x4w", "5v6u"].join("");

    writeRel(root, ".gitignore", ".env\ndata/\n");
    writeRel(root, "src/index.js", "export const ok = true;\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "init"]);

    writeRel(root, ".env", `API_TOKEN="${synthEnvSecret}"\n`);
    writeRel(root, "data/big.csv", "a,b,c\n".repeat(120000));
    writeRel(root, "scratch/leak.mjs", `const token = "${synthScratchSecret}";\n`);

    const defaultRes = runSke(["secret-scan", root, "--json"], { env: envNoGitleaks });
    assert.equal(defaultRes.status, 1, "untracked non-ignored secret must fail closed");
    assert.equal(Buffer.byteLength(defaultRes.stderr, "utf8"), 0);
    assert.equal(defaultRes.stdout.includes(synthEnvSecret), false);
    assert.equal(defaultRes.stdout.includes(synthScratchSecret), false);

    const parsedDefault = JSON.parse(defaultRes.stdout);
    assert.equal(parsedDefault.schemaVersion, 1);
    assert.equal(parsedDefault.skippedOversizedCount, 0, "gitignored data/big.csv must not be scanned by default");
    const filesDefault = parsedDefault.findings.map((f) => f.file);
    assert.deepEqual(filesDefault, ["scratch/leak.mjs"]);
    assert.equal(parsedDefault.findings[0].gitStatus, "untracked");

    const ignoredRes = runSke(["secret-scan", root, "--include-ignored", "--json"], { env: envNoGitleaks });
    assert.equal(ignoredRes.status, 1);
    assert.equal(Buffer.byteLength(ignoredRes.stderr, "utf8"), 0);
    const parsedIgnored = JSON.parse(ignoredRes.stdout);
    const filesIgnored = parsedIgnored.findings.map((f) => f.file);
    assert.ok(filesIgnored.includes(".env"), "--include-ignored must scan .env");
    assert.ok(filesIgnored.includes("scratch/leak.mjs"));
    assert.equal(parsedIgnored.skippedOversizedCount, 1, "data/big.csv should count as oversized when --include-ignored");
    assert.equal(ignoredRes.stdout.includes(synthEnvSecret), false);
    assert.equal(ignoredRes.stdout.includes(synthScratchSecret), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 3: binary files > 512 KB are classified as binary, not skippedOversized text", () => {
  const root = makeTempDir("ske-ft-bin-");
  try {
    const bigBytes = MAX_SCAN_FILE_BYTES + 2048;
    const pngBuf = Buffer.alloc(bigBytes, 0x41);
    pngBuf[0] = 0x89;
    pngBuf[1] = 0x50;
    const nullBinBuf = Buffer.alloc(bigBytes, 0x42);
    nullBinBuf[16] = 0x00;

    writeRel(root, "assets/hero.png", pngBuf);
    writeRel(root, "assets/blob.dat", nullBinBuf);
    writeRel(root, "reports/huge.html", "<html>" + "x".repeat(bigBytes) + "</html>");
    writeRel(root, "src/ok.js", "export const v = 1;\n");

    const res = scanFilesForSecrets(root, [
      "assets/hero.png",
      "assets/blob.dat",
      "reports/huge.html",
      "src/ok.js",
    ]);
    assert.equal(res.ok, true);
    assert.equal(res.scannedFiles, 1);
    assert.equal(res.skippedBinaryCount, 2);
    assert.equal(res.skippedOversizedCount, 1);
    assert.deepEqual(res.skippedOversized, ["reports/huge.html"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 3: value-only isPlaceholderSecret accepts generic placeholders and rejects realistic tokens on any var name", () => {
  const genericPlaceholders = [
    "your_bot_token_here",
    "replace_with_your_password",
    "<api_key_placeholder>",
    "change_me_before_deploy",
    "example_webhook_signing_secret",
    "xxxxxxxxxxxxxxxx",
    "paste_your_account_token_here",
  ];
  for (const val of genericPlaceholders) {
    assert.equal(isPlaceholderSecret(val), true, `expected generic placeholder accepted: ${val}`);
  }

  // Variable names must NEVER be allowlisted; realistic tokens must still trigger findings.
  const realisticTokens = [
    { varName: "TELEGRAM_BOT_TOKEN", value: ["7123456789", ":", "AAH", "x9K2mP7qR4tV8wZ3yN6bC"].join("") },
    { varName: "OANDA_API_TOKEN", value: ["a1b2c3d4e5f6", "0987654321", "-", "fedcba9876543210"].join("") },
    { varName: "FRED_API_KEY", value: ["c4d5e6f7a8b9", "0123456789", "ab12cd34ef"].join("") },
    { varName: "EXNESS_MT5_PASSWORD", value: ["Tr4d3", "Live!", "98765", "QxZr"].join("") },
  ];
  for (const { varName, value } of realisticTokens) {
    assert.equal(isPlaceholderSecret(value), false, `must reject realistic token for ${varName}`);
    const hits = scanContentForSecrets(`${varName}="${value}"\n`, ".env.example");
    assert.equal(hits.length, 1, `expected secret finding for ${varName}`);
    assert.equal(hits[0].rule, "hardcoded-credential");
    assert.equal(JSON.stringify(hits).includes(value), false);
  }

  // SQL DELETE WHERE bypass guard from v0.4.0 remains strict.
  const disguisedSqlVal = ["s", "k", "_", "AbCd1234EfGh5678", "_example"].join("");
  const sqlHits = scanContentForSecrets(`DELETE FROM api_keys WHERE api_key = '${disguisedSqlVal}';\n`, "mig.sql");
  assert.equal(sqlHits.length, 1);
  assert.equal(sqlHits[0].rule, "hardcoded-credential");
});

test("Fix 4: audit detects stale pre-v0.4.0 .ske/ snapshot without writing, gives sampleOrphans own quota, and suppresses conservative loopback FPs", () => {
  const root = makeTempDir("ske-ft-audit-");
  try {
    initGitRepo(root);
    writeRel(root, "package.json", JSON.stringify({ name: "audit-ft", version: "1.0.0", type: "module" }));
    // Write >= 10 trap lines and >= 1 orphan file.
    const lh = ["local", "host"].join("");
    const ip = ["127.0", ".0.1"].join("");
    const trapLines = [];
    for (let i = 0; i < 12; i += 1) {
      trapLines.push(`export const ep${i} = "http://${lh}:900${i}/api";`);
    }
    writeRel(root, "src/index.mjs", trapLines.join("\n") + "\n");
    writeRel(root, "src/orphan_one.mjs", "export const x = 1;\n");
    writeRel(root, "src/orphan_two.mjs", "export const y = 2;\n");

    // Python docstring + active IPC URL
    writeRel(
      root,
      "pkg/ipc.py",
      [
        "def resolve():",
        `    """Resolve IPC URL defaulting to ${ip}:20129."""`,
        `    return "http://${lh}:8080/api"`,
        "",
      ].join("\n"),
    );

    // Go CLI help text vs active URL
    writeRel(
      root,
      "watchdog/main.go",
      [
        "package main",
        'import "flag"',
        "func main() {",
        `    var bind string`,
        `    flag.StringVar(&bind, "bind", "", "IPC bind address (${lh} only)")`,
        "}",
      ].join("\n"),
    );

    git(root, ["add", "."]);
    git(root, ["commit", "-m", "init"]);

    // Plant a stale pre-v0.4.0 snapshot lacking `extractor`.
    const staleProject = JSON.stringify({ schemaVersion: 1, headCommit: "0000000", fileCount: 0, languages: {} }, null, 2);
    const staleIndex = JSON.stringify({ schemaVersion: 1, headCommit: "0000000", fileCount: 0, files: {} }, null, 2);
    writeRel(root, ".ske/state/project.json", staleProject);
    writeRel(root, ".ske/state/index.json", staleIndex);
    writeRel(root, ".ske/memory/project-facts.jsonl", "");

    const audit = auditProject(root);
    assert.equal(audit.staleSnapshotDetected, true);
    assert.equal(audit.scanned, true);
    assert.ok(audit.warnings?.some((w) => w.includes("Stale .ske/ snapshot")));
    // Must remain zero-write against .ske/.
    assert.equal(readFileSync(join(root, ".ske/state/project.json"), "utf8"), staleProject);
    assert.equal(readFileSync(join(root, ".ske/state/index.json"), "utf8"), staleIndex);

    // sampleOrphans gets its own quota even when sampleFindings hits 10.
    const summary = summarizeAuditResult(audit);
    assert.equal(summary.sampleFindings.length, 10);
    assert.ok(summary.sampleOrphans.length > 0, "sampleOrphans must not be starved by sampleFindings");
    assert.ok(summary.sampleOrphans.some((o) => o.file === "src/orphan_one.mjs"));

    // Conservative loopback guard checks.
    assert.equal(isDefensiveLoopbackGuard(`if (!host.startsWith("${lh}")) return false;`), true);
    assert.equal(isDefensiveLoopbackGuard(`if (origin.includes("${ip}")) return null;`), true);
    assert.equal(isDefensiveLoopbackGuard(`flag.StringVar(&bind, "bind", "", "IPC (${lh} only)")`), true);
    assert.equal(isDefensiveLoopbackGuard(`const url = "http://${lh}:8080/api";`), false);

    // Docstring line ignored, active URL line 3 still caught.
    const pyLoopbacks = audit.findings.filter((f) => f.kind === "hardcoded_loopback" && f.file === "pkg/ipc.py");
    assert.equal(pyLoopbacks.length, 1);
    assert.equal(pyLoopbacks[0].line, 3);

    // Go flag help text ignored.
    const goLoopbacks = audit.findings.filter((f) => f.kind === "hardcoded_loopback" && f.file === "watchdog/main.go");
    assert.equal(goLoopbacks.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("always-loaded core files remain +0 bytes changed and ske check budget <= 1200", () => {
  const coreFiles = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", "templates/core-instructions.json"];
  const baseRef = ["origin/main", "main"].find((ref) =>
    spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: REPO_ROOT, encoding: "utf8" }).status === 0,
  );

  if (baseRef) {
    const diff = spawnSync("git", ["diff", baseRef, "--", ...coreFiles], { cwd: REPO_ROOT, encoding: "utf8" });
    assert.equal(diff.status, 0, diff.stderr);
    assert.equal(diff.stdout, "", `core files modified vs ${baseRef}`);
  } else {
    const status = spawnSync("git", ["status", "--short", "--", ...coreFiles], { cwd: REPO_ROOT, encoding: "utf8" });
    assert.equal(status.status, 0, status.stderr);
    assert.equal(status.stdout.trim(), "", "core files modified in working tree");
  }

  const chk = runSke(["check"]);
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  const m = chk.stdout.match(/budget:\s*total\s*~(\d+)\s*\/\s*2000\s*tokens/);
  assert.ok(m, `missing token budget line in:\n${chk.stdout}`);
  const tokens = Number.parseInt(m[1], 10);
  assert.ok(tokens > 0 && tokens <= 1200, `expected 0 < tokens <= 1200, got ${tokens}`);
});
