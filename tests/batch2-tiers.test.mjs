// Isolated regression tests for Batch 2: 3-axis tier/profile schema,
// resolveTierAndProfiles(), CLI wiring, TBD-VERIFY strict gate, and Security Floor.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { resolveTierAndProfiles } from "../scripts/tier-config.mjs";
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

test("resolveTierAndProfiles maps legacy values, gives precedence to tier/profiles, and fails closed", () => {
  assert.deepEqual(
    resolveTierAndProfiles({ profile: "minimal" }).tier,
    "lite",
  );
  assert.deepEqual(
    resolveTierAndProfiles({ profile: "minimal" }).profiles,
    [],
  );
  assert.equal(resolveTierAndProfiles({ profile: "mvp" }).tier, "lite");
  assert.deepEqual(resolveTierAndProfiles({ profile: "mvp" }).profiles, []);

  const hack = resolveTierAndProfiles({ profile: "hackathon" });
  assert.equal(hack.ok, true);
  assert.equal(hack.tier, "lite");
  assert.deepEqual(hack.profiles, ["hackathon"]);

  const std = resolveTierAndProfiles({ profile: "standard" });
  assert.equal(std.ok, true);
  assert.equal(std.tier, "standard");
  assert.deepEqual(std.profiles, []);

  const prod = resolveTierAndProfiles({ profile: "production" });
  assert.equal(prod.ok, true);
  assert.equal(prod.tier, "strict");
  assert.deepEqual(prod.profiles, []);

  const robo = resolveTierAndProfiles({ profile: "robotics" });
  assert.equal(robo.ok, true);
  assert.equal(robo.tier, "standard");
  assert.deepEqual(robo.profiles, ["robotics"]);
  assert.equal(robo.domainProfile, "robotics");

  // Explicit tier/profiles override legacy fields.
  const overridden = resolveTierAndProfiles({
    tier: "strict",
    profiles: ["web-app", "backend-api", "web-app"],
    profile: "hackathon",
    preset: "minimal",
  });
  assert.equal(overridden.ok, true);
  assert.equal(overridden.tier, "strict");
  assert.deepEqual(overridden.profiles, ["web-app", "backend-api"]);
  assert.equal(overridden.source, "tier");

  // Fail-closed on invalid values.
  assert.equal(resolveTierAndProfiles({ tier: "enterprise" }).ok, false);
  assert.equal(resolveTierAndProfiles({ profile: "unknown" }).ok, false);
  assert.equal(resolveTierAndProfiles({ preset: "unknown" }).ok, false);
  assert.equal(resolveTierAndProfiles({ domainProfile: "invalid" }).ok, false);
  assert.equal(resolveTierAndProfiles({ profiles: "web-app" }).ok, false);
  assert.equal(resolveTierAndProfiles({ profiles: [""] }).ok, false);
  assert.equal(resolveTierAndProfiles(null).ok, false);
});

test("ske init supports --tier lite/standard/strict with --profile and writes schema-valid configs", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-batch2-init-"));
  try {
    const liteDir = join(root, "lite");
    const stdDir = join(root, "standard");
    const strictDir = join(root, "strict");
    const badDir = join(root, "bad");

    const rLite = runSke(["init", liteDir, "--tier", "lite", "--profile", "hackathon", "--mode", "local"]);
    assert.equal(rLite.status, 0, rLite.stdout + rLite.stderr);
    const cfgLite = JSON.parse(readFileSync(join(liteDir, "ske.config.json"), "utf8"));
    assert.equal(cfgLite.tier, "lite");
    assert.deepEqual(cfgLite.profiles, ["hackathon"]);
    assert.equal(cfgLite.gates.protectedBranchPolicy, "warn");
    assert.equal(cfgLite.gates.secretScanRequired, true);

    const rStd = runSke(["init", stdDir, "--tier", "standard", "--profile", "web-app,backend-api", "--mode", "team"]);
    assert.equal(rStd.status, 0, rStd.stdout + rStd.stderr);
    const cfgStd = JSON.parse(readFileSync(join(stdDir, "ske.config.json"), "utf8"));
    assert.equal(cfgStd.tier, "standard");
    assert.deepEqual(cfgStd.profiles, ["web-app", "backend-api"]);
    assert.equal(cfgStd.gates.protectedBranchPolicy, "block");
    assert.equal(cfgStd.gates.secretScanRequired, true);

    const rStrict = runSke(["init", strictDir, "--tier", "strict", "--mode", "team"]);
    assert.equal(rStrict.status, 0, rStrict.stdout + rStrict.stderr);
    const cfgStrict = JSON.parse(readFileSync(join(strictDir, "ske.config.json"), "utf8"));
    assert.equal(cfgStrict.tier, "strict");
    assert.equal(cfgStrict.profile, "production");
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
    // tier=lite allows TBD-VERIFY
    const liteDir = join(root, "lite");
    assert.equal(runSke(["init", liteDir, "--tier", "lite", "--mode", "team"]).status, 0);
    const cLite = runSke(["check", liteDir, "--mode", "project"]);
    assert.equal(cLite.status, 0, cLite.stdout + cLite.stderr);

    // tier=strict blocks TBD-VERIFY
    const strictDir = join(root, "strict");
    assert.equal(runSke(["init", strictDir, "--tier", "strict", "--mode", "team"]).status, 0);
    const cStrict = runSke(["check", strictDir, "--mode", "project"]);
    assert.notEqual(cStrict.status, 0);
    assert.match(cStrict.stdout + cStrict.stderr, /TBD-VERIFY/);

    // legacy profile=production (no tier field) also blocks TBD-VERIFY
    const legacyDir = join(root, "legacy-prod");
    assert.equal(runSke(["init", legacyDir, "--tier", "strict", "--mode", "team"]).status, 0);
    const legacyCfgPath = join(legacyDir, "ske.config.json");
    const legacyCfg = JSON.parse(readFileSync(legacyCfgPath, "utf8"));
    delete legacyCfg.tier;
    delete legacyCfg.profiles;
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
        profile: "hackathon",
        preset: "minimal",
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

    // Tier D file (.env) must also stay blocked even with allowProtectedBranch
    writeFileSync(join(dir, ".env"), "PLACEHOLDER_VAL=1\n", "utf8");
    const resEnv = evaluateGuard(dir, { packetPath, baseCommit, allowProtectedBranch: true });
    assert.equal(resEnv.status, "BLOCKED");
    assert.ok(resEnv.violations.some((v) => v.file === ".env"));

    // secret-scan remains fail-closed in tier=lite
    const scanRes = runSke(["secret-scan", dir, "--json"]);
    assert.equal(scanRes.status, 0, scanRes.stdout + scanRes.stderr);
    const parsedScan = JSON.parse(scanRes.stdout);
    assert.equal(parsedScan.ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
