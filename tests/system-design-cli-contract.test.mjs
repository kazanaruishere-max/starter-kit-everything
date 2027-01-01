// Regression tests for Phase B (G-06, G-07, G-08, G-09):
// unified SKIP_DIRS, --json success & error contracts with stderrBytes === 0,
// benchmark regex naming, and first-party skill-pack SHA-256 integrity.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { BASE_SKIP_DIRS, BUILD_OUTPUT_DIRS, DEFAULT_SKIP_DIRS } from "../scripts/fs-safe.mjs";
import { SKIP_DIRS as INTEL_SKIP_DIRS } from "../scripts/intel/files.mjs";
import { SECRET_SCAN_BUILD_DIRS } from "../scripts/security.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

test("G-06: SKIP_DIRS across modules derive from scripts/fs-safe.mjs and include .next", () => {
  assert.equal(DEFAULT_SKIP_DIRS, BASE_SKIP_DIRS);
  assert.equal(SECRET_SCAN_BUILD_DIRS, BUILD_OUTPUT_DIRS);
  assert.ok(BASE_SKIP_DIRS.has(".next"), "BASE_SKIP_DIRS must include .next");
  assert.ok(INTEL_SKIP_DIRS.has(".next"), "INTEL_SKIP_DIRS must include .next");
  assert.ok(BUILD_OUTPUT_DIRS.has(".next"), "BUILD_OUTPUT_DIRS must include .next");
  for (const dir of BASE_SKIP_DIRS) {
    assert.ok(INTEL_SKIP_DIRS.has(dir), `INTEL_SKIP_DIRS must include BASE_SKIP_DIRS entry '${dir}'`);
  }
  assert.ok(!BASE_SKIP_DIRS.has(".opencode"), "BASE_SKIP_DIRS must not skip .opencode");

  const cliArgsSource = readFileSync(join(REPO_ROOT, "scripts", "commands", "cli-args.mjs"), "utf8");
  assert.match(cliArgsSource, /export const SKIP_DIRS = BASE_SKIP_DIRS;/);
  const govSource = readFileSync(join(REPO_ROOT, "scripts", "governance.mjs"), "utf8");
  assert.match(govSource, /BASE_SKIP_DIRS/);
});

test("G-08: benchmark-runner uses BENCHMARK_TASK_ID_RE distinct from production TASK_ID_RE", () => {
  const benchSource = readFileSync(join(REPO_ROOT, "scripts", "benchmark-runner.mjs"), "utf8");
  assert.match(benchSource, /const BENCHMARK_TASK_ID_RE =/);
  assert.doesNotMatch(benchSource, /const TASK_ID_RE =/);
});

test("G-07: sync, hooks, and upgrade support --json with schemaVersion 1 and zero stderr", () => {
  const tmp = makeTempDir("ske-phase-b-json-");
  try {
    const syncRes = runSke(["sync", "--dry-run", "--json"]);
    assert.equal(syncRes.status, 0, syncRes.stdout + syncRes.stderr);
    assert.equal(Buffer.byteLength(syncRes.stderr, "utf8"), 0, `expected stderrBytes 0 for sync, got: ${syncRes.stderr}`);
    const syncData = JSON.parse(syncRes.stdout);
    assert.equal(syncData.ok, true);
    assert.equal(syncData.schemaVersion, 1);

    const hooksRes = runSke(["hooks", "--json"]);
    assert.equal(hooksRes.status, 0, hooksRes.stdout + hooksRes.stderr);
    assert.equal(Buffer.byteLength(hooksRes.stderr, "utf8"), 0, `expected stderrBytes 0 for hooks, got: ${hooksRes.stderr}`);
    const hooksData = JSON.parse(hooksRes.stdout);
    assert.equal(hooksData.ok, true);
    assert.equal(hooksData.schemaVersion, 1);

    // upgrade in a temp dir without manifest/upstream should emit JSON error with stderrBytes === 0
    const upgradeErrRes = runSke(["upgrade", "--root", tmp, "--dry-run", "--json"]);
    assert.notEqual(upgradeErrRes.status, 0);
    assert.equal(Buffer.byteLength(upgradeErrRes.stderr, "utf8"), 0, `expected stderrBytes 0 for upgrade error, got: ${upgradeErrRes.stderr}`);
    const upgradeErrData = JSON.parse(upgradeErrRes.stdout);
    assert.equal(upgradeErrData.ok, false);
    assert.equal(upgradeErrData.schemaVersion, 1);

    const helpRes = runSke(["upgrade", "--help"]);
    assert.equal(helpRes.status, 0);
    assert.match(helpRes.stdout, /--dry-run/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("G-07: --json error paths emit JSON envelope on stdout with stderrBytes === 0", () => {
  const cases = [
    ["guard", "--json"],
    ["context", "--json"],
    ["context", "--task", "test", "--budget", "0", "--json"],
    ["task", "claim", "--json"],
    ["task", "unknown-sub", "--json"],
    ["preflight", "--file", "--json"],
    ["release-prep", "--json"],
  ];

  for (const args of cases) {
    const res = runSke(args);
    assert.notEqual(res.status, 0, `expected non-zero exit for: ske ${args.join(" ")}`);
    assert.equal(
      Buffer.byteLength(res.stderr, "utf8"),
      0,
      `expected stderrBytes 0 for 'ske ${args.join(" ")}', got: ${res.stderr}`,
    );
    const data = JSON.parse(res.stdout);
    assert.equal(data.ok, false, `expected ok: false for 'ske ${args.join(" ")}'`);
    assert.equal(data.schemaVersion, 1, `expected schemaVersion: 1 for 'ske ${args.join(" ")}'`);
    assert.equal(typeof data.errorCode, "string", `expected errorCode for 'ske ${args.join(" ")}'`);
    assert.equal(typeof data.error, "string", `expected error message for 'ske ${args.join(" ")}'`);
  }
});

test("G-09: first-party skill packs match SHA-256 hashes while ecc stays external-unverified", () => {
  const catalog = JSON.parse(readFileSync(join(REPO_ROOT, "docs", "registry", "skill-packs.json"), "utf8"));
  const firstPartyIds = ["unslop", "karpathy-engineering", "security-audit", "founder-product"];

  for (const id of firstPartyIds) {
    const pack = catalog.packs.find((p) => p.id === id);
    assert.ok(pack, `missing pack '${id}'`);
    assert.equal(pack.trustLevel, "first-party-verified");
    const raw = readFileSync(join(REPO_ROOT, pack.templateRef), "utf8").replace(/\r\n/g, "\n");
    const expected = `sha256-${createHash("sha256").update(raw, "utf8").digest("hex")}`;
    assert.equal(pack.integrity, expected, `integrity hash mismatch for '${id}'`);
  }

  const ecc = catalog.packs.find((p) => p.id === "ecc");
  assert.ok(ecc, "missing pack 'ecc'");
  assert.equal(ecc.trustLevel, "external-unverified");
  assert.equal(ecc.pinnedCommit, "e6e43109fa6c1226ccdfa479bb968d3fa311b21e");
  assert.equal(ecc.license, "MIT");
  const eccRaw = readFileSync(join(REPO_ROOT, ecc.templateRef), "utf8").replace(/\r\n/g, "\n");
  assert.equal(ecc.integrity, `sha256-${createHash("sha256").update(eccRaw, "utf8").digest("hex")}`);

  const superpowers = catalog.packs.find((p) => p.id === "superpowers");
  assert.ok(superpowers, "missing pack 'superpowers'");
  assert.equal(superpowers.trustLevel, "external-unverified");
  assert.equal(superpowers.pinnedCommit, "522986dabe61efd8bee711a6ffe30df679cf6195");
  assert.equal(superpowers.license, "MIT");
  const spRaw = readFileSync(join(REPO_ROOT, superpowers.templateRef), "utf8").replace(/\r\n/g, "\n");
  assert.equal(superpowers.integrity, `sha256-${createHash("sha256").update(spRaw, "utf8").digest("hex")}`);
});
