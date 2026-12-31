// Batch 4 regression tests: ai-agent-app, modular hackathon, and split robotics lazy-load profiles.
// Isolated in os.tmpdir(), cleaned up in finally, zero high-entropy literals, offline-only.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

const BATCH4_PROFILES = [
  "ai-agent-app",
  "hackathon",
  "robotics",
  "robotics-sim",
  "robotics-ros2",
  "robotics-embedded",
];

const ROBOTICS_PROFILES = ["robotics", "robotics-sim", "robotics-ros2", "robotics-embedded"];

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function withTempDir(prefix, fn) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("ske init succeeds for all Batch 4 profiles across lite|standard|strict with Security Floor active", () => {
  for (const profileId of BATCH4_PROFILES) {
    for (const tier of ["lite", "standard", "strict"]) {
      withTempDir(`ske-b4-${profileId}-${tier}-`, (dir) => {
        const res = runSke(["init", dir, "--tier", tier, "--profile", profileId, "--mode", "local", "--json"]);
        assert.equal(res.status, 0, `init failed for ${profileId} (${tier}): ${res.stdout}\n${res.stderr}`);
        const payload = JSON.parse(res.stdout);
        assert.equal(payload.ok, true);
        assert.equal(payload.tier, tier);
        assert.deepEqual(payload.profiles, [profileId]);

        const cfg = JSON.parse(readFileSync(join(dir, "ske.config.json"), "utf8"));
        assert.equal(cfg.tier, tier);
        assert.deepEqual(cfg.profiles, [profileId]);
        // Security Floor remains active in every tier including lite.
        assert.equal(cfg.features.guard, true);
        assert.equal(cfg.features.secretScan, true);
        assert.equal(cfg.features.preflight, true);
        assert.equal(cfg.gates.secretScanRequired, true);
        assert.equal(cfg.gates.evidenceRequired, true);
        assert.equal(cfg.gates.tbdVerifyBlockedInProduction, true);

        if (ROBOTICS_PROFILES.includes(profileId)) {
          assert.equal(cfg.domainProfile, "robotics", `${profileId} must activate domainProfile=robotics`);
        } else {
          assert.equal(cfg.domainProfile, "default", `${profileId} must keep domainProfile=default`);
        }
      });
    }
  }
});

test("legacy init --profile hackathon maps to tier lite with modular hackathon profile", () => {
  withTempDir("ske-b4-legacy-hack-", (dir) => {
    const res = runSke(["init", dir, "--profile", "hackathon", "--mode", "team", "--json"]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const cfg = JSON.parse(readFileSync(join(dir, "ske.config.json"), "utf8"));
    assert.equal(cfg.tier, "lite");
    assert.deepEqual(cfg.profiles, ["hackathon"]);
    assert.equal(cfg.profile, "hackathon");
    // Team mode forces protectedBranchPolicy=block even in lite.
    assert.equal(cfg.gates.protectedBranchPolicy, "block");
  });
});

test("all Batch 4 lazy-load profiles install via ske add and stay <= 60 lines", () => {
  for (const profileId of BATCH4_PROFILES) {
    const tplPath = join(REPO_ROOT, "templates", "project-profiles", profileId, "PROFILE.md");
    assert.ok(existsSync(tplPath), `missing template: ${tplPath}`);
    const lineCount = readFileSync(tplPath, "utf8").trimEnd().split(/\r?\n/).length;
    assert.ok(lineCount <= 60, `${profileId}/PROFILE.md exceeds 60 lines (${lineCount})`);
  }

  withTempDir("ske-b4-add-", (dir) => {
    const initRes = runSke(["init", dir, "--tier", "standard", "--mode", "local"]);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);

    for (const profileId of BATCH4_PROFILES) {
      const addRes = runSke(["add", profileId, dir]);
      assert.equal(addRes.status, 0, `ske add ${profileId} failed: ${addRes.stdout}\n${addRes.stderr}`);
      assert.ok(
        existsSync(join(dir, ".ske", "profiles", profileId, "PROFILE.md")),
        `expected local profile overlay for ${profileId}`,
      );
    }
  });
});

test("adopt suggests ai-agent-app for LLM/MCP/ONNX, skips plain web app, and ignores bare CMakeLists.txt", () => {
  // 1. Node repo with MCP SDK dependency -> suggests ai-agent-app
  withTempDir("ske-b4-adopt-mcp-", (dir) => {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "sample-mcp-app",
        version: "1.0.0",
        dependencies: { "@modelcontextprotocol/sdk": "^1.0.0" },
      }, null, 2),
    );
    const res = runSke(["adopt", dir, "--json"]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const data = JSON.parse(res.stdout);
    assert.equal(data.readOnly, true);
    assert.equal(existsSync(join(dir, ".ske")), false, "adopt must stay zero-write by default");
    assert.ok(
      data.suggestedProfiles.some((p) => p.id === "ai-agent-app"),
      `expected ai-agent-app in suggestedProfiles, got: ${JSON.stringify(data.suggestedProfiles)}`,
    );
  });

  // 2. Python repo with onnxruntime -> suggests ai-agent-app
  withTempDir("ske-b4-adopt-onnx-", (dir) => {
    writeFileSync(join(dir, "requirements.txt"), "onnxruntime>=1.17.0\n");
    const res = runSke(["adopt", dir, "--json"]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const data = JSON.parse(res.stdout);
    assert.ok(
      data.suggestedProfiles.some((p) => p.id === "ai-agent-app"),
      `expected ai-agent-app for onnxruntime, got: ${JSON.stringify(data.suggestedProfiles)}`,
    );
  });

  // 3. Plain web app -> does NOT suggest ai-agent-app
  withTempDir("ske-b4-adopt-web-", (dir) => {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "plain-web-app",
        version: "1.0.0",
        dependencies: { react: "^18.0.0", vite: "^5.0.0" },
      }, null, 2),
    );
    const res = runSke(["adopt", dir, "--json"]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const data = JSON.parse(res.stdout);
    assert.ok(
      data.suggestedProfiles.some((p) => p.id === "web-app"),
      `expected web-app suggestion, got: ${JSON.stringify(data.suggestedProfiles)}`,
    );
    assert.equal(
      data.suggestedProfiles.some((p) => p.id === "ai-agent-app"),
      false,
      "plain web app must NOT suggest ai-agent-app",
    );
  });

  // 4. Bare CMakeLists.txt without ROS markers -> does NOT trigger robotics
  withTempDir("ske-b4-adopt-cmake-", (dir) => {
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src", "main.cpp"), "int main() { return 0; }\n");
    writeFileSync(
      join(dir, "CMakeLists.txt"),
      "cmake_minimum_required(VERSION 3.16)\nproject(plain_cli)\nadd_executable(plain_cli src/main.cpp)\n",
    );
    const res = runSke(["adopt", dir, "--json"]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const data = JSON.parse(res.stdout);
    assert.equal(data.robotics, undefined, "bare CMakeLists.txt must NOT trigger robotics domain");
  });
});

test("always-loaded core files remain untouched and external skill-packs stay unverified", () => {
  const skillPacks = JSON.parse(readFileSync(join(REPO_ROOT, "docs", "registry", "skill-packs.json"), "utf8"));
  for (const pack of skillPacks.packs) {
    if (pack.verificationStatus === "first-party-curated") {
      assert.equal(pack.trustLevel, "first-party-verified", `${pack.id} trustLevel must be first-party-verified`);
      assert.match(String(pack.integrity), /^sha256-[0-9a-f]{64}$/, `${pack.id} must have sha256 integrity digest`);
    } else {
      assert.equal(pack.trustLevel, "external-unverified", `${pack.id} trustLevel must stay external-unverified`);
      assert.equal(pack.integrity, null, `${pack.id} integrity must stay null`);
    }
  }

  const protectedFiles = [
    "AGENTS.md",
    "GEMINI.md",
    "CLAUDE.md",
    "templates/core-instructions.json",
  ];
  const baseRef = ["origin/main", "main"].find((ref) =>
    spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: REPO_ROOT, encoding: "utf8" }).status === 0,
  );
  if (baseRef) {
    const diff = spawnSync("git", ["diff", baseRef, "--", ...protectedFiles], { cwd: REPO_ROOT, encoding: "utf8" });
    assert.equal(diff.status, 0, diff.stderr);
    assert.equal(diff.stdout, "", `protected files must have +0 bytes changed vs ${baseRef}`);
  }
});
