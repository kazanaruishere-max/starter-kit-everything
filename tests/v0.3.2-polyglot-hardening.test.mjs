import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");
const PKG_VERSION = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")).version;

// Assemble synthetic values dynamically so gitleaks never flags this test file.
const SYNTH_KEY_NAME = ["api", "Key"].join("");
const SYNTH_CRED_VAL = ["synth", "etic_poly_", "246810", "1214_xy"].join("");
const SYNTH_SQL_KEY = ["api", "_key"].join("");
const SYNTH_SQL_VAL = ["legacy", "_row_val_", "000000", "2222_zz"].join("");

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function runGit(cwd, args) {
  const res = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  return res;
}

function initGitRepo(root) {
  runGit(root, ["init"]);
  runGit(root, ["config", "user.email", "test@example.com"]);
  runGit(root, ["config", "user.name", "SKE Test"]);
}

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8" });
}

test("Fix 1: context filters Python stdlib noise and balances polyglot results across Python, Rust, and Go", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v032-ctx-"));
  try {
    initGitRepo(root);
    writeRel(
      root,
      "python/regime_classifier.py",
      [
        "from __future__ import annotations",
        "import collections",
        "from collections.abc import Iterable",
        "import dataclasses",
        "import datetime",
        "import decimal",
        "import logging",
        "import math",
        "import typing",
        "import json",
        "import os",
        "import pathlib",
        "import sys",
        "",
        "def classify_risk_regime(values: Iterable[float]) -> str:",
        "    return 'neutral'",
        "",
      ].join("\n"),
    );
    writeRel(
      root,
      "rust/risk_bridge.rs",
      [
        "mod engine;",
        "pub fn check_risk_invariant() -> bool { true }",
        "",
      ].join("\n"),
    );
    writeRel(
      root,
      "rust/engine.rs",
      "pub fn regime_engine() {}\n",
    );
    writeRel(
      root,
      "go/watchdog/risk_gate.go",
      [
        "package main",
        'import "fmt"',
        "func main() { fmt.Println(\"ok\") }",
        "",
      ].join("\n"),
    );
    runGit(root, ["add", "."]);
    runGit(root, ["commit", "-m", "chore: polyglot fixture"]);

    const scanRes = runSke(["scan", root]);
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);

    const ctxRes = runSke([
      "context",
      "--root",
      root,
      "--task",
      "regime classifier risk invariant bridge python rust go",
      "--budget",
      "1500",
      "--json",
    ]);
    assert.equal(ctxRes.status, 0, ctxRes.stderr || ctxRes.stdout);
    const parsed = JSON.parse(ctxRes.stdout);

    const directFacts = parsed.facts.filter((f) => f._reason === "direct_match");
    const stdlibDirect = directFacts.filter(
      (f) => f.type === "import" && f.value?.language === "python",
    );
    assert.equal(
      stdlibDirect.length,
      0,
      `expected 0 Python stdlib import noise facts, got ${JSON.stringify(stdlibDirect.map((f) => f.id))}`,
    );

    const langs = new Set(directFacts.map((f) => f.value?.language ?? f.provenance?.filePath?.split(".").pop()));
    assert.ok(langs.has("python") || langs.has("py"), "must include Python fact");
    assert.ok(langs.has("rust") || langs.has("rs"), "must include Rust fact");
    assert.ok(langs.has("go"), "must include Go fact");

    // Single-language query remains backward-compatible and finds relevant Python module/symbol.
    const pyOnly = runSke([
      "context",
      "--root",
      root,
      "--task",
      "classify_risk_regime",
      "--budget",
      "1000",
      "--json",
    ]);
    assert.equal(pyOnly.status, 0, pyOnly.stderr || pyOnly.stdout);
    const pyParsed = JSON.parse(pyOnly.stdout);
    assert.ok(pyParsed.facts.some((f) => f.provenance?.filePath === "python/regime_classifier.py"));

    // Explicit stdlib query still matches that stdlib import fact.
    const loggingQuery = runSke([
      "context",
      "--root",
      root,
      "--task",
      "logging",
      "--budget",
      "1000",
      "--json",
    ]);
    assert.equal(loggingQuery.status, 0, loggingQuery.stderr || loggingQuery.stdout);
    const logParsed = JSON.parse(loggingQuery.stdout);
    assert.ok(logParsed.facts.some((f) => f.type === "import" && f.value?.to === "logging"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 2: audit handles Rust crate/mod/PyO3, Go same-package, and Python __main__ while keeping real orphans", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v032-audit-"));
  try {
    // Rust crate + mod + PyO3 bindings + truly unused file
    writeRel(root, "rust/Cargo.toml", '[package]\nname = "core"\nversion = "0.1.0"\n');
    writeRel(root, "rust/src/lib.rs", "pub mod engine;\npub mod py_bindings;\n");
    writeRel(root, "rust/src/engine.rs", "pub fn run() {}\n");
    writeRel(root, "rust/src/py_bindings.rs", "#[pyfunction]\npub fn bridge() {}\n");
    writeRel(root, "rust/src/dead_mod.rs", "pub fn never_used() {}\n");

    // Go same-package main + sibling vs isolated unused non-main package
    writeRel(root, "watchdog/go.mod", "module example.com/watchdog\n\ngo 1.22\n");
    writeRel(root, "watchdog/main.go", "package main\nfunc main() { runGate() }\n");
    writeRel(root, "watchdog/gate.go", "package main\nfunc runGate() {}\n");
    writeRel(root, "isolated/orphan.go", "package orphanpkg\nfunc Unused() {}\n");

    // Python runnable CLI script vs special file vs unreferenced module
    writeRel(root, "scripts/cli_tool.py", 'def run():\n    pass\n\nif __name__ == "__main__":\n    run()\n');
    writeRel(root, "pkg/__init__.py", "");
    writeRel(root, "pkg/unreferenced.py", "def helper():\n    return 1\n");

    // Active loopback IPC URL must still be reported as hardcoded_loopback.
    const ip = ["127.0", ".0.1"].join("");
    writeRel(root, "pkg/ipc.py", `IPC_URL = "http://${ip}:20129/status"\n`);

    const auditRes = runSke(["audit", root, "--json"]);
    assert.equal(auditRes.status, 0, auditRes.stderr || auditRes.stdout);
    const parsed = JSON.parse(auditRes.stdout);
    const orphans = parsed.orphanCandidates.map((c) => c.file);

    // Rust assertions
    assert.ok(!orphans.includes("rust/src/lib.rs"), "lib.rs must not be orphan");
    assert.ok(!orphans.includes("rust/src/engine.rs"), "mod engine; target must not be orphan");
    assert.ok(!orphans.includes("rust/src/py_bindings.rs"), "PyO3 file must not be orphan");
    assert.ok(orphans.includes("rust/src/dead_mod.rs"), "unreferenced Rust module must remain orphan");

    // Go assertions
    assert.ok(!orphans.includes("watchdog/main.go"), "main.go must not be orphan");
    assert.ok(!orphans.includes("watchdog/gate.go"), "same-package sibling with main.go must not be orphan");
    assert.ok(orphans.includes("isolated/orphan.go"), "isolated non-main Go file must remain orphan");

    // Python assertions
    assert.ok(!orphans.includes("scripts/cli_tool.py"), "if __name__ == '__main__' script must not be orphan");
    assert.ok(!orphans.includes("pkg/__init__.py"), "__init__.py must not be orphan");
    assert.ok(orphans.includes("pkg/unreferenced.py"), "unreferenced Python module must remain orphan");

    // Active loopback must remain visible.
    assert.ok(
      parsed.findings.some((f) => f.kind === "hardcoded_loopback" && f.file === "pkg/ipc.py"),
      "active loopback IPC URL must remain flagged",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 3: task claim deduplicates SHARED_PATH_CONFLICT pairs while staying fail-closed", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v032-task-"));
  try {
    initGitRepo(root);
    writeRel(root, "config/cost_models_fundingpips_50k.yaml", "fee: 5\n");
    runGit(root, ["add", "."]);
    runGit(root, ["commit", "-m", "chore: init"]);

    const shared = "config/cost_models_fundingpips_50k.yaml";
    const createA = runSke([
      "task", "create", "TASK-DUP-A",
      "--root", root,
      "--title", "Task A",
      "--allowed", shared,
      "--shared", shared,
    ]);
    assert.equal(createA.status, 0, createA.stderr || createA.stdout);

    const createB = runSke([
      "task", "create", "TASK-DUP-B",
      "--root", root,
      "--title", "Task B",
      "--allowed", shared,
      "--shared", shared,
    ]);
    assert.equal(createB.status, 0, createB.stderr || createB.stdout);

    const claimA = runSke(["task", "claim", "TASK-DUP-A", "--root", root, "--owner", "agent-a", "--json"]);
    assert.equal(claimA.status, 0, claimA.stderr || claimA.stdout);

    const claimB = runSke(["task", "claim", "TASK-DUP-B", "--root", root, "--owner", "agent-b", "--dry-run", "--json"]);
    assert.equal(claimB.status, 1, "claimB must fail closed on conflict");
    const parsedB = JSON.parse(claimB.stdout);
    assert.equal(parsedB.code, "SHARED_PATH_CONFLICT");
    assert.equal(parsedB.conflicts.length, 1);
    assert.equal(
      parsedB.conflicts[0].paths.length,
      1,
      `expected exactly 1 deduplicated conflict pair, got ${JSON.stringify(parsedB.conflicts[0].paths)}`,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 4: scanner version matches package.json, secret-scan tags isTestFixture fail-closed, and SQL_DELETE_WHERE_RE catches multi-statement lines", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v032-sec-"));
  try {
    initGitRepo(root);
    writeRel(root, "src/app.js", `const ${SYNTH_KEY_NAME} = "${SYNTH_CRED_VAL}";\n`);
    writeRel(root, "tests/test_sample.py", `${SYNTH_KEY_NAME} = "${SYNTH_CRED_VAL}"\n`);
    writeRel(
      root,
      "migrations/pure_delete.sql",
      `DELETE FROM api_keys WHERE ${SYNTH_SQL_KEY} = ?;\n`,
    );
    writeRel(
      root,
      "migrations/literal_delete.sql",
      `DELETE FROM api_keys WHERE ${SYNTH_SQL_KEY} = '${SYNTH_SQL_VAL}';\n`,
    );
    writeRel(
      root,
      "src/multi_stmt_raw.js",
      `DELETE FROM t WHERE k = 'x'; const ${SYNTH_KEY_NAME} = "${SYNTH_CRED_VAL}";\n`,
    );
    runGit(root, ["add", "."]);
    runGit(root, ["commit", "-m", "chore: fixture"]);

    // Scanner extractor version must match package.json dynamically.
    const scanRes = runSke(["scan", root, "--json"]);
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);
    const factsPath = join(root, ".ske", "memory", "project-facts.jsonl");
    const firstFact = JSON.parse(readFileSync(factsPath, "utf8").trim().split("\n")[0]);
    assert.equal(firstFact.provenance.extractor, `ske-intel-scanner@${PKG_VERSION}`);
    assert.notEqual(firstFact.provenance.extractor, "ske-intel-scanner@0.2.0");

    // secret-scan must stay fail-closed (exit 1) and mark isTestFixture accurately.
    const secRes = runSke(["secret-scan", root, "--json"]);
    assert.equal(secRes.status, 1, "must fail closed with exit 1");
    const sec = JSON.parse(secRes.stdout);
    const byFile = new Map(sec.findings.map((f) => [f.file, f]));

    assert.equal(byFile.get("src/app.js")?.isTestFixture, false);
    assert.equal(byFile.get("tests/test_sample.py")?.isTestFixture, true);
    assert.ok(!byFile.has("migrations/pure_delete.sql"), "parameterized SQL DELETE WHERE must remain skipped");
    assert.ok(byFile.has("migrations/literal_delete.sql"), "SQL DELETE WHERE with long literal must be caught fail-closed");
    assert.ok(byFile.has("src/multi_stmt_raw.js"), "multi-statement line after ';' must still be caught");
    assert.ok(!secRes.stdout.includes(SYNTH_CRED_VAL), "raw synthetic value must never be emitted");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
