// v0.5.0 PR 1 regression tests:
// - Fix 1: extracted scripts/commands/{init,sync,upgrade,review}.mjs contracts & no circular imports
// - Fix 2: brownfield `ske sync --dry-run` without .agents/skills/ exits 0 informatively (conflicts/errors fail closed)
// - Fix 3: plain C/C++ CMakeLists.txt does not trigger robotics Tier C/D false positives
// - Guardrail: always-loaded core instruction files stay untouched (shallow-checkout safe)

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateGuard } from "../scripts/governance.mjs";
import { detectRoboticsIndicators, hasRoboticsCmakeMarker, isRoboticsDomain } from "../scripts/intel/robotics.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts", "ske.mjs");

function makeTmpDir(prefix = "ske-v050-pr1-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeRel(root, rel, content) {
  const full = join(root, ...rel.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8" });
}

function initGitRepo(root) {
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Test"]);
  git(root, ["config", "user.email", "ske-test@example.com"]);
}

test("PR1 Fix 3: plain C/C++ CMakeLists.txt does not trigger robotics detection or Tier D guard", () => {
  const root = makeTmpDir("ske-pr1-plain-cmake-");
  const pktDir = makeTmpDir("ske-pr1-plain-pkt-");
  try {
    initGitRepo(root);
    writeRel(
      root,
      "CMakeLists.txt",
      [
        "cmake_minimum_required(VERSION 3.16)",
        "project(plain_cpp LANGUAGES CXX)",
        "# Not a ROS project; ignore mentions like rclcpp or ament_cmake in comments",
        "add_executable(app src/main.cpp)",
        "",
      ].join("\n"),
    );
    writeRel(root, "src/main.cpp", "int main() { return 0; }\n");
    writeRel(root, "config/safety_limits.yaml", "limit: 1\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "init"]);
    const baseCommit = git(root, ["rev-parse", "HEAD"]);
    git(root, ["checkout", "-b", "feat/cpp-change"]);

    assert.equal(hasRoboticsCmakeMarker(root, "CMakeLists.txt"), false);
    assert.deepEqual(detectRoboticsIndicators(["CMakeLists.txt", "src/main.cpp"], { root }), []);
    assert.deepEqual(detectRoboticsIndicators(["CMakeLists.txt"]), []);
    const det = isRoboticsDomain(root, { files: ["CMakeLists.txt", "src/main.cpp"] });
    assert.equal(det.active, false);
    assert.deepEqual(det.indicators, []);

    const packetPath = join(pktDir, "packet.json");
    writeFileSync(
      packetPath,
      JSON.stringify({
        id: "TASK-CPP-001",
        objective: "Update generic config in plain C++ CMake repo",
        baseCommit,
        status: "in_progress",
        dependencies: [],
        allowedPaths: ["config/**"],
        forbiddenPaths: [],
        riskTier: "B",
        acceptanceCriteria: ["Must not trigger robotics Tier D rules"],
        verificationCommands: ["node --test"],
      }, null, 2),
      "utf8",
    );
    writeRel(root, "config/safety_limits.yaml", "limit: 2\n");
    const guardRes = evaluateGuard(root, { packetPath, baseCommit });
    assert.equal(guardRes.status, "PASS");
    assert.equal(guardRes.effectiveRiskTier, "B");
    assert.equal(guardRes.domainProfile, undefined);

    // Explicit override still activates robotics even on a plain C++ repo.
    const forced = isRoboticsDomain(root, { files: ["CMakeLists.txt"], domainProfile: "robotics" });
    assert.equal(forced.active, true);
    assert.equal(forced.reason, "domain_profile");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(pktDir, { recursive: true, force: true });
  }
});

test("PR1 Fix 3: ROS markers in CMakeLists.txt, package.xml, and model files still activate robotics", () => {
  const root = makeTmpDir("ske-pr1-ros-cmake-");
  const outside = makeTmpDir("ske-pr1-outside-");
  try {
    writeRel(
      root,
      "CMakeLists.txt",
      "cmake_minimum_required(VERSION 3.8)\nproject(arm_node)\nfind_package(ament_cmake REQUIRED)\nfind_package(rclcpp REQUIRED)\n",
    );
    assert.equal(hasRoboticsCmakeMarker(root, "CMakeLists.txt"), true);
    const cmakeDet = isRoboticsDomain(root, { files: ["CMakeLists.txt"] });
    assert.equal(cmakeDet.active, true);
    assert.deepEqual(cmakeDet.indicators, ["CMakeLists.txt"]);

    // Subdirectory CMakeLists.txt detection works when root is passed.
    writeRel(root, "pkg/plain/CMakeLists.txt", "project(helper_lib)\nadd_library(helper src/h.cpp)\n");
    writeRel(root, "pkg/ros/CMakeLists.txt", "find_package(catkin REQUIRED COMPONENTS roscpp)\n");
    assert.deepEqual(
      detectRoboticsIndicators(["pkg/plain/CMakeLists.txt", "pkg/ros/CMakeLists.txt"], { root }),
      ["pkg/ros/CMakeLists.txt"],
    );

    // package.xml and simulation/model files remain detected.
    assert.deepEqual(detectRoboticsIndicators(["package.xml"]), ["package.xml"]);
    assert.deepEqual(
      detectRoboticsIndicators(["urdf/arm.urdf", "urdf/arm.xacro", "worlds/lab.sdf"]),
      ["urdf/arm.urdf", "urdf/arm.xacro", "worlds/lab.sdf"],
    );

    // Symlink CMakeLists.txt must be ignored safely.
    const symlinkTarget = join(outside, "CMakeLists.txt");
    writeFileSync(symlinkTarget, "find_package(rclcpp REQUIRED)\n", "utf8");
    const symDir = makeTmpDir("ske-pr1-sym-cmake-");
    try {
      let symlinkCreated = false;
      try {
        symlinkSync(symlinkTarget, join(symDir, "CMakeLists.txt"));
        symlinkCreated = true;
      } catch {
        // Windows without symlink privilege: skip only the symlink assertion.
      }
      if (symlinkCreated) {
        assert.equal(hasRoboticsCmakeMarker(symDir, "CMakeLists.txt"), false);
        assert.equal(isRoboticsDomain(symDir, { files: ["CMakeLists.txt"] }).active, false);
      }
    } finally {
      rmSync(symDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("PR1 Fix 2: brownfield sync --dry-run without .agents/skills/ exits 0 informatively while real errors fail closed", () => {
  const root = makeTmpDir("ske-pr1-brownfield-sync-");
  try {
    initGitRepo(root);
    writeRel(root, "AGENTS.md", "# Existing brownfield guide\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "initial brownfield repo"]);

    const dry = runSke(["sync", root, "--dry-run"]);
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    assert.match(dry.stdout, /no skills found under \.agents\/skills \(nothing to sync\)/i);

    const run = runSke(["sync", root]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /no skills found under \.agents\/skills \(nothing to sync\)/i);

    // Real adapter error must still fail closed (exit 1).
    writeRel(root, "scripts/adapters/manifests/broken.json", "{ not valid json");
    const badAdapter = runSke(["sync", root, "--dry-run"]);
    assert.equal(badAdapter.status, 1, "invalid adapter manifest must fail closed");
    assert.match(badAdapter.stderr, /adapter error/i);
    rmSync(join(root, "scripts"), { recursive: true, force: true });

    // Local edit conflict on generated skill copy must still fail closed (exit 1).
    writeRel(root, ".agents/skills/demo/SKILL.md", "---\nname: demo\ndescription: demo\n---\n\n# v1\n");
    const first = runSke(["sync", root]);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    writeRel(root, ".claude/skills/demo/SKILL.md", "# user edit\n");
    writeRel(root, ".agents/skills/demo/SKILL.md", "---\nname: demo\ndescription: demo\n---\n\n# v2\n");
    const conflict = runSke(["sync", root]);
    assert.equal(conflict.status, 1, "local edit conflict must fail closed");
    assert.match(conflict.stderr, /CONFLICT/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PR1 Fix 1: 4 extracted scripts/commands modules import cleanly with no circular imports and preserve CLI contracts", async () => {
  const mods = {
    init: await import("../scripts/commands/init.mjs"),
    sync: await import("../scripts/commands/sync.mjs"),
    upgrade: await import("../scripts/commands/upgrade.mjs"),
    review: await import("../scripts/commands/review.mjs"),
  };
  assert.equal(typeof mods.init.parseInitArgs, "function");
  assert.equal(typeof mods.init.runInit, "function");
  assert.equal(typeof mods.sync.syncAdapterTargets, "function");
  assert.equal(typeof mods.sync.runSync, "function");
  assert.equal(typeof mods.upgrade.runManifestUpgrade, "function");
  assert.equal(typeof mods.upgrade.runUpgrade, "function");
  assert.equal(typeof mods.review.parseReviewArgs, "function");
  assert.equal(typeof mods.review.runReviewCli, "function");

  for (const name of ["init.mjs", "sync.mjs", "upgrade.mjs", "review.mjs"]) {
    const src = readFileSync(join(REPO_ROOT, "scripts/commands", name), "utf8");
    assert.doesNotMatch(src, /from\s+["']\.\.\/ske\.mjs["']/, `${name} must not import ske.mjs (no circular import)`);
  }

  const root = makeTmpDir("ske-pr1-cli-contract-");
  try {
    initGitRepo(root);
    writeRel(root, "README.md", "# Sample\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "initial"]);

    const initRes = runSke(["init", root, "--mode", "local", "--json"]);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);
    const initJson = JSON.parse(initRes.stdout);
    assert.equal(initJson.ok, true);
    assert.equal(initJson.mode, "local");
    assert.ok(existsSync(join(root, ".ske/state/managed-manifest.json")));

    const syncRes = runSke(["sync", root, "--dry-run"]);
    assert.equal(syncRes.status, 0, syncRes.stdout + syncRes.stderr);

    const upgRes = runSke(["upgrade", "--root", root]);
    assert.equal(upgRes.status, 0, upgRes.stdout + upgRes.stderr);
    assert.match(upgRes.stdout, /dry run only/);

    writeRel(root, "README.md", "# Sample updated\n");
    const revRes = runSke(["review", "--root", root, "--diff", "--json"]);
    assert.equal(revRes.status, 0, revRes.stdout + revRes.stderr);
    const revJson = JSON.parse(revRes.stdout);
    assert.equal(typeof revJson.contentHash, "string");
    assert.equal(typeof revJson.reviewId, "string");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PR1 guardrail: always-loaded core instruction files stay untouched (shallow-checkout safe)", () => {
  const coreFiles = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", "templates/core-instructions.json"];
  const candidates = ["origin/main", "main"];
  const baseRef = candidates.find((ref) => {
    const check = spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    return check.status === 0;
  });
  if (baseRef) {
    const diff = spawnSync("git", ["diff", baseRef, "--", ...coreFiles], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(diff.status, 0, diff.stderr);
    assert.equal(diff.stdout, "", `always-loaded core files must have 0 bytes changed vs ${baseRef}`);
  } else {
    const status = spawnSync("git", ["status", "--short", "--", ...coreFiles], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(status.status, 0, status.stderr);
    assert.equal(status.stdout.trim(), "", "always-loaded core files must stay clean in working tree");
    const chk = runSke(["check"]);
    assert.equal(chk.status, 0, chk.stdout + chk.stderr);
    const budgetMatch = chk.stdout.match(/budget:\s*total\s*~(\d+)\s*\/\s*2000\s*tokens/);
    assert.ok(budgetMatch, `expected total token budget line in ske check output, got:\n${chk.stdout}`);
    const totalTokens = Number.parseInt(budgetMatch[1], 10);
    assert.ok(totalTokens > 0 && totalTokens <= 1200, `expected 0 < totalTokens <= 1200, got ${totalTokens}`);
  }
});
