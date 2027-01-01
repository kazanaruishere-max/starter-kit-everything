// Isolated regression tests for v0.5.0 canonical tier config,
// resolveTier(), CLI wiring, TBD-VERIFY strict gate, and Security Floor.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { resolveTier } from "../scripts/tier-config.mjs";
import { evaluateGuard } from "../scripts/governance.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function initGitRepo(dir) {
  assert.equal(spawnSync("git", ["init", "-b", "main"], { cwd: dir, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["config", "user.email", "test@example.invalid"], { cwd: dir, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["config", "user.name", "SKE Test"], { cwd: dir, encoding: "utf8" }).status, 0);
  writeFileSync(join(dir, "README.md"), "# temp\n", "utf8");
  assert.equal(spawnSync("git", ["add", "README.md"], { cwd: dir, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["commit", "-m", "chore: initial"], { cwd: dir, encoding: "utf8" }).status, 0);
}

test("resolveTier resolves canonical tier, warns on legacy fields without crashing, and fails closed on invalid tier", () => {
  assert.equal(resolveTier({ tier: "lite" }).tier, "lite");
  assert.equal(resolveTier({ tier: "standard" }).tier, "standard");
  assert.equal(resolveTier({ tier: "strict" }).tier, "strict");

  const legacyMinimal = resolveTier({ profile: "minimal" });
  assert.equal(legacyMinimal.ok, true);
  assert.equal(legacyMinimal.tier, "lite");
  assert.ok(legacyMinimal.warning && legacyMinimal.legacyFields.includes("profile"));

  const legacyProd = resolveTier({ profile: "production" });
  assert.equal(legacyProd.ok, true);
  assert.equal(legacyProd.tier, "strict");

  const overridden = resolveTier({ tier: "strict", profile: "hackathon", preset: "minimal" });
  assert.equal(overridden.ok, true);
  assert.equal(overridden.tier, "strict");
  assert.equal(overridden.source, "tier");
  assert.ok(overridden.warning);

  assert.equal(resolveTier({ tier: "enterprise" }).ok, false);
  assert.equal(resolveTier(null).ok, false);
});

test("ske init supports --tier lite/standard/strict and writes clean canonical configs", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-batch2-init-"));
  try {
    const liteDir = join(root, "lite");
    const stdDir = join(root, "standard");
    const strictDir = join(root, "strict");
    const badDir = join(root, "bad");

    const rLite = runSke(["init", liteDir, "--tier", "lite", "--mode", "local"]);
    assert.equal(rLite.status, 0, rLite.stdout + rLite.stderr);
    const cfgLite = JSON.parse(readFileSync(join(liteDir, "ske.config.json"), "utf8"));
    assert.equal(cfgLite.tier, "lite");
    assert.equal(cfgLite.mode, "local");
    assert.equal(cfgLite.gates.protectedBranchPolicy, "warn");
    assert.equal(cfgLite.gates.secretScanRequired, true);
    assert.equal("profile" in cfgLite, false);
    assert.equal("preset" in cfgLite, false);

    const rStd = runSke(["init", stdDir, "--tier", "standard", "--mode", "team"]);
    assert.equal(rStd.status, 0, rStd.stdout + rStd.stderr);
    const cfgStd = JSON.parse(readFileSync(join(stdDir, "ske.config.json"), "utf8"));
    assert.equal(cfgStd.tier, "standard");
    assert.equal(cfgStd.mode, "team");
    assert.equal(cfgStd.gates.protectedBranchPolicy, "block");
    assert.equal(cfgStd.gates.secretScanRequired, true);

    const rStrict = runSke(["init", strictDir, "--tier", "strict", "--mode", "team"]);
    assert.equal(rStrict.status, 0, rStrict.stdout + rStrict.stderr);
    const cfgStrict = JSON.parse(readFileSync(join(strictDir, "ske.config.json"), "utf8"));
    assert.equal(cfgStrict.tier, "strict");
    assert.equal(cfgStrict.gates.protectedBranchPolicy, "block");
    assert.equal(cfgStrict.gates.secretScanRequired, true);

    const rBad = runSke(["init", badDir, "--tier", "enterprise"]);
    assert.notEqual(rBad.status, 0);
    assert.match(rBad.stderr, /Invalid tier/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("TBD-VERIFY is blocked on tier=strict and legacy profile=production, allowed on tier=lite", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-batch2-tbd-"));
  try {
    const liteDir = join(root, "lite");
    assert.equal(runSke(["init", liteDir, "--tier", "lite", "--mode", "team"]).status, 0);
    const cLite = runSke(["check", liteDir, "--mode", "project"]);
    assert.equal(cLite.status, 0, cLite.stdout + cLite.stderr);

    const strictDir = join(root, "strict");
    assert.equal(runSke(["init", strictDir, "--tier", "strict", "--mode", "team"]).status, 0);
    const cStrict = runSke(["check", strictDir, "--mode", "project"]);
    assert.notEqual(cStrict.status, 0);
    assert.match(cStrict.stdout + cStrict.stderr, /TBD-VERIFY/);

    const legacyDir = join(root, "legacy-prod");
    assert.equal(runSke(["init", legacyDir, "--tier", "strict", "--mode", "team"]).status, 0);
    const legacyCfgPath = join(legacyDir, "ske.config.json");
    const legacyCfg = JSON.parse(readFileSync(legacyCfgPath, "utf8"));
    delete legacyCfg.tier;
    legacyCfg.profile = "production";
    writeFileSync(legacyCfgPath, `${JSON.stringify(legacyCfg, null, 2)}\n`, "utf8");
    const cLegacy = runSke(["check", legacyDir, "--mode", "project"]);
    assert.notEqual(cLegacy.status, 0);
    assert.match(cLegacy.stdout + cLegacy.stderr, /TBD-VERIFY/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Security Floor stays enforced in tier=lite: team mode blocks main and Tier D stays blocked", () => {
  const dir = mkdtempSync(join(tmpdir(), "ske-batch2-floor-"));
  try {
    initGitRepo(dir);
    writeFileSync(
      join(dir, "ske.config.json"),
      `${JSON.stringify({
        version: 1,
        mode: "team",
        tier: "lite",
        steered: false,
        gates: {
          secretScanRequired: true,
          protectedBranchPolicy: "warn",
        },
      }, null, 2)}\n`,
      "utf8",
    );
    assert.equal(spawnSync("git", ["add", "ske.config.json"], { cwd: dir, encoding: "utf8" }).status, 0);
    assert.equal(spawnSync("git", ["commit", "-m", "chore: add lite team config"], { cwd: dir, encoding: "utf8" }).status, 0);
    const baseCommit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout.trim();

    const packetPath = join(dir, "packet.json");
    writeFileSync(
      packetPath,
      `${JSON.stringify({
        id: "TASK-001",
        objective: "Verify Security Floor in tier=lite",
        baseCommit,
        status: "in_progress",
        dependencies: [],
        allowedPaths: ["src/**"],
        forbiddenPaths: [".env*"],
        riskTier: "B",
        acceptanceCriteria: ["security floor holds"],
        verificationCommands: ["npm test"],
      }, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(join(dir, "README.md"), "# changed on main\n", "utf8");

    const res = evaluateGuard(dir, { packetPath, baseCommit });
    assert.equal(res.status, "BLOCKED");
    assert.equal(res.protectedBranchPolicy, "block");
    assert.ok(res.violations.some((v) => v.reason === "protected_branch_mutation"));

    writeFileSync(join(dir, ".env"), "PLACEHOLDER_VAL=1\n", "utf8");
    const resEnv = evaluateGuard(dir, { packetPath, baseCommit, allowProtectedBranch: true });
    assert.equal(resEnv.status, "BLOCKED");
    assert.ok(resEnv.violations.some((v) => v.file === ".env"));

    const scanRes = runSke(["secret-scan", dir, "--json"]);
    assert.equal(scanRes.status, 0, scanRes.stdout + scanRes.stderr);
    const parsedScan = JSON.parse(scanRes.stdout);
    assert.equal(parsedScan.ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
